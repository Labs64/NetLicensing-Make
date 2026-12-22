// Every module of the app. Each is defined under its entity; `groups`, the order of the module
// picker, is arranged at the end.
import * as F from './fields.mjs';
import { entities } from './entities.mjs';
import {
  chosenClause, customClauses, DEFAULT_BASE_URL, customProperties, equalsClause, matchesEmail, matchesProperties,
  NOTIFICATION_READ, NOTIFICATION_WRITE, pagedList, prop, props, SANITIZE, segment, typed, valid
} from './iml.mjs';

export const groups = [];
export const modules = {};

const FIRST = 'body.items.item[1]';

function group(label) {
  groups.push({ label, modules: [] });
}

/** Lowest API key role, as the REST API reference lists it. */
const role = (name) => (name ? ` API key role: ${name}${name === 'Admin' ? '' : ' or higher'}.` : '');

function define(name, { type, label, description, crud, expect = [], parameters = [], communication, iface, sample, ...rest }) {
  if (modules[name]) throw new Error(`Module ${name} is defined twice`);
  modules[name] = {
    type, label, description, crud,
    connection: rest.connection === null ? null : 'netlicensing',
    webhook: rest.webhook ?? null,
    code: {
      communication,
      staticParams: F.strip(parameters),
      mappableParams: F.strip(expect),
      interface: iface,
      samples: sample,
      ...(rest.epoch && { epoch: rest.epoch })
    }
  };
  groups.at(-1).modules.push(name);
}

// --- Module factories -------------------------------------------------------------------------

/** A list of entities with filters, sorting and paging. */
function search(name, { entity, path, label, description, apiRole, filters = [], sort = true }) {
  const fields = filters.map((filter) => filter.field);
  // Only filters NetLicensing applies are sent, as seen on the live API on 2026-12-22. The API description
  // documents `tokenType`, `shopOnly` and the licensee of a transaction, not `active` or the other parents.
  const clauses = filters.map((filter) => filter.clause).filter(Boolean);
  // What NetLicensing cannot filter on, the app compares after reading.
  const matches = filters.map((filter) => filter.match).filter(Boolean);
  if (sort) clauses.push(equalsClause('sortorder', 'parameters.sortBy'), equalsClause('sortdirection', 'parameters.sortDirection'));
  const secrets = { token: ['response.body.items'], notification: NOTIFICATION_READ }[entity];
  const log = secrets ? { log: { sanitize: [...SANITIZE, ...secrets] } } : {};
  define(name, {
    type: 'search', label, description: `${description}${role(apiRole)}`,
    expect: [...fields, F.matchProperties, ...(sort ? F.sortFields : []), F.limit],
    communication: {
      ...pagedList(path, clauses),
      ...log,
      response: {
        valid, limit: '{{parameters.limit}}', output: entities[entity].output('item'),
        iterate: { container: '{{body.items.item}}', condition: matchesProperties(matches) }
      }
    },
    iface: entities[entity].interface,
    sample: entities[entity].sample
  });
}

const parentFilter = (selector, label, key, rpc) => {
  const entry = label.toLowerCase();
  return {
    field: F.narrowing(selector, label, [`Any ${entry}`, `One ${entry}`], F.pick(key, `${label} number`, rpc)),
    clause: chosenClause(selector, key)
  };
};
const activeFilter = {
  field: F.select('active', 'Active', [['Any', 'any'], ['Active', 'true'], ['Inactive', 'false']], { default: 'any' }),
  clause: "if(parameters.active && parameters.active !== 'any', ';active=' + parameters.active, '')"
};

/** The field that names the entry an operation works on. */
const target = (idName, label, rpc) => (rpc
  ? F.pick(idName, label, rpc, { required: true, mode: 'edit', wire: false })
  : F.text(idName, label, { required: true, wire: false }));

function action(name, { entity, label, description, apiRole, crud, expect, method = 'GET', path, body, qs, log, output, iface, sample }) {
  define(name, {
    type: 'action', label, description: `${description}${role(apiRole)}`, crud, expect,
    communication: {
      url: path,
      method,
      ...(method === 'POST' && { type: 'urlencoded' }),
      ...(qs && { qs }),
      ...(body && { body }),
      ...(log && { log: { sanitize: [...SANITIZE, ...log] } }),
      response: { valid, output: output ?? entities[entity].output(FIRST) }
    },
    iface: iface ?? entities[entity].interface,
    sample: sample ?? entities[entity].sample
  });
}

const get = (name, entity, path, idName, idLabel, rpc, label, description, apiRole, options = {}) =>
  action(name, {
    entity, label, description, apiRole, crud: 'read',
    expect: [target(idName, idLabel, rpc)],
    path: `${path}/${segment(idName)}`,
    ...options
  });

const create = (name, { entity, path, label, description, apiRole, expect, log }) =>
  action(name, {
    entity, label, description, apiRole, crud: 'create', method: 'POST', path, log,
    expect: [...expect, F.custom],
    body: { '{{...}}': customProperties, ...F.sends(expect) }
  });

const update = (name, { entity, path, idName, idLabel, rpc, label, description, apiRole, expect, log }) =>
  action(name, {
    entity, label, description: `${description} Fields you leave empty stay unchanged.`, apiRole, crud: 'update',
    method: 'POST', path: `${path}/${segment(idName)}`, log,
    expect: [target(idName, idLabel, rpc), ...expect, F.custom],
    body: { '{{...}}': customProperties, ...F.sends(expect) }
  });

const setActive = (name, { entity, path, idName, idLabel, rpc, label, description, value }) =>
  action(name, {
    entity, label, description, apiRole: 'Operation', crud: 'update', method: 'POST',
    expect: [target(idName, idLabel, rpc)],
    path: `${path}/${segment(idName)}`,
    body: { active: value }
  });

const DELETED_INTERFACE = [
  { name: 'number', type: 'text', label: 'Number' },
  { name: 'deleted', type: 'boolean', label: 'Deleted' }
];

/** `cascade`: what else the deletion can take with it, when the user asks for that. */
function remove(name, { path, idName, idLabel, rpc, label, description, apiRole, cascade, log }) {
  action(name, {
    label, description, apiRole, crud: 'delete', method: 'DELETE', log,
    expect: [
      target(idName, idLabel, rpc),
      ...(cascade ? [F.bool('forceCascade', 'Force cascade', {
        default: false, wire: false,
        help: `${cascade} This cannot be undone.`
      })] : [])
    ],
    path: `${path}/${segment(idName)}`,
    ...(cascade && { qs: { forceCascade: "{{if(parameters.forceCascade, 'true', 'false')}}" } }),
    output: { number: `{{parameters.${idName}}}`, deleted: true },
    iface: DELETED_INTERFACE,
    sample: { number: 'N-001', deleted: true }
  });
}

const success = (idName, extra = {}) => ({
  output: { number: `{{parameters.${idName}}}`, success: true, ...extra },
  iface: [{ name: 'number', type: 'text', label: 'Number' }, { name: 'success', type: 'boolean', label: 'Success' }],
  sample: { number: 'N-001', success: true }
});

// --- Products ---------------------------------------------------------------------------------

