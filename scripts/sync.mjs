// Brings the app in a Make account in line with the files in this folder.
// Management code that runs on your machine; it is not part of the Make app.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP } from './app/components.mjs';

// Sections Make's own Apps Editor uploads for each module type.
export const MODULE_SECTIONS = {
  1: ['api', 'epoch', 'parameters', 'interface', 'samples'], // polling trigger
  4: ['api', 'parameters', 'expect', 'interface', 'samples'], // action
  9: ['api', 'parameters', 'expect', 'interface', 'samples'], // search
  10: ['api', 'parameters', 'interface', 'samples'], // instant trigger
  12: ['api', 'parameters', 'expect', 'interface', 'samples'] // universal
};
export const TYPE_IDS = { trigger: 1, action: 4, search: 9, instant_trigger: 10, universal: 12 };
const WEBHOOK_SECTIONS = ['api', 'parameters', 'attach', 'detach'];

// Section names of the API, and the code file that holds each in makecomapp.json.
const CODE_FILES = {
  module: { api: 'communication', parameters: 'staticParams', expect: 'mappableParams', interface: 'interface', samples: 'samples', epoch: 'epoch' },
  other: { api: 'communication', parameters: 'params', attach: 'attach', detach: 'detach' }
};

/** Reads the app as described by makecomapp.json, the manifest of Make's Apps Editor. */
export function loadApp(dir) {
  const read = (path) => readFileSync(join(dir, path), 'utf8');
  const manifest = JSON.parse(read('makecomapp.json'));
  const components = (kind, metadata) => Object.fromEntries(Object.entries(manifest.components[kind]).map(([id, entry]) => [id, {
    metadata: metadata(entry),
    section: (section) => read(entry.codeFiles[CODE_FILES[kind === 'module' ? 'module' : 'other'][section]])
  }]));
  const icon = join(dir, 'assets', 'icon.png');
  return {
    metadata: APP,
    base: read(manifest.generalCodeFiles.base),
    groups: read(manifest.generalCodeFiles.groups),
    docs: read(manifest.generalCodeFiles.readme),
    icon: existsSync(icon) ? readFileSync(icon) : null,
    connections: components('connection', (c) => ({ label: c.label, type: c.connectionType })),
    webhooks: components('webhook', (w) => ({ label: w.label, type: w.webhookType })),
    rpcs: components('rpc', (r) => ({ label: r.label })),
    modules: components('module', (m) => ({
      typeId: TYPE_IDS[m.moduleType], label: m.label, description: m.description,
      crud: m.actionCrud, accountName: m.connection, hookName: m.webhook
    }))
  };
}

// Make may return a section as text or as parsed JSON; compare the meaning, not the bytes.
export function canonical(value) {
  if (typeof value === 'string') {
    try {
      return canonical(JSON.parse(value));
    } catch {
      return value.trim();
    }
  }
  const sort = (v) => (Array.isArray(v) ? v.map(sort)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]))
      : v);
  return JSON.stringify(sort(value ?? null));
}

/**
 * @param make   `new Make(token, zone)` from @makehq/sdk
 * @param app    result of loadApp()
 * @param state  remote identifiers ({ name, version, connection, webhook }) and the icon's hash; updated in place
 * @param apply  false: report differences only. true: write them, then read them back.
 * Nothing is ever deleted or published.
 */
