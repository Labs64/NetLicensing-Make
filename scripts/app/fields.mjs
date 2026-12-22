// Input fields of the modules. A field is a Make parameter plus, under `send`, what it
// contributes to the request. `strip()` removes `send` before the parameter is written.
import { CUSTOM_SLOTS, formatUtc, ifSet } from './iml.mjs';

/** `wire` is the API parameter, when it differs from the field name. `false` sends nothing. */
function field(type, name, label, { wire = name, value, ...rest } = {}) {
  return {
    name,
    type,
    label,
    ...rest,
    ...(wire !== false && { send: { [wire]: value ?? `{{parameters.${name}}}` } })
  };
}

export const text = (name, label, options) => field('text', name, label, options);
export const password = (name, label, options) => field('password', name, label, options);
export const url = (name, label, options) => field('url', name, label, options);
export const bool = (name, label, options) => field('boolean', name, label, options);
export const uint = (name, label, options) => field('uinteger', name, label, options);
export const num = (name, label, options) => field('number', name, label, options);
export const date = (name, label, options = {}) =>
  field('date', name, label, { time: true, value: formatUtc(options.from ?? name), ...options });

const choices = (values) => values.map((v) => (Array.isArray(v) ? { label: v[0], value: v[1] } : v));

export const select = (name, label, values, options) =>
  field('select', name, label, { options: choices(values), ...options });

/** A dropdown filled by an RPC. A value can also be mapped from an earlier module. */
export const pick = (name, label, rpc, options) =>
  field('select', name, label, { options: `rpc://${rpc}`, ...options });

/**
 * A search filter that is chosen before its value is given. Make leaves an empty value out, so an
 * optional field could not tell an empty mapped value from a filter nobody set.
 */
export const narrowing = (name, label, [any, one], value) => select(name, label, [
  { label: any, value: 'any' },
  { label: one, value: 'one', nested: [{ ...value, required: true }] }
], { default: 'any', wire: false });

/** A multiple select, sent as one comma-separated value. */
export const multi = (name, label, values, options = {}) =>
  field('select', name, label, {
    multiple: true,
    options: typeof values === 'string' ? `rpc://${values}` : choices(values),
    // An empty selection sends nothing: it must not clear the stored list.
    value: `{{${ifSet(`length(ifempty(parameters.${name}, emptyarray)) > 0`, `join(parameters.${name}, ',')`)}}}`,
    ...options
  });

export function strip(fields) {
  return fields.map(({ send, ...param }) => ({
    ...param,
    ...(Array.isArray(param.options) && {
      options: param.options.map((option) => (option.nested ? { ...option, nested: strip(option.nested) } : option))
    })
  }));
}

/** The request parameters of a list of fields, including fields nested under a select option. */
export function sends(fields) {
  const out = {};
  for (const item of fields) {
    Object.assign(out, item.send);
    if (Array.isArray(item.options)) {
      for (const option of item.options) Object.assign(out, sends(option.nested ?? []));
    }
  }
  return out;
}

const PERIODS = [['Day', 'DAY'], ['Week', 'WEEK'], ['Month', 'MONTH'], ['Year', 'YEAR']];
const CURRENCIES = [['EUR', 'EUR'], ['USD', 'USD']];
export const TOKEN_TYPES = [['Action', 'ACTION'], ['API key', 'APIKEY'], ['Default', 'DEFAULT'], ['Shop', 'SHOP']];
export const EVENTS = [
  ['License created', 'LICENSE_CREATED'],
  ['Licensee created', 'LICENSEE_CREATED'],
  ['Payment transaction processed', 'PAYMENT_TRANSACTION_PROCESSED'],
  ['Warning level changed', 'WARNING_LEVEL_CHANGED']
];
export const PAYMENT_METHODS = [['PayPal', 'PAYPAL'], ['PayPal sandbox', 'PAYPAL_SANDBOX'], ['Stripe', 'STRIPE'], ['Stripe testing', 'STRIPE_TESTING']];
export const LICENSING_MODELS = ['TryAndBuy', 'Rental', 'Subscription', 'Floating', 'MultiFeature', 'PayPerUse', 'PricingTable', 'Quota', 'NodeLocked', 'Discount'];