const PRODUCT = { entity: 'product', path: '/product', idName: 'productNumber', idLabel: 'Product number', rpc: 'listProducts' };

group('Products');
search('listProducts', { ...PRODUCT, label: 'Search products', description: 'Searches your products.', apiRole: 'Licensee', filters: [activeFilter] });
get('getProduct', 'product', '/product', 'productNumber', 'Product number', 'listProducts', 'Get a product', 'Gets one product.', 'Licensee');
create('createProduct', {
  ...PRODUCT, label: 'Create a product', description: 'Creates a product.', apiRole: 'Maintenance',
  expect: [F.named(true), F.activeCreate, F.newNumber, ...F.productFields()]
});
update('updateProduct', {
  ...PRODUCT, label: 'Update a product', description: 'Changes fields of a product.', apiRole: 'Maintenance',
  expect: [F.named(false), F.active, F.rename, ...F.productFields()]
});

// The API takes one `discount` parameter per volume discount. A JSON body cannot repeat a key,
// so the form body is written here, with the characters of the values encoded.
const discounts = "replace(replace(replace(replace(replace(join(ifempty(parameters.discounts, emptyarray), '|'), '%', '%25'), '&', '%26'), '+', '%2B'), ';', '%3B'), '|', '&discount=')";
const removeDiscounts = "parameters.discountAction === 'remove'";
define('updateProductDiscounts', {
  type: 'action', crud: 'update',
  label: 'Update the volume discounts of a product',
  description: `Replaces or removes all volume discounts of a product.${role('Maintenance')}`,
  expect: [
    target('productNumber', 'Product number', 'listProducts'),
    F.select('discountAction', 'What to do', [
      {
        label: 'Replace with the discounts below', value: 'replace', nested: [{
          name: 'discounts', type: 'array', label: 'Volume discounts', required: true, validate: { minItems: 1 },
          spec: { type: 'text', label: 'Discount', required: true, validate: { pattern: '^\\d+(\\.\\d+)?;(EUR|USD);\\d+(\\.\\d+)?%?$' } },
          help: 'totalPrice;currency;amount, such as 100.00;EUR;10% (percent) or 50.00;USD;5.00 (fixed). These replace every existing discount.'
        }]
      },
      { label: 'Remove all discounts', value: 'remove' }
    ], { required: true, default: 'replace' })
  ],
  communication: {
    url: `/product/${segment('productNumber')}`,
    method: 'POST',
    type: 'text',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    // Nothing is sent for an empty list: a value mapped from an earlier module must not wipe the discounts.
    // The default output keeps the route going; a skipped request alone would return nothing.
    condition: {
      condition: `{{${removeDiscounts} || length(join(ifempty(parameters.discounts, emptyarray), '')) > 0}}`,
      default: { number: '{{parameters.productNumber}}' }
    },
    body: `{{if(${removeDiscounts}, 'discount=', 'discount=' + ${discounts})}}`,
    response: { valid, output: entities.product.output(FIRST) }
  },
  iface: entities.product.interface,
  sample: entities.product.sample
});

remove('deleteProduct', { ...PRODUCT, label: 'Delete a product', description: 'Deletes a product permanently. To keep its records, turn off Active with Update a product instead.', apiRole: 'Maintenance',
  cascade: 'Also deletes everything that depends on this product, which can include its product modules, license templates, customers and their licenses.' });

action('resolveDiscount', {
  entity: 'licenseTemplate', label: 'Get the discount of a promo code', description: 'Gets the discount license template that matches a promo code of a product.', apiRole: 'Licensee',
  crud: 'read', method: 'POST',
  expect: [
    target('productNumber', 'Product number', 'listProducts'),
    F.text('promoCode', 'Promo code', { required: true, wire: false }),
    F.num('cartTotal', 'Cart total', { help: 'Some discounts apply only from a minimum cart total.' })
  ],
  path: `/product/${segment('productNumber')}/discount/${segment('promoCode')}/resolve`,
  body: { cartTotal: '{{parameters.cartTotal}}' }
});

// --- Product modules --------------------------------------------------------------------------

const MODULE = { entity: 'productModule', path: '/productmodule', idName: 'productModuleNumber', idLabel: 'Product module number', rpc: 'listProductModules' };

group('Product modules');
search('listProductModules', {
  ...MODULE, label: 'Search product modules', description: 'Searches product modules.', apiRole: 'Analytics',
  filters: [activeFilter, parentFilter('byProduct', 'Product', 'productNumber', 'listProducts')]
});
get('getProductModule', 'productModule', '/productmodule', 'productModuleNumber', 'Product module number', 'listProductModules', 'Get a product module', 'Gets one product module.', 'Analytics');
create('createProductModule', {
  ...MODULE, label: 'Create a product module', description: 'Creates a module of a product.', apiRole: 'Maintenance',
  expect: [
    F.pick('productNumber', 'Product number', 'listProducts', { required: true }),
    F.named(true), F.licensingModelCreate, F.activeCreate, F.newNumber
  ]
});
update('updateProductModule', {
  ...MODULE, label: 'Update a product module', description: 'Changes fields of a product module.', apiRole: 'Maintenance',
  expect: [F.named(false), F.active, F.rename, ...F.moduleUpdateFields()]
});
remove('deleteProductModule', { ...MODULE, label: 'Delete a product module', description: 'Deletes a product module permanently. To keep its records, turn off Active with Update a product module instead.', apiRole: 'Maintenance',
  cascade: 'Also deletes what depends on this product module, which can include its license templates and the licenses created from them.' });

define('renderPricingTable', {
  type: 'action', crud: 'read',
  label: 'Get a pricing table',
  description: `Gets the HTML pricing table of a module with the PricingTable model.${role('Analytics')}`,
  expect: [target('productModuleNumber', 'Product module number', 'listProductModules')],
  communication: {
    url: '/licensingmodel/PricingTable/render',
    method: 'GET',
    qs: { productModuleNumber: '{{parameters.productModuleNumber}}' },
    headers: { Accept: 'text/html' },
    response: {
      type: { '*': 'json', '200-299': 'text' },
      // The container of the table, see https://netlicensing.io/wiki/pricing-table
      valid: { condition: "{{contains(body, 'nlic-pricing-table')}}", message: 'The answer is not a pricing table of NetLicensing. Check the Base URL of the connection.' },
      output: { productModuleNumber: '{{parameters.productModuleNumber}}', html: '{{body}}' }
    }
  },
  iface: [{ name: 'productModuleNumber', type: 'text', label: 'Product module number' }, { name: 'html', type: 'text', label: 'HTML' }],
  sample: { productModuleNumber: 'PM-001', html: '<div class="nlic-pricing-table">...</div>' }
});

// --- License templates ------------------------------------------------------------------------

const TEMPLATE = { entity: 'licenseTemplate', path: '/licensetemplate', idName: 'licenseTemplateNumber', idLabel: 'License template number', rpc: 'listLicenseTemplates' };