export async function syncApp(make, app, state, { apply = false, allowPublic = false, save = () => {}, log = () => {} } = {}) {
  const sdk = make.sdk;
  const result = { changed: [], failed: [], remoteOnly: [] };

  if (!state.name) {
    const wanted = app.metadata.name;
    // Also proves the token can read custom apps, before anything is written.
    const existing = await sdk.apps.list({ cols: ['name', 'version'] });
    if (!apply) {
      // Access to Make works. There is nothing to compare with yet, and this is not a failure.
      log('differs  app (make-app.json records no app yet; `npm run upload` creates it)');
      result.changed.push('app (not in Make yet)');
      return result;
    }
    if (existing.some((a) => a.name === wanted || a.name.startsWith(`${wanted}-`))) {
      throw new Error(`An app named like "${wanted}" already exists. Record its name and version in make-app.json to update it.`);
    }
    const { label, description, theme, language } = app.metadata;
    const created = await sdk.apps.create({
      name: wanted, label, description, theme, language, private: true, audience: 'global'
    });
    // Make may add a suffix to the requested name, so record what it returned.
    Object.assign(state, { name: created.name, version: created.version });
    save(state);
    result.changed.push(`app ${state.name}`);
  }

  const { name, version } = state;
  const remoteApp = await sdk.apps.get(name, version, { cols: ['name', 'version', 'public'] });
  if (apply && remoteApp.public && !allowPublic) {
    throw new Error(`"${name}" is public: changes reach its users immediately. Re-run with --allow-public to accept that.`);
  }

  async function section(label, read, write, source) {
    const wanted = canonical(source);
    // A section that was never written may answer 404.
    const current = async () => canonical(await read().catch((error) => {
      if (error?.statusCode === 404) return null;
      throw error;
    }));
    if (await current() === wanted) return;
    result.changed.push(label);
    log(`${apply ? 'write' : 'differs'}  ${label}`);
    if (!apply) return;
    await write(source);
    if (await current() !== wanted) result.failed.push(`${label}: read back differs from the local file`);
  }

  await section('app/base', () => sdk.apps.getSection(name, version, 'base'),
    (v) => sdk.apps.setSection(name, version, 'base', v), app.base);

  // Returns the remote name of a component, creating it when it is missing.
  async function ensure(kind, list, matches, create) {
    const found = (await list()).find(matches);
    if (found) return found.name;
    result.changed.push(kind);
    log(`${apply ? 'create' : 'missing'}  ${kind}`);
    if (!apply) return null;
    return (await create()).name;
  }

  // One connection and one webhook per app: connection and webhook names are assigned by Make.
  for (const [local, { metadata, section: source }] of Object.entries(app.connections)) {
    const remote = await ensure(`connection ${local}`, () => sdk.connections.list(name),
      (c) => c.name === state.connection || c.label === metadata.label,
      () => sdk.connections.create(name, { type: metadata.type, label: metadata.label }));
    if (!remote) continue;
    state.connection = remote;
    if (apply) save(state);
    for (const s of ['api', 'parameters']) {
      await section(`connection ${local}/${s}`, () => sdk.connections.getSection(remote, s),
        (v) => sdk.connections.setSection(remote, s, v), source(s));
    }
  }

  for (const [local, { metadata, section: source }] of Object.entries(app.webhooks)) {
    const remote = await ensure(`webhook ${local}`, () => sdk.webhooks.list(name),
      (w) => w.name === state.webhook || w.label === metadata.label,
      // `connection` is accepted by the API but missing from the SDK's types.
      () => sdk.webhooks.create(name, { type: metadata.type, label: metadata.label, connection: state.connection }));
    if (!remote) continue;
    state.webhook = remote;
    if (apply) save(state);
    for (const s of WEBHOOK_SECTIONS) {
      await section(`webhook ${local}/${s}`, () => sdk.webhooks.getSection(remote, s),
        (v) => sdk.webhooks.setSection(remote, s, v), source(s));
    }
  }

  // RPCs come before the modules whose dropdowns use them.
  const remoteRpcs = (await sdk.rpcs.list(name, version)).map((r) => r.name);
  for (const [rpc, { metadata, section: source }] of Object.entries(app.rpcs)) {
    if (!remoteRpcs.includes(rpc)) {
      result.changed.push(`rpc ${rpc}`);
      log(`${apply ? 'create' : 'missing'}  rpc ${rpc}`);
      if (!apply) continue;
      await sdk.rpcs.create(name, version, { name: rpc, label: metadata.label });
    }
    const full = await sdk.rpcs.get(name, version, rpc);
    if (full.connection !== state.connection || full.label !== metadata.label) {
      result.changed.push(`rpc ${rpc} connection`);
      if (apply) await sdk.rpcs.update(name, version, rpc, { label: metadata.label, connection: state.connection });
    }
    for (const s of ['api', 'parameters']) {
      await section(`rpc ${rpc}/${s}`, () => sdk.rpcs.getSection(name, version, rpc, s),
        (v) => sdk.rpcs.setSection(name, version, rpc, s, v), source(s));
    }
  }

  const remoteModules = (await sdk.modules.list(name, version)).map((m) => m.name);
  for (const [module, { metadata, section: source }] of Object.entries(app.modules)) {
    const { typeId, label, description, crud } = metadata;
    const connection = metadata.accountName ? state.connection : undefined;
    const webhook = metadata.hookName ? state.webhook : undefined;
    if (!remoteModules.includes(module)) {
      result.changed.push(`module ${module}`);
      log(`${apply ? 'create' : 'missing'}  module ${module}`);
      if (!apply) continue;
      // `connection`, `webhook` and `crud` are accepted by the API but missing from the SDK's types.
      await sdk.modules.create(name, version, {
        name: module, typeId, label, description, moduleInitMode: 'blank',
        ...(connection && { connection }), ...(webhook && { webhook }), ...(crud && { crud })
      });
    }
    let full = await sdk.modules.get(name, version, module);
    const stale = full.label !== label || full.description !== description || (connection && full.connection !== connection);
    if (stale) {
      result.changed.push(`module ${module} details`);
      if (apply) {
        await sdk.modules.update(name, version, module, { label, description, ...(connection && { connection }) });
        full = await sdk.modules.get(name, version, module);
      }
    }
    // The SDK reads `crud` of a module but has no `crud` in its update body, so a changed one cannot be written.
    if (crud && full.crud !== crud) {
      result.failed.push(`module ${module}: crud is ${full.crud}, expected ${crud}. The update call has no crud field: change it in Make, or delete the module and re-run.`);
    }
    // The type and webhook of an existing module cannot be changed through the API.
    if (full.typeId !== typeId) result.failed.push(`module ${module}: type is ${full.typeId}, expected ${typeId}. Delete it in Make and re-run.`);
    if (webhook && full.webhook !== webhook) result.failed.push(`module ${module}: not linked to webhook ${webhook}. Delete it in Make and re-run.`);
    for (const s of MODULE_SECTIONS[typeId]) {
      await section(`module ${module}/${s}`, () => sdk.modules.getSection(name, version, module, s),
        (v) => sdk.modules.setSection(name, version, module, s, v), source(s));
    }
  }
  result.remoteOnly = remoteModules.filter((m) => !app.modules[m]);

  // Groups and docs name modules, so they are written last.
  await section('app/groups', () => sdk.apps.getSection(name, version, 'groups'),
    (v) => sdk.apps.setSection(name, version, 'groups', v), app.groups);
  await section('app/docs', () => sdk.apps.getDocs(name, version),
    (v) => sdk.apps.setDocs(name, version, v), app.docs);

  // Make may convert the image, so it cannot be compared with the local file. The hash of the last
  // upload is kept instead: an icon changed in Make itself is not noticed.
  const hash = app.icon && createHash('sha256').update(app.icon).digest('hex');
  if (hash && hash !== state.icon) {
    result.changed.push('app/icon');
    log(`${apply ? 'write' : 'differs'}  app/icon`);
    if (apply) {
      await sdk.apps.setIcon(name, version, app.icon);
      state.icon = hash;
      save(state);
    }
  }
  return result;
}
