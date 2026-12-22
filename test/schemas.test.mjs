// Every file of the app against the JSON schemas Make's Apps Editor validates them with
// (test/fixtures/make-schemas, downloaded on the first run).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import Ajv from 'ajv';
import { ROOT } from './support/app.mjs';

const read = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const SCHEMAS = 'test/fixtures/make-schemas';
if (!existsSync(join(ROOT, SCHEMAS))) {
  execFileSync(process.execPath, ['scripts/schemas.mjs'], { cwd: ROOT, stdio: 'inherit' });
}

// The schemas use editor-only keywords and draft-07 forms that Ajv's strict mode rejects.
const ajv = new Ajv({ allErrors: true, strict: false, unicodeRegExp: false, logger: false });
for (const name of readdirSync(join(ROOT, SCHEMAS)).filter((f) => f.endsWith('.json'))) {
  ajv.addSchema(read(`${SCHEMAS}/${name}`), name);
}

function validate(schema, path) {
  const check = ajv.getSchema(schema);
  assert.ok(check(read(path)), `${path}: ${ajv.errorsText(check.errors, { separator: '\n' })}`);
}

test('fetches only master or a commit, not another path', () => {
  for (const ref of ['../../other/repo/master', 'master/../x', 'main', 'v1', 'abc123']) {
    assert.throws(
      () => execFileSync(process.execPath, ['scripts/schemas.mjs', ref], { cwd: ROOT, stdio: 'pipe' }),
      (error) => /master or a 40-character commit/.test(String(error.stderr)),
      ref
    );
  }
});

const manifest = read('makecomapp.json');

test('makecomapp.json', () => validate('makecomapp.schema.json', 'makecomapp.json'));

// Code file key of the manifest to schema, as the editor maps its file names.
const SCHEMA_OF = {
  communication: 'api.json', attach: 'api.json', detach: 'api.json', epoch: 'epoch.json', samples: 'samples.json',
  params: 'parameters.json', staticParams: 'parameters.json', mappableParams: 'parameters.json', interface: 'parameters.json'
};

test('general files', () => {
  validate('base.json', manifest.generalCodeFiles.base);
  validate('common.json', manifest.generalCodeFiles.common);
  validate('groups.json', manifest.generalCodeFiles.groups);
});

for (const [kind, components] of Object.entries(manifest.components)) {
  test(`${kind} files`, () => {
    for (const component of Object.values(components)) {
      for (const [key, path] of Object.entries(component.codeFiles)) {
        // The receiving side of a webhook is not a request and has no schema.
        if (!path || (kind === 'webhook' && key === 'communication')) continue;
        assert.ok(SCHEMA_OF[key], `no schema known for "${key}"`);
        validate(SCHEMA_OF[key], path);
      }
    }
  });
}
