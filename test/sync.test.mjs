// Runs the upload logic against an in-memory stand-in for Make.
// It checks our sequencing, not whether Make accepts the app.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Make } from '@makehq/sdk';
import { loadApp, syncApp } from '../scripts/sync.mjs';

const app = loadApp(join(dirname(fileURLToPath(import.meta.url)), '..'));

function fakeMake() {
  const writes = [];
  const sections = new Map();
  const items = { apps: [], connections: [], webhooks: [], rpcs: [], modules: [] };
  const find = (kind, name) => items[kind].find((i) => i.name === name);
  const add = (kind, item) => {
    writes.push(`create ${kind} ${item.name}`);
    items[kind].push(item);
    return item;
  };
  const patch = (kind, name, body) => {
    writes.push(`update ${kind} ${name}`);
    return Object.assign(find(kind, name), body);
  };
  // Returns parsed JSON, as Make may, to exercise the comparison.
  const getSection = (...key) => async () => {
    const value = sections.get(key.join('/'));
    if (value === undefined) throw Object.assign(new Error('not found'), { statusCode: 404 });
    try { return JSON.parse(value); } catch { return value; }
  };
  const setSection = (value, ...key) => {
    writes.push(`set ${key.join('/')}`);
    sections.set(key.join('/'), value);
  };
  const sdk = {
    apps: {
      list: async () => items.apps,
      // Make can add a suffix to the requested name.
      create: async (body) => add('apps', { ...body, name: `${body.name}-x1`, version: 1, public: false }),
      get: async (name) => find('apps', name),
      getSection: (n, v, s) => getSection('app', s)(),
      setSection: async (n, v, s, body) => setSection(body, 'app', s),
      getDocs: () => getSection('app', 'docs')(),
      setDocs: async (n, v, body) => setSection(body, 'app', 'docs'),
      setIcon: async (n, v, body) => setSection(body, 'app', 'icon')
    },
    connections: {
      list: async () => items.connections,
      create: async (appName, body) => add('connections', { ...body, name: `${appName}1` }),
      getSection: (n, s) => getSection('connection', n, s)(),
      setSection: async (n, s, body) => setSection(body, 'connection', n, s)
    },
    webhooks: {
      list: async () => items.webhooks,
      create: async (appName, body) => add('webhooks', { ...body, name: `${appName}-hook` }),
      getSection: (n, s) => getSection('webhook', n, s)(),
      setSection: async (n, s, body) => setSection(body, 'webhook', n, s)
    },
    rpcs: {
      list: async () => items.rpcs,
      create: async (n, v, body) => add('rpcs', { ...body }),
      get: async (n, v, rpc) => find('rpcs', rpc),
      update: async (n, v, rpc, body) => patch('rpcs', rpc, body),
      getSection: (n, v, rpc, s) => getSection('rpc', rpc, s)(),
      setSection: async (n, v, rpc, s, body) => setSection(body, 'rpc', rpc, s)
    },
    modules: {
      list: async () => items.modules,
      create: async (n, v, body) => add('modules', { ...body }),
      get: async (n, v, module) => find('modules', module),
      update: async (n, v, module, body) => patch('modules', module, body),
      getSection: (n, v, module, s) => getSection('module', module, s)(),
      setSection: async (n, v, module, s, body) => setSection(body, 'module', module, s)
    }
  };
  return { sdk, writes, items, sections };
}

test('creates a private app, links its parts, and a second run writes nothing', async () => {
  const make = fakeMake();
  const state = {};
  const first = await syncApp(make, app, state, { apply: true });
  assert.deepEqual(first.failed, []);
  const { icon, ...names } = state;
  assert.match(icon, /^[0-9a-f]{64}$/);
  assert.deepEqual(names, { name: 'netlicensing-x1', version: 1, connection: 'netlicensing-x11', webhook: 'netlicensing-x1-hook' });
  assert.equal(make.items.apps[0].private, true);
  assert.equal(make.items.modules.length, Object.keys(app.modules).length);
  assert.ok(make.items.modules.filter((m) => m.name !== 'watchEvents').every((m) => m.connection === state.connection));
  assert.equal(make.items.modules.find((m) => m.name === 'watchEvents').webhook, state.webhook);
  assert.ok(make.items.rpcs.every((r) => r.connection === state.connection));

  make.writes.length = 0;
  const second = await syncApp(make, app, state, { apply: true });
  assert.deepEqual(make.writes, []);
  assert.deepEqual(second.changed, []);
});

test('diff mode reports an edited section without writing it', async () => {
  const make = fakeMake();
  const state = {};
  await syncApp(make, app, state, { apply: true });
  make.sections.set('module/getProduct/api', '{}');
  make.writes.length = 0;
  const result = await syncApp(make, app, state);
  assert.deepEqual(result.changed, ['module getProduct/api']);
  assert.deepEqual(make.writes, []);
});

test('a changed crud type of an existing module is reported, because the update call cannot write it', async () => {
  const make = fakeMake();
  const state = {};
  const [name, { metadata }] = Object.entries(app.modules).find(([, m]) => m.metadata.crud);
  assert.deepEqual((await syncApp(make, app, state, { apply: true })).failed, []);
  make.items.modules.find((m) => m.name === name).crud = 'other';
  make.writes.length = 0;
  for (const apply of [false, true]) {
    const result = await syncApp(make, app, state, { apply });
    assert.deepEqual(result.failed, [`module ${name}: crud is other, expected ${metadata.crud}. The update call has no crud field: change it in Make, or delete the module and re-run.`]);
  }
  assert.deepEqual(make.writes, []);
});

test('the icon is compared with the one uploaded last, and written only when it changed', async () => {
  const make = fakeMake();
  const state = {};
  await syncApp(make, app, state, { apply: true });
  assert.equal(make.writes.filter((w) => w === 'set app/icon').length, 1);
  const changed = { ...app, icon: Buffer.concat([app.icon, Buffer.from('x')]) };
  make.writes.length = 0;
  assert.deepEqual((await syncApp(make, changed, state)).changed, ['app/icon']);
  assert.deepEqual(make.writes, []);
  assert.deepEqual((await syncApp(make, changed, state, { apply: true })).changed, ['app/icon']);
  assert.deepEqual(make.writes, ['set app/icon']);
  assert.deepEqual((await syncApp(make, changed, state, { apply: true })).changed, []);
});

test('diff says that the app is not in Make yet, and writes nothing', async () => {
  const make = fakeMake();
  const result = await syncApp(make, app, {});
  assert.deepEqual(result.changed, ['app (not in Make yet)']);
  assert.deepEqual(make.writes, []);
});

test('refuses to adopt an existing app or to change a public one unasked', async () => {
  const make = fakeMake();
  make.items.apps.push({ name: 'netlicensing', version: 1, public: true });
  await assert.rejects(syncApp(make, app, {}, { apply: true }), /already exists/);
  await assert.rejects(syncApp(make, app, { name: 'netlicensing', version: 1 }, { apply: true }), /is public/);
  assert.deepEqual(make.writes, []);
});

test('the stand-in only uses methods the installed SDK has', () => {
  const { sdk } = new Make('unused', 'eu1.make.com');
  for (const [resource, methods] of Object.entries(fakeMake().sdk)) {
    for (const method of Object.keys(methods)) assert.equal(typeof sdk[resource][method], 'function', `sdk.${resource}.${method}`);
  }
});