export const NAME_VALUE = [
  { name: 'name', type: 'text', label: 'Name', required: true },
  { name: 'value', type: 'text', label: 'Value' }
];

/** Spread into the request body by the module builder, so it sends nothing by itself. */
export const custom = {
  name: 'customProperties',
  type: 'array',
  label: 'Custom properties',
  spec: NAME_VALUE,
  help: 'Your own properties, such as a CRM or order ID, or settings of a licensing model that have no field.'
};

export const activeCreate = bool('active', 'Active', { default: true });
export const active = bool('active', 'Active', { help: 'Leave empty to keep the current state.' });
export const newNumber = text('number', 'Number', {
  help: 'Your own unique number: letters, digits and - _ . @ + & $ :. NetLicensing creates one if empty.'
});
export const rename = text('newNumber', 'New number', {
  wire: 'number',
  advanced: true,
  help: 'Renames the entry. Scenarios and systems that use the old number stop finding it.'
});

// Names are optional on update and required on create.
export const named = (required, help) => text('name', 'Name', { required, ...(help && { help }) });

export const productFields = () => [
  text('version', 'Version'),
  text('description', 'Description', { multiline: true }),
  bool('licenseeAutoCreate', 'Auto-create licensees', { help: 'Creates an unknown licensee at its first validation.' }),
  text('licensingInfo', 'Licensing information', { multiline: true, help: 'Shown to the end customer.' }),
  select('licenseeSecretMode', 'Licensee secret mode', [['Client', 'CLIENT'], ['Predefined', 'PREDEFINED']], { advanced: true }),
  select('vatMode', 'VAT mode', [['Gross', 'GROSS'], ['Net', 'NET']], { help: 'Whether prices include VAT. Net is for company accounts only.' })
];

const yellow = uint('yellowThreshold', 'Yellow threshold', { help: 'Warning level turns yellow below this: days (Rental) or percent (other models).' });
const red = uint('redThreshold', 'Red threshold', { help: 'Rental: remaining days below which the warning level turns red.' });
const checkout = (required) => uint('maxCheckoutValidity', 'Max checkout validity (seconds)', {
  required, help: 'Floating: how long a session stays checked out.', ...(required && { default: 3600 })
});
const nodeMode = (required) => select('nodeSecretMode', 'Node secret mode', [['Client', 'CLIENT'], ['Predefined', 'PREDEFINED']], {
  required, help: 'NodeLocked: who provides the node secret, the validation call or you in advance.', ...(required && { default: 'CLIENT' })
});

/** On create, the chosen licensing model shows the fields it needs. */
const MODEL_FIELDS = {
  Floating: [checkout(true), yellow],
  NodeLocked: [nodeMode(true), yellow],
  Rental: [yellow, red],
  Subscription: [yellow],
  PayPerUse: [yellow],
  PricingTable: [yellow]
};

export const licensingModelCreate = select('licensingModel', 'Licensing model',
  LICENSING_MODELS.map((value) => ({ label: value, value, ...(MODEL_FIELDS[value] && { nested: MODEL_FIELDS[value] }) })),
  { required: true });

export const moduleUpdateFields = () => [
  select('licensingModel', 'Licensing model', LICENSING_MODELS.map((value) => [value, value])),
  checkout(false), nodeMode(false), yellow, red
];

