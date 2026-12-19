// Runs the reading modules against a real NetLicensing account: `npm run test:live`.
// Needs NETLICENSING_API_KEY, or NETLICENSING_USERNAME and NETLICENSING_PASSWORD (the public
// demo account is demo/demo); NETLICENSING_BASE_URL is optional. It only reads: GET requests,
// never the order confirmation email, and one validation with dryRun, which saves nothing.
// It prints counts, not data.
import assert from 'node:assert/strict';
import { assertSameValidation, officialClient } from './client-check.mjs';
import { app, base, json, moduleByName } from './support/app.mjs';
import { render } from './support/iml.mjs';
import { run } from './support/run.mjs';

const { NETLICENSING_API_KEY: apiKey, NETLICENSING_USERNAME: user, NETLICENSING_PASSWORD: password, NETLICENSING_BASE_URL: baseUrl } = process.env;
if (!apiKey && !(user && password)) {
  console.error('Set NETLICENSING_API_KEY, or NETLICENSING_USERNAME and NETLICENSING_PASSWORD.');
  process.exit(2);
}
const authorization = `Basic ${Buffer.from(apiKey ? `apiKey:${apiKey}` : `${user}:${password}`).toString('base64')}`;
const connection = { apiKey: apiKey ?? 'unused', baseUrl };

async function send(request) {
  const dryRun = request.method === 'POST' && /\/licensee\/[^/]+\/validate$/.test(request.url) && request.body?.dryRun === 'true';
  if (!dryRun && (request.method !== 'GET' || /sendorderconfirmation/i.test(request.url))) {
    throw new Error(`Refusing to send ${request.method} ${new URL(request.url).pathname}`);
  }
  const url = new URL(request.url);
  for (const [key, value] of Object.entries(request.qs)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: request.method,
    body: dryRun ? new URLSearchParams(request.body) : undefined,
    headers: { ...request.headers, Authorization: authorization },
    signal: AbortSignal.timeout(30_000)
  });
  // A rejected login is never repeated: it could lock the account.
  if (response.status === 401) {
    console.error('NetLicensing rejected the credentials.');
    process.exit(1);
  }
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('json');
  return { statusCode: response.status, body: isJson && text ? JSON.parse(text) : text, headers: {} };
}

let failed = 0;
async function check(label, work) {
  try {
    console.log(`ok    ${label}: ${await work()}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${label}: ${error.message.slice(0, 300)}`);
  }
}

async function module(name, parameters = {}) {
  const { api, iface } = moduleByName[name];
  const output = await run({ base, communication: api, parameters, connection, send });
  const known = new Set(iface.map((field) => field.name));
  for (const bundle of [output].flat()) {
    for (const key of Object.keys(bundle)) assert.ok(known.has(key), `${name}: "${key}" is not in the interface`);
    for (const field of iface) {
      const value = bundle[field.name];
      if (value === undefined) continue;
      if (field.type === 'boolean') assert.equal(typeof value, 'boolean', `${name}.${field.name}`);
      if (field.type === 'number') assert.ok(Number.isFinite(value), `${name}.${field.name}`);
      if (field.type === 'date') assert.ok(!Number.isNaN(new Date(value).getTime()), `${name}.${field.name}`);
    }
  }
  return output;
}

await check('connection', async () => {
  const api = json(app.connections.netlicensing, 'api');
  const context = { parameters: connection };
  const response = await send({
    method: api.method, url: render(api.url, context), qs: render(api.qs, context), headers: render(api.headers, context)
  });
  assert.equal(response.statusCode, 200);
  return 'accepted';
});

