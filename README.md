<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Integration for Make

Official [Make](https://www.make.com) app for [Labs64 NetLicensing](https://netlicensing.io), a Licensing as a Service platform for software vendors.

[![CI](https://github.com/Labs64/NetLicensing-Make/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Labs64/NetLicensing-Make/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Make](https://img.shields.io/badge/Make-NetLicensing-6D00CC?logo=make&logoColor=white)](#getting-started)
[![Wiki](https://img.shields.io/badge/Documentation-Wiki-AB6543.svg)](https://netlicensing.io/wiki/)

| When | Use |
|---|---|
| a customer pays in your shop or CRM | **Create a licensee**, then **Create a license** |
| a customer should buy or renew | **Create a shop link**, then send it by email |
| your software needs a license check | **Validate a licensee** |
| a payment is refunded | **Deactivate a license** |
| a license is running out | trigger **Watch events** with *Warning level changed* |

## Install

The app is not in Make's public catalogue yet. You install it into your own Make account, where it stays private. You need [Node.js](https://nodejs.org) 22.9 or later.

1. In Make, open your profile, then **API access**, and add a token with the scopes `sdk-apps:read` and `sdk-apps:write`.
2. Get the code:

   ```sh
   git clone https://github.com/Labs64/NetLicensing-Make.git
   cd NetLicensing-Make
   npm ci
   cp .env.example .env
   ```

3. In `.env`, set `MAKE_API_KEY` to the token and `MAKE_ZONE` to the host in your Make address bar, such as `eu1.make.com`.
4. Run `npm run upload`.

To use it in your organization, save a scenario with one of its modules and confirm the installation ([app visibility](https://developers.make.com/custom-apps-documentation/create-your-first-app/app-visibility)). Publishing the app in Make cannot be undone; see [SUBMISSION.md](SUBMISSION.md) first.

## Quickstart

1. Add the module **Validate a licensee** to a scenario and create a connection with your [API key](#connect).
2. Enter your customer's number in **Licensee number**.
3. Turn on **Dry run** and run the scenario once.

| Output | Use it to |
|---|---|
| **All modules valid** | check that the customer may use every module |
| **Checked module valid** | gate the product module chosen in **Module to check** |
| **Checked feature valid** | gate the feature entered in **Feature to check** |
| **Product modules** | read each module with its expiry, quota and features |

A missing answer never counts as valid.

## Connect

Create an API key in the [NetLicensing Console](https://ui.netlicensing.io/#/settings) and give it the least powerful [role](https://netlicensing.io/wiki/security) that works:

| Role | For |
|---|---|
| `ROLE_APIKEY_LICENSEE` | validation, license transfer, promo codes, Shop and Action tokens, reading products and licenses, getting a licensee |
| `ROLE_APIKEY_ANALYTICS` | also reading the other records (not tokens, notifications or payment methods), reports, pricing tables, order confirmations |
| `ROLE_APIKEY_OPERATION` | also changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also changing products, modules, license templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything, including event triggers, tokens, notifications, payment methods and changing transactions |

Each module names the role it needs. Change **Base URL** (advanced) only for a dedicated or Enterprise endpoint, or a NetLicensing Agent; it must use `https`.

## Modules

| Resource | Modules |
|---|---|
| Product | search, get, create, update, update volume discounts, delete, get the discount of a promo code |
| Product module | search, get, create, update, delete, get a pricing table |
| License template | search, get, create, update, delete |
| Licensee (your customer) | search, get, create, update, delete, activate, deactivate, validate, transfer licenses |
| License | search, get, create, update, delete, activate, deactivate |
| Bundle | search, get, create, update, delete, obtain |
| Token (shop link, API key, action) | create a shop link, search, get, create, delete |
| Transaction | search, get, create, update, send an order confirmation (sends a real email) |
| Notification (webhook) | search, get, create, update, delete |
| Payment method | list, get, update |
| Reports and lookups | report series, countries, currencies, license types, licensing models |
| Any other request | make an API call |

## Triggers

**Watch events** starts a scenario on *License created*, *Licensee created*, *Warning level changed* or *Payment transaction processed*.

- It needs an Admin key. It registers a [notification](https://netlicensing.io/wiki/notifications) in your account and removes it with the webhook.
- NetLicensing does not sign notifications, may deliver one twice or not at all, and may not send *Licensee created* for licensees created through its API. Read the record again before you act on it.

**Watch new transactions** checks on a schedule, for Shop transactions unless you turn off **Shop only**. Each transaction starts one run, with the status it has then.

## Validation

Some [licensing models](https://netlicensing.io/wiki/licensing-models) need input. Add it under **Module parameters**, with the number of the product module:

| Licensing model | Parameters |
|---|---|
| Floating | Session ID and Action (check out or check in) |
| Node-Locked | Node Secret, if the module's secret mode is Client |
| Pay-per-Use | Used Quantity (records uses) or Reserve Quantity, never both |

- A validation can start a trial or use up sessions and quota. **Dry run** prevents that.
- An unknown licensee is created, also in a dry run, if you set the product and it allows auto-creation.
- Reuse a result until its `ttl` to save API calls. A change takes effect at the next validation.

## Good to know

- **Update** modules change only the fields you fill in.
- **Limit** is 10 by default; empty means all, up to the 3,200 records Make reads in one run.
- NetLicensing documents only a few list filters. The live API also applies parent numbers and, for most lists, `active` (checked on 2026-12-22), so they are sent too. Any other property is compared here after reading the list, which takes more requests. Use **Match properties** for those; **Search licensees** also has an **Email** filter.
- To search within one product, module or licensee, choose that first. Its value is then required, so an empty one does not list everything.
- To make **Create a license** safe to repeat, set **Number** to an ID of your source, such as the payment ID: a second run then fails instead of creating another license.
- **Transfer licenses** needs a source licensee that is marked for transfer. NetLicensing deletes the source afterwards.
- **Force cascade** on a delete also deletes everything that depends on the record. Deleting cannot be undone.
- A shop link for a licensee expires after 30 minutes unless you set **Valid until**.
- The number of an API key token *is* the key. Treat the output of token modules as a password.
- Payment methods are returned without the payment provider's credentials. **Make an API call** returns answers unchanged, including such secrets.

## Errors

You see NetLicensing's own message, with a hint for these:

| Status | Meaning |
|---|---|
| 400 | invalid request, or the record does not exist |
| 401, 403 | wrong API key, or its role is too limited. A 403 without a message means the request was blocked, for example for a local webhook address |
| 402 | your plan does not include the operation |
| 429 | too many requests; it says nothing about the license. Wait 300 seconds before you retry |

## Development

Make runs apps only in its cloud, so there is no Docker Compose setup. Tests run locally, without a Make account. See [CONTRIBUTING](CONTRIBUTING.md).

## Related

- [NetLicensing REST API](https://netlicensing.io/wiki/restful-api)
- [NetLicensing node for n8n](https://github.com/Labs64/n8n-nodes-netlicensing)
- [NetLicensing integration for Zapier](https://github.com/Labs64/NetLicensing-Zapier)
- [NetLicensing piece for Activepieces](https://github.com/Labs64/NetLicensing-Activepieces)

## Support

Report bugs and ask questions in [GitHub Issues](https://github.com/Labs64/NetLicensing-Make/issues).

## License

[Apache License 2.0](LICENSE). Built and maintained by [Labs64](https://www.labs64.com).
