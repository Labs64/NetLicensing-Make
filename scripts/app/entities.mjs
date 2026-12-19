// What each NetLicensing entity looks like as module output: expressions, interface and sample
// come from one list per entity, so they cannot drift apart.
import { prop, props, typed } from './iml.mjs';

const INTERFACE_TYPE = { csv: 'array', url: 'url', email: 'email' };

/**
 * @param name   output name
 * @param type   text, boolean, number, date, csv, url or email
 * @param sample example value in the output type
 * @param from   property name in the API, when it differs
 */
const f = (name, label, type, sample, from = name) => ({ name, label, type, sample, from });

const number = (label) => f('number', label, 'text', 'N-001');
const active = f('active', 'Active', 'boolean', true);
const inUse = f('inUse', 'In use', 'boolean', false);
const name = (sample) => f('name', 'Name', 'text', sample);
const price = f('price', 'Price', 'number', 9.99);
const currency = f('currency', 'Currency', 'text', 'EUR');
const maxSessions = f('maxSessions', 'Max sessions', 'number', 5);
const quantity = f('quantity', 'Quantity', 'number', 10);
const timeVolume = f('timeVolume', 'Time volume', 'number', 1);
const timeVolumePeriod = f('timeVolumePeriod', 'Time volume period', 'text', 'MONTH');
const gracePeriod = f('gracePeriod', 'Grace period', 'boolean', false);
const hidden = f('hidden', 'Hidden', 'boolean', false);
const startDate = f('startDate', 'Start date', 'date', '2026-09-01T00:00:00.000Z');
const ref = (field, label, sample) => f(field, label, 'text', sample);

const PROPERTIES = {
  name: 'properties',
  type: 'collection',
  label: 'Properties',
  help: 'All NetLicensing properties as text, including your custom properties.'
};

const LISTS = {
  name: 'lists',
  type: 'array',
  label: 'Lists',
  help: 'Nested entries, for example the volume discounts of a product. Each entry has a name and properties.',
  spec: { type: 'any' }
};

/** Sample value as the API sends it: text. */
const wire = (value) => (Array.isArray(value) ? value.join(',') : String(value));

function entity(fields, { properties = true, omit = [], lists, masked = {} } = {}) {
  const output = (item) => ({
    ...Object.fromEntries(fields.map((field) => [
      field.name,
      masked[field.name] ? masked[field.name](item) : typed(prop(item, field.from), field.type)
    ])),
    ...(properties && {
      properties: omit.length
        ? `{{omit(${props(item)}, ${omit.map((key) => `'${key}'`).join(', ')})}}`
        : `{{${props(item)}}}`
    }),
    ...(lists && { lists: `{{ifempty(${item}.list, emptyarray)}}` })
  });
  const iface = [
    ...fields.map(({ name: fieldName, label, type }) => ({
      name: fieldName,
      label,
      type: INTERFACE_TYPE[type] ?? type,
      ...(type === 'csv' && { spec: { type: 'text' } })
    })),
    ...(properties ? [PROPERTIES] : []),
    ...(lists ? [LISTS] : [])
  ];
  const values = Object.fromEntries(fields.map((field) => [field.name, field.sample]));
  const sample = {
    ...values,
    ...(properties && {
      properties: Object.fromEntries(fields.filter((field) => !omit.includes(field.from))
        .map((field) => [field.from, wire(field.sample)]))
    }),
    ...(lists && { lists })
  };
  /** An item as the API returns it, carrying the sample values. */
  const item = (type) => ({
    type,
    property: fields.map((field) => ({ name: field.from, value: wire(field.sample) })),
    list: lists ?? []
  });
  return { fields, output, interface: iface, sample, item };
}

/** Hides the token in the address of a Make webhook: whoever knows it can start the scenario. */
const maskedEndpoint = (item) => {
  const endpoint = prop(item, 'endpoint');
  // Both kinds of Make zone that the uploader accepts.
  const cut = (host, otherwise) => `if(contains(ifempty(${endpoint}, ''), '${host}'), substring(${endpoint}, 0, indexOf(${endpoint}, '${host}') + ${host.length}) + '***', ${otherwise})`;
  return `{{${cut('.make.com/', cut('.make.celonis.com/', endpoint))}}}`;
};