// Each list, then the entry it returned first.
const PAIRS = [
  ['listProducts', 'getProduct', 'productNumber'],
  ['listProductModules', 'getProductModule', 'productModuleNumber'],
  ['listLicenseTemplates', 'getLicenseTemplate', 'licenseTemplateNumber'],
  ['listLicensees', 'getLicensee', 'licenseeNumber'],
  ['listLicenses', 'getLicense', 'licenseNumber'],
  ['listBundles', 'getBundle', 'bundleNumber'],
  ['listTokens', 'getToken', 'tokenNumber'],
  ['listTransactions', 'getTransaction', 'transactionNumber'],
  ['listNotifications', 'getNotification', 'notificationNumber'],
  ['listPaymentMethods', 'getPaymentMethod', 'paymentMethodNumber']
];
for (const [list, get, id] of PAIRS) {
  let first;
  await check(list, async () => {
    const output = await module(list, { limit: 3 });
    first = output[0]?.number;
    return `${output.length} entries`;
  });
  if (first) {
    await check(get, async () => {
      const output = await module(get, { [id]: first });
      assert.equal(output.number, first);
      assert.doesNotMatch(JSON.stringify(output), /(access|refresh)Token|secretKey|privateKey/i);
      return `${Object.keys(output).length} fields`;
    });
  }
}

await check('searches filtered and sorted', async () => {
  const [product] = await module('listProducts', { limit: 1 });
  const licensees = await module('listLicensees', { byProduct: 'one', productNumber: product.number, active: 'true', limit: 3 });
  assert.ok(licensees.every((l) => l.productNumber === product.number && l.active));
  await module('listProducts', { sortBy: 'number', sortDirection: 'DESC', limit: 3 });
  return `${licensees.length} active licensees of one product`;
});

// NetLicensing ignores a filter it does not know and returns everything. So every filter the app
// sends is tried with a value nothing has.
await check('the filters the app sends are honoured', async () => {
  const none = 'no-such-number';
  // The last one is what an empty mapped value becomes: the filter is chosen and has no value.
  for (const [name, filter] of [
    ['listProductModules', { byProduct: 'one', productNumber: none }],
    ['listLicenseTemplates', { byModule: 'one', productModuleNumber: none }],
    ['listLicensees', { byProduct: 'one', productNumber: none }],
    ['listLicenses', { byLicensee: 'one', licenseeNumber: none }],
    ['listTransactions', { byLicensee: 'one', licenseeNumber: none }],
    ['listLicenses', { byLicensee: 'one' }]
  ]) {
    // an empty list and a rejection both show that the filter was read
    const found = await module(name, { ...filter, limit: 1 }).catch((error) => {
      assert.match(error.message, /No entity found by filter value/, name);
      return [];
    });
    assert.equal(found.length, 0, name);
  }
  const shop = await module('listTransactions', { shopOnly: true, limit: 20 });
  assert.ok(shop.every((t) => t.source === 'SHOP'), 'shopOnly');
  const started = await module('watchTransactions', { shopOnly: true, limit: 20 });
  assert.ok(started.every((t) => t.source === 'SHOP'), 'the trigger');
  const keys = await module('listTokens', { tokenType: 'APIKEY', limit: 20 });
  assert.ok(keys.every((t) => t.tokenType === 'APIKEY'), 'tokenType');
  for (const name of ['listProducts', 'listProductModules', 'listLicensees', 'listLicenses']) {
    assert.ok((await module(name, { active: 'false', limit: 50 })).every((entry) => !entry.active), `${name}: active`);
  }
  // A window before the account existed: any point outside it would show that it was ignored.
  const window = { start: new Date('2001-01-01T00:00:00Z'), end: new Date('2001-01-02T00:00:00Z') };
  const past = await module('getReport', { reportName: 'requests-day', ...window });
  assert.ok(past.every((series) => series.data.length === 0), 'report start and end');
  return 'parents, shopOnly, tokenType, active';
});

await check('property matching', async () => {
  const [first] = await module('listLicensees', { limit: 1 });
  const found = await module('listLicensees', { matchProperties: [{ name: 'number', value: first.number }] });
  assert.deepEqual(found.map((l) => l.number), [first.number]);
  assert.equal((await module('listLicensees', { matchProperties: [{ name: 'eMail', value: 'nobody@invalid' }] })).length, 0);
  return 'by number';
});

await check('licensee search by email', async () => {
  const known = (await module('listLicensees', { limit: 200 })).find((licensee) => licensee.email);
  if (!known) return 'no licensee with an email on this account: not checked';
  const found = await module('listLicensees', { byEmail: 'one', email: known.email.toUpperCase() });
  assert.ok(found.some((licensee) => licensee.number === known.number), 'search by email');
  return `found in any letter case, ${found.length} match(es)`;
});

