# AGENTS.md

Guidance for AI agents working in this repository. `CLAUDE.md` only imports this file.
Human-oriented detail (CI, upload, publishing) is in [CONTRIBUTING.md](CONTRIBUTING.md).

## What this is

The official Make custom app for Labs64 NetLicensing. It covers every operation of
[n8n-nodes-netlicensing](https://github.com/Labs64/n8n-nodes-netlicensing) and adds a few. Make runs IML and JSON only:
no npm library runs inside the app. The definitions in `scripts/app/*.mjs` are the source of truth;
`npm run generate` writes `makecomapp.json`, `general/base.iml.json`, `modules/`, `connections/`,
`webhooks/` and `rpcs/` from them. `general/readme.md` is written by hand.

## Commands

```bash
npm ci
npm run generate                 # after every change in scripts/app/
npm run check                    # everything CI checks that needs no network account: lint, audit, tests, coverage
node --test test/behaviour.test.mjs   # one file
NETLICENSING_USERNAME=demo NETLICENSING_PASSWORD=demo npm run test:live   # reads only
```

Finish a change only when `npm run check` passes. If it touches requests or outputs, run `test:live` too.

## Where to change what

| Change | File |
| --- | --- |
| A module | `scripts/app/modules.mjs` |
| Input fields and fixed option lists | `scripts/app/fields.mjs` |
| Output of a NetLicensing entity, its interface and sample | `scripts/app/entities.mjs` |
| Connection, webhook, dropdowns (RPCs), app metadata | `scripts/app/components.mjs` |
| Base URL, errors, shared IML | `scripts/app/iml.mjs` |

## Adding a module

1. Look the operation up in `test/fixtures/netlicensing.yaml` (path, parameters, `x-netlicensing-roles`) and in the
   [wiki](https://netlicensing.io/wiki/restful-api). Do not infer parameters or response fields from names.
2. Add one definition in `scripts/app/modules.mjs`, under its entity, with `interface` and `sample`. The order of the
   module picker is set at the end of that file.
   The description ends with the API key role NetLicensing requires.
3. `npm run generate`, then add a behaviour test if the module does more than pass a response through.
4. Add it to a scenario in [SUBMISSION.md](SUBMISSION.md) and to the module list in [README.md](README.md).

## Rules

- **Never guess the NetLicensing contract.** Sources, in this order: the OpenAPI description, the
  [XSD](https://go.netlicensing.io/schema/context/netlicensing-context-2.1.xsd), the wiki, a read-only call on
  the demo account. Where they disagree or are silent, say so instead of choosing silently.
- **Licensing checks fail closed.** A missing or unknown `valid` is never treated as licensed. `valid` can be on
  the module, on the nested per-feature lists, or both.
- **NetLicensing ignores unknown list filters** and returns every record. Send a filter only after `test:live` proved
  that it is honoured; match anything else in the app.
- **No `CHANGELOG.md`.** Changes are announced in the GitHub release notes; the NetLicensing changelog is on the wiki.
- **Do not break users.** Once the app is used, keep module, parameter and output names. A published Make app
  cannot be made private again, and modules cannot be deleted.
- **Do not edit generated files** (see above) or the downloaded Make schemas (`npm run schemas`).
- **Secrets**: never read, print or commit `.env` or `.secrets/`. No keys in samples, fixtures or logs.
- **Accounts**: `demo`/`demo` is a shared public account: read and dry-run only. Never retry a rejected login.
  Anything that creates, changes or deletes data needs a dedicated test account and a person's approval first.
- **Outward actions** (`npm run upload`, publishing in Make, pushing, changing the GitHub repository) need a
  person's approval. `npm run diff` only reads.
- `test/support/iml.mjs` imitates Make's IML. A green test does not prove Make behaves the same: say what was
  only tested locally. New IML functions need the same behaviour as
  [Make documents](https://developers.make.com/custom-apps-documentation/block-elements/iml).

## Tools

- `.mcp.json` offers the official [NetLicensing MCP server](https://github.com/Labs64/NetLicensing-MCP)
  (needs [uv](https://docs.astral.sh/uv/)), for looking at real data while developing. It starts **read-only**
  on the demo account. For your own account set `NETLICENSING_MCP_API_KEY` in your shell.
- The official [JavaScript client](https://github.com/Labs64/NetLicensingClient-javascript) is the second
  reader in `test/live.mjs`: the app and the client must agree on the same account.
- For Make custom apps, Make publishes [skills for agents](https://github.com/integromat/make-skills).
