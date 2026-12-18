# Changelog

## 1.0.0 (unreleased)

First complete version of the app.

- 66 modules with the operations of n8n-nodes-netlicensing, two triggers and "Make an API call".
- Searches match any property in the app, because NetLicensing silently ignores filters on most of them.
- Validation returns one typed result per product module. It reads per-feature results, fails closed, and can
  check a single feature.