// A license takes these from its template when they are empty; a template has nothing to take them from.
const sessions = (required, more = '') => uint('maxSessions', 'Max sessions', {
  required, help: `Floating: number of concurrent sessions.${more}`, ...(required && { default: 1, validate: { min: 1 } })
});
const quantityField = (required, more = '') => uint('quantity', 'Quantity', {
  required, help: `Number of uses (PayPerUse), quota (Quota) or nodes (NodeLocked).${more}`, ...(required && { default: 1, validate: { min: 1 } })
});
const volume = (required, more = '') => uint('timeVolume', 'Time volume', {
  required, help: `Length in units of the time volume period.${more}`, ...(required && { default: 30, validate: { min: 1 } })
});
const period = () => select('timeVolumePeriod', 'Time volume period', PERIODS);

const LICENSE_TYPES = [['Feature', 'FEATURE'], ['Floating', 'FLOATING'], ['Quantity', 'QUANTITY'], ['Time volume', 'TIMEVOLUME']];
const TYPE_FIELDS = {
  FLOATING: [sessions(true)],
  QUANTITY: [quantityField(true)],
  TIMEVOLUME: [volume(true), period()]
};

// Which types each licensing model accepts, as the API description lists them.
const LICENSE_TYPE_HELP = 'Must fit the licensing model of the product module. Subscription: Time volume. TryAndBuy, Rental, PricingTable: Feature or Time volume. Floating: Floating. MultiFeature, Discount: Feature. PayPerUse, Quota, NodeLocked: Quantity.';

export const licenseTypeCreate = select('licenseType', 'License type',
  LICENSE_TYPES.map(([label, value]) => ({ label, value, ...(TYPE_FIELDS[value] && { nested: TYPE_FIELDS[value] }) })),
  { required: true, help: LICENSE_TYPE_HELP });

export const licenseTypeUpdate = () => [
  select('licenseType', 'License type', LICENSE_TYPES, { help: LICENSE_TYPE_HELP }),
  sessions(false), quantityField(false), volume(false), period()
];

export const templateFields = () => [
  num('price', 'Price', { help: 'A price above 0 needs a currency.' }),
  select('currency', 'Currency', CURRENCIES),
  bool('automatic', 'Automatic', { help: 'Every new licensee gets a license from this template.' }),
  bool('hidden', 'Hidden', { help: 'Not offered in the NetLicensing Shop.' }),
  bool('hideLicenses', 'Hide licenses', { help: 'The end customer does not see licenses from this template.' }),
  bool('gracePeriod', 'Grace period', { help: 'Rental and Subscription: the grace period template.' }),
  text('promoCode', 'Promo code', { advanced: true, help: 'Discount model: required. Letters, digits and - _ . @ + & $ :' }),
  select('discountType', 'Discount type', [['Percent', 'PERCENT'], ['Fixed', 'FIX']], { advanced: true, help: 'Discount model: required.' }),
  num('discountAmount', 'Discount amount', { advanced: true, help: 'Discount model: required. Percentage (0-100) or fixed amount.' }),
  select('discountCurrency', 'Discount currency', CURRENCIES, { advanced: true, help: 'Discount model: required for a fixed amount.' }),
  num('minCartTotal', 'Minimum cart total', { advanced: true, help: 'Discount model: smallest cart the promo code applies to.' }),
  date('startDate', 'Discount start date', { advanced: true }),
  date('endDate', 'Discount end date', { advanced: true })
];

export const contactFields = () => [
  field('email', 'email', 'Email'),
  text('fullName', 'Full name'),
  text('companyName', 'Company name'),
  text('address1', 'Address'),
  text('zip', 'ZIP code'),
  text('city', 'City'),
  text('country', 'Country', { help: 'Two-letter country code, such as DE.' })
];

export const licenseeFields = () => [
  text('aliases', 'Aliases', {
    // NetLicensing drops any other text, and the stored aliases with it.
    validate: { pattern: '^\\[\\s*("[^"\\\\]*"(\\s*,\\s*"[^"\\\\]*")*\\s*)?\\]$' },
    help: 'Alternative identifiers of the licensee, as a JSON list such as ["customer-42", "jane@example.com"]. [] removes them all.'
  }),
  bool('markedForTransfer', 'Marked for transfer', { help: 'Allows its licenses to be transferred to another licensee.' }),
  ...contactFields()
];

