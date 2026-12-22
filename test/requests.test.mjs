// Every request the app can send, checked against NetLicensing's OpenAPI description
// (test/fixtures/netlicensing.yaml, refreshed with `npm run spec`).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { app, base, json, modules, ROOT, variants } from './support/app.mjs';
import { run } from './support/run.mjs';
import { DEFAULT_BASE_URL as BASE } from '../scripts/app/iml.mjs';

const spec = parse(readFileSync(join(ROOT, 'test', 'fixtures', 'netlicensing.yaml'), 'utf8'), { merge: true, maxAliasCount: -1 });
const resolve = (node) => (node?.$ref ? resolve(node.$ref.slice(2).split('/').reduce((n, key) => n[key], spec)) : node);
const formProperties = (schema) => {
  const resolved = resolve(schema);
  if (!resolved) return {};
  return Object.assign({}, resolved.properties, ...(resolved.allOf ?? []).map(formProperties));
};

const operations = Object.entries(spec.paths).flatMap(([path, entry]) => ['get', 'post', 'delete']
  .filter((method) => entry[method])
  .map((method) => ({
    id: entry[method].operationId,
    roles: entry[method]['x-netlicensing-roles'] ?? [],
    method: method.toUpperCase(),
    path,
    pattern: new RegExp(`^${path.replace(/\{\w+\}/g, '[^/]+')}$`),
    form: formProperties(entry[method].requestBody?.content?.['application/x-www-form-urlencoded']?.schema),
    query: (entry[method].parameters ?? []).map(resolve).filter((p) => p.in === 'query').map((p) => p.name)
  })));

/** Licensee contact data is stored as custom properties, under the names the NetLicensing Shop uses. */
const CONTACT = ['email', 'fullName', 'companyName', 'address1', 'zip', 'city', 'country'];

/** Fields the API accepts although its description does not list them. */
const UNDOCUMENTED = {
  createLicensee: CONTACT,
  updateLicensee: CONTACT,
  // The wiki's "Create transaction" example sends the licensee.
  createTransaction: ['licenseeNumber'],
  updateTransaction: ['licenseeNumber'],
  updatePaymentMethod: ['paypal.subject']
};
const NUMBERED = ['productModuleNumber', 'sessionId', 'action', 'maxCheckoutValidity', 'nodeSecret', 'usedQuantity', 'reserveQuantity'];

/** The first request of a run. */
async function firstRequest(communication, parameters) {
  let sent;
  await run({
    base, communication, parameters,
    send: async (request) => {
      sent ??= request;
      const page = communication.headers?.Accept === 'text/html';
      return { statusCode: 200, body: page ? '<div class="nlic-pricing-table"></div>' : { infos: { info: [] }, items: { item: [] } } };
    }
  });
  return sent;
}

const bodyKeys = (request) => {
  if (request.body === undefined) return [];
  if (typeof request.body === 'string') return [...new URLSearchParams(request.body).keys()];
  return Object.keys(request.body);
};

function match(request, where) {
  assert.ok(request.url.startsWith(`${BASE}/`), `${where}: ${request.url}`);
  const path = request.url.slice(BASE.length);
  const found = operations.filter((o) => o.method === request.method && o.pattern.test(path));
  // A literal path wins over one with a parameter.
  const operation = found.find((o) => o.path === path) ?? found[0];
  assert.ok(operation, `${where}: ${request.method} ${path} is not in the API description`);
  for (const key of Object.keys(request.qs)) {
    const known = operation.query.includes(key) || (key === 'forceCascade' && request.method === 'DELETE');
    assert.ok(known, `${where}: ${operation.id} has no query parameter "${key}"`);
  }
  return operation;
}

/** The lowest API key role an operation allows, as the module descriptions name it. */
const lowestRole = (operation) => ['Licensee', 'Analytics', 'Operation', 'Maintenance', 'Admin']
  .find((role) => operation.roles.includes(`ROLE_APIKEY_${role.toUpperCase()}`));

const covered = new Set();

for (const module of modules.filter((m) => m.api.url && m.name !== 'makeApiCall')) {
  test(`${module.name} sends a request the API describes`, async () => {
    for (const parameters of variants(module.fields)) {
      const request = await firstRequest(module.api, { ...parameters, limit: 5 });
      const operation = match(request, module.name);
      covered.add(operation.id);
      // Creating a token is open to every role, but API keys need Admin: the description says so.
      if (module.name !== 'createToken') {
        const role = lowestRole(operation);
        assert.ok(module.description.endsWith(`API key role: ${role}${role === 'Admin' ? '' : ' or higher'}.`),
          `${module.name}: ${operation.id} needs ${lowestRole(operation)}, described as "${module.description}"`);
      }
      for (const key of bodyKeys(request)) {
        const known = key in operation.form
          // The name of a custom property, as filled in by variants().
          || key === 'ID-001'
          || (operation.id === 'validateLicensee' && NUMBERED.includes(key.replace(/\d+$/, '')))
          || UNDOCUMENTED[operation.id]?.includes(key);
        assert.ok(known, `${module.name}: ${operation.id} has no form field "${key}"`);
      }
      assert.ok(!JSON.stringify(request).includes('undefined'), `${module.name}: "undefined" in the request`);
    }
  });
}

test('every operation of the API has a module', () => {
  // The same validation as POST, in the query string.
  const skipped = ['validateLicenseeGet'];
  assert.deepEqual(operations.map((o) => o.id).filter((id) => !covered.has(id) && !skipped.includes(id)), []);
});

test('dropdowns, connection and webhook call operations of the API', async () => {
  for (const [name, rpc] of Object.entries(app.rpcs)) match(await firstRequest(json(rpc, 'api'), {}), name);
  const connection = json(app.connections.netlicensing, 'api');
  assert.ok(connection.url.startsWith('{{ifempty(parameters.baseUrl'));
  const webhook = app.webhooks.netlicensing;
  const attach = await firstRequest(json(webhook, 'attach'), { events: ['LICENSE_CREATED', 'LICENSEE_CREATED'] });
  assert.equal(match(attach, 'attach').id, 'createNotification');
  assert.equal(attach.body.events, 'LICENSE_CREATED,LICENSEE_CREATED');
  assert.equal(json(webhook, 'detach').method, 'DELETE');
});