export const entities = {
  product: entity([
    number('Product number'), active, name('Example Product'),
    f('version', 'Version', 'text', '1.0'),
    f('description', 'Description', 'text', 'Example product description.'),
    f('licenseeAutoCreate', 'Auto-create licensees', 'boolean', false),
    f('licensingInfo', 'Licensing information', 'text', 'Shown to customers.'),
    f('licenseeSecretMode', 'Licensee secret mode', 'text', 'PREDEFINED'),
    f('vatMode', 'VAT mode', 'text', 'GROSS'),
    inUse
  ], {
    lists: [{ name: 'discount', property: [{ name: 'totalPrice', value: '100.00' }, { name: 'currency', value: 'EUR' }, { name: 'amountPercent', value: '10' }] }]
  }),

  productModule: entity([
    number('Product module number'), active, name('Subscription Module'),
    ref('productNumber', 'Product number', 'P-001'),
    f('licensingModel', 'Licensing model', 'text', 'Subscription'),
    f('maxCheckoutValidity', 'Max checkout validity', 'number', 3600),
    f('yellowThreshold', 'Yellow threshold', 'number', 30),
    f('redThreshold', 'Red threshold', 'number', 7),
    f('nodeSecretMode', 'Node secret mode', 'text', 'CLIENT'),
    inUse
  ]),

  licenseTemplate: entity([
    number('License template number'), active, name('Monthly Subscription'),
    f('licenseType', 'License type', 'text', 'TIMEVOLUME'),
    price, currency,
    f('automatic', 'Automatic', 'boolean', false),
    hidden,
    f('hideLicenses', 'Hide licenses', 'boolean', false),
    gracePeriod, timeVolume, timeVolumePeriod, maxSessions, quantity,
    ref('productModuleNumber', 'Product module number', 'PM-001'),
    f('productModuleName', 'Product module name', 'text', 'Subscription Module'),
    f('promoCode', 'Promo code', 'text', 'SAVE10'),
    f('discountType', 'Discount type', 'text', 'PERCENT'),
    f('discountAmount', 'Discount amount', 'number', 10),
    f('discountCurrency', 'Discount currency', 'text', 'EUR'),
    f('minCartTotal', 'Minimum cart total', 'number', 20),
    startDate,
    f('endDate', 'End date', 'date', '2026-12-31T00:00:00.000Z'),
    inUse
  ]),

  licensee: entity([
    number('Licensee number'), active,
    ref('productNumber', 'Product number', 'P-001'),
    name('Example Customer'),
    f('aliases', 'Aliases (JSON list)', 'text', '["customer-42"]'),
    f('markedForTransfer', 'Marked for transfer', 'boolean', false),
    f('warningLevelSummary', 'Warning level summary', 'text', 'GREEN'),
    f('email', 'Email', 'email', 'customer@example.com'),
    f('fullName', 'Full name', 'text', 'Jane Example'),
    f('companyName', 'Company name', 'text', 'Example Ltd'),
    f('address1', 'Address', 'text', '1 Example Street'),
    f('zip', 'ZIP code', 'text', '12345'),
    f('city', 'City', 'text', 'Example City'),
    f('country', 'Country', 'text', 'DE'),
    inUse
  ], {
    // NetLicensing Shop stores the address as `eMail`; the integrations write `email`.
    masked: { email: (item) => `{{ifempty(${prop(item, 'email')}, ${prop(item, 'eMail')})}}` }
  }),

  license: entity([
    number('License number'), active, name('Monthly Subscription'), price, currency, hidden,
    ref('licenseeNumber', 'Licensee number', 'I-001'),
    ref('licenseTemplateNumber', 'License template number', 'LT-001'),
    ref('productModuleNumber', 'Product module number', 'PM-001'),
    quantity,
    f('usedQuantity', 'Used quantity', 'number', 0),
    timeVolume, timeVolumePeriod, maxSessions, startDate, gracePeriod,
    ref('parentFeature', 'Parent feature', 'L-000'),
    inUse
  ]),

  bundle: entity([
    number('Bundle number'), active, name('Starter Bundle'), price, currency,
    f('description', 'Description', 'text', 'Two licenses in one.'),
    f('licenseTemplateNumbers', 'License template numbers', 'csv', ['LT-001', 'LT-002']),
    ref('productNumber', 'Product number', 'P-001')
  ]),

  token: entity([
    number('Token number'), active,
    f('tokenType', 'Token type', 'text', 'SHOP'),
    f('expirationTime', 'Valid until', 'date', '2026-09-01T00:30:00.000Z'),
    ref('licenseeNumber', 'Licensee number', 'I-001'),
    ref('productNumber', 'Product number', 'P-001'),
    f('apiKeyRole', 'API key role', 'text', 'ROLE_APIKEY_LICENSEE'),
    ref('vendorNumber', 'Vendor number', 'V-001'),
    ref('bundleNumber', 'Bundle number', 'B-001'),
    ref('licenseTemplateNumber', 'License template number', 'LT-001'),
    f('shopURL', 'Shop URL', 'url', 'https://go.netlicensing.io/shop/v2/?shoptoken=00000000'),
    f('customerPortalURL', 'Customer portal URL', 'url', 'https://ui.netlicensing.io/#/portal?token=00000000'),
    f('successURL', 'Success URL', 'url', 'https://example.com/thanks'),
    f('cancelURL', 'Cancel URL', 'url', 'https://example.com/cancel')
  ], { omit: ['privateKey'] }),

  transaction: entity([
    number('Transaction number'), active,
    f('status', 'Status', 'text', 'CLOSED'),
    f('source', 'Source', 'text', 'SHOP'),
    f('grandTotal', 'Grand total', 'number', 9.99),
    f('discount', 'Discount', 'number', 0),
    currency,
    f('paymentMethod', 'Payment method', 'text', 'PAYPAL'),
    ref('licenseeNumber', 'Licensee number', 'I-001'),
    f('dateCreated', 'Date created', 'date', '2026-09-19T04:30:00.000Z', 'datecreated'),
    f('dateClosed', 'Date closed', 'date', '2026-09-19T04:31:00.000Z', 'dateclosed'),
    inUse
  ], {
    lists: [{ name: 'licenseTransactionJoin', property: [{ name: 'licenseNumber', value: 'L-001' }, { name: 'transactionNumber', value: 'T-001' }] }]
  }),

  notification: entity([
    number('Notification number'), active, name('Sync CRM'),
    f('events', 'Events', 'csv', ['LICENSE_CREATED']),
    f('protocol', 'Protocol', 'text', 'WEBHOOK'),
    f('endpoint', 'Endpoint', 'text', 'https://example.com/hook'),
    f('payload', 'Payload', 'text', '{$}')
  ], { omit: ['endpoint'], masked: { endpoint: maskedEndpoint } }),

  // Payment methods hold gateway credentials, so only these fields are returned.
  paymentMethod: entity([
    f('number', 'Payment method number', 'text', 'PAYPAL'), active,
    f('paypalSubject', 'PayPal subject', 'text', 'billing@example.com', 'paypal.subject'),
    f('stripePublishableKey', 'Stripe publishable key', 'text', 'pk_live_example', 'stripe.publishableKey'),
    f('stripeUserId', 'Stripe user ID', 'text', 'acct_example', 'stripe.userId')
  ], { properties: false }),

  country: entity([
    f('code', 'Code', 'text', 'DE'), name('Germany'),
    f('vatPercent', 'VAT percent', 'number', 19),
    f('isEu', 'In the EU', 'boolean', true)
  ], { properties: false }),

  currency: entity([name('EUR')], { properties: false }),
  licenseType: entity([name('FEATURE')], { properties: false }),
  licensingModel: entity([name('Subscription')], { properties: false })
};