for (const name of ['listCountries', 'listCurrencies', 'listLicenseTypes', 'listLicensingModels']) {
  await check(name, async () => `${(await module(name)).length} entries`);
}

for (const reportName of ['requests-day', 'licenses-revenue-day', 'revenue-license-type']) {
  await check(`getReport ${reportName}`, async () => {
    const series = await module('getReport', { reportName, start: new Date(Date.now() - 90 * 86_400_000) });
    assert.ok(series.length > 0, 'no series came back');
    assert.ok(series.every((s) => Array.isArray(s.data)));
    return `${series.length} series`;
  });
}

await check('renderPricingTable', async () => {
  const modules = await module('listProductModules');
  const table = modules.find((m) => m.licensingModel === 'PricingTable');
  if (!table) return 'skipped: the account has no PricingTable module';
  const output = await module('renderPricingTable', { productModuleNumber: table.number });
  assert.equal(typeof output.html, 'string');
  return `${output.html.length} characters of HTML`;
});

await check('watchTransactions', async () => `${(await module('watchTransactions', { limit: 3 })).length} entries`);

await check('dropdowns', async () => {
  const counts = [];
  for (const [name, rpc] of Object.entries(app.rpcs)) {
    const options = await run({ base, communication: json(rpc, 'api'), connection, send });
    assert.ok(options.every((o) => o.label && o.value), `${name}: empty label or value`);
    counts.push(`${name} ${options.length}`);
  }
  return counts.join(', ');
});

await check('validateLicensee (dry run)', async () => {
  const [licensee] = await module('listLicensees', { active: 'true', limit: 1 });
  const all = await module('validateLicensee', { licenseeNumber: licensee.number, dryRun: true });
  assert.equal(typeof all.allValid, 'boolean');
  const modules = await module('listProductModules', { productNumber: licensee.productNumber, limit: 2 });
  const withInput = await module('validateLicensee', {
    licenseeNumber: licensee.number, dryRun: true,
    modules: modules.map((m) => ({ productModuleNumber: m.number, sessionId: 'live-test' }))
  });
  if (all.modules.length) {
    const { productModuleNumber, valid } = all.modules[0];
    const one = await module('validateLicensee', { licenseeNumber: licensee.number, dryRun: true, checkedModuleNumber: productModuleNumber });
    assert.equal(one.checkedModuleValid, valid, 'checked module');
  }
  return `${all.modules.length} modules, ${withInput.modules.length} with module input, valid until ${all.ttl ? 'set' : 'not set'}`;
});

const official = officialClient({ apiKey, username: user, password, baseUrl });

await check('same products as the official JavaScript client', async () => {
  const mine = (await module('listProducts')).map((p) => p.number).sort();
  assert.deepEqual(mine, await official.productNumbers());
  return `${mine.length} products`;
});

await check('same validation as the official JavaScript client', async () => {
  const licensees = await module('listLicensees', { active: 'true', limit: 15 });
  const models = new Set();
  for (const { number } of licensees) {
    let mine;
    try {
      mine = await module('validateLicensee', { licenseeNumber: number, dryRun: true });
    } catch (error) {
      // A product without active modules has nothing to validate.
      if (/No active product modules/.test(error.message)) continue;
      throw error;
    }
    assertSameValidation(mine, await official.validation(number));
    mine.modules.forEach((m) => models.add(m.licensingModel));
  }
  assert.ok(models.size > 0, 'nothing was compared');
  return `${licensees.length} licensees, ${models.size} licensing models`;
});

await check('makeApiCall', async () => {
  const { api } = moduleByName.makeApiCall;
  const output = await run({ base, communication: api, parameters: { url: '/v2/rest/product', method: 'GET' }, connection, send });
  assert.equal(output.statusCode, 200);
  return 'answered';
});

await check('a missing entry', async () => {
  await assert.rejects(module('getProduct', { productNumber: 'does-not-exist-123' }), /HTTP 400.*does not exist/s);
  return 'error message of NetLicensing is shown';
});

console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exitCode = failed ? 1 : 0;