group('License templates');
search('listLicenseTemplates', {
  ...TEMPLATE, label: 'Search license templates', description: 'Searches license templates.', apiRole: 'Analytics',
  // No `active` filter: NetLicensing silently ignores it for license templates.
  filters: [parentFilter('byModule', 'Product module', 'productModuleNumber', 'listProductModules')]
});
get('getLicenseTemplate', 'licenseTemplate', '/licensetemplate', 'licenseTemplateNumber', 'License template number', 'listLicenseTemplates', 'Get a license template', 'Gets one license template.', 'Analytics');
create('createLicenseTemplate', {
  ...TEMPLATE, label: 'Create a license template', description: 'Creates a license template of a product module.', apiRole: 'Maintenance',
  expect: [
    F.pick('productModuleNumber', 'Product module number', 'listProductModules', { required: true }),
    F.named(true), F.licenseTypeCreate, F.activeCreate, F.newNumber, ...F.templateFields()
  ]
});
update('updateLicenseTemplate', {
  ...TEMPLATE, label: 'Update a license template', description: 'Changes fields of a license template.', apiRole: 'Maintenance',
  expect: [F.named(false), F.active, F.rename, ...F.licenseTypeUpdate(), ...F.templateFields()]
});
remove('deleteLicenseTemplate', { ...TEMPLATE, label: 'Delete a license template', description: 'Deletes a license template permanently. To keep the record, turn off Active with Update a license template instead.', apiRole: 'Maintenance',
  cascade: 'Also deletes what depends on this license template, which can include the licenses created from it.' });

// --- Licensees --------------------------------------------------------------------------------

const LICENSEE = { entity: 'licensee', path: '/licensee', idName: 'licenseeNumber', idLabel: 'Licensee number', rpc: 'listLicensees' };

group('Licensees');
search('listLicensees', {
  ...LICENSEE, label: 'Search licensees', description: 'Searches your customers.', apiRole: 'Analytics',
  filters: [
    activeFilter,
    parentFilter('byProduct', 'Product', 'productNumber', 'listProducts'),
    {
      field: F.narrowing('byEmail', 'Email', ['Any email', 'This email'],
        { name: 'email', type: 'email', label: 'Email address', help: 'Finds the customers with this email address, in any letter case.' }),
      match: matchesEmail()
    }
  ]
});
get('getLicensee', 'licensee', '/licensee', 'licenseeNumber', 'Licensee number', 'listLicensees', 'Get a licensee', 'Gets one customer.', 'Licensee');
create('createLicensee', {
  ...LICENSEE, label: 'Create a licensee', description: 'Creates a customer of a product.', apiRole: 'Operation',
  expect: [
    F.pick('productNumber', 'Product number', 'listProducts', { required: true }),
    F.newNumber, F.named(false), F.activeCreate, ...F.licenseeFields()
  ]
});
update('updateLicensee', {
  ...LICENSEE, label: 'Update a licensee', description: 'Changes the name, contact details or properties of a customer.', apiRole: 'Operation',
  expect: [F.named(false), F.active, F.rename, ...F.licenseeFields()]
});
remove('deleteLicensee', { ...LICENSEE, label: 'Delete a licensee', description: 'Deletes a customer permanently. To block the customer and keep the records, use Deactivate a licensee instead.', apiRole: 'Operation',
  cascade: 'Also deletes what depends on this customer, which can include all of their licenses.' });
setActive('activateLicensee', { ...LICENSEE, label: 'Activate a licensee', description: 'Unblocks a customer.', value: 'true' });
setActive('deactivateLicensee', { ...LICENSEE, label: 'Deactivate a licensee', description: 'Blocks a customer: no validation and no new licenses.', value: 'false' });

action('transferLicenses', {
  label: 'Transfer licenses', description: 'Moves the licenses of another licensee to this one. NetLicensing then deletes that source licensee.', apiRole: 'Licensee', crud: 'update', method: 'POST',
  expect: [
    target('licenseeNumber', 'Licensee number (receives)', 'listLicensees'),
    F.pick('sourceLicenseeNumber', 'Source licensee number (gives)', 'listLicensees', {
      required: true, mode: 'edit', help: 'Must be marked for transfer and belong to the same product. It is deleted after the transfer.'
    })
  ],
  path: `/licensee/${segment('licenseeNumber')}/transfer`,
  body: { sourceLicenseeNumber: '{{parameters.sourceLicenseeNumber}}' },
  ...success('licenseeNumber')
});

// Several modules are sent with a numeric suffix: productModuleNumber0, sessionId0, ...
export const VALIDATION_SLOTS = 10;
const VALIDATION_PARAMS = ['productModuleNumber', 'sessionId', 'action', 'maxCheckoutValidity', 'nodeSecret', 'usedQuantity', 'reserveQuantity'];
const validationSlots = Object.fromEntries(Array.from({ length: VALIDATION_SLOTS }, (_, index) =>
  VALIDATION_PARAMS.map((param) => [`${param}${index}`, `{{get(get(parameters.modules, ${index + 1}), '${param}')}}`])).flat());

// A validation answers with one item per product module. Feature based models add one nested
// list per feature, named by the feature number, and may or may not report `valid` on the module.
const moduleFlag = prop('item', 'valid');
const featureFlags = "map(flatten(map(ifempty(item.list, emptyarray), 'property')), 'value', 'name', 'valid')";
const chosenFeatureFlags = "map(flatten(map(ifempty(item.list, emptyarray), 'property', 'name', parameters.featureNumber)), 'value', 'name', 'valid')";
// Fails closed. A module with features is usable only if at least one of them is valid: for
// MultiFeature, NetLicensing can report the module as valid when no feature is licensed.
const moduleValid = `${moduleFlag} !== 'false' && if(length(${featureFlags}) > 0, contains(${featureFlags}, 'true'), ${moduleFlag} === 'true')`;

/** Properties of a module result that get a typed field of their own: name, label, type, sample. */
const MODULE_FIELDS = [
  ['productModuleNumber', 'Product module number', 'text', 'PM-001'],
  ['productModuleName', 'Product module name', 'text', 'Subscription Module'],
  ['licensingModel', 'Licensing model', 'text', 'Subscription'],
  ['warningLevel', 'Warning level', 'text', 'GREEN'],
  ['expires', 'Expires', 'date', '2026-12-31T00:00:00.000Z'],
  ['evaluation', 'Evaluation (trial)', 'boolean'],
  ['evaluationExpires', 'Trial expires', 'date'],
  ['expirationTimestamp', 'Floating session expires', 'date'],
  ['remainingQuantity', 'Remaining quantity', 'number'],
  ['quota', 'Quota', 'number'],
  ['pricingPlanId', 'Pricing plan ID', 'text'],
  ['pricingPlanName', 'Pricing plan name', 'text']
];
const PROPERTY_ARRAY = {
  type: 'array',
  label: 'Properties',
  spec: [{ name: 'name', type: 'text', label: 'Name' }, { name: 'value', type: 'text', label: 'Value' }]
};
const MODULE_RESULT = [
  { name: 'valid', type: 'boolean', label: 'Valid', help: 'For a module with features: at least one feature is valid.' },
  { name: 'featureValid', type: 'boolean', label: 'Checked feature valid' },
  ...MODULE_FIELDS.map(([name, label, type]) => ({ name, type, label })),
  {
    name: 'features', type: 'array', label: 'Features',
    help: 'Rental, MultiFeature and PricingTable modules: one entry per feature, named by the feature number.',
    spec: [{ name: 'name', type: 'text', label: 'Feature number' }, { name: 'property', ...PROPERTY_ARRAY }]
  },
  { name: 'properties', type: 'collection', label: 'All properties' }
];
const moduleOutput = {
  valid: `{{${moduleValid}}}`,
  // Only for modules that have the feature, and never for a module reported as invalid.
  featureValid: `{{if(parameters.featureNumber && length(${chosenFeatureFlags}) > 0, ${moduleFlag} !== 'false' && contains(${chosenFeatureFlags}, 'true'), undefined)}}`,
  ...Object.fromEntries(MODULE_FIELDS.map(([name, , type]) => [name, typed(prop('item', name), type)])),
  features: '{{ifempty(item.list, emptyarray)}}',
  properties: `{{${props('item')}}}`
};
const sampleModule = {
  valid: true,
  ...Object.fromEntries(MODULE_FIELDS.filter((field) => field[3] !== undefined).map(([name, , , sample]) => [name, sample])),
  features: []
};
const modulesResult = 'ifempty(output, emptyarray)';

