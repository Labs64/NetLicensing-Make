# Submitting the app for Make review

Based on Make's [review prerequisites](https://developers.make.com/custom-apps-documentation/app-review/prerequisites)
and [request steps](https://developers.make.com/custom-apps-documentation/app-review/request-app-review),
read on 2026-12-18. Check them again before you submit.

> **Publishing cannot be undone.** Step one of the review is **Publish app**: a published app cannot be deleted or made private again,
> and its modules cannot be deleted. Decide on module names and on what to ship before you click it.

## Before you start

- [ ] `npm test` and `npm run test:live` pass.
- [ ] **Licensee created** was seen to fire in **Watch events** (NLIC-2609). If it does not, remove it from `EVENTS` in `scripts/app/fields.mjs`: an option can be added later, but not safely removed.
- [ ] `npm run upload` reports no failures, and `npm run diff` shows nothing.
- [ ] The [wiki page](https://netlicensing.io/wiki/make) no longer says that NetLicensing has no Make app.
- [ ] A separate NetLicensing **test** account with an Admin API key. No personal or real customer data: Make reads the execution logs.

## Test scenarios

Every module must be used in at least one scenario with a recent, successful run.
The data created in one scenario is used by the next. Run them in this order, shortly before you submit.

| # | Scenario | Modules |
| --- | --- | --- |
| 1 | Set up a catalogue | `createProduct`, `updateProduct`, `updateProductDiscounts`, `createProductModule` (PricingTable and Subscription), `updateProductModule`, `createLicenseTemplate`, `updateLicenseTemplate`, `createBundle`, `updateBundle`, `renderPricingTable`, `resolveDiscount` |
| 2 | Onboard a customer | `createLicensee`, `updateLicensee`, `createLicense`, `updateLicense`, `obtainBundle`, `validateLicensee`, `createShopLink` |
| 3 | Manage access | `deactivateLicense`, `activateLicense`, `deactivateLicensee`, `activateLicensee`, `transferLicenses` (second licensee, marked for transfer) |
| 4 | Records | `createTransaction`, `updateTransaction`, `sendOrderConfirmation`, `createToken` (action), `createNotification`, `updateNotification`, `updatePaymentMethod` |
| 5 | Read one (one route each) | `getProduct`, `getProductModule`, `getLicenseTemplate`, `getLicensee`, `getLicense`, `getBundle`, `getToken`, `getTransaction`, `getNotification`, `getPaymentMethod`, `makeApiCall` (`/v2/rest/product`) |
| 6 | Search and list (one route each, last in the route) | `listProducts`, `listProductModules`, `listLicenseTemplates`, `listLicensees`, `listLicenses`, `listBundles`, `listTokens`, `listTransactions`, `listNotifications`, `listPaymentMethods`, `listCountries`, `listCurrencies`, `listLicenseTypes`, `listLicensingModels`, `getReport` |
| 7 | Triggers | `watchTransactions`; `watchEvents` in its own scenario, triggered by scenario 2 |
| 8 | Clean up | `deleteNotification`, `deleteToken`, `deleteBundle`, `deleteLicense`, `deleteLicensee`, `deleteLicenseTemplate`, `deleteProductModule`, `deleteProduct` |
| 9 | **API error**, on its own | `getProduct` with a product number that does not exist |

Before running:

* `sendOrderConfirmation` sends a real email. Use a transaction whose licensee has your test address.
* `updatePaymentMethod` changes how the shop of the test account takes money.
* `createToken` output and shop links are secrets. Do not create API keys in these scenarios.

## Request the review

In Make: **Custom Apps** > NetLicensing > **Review** tab > **Publish app**, then **Prepare for review**. The form asks for:

| Field | Value |
| --- | --- |
| Author, company, support contact | Labs64 (choose the contact who handles support and maintenance) |
| Relationship to the vendor | We are the vendor |
| Company logo | Official [Labs64 logo](https://netlicensing.io/img/labs64-logo.png) (156 × 42; the form asks for PNG or SVG with a transparent background and darker shades) |
| Test scenarios | Links to scenarios 1 to 8 |
| Scenario with an API error | Link to scenario 9 |
| API documentation | <https://netlicensing.io/wiki/restful-api> |
| Software homepage | <https://netlicensing.io> |

Submitting and approval are decisions of the app owner: an approved app is public to all Make users.

## Points a reviewer may ask about

* **Base URL** is a connection parameter (advanced, `https` only), for Enterprise and Agent users. The API key is sent there.
* **Make an API call** takes a path only; the host comes from the connection. The path starts at `/v2/rest`.
* **Watch new transactions** is the only polling trigger: other records have no creation date.
* **No pagination** in `listCountries`, `listCurrencies`, `listLicenseTypes`, `listLicensingModels` and `getReport`: the API does not page them.
* **Watch events** has no limit: it is an instant trigger and returns one bundle for each webhook call.
* **Payment method** output is a fixed list of fields, so that provider credentials never reach a scenario.
