// What the modules do with realistic answers, evaluated by the stand-in in test/support.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, base, envelope, item, json, moduleByName, modules } from './support/app.mjs';
import { render } from './support/iml.mjs';
import { run } from './support/run.mjs';
import { entities } from '../scripts/app/entities.mjs';

/** Runs a module against fixed answers and records the requests. */
async function call(name, parameters = {}, answers = [envelope([])]) {
  const requests = [];
  const output = await run({
    base, communication: moduleByName[name].api, parameters,
    send: async (request) => {
      requests.push(request);
      return answers[Math.min(requests.length, answers.length) - 1];
    }
  });
  return { requests, output };
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const product = (number) => item('Product', { number, name: `Product ${number}`, active: 'true' });

// Each entity's output must turn an API answer into exactly the documented sample.
const ENTITY_OF = {
  getProduct: 'product', listProducts: 'product', createProduct: 'product', updateProduct: 'product',
  getProductModule: 'productModule', listProductModules: 'productModule',
  getLicenseTemplate: 'licenseTemplate', resolveDiscount: 'licenseTemplate',
  getLicensee: 'licensee', listLicensees: 'licensee',
  getLicense: 'license', listLicenses: 'license',
  getBundle: 'bundle', listBundles: 'bundle',
  getToken: 'token', listTokens: 'token', createShopLink: 'token',
  getTransaction: 'transaction', listTransactions: 'transaction', watchTransactions: 'transaction',
  getNotification: 'notification', listNotifications: 'notification',
  getPaymentMethod: 'paymentMethod', listPaymentMethods: 'paymentMethod',
  listCountries: 'country', listCurrencies: 'currency', listLicenseTypes: 'licenseType', listLicensingModels: 'licensingModel'
};

const PARAMETERS = {
  productNumber: 'P', productModuleNumber: 'M', licenseTemplateNumber: 'T', licenseeNumber: 'I', licenseNumber: 'L',
  bundleNumber: 'B', tokenNumber: 'K', transactionNumber: 'X', notificationNumber: 'N', paymentMethodNumber: 'PAYPAL',
  promoCode: 'SAVE10'
};

for (const [name, entity] of Object.entries(ENTITY_OF)) {
  test(`${name} maps an answer to its sample`, async () => {
    const { output } = await call(name, PARAMETERS, [envelope([entities[entity].item('Any')])]);
    const result = Array.isArray(output) ? output[0] : output;
    assert.deepEqual(plain(result), moduleByName[name].samples);
  });
}

test('samples have the types of the interface', () => {
  const types = { boolean: 'boolean', number: 'number', text: 'string', url: 'string', email: 'string' };
  for (const { name, iface, samples } of modules) {
    for (const [key, value] of Object.entries(samples)) {
      const field = iface.find((f) => f.name === key);
      assert.ok(field, `${name}: sample "${key}" is not in the interface`);
      if (types[field.type]) assert.equal(typeof value, types[field.type], `${name}.${key}`);
      if (field.type === 'array') assert.ok(Array.isArray(value), `${name}.${key}`);
    }
  }
});

test('an empty answer leaves optional values out instead of inventing them', async () => {
  const { output } = await call('getLicense', { licenseNumber: 'L1' }, [envelope([item('License', { number: 'L1' })])]);
  assert.deepEqual(plain(output), { number: 'L1', properties: { number: 'L1' } });
});

test('searches page until the last page and respect the limit', async () => {
  const pages = [0, 1, 2].map((page) => envelope([product(`A${page}`), product(`B${page}`)], { totalpages: '3' }));
  const all = await call('listProducts', {}, pages);
  assert.deepEqual(all.requests.map((r) => r.qs.filter), ['page=0;items=100', 'page=1;items=100', 'page=2;items=100']);
  assert.equal(all.output.length, 6);
  const some = await call('listProducts', { limit: 3 }, pages);
  assert.equal(some.output.length, 3);
  assert.equal(some.requests.length, 2);
});

test('a list that ignores paging is read once', async () => {
  const same = envelope([item('PaymentMethod', { number: 'PAYPAL', active: 'false' })], { totalpages: null });
  const { requests, output } = await call('listPaymentMethods', {}, [same]);
  assert.equal(requests.length, 1);
  assert.equal(output.length, 1);
});

test('filters and sorting are sent, and a value cannot add a filter', async () => {
  const { requests } = await call('listLicensees', {
    active: 'false', byProduct: 'one', productNumber: 'P1;active=true', sortBy: 'number', sortDirection: 'DESC'
  });
  assert.equal(requests[0].qs.filter,
    'page=0;items=100;active=false;productNumber=P1 active=true;sortorder=number;sortdirection=DESC');
});

test('properties are matched by the app, not left to NetLicensing', async () => {
  const licensees = envelope([
    item('Licensee', { number: 'A', eMail: 'a@b.de', 'x.ref': '1' }),
    item('Licensee', { number: 'B', eMail: 'other@b.de', 'x.ref': '1' }),
    item('Licensee', { number: 'C' })
  ]);
  const search = async (matchProperties) => (await call('listLicensees', { active: 'any', matchProperties }, [licensees]));
  const byMail = await search([{ name: 'eMail', value: 'a@b.de' }]);
  assert.deepEqual(byMail.output.map((l) => l.number), ['A']);
  assert.equal(byMail.requests[0].qs.filter, 'page=0;items=100', 'no filter is sent for it');
  assert.deepEqual((await search([{ name: 'x.ref', value: '1' }, { name: 'number', value: 'B' }])).output.map((l) => l.number), ['B']);
  assert.deepEqual((await search([{ name: 'noSuchProperty', value: '1' }])).output, [], 'a typo must not return everything');
  assert.equal((await search([])).output.length, 3);
});

test('update modules send only what was filled in', async () => {
  const { requests } = await call('updateProduct', { productNumber: 'P 1', name: 'New', licenseeAutoCreate: false }, [envelope([product('P1')])]);
  assert.ok(requests[0].url.endsWith('/product/P%201'));
  assert.deepEqual(requests[0].body, { name: 'New', licenseeAutoCreate: false });
});

test('custom properties and dates are sent in the API form', async () => {
  const { requests } = await call('createLicense', {
    licenseeNumber: 'I', licenseTemplateNumber: 'T', active: true, startDate: new Date('2026-09-01T12:30:00.000Z'),
    customProperties: [{ name: 'orderId', value: '42' }]
  }, [envelope([item('License', { number: 'L' })])]);
  assert.deepEqual(requests[0].body, { orderId: '42', licenseeNumber: 'I', licenseTemplateNumber: 'T', active: true, startDate: '2026-09-01T12:30:00Z' });
});

test('volume discounts are repeated and encoded', async () => {
  const set = await call('updateProductDiscounts', { productNumber: 'P', discountAction: 'replace', discounts: ['100.00;EUR;10%', '50.00;USD;5.00'] });
  assert.equal(set.requests[0].body, 'discount=100.00%3BEUR%3B10%25&discount=50.00%3BUSD%3B5.00');
  assert.deepEqual(new URLSearchParams(set.requests[0].body).getAll('discount'), ['100.00;EUR;10%', '50.00;USD;5.00']);
  const injected = await call('updateProductDiscounts', { productNumber: 'P', discountAction: 'replace', discounts: ['1&active=false'] });
  assert.deepEqual([...new URLSearchParams(injected.requests[0].body).keys()], ['discount']);
});

test('discounts are removed only on request, never by an empty list', async () => {
  const removed = await call('updateProductDiscounts', { productNumber: 'P', discountAction: 'remove' });
  assert.equal(removed.requests[0].body, 'discount=');
  for (const discounts of [undefined, [], ['']]) {
    const { requests, output } = await call('updateProductDiscounts', { productNumber: 'P', discountAction: 'replace', discounts });
    assert.equal(requests.length, 0, JSON.stringify(discounts));
    // The route goes on: a module without output would silently end the scenario here.
    assert.deepEqual(output, { number: 'P' }, JSON.stringify(discounts));
  }
  const action = moduleByName.updateProductDiscounts.fields.find((f) => f.name === 'discountAction');
  const list = action.options.find((o) => o.value === 'replace').nested[0];
  assert.deepEqual([list.required, list.validate.minItems, list.spec.required], [true, 1, true]);
});

// Shapes of the answers as the wiki's licensing model pages document them.
const nested = (name, properties) => ({ name, property: Object.entries(properties).map(([n, value]) => ({ name: n, value })) });
const moduleResult = (number, licensingModel, valid, features = []) => item('ProductModuleValidation',
  { productModuleNumber: number, licensingModel, ...(valid !== undefined && { valid }) },
  features.map(([name, featureValid]) => nested(name, { valid: featureValid })));
const validate = async (modules, parameters = {}) => (await call('validateLicensee', { licenseeNumber: 'I', ...parameters }, [envelope(modules)])).output;

test('validation numbers the module parameters', async () => {
  const { requests } = await call('validateLicensee', {
    licenseeNumber: 'I', dryRun: true, forOfflineUse: false, featureNumber: 'F1',
    modules: [{ productModuleNumber: 'M1', sessionId: 's', action: 'checkOut' }, { productModuleNumber: 'M2', usedQuantity: 0 }]
  }, [envelope([])]);
  assert.deepEqual(requests[0].body, {
    dryRun: 'true', productModuleNumber0: 'M1', sessionId0: 's', action0: 'checkOut', productModuleNumber1: 'M2', usedQuantity1: 0
  });
});

test('validation returns one typed entry per product module', async () => {
  const answer = envelope([item('ProductModuleValidation', {
    productModuleNumber: 'M1', licensingModel: 'PayPerUse', valid: 'false', remainingQuantity: '-5', warningLevel: 'RED'
  })], { ttl: '2026-09-19T05:30:00.000Z' });
  const { output } = await call('validateLicensee', { licenseeNumber: 'I' }, [answer]);
  assert.equal(output.modules.length, 1);
  assert.equal(output.modules[0].valid, false);
  assert.equal(output.modules[0].remainingQuantity, -5);
  assert.equal(output.modules[0].warningLevel, 'RED');
  assert.equal(output.allValid, false);
  assert.equal(output.ttl.toISOString(), '2026-09-19T05:30:00.000Z');
});

test('all modules valid fails closed', async () => {
  const subscription = moduleResult('S', 'Subscription', 'true');
  assert.equal((await validate([subscription])).allValid, true);
  assert.equal((await validate([])).allValid, false, 'no module at all');
  assert.equal((await validate([subscription, moduleResult('X', 'Quota', 'false')])).allValid, false);
  assert.equal((await validate([moduleResult('X', 'Quota')])).allValid, false, 'no verdict at all');
  // Rental reports per feature only: an expired module must not hide behind a valid one.
  const expired = moduleResult('R', 'Rental', undefined, [['F1', 'false'], ['F2', 'false']]);
  assert.equal((await validate([subscription, expired])).allValid, false);
  const running = moduleResult('R', 'Rental', undefined, [['F1', 'true'], ['F2', 'false']]);
  assert.equal((await validate([subscription, running])).allValid, true);
  // NetLicensing reports MultiFeature as valid even when no feature is licensed.
  const nothing = await validate([moduleResult('MF', 'MultiFeature', 'true', [['lite', 'false'], ['pro', 'false']])]);
  assert.equal(nothing.modules[0].valid, false);
  assert.equal(nothing.allValid, false);
  // A module reported as invalid stays invalid, whatever its features say.
  assert.equal((await validate([moduleResult('PT', 'PricingTable', 'false', [['F1', 'true']])])).allValid, false);
});

test('one feature can be checked by its number', async () => {
  const modules = [moduleResult('MF', 'MultiFeature', 'true', [['lite', 'true'], ['pro', 'false']])];
  assert.equal((await validate(modules, { featureNumber: 'lite' })).featureValid, true);
  assert.equal((await validate(modules, { featureNumber: 'pro' })).featureValid, false);
  assert.equal((await validate(modules, { featureNumber: 'unknown' })).featureValid, false);
  assert.equal((await validate(modules)).featureValid, undefined);
});

test('a checked feature is never licensed by an invalid or another module', async () => {
  const invalid = [moduleResult('PT', 'PricingTable', 'false', [['F1', 'true']])];
  assert.equal((await validate(invalid, { featureNumber: 'F1' })).featureValid, false);
  const shared = [moduleResult('A', 'MultiFeature', 'true', [['pro', 'false']]), moduleResult('B', 'MultiFeature', 'true', [['pro', 'true']])];
  const output = await validate(shared, { featureNumber: 'pro' });
  assert.equal(output.featureValid, false);
  assert.deepEqual(output.modules.map((m) => m.featureValid), [false, true]);
});

test('webhook addresses of both kinds of Make zone are masked', async () => {
  for (const zone of ['eu1.make.com', 'eu1.make.celonis.com']) {
    const answer = envelope([item('Notification', { number: 'N', endpoint: `https://hook.${zone}/s3cret` })]);
    const { output } = await call('getNotification', { notificationNumber: 'N' }, [answer]);
    assert.equal(output.endpoint, `https://hook.${zone}/***`);
  }
});

test('token numbers, which can be keys, are not logged', () => {
  for (const name of ['getToken', 'deleteToken']) assert.ok(moduleByName[name].api.log.sanitize.includes('request.url'), name);
});

test('deleting cascades only when asked', async () => {
  const no = await call('deleteLicensee', { licenseeNumber: 'I' }, [{ statusCode: 204, body: undefined }]);
  assert.equal(no.requests[0].qs.forceCascade, 'false');
  assert.deepEqual(no.output, { number: 'I', deleted: true });
  const yes = await call('deleteLicensee', { licenseeNumber: 'I', forceCascade: true }, [{ statusCode: 204 }]);
  assert.equal(yes.requests[0].qs.forceCascade, 'true');
});

test('obtaining a bundle returns the new licenses and their numbers', async () => {
  const answer = envelope([item('License', { number: 'L1', active: 'true' }), item('License', { number: 'L2' })]);
  const { output } = await call('obtainBundle', { bundleNumber: 'B', licenseeNumber: 'I' }, [answer]);
  assert.deepEqual(output.licenseNumbers, ['L1', 'L2']);
  assert.equal(output.licenses[0].active, true);
});

test('a report series without points returns an empty list of points', async () => {
  const list = (name, properties) => ({ name, property: Object.entries(properties).map(([n, value]) => ({ name: n, value })) });
  const chart = item('Chart', {}, [list('Properties', { unit: 'day' }), { name: 'Empty', list: [] }, list('Blank', { data: '' })]);
  const { output } = await call('getReport', { reportName: 'requests-day' }, [envelope([chart])]);
  assert.deepEqual(output.map((s) => [s.series, s.data]), [['Empty', []], ['Blank', []]]);
});

test('a report returns one bundle per series with parsed points', async () => {
  const list = (name, properties) => ({ name, property: Object.entries(properties).map(([n, value]) => ({ name: n, value })) });
  const chart = item('Chart', {}, [list('Properties', { unit: 'day' }), list('RequestsPerDay', { data: '[[1,2]]' }), list('ValidationsPerDay', { data: '[[1,3]]' })]);
  const { requests, output } = await call('getReport', {
    reportName: 'requests-day', start: new Date('2026-01-01T00:00:00Z'), customFilters: [{ name: 'unit', value: 'day' }]
  }, [envelope([chart])]);
  assert.equal(requests[0].qs.filter, 'start=1767225600000;unit=day');
  assert.deepEqual(output.map((s) => s.series), ['RequestsPerDay', 'ValidationsPerDay']);
  assert.deepEqual(output[0], { report: 'requests-day', series: 'RequestsPerDay', data: [[1, 2]], properties: { unit: 'day' } });
  const unfiltered = await call('getReport', { reportName: 'requests-day' }, [envelope([chart])]);
  assert.deepEqual(unfiltered.requests[0].qs, {});
});

test('secrets stay out of the output', async () => {
  const method = item('PaymentMethod', { number: 'STRIPE', active: 'true', 'stripe.refreshToken': 'rt_secret', 'stripe.accessToken': 'sk_secret', 'paypal.subject': 'a@b.de' });
  const payment = await call('getPaymentMethod', { paymentMethodNumber: 'STRIPE' }, [envelope([method])]);
  assert.doesNotMatch(JSON.stringify(payment.output), /secret/);
  assert.equal(payment.output.paypalSubject, 'a@b.de');
  const token = await call('getToken', { tokenNumber: 'K' }, [envelope([item('Token', { number: 'K', privateKey: 'pem-secret' })])]);
  assert.doesNotMatch(JSON.stringify(token.output), /pem-secret/);
  const hook = item('Notification', { number: 'N', endpoint: 'https://hook.eu1.make.com/abc123secret', events: 'LICENSE_CREATED' });
  const notification = await call('getNotification', { notificationNumber: 'N' }, [envelope([hook])]);
  assert.equal(notification.output.endpoint, 'https://hook.eu1.make.com/***');
  assert.doesNotMatch(JSON.stringify(notification.output), /abc123secret/);
  const pattern = new RegExp(moduleByName.updateNotification.fields.find((f) => f.name === 'endpoint').validate.pattern);
  assert.ok(!pattern.test(notification.output.endpoint));
  assert.ok(pattern.test('https://example.com/hook'));
});

test('the universal module takes a path from the API version on and cannot leave the host', async () => {
  const ok = await call('makeApiCall', { url: '/v2/rest/product', method: 'GET' }, [{ statusCode: 200, body: {} }]);
  assert.equal(ok.requests[0].url, 'https://go.netlicensing.io/core/v2/rest/product');
  for (const url of ['v2/rest/product', 'https://evil.example/x', '//evil.example', '@evil.example']) {
    const { requests } = await call('makeApiCall', { url, method: 'GET' }, [{ statusCode: 200, body: {} }]);
    assert.equal(new URL(requests[0].url).host, 'go.netlicensing.io', url);
  }
});

test('the connection can point to another https endpoint', async () => {
  const requests = [];
  await run({
    base, communication: moduleByName.getProduct.api, parameters: { productNumber: 'P' },
    connection: { apiKey: 'k', baseUrl: 'https://agent.example.com/core/v2/rest' },
    send: async (request) => { requests.push(request); return envelope([product('P')]); }
  });
  assert.equal(requests[0].url, 'https://agent.example.com/core/v2/rest/product/P');
  const field = json(app.connections.netlicensing, 'parameters').find((f) => f.name === 'baseUrl');
  assert.ok(!new RegExp(field.validate.pattern).test('http://agent.example.com'));
  // A user name or password in the address would be stored and shown with it.
  assert.ok(!new RegExp(field.validate.pattern).test('https://user:secret@agent.example.com/core/v2/rest'));
  assert.ok(new RegExp(field.validate.pattern).test('https://agent.example.com:8443/core/v2/rest'));
});

test('errors carry the message of NetLicensing', async () => {
  const rejected = (statusCode, value = 'Requested product does not exist.') => [{ statusCode, body: { infos: { info: [{ type: 'ERROR', value }] } } }];
  const get = (answers) => call('getProduct', { productNumber: 'X' }, answers);
  await assert.rejects(get(rejected(400, 'Licensing model does not accept this license type.')),
    { message: 'NetLicensing rejected the request (HTTP 400): Licensing model does not accept this license type.' });
  await assert.rejects(get(rejected(200)), /does not exist/);
  await assert.rejects(get([{ statusCode: 500 }]), { message: 'NetLicensing request failed with HTTP 500.' });
  for (const status of [401, 403, 429, 500]) {
    await assert.rejects(get(rejected(status, 'Detail from the API')), new RegExp(`HTTP ${status}.*NetLicensing says: Detail from the API`));
    await assert.rejects(get([{ statusCode: status }]), (error) => error.message.includes(`HTTP ${status}`) && !error.message.includes('says'));
  }
  await assert.rejects(get([{ statusCode: 403 }]), /role named in the module description/);
});

test('a customer is found by email in either spelling, whatever the case', async () => {
  const licensees = envelope([
    item('Licensee', { number: 'APP', email: 'Jane@Example.com' }),
    item('Licensee', { number: 'SHOP', eMail: 'jane@example.com' }),
    item('Licensee', { number: 'OTHER', email: 'john@example.com' }),
    item('Licensee', { number: 'NONE' })
  ]);
  const found = await call('listLicensees', { byEmail: 'one', email: 'JANE@example.com' }, [licensees]);
  assert.deepEqual(found.output.map((l) => l.number), ['APP', 'SHOP']);
  assert.equal(found.requests[0].qs.filter, 'page=0;items=100', 'no filter is sent for it');
  const both = await call('listLicensees', { byEmail: 'one', email: 'jane@example.com', matchProperties: [{ name: 'number', value: 'SHOP' }] }, [licensees]);
  assert.deepEqual(both.output.map((l) => l.number), ['SHOP']);
  assert.equal((await call('listLicensees', {}, [licensees])).output.length, 4);
});

test('one product module can be checked by its number', async () => {
  const modules = [moduleResult('A', 'Subscription', 'true'), moduleResult('B', 'Subscription', 'false')];
  assert.equal((await validate(modules, { checkedModuleNumber: 'A' })).checkedModuleValid, true);
  assert.equal((await validate(modules, { checkedModuleNumber: 'B' })).checkedModuleValid, false);
  assert.equal((await validate(modules, { checkedModuleNumber: 'ABSENT' })).checkedModuleValid, false);
  assert.equal((await validate([], { checkedModuleNumber: 'A' })).checkedModuleValid, false);
  assert.equal((await validate(modules)).checkedModuleValid, undefined);
});

test('license forms say which type fits which model and when a field is required', () => {
  const field = (module, name) => moduleByName[module].fields.find((f) => f.name === name);
  for (const module of ['createLicenseTemplate', 'updateLicenseTemplate']) {
    for (const model of ['TryAndBuy', 'Rental', 'Subscription', 'Floating', 'MultiFeature', 'PayPerUse', 'PricingTable', 'Quota', 'NodeLocked', 'Discount']) {
      assert.ok(field(module, 'licenseType').help.includes(model), `${module}: ${model}`);
    }
  }
  for (const name of ['startDate', 'parentFeature']) {
    assert.match(field('createLicense', name).help, /^Required /, name);
    assert.ok(!field('createLicense', name).advanced, name);
  }
  for (const name of ['usedQuantity', 'maxSessions', 'hidden', 'gracePeriod']) assert.ok(field('createLicense', name).advanced, name);
});

test('each delete says what else it removes and how to keep the record', () => {
  const help = (module) => moduleByName[module].fields.find((f) => f.name === 'forceCascade').help;
  const cascading = ['deleteProduct', 'deleteProductModule', 'deleteLicenseTemplate', 'deleteLicensee', 'deleteLicense'];
  assert.equal(new Set(cascading.map(help)).size, cascading.length);
  for (const module of cascading) assert.match(help(module), /cannot be undone/, module);
  assert.match(moduleByName.deleteLicensee.description, /Deactivate a licensee/);
  assert.match(moduleByName.deleteLicense.description, /Deactivate a license/);
});

test('dropdown labels tell entries apart', () => {
  const api = json(app.rpcs.listLicenses, 'api');
  const label = (properties) => render(api.response.output, { item: item('License', properties) }).label;
  assert.equal(label({ number: 'L1', name: 'Pro', licenseeNumber: 'I1' }), 'Pro (L1, I1)');
  assert.equal(label({ number: 'L1' }), 'L1');
});

test('the webhook output names the event and its entities', () => {
  const { output } = json(app.webhooks.netlicensing, 'api');
  const event = render(output, { body: { entities: { Event: [{ name: 'LICENSE_CREATED' }], License: [{ number: 'L1', licensee: 'I1' }] } } });
  assert.equal(event.event, 'LICENSE_CREATED');
  assert.equal(event.licenseeNumber, 'I1');
  assert.equal(event.licenseNumber, 'L1');
});

// The four payloads as the wiki's notifications page shows them, reduced to what the app reads.
const notified = (name, entities) => render(json(app.webhooks.netlicensing, 'api').output,
  { body: { timestamp: '2024-09-19T04:30:57.709Z', origin: 'Notification', entities: { Event: [{ name }], ...entities } } });
const module_ = (productModuleNumber, valid, warningLevel) => ({ productModuleNumber, valid, warningLevel, licensingModel: 'Subscription' });

test('each documented notification fills the fields it carries', () => {
  assert.equal(notified('LICENSEE_CREATED', { Licensee: [{ number: 'I1', active: true }] }).licenseeNumber, 'I1');
  const license = notified('LICENSE_CREATED', { License: [{ number: 'L1', licensee: 'I1', licenseTemplate: 'T1' }] });
  assert.deepEqual([license.licenseeNumber, license.licenseNumber, license.licenseTemplateNumber], ['I1', 'L1', 'T1']);
  const paid = notified('PAYMENT_TRANSACTION_PROCESSED', { Transaction: [{ number: 'X1', status: 'CLOSED', source: 'SHOP' }] });
  assert.deepEqual([paid.transactionNumber, paid.transactionStatus, paid.transactionSource], ['X1', 'CLOSED', 'SHOP']);
  assert.equal(paid.valid, undefined, 'no module in a payment');
});

test('a warning level event summarises every module, not the first one', () => {
  const event = (...modules) => notified('WARNING_LEVEL_CHANGED', { Licensee: [{ number: 'I1' }], ProductModuleValidation: modules });
  const mixed = event(module_('OK', 'true', 'GREEN'), module_('SOON', 'true', 'YELLOW'), module_('GONE', 'false', 'RED'));
  assert.deepEqual([mixed.valid, mixed.warningLevel, mixed.productModuleNumber], [false, 'RED', 'GONE']);
  const fine = event(module_('A', 'true', 'GREEN'), module_('B', true, 'GREEN'));
  assert.deepEqual([fine.valid, fine.warningLevel, fine.productModuleNumber], [true, 'GREEN', 'A']);
  assert.equal(event(module_('A', 'true', 'GREEN'), module_('B', undefined, 'GREEN')).valid, undefined, 'unknown is not valid');
});

// Make leaves an empty value out, so a filter is chosen first and its value is then required.
const NARROWING = [
  ['listProductModules', 'byProduct', 'productNumber'],
  ['listLicenseTemplates', 'byModule', 'productModuleNumber'],
  ['listLicensees', 'byProduct', 'productNumber'],
  ['listLicenses', 'byLicensee', 'licenseeNumber'],
  ['listTransactions', 'byLicensee', 'licenseeNumber']
];

test('a chosen filter requires its value, and an empty one never widens the search', async () => {
  for (const [name, selector, key] of [...NARROWING, ['listLicensees', 'byEmail', 'email']]) {
    const field = moduleByName[name].fields.find((f) => f.name === selector);
    assert.equal(field.default, 'any', `${name}.${selector}`);
    assert.equal(field.options[1].nested[0].name, key);
    assert.equal(field.options[1].nested[0].required, true, `${name}.${key}`);
  }
  for (const [name, selector, key] of NARROWING) {
    for (const value of [undefined, '']) {
      const { requests } = await call(name, { [selector]: 'one', [key]: value });
      assert.ok(requests[0].qs.filter.includes(`;${key}=-`), `${name}: ${requests[0].qs.filter}`);
    }
    const set = await call(name, { [selector]: 'one', [key]: 'N1;active=true' });
    assert.ok(set.requests[0].qs.filter.includes(`;${key}=N1 active=true`), name);
    const any = await call(name, { [selector]: 'any' });
    assert.ok(!any.requests[0].qs.filter.includes(key), name);
  }
  const licensees = envelope([item('Licensee', { number: 'NONE' }), item('Licensee', { number: 'A', email: 'a@b.de' })]);
  for (const email of [undefined, '']) {
    assert.deepEqual((await call('listLicensees', { byEmail: 'one', email }, [licensees])).output, []);
  }
});

test('a report filter needs a value', () => {
  const filters = moduleByName.getReport.fields.find((f) => f.name === 'customFilters');
  assert.equal(filters.spec.find((f) => f.name === 'value').required, true);
});

test('a bundle price of 0 reaches the shop link', async () => {
  const link = (bundlePrice) => call('createShopLink', { licenseeNumber: 'I', bundleNumber: 'B', bundlePrice }, [envelope([item('Token', { number: 'K' })])]);
  assert.equal((await link(0)).requests[0].body.bundlePrice, '0.00');
  assert.equal((await link(12.5)).requests[0].body.bundlePrice, '12.50');
  for (const empty of [undefined, '']) assert.equal((await link(empty)).requests[0].body.bundlePrice, undefined);
});

test('the transaction trigger starts on Shop transactions unless asked for all', async () => {
  const field = moduleByName.watchTransactions.fields.find((f) => f.name === 'shopOnly');
  assert.equal(field.default, true);
  assert.ok((await call('watchTransactions', { shopOnly: true })).requests[0].qs.filter.includes(';shopOnly=true'));
  assert.ok(!(await call('watchTransactions', { shopOnly: false })).requests[0].qs.filter.includes('shopOnly'));
});

test('transactions offer no date that NetLicensing would ignore', () => {
  for (const name of ['createTransaction', 'updateTransaction']) {
    const names = moduleByName[name].fields.map((f) => f.name);
    assert.ok(names.includes('licenseeNumber'), name);
    assert.ok(!names.includes('paymentMethod'), name);
    assert.ok(!names.includes('dateCreated') && !names.includes('dateClosed'), name);
  }
});

const fieldOf = (module, name) => moduleByName[module].fields.find((f) => f.name === name);

// TransactionStatus and the note on TransactionForm.source in the API description, and CANCELLED from the wiki.
test('transactions offer only the statuses and the source NetLicensing documents', () => {
  for (const name of ['createTransaction', 'updateTransaction']) {
    assert.deepEqual(fieldOf(name, 'status').options.map((o) => o.value), ['PENDING', 'CLOSED', 'CANCELLED'], name);
    assert.deepEqual(fieldOf(name, 'source').options.map((o) => o.value), ['SHOP'], name);
  }
  for (const field of ['status', 'source']) assert.ok(!fieldOf('createTransaction', field).required, field);
});

test('a pricing table must be one, not the sign-in page of a gateway', async () => {
  const answer = (body) => run({
    base, communication: moduleByName.renderPricingTable.api, parameters: { productModuleNumber: 'M1' },
    send: async () => ({ statusCode: 200, body })
  });
  const html = '<div class="nlic-pricing-table"></div>';
  assert.deepEqual([await answer(html)].flat()[0], { productModuleNumber: 'M1', html });
  await assert.rejects(answer('<html>Sign in</html>'), /not a pricing table/);
});

test('a bundle needs only a name, as in the API', async () => {
  assert.ok(!fieldOf('createBundle', 'licenseTemplateNumbers').required);
  const { requests } = await call('createBundle', { name: 'Empty' });
  assert.ok(!('licenseTemplateNumbers' in requests[0].body));
});

test('an empty multiple select leaves the stored list unchanged', async () => {
  const bundle = await call('updateBundle', { bundleNumber: 'B', licenseTemplateNumbers: [] });
  assert.ok(!('licenseTemplateNumbers' in bundle.requests[0].body));
  const notification = await call('updateNotification', { notificationNumber: 'N', events: [] });
  assert.ok(!('events' in notification.requests[0].body));
  const changed = await call('updateBundle', { bundleNumber: 'B', licenseTemplateNumbers: ['T1', 'T2'] });
  assert.equal(changed.requests[0].body.licenseTemplateNumbers, 'T1,T2');
  // Nothing rather than "": the app does not rely on Make leaving an empty text out.
  for (const [module, name] of [['updateBundle', 'licenseTemplateNumbers'], ['updateNotification', 'events']]) {
    assert.equal(render(moduleByName[module].api.body[name], { parameters: { [name]: [] } }), undefined, name);
  }
});

test('the universal module refuses a path that steps out of the API', () => {
  const accepts = new RegExp(fieldOf('makeApiCall', 'url').validate.pattern);
  for (const url of ['/v2/rest/../x', '/..', '/v2/./rest', '/v2/%2e%2E/x', '/v2\\..\\x', '/v2/rest/..?a=1']) {
    assert.ok(!accepts.test(url), url);
  }
  for (const url of ['/v2/rest/product', '/v2/rest/licensee/a..b', '/v2/rest/product/.x', '/v2/rest/licensee/x.y']) {
    assert.ok(accepts.test(url), url);
  }
});

test('a rate limit says how long to wait', async () => {
  await assert.rejects(call('getProduct', { productNumber: 'X' }, [{ statusCode: 429 }]), /300 seconds/);
});

// The documented payment payload names licenses, not a licensee.
test('a processed payment does not guess the licensee', () => {
  const paid = notified('PAYMENT_TRANSACTION_PROCESSED', { Transaction: [{ number: 'X1', licenseeNumber: 'I1', licenses: ['L1'] }] });
  assert.equal(paid.licenseeNumber, undefined);
  assert.match(moduleByName.watchEvents.iface.find((f) => f.name === 'licenseeNumber').help, /payment/i);
});

test('aliases are a JSON list, in the sample and in the input', () => {
  assert.ok(Array.isArray(JSON.parse(moduleByName.getLicensee.samples.aliases)));
  for (const name of ['createLicensee', 'updateLicensee']) {
    const field = moduleByName[name].fields.find((f) => f.name === 'aliases');
    const accepts = new RegExp(field.validate.pattern);
    for (const value of ['[]', '["a"]', '["a@b.de", "customer 42"]']) assert.ok(accepts.test(value), value);
    // NetLicensing drops any other text, and the stored aliases with it.
    for (const value of ['customer-42', 'a,b', '[a,b]', '["a",]']) assert.ok(!accepts.test(value), value);
  }
});

test('transferring licenses says that the source licensee is deleted', () => {
  assert.match(moduleByName.transferLicenses.description, /deletes that source licensee/);
});

test('the help of Limit states what Make reads at most', () => {
  for (const { name, fields } of modules.filter((m) => m.typeId === 9)) {
    const field = fields.find((f) => f.name === 'limit');
    if (field) assert.match(field.help, /3,200/, name);
  }
});

// Seen on the demo account: a dry run still creates an unknown licensee.
test('the dry run help does not promise that nothing is saved', () => {
  const dryRun = moduleByName.validateLicensee.fields.find((f) => f.name === 'dryRun');
  assert.match(dryRun.help, /unknown licensee is still created/);
});