define('validateLicensee', {
  type: 'action', crud: 'read',
  label: 'Validate a licensee',
  description: `Checks what a customer is allowed to use. Can start a trial or use up quota, unless Dry run is on.${role('Licensee')}`,
  expect: [
    F.text('licenseeNumber', 'Licensee number', { required: true }),
    F.pick('checkedModuleNumber', 'Module to check', 'listProductModules', { help: 'The output Checked module valid then says whether the customer may use this product module. A Licensee key cannot load this list: map the module number instead.' }),
    F.pick('productNumber', 'Product number', 'listProducts', { help: 'Needed only when the licensee is new and the product creates licensees automatically.' }),
    F.text('licenseeName', 'Licensee name', { help: 'Name of a licensee that is created automatically.' }),
    F.bool('dryRun', 'Dry run', { default: false, help: 'No checkout, node binding or quota use. An unknown licensee is still created if you choose a product that creates licensees automatically.' }),
    F.bool('forOfflineUse', 'For offline use', { default: false }),
    {
      name: 'modules', type: 'array', label: 'Module parameters', validate: { maxItems: VALIDATION_SLOTS },
      help: 'Input that some licensing models need: Floating (Session ID and Action), NodeLocked (Node secret), PayPerUse (Used or Reserve quantity).',
      spec: [
        { name: 'productModuleNumber', type: 'select', label: 'Product module number', required: true, options: 'rpc://listProductModules' },
        { name: 'sessionId', type: 'text', label: 'Session ID' },
        { name: 'action', type: 'select', label: 'Floating action', options: [{ label: 'Check out', value: 'checkOut' }, { label: 'Check in', value: 'checkIn' }] },
        { name: 'maxCheckoutValidity', type: 'uinteger', label: 'Max checkout validity (seconds)' },
        { name: 'nodeSecret', type: 'password', label: 'Node secret' },
        { name: 'usedQuantity', type: 'uinteger', label: 'Used quantity', help: 'PayPerUse: records uses. Do not send together with Reserve quantity.' },
        { name: 'reserveQuantity', type: 'uinteger', label: 'Reserve quantity', help: 'PayPerUse: reserves uses.' }
      ]
    },
    F.text('featureNumber', 'Feature to check', { help: 'Number of one feature of a Rental, MultiFeature or PricingTable module. The output then says whether it is licensed. If several modules use the number, all of them must license it.' }),
    F.custom,
    F.password('licenseeSecret', 'Licensee secret (deprecated)', { advanced: true })
  ],
  communication: {
    url: `/licensee/${segment('licenseeNumber')}/validate`,
    method: 'POST',
    type: 'urlencoded',
    log: {
      sanitize: [...SANITIZE, 'request.body.licenseeSecret',
        ...Array.from({ length: VALIDATION_SLOTS }, (_, i) => `request.body.nodeSecret${i}`)]
    },
    body: {
      '{{...}}': customProperties,
      productNumber: '{{parameters.productNumber}}',
      licenseeName: '{{parameters.licenseeName}}',
      licenseeSecret: '{{parameters.licenseeSecret}}',
      dryRun: "{{if(parameters.dryRun, 'true', undefined)}}",
      forOfflineUse: "{{if(parameters.forOfflineUse, 'true', undefined)}}",
      ...validationSlots
    },
    response: {
      valid,
      iterate: { container: '{{body.items.item}}', condition: "{{item.type === 'ProductModuleValidation'}}" },
      output: moduleOutput,
      wrapper: {
        licenseeNumber: '{{parameters.licenseeNumber}}',
        allValid: `{{length(${modulesResult}) > 0 && !contains(map(${modulesResult}, 'valid'), false)}}`,
        // False when the answer does not list the module.
        checkedModuleValid: `{{if(parameters.checkedModuleNumber, contains(map(${modulesResult}, 'valid', 'productModuleNumber', parameters.checkedModuleNumber), true) && !contains(map(${modulesResult}, 'valid', 'productModuleNumber', parameters.checkedModuleNumber), false), undefined)}}`,
        // Several modules may use one number: then all of them must license it.
        featureValid: `{{if(parameters.featureNumber, contains(map(${modulesResult}, 'featureValid'), true) && !contains(map(${modulesResult}, 'featureValid'), false), undefined)}}`,
        ttl: '{{if(body.ttl, parseDate(body.ttl), undefined)}}',
        modules: `{{${modulesResult}}}`,
        infos: '{{ifempty(body.infos.info, emptyarray)}}'
      }
    }
  },
  iface: [
    { name: 'licenseeNumber', type: 'text', label: 'Licensee number' },
    { name: 'allValid', type: 'boolean', label: 'All modules valid' },
    { name: 'checkedModuleValid', type: 'boolean', label: 'Checked module valid' },
    { name: 'featureValid', type: 'boolean', label: 'Checked feature valid' },
    { name: 'ttl', type: 'date', label: 'Valid until (TTL)', help: 'Reuse this result until then.' },
    { name: 'modules', type: 'array', label: 'Product modules', spec: MODULE_RESULT },
    {
      name: 'infos', type: 'array', label: 'Messages',
      spec: [{ name: 'id', type: 'text', label: 'ID' }, { name: 'type', type: 'text', label: 'Type' }, { name: 'value', type: 'text', label: 'Message' }]
    }
  ],
  sample: {
    licenseeNumber: 'I-001',
    allValid: true,
    ttl: '2026-09-19T05:30:00.000Z',
    modules: [sampleModule],
    infos: []
  }
});

