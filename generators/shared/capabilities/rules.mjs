/**
 * What a list of capabilities (capabilities/v1) means: the request for an action or a search, what an answer
 * says, and a record with the names of the list. The Go services do the same (be-go/internal/capability).
 * Both are held to vectors.json, to the letter: `check.mjs` here, `go test ./internal/capability` there.
 */
import { isEmpty, read, resolve } from '../flow/rules.mjs';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const SEGMENT = /^([@A-Za-z_][@A-Za-z0-9_-]*)(?:\[(?:(\d*)|([^\]=]+)=([^\]]+))\])?(?:\.|$)/;

/** Why there is no request: which input, and what is wrong with it (unknown, required, type). */
export class Problem extends Error {
  constructor(input, code) { super(`${input || 'capability'}: ${code}`); Object.assign(this, { input, code }); }
}

// ── writing at a place ──

function parsePlace(text) {
  const out = [];
  for (let rest = String(text); rest || !out.length;) {
    const m = SEGMENT.exec(rest);
    if (!m || (m[0].length === rest.length && rest.endsWith('.'))) throw new Error(`"${text}" is no place`);
    out.push({ key: m[1], index: m[2] ? Number(m[2]) : -1, name: m[3], is: m[4], every: m[0].includes('[]') });
    rest = rest.slice(m[0].length);
  }
  return out;
}

/** Writes a value at a place. What is on the way is made unless `there`; `value` is asked for each row, from 1. */
export function put(doc, place, value, there = false) {
  const of = typeof value === 'function' ? value : () => value;
  const leaf = (o, key, row) => { const v = of(row); if (v === null || v === undefined) delete o[key]; else o[key] = v; };
  const nothing = (row) => there || of(row) === null || of(row) === undefined;
  const object = (o, [s, ...rest], row) => {
    if (s.every || s.index >= 0 || s.name) return list(o, s, rest, row);
    if (!rest.length) return leaf(o, s.key, row);
    if (!isObject(o[s.key])) { if (nothing(row)) return undefined; o[s.key] = {}; }
    return object(o[s.key], rest, row);
  };
  const list = (o, s, rest, row) => {
    const rows = Array.isArray(o[s.key]) ? o[s.key] : [];
    if (s.every) return rows.forEach((_, i) => inRow(rows, i, rest, i + 1));
    let at = s.name ? rows.findIndex((r) => isObject(r) && r[s.name] !== undefined && r[s.name] !== null && String(r[s.name]) === s.is) : s.index;
    if (at < 0 || at >= rows.length) {
      if (nothing(row)) return undefined;
      at = rows.push(s.name ? { [s.name]: s.is } : {}) - 1;
      o[s.key] = rows;
    }
    return inRow(rows, at, rest, at + 1);
  };
  const inRow = (rows, i, rest, n) => {
    if (rest.length) { if (isObject(rows[i])) object(rows[i], rest, n); return; }
    const v = of(n);
    if (isObject(v) && isObject(rows[i])) Object.assign(rows[i], v); else rows[i] = v;
  };
  object(doc, parsePlace(place), 1);
}

// ── requests ──

