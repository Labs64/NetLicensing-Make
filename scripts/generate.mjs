// Writes the app in Make's local development layout (makecomapp.json and one folder per
// component). The definitions in scripts/app/ are the source of truth: edit them, then run
// `npm run generate`. Hand edits to the generated files are overwritten.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, connection, rpcs, webhook } from './app/components.mjs';
import { groups, modules } from './app/modules.mjs';

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

const write = (path, data) => {
  const file = join(APP_DIR, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return path;
};

for (const dir of ['connections', 'webhooks', 'rpcs', 'modules']) {
  rmSync(join(APP_DIR, dir), { recursive: true, force: true });
}

const KEBAB = { staticParams: 'static-params', mappableParams: 'mappable-params' };
const files = (folder, id, code) => Object.fromEntries(Object.entries(code).map(([kind, data]) => [
  kind, write(`${folder}/${id}/${id}.${KEBAB[kind] ?? kind}.iml.json`, data)
]));

const manifest = {
  fileVersion: 1,
  generalCodeFiles: {
    base: write('general/base.iml.json', base),
    // Not uploaded on purpose: Make's common data holds the credentials that are entered in Make itself,
    // and writing {} over it would erase them. This app has none, so the file stays empty.
    common: write('general/common.json', {}),
    readme: 'general/readme.md',
    groups: write('modules/groups.json', groups)
  },
  components: {
    connection: {
      [connection.id]: {
        label: connection.label,
        connectionType: 'basic',
        codeFiles: {
          ...files('connections', connection.id, { communication: connection.communication, params: connection.params }),
          common: null
        }
      }
    },
    webhook: {
      [webhook.id]: {
        label: webhook.label,
        webhookType: 'web',
        connection: connection.id,
        codeFiles: {
          ...files('webhooks', webhook.id, {
            communication: webhook.communication, params: webhook.params, attach: webhook.attach, detach: webhook.detach
          }),
          update: null,
          requiredScope: null
        }
      }
    },
    module: Object.fromEntries(Object.entries(modules).map(([id, module]) => [id, {
      label: module.label,
      description: module.description,
      moduleType: module.type,
      ...(module.crud && { actionCrud: module.crud }),
      connection: module.connection,
      ...(module.webhook && { webhook: module.webhook }),
      codeFiles: files('modules', id, module.code)
    }])),
    rpc: Object.fromEntries(Object.entries(rpcs).map(([id, rpc]) => [id, {
      label: rpc.label,
      connection: connection.id,
      codeFiles: files('rpcs', id, { communication: rpc.communication, params: rpc.params })
    }])),
    function: {},
    // SDK Endpoints are not used; the editor's schema requires the key.
    endpoint: {}
  },
  // Added by the Make Apps Editor when the app is linked to an account. They are kept as they are,
  // and the repository holds an empty list.
  origins: existsSync(join(APP_DIR, 'makecomapp.json')) ? JSON.parse(readFileSync(join(APP_DIR, 'makecomapp.json'), 'utf8')).origins ?? [] : []
};
write('makecomapp.json', manifest);

console.log(`Generated ${Object.keys(modules).length} modules and ${Object.keys(rpcs).length} RPCs in ${APP_DIR}`);