const shopFields = [
  F.pick('licenseeNumber', 'Licensee number', 'listLicensees', { mode: 'edit', help: 'Customer who uses the link. Leave empty only if you set a product number.' }),
  F.pick('productNumber', 'Product number', 'listProducts', { help: 'Required when there is no licensee number.' }),
  F.date('expirationTime', 'Valid until', { help: 'With a licensee, the link expires after 30 minutes unless you set this. Set it if you send the link by email.' }),
  F.url('successURL', 'Success URL', { help: 'Page the customer returns to after checkout.' }),
  F.text('successURLTitle', 'Success link title'),
  F.url('cancelURL', 'Cancel URL', { help: 'Page the customer returns to when checkout is cancelled.' }),
  F.text('cancelURLTitle', 'Cancel link title'),
  F.pick('bundleNumber', 'Bundle number', 'listBundles', { help: 'Sell this bundle.' }),
  F.num('bundlePrice', 'Bundle price', { value: "{{if(parameters.bundlePrice || parameters.bundlePrice === 0, formatNumber(parameters.bundlePrice, 2, '.', ''), undefined)}}" }),
  F.text('predefinedShoppingItem', 'Predefined shopping item', { advanced: true }),
  F.custom
];
action('createShopLink', {
  entity: 'token', label: 'Create a shop link', description: 'Creates a NetLicensing Shop link where a customer can buy or renew licenses.',
  apiRole: 'Licensee', crud: 'create', method: 'POST', path: '/token', log: ['response.body.items'],
  expect: shopFields,
  body: { '{{...}}': customProperties, tokenType: 'SHOP', ...F.sends(shopFields) }
});

// --- Licenses ---------------------------------------------------------------------------------

const LICENSE = { entity: 'license', path: '/license', idName: 'licenseNumber', idLabel: 'License number', rpc: 'listLicenses' };

group('Licenses');
search('listLicenses', {
  ...LICENSE, label: 'Search licenses', description: 'Searches licenses.', apiRole: 'Licensee',
  filters: [activeFilter, parentFilter('byLicensee', 'Licensee', 'licenseeNumber', 'listLicensees')]
});
get('getLicense', 'license', '/license', 'licenseNumber', 'License number', 'listLicenses', 'Get a license', 'Gets one license.', 'Licensee');
create('createLicense', {
  ...LICENSE, label: 'Create a license', description: 'Creates a license from a template for a customer.', apiRole: 'Operation',
  expect: [
    F.pick('licenseeNumber', 'Licensee number', 'listLicensees', { required: true }),
    F.pick('licenseTemplateNumber', 'License template number', 'listLicenseTemplates', { required: true }),
    F.text('number', 'Number', { help: 'Your own unique number, such as a payment ID: a repeated run then fails instead of creating a second license.' }),
    F.activeCreate,
    F.named(false, 'Taken from the license template if empty.'),
    ...F.licenseFields()
  ]
});
update('updateLicense', {
  ...LICENSE, label: 'Update a license', description: 'Changes fields of a license.', apiRole: 'Operation',
  expect: [F.named(false), F.active, F.rename, ...F.licenseFields()]
});
remove('deleteLicense', { ...LICENSE, label: 'Delete a license', description: 'Deletes a license permanently. To revoke it and keep the record, use Deactivate a license instead.', apiRole: 'Operation',
  cascade: 'Also deletes what depends on this license.' });
setActive('activateLicense', { ...LICENSE, label: 'Activate a license', description: 'Counts a deactivated license in validation again.', value: 'true' });
setActive('deactivateLicense', { ...LICENSE, label: 'Deactivate a license', description: 'Revokes a license without deleting it.', value: 'false' });

// --- Bundles ----------------------------------------------------------------------------------

const BUNDLE = { entity: 'bundle', path: '/bundle', idName: 'bundleNumber', idLabel: 'Bundle number', rpc: 'listBundles' };
const templateNumbers = (required) => F.multi('licenseTemplateNumbers', 'License template numbers', 'listLicenseTemplates', { required });

group('Bundles');
search('listBundles', { ...BUNDLE, label: 'Search bundles', description: 'Searches license bundles.', apiRole: 'Analytics' });
get('getBundle', 'bundle', '/bundle', 'bundleNumber', 'Bundle number', 'listBundles', 'Get a bundle', 'Gets one bundle.', 'Analytics');
create('createBundle', {
  ...BUNDLE, label: 'Create a bundle', description: 'Creates a bundle of license templates.', apiRole: 'Maintenance',
  expect: [F.named(true), templateNumbers(false), F.activeCreate, F.newNumber, ...F.bundleFields()]
});
update('updateBundle', {
  ...BUNDLE, label: 'Update a bundle', description: 'Changes fields of a bundle.', apiRole: 'Maintenance',
  expect: [F.named(false), templateNumbers(false), F.active, F.rename, ...F.bundleFields()]
});
remove('deleteBundle', { ...BUNDLE, label: 'Delete a bundle', description: 'Deletes a bundle permanently.', apiRole: 'Operation' });

define('obtainBundle', {
  type: 'action', crud: 'create',
  label: 'Obtain a bundle',
  description: `Creates the licenses of a bundle for a customer.${role('Operation')}`,
  expect: [
    target('bundleNumber', 'Bundle number', 'listBundles'),
    F.pick('licenseeNumber', 'Licensee number', 'listLicensees', { required: true }),
    F.text('transactionNumber', 'Transaction number', { help: 'Existing transaction to link the licenses to.' })
  ],
  communication: {
    url: `/bundle/${segment('bundleNumber')}/obtain`,
    method: 'POST',
    type: 'urlencoded',
    body: { licenseeNumber: '{{parameters.licenseeNumber}}', transactionNumber: '{{parameters.transactionNumber}}' },
    response: {
      valid,
      iterate: '{{body.items.item}}',
      output: entities.license.output('item'),
      wrapper: {
        bundleNumber: '{{parameters.bundleNumber}}',
        licenseeNumber: '{{parameters.licenseeNumber}}',
        licenseNumbers: "{{map(ifempty(output, emptyarray), 'number')}}",
        licenses: '{{ifempty(output, emptyarray)}}'
      }
    }
  },
  iface: [
    { name: 'bundleNumber', type: 'text', label: 'Bundle number' },
    { name: 'licenseeNumber', type: 'text', label: 'Licensee number' },
    { name: 'licenseNumbers', type: 'array', label: 'License numbers', spec: { type: 'text' } },
    { name: 'licenses', type: 'array', label: 'Licenses', spec: entities.license.interface }
  ],
  sample: {
    bundleNumber: 'B-001', licenseeNumber: 'I-001', licenseNumbers: ['L-001'],
    licenses: [entities.license.sample]
  }
});

// --- Tokens -----------------------------------------------------------------------------------

group('Tokens');
search('listTokens', {
  entity: 'token', path: '/token', label: 'Search tokens', description: 'Searches shop links, API keys and other tokens.', apiRole: 'Admin',
  filters: [{
    field: F.select('tokenType', 'Token type', F.TOKEN_TYPES),
    clause: equalsClause('tokenType', 'parameters.tokenType')
  }]
});
get('getToken', 'token', '/token', 'tokenNumber', 'Token number', null, 'Get a token', 'Gets one token.', 'Admin', { log: ['response.body.items', 'request.url'] });

