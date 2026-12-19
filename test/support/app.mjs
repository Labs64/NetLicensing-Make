// The generated app, read once for all tests, and helpers to exercise it.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApp } from '../../scripts/sync.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const app = loadApp(ROOT);
export const json = (component, section) => JSON.parse(component.section(section));
export const base = JSON.parse(app.base);
export const modules = Object.entries(app.modules).map(([name, component]) => ({
  name,
  ...component.metadata,
  component,
  api: json(component, 'api'),
  iface: json(component, 'interface'),
  samples: json(component, 'samples'),
  fields: [1, 10].includes(component.metadata.typeId) ? json(component, 'parameters') : json(component, 'expect')
}));
export const moduleByName = Object.fromEntries(modules.map((m) => [m.name, m]));

export const envelope = (items, { totalpages = '1', ...rest } = {}) => ({
  statusCode: 200,
  body: { infos: { info: [] }, items: { item: items, totalpages }, ...rest }
});

/** An answer as the API gives it, with the given properties. */
export const item = (type, properties, list = []) => ({
  type,
  property: Object.entries(properties).map(([name, value]) => ({ name, value })),
  list
});

/** A value for a field, as a user would fill it in. */
function fill(field) {
  if (field.type === 'select') {
    const value = Array.isArray(field.options) ? field.options[0].value : 'ID-001';
    return field.multiple ? [value] : value;
  }
  if (field.type === 'array') {
    if (!Array.isArray(field.spec)) return [field.name === 'discounts' ? '100.00;EUR;10%' : 'x'];
    return [Object.fromEntries(field.spec.map((sub) => [sub.name, fill(sub)]))];
  }
  if (field.type === 'boolean') return true;
  if (field.type === 'number' || field.type === 'uinteger') return 5;
  if (field.type === 'date') return new Date('2026-09-01T12:30:00Z');
  if (field.type === 'url') return 'https://example.com/page';
  if (field.name === 'url') return '/product';
  return 'ID-001';
}

/**
 * Every field filled. A select with nested fields is filled once per option,
 * so the result is a list of variants.
 */
export function variants(fields) {
  const nesting = fields.filter((field) => Array.isArray(field.options) && field.options.some((o) => o.nested));
  return nesting.reduce(
    (filled, select) => filled.flatMap((values) => select.options.map((option) => ({
      ...values,
      ...Object.fromEntries((option.nested ?? []).map((field) => [field.name, fill(field)])),
      [select.name]: option.value
    }))),
    [Object.fromEntries(fields.map((field) => [field.name, fill(field)]))]
  );
}
