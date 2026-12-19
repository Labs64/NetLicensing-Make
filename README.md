<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Integration for Make

Official [Make](https://www.make.com) integration for [Labs64 NetLicensing](https://netlicensing.io), a Licensing as a Service platform for software vendors.

[![CI](https://github.com/Labs64/NetLicensing-Make/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Labs64/NetLicensing-Make/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Make](https://img.shields.io/badge/Make-NetLicensing-6D00CC?logo=make&logoColor=white)](#getting-started)
[![Wiki](https://img.shields.io/badge/Documentation-Wiki-AB6543.svg)](https://netlicensing.io/wiki/)

Validate licenses in your scenarios, and manage products, customers and licenses without writing code. For example:

| When | Modules |
|---|---|
| a customer pays in your shop or CRM | **Create a licensee**, then **Create a license** |
| you want a customer to buy or renew | **Create a shop link**, then send it by email |
| your software needs a license check | **Validate a licensee** |
| a payment is refunded | **Deactivate a license** |
| a license is running out | **Watch events** with *Warning level changed* |

## Getting started

The app is not yet in Make's public app catalogue, so you install it into your own Make account. It stays private.

### 1. Prepare NetLicensing

* A NetLicensing account. [Getting started](https://netlicensing.io/wiki/getting-started) explains products, product modules, license templates and licensees.
* An API key from the [NetLicensing Console](https://ui.netlicensing.io/#/settings). Pick its [role](#api-keys).

### 2. Install the app in Make

You need [Node.js](https://nodejs.org) 22.9 or later.

1. In Make, open your profile, then **API access**, and add a token with the scopes `sdk-apps:read` and `sdk-apps:write`.
2. Get the code and configure it:

   ```sh
   git clone https://github.com/Labs64/NetLicensing-Make.git
   cd NetLicensing-Make
   npm ci
   cp .env.example .env
   ```

3. Put the token and your zone, the host in your Make address bar such as `eu1.make.com`, into `.env`.
4. Run `npm run upload`. It creates a private app and reads everything back.

Only you can use a private app until it is installed in your organization: create a scenario with one of its modules, save it, and confirm the installation in the dialog
([app visibility](https://developers.make.com/custom-apps-documentation/create-your-first-app/app-visibility)).

### 3. Connect and check a license

1. In a new scenario, add the **NetLicensing** module **Validate a licensee**.
2. Click **Create a connection** and paste your API key.
3. Enter your customer's number in **Licensee number**.
4. Turn on **Dry run**, so that the test does not start a trial or use up quota.
5. Run the scenario once.

The result has one entry per product module in **Product modules**, and **Valid until (TTL)** says how long you may reuse it.

| Output | Use it to |
| --- | --- |
| **All modules valid** | check that the customer may use every module of the product |
| **Checked module valid** | gate one product module: choose it in **Module to check**. It is false if the answer does not list the module |
| **Product modules → Valid** | read every module. A module with features (Rental, MultiFeature, PricingTable) is valid when at least one feature is |
| **Checked feature valid** | gate one feature: enter its number in **Feature to check**. If several modules use the number, all must license it |

A missing answer is never treated as valid. **Product modules** also carries what the licensing model reports, such as **Expires**, **Remaining quantity**, **Quota** or **Pricing plan name**. Floating modules are valid only for a checked-out session: set **Session ID** and **Action** under **Module parameters**.

## Configuration

| Where | Setting | Needed | What it is |
|---|---|---|---|
| Make connection | **API Key** | yes | NetLicensing API key |
| Make connection | **Base URL** (advanced) | no | For a dedicated or Enterprise endpoint, or a NetLicensing Agent. `https` only. Default `https://go.netlicensing.io/core/v2/rest` |
| `.env` | `MAKE_API_KEY`, `MAKE_ZONE` | to upload | Make API token and the host of your Make account |

## API keys

Give each connection the least powerful [API key role](https://netlicensing.io/wiki/security) that works. Each module's description names the role it needs.
A Licensee key sees only the records of its own licensee.

| Role | For |
|---|---|
| `ROLE_APIKEY_LICENSEE` | validating licensees, transferring licenses, shop and customer portal links |
| `ROLE_APIKEY_ANALYTICS` | also reading and searching records (not tokens, notifications or payment methods), reports and lookups |
| `ROLE_APIKEY_OPERATION` | also creating and changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also creating and changing products, modules, license templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything, including **Watch events**, notifications, tokens, payment methods and writing transactions |

## Modules

The module list starts with what you do most; the records follow.

| Group | Modules |
|---|---|
| Licensing checks | validate a licensee |
| Sell, grant and revoke | create a shop link, create a license, obtain a bundle, deactivate a license, activate a license |
| Triggers | watch events, watch new transactions |
| Licensees (your customers) | search, get, create, update, delete, activate, deactivate, transfer licenses |
| Licenses | search, get, update, delete |
| Products | search, get, create, update, update volume discounts, delete, get the discount of a promo code |
| Product modules | search, get, create, update, delete, get a pricing table |
| License templates | search, get, create, update, delete |
| Bundles | search, get, create, update, delete |
| Tokens (API key, customer portal, default) | search, get, create, delete |
| Transactions | search, get, create, update, send an order confirmation |
| Notifications (webhooks) | search, get, create, update, delete |
| Payment methods | list, get, update |
| Reports and lookups | report series, countries, currencies, license types, licensing models |
| Other | make an API call |

**Send an order confirmation** sends a real email.

## Triggers

| Trigger | Starts when | How |
|---|---|---|
| **Watch events** | a license or licensee is created, a warning level changes, or a payment is processed | NetLicensing calls Make |
| **Watch new transactions** | there is a new transaction | Make checks on a schedule; Shop transactions unless **Shop only** is off |

**Watch events** registers a [notification](https://netlicensing.io/wiki/notifications) in your NetLicensing account, and removes it when you delete the webhook. The API key needs `ROLE_APIKEY_ADMIN`.
NetLicensing may not send *Licensee created* for licensees created through its API. It does not guarantee delivery, so make steps that create or charge something safe to repeat.

## Validation

Some [licensing models](https://netlicensing.io/wiki/licensing-models) need input. Add it under **Module parameters**, with the number of the product module it applies to (up to 10):

| Licensing model | Parameters |
|---|---|
| Floating | Session ID and Floating action (check out or check in) |
| Node-Locked | Node secret, required when the module's secret mode is Client |
| Pay-per-Use | Used quantity (records uses) or Reserve quantity, never both |

## Good to know

* NetLicensing filters lists only by parent record and by active state, and silently ignores other filters. To find a record by any other property, such as an email address or your order ID, use **Match properties**: the app reads the entries and keeps the matching ones. **Search licensees** has an **Email** filter for both spellings NetLicensing data uses, `email` and `eMail`.
* A search by product, product module, licensee or email is chosen first and its value is then required. Make leaves an empty value out, so an optional field would list everything when the mapped value is empty.
* Make reads at most 3,200 records in one run; **Match properties** and **Email** compare only those.
* Transactions have no inputs for the created and closed dates: NetLicensing sets them and ignores them in requests.
* In update modules, a field you leave empty stays unchanged.
* To make **Create a license** safe to repeat, set **Number** to an ID from your source, such as a payment ID: a second run fails instead of creating another license.
* **Force cascade** on a delete module also deletes everything that depends on the record. This cannot be undone.
* A shop link expires after 30 minutes unless you set **Valid until**.
* The number of an API key token is the key itself. Treat the output of token modules as a password.
* Payment method modules leave out the credentials of the payment providers.

## Errors

The error shows the HTTP status and, when NetLicensing sends one, its message.

| Status | Meaning |
|---|---|
| 400 | invalid request, a broken licensing rule, or the entry does not exist |
| 401 | wrong or missing API key |
| 402 | your plan does not include the operation |
| 403 | the role of your API key does not allow the operation |
| 404 | unknown endpoint, or a feature that is not available |
| 429 | too many requests at once; wait before you retry |

## Share with others

In Make, **Publish** creates an invite link that other organizations can use to install the app.
**Publishing cannot be undone:** a published app cannot be deleted or made private again, and its modules cannot be deleted.
Listing it for all Make users needs a review, see [SUBMISSION.md](SUBMISSION.md).

## Related

* [REST API reference](https://netlicensing.io/wiki/restful-api)
* [NetLicensing node for n8n](https://github.com/Labs64/n8n-nodes-netlicensing)
* [NetLicensing integration for Zapier](https://github.com/Labs64/NetLicensing-Zapier)
* [NetLicensing Client for JavaScript](https://github.com/Labs64/NetLicensingClient-javascript)

## Contributing

See [CONTRIBUTING](CONTRIBUTING.md).

## Bugs and Feedback

For bugs, questions and discussions please use the [GitHub Issues](https://github.com/Labs64/NetLicensing-Make/issues).

## License

[Apache License 2.0](LICENSE). Built and maintained by [Labs64](https://www.labs64.com).