const FROM_TEMPLATE = ' A new license takes it from the template if empty.';

export const licenseFields = () => [
  date('startDate', 'Start date', { help: 'Required when you create a Rental license, or a non-automatic Subscription license, of type Time volume.' }),
  text('parentFeature', 'Parent feature', { help: 'Required when you create a Rental license of type Time volume: number of the Feature license this one extends.' }),
  quantityField(false, FROM_TEMPLATE),
  volume(false, FROM_TEMPLATE),
  period(),
  uint('usedQuantity', 'Used quantity', { advanced: true, help: 'PayPerUse: quantity already used.' }),
  { ...sessions(false, FROM_TEMPLATE), advanced: true },
  bool('hidden', 'Hidden', { advanced: true, help: `Hidden from the end customer.${FROM_TEMPLATE}` }),
  bool('gracePeriod', 'Grace period', { advanced: true, help: 'Rental and Subscription: a grace period license.' }),
  text('transactionNumber', 'Transaction number', { advanced: true, help: 'Existing transaction to link the license to.' })
];

export const bundleFields = () => [
  num('price', 'Price', { help: 'A price above 0 needs a currency.' }),
  select('currency', 'Currency', CURRENCIES),
  text('description', 'Description', { multiline: true })
];

// The wiki's "Update transaction" example sends CANCELLED; the OpenAPI description lists only the others.
export const transactionStatus = (options) =>
  select('status', 'Status', [['Pending', 'PENDING'], ['Closed', 'CLOSED'], ['Cancelled', 'CANCELLED']], options);
// The other sources are set by NetLicensing itself.
export const transactionSource = (options) => select('source', 'Source', [['Shop', 'SHOP']], options);

export const transactionFields = () => [
  text('licenseeNumber', 'Licensee number'),
  num('grandTotal', 'Grand total'),
  num('discount', 'Discount'),
  select('currency', 'Currency', CURRENCIES)
  // No dates: NetLicensing sets the created and closed dates and ignores them in requests.
];

export const limit = {
  name: 'limit',
  type: 'uinteger',
  label: 'Limit',
  default: 10,
  validate: { min: 1 },
  help: 'Maximum number of results in one run. Leave empty for all. Make reads at most 3,200 records in one run, and Match properties and Email compare only those.'
};

const NO_SEPARATOR = '^[^;=]*$';

export const matchProperties = {
  name: 'matchProperties',
  type: 'array',
  label: 'Match properties',
  validate: { maxItems: CUSTOM_SLOTS },
  spec: [
    { name: 'name', type: 'text', label: 'Property', required: true, validate: { pattern: NO_SEPARATOR } },
    { name: 'value', type: 'text', label: 'Value', required: true }
  ],
  help: `Returns only entries whose properties have exactly these values, such as your own order ID. Property names are case-sensitive. Up to ${CUSTOM_SLOTS}. The app compares them after reading, so a search can take several requests.`
};

/** Report filters are passed to NetLicensing as they are. */
export const customFilters = {
  name: 'customFilters',
  type: 'array',
  label: 'Other filters',
  advanced: true,
  validate: { maxItems: CUSTOM_SLOTS },
  spec: [
    { name: 'name', type: 'text', label: 'Filter', required: true, validate: { pattern: NO_SEPARATOR } },
    { name: 'value', type: 'text', label: 'Value', required: true, validate: { pattern: '^[^;]*$' } }
  ],
  help: 'Further report filters, such as unit.'
};

export const sortFields = [
  { name: 'sortBy', type: 'text', label: 'Sort by', advanced: true, validate: { pattern: NO_SEPARATOR }, help: 'Property to sort by, such as number. NetLicensing rejects properties it cannot sort by.' },
  { name: 'sortDirection', type: 'select', label: 'Sort direction', advanced: true, options: choices([['Ascending', 'ASC'], ['Descending', 'DESC']]) }
];
