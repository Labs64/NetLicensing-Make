// npm run diff     compare local files with the app in Make (read-only)
// npm run upload   create or update the private app, then read everything back
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Make } from '@makehq/sdk';
import { loadApp, syncApp } from './sync.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STATE = join(ROOT, 'make-app.json');

const { MAKE_API_KEY: token, MAKE_ZONE: zone } = process.env;
if (!token || !zone) {
  console.error('Set MAKE_API_KEY and MAKE_ZONE in .env (see .env.example).');
  process.exit(1);
}
// The token is sent to this host, so accept bare Make hostnames only.
if (!/^[a-z0-9-]+\.make\.(com|celonis\.com)$/.test(zone)) {
  console.error('MAKE_ZONE must be a hostname such as eu1.make.com.');
  process.exit(1);
}

const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
if (state.zone && state.zone !== zone) {
  console.error(`make-app.json belongs to ${state.zone}, but MAKE_ZONE is ${zone}.`);
  process.exit(1);
}
const save = (s) => writeFileSync(STATE, `${JSON.stringify({ ...s, zone }, null, 2)}\n`);

// Only rate-limit responses are retried: Make rejected those requests, so repeating them is safe.
const make = new Make(token, zone, { retry: { onRateLimit: true, maxRetries: 8, maxDelay: 65_000 } });
const apply = process.argv.includes('--apply');

try {
  const result = await syncApp(make, loadApp(ROOT), state, {
    apply, save, log: console.log, allowPublic: process.argv.includes('--allow-public')
  });
  console.log(`\nApp: ${state.name} version ${state.version} on ${zone}`);
  console.log(`${result.changed.length} item(s) ${apply ? 'written' : 'differ'}.`);
  if (result.remoteOnly.length) console.log(`In Make only (left untouched): ${result.remoteOnly.join(', ')}`);
  for (const failure of result.failed) console.error(`FAILED  ${failure}`);
  if (result.failed.length) process.exitCode = 1;
} catch (error) {
  // Print Make's message only; never the client object, which holds the token.
  console.error(`Stopped: ${error.statusCode ? `HTTP ${error.statusCode} ` : ''}${error.message}`);
  if (error.subErrors) console.error(JSON.stringify(error.subErrors));
  console.error('Completed writes are kept. Run `npm run diff` to see what is left.');
  process.exitCode = 1;
}
