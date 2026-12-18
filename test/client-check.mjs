// An independent second reader of the same account: the official JavaScript client must see what
// the app sees. Used by test/live.mjs.
import assert from 'node:assert/strict';
import { Context, LicenseeService, ProductService, SecurityMode, ValidationParameters } from 'netlicensing-client';

export function officialClient({ apiKey, username, password, baseUrl }) {
  const context = Context({
    ...(baseUrl && { baseUrl }),
    ...(apiKey
      ? { securityMode: SecurityMode.APIKEY_IDENTIFICATION, apiKey }
      : { securityMode: SecurityMode.BASIC_AUTHENTICATION, username, password })
  });
  return {
    async productNumbers() {
      const page = await ProductService.list(context);
      return [...page].map((product) => product.getNumber()).sort();
    },
    async validation(licenseeNumber) {
      const parameters = ValidationParameters().setDryRun(true);
      return (await LicenseeService.validate(context, licenseeNumber, parameters)).getValidators();
    }
  };
}

/** The app's validation output against the client's: same modules, same flags, same features. */
export function assertSameValidation(appOutput, clientResult) {
  const numbers = appOutput.modules.map((m) => m.productModuleNumber).sort();
  assert.deepEqual(numbers, Object.keys(clientResult).sort(), 'validated product modules differ');
  for (const module of appOutput.modules) {
    const other = clientResult[module.productModuleNumber];
    // The client returns flags as text or as booleans, depending on its version.
    assert.equal(String(module.properties.valid), String(other.valid), `${module.licensingModel}: valid differs`);
    for (const feature of module.features) assert.ok(feature.name in other, `${module.licensingModel}: feature missing in client`);
    // Whatever is reported as usable must have something valid in it.
    if (module.valid && module.features.length) {
      assert.ok(module.features.some((f) => other[f.name].some((entry) => String(entry.valid) === 'true')),
        `${module.licensingModel}: valid without a valid feature`);
    }
  }
}
