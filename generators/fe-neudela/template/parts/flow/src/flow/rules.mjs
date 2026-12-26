/**
 * The rules of flow/v1 that need no database, clock or network: where a value is, whether a condition
 * holds, and what an input says. The Go services have the same rules (be-go/internal/when). Both are
 * tested with vectors.json, and compared on random input by tools/flow-check.mjs --random.
 *
 * A scope is { data, zone }: `data` has the roots a path starts at (start, steps, item, event, run, now,
 * or those of another caller), `zone` is the time zone of the application.
 *
 * Nobody guesses here: null means that it cannot be told, undefined that there is nothing.
 */
const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;
const SPAN = /^(\d+)(m|h|d|w)$/;
const LENGTH = { m: 60e3, h: 3600e3, d: 86400e3, w: 604800e3 };
const CENTURY = 36525 * LENGTH.d; // nothing waits longer
const SEGMENT = /^([@A-Za-z_][@A-Za-z0-9_-]*)(?:\[(?:(\d*)|([^\]=]+)=([^\]]+))\])?(?:\.|$)/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const spread = (list) => list.flatMap((v) => (Array.isArray(v) ? v : [v]));

/** Nothing there: absent, null, only spaces, a list or an object without content. */
export const isEmpty = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim())
  || (Array.isArray(v) ? !v.length : isObject(v) && !(v instanceof Exact) && !Object.keys(v).length);

// ── where a value is ──

/** a.b, list[] (every row), list[0], list[key=value] (the first row that has it). null: this is no path. */
export function parsePath(text) {
  const out = [];
  for (let rest = String(text); ;) {
    const m = SEGMENT.exec(rest);
    if (!m) return null;
    const [all, key, index, name, value] = m;
    out.push({ key, ...(index && { index: Number(index) }), ...(name && { name, value }) });
    rest = rest.slice(all.length);
    if (!rest) return all.endsWith('.') ? null : out;
  }
}

/** All values at a path. A list on the way means each of its rows; `many` says that there was one. */
function walk(data, path) {
  const steps = parsePath(path);
  let now = [steps ? data : undefined], many = false;
  for (const { key, index, name, value } of steps ?? []) {
    if (now.some(Array.isArray)) { many = true; now = spread(now); }
    now = now.map((v) => (isObject(v) && Object.hasOwn(v, key) ? v[key] : undefined));
    if (index !== undefined) now = now.map((v) => (Array.isArray(v) ? v[index] : undefined));
    if (name) now = now.map((v) => (Array.isArray(v) ? v.find((row) => word(resolve(row, name)[0]) === value) : undefined));
  }
  return { now, many };
}

/** Every value at a path that is there, lists taken apart. */
export const resolve = (data, path) => spread(walk(data, path).now).filter((v) => !isEmpty(v));

/** What is at a path, as it is: a list stays a list. Behind a list on the way: the values of all rows. */
export function read(data, path) {
  const { now, many } = walk(data, path);
  return many ? spread(now).filter((v) => !isEmpty(v)) : now[0];
}

// ── numbers: exact decimals, with the unit that money and quantities have ──

const MEASURES = [['value', 'unit'], ['amount', 'units']];
class Exact { constructor(n, scale, unit = '', kind) { Object.assign(this, { n, scale, unit, kind }); } }

/** The number in { value, unit } or { amount, units }, its unit, and which of the two it is. */
function measure(v) {
  const kind = MEASURES.findIndex(([n]) => Object.hasOwn(v, n));
  if (kind < 0) return [null, ''];
  const [n, u] = MEASURES[kind];
  return [v[n], typeof v[u] === 'string' ? v[u] : '', kind];
}

function decimal(v) {
  if (v instanceof Exact) return v;
  if (isObject(v)) {
    const [n, unit, kind] = measure(v), d = isObject(n) ? null : decimal(n);
    return d && new Exact(d.n, d.scale, unit, kind);
  }
  const text = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (text.length > 80 || !NUMBER.test(text)) return null;
  const [mantissa, exponent = '0'] = text.toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  if (Math.abs(Number(exponent)) > 60) return null;
  let scale = fraction.length - Number(exponent), n = BigInt(whole + fraction);
  if (whole.startsWith('-') && n > 0n) n = -n;
  if (scale < 0) { n *= 10n ** BigInt(-scale); scale = 0; }
  while (scale > 0 && n % 10n === 0n) { n /= 10n; scale--; }
  return new Exact(n, scale);
}

function align(a, b) {
  const s = Math.max(a.scale, b.scale);
  return [a.n * 10n ** BigInt(s - a.scale), b.n * 10n ** BigInt(s - b.scale), s];
}
const compareNumber = (a, b) => { const [x, y] = align(a, b); return x < y ? -1 : x > y ? 1 : 0; };
const add = (a, b) => { const [x, y, scale] = align(a, b); return new Exact(x + y, scale, a.unit || b.unit, a.kind ?? b.kind); };
/** Two units cannot be compared or added; a plain number has none. */
const mixed = (...all) => new Set(all.map((d) => d.unit).filter(Boolean)).size > 1;

