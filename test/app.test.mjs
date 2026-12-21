// Structure of the generated app, and the rules Make's app review checks in the code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { app, base, json, moduleByName, modules, ROOT } from './support/app.mjs';

// Dot files, such as the .DS_Store that macOS leaves behind, are not part of the app.
const files = (dir) => readdirSync(dir).filter((entry) => !entry.startsWith('.')).flatMap((entry) => {
  const path = join(dir, entry);
  return statSync(path).isDirectory() ? files(path) : [path];
});
const GENERATED = ['connections', 'webhooks', 'rpcs', 'modules'];
const strings = (value) => (typeof value === 'string' ? [value]
  : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []);

test('generated files match scripts/app/', () => {
  const copy = mkdtempSync(join(tmpdir(), 'nl-make-'));
  cpSync(join(ROOT, 'scripts'), join(copy, 'scripts'), { recursive: true });
  mkdirSync(join(copy, 'general'));
  cpSync(join(ROOT, 'makecomapp.json'), join(copy, 'makecomapp.json')); // carries the editor's origins
  execFileSync(process.execPath, [join(copy, 'scripts', 'generate.mjs')], { stdio: 'ignore' });
  for (const file of files(copy)) {
    const path = relative(copy, file);
    if (path.startsWith('scripts')) continue;
    assert.equal(readFileSync(join(ROOT, path), 'utf8'), readFileSync(file, 'utf8'), `${path}: run npm run generate`);
  }
  for (const dir of GENERATED) {
    const names = (root) => files(join(root, dir)).map((f) => relative(root, f)).sort();
    assert.deepEqual(names(ROOT), names(copy), `stale files in ${dir}/`);
  }
});

test('makecomapp.json lists exactly the files that exist', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'makecomapp.json'), 'utf8'));
  const listed = [
    ...Object.values(manifest.generalCodeFiles),
    ...Object.values(manifest.components).flatMap(Object.values).flatMap((c) => Object.values(c.codeFiles))
  ].filter(Boolean).sort();
  const present = [...GENERATED, 'general'].flatMap((dir) => files(join(ROOT, dir))).map((f) => relative(ROOT, f)).sort();
  assert.deepEqual(listed, present);
});

/** The operations of n8n-nodes-netlicensing, resource by resource, and the module for each. */
const N8N_PARITY = {
  product: { create: 'createProduct', delete: 'deleteProduct', get: 'getProduct', list: 'listProducts', resolveDiscount: 'resolveDiscount', update: 'updateProduct' },
  productModule: { create: 'createProductModule', delete: 'deleteProductModule', get: 'getProductModule', list: 'listProductModules', renderPricingTable: 'renderPricingTable', update: 'updateProductModule' },
  licenseTemplate: { create: 'createLicenseTemplate', delete: 'deleteLicenseTemplate', get: 'getLicenseTemplate', list: 'listLicenseTemplates', update: 'updateLicenseTemplate' },
  licensee: { activate: 'activateLicensee', create: 'createLicensee', deactivate: 'deactivateLicensee', delete: 'deleteLicensee', get: 'getLicensee', list: 'listLicensees', transfer: 'transferLicenses', update: 'updateLicensee', validate: 'validateLicensee' },
  license: { activate: 'activateLicense', create: 'createLicense', deactivate: 'deactivateLicense', delete: 'deleteLicense', get: 'getLicense', list: 'listLicenses', update: 'updateLicense' },
  bundle: { create: 'createBundle', delete: 'deleteBundle', get: 'getBundle', list: 'listBundles', obtain: 'obtainBundle', update: 'updateBundle' },
  token: { create: 'createToken', delete: 'deleteToken', get: 'getToken', list: 'listTokens' },
  transaction: { create: 'createTransaction', get: 'getTransaction', list: 'listTransactions', sendOrderConfirmation: 'sendOrderConfirmation', update: 'updateTransaction' },
  notification: { create: 'createNotification', delete: 'deleteNotification', get: 'getNotification', list: 'listNotifications', update: 'updateNotification' },
  paymentMethod: { get: 'getPaymentMethod', list: 'listPaymentMethods', update: 'updatePaymentMethod' },
  report: { get: 'getReport' },
  utility: { listCountries: 'listCountries', listCurrencies: 'listCurrencies', listLicenseTypes: 'listLicenseTypes', listLicensingModels: 'listLicensingModels' },
  trigger: { events: 'watchEvents' }
};

test('covers every operation of the n8n node', () => {
  const wanted = Object.values(N8N_PARITY).flatMap(Object.values);
  assert.deepEqual(wanted.filter((name) => !moduleByName[name]), []);
});

test('the review scenarios in SUBMISSION.md use every module', () => {
  const document = readFileSync(join(ROOT, 'SUBMISSION.md'), 'utf8');
  assert.deepEqual(modules.map((m) => m.name).filter((name) => !document.includes(`\`${name}\``)), []);
});

test('every module is in exactly one group', () => {
  const grouped = JSON.parse(app.groups).flatMap((g) => g.modules).sort();
  assert.deepEqual(grouped, modules.map((m) => m.name).sort());
});

