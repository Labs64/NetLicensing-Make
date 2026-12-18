// The documentation that people and AI agents work from must not point at things that are gone.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const DOCS = ['AGENTS.md', 'CONTRIBUTING.md', 'README.md', 'SUBMISSION.md', '.github/PULL_REQUEST_TEMPLATE.md'];
const { scripts } = JSON.parse(read('package.json'));

for (const doc of DOCS) {
  test(`${doc}: commands and file links exist`, () => {
    const text = read(doc);
    for (const [, name] of text.matchAll(/npm run (?:-s )?([\w:-]+)/g)) assert.ok(name in scripts, `npm run ${name}`);
    for (const [, target] of text.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)) {
      assert.ok(existsSync(join(ROOT, dirname(doc), target)), `link ${target}`);
    }
    for (const [, path] of text.matchAll(/`((?:scripts|test|general|assets|\.github)\/[^`\s*]+)`/g)) {
      assert.ok(existsSync(join(ROOT, path)), `path ${path}`);
    }
  });
}

test('agents get a read-only NetLicensing server without a stored key', () => {
  const { env } = JSON.parse(read('.mcp.json')).mcpServers.netlicensing;
  assert.equal(env.MCP_READ_ONLY, 'true');
  assert.match(env.NETLICENSING_API_KEY, /^\$\{[A-Z_]+:-\}$/);
});