/** A number as text, without an exponent and without zeros at the end. */
export function plain({ n, scale }) {
  const digits = String(n < 0n ? -n : n).padStart(scale + 1, '0'), cut = digits.length - scale;
  const fraction = digits.slice(cut).replace(/0+$/, '');
  return (n < 0n ? '-' : '') + digits.slice(0, cut) + (fraction ? `.${fraction}` : '');
}

/** What was counted, back as the kind of value it was counted from. */
function toValue(v) {
  if (!(v instanceof Exact)) return v;
  const number = Number(plain(v));
  if (v.kind === undefined) return number;
  const [n, u] = MEASURES[v.kind];
  return { [n]: number, ...(v.unit && { [u]: v.unit }) };
}

// ── time ──

const realDay = (t) => { const d = new Date(`${t}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t; };
const isDay = (v) => typeof v === 'string' && DAY.test(v) && realDay(v);
const isInstant = (v) => typeof v === 'string' && INSTANT.test(v) && realDay(v.slice(0, 10)) && !Number.isNaN(Date.parse(v));

function dayIn(v, zone) {
  if (isDay(v)) return v;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, calendar: 'gregory', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(v));
  const { year, month, day } = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

/** Two moments. When one of them is a day, the days are compared, in the time zone of the application. */
function compareTime(a, b, zone) {
  if (![a, b].every((v) => isDay(v) || isInstant(v))) return null;
  if (isInstant(a) && isInstant(b)) return Math.sign(Date.parse(a) - Date.parse(b));
  const x = dayIn(a, zone), y = dayIn(b, zone);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** A moment later or earlier; a day stays a day, so it only moves by whole days. */
function shift(v, span, sign) {
  const [, n, u] = SPAN.exec(span) ?? [];
  const by = n ? Number(n) * LENGTH[u] : NaN, day = isDay(v);
  if (!(by <= CENTURY) || (day ? by % LENGTH.d : !isInstant(v))) return null;
  const to = new Date(Date.parse(day ? `${v}T00:00:00Z` : v) + sign * by);
  if (Number.isNaN(to.getTime()) || to.getUTCFullYear() < 0 || to.getUTCFullYear() > 9999) return null;
  return day ? to.toISOString().slice(0, 10) : to.toISOString();
}

// ── one value of several, and the other side of a comparison ──

/** A value as text to compare with: a reference is its id. */
function word(v) {
  if (v instanceof Exact) return plain(v);
  if (isObject(v)) return word(v.id);
  if (typeof v === 'number') { const d = decimal(v); return d ? plain(d) : String(v); }
  return v === undefined || v === null || Array.isArray(v) ? '' : String(v);
}

const isNumber = (v) => typeof v === 'number' || v instanceof Exact || (isObject(v) && !Object.hasOwn(v, 'id') && (measure(v)[0] ?? null) !== null);
function same(a, b) {
  const [x, y] = isNumber(a) || isNumber(b) ? [decimal(a), decimal(b)] : [];
  if (x && y) return mixed(x, y) ? null : compareNumber(x, y) === 0;
  return word(a) === word(b);
}

function take(values, how) {
  switch (how) {
    case 'first': return values.slice(0, 1);
    case 'last': return values.slice(-1);
    case 'count': return [new Exact(BigInt(values.length), 0)];
    case 'sum': case 'min': case 'max': {
      const all = values.map(decimal);
      if (all.includes(null) || mixed(...all)) return null;
      if (how === 'sum') return [all.reduce(add, new Exact(0n, 0))];
      return all.length ? [all.reduce((a, b) => (compareNumber(a, b) * (how === 'min' ? 1 : -1) <= 0 ? a : b))] : [];
    }
    default: return values;
  }
}

/** { from, take, or, plus, minus }. `one`: several values cannot be told apart, so there is no answer. */
function find(side, scope, one) {
  let v;
  if (side.take || one) {
    const values = take(resolve(scope.data, side.from), side.take);
    if (values === null || values.length > 1) return null;
    [v] = values;
  } else v = read(scope.data, side.from);
  if (isEmpty(v)) return side.or;
  if (side.plus) v = shift(v, side.plus, 1);
  if (side.minus && v !== null) v = shift(v, side.minus, -1);
  return v;
}

/** What a field is compared with: written down, or found in the data. */
function right(side, scope) {
  if (!isObject(side)) return side;
  return Object.hasOwn(side, 'value') ? side.value : find(side, scope, true);
}

// ── conditions ──

const ORDER = { atLeast: (c) => c >= 0, atMost: (c) => c <= 0, moreThan: (c) => c > 0, lessThan: (c) => c < 0 };
const TIME = { before: (c) => c < 0, after: (c) => c > 0, on: (c) => c === 0 };
export const OPERATORS = ['filled', 'is', 'isNot', 'in', 'notIn', 'contains', ...Object.keys(ORDER), 'between', ...Object.keys(TIME)];
export const TAKES = ['first', 'last', 'count', 'sum', 'min', 'max'];

function contains(values, want) {
  if (want === null || want === undefined) return want === null ? null : false;
  if (values.length > 1 || typeof values[0] !== 'string') return values.some((v) => same(v, want) === true);
  return values[0].includes(word(want));
}

function compare(op, v, sides, zone) {
  if (sides.includes(null)) return null;
  if (sides.includes(undefined)) return false;
  if (op === 'is' || op === 'isNot') { const eq = same(v, sides[0]); return eq === null ? null : eq === (op === 'is'); }
  if (op in TIME) { const t = compareTime(v, sides[0], zone); return t === null ? null : TIME[op](t); }
  const n = decimal(v), to = sides.map(decimal);
  if (n === null || to.includes(null) || to.some((x) => mixed(n, x))) return null;
  if (op === 'between') return compareNumber(n, to[0]) >= 0 && compareNumber(n, to[1]) <= 0;
  return ORDER[op](compareNumber(n, to[0]));
}

function leaf(c, scope) {
  const op = OPERATORS.find((o) => Object.hasOwn(c, o));
  const values = op ? take(resolve(scope.data, c.field), c.take) : null;
  if (values === null) return null;
  if (op === 'filled') return (values.length > 0) === c.filled;
  if (values.length === 0) return false;
  if (op === 'contains') return contains(values, right(c.contains, scope));
  if (values.length > 1) return null; // which one? `take`, `some` or `every` says so
  if (op === 'in' || op === 'notIn') return c[op].some((x) => same(values[0], x) === true) === (op === 'in');
  return compare(op, values[0], (op === 'between' ? c.between : [c[op]]).map((x) => right(x, scope)), scope.zone);
}

/** true, false, or null. Every part is judged, so the order does not matter, and one that cannot be told makes all of it untold. */
export function holds(c, scope) {
  for (const group of ['all', 'any']) if (c[group]) {
    const parts = c[group].map((x) => holds(x, scope));
    if (parts.includes(null)) return null;
    return group === 'all' ? parts.every(Boolean) : parts.some(Boolean);
  }
  for (const each of ['some', 'every', 'none']) if (c[each]) {
    const rows = resolve(scope.data, c[each]).map((item) => holds(c.where, withItem(scope, item)));
    if (rows.includes(null)) return null;
    return each === 'some' ? rows.some(Boolean) : each === 'none' ? !rows.some(Boolean) : rows.length > 0 && rows.every(Boolean);
  }
  return leaf(c, scope);
}
const withItem = (scope, item) => ({ ...scope, data: { ...scope.data, item } });

// ── inputs ──

/** A value in a sentence: a reference by its name, money and quantities with their unit. */
function say(v) {
  if (!isObject(v)) return word(v);
  if (!isEmpty(v.name) || !isEmpty(v.id)) return word(isEmpty(v.name) ? v.id : v.name);
  const d = decimal(v);
  if (d) return [plain(d), d.unit].filter(Boolean).join(' ');
  return [v.startDateTime, v.endDateTime].map(word).filter(Boolean).join(' – ');
}

/**
 * What an input says: { from }, { text }, { value }, { each, when, as }, an object of inputs, or plainly
 * what is written. undefined = nothing, null = it cannot be told.
 */
export function valueOf(expression, scope) {
  if (expression === null) return undefined;
  if (!isObject(expression)) return expression;
  const has = (key) => Object.hasOwn(expression, key);
  if (has('from')) return toValue(find(expression, scope, false));
  if (has('text') && typeof expression.text === 'string') return sentence(expression.text, scope);
  if (has('value')) return expression.value ?? undefined;
  return has('each') ? rows(expression, scope) : inputs(expression, scope);
}

function sentence(text, scope) {
  const said = text.replace(/\{([^{}]+)\}/g, (all, path) => (parsePath(path) ? resolve(scope.data, path).map(say).filter(Boolean).join(', ') : all));
  return isEmpty(said) ? undefined : said;
}

function rows({ each, when, as }, scope) {
  const out = [];
  for (const item of resolve(scope.data, each)) {
    const inner = withItem(scope, item), fits = when === undefined || holds(when, inner);
    const v = fits ? valueOf(as, inner) : fits === null ? null : undefined;
    if (v === null) return null;
    if (!isEmpty(v)) out.push(v);
  }
  return out.length ? out : undefined;
}

function inputs(map, scope) {
  const out = {};
  for (const [key, expression] of Object.entries(map)) {
    const v = valueOf(expression, scope);
    if (v === null) return null;
    if (!isEmpty(v)) out[key] = v;
  }
  return isEmpty(out) ? undefined : out;
}