test('the picker starts with the jobs people come for', () => {
  const [checks, grants, triggers, ...records] = JSON.parse(app.groups);
  assert.deepEqual(checks.modules, ['validateLicensee']);
  assert.deepEqual(grants.modules, ['createShopLink', 'createLicense', 'obtainBundle', 'deactivateLicense', 'activateLicense']);
  assert.deepEqual(triggers.modules, ['watchEvents', 'watchTransactions']);
  assert.deepEqual(records.slice(0, 2).map((g) => g.label), ['Licensees', 'Licenses']);
  assert.equal(records.at(-1).label, 'Other');
});

const PROPER = /^(API|HTML|VAT|URL|NetLicensing)$/;
test('names, labels and descriptions follow Make conventions', () => {
  const labels = new Set();
  for (const { name, label, description, typeId } of modules) {
    assert.match(name, /^[a-zA-Z][0-9a-zA-Z]{2,47}$/, name);
    assert.ok(!labels.has(label), `${name}: duplicate label "${label}"`);
    labels.add(label);
    assert.match(label, /^[A-Z]/, name);
    for (const word of label.split(' ').slice(1)) {
      assert.ok(!/^[A-Z]/.test(word) || PROPER.test(word), `${name}: label "${label}" is not in sentence case`);
    }
    assert.ok(description.endsWith('.'), `${name}: description must end with a period`);
    if (typeId === 1 || typeId === 10) assert.match(label, /^Watch /, name);
  }
});

test('fields and references resolve', () => {
  for (const { name, api, fields, typeId } of modules) {
    const names = fields.flatMap((f) => [f.name, ...(Array.isArray(f.options) ? f.options.flatMap((o) => (o.nested ?? []).map((n) => n.name)) : [])]);
    const source = JSON.stringify(api);
    for (const [, used] of source.matchAll(/parameters\.(\w+)/g)) assert.ok(names.includes(used), `${name}: no field "${used}"`);
    // A field that reaches no request would silently do nothing.
    if (typeId !== 10) for (const field of names) assert.ok(source.includes(`parameters.${field}`), `${name}: field "${field}" is not used`);
    for (const text of strings(fields)) {
      if (text.startsWith('rpc://')) assert.ok(app.rpcs[text.slice(6)], `${name}: unknown RPC ${text}`);
    }
  }
});

test('searches and triggers have a limit; other lists are bounded', () => {
  for (const { name, typeId, api, fields } of modules) {
    if (typeId !== 9 && typeId !== 1) continue;
    assert.equal(api.response.limit, '{{parameters.limit}}', name);
    assert.ok(fields.some((f) => f.name === 'limit'), `${name}: no limit field`);
  }
  for (const [name, rpc] of Object.entries(app.rpcs)) {
    const api = json(rpc, 'api');
    assert.equal(api.response.limit, 500, name);
    assert.ok(api.pagination.condition, name);
  }
});

test('requests that carry the API key are sanitized and handle errors', () => {
  const connection = json(app.connections.netlicensing, 'api');
  for (const api of [base, connection]) {
    assert.ok(api.log.sanitize.includes('request.headers.authorization'));
    assert.match(api.headers.Authorization, /^Basic \{\{base64\(/);
    assert.ok(api.response.error.message);
  }
  for (const { name, api } of modules) {
    if (api.log) assert.ok(api.log.sanitize.includes('request.headers.authorization'), name);
    // NetLicensing can report a failure inside a successful response.
    if (api.url && !['makeApiCall', 'renderPricingTable'].includes(name)) assert.ok(api.response.valid, `${name}: no response.valid`);
  }
  // Responses with keys or payment credentials stay out of the logs.
  for (const name of ['listTokens', 'getToken', 'createToken', 'createShopLink', 'listPaymentMethods', 'getPaymentMethod', 'updatePaymentMethod']) {
    assert.ok(moduleByName[name].api.log.sanitize.includes('response.body.items'), name);
  }
});

test('Make an API call keeps what it sends and receives out of the logs', () => {
  // It can reach any endpoint, such as the token list or a notification with its secret address.
  const { sanitize } = moduleByName.makeApiCall.api.log;
  for (const path of ['request.headers.authorization', 'request.body', 'response.body.items']) {
    assert.ok(sanitize.includes(path), path);
  }
});

test('a Make webhook address stays out of the request logs', () => {
  const sanitized = (api, name) => api.log?.sanitize ?? assert.fail(`${name}: no log entry`);
  const read = ['listNotifications', 'getNotification', 'createNotification', 'updateNotification'].map((name) => [name, moduleByName[name].api]);
  const [[, webhook]] = Object.entries(app.webhooks);
  const attach = json(webhook, 'attach');
  for (const [name, api] of [...read, ['rpc listNotifications', json(app.rpcs.listNotifications, 'api')], ['attach', attach]]) {
    assert.ok(sanitized(api, name).includes('response.body.items'), name);
    assert.ok(sanitized(api, name).includes('request.headers.authorization'), name);
  }
  for (const [name, api] of [...read.slice(2), ['attach', attach]]) {
    assert.ok(sanitized(api, name).includes('request.body.endpoint'), name);
  }
});

test('every IML expression is closed', () => {
  const all = [join(ROOT, 'makecomapp.json'), ...[...GENERATED, 'general'].flatMap((d) => files(join(ROOT, d)))];
  for (const file of all.filter((f) => f.endsWith('.json'))) {
    for (const text of strings(JSON.parse(readFileSync(file, 'utf8')))) {
      assert.equal(text.split('{{').length, text.split('}}').length, `${relative(ROOT, file)}: ${text}`);
    }
  }
});