const idOf = (v) => (isObject(v) ? (isObject(v.id) ? '' : idOf(v.id)) : typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const escape = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const literal = (s) => `'${String(s).replace(/[\\']/g, '\\$&')}'`;
const param = (name, value) => `${escape(name)}=${escape(value)}`;
const home = (list) => list.basePath.replace(/\/$/, '');

/** JSON the same way every time: keys in order at every level, no spaces. */
export function text(v) {
  const sorted = (x) => (Array.isArray(x) ? x.map(sorted)
    : isObject(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
  return JSON.stringify(sorted(v)).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

const unknown = (given, known, at = '') => {
  for (const key of Object.keys(given ?? {}).sort()) if (!known?.[key] && !isEmpty(given[key])) throw new Problem(at + key, 'unknown');
};

function reference(f, path, v) {
  const id = idOf(v);
  if (!id) throw new Problem(path, 'type');
  const out = { ...f.with, id };
  for (const key of ['name', '@referredType']) if (isObject(v) && !isEmpty(v[key])) out[key] = v[key];
  return out;
}

function sent(f, path, v) {
  if (f.type === 'reference') return reference(f, path, v);
  if (f.type === 'list') {
    if (!Array.isArray(v)) throw new Problem(path, 'type');
    return v.map((row, i) => {
      if (!isObject(row)) throw new Problem(`${path}[${i}]`, 'type');
      unknown(row, f.of, `${path}[${i}].`);
      return inputs(f.of, row, {}, `${path}[${i}].`);
    });
  }
  if (Array.isArray(v) || isObject(v) !== ['money', 'quantity', 'period', 'record'].includes(f.type)) throw new Problem(path, 'type');
  return v;
}

/** Writes the inputs into `body`; `inPath` takes those that belong into the address. */
function inputs(fields, given, body, at = '', inPath = () => false) {
  for (const key of Object.keys(fields ?? {}).sort()) {
    const f = fields[key], v = isEmpty(given[key]) ? f.default : given[key];
    if (isEmpty(v)) { if (f.required) throw new Problem(at + key, 'required'); continue; }
    if (inPath(key, v)) continue;
    if ((f.at ?? key) === 'this') Object.assign(body, sent(f, at + key, v)); // a row that is a reference itself
    else put(body, f.at ?? key, sent(f, at + key, v));
  }
  return body;
}

/** The request for an action, or for a search without paging: { method, path, headers, body }. */
export function request(list, name, input = {}) {
  const a = list.actions[name];
  if (!a) return search(list, name, input);
  unknown(input, a.input);
  let path = home(list) + a.call.path;
  const body = inputs(a.input, input, {}, '', (key, v) => {
    if (!path.includes(`{${key}}`)) return false;
    if (!idOf(v)) throw new Problem(key, 'type');
    path = path.replaceAll(`{${key}}`, escape(idOf(v)));
    return true;
  });
  for (const place of Object.keys(a.call.fixed ?? {}).sort()) {
    const value = a.call.fixed[place];
    put(body, place, (row) => (value === '{n}' ? String(row) : value), /[.[]/.test(place));
  }
  return { method: a.call.method, path, headers: { 'Content-Type': 'application/json', ...a.call.headers }, body: text(body) };
}

/** The test for the value at a place, and the list whose rows it is about: '' = the record itself. null: it cannot be looked for. */
function condition(place, value) {
  const names = [];
  let of = '', fixed = '';
  for (const s of parsePlace(place)) {
    names.push(s.key);
    if (s.index >= 0 || (of && (s.every || s.name))) return null; // the first row, or a list in a list
    if (s.every || s.name) {
      of = names.splice(0).join('.');
      if (s.name) fixed = `@.${s.name}==${literal(s.is)} && `;
    }
  }
  return names.length ? [of, `${fixed}@.${names.join('.')}==${typeof value === 'string' ? literal(value) : value}`] : null;
}

/** Conditions as filter= takes them (TMF630), one for each scope: place → the value there. */
export function filters(where) {
  const own = [], out = [];
  for (const place of Object.keys(where).sort()) {
    const [of, test] = condition(place, where[place]) ?? [];
    if (test === undefined) throw new Error(`"${place}" cannot be looked for`);
    if (of) out.push(`${of}[?(${test})]`); else own.push(test);
  }
  return own.length ? [`$[?(${own.join(' && ')})]`, ...out] : out;
}

/** The request for the records that have all these values. */
export function search(list, name, where = {}, { offset, limit, sort } = {}) {
  const q = list.queries[name], fields = list.resources[q?.resource]?.fields;
  if (!fields) throw new Problem('', 'unknown');
  const conditions = {}, params = [];
  for (const key of Object.keys(where).sort()) {
    const f = fields[key] ?? (key === 'id' ? { type: 'text' } : undefined), v = where[key];
    if (!f || (key !== 'id' && !q.filters.includes(key))) throw new Problem(key, 'unknown');
    if (isEmpty(v)) throw new Problem(key, 'required');
    const place = (f.at ?? key) + (f.type === 'reference' ? '.id' : '');
    if (list.server) { params.push(param(f.param ?? f.at ?? key, f.type === 'reference' ? idOf(v) : v)); continue; }
    if (!condition(place, '')) throw new Problem(key, 'unknown');
    conditions[place] = f.type === 'reference' ? idOf(v) : ['number', 'integer', 'boolean'].includes(f.type) ? v : String(v);
  }
  params.push(...filters(conditions).map((x) => param('filter', x)));
  if (limit > 0) params.push(param('limit', limit));
  if (offset > 0) params.push(param('offset', offset));
  if (sort) params.push(param('sort', sort));
  return { method: q.call.method, path: home(list) + q.call.path + (params.length ? `?${params.join('&')}` : ''), headers: { ...q.call.headers }, body: '' };
}

// ── answers ──

const plain = (v) => {
  const id = idOf(v);
  if (!id) return undefined;
  const out = { id };
  for (const key of ['name', '@referredType']) if (isObject(v) && !isEmpty(v[key])) out[key] = v[key];
  return out;
};

const value = (f, v) => (f.type === 'reference' ? plain(v)
  : f.type === 'list' ? (Array.isArray(v) ? v.filter(isObject).map((row) => names(row, f.of)) : undefined) : v ?? undefined);

function names(doc, fields) {
  const out = {};
  for (const key of Object.keys(fields ?? {}).sort()) {
    const at = fields[key].at ?? key, v = value(fields[key], at === 'this' ? doc : read(doc, at));
    if (v !== undefined) put(out, key, v);
  }
  return out;
}

/** A record with the names of the list: its id, the fields the list has, and the short names of deep ones. */
export function named(resource, doc) {
  const out = names(doc, resource.fields), id = idOf(doc.id);
  return id ? { ...out, id } : out;
}

/** The resource a reference leads to: the only one there is, or the one its @referredType names. '' = nobody here. */
export function target(f, ref) {
  const to = [f.to ?? []].flat(), kind = ref?.['@referredType'];
  if (to.length === 1) return to[0];
  return (kind && to.find((t) => t.endsWith(`.${kind[0].toLowerCase()}${kind.slice(1)}`))) || '';
}

/** The kind of record a name of the list belongs to: of an event, an action, a search, or <component>.<resource>. */
export const resourceOf = (list, name) => list.resources[(list.events[name] ?? list.queries[name] ?? list.actions[name])?.resource ?? name.replace(`${list.component}.`, '')];

/** What an answer means: done, refused (a no that is known: `code`), wrong, or unsure (ask again, the same way). */
export function answer(list, name, status, headers = {}, said = undefined) {
  const header = (k) => Object.entries(headers).find(([h]) => h.toLowerCase() === k.toLowerCase())?.[1];
  const a = list.actions[name], q = list.queries[name];
  if (status >= 200 && status < 300) {
    if (q) {
      const rows = [said ?? []].flat().filter(isObject).map((doc) => named(list.resources[q.resource], doc));
      const total = Number.parseInt(header('X-Total-Count') ?? '', 10);
      return { outcome: 'done', rows, total: Number.isNaN(total) ? rows.length : total };
    }
    const output = {};
    for (const [key, f] of Object.entries(a?.output ?? {})) {
      const v = f.at?.startsWith('header:') ? header(f.at.slice(7)) || undefined : f.at ? read(said, f.at) : said;
      const r = f.type === 'record' && isObject(v) ? resourceOf(list, target(f, v)) : undefined;
      const is = r ? named(r, v) : value(f, v);
      if (is !== undefined) output[key] = is;
    }
    return { outcome: 'done', output };
  }
  const problem = String(read(said, 'problem') ?? ''), codes = resolve(said, 'errors.code').map(String);
  if (!status || status >= 500 || status === 408 || status === 429) return { outcome: 'unsure', code: problem };
  const known = a?.refusals.find(({ code, match: m }) => (m
    ? (!m.status || m.status === status) && (!m.at || String(read(said, m.at) ?? '') === String(m.is))
    : [problem, ...codes].includes(code)));
  return known ? { outcome: 'refused', code: known.code } : { outcome: 'wrong', code: problem || codes[0] || '' };
}

/** The list with only what `may(permission)` agrees to: actions by their own, all else by the right to read the resource, searches by their own too. */
export function allowed(list, may) {
  const readable = (key) => !!list.resources[key] && may(`${list.component}:${list.resources[key].path.replace(/^\//, '')}:read`);
  const keep = (all, fn) => Object.fromEntries(Object.entries(all).filter(([k, v]) => fn(k, v)));
  return { ...list, resources: keep(list.resources, readable), events: keep(list.events, (_, e) => readable(e.resource)),
    actions: keep(list.actions, (_, a) => may(a.permission)), queries: keep(list.queries, (_, q) => readable(q.resource) && may(q.permission)) };
}

const MONTHS = { id: 'Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des'.split(' '), en: 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ') };

function words(f, v, language, zone) {
  if (isEmpty(v)) return '';
  if (f.type === 'choice') return f.options.find((o) => String(o.value) === String(v))?.title ?? String(v).trim();
  if (f.type === 'reference') return String(v.name ?? '').trim();
  if (f.type === 'date' || f.type === 'datetime') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(v), at = new Date(v);
    if (Number.isNaN(at.getTime())) return '';
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: day ? 'UTC' : zone || 'UTC', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at).map((x) => [x.type, x.value]));
    const date = `${Number(p.day)} ${(MONTHS[language] ?? MONTHS.en)[Number(p.month) - 1]} ${p.year}`;
    return f.type === 'date' ? date : `${date} ${p.hour}${language === 'id' ? '.' : ':'}${p.minute}`;
  }
  return ['money', 'quantity', 'period', 'list', 'record'].includes(f.type) ? '' : String(v).trim();
}

/**
 * What people know a record by, from the record as `named` gives it: the fields nameField names, with commas between
 * them; two texts in a row are one name (Budi Santoso) and need none. '' = it has none of them.
 */
export function called(list, name, record, zone) {
  const r = resourceOf(list, name);
  let out = '', before = '';
  for (const key of [r?.nameField ?? []].flat()) {
    const f = r.fields[key], s = f ? words(f, read(record, key), list.language, zone) : '';
    if (!s) continue;
    out += (out && (before === 'text' && f.type === 'text' ? ' ' : ', ')) + s;
    before = f.type;
  }
  return out;
}

/** How another record refers to this one; `doc` is the record as the component has it. */
export function referenceTo(list, name, doc, zone) {
  const name_ = called(list, name, named(resourceOf(list, name), doc), zone);
  return { id: idOf(doc.id), ...(name_ && { name: name_ }), ...(doc['@type'] && { '@referredType': doc['@type'] }) };
}