const licenseeOfToken = (required) => F.pick('licenseeNumber', 'Licensee number', 'listLicensees', { required, mode: 'edit' });
const tokenFields = [
  F.select('tokenType', 'Token type', [
    {
      label: 'API key', value: 'APIKEY', nested: [
        F.select('apiKeyRole', 'API key role', [
          ['Licensee', 'ROLE_APIKEY_LICENSEE'], ['Analytics', 'ROLE_APIKEY_ANALYTICS'], ['Operation', 'ROLE_APIKEY_OPERATION'],
          ['Maintenance', 'ROLE_APIKEY_MAINTENANCE'], ['Admin', 'ROLE_APIKEY_ADMIN']
        ], { required: true, default: 'ROLE_APIKEY_LICENSEE' }),
        licenseeOfToken(false),
        F.password('privateKey', 'Private key', { help: 'RSA key that signs validation responses, on one line without spaces.' })
      ]
    },
    {
      label: 'Action (customer portal)', value: 'ACTION', nested: [
        licenseeOfToken(true),
        F.select('action', 'Action', [['Licensee login', 'licenseeLogin']], { required: true, default: 'licenseeLogin' })
      ]
    },
    { label: 'Default', value: 'DEFAULT' }
  ], { required: true }),
  F.date('expirationTime', 'Valid until', { help: 'If empty, the default lifetime of the token type applies. API keys do not expire.' }),
  F.activeCreate, F.newNumber,
  F.custom
];
action('createToken', {
  entity: 'token', label: 'Create a token', crud: 'create', method: 'POST', path: '/token',
  description: 'Creates an API key, a customer portal link or a default token; for a shop link use Create a shop link. API key role: Licensee or higher; API keys and default tokens need Admin.',
  log: ['response.body.items', 'request.body.privateKey'],
  expect: tokenFields,
  body: { '{{...}}': customProperties, ...F.sends(tokenFields) }
});
remove('deleteToken', {
  path: '/token', idName: 'tokenNumber', idLabel: 'Token number', rpc: null, label: 'Delete a token',
  description: 'Deletes a token, for example to revoke an API key.', apiRole: 'Admin',
  log: ['request.url'] // the number of an API key token is the key
});

// --- Transactions -----------------------------------------------------------------------------

const TRANSACTION = { entity: 'transaction', path: '/transaction', idName: 'transactionNumber', idLabel: 'Transaction number', rpc: 'listTransactions' };

group('Transactions');
search('listTransactions', {
  ...TRANSACTION, label: 'Search transactions', description: 'Searches transactions, newest first.', apiRole: 'Analytics', sort: false,
  filters: [
    parentFilter('byLicensee', 'Licensee', 'licenseeNumber', 'listLicensees'),
    {
      field: F.bool('shopOnly', 'Shop only', { default: false, help: 'Only transactions made in the NetLicensing Shop.' }),
      clause: "if(parameters.shopOnly, ';shopOnly=true', '')"
    }
  ]
});
get('getTransaction', 'transaction', '/transaction', 'transactionNumber', 'Transaction number', 'listTransactions', 'Get a transaction', 'Gets one transaction.', 'Analytics');
create('createTransaction', {
  ...TRANSACTION, label: 'Create a transaction', description: 'Records a transaction.', apiRole: 'Admin',
  expect: [
    F.transactionStatus({ default: 'PENDING' }),
    F.transactionSource({ default: 'SHOP' }),
    F.activeCreate, F.newNumber, ...F.transactionFields()
  ]
});
update('updateTransaction', {
  ...TRANSACTION, label: 'Update a transaction', description: 'Changes fields of a transaction.', apiRole: 'Admin',
  expect: [F.transactionStatus(), F.transactionSource(), F.active, F.rename, ...F.transactionFields()]
});
action('sendOrderConfirmation', {
  label: 'Send an order confirmation', description: 'Emails the order confirmation of a transaction. This sends a real email.', apiRole: 'Analytics', crud: 'create',
  expect: [target('transactionNumber', 'Transaction number', 'listTransactions')],
  path: `/transaction/${segment('transactionNumber')}/sendorderconfirmation`,
  ...success('transactionNumber')
});

// --- Notifications ----------------------------------------------------------------------------

const NOTIFICATION = { entity: 'notification', path: '/notification', idName: 'notificationNumber', idLabel: 'Notification number', rpc: 'listNotifications' };
const eventsField = (required) => F.multi('events', 'Events', F.EVENTS, { required });
// Reading a notification masks Make webhook addresses. Writing the mask back would break it.
const endpoint = (required) => F.url('endpoint', 'Endpoint', { required, validate: { pattern: '^(?!.*\\*\\*\\*).*$' }, help: 'HTTPS address to notify. A masked address (***) is not accepted.' });
const payload = F.text('payload', 'Payload', { multiline: true, help: 'Template of the body sent with the notification, such as {$} for the standard payload.' });

group('Notifications');
search('listNotifications', { ...NOTIFICATION, label: 'Search notifications', description: 'Searches webhook notifications.', apiRole: 'Admin' });
get('getNotification', 'notification', '/notification', 'notificationNumber', 'Notification number', 'listNotifications', 'Get a notification', 'Gets one webhook notification.', 'Admin', { log: NOTIFICATION_READ });
const notificationFields = [F.named(true), eventsField(true), endpoint(true), payload, F.activeCreate, F.newNumber, F.custom];
action('createNotification', {
  entity: 'notification', label: 'Create a notification', crud: 'create', method: 'POST', path: '/notification', apiRole: 'Admin', log: NOTIFICATION_WRITE,
  description: 'Creates a webhook notification for another system. To start a Make scenario, use Watch events instead.',
  expect: notificationFields,
  body: { '{{...}}': customProperties, protocol: 'WEBHOOK', ...F.sends(notificationFields) }
});
update('updateNotification', {
  ...NOTIFICATION, label: 'Update a notification', description: 'Changes fields of a webhook notification.', apiRole: 'Admin', log: NOTIFICATION_WRITE,
  expect: [F.named(false), eventsField(false), endpoint(false), payload, F.active, F.rename]
});
remove('deleteNotification', { ...NOTIFICATION, label: 'Delete a notification', description: 'Deletes a webhook notification permanently.', apiRole: 'Admin' });

// --- Payment methods --------------------------------------------------------------------------

group('Payment methods');
const paymentLog = ['response.body.items'];
define('listPaymentMethods', {
  type: 'search',
  label: 'List payment methods',
  description: `Lists the payment methods of the NetLicensing Shop.${role('Admin')}`,
  expect: [F.limit],
  communication: {
    ...pagedList('/paymentmethod'),
    log: { sanitize: [...SANITIZE, ...paymentLog] },
    response: { valid, iterate: '{{body.items.item}}', limit: '{{parameters.limit}}', output: entities.paymentMethod.output('item') }
  },
  iface: entities.paymentMethod.interface,
  sample: entities.paymentMethod.sample
});
const paymentTarget = F.select('paymentMethodNumber', 'Payment method', F.PAYMENT_METHODS, { required: true, mode: 'edit', wire: false });
action('getPaymentMethod', {
  entity: 'paymentMethod', label: 'Get a payment method', description: 'Gets one payment method.', apiRole: 'Admin', crud: 'read',
  expect: [paymentTarget], path: `/paymentmethod/${segment('paymentMethodNumber')}`, log: paymentLog
});
action('updatePaymentMethod', {
  entity: 'paymentMethod', label: 'Update a payment method', description: 'Turns a payment method on or off.', apiRole: 'Admin', crud: 'update',
  method: 'POST', path: `/paymentmethod/${segment('paymentMethodNumber')}`, log: paymentLog,
  expect: [paymentTarget, F.active, F.text('paypalSubject', 'PayPal subject', { help: 'PayPal account that receives the payments.' })],
  body: { active: '{{parameters.active}}', 'paypal.subject': '{{parameters.paypalSubject}}' }
});

