# NetLicensing

Manage your [Labs64 NetLicensing](https://netlicensing.io) products, customers (licensees) and licenses from Make,
check licenses, sell them through the NetLicensing Shop and react to licensing events.

## Connect

1. Create an API key in the [NetLicensing Console](https://ui.netlicensing.io/#/settings).
2. In Make, add a NetLicensing connection and paste the key.

Change **Base URL** (advanced) only for a dedicated or Enterprise endpoint, or a NetLicensing Agent. It must use `https`.

The role of the key decides which modules work. Each module description names the role it needs.
Use the lowest role that covers your scenario.

| Role | For |
| --- | --- |
| `ROLE_APIKEY_LICENSEE` | validating licensees, transferring licenses, shop and customer portal links |
| `ROLE_APIKEY_ANALYTICS` | also reading and searching records (not tokens, notifications or payment methods), reports and lookups |
| `ROLE_APIKEY_OPERATION` | also creating and changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also creating and changing products, modules, license templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything, including **Watch events**, notifications, tokens, payment methods and writing transactions |

A Licensee key sees only the records of its own licensee. See [API keys and roles](https://netlicensing.io/wiki/security).

## Typical scenarios

| When | Modules |
| --- | --- |
| A customer pays in your shop or CRM | **Create a licensee**, then **Create a license** or **Obtain a bundle** |
| You want a customer to buy or renew | **Create a shop link**, then send the link by email |
| Your app needs a license check | **Validate a licensee**, with **Module to check** or **Feature to check** |
| A payment is refunded | **Deactivate a license** |
| A license is running out | **Watch events** with *Warning level changed* |
| You report sales | **Watch new transactions** (check **Status**), or **List report series** |

## Good to know

**Validation**
* **Validate a licensee** can start a trial or use up quota. Turn on **Dry run** while testing.
* **Product modules** holds one result per module, with what its licensing model reports, such as expiry, remaining quantity or quota.
* A module with features (Rental, MultiFeature, PricingTable) is valid when at least one feature is. To gate one feature, enter its number in **Feature to check** and use **Checked feature valid**.
* To gate one product module, choose it in **Module to check** and use **Checked module valid**.
* **All modules valid** is true only if every module is valid. A missing answer never counts as valid.
* Floating, NodeLocked and PayPerUse modules need input: add it under **Module parameters** (up to 10 modules). A Floating module is valid only for a checked-out session.

**Creating and changing**
* In update modules, a field you leave empty stays unchanged.
* **Custom properties** stores your own data, such as an order ID, on a record.
* Set **Number** to your payment or order ID when you create a license: a repeated run then fails instead of creating a second one.
* **Delete** modules with **Force cascade** also delete what depends on the record. This cannot be undone.
* **Update the volume discounts of a product** replaces the whole list. To remove every discount, choose **Remove all discounts**; an empty list changes nothing, and the module returns only the product number.

**Triggers**
* **Watch events** registers one notification in NetLicensing for each webhook. NetLicensing may not send *Licensee created* for licensees created through the API.
* NetLicensing does not sign notifications: the webhook address is the only secret. Before you act on an event, such as a payment, read the record it names.
* **Watch new transactions** checks on a schedule. A transaction starts one run, with the status it has at that moment, so check **Status** before you count a sale. **Shop only** is on by default; turned off, the trigger also starts on transactions NetLicensing records itself, such as for automatic licenses and transfers. There is no such trigger for new products, licensees or licenses, because NetLicensing records no creation date for them.

**Secrets**
* A shop link for a licensee expires after 30 minutes unless you set **Valid until**. One made for a product only does not expire.
* The number of an API key token is the key itself. Treat the output of token modules as a password. **Make an API call** keeps its request body and the entries of its answer out of the logs, but returns the answer as it is, so treat the output of a call to tokens, notifications or payment methods in the same way.
* Payment method modules leave out the credentials of the payment providers.

**Lists**
* NetLicensing filters only by parent record and by active state. **Match properties** filters on anything else: the app reads the entries and keeps the matching ones. **Search licensees** also has an **Email** filter.
* To search within one product, product module or licensee, or by email, choose that first. Its value is then required, so an empty mapped value does not list everything.
* **Limit** sets how many results you get. Leave it empty for all. Make reads at most 3,200 records in one run, and **Match properties** and **Email** compare only those: on a larger account, narrow the search first.
* **Aliases** of a licensee are a JSON list, such as `["customer-42"]`. NetLicensing drops any other text.
* **Transfer licenses** deletes the source licensee after moving its licenses.
* Dropdowns show up to 500 entries, and need a key that may list those records. Otherwise, or if the entry you need is not listed, map the number.
* NetLicensing cannot sort every property. It answers with an error for those.

**Anything else**: **Make an API call** reaches any endpoint of the [NetLicensing REST API](https://netlicensing.io/wiki/restful-api).

## Help

[NetLicensing documentation](https://netlicensing.io/wiki/) · [GitHub](https://github.com/Labs64/NetLicensing-Make/issues)

Built and maintained by [Labs64](https://www.labs64.com).
