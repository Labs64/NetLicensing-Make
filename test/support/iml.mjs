// A stand-in for Make's expression language, covering what this app uses. It follows Make's
// documentation, not Make's implementation: passing here does not replace a run in Make.
// It is deliberately strict: an unknown function or an empty value in a string join fails.

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|'((?:[^'\\]|\\.)*)'|([A-Za-z_]\w*)|(===|!==|==|!=|<=|>=|&&|\|\||[-+*/<>!=().,[\]]))/y;

function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) {
      if (/^\s*$/.test(source.slice(at))) break;
      throw new Error(`Cannot read expression at "${source.slice(at, at + 20)}" in: ${source}`);
    }
    const [, number, string, name, symbol] = match;
    if (number !== undefined) tokens.push({ literal: Number(number) });
    else if (string !== undefined) tokens.push({ literal: string.replace(/\\(.)/g, '$1') });
    else if (name !== undefined) tokens.push({ name });
    else tokens.push({ symbol });
  }
  return tokens;
}

const LEVELS = [['||'], ['&&'], ['===', '!==', '==', '!=', '='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/']];

/** Parses into closures that take the context. */
function parse(source) {
  const tokens = tokenize(source);
  let position = 0;
  const peek = () => tokens[position]?.symbol;
  const take = (symbol) => {
    if (peek() !== symbol) throw new Error(`Expected "${symbol}" in: ${source}`);
    position++;
  };
  const binary = (level) => {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    while (LEVELS[level].includes(peek())) {
      const operator = tokens[position++].symbol;
      const a = left;
      const b = binary(level + 1);
      left = (context) => apply(operator, () => a(context), () => b(context), source);
    }
    return left;
  };
  const unary = () => {
    if (peek() === '!') {
      position++;
      const value = unary();
      return (context) => !value(context);
    }
    return postfix();
  };
  const args = () => {
    const list = [];
    take('(');
    while (peek() !== ')') {
      list.push(binary(0));
      if (peek() === ',') position++;
    }
    take(')');
    return list;
  };
  const primary = () => {
    const token = tokens[position++];
    if (token === undefined) throw new Error(`Unexpected end of: ${source}`);
    if ('literal' in token) return () => token.literal;
    if (token.symbol === '(') {
      const value = binary(0);
      take(')');
      return value;
    }
    if (!token.name) throw new Error(`Unexpected "${token.symbol}" in: ${source}`);
    const constants = { true: true, false: false, null: null, undefined: undefined };
    if (token.name in constants) return () => constants[token.name];
    if (token.name === 'if') {
      // Only the branch taken is evaluated.
      const [condition, then, otherwise = () => undefined] = args();
      return (context) => (condition(context) ? then(context) : otherwise(context));
    }
    if (peek() === '(') {
      const fn = functions[token.name];
      if (!fn) throw new Error(`Unknown function ${token.name}() in: ${source}`);
      const list = args();
      return (context) => fn(...list.map((arg) => arg(context)));
    }
    if (token.name === 'emptyarray') return () => [];
    return (context) => {
      if (!(token.name in context)) throw new Error(`Unknown variable "${token.name}" in: ${source}`);
      return context[token.name];
    };
  };
  const postfix = () => {
    let value = primary();
    for (;;) {
      const object = value;
      if (peek() === '.') {
        position++;
        const { name } = tokens[position++];
        value = (context) => object(context)?.[name];
      } else if (peek() === '[') {
        position++;
        const index = binary(0);
        take(']');
        // IML arrays start at 1.
        value = (context) => object(context)?.[index(context) - 1];
      } else return value;
    }
  };
  const root = binary(0);
  if (position !== tokens.length) throw new Error(`Unexpected text after expression: ${source}`);
  return root;
}

function apply(operator, left, right, source) {
  if (operator === '||') return left() || right();
  if (operator === '&&') return left() && right();
  const a = left();
  const b = right();
  switch (operator) {
    case '===': case '==': case '=': return a === b;
    case '!==': case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    case '>=': return a >= b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return a / b;
    default:
      if ((typeof a === 'string' || typeof b === 'string') && (a === undefined || b === undefined)) {
        throw new Error(`An empty value is joined to a string in: ${source}`);
      }
      return a + b;
  }
}

const isEmpty = (value) => value === undefined || value === null || value === '';
const list = (value) => (Array.isArray(value) ? value : []);

function formatDate(value, format, zone) {
  if (isEmpty(value)) return undefined;
  const date = new Date(value);
  if (format === 'x') return String(date.getTime());
  if (format === 'YYYY-MM-DDTHH:mm:ss[Z]' && zone === 'UTC') return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
  throw new Error(`formatDate: unsupported format ${format}`);
}

const functions = {
  ifempty: (value, fallback) => (isEmpty(value) ? fallback : value),
  // A dot in the path means a nested field, as in Make.
  get: (object, path) => String(path).split('.').reduce((node, key) => node?.[Array.isArray(node) ? key - 1 : key], object),
  toCollection: (array, key, value) => Object.fromEntries(list(array).map((entry) => [entry[key], entry[value]])),
  map: (array, key, filterKey, filterValue) => list(array)
    .filter((entry) => filterKey === undefined || list([filterValue]).flat().includes(entry[filterKey]))
    .map((entry) => entry[key]),
  flatten: (array) => list(array).flat(Infinity),
  first: (array) => list(array)[0],
  join: (array, separator) => list(array).join(separator),
  split: (text, separator) => (isEmpty(text) ? [] : String(text).split(separator)),
  replace: (text, search, replacement) => (text === undefined ? undefined : String(text).split(search).join(replacement)),
  contains: (haystack, needle) => haystack?.includes(needle) ?? false,
  substring: (text, start, end) => String(text).substring(start, end),
  indexOf: (text, search) => String(text).indexOf(search),
  length: (value) => value?.length ?? 0,
  omit: (object, ...keys) => Object.fromEntries(Object.entries(object ?? {}).filter(([key]) => !keys.includes(key))),
  encodeURL: (value) => encodeURIComponent(value),
  lower: (value) => String(value ?? '').toLowerCase(),
  base64: (value) => Buffer.from(value).toString('base64'),
  parseDate: (value) => (isEmpty(value) ? undefined : new Date(value)),
  parseNumber: (value) => (isEmpty(value) ? undefined : Number(value)),
  parseJSON: (value) => (isEmpty(value) ? undefined : JSON.parse(value)),
  formatDate,
  formatNumber: (value, decimals) => Number(value).toFixed(decimals)
};

const cache = new Map();
export function evaluate(expression, context) {
  if (!cache.has(expression)) cache.set(expression, parse(expression));
  return cache.get(expression)(context);
}

const EXPRESSION = /\{\{((?:'(?:[^'\\]|\\.)*'|\{(?!\{)|[^'{}]|\}(?!\}))*)\}\}/g;

/** Resolves every `{{ }}` in a value. A string that is one expression keeps its type. */
export function render(value, context) {
  if (typeof value === 'string') {
    const found = [...value.matchAll(EXPRESSION)];
    if (found.length === 1 && found[0][0] === value) return evaluate(found[0][1], context);
    return value.replace(EXPRESSION, (_, expression) => evaluate(expression, context) ?? '');
  }
  if (Array.isArray(value)) return value.map((entry) => render(entry, context));
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    const rendered = render(entry, context);
    if (key === '{{...}}') Object.assign(out, rendered);
    // Make leaves out empty values.
    else if (!isEmpty(rendered)) out[key] = rendered;
  }
  return out;
}
