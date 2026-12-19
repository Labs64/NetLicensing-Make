// Runs a component's communication the way Make does: build the request, send it, check the
// response, shape the output and follow the pagination. `send` is a fake or the real API.
import { render } from './iml.mjs';

/** Merges request parts as Base and module do: the module wins, header by header. */
function request(base, communication, context, page) {
  const root = render(base.baseUrl, context);
  const url = render(communication.url, context);
  const paging = page > 1 ? communication.pagination : undefined;
  return {
    method: render(communication.method, context),
    url: url.startsWith('http') ? url : root + url,
    headers: { ...render(base.headers, context), ...render(communication.headers ?? {}, context) },
    qs: { ...render(communication.qs ?? {}, context), ...render(paging?.qs ?? {}, context) },
    type: communication.type,
    body: communication.body === undefined ? undefined : render(communication.body, context)
  };
}

function failure(errorRules, context) {
  const rule = errorRules?.[context.statusCode] ?? errorRules;
  return new Error(render(rule.message, context));
}

const MAX_PAGES = 50;

export async function run({ base, communication, parameters = {}, connection = { apiKey: 'test-key' }, send }) {
  const context = { parameters, connection, webhook: {} };
  const out = [];
  const response = communication.response ?? {};
  const limit = render(response.limit, context) || Infinity;
  for (let page = 1; page <= MAX_PAGES; page++) {
    // A request whose condition is false is not made: the module then returns `default`, if it has one.
    const { condition: when = communication.condition, default: skipped } = communication.condition?.condition ? communication.condition : {};
    if (when && !render(when, context)) return skipped === undefined ? undefined : render(skipped, context);
    const call = request(base, communication, { ...context, pagination: { page } }, page);
    const { statusCode, body, headers = {} } = await send(call);
    const scope = { ...context, body, statusCode, headers, pagination: { page: page + 1 } };
    if (statusCode >= 400) throw failure(base.response.error, scope);
    if (response.valid && !render(response.valid.condition, scope)) throw new Error(render(response.valid.message, scope));

    if (!response.iterate) {
      const output = render(response.output ?? '{{body}}', scope);
      return response.wrapper ? render(response.wrapper, { ...scope, output }) : output;
    }
    const { container = response.iterate, condition } = typeof response.iterate === 'string' ? {} : response.iterate;
    const items = render(container, scope) ?? [];
    for (const item of items) {
      if (out.length >= limit) break;
      if (condition && !render(condition, { ...scope, item })) continue;
      out.push(render(response.output, { ...scope, item }));
    }
    // `wrapper` shapes one result from all items, as the validation does.
    if (response.wrapper) return render(response.wrapper, { ...scope, output: out });
    const { pagination } = communication;
    if (!pagination || items.length === 0 || out.length >= limit) break;
    if (pagination.condition && !render(pagination.condition, scope)) break;
  }
  return out;
}
