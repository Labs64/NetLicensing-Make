// IML building blocks shared by every component. Pure functions that return IML source text.

export const DEFAULT_BASE_URL = 'https://go.netlicensing.io/core/v2/rest';

export const baseUrl = (store) => `{{ifempty(${store}.baseUrl, '${DEFAULT_BASE_URL}')}}`;

export const authorization = (store) => `Basic {{base64('apiKey:' + ${store}.apiKey)}}`;

export const SANITIZE = ['request.headers.authorization'];

// The address of a Make webhook is a secret: it is in every notification read, and in the request that stores it.
export const NOTIFICATION_READ = ['response.body.items'];
export const NOTIFICATION_WRITE = [...NOTIFICATION_READ, 'request.body.endpoint'];

const infoMessage = (fallback) =>
  `{{ifempty(join(map(ifempty(body.infos.info, emptyarray), 'value'), '; '), '${fallback}')}}`;

/** NetLicensing can report a failure inside a successful HTTP response. */
export const valid = {
  condition: "{{!contains(map(ifempty(body.infos.info, emptyarray), 'type'), 'ERROR')}}",
  message: infoMessage('NetLicensing rejected the request.')
};

// NetLicensing's own words, added when it sends any: a refused key or a blocked request may come without.
const detail = "{{if(length(ifempty(body.infos.info, emptyarray)) > 0, ' NetLicensing says: ' + join(map(body.infos.info, 'value'), '; '), '')}}";

export const errors = {
  message: `NetLicensing request failed with HTTP {{statusCode}}.${detail}`,
  400: { type: 'DataError', message: `NetLicensing rejected the request (HTTP 400): ${infoMessage('no reason was given.')}` },
  401: { type: 'InvalidAccessTokenError', message: `NetLicensing rejected the API key (HTTP 401). Check the API key in the connection.${detail}` },
  402: { type: 'InvalidConfigurationError', message: `${infoMessage('Your NetLicensing plan does not include this operation.')} (HTTP 402)` },
  403: { type: 'InvalidConfigurationError', message: `NetLicensing refused the request (HTTP 403). Use an API key with the role named in the module description. The NetLicensing firewall can also block a request.${detail}` },
  404: { type: 'DataError', message: `${infoMessage('NetLicensing found nothing at this address.')} (HTTP 404).` },
  429: { type: 'RateLimitError', message: `NetLicensing rate limit reached (HTTP 429). Retry after 300 seconds.${detail}` }
};

// A NetLicensing item is { type, property: [{ name, value }], list: [{ name, property }] }.
/** The properties of an item as one collection. */
export const props = (item) => `toCollection(ifempty(${item}.property, emptyarray), 'name', 'value')`;

/** One property. `get()` reads dots as a path, so dotted names are looked up in the array instead. */
export const prop = (item, name) =>
  name.includes('.')
    ? `get(map(ifempty(${item}.property, emptyarray), 'value', 'name', '${name}'), 1)`
    : `get(${props(item)}, '${name}')`;

export const ifSet = (value, then) => `if(${value}, ${then}, undefined)`;

/** Converts a text value of the API into the declared type. */
export const typed = (value, type) => {
  if (type === 'boolean') return `{{if(${value} === 'true', true, if(${value} === 'false', false, undefined))}}`;
  if (type === 'number') return `{{${ifSet(value, `parseNumber(${value})`)}}}`;
  if (type === 'date') return `{{${ifSet(value, `parseDate(${value})`)}}}`;
  if (type === 'csv') return `{{${ifSet(value, `split(${value}, ',')`)}}}`;
  return `{{${value}}}`;
};

export const formatUtc = (name) =>
  `{{${ifSet(`parameters.${name}`, `formatDate(parameters.${name}, 'YYYY-MM-DDTHH:mm:ss', 'UTC') + 'Z'`)}}}`;

// NetLicensing counts pages from 0, `pagination.page` counts from 1.
export const PAGE_SIZE = 100;
const pageFilter = (page, clauses) => `{{'page=${page};items=${PAGE_SIZE}'${clauses.map((c) => ` + ${c}`).join('')}}}`;

/**
 * A list request with paging. `filter` carries paging, filtering and sorting in one value.
 * The condition reads `totalpages`: some lists ignore paging and would repeat their first page.
 */
export function pagedList(path, clauses = []) {
  return {
    url: path,
    method: 'GET',
    qs: { filter: pageFilter("0", clauses) },
    pagination: {
      qs: { filter: pageFilter("' + (pagination.page - 1) + '", clauses) },
      condition: "{{parseNumber(ifempty(body.items.totalpages, '1')) >= pagination.page}}"
    }
  };
}

// A ';' in a value would add a filter of its own and widen the result, so it is replaced.
const clean = (value) => `replace(${value}, ';', ' ')`;

export const equalsClause = (key, value) => `if(${value}, ';${key}=' + ${clean(value)}, '')`;

/**
 * The clause of a filter the user chose. An empty value is replaced by '-': NetLicensing answers it
 * with an error and no records, while an empty one would return everything.
 */
export const chosenClause = (selector, key) =>
  `if(parameters.${selector} === 'one', ';${key}=' + ${clean(`ifempty(parameters.${key}, '-')`)}, '')`;

export const CUSTOM_SLOTS = 5;

/**
 * True for an item that has all the properties the user asked for. The app checks this itself:
 * NetLicensing silently ignores filters on most properties and would return every record.
 */
export const matchesProperties = (more = []) => `{{${[...Array.from({ length: CUSTOM_SLOTS }, (_, i) => {
  const entry = `get(parameters.matchProperties, ${i + 1})`;
  const actual = `get(map(ifempty(item.property, emptyarray), 'value', 'name', get(${entry}, 'name')), 1)`;
  return `(!get(${entry}, 'name') || ${actual} === get(${entry}, 'value'))`;
}), ...more].join(' && ')}}}`;

/**
 * True when the item has the email address the user asked for, whatever the case. The Shop writes
 * `eMail`, the integrations write `email`.
 */
export const matchesEmail = () => `(parameters.byEmail !== 'one' || (parameters.email && (${['email', 'eMail'].map((name) =>
  `lower(ifempty(get(map(ifempty(item.property, emptyarray), 'value', 'name', '${name}'), 1), '')) === lower(parameters.email)`).join(' || ')})))`;

export const customClauses = () => Array.from({ length: CUSTOM_SLOTS }, (_, i) => {
  const entry = `get(parameters.customFilters, ${i + 1})`;
  const name = `get(${entry}, 'name')`;
  const value = `get(${entry}, 'value')`;
  return `if(${name}, ';' + ${clean(name)} + '=' + ${clean(`ifempty(${value}, '')`)}, '')`;
});

/** A path below the connection's base URL, with an encoded parameter as a segment. */
export const segment = (name) => `{{encodeURL(parameters.${name})}}`;

export const customProperties = "{{toCollection(ifempty(parameters.customProperties, emptyarray), 'name', 'value')}}";
