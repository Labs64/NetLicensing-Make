// Downloads the JSON schemas of the Make Apps Editor (MIT, © Celonis) into test/fixtures/make-schemas/,
// which Git ignores. The tests fetch the pinned version when it is missing; `npm run schemas` fetches it
// again, and `node scripts/schemas.mjs master` the latest one.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PINNED = '45affd1fd1092107e1ea5f43e05866633081525a';
const ref = process.argv[2] ?? PINNED;
// The ref becomes part of the address, so "../" could reach another repository.
if (!/^(master|[0-9a-f]{40})$/.test(ref)) {
  console.error('The git ref must be master or a 40-character commit id.');
  process.exit(1);
}
const SOURCE = `https://raw.githubusercontent.com/integromat/vscode-apps-sdk/${ref}`;
const TARGET = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'make-schemas');
const IMLJSON = ['api', 'base', 'common', 'enums', 'epoch', 'groups', 'parameters', 'response', 'samples', 'sources'];
const FILES = [
  'syntaxes/local-development/schemas/makecomapp.schema.json',
  ...IMLJSON.map((name) => `syntaxes/imljson/schemas/${name}.json`)
];

// Everything is downloaded before anything is written, so a failure leaves no half set behind.
const files = await Promise.all(FILES.map(async (path) => {
  const response = await fetch(`${SOURCE}/${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return [path.split('/').at(-1), await response.text()];
}));
mkdirSync(TARGET, { recursive: true });
for (const [name, text] of files) writeFileSync(join(TARGET, name), text);
console.log(`Fetched ${FILES.length} files from integromat/vscode-apps-sdk at ${ref}`);