// --- Reports and lookups ----------------------------------------------------------------------

group('Reports and lookups');
const reportFilters = [
  { name: 'start', field: F.date('start', 'Start'), value: "formatDate(parameters.start, 'x')" },
  { name: 'end', field: F.date('end', 'End'), value: "formatDate(parameters.end, 'x')" }
];
const reportClauses = [
  ...reportFilters.map(({ name: n, value }) => `if(parameters.${n}, ';${n}=' + ${value}, '')`),
  ...customClauses()
].join(' + ');
define('getReport', {
  type: 'search',
  label: 'List report series',
  description: `Gets the data of a chart report, one bundle per series.${role('Analytics')}`,
  expect: [
    F.select('reportName', 'Report', [
      { label: 'Requests per day', value: 'requests-day' },
      { label: 'Licenses and revenue per day', value: 'licenses-revenue-day' },
      { label: 'Revenue per license type', value: 'revenue-license-type' }
    ], { required: true, default: 'requests-day' }),
    ...reportFilters.map((filter) => filter.field),
    F.customFilters,
    F.limit
  ],
  communication: {
    url: `/reporting/${segment('reportName')}`,
    method: 'GET',
    qs: { filter: `{{if(length(${reportClauses}) > 0, substring(${reportClauses}, 1, length(${reportClauses})), undefined)}}` },
    response: {
      valid,
      iterate: { container: '{{body.items.item[1].list}}', condition: "{{item.name !== 'Properties'}}" },
      limit: '{{parameters.limit}}',
      output: {
        report: '{{parameters.reportName}}',
        series: '{{item.name}}',
        // A series without points gives an empty list: Make's documentation does not say what parseJSON does with nothing.
        data: `{{parseJSON(ifempty(${prop('item', 'data')}, '[]'))}}`,
        properties: "{{toCollection(ifempty(get(map(body.items.item[1].list, 'property', 'name', 'Properties'), 1), emptyarray), 'name', 'value')}}"
      }
    }
  },
  iface: [
    { name: 'report', type: 'text', label: 'Report' },
    { name: 'series', type: 'text', label: 'Series' },
    { name: 'data', type: 'any', label: 'Data', help: 'Points as [timestamp in milliseconds, value] or [label, value].' },
    { name: 'properties', type: 'collection', label: 'Report properties' }
  ],
  sample: { report: 'requests-day', series: 'RequestsPerDay', data: [[1767225600000, 42]], properties: { unit: 'day' } }
});

function lookup(name_, entity, path, label, description, apiRole = 'Analytics') {
  define(name_, {
    type: 'search', label, description: `${description}${role(apiRole)}`,
    expect: [F.limit],
    // These lists are not paged: the API returns every entry at once.
    communication: {
      url: path,
      method: 'GET',
      response: { valid, iterate: '{{body.items.item}}', limit: '{{parameters.limit}}', output: entities[entity].output('item') }
    },
    iface: entities[entity].interface,
    sample: entities[entity].sample
  });
}
lookup('listCountries', 'country', '/utility/countries', 'List countries', 'Lists countries with their VAT rates.');
lookup('listCurrencies', 'currency', '/utility/currencies', 'List currencies', 'Lists the supported currencies.');
lookup('listLicenseTypes', 'licenseType', '/utility/licenseTypes', 'List license types', 'Lists the license types.');
lookup('listLicensingModels', 'licensingModel', '/utility/licensingModels', 'List licensing models', 'Lists the licensing models.');

// --- Triggers ---------------------------------------------------------------------------------

group('Triggers');
const eventEntity = (name_) => `ifempty(get(body.entities, '${name_}'), emptyarray)`;
const eventValue = (name_, key) => `get(ifempty(first(${eventEntity(name_)}), emptyarray), '${key}')`;
// A warning level event lists every module of the licensee, so the summary takes the worst one.
const validations = eventEntity('ProductModuleValidation');
const atLevel = (level) => `first(map(${validations}, 'productModuleNumber', 'warningLevel', '${level}'))`;
const worstModule = `ifempty(${atLevel('RED')}, ifempty(${atLevel('YELLOW')}, ${eventValue('ProductModuleValidation', 'productModuleNumber')}))`;
const hasLevel = (level) => `contains(map(${validations}, 'warningLevel'), '${level}')`;
// The flag arrives as text or as a boolean. True only if every module says so.
const flags = `map(${validations}, 'valid')`;
const anyInvalid = `(contains(${flags}, 'false') || contains(${flags}, false))`;
const allValid = `(length(${validations}) > 0 && length(map(${validations}, 'valid', 'valid', 'true')) + length(map(${validations}, 'valid', 'valid', true)) === length(${validations}))`;

const eventFields = [
  ['event', 'text', 'Event', 'WARNING_LEVEL_CHANGED', `{{${eventValue('Event', 'name')}}}`],
  ['timestamp', 'date', 'Timestamp', '2026-09-19T04:30:00.000Z', '{{if(body.timestamp, parseDate(body.timestamp), undefined)}}'],
  ['origin', 'text', 'Origin', 'Notification', "{{get(body, 'origin')}}"],
  ['licenseeNumber', 'text', 'Licensee number', 'I-001', `{{ifempty(${eventValue('Licensee', 'number')}, ${eventValue('License', 'licensee')})}}`],
  ['licenseNumber', 'text', 'License number', 'L-001', `{{${eventValue('License', 'number')}}}`],
  ['licenseTemplateNumber', 'text', 'License template number', 'LT-001', `{{${eventValue('License', 'licenseTemplate')}}}`],
  ['transactionNumber', 'text', 'Transaction number', 'T-001', `{{${eventValue('Transaction', 'number')}}}`],
  ['transactionStatus', 'text', 'Transaction status', 'CLOSED', `{{${eventValue('Transaction', 'status')}}}`],
  ['transactionSource', 'text', 'Transaction source', 'SHOP', `{{${eventValue('Transaction', 'source')}}}`],
  ['productModuleNumber', 'text', 'Product module number', 'PM-001', `{{${worstModule}}}`],
  ['valid', 'boolean', 'Valid', false, `{{if(${anyInvalid}, false, if(${allValid}, true, undefined))}}`],
  ['warningLevel', 'text', 'Warning level', 'YELLOW', `{{if(${hasLevel('RED')}, 'RED', if(${hasLevel('YELLOW')}, 'YELLOW', ${eventValue('ProductModuleValidation', 'warningLevel')}))}}`]
];

export const eventPayload = {
  timestamp: '2026-09-19T04:30:00.000Z',
  origin: 'Notification',
  entities: {
    Event: [{ name: 'WARNING_LEVEL_CHANGED' }],
    Licensee: [{ number: 'I-001' }],
    ProductModuleValidation: [{ productModuleNumber: 'PM-001', valid: 'false', warningLevel: 'YELLOW' }]
  }
};

export const webhookOutput = {
  ...Object.fromEntries(eventFields.map(([n, , , , expression]) => [n, expression])),
  productModuleValidations: `{{${eventEntity('ProductModuleValidation')}}}`,
  payload: '{{body}}'
};

define('watchEvents', {
  type: 'instant_trigger',
  label: 'Watch events',
  description: `Starts when NetLicensing reports a new license, a changed warning level or a processed payment. Licensee created may not fire for licensees created through the API.${role('Admin')}`,
  connection: null,
  webhook: 'netlicensing',
  communication: {},
  iface: [
    ...eventFields.map(([n, type, label]) => ({
      name: n, type, label,
      ...(n === 'licenseeNumber' && { help: 'Empty for a processed payment: NetLicensing names the licenses there, under entities.Transaction[].licenses in Payload. Get a license returns its licensee.' }),
      ...(n === 'valid' && { help: 'Whether all listed product modules are valid.' }),
      ...(['warningLevel', 'productModuleNumber'].includes(n) && { help: 'The worst warning level, and the first module that has it.' })
    })),
    { name: 'productModuleValidations', type: 'array', label: 'Product module validations', spec: { type: 'any' } },
    { name: 'payload', type: 'any', label: 'Payload' }
  ],
  sample: {
    ...Object.fromEntries(['event', 'timestamp', 'origin', 'licenseeNumber', 'productModuleNumber', 'valid', 'warningLevel']
      .map((n) => [n, eventFields.find((field) => field[0] === n)[3]])),
    productModuleValidations: eventPayload.entities.ProductModuleValidation,
    payload: eventPayload
  }
});

const transactionId = `{{${prop('item', 'number')}}}`;
const transactionCreated = typed(prop('item', 'datecreated'), 'date');
define('watchTransactions', {
  type: 'trigger', crud: 'read',
  label: 'Watch new transactions',
  description: `Starts when there is a new transaction. A transaction starts one run, with the status it has at that moment.${role('Analytics')}`,
  parameters: [
    {
      name: 'shopOnly', type: 'boolean', label: 'Shop only', default: true,
      help: 'Only transactions made in the NetLicensing Shop. Turn off to include those NetLicensing records itself, such as for automatic licenses and transfers.'
    },
    { ...F.limit, required: true, default: 50, validate: { min: 1, max: 1000 }, help: 'Maximum number of transactions in one run.' }
  ],
  communication: {
    ...pagedList('/transaction', ["if(parameters.shopOnly, ';shopOnly=true', '')"]),
    response: {
      valid,
      iterate: '{{body.items.item}}',
      limit: '{{parameters.limit}}',
      trigger: { type: 'date', order: 'desc', id: transactionId, date: transactionCreated },
      output: entities.transaction.output('item')
    }
  },
  iface: entities.transaction.interface,
  sample: entities.transaction.sample,
  epoch: { response: { limit: 300, output: { label: transactionId, date: transactionCreated } } }
});

// --- Universal --------------------------------------------------------------------------------

group('Other');
const pairs = (name_, label) => ({
  name: name_, type: 'array', label,
  spec: [{ name: 'key', type: 'text', label: 'Key' }, { name: 'value', type: 'text', label: 'Value' }]
});
const spread = (name_) => ({ '{{...}}': `{{toCollection(ifempty(parameters.${name_}, emptyarray), 'key', 'value')}}` });
// A path on the host, without "." or ".." segments that would step out of the API.
const UNDER_HOST = '^(?!.*[/\\\\](\\.|%2[eE]){1,2}([/\\\\?#]|$))/[^/\\\\].*$';
define('makeApiCall', {
  type: 'universal',
  label: 'Make an API call',
  description: 'Performs an arbitrary authorized API call.',
  expect: [
    { name: 'url', type: 'text', label: 'URL', required: true, validate: { pattern: UNDER_HOST }, help: 'Path relative to `https://go.netlicensing.io/core`, or to the base URL of your connection without `/v2/rest`. For example: `/v2/rest/product`' },
    { name: 'method', type: 'select', label: 'Method', required: true, default: 'GET', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({ label: m, value: m })) },
    {
      ...pairs('headers', 'Headers'),
      default: [{ key: 'Content-Type', value: 'application/x-www-form-urlencoded' }],
      help: 'The app adds Authorization and Accept. NetLicensing takes form-encoded POST bodies.'
    },
    pairs('qs', 'Query string'),
    { name: 'body', type: 'any', label: 'Body', help: 'For POST, a form-encoded text such as `name=My+product&active=true`.' }
  ],
  communication: {
    // The host comes from the connection; the path is appended, so the key cannot be sent elsewhere.
    // Make asks that the user's path starts with the API version.
    url: `{{replace(ifempty(connection.baseUrl, '${DEFAULT_BASE_URL}'), '/v2/rest', '')}}/{{if(substring(parameters.url, 0, 1) === '/', substring(parameters.url, 1, length(parameters.url)), parameters.url)}}`,
    method: '{{parameters.method}}',
    headers: spread('headers'),
    qs: spread('qs'),
    body: '{{parameters.body}}',
    type: 'text',
    // The call can reach any endpoint, such as the token list or a notification with its secret address.
    log: { sanitize: [...SANITIZE, 'request.body', 'response.body.items'] },
    response: { output: { body: '{{body}}', headers: '{{headers}}', statusCode: '{{statusCode}}' } }
  },
  iface: [
    { name: 'body', type: 'any', label: 'Body' },
    { name: 'headers', type: 'collection', label: 'Headers' },
    { name: 'statusCode', type: 'number', label: 'Status code' }
  ],
  sample: {
    body: { items: { item: [{ type: 'Product', property: [{ name: 'number', value: 'P-001' }], list: [] }] } },
    headers: { 'content-type': 'application/json;charset=UTF-8' },
    statusCode: 200
  }
});

// --- Order of the module picker ---------------------------------------------------------------

/** What people come for, taken out of the entity groups and listed first. */
const JOBS = [
  { label: 'Licensing checks', modules: ['validateLicensee'] },
  { label: 'Sell, grant and revoke', modules: ['createShopLink', 'createLicense', 'obtainBundle', 'deactivateLicense', 'activateLicense'] },
  { label: 'Triggers', modules: ['watchEvents', 'watchTransactions'] }
];
const RECORDS = [
  'Licensees', 'Licenses', 'Products', 'Product modules', 'License templates', 'Bundles', 'Tokens', 'Transactions',
  'Notifications', 'Payment methods', 'Reports and lookups', 'Other'
];
const listedFirst = new Set(JOBS.flatMap((job) => job.modules));
const records = RECORDS.map((label) => ({
  label, modules: groups.find((entry) => entry.label === label).modules.filter((name) => !listedFirst.has(name))
}));
groups.splice(0, groups.length, ...JOBS, ...records);
