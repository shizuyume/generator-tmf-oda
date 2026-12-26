/**
 * In-memory TMF API + relation lookups for `npm run dev:mock` (vite --mode mock).
 * Dev-server middleware only: never bundled into the app, so src/ has no mock branches
 * and talks to the API exactly as it does against the real backend. What it serves is
 * described by mock/seed.ts (per app).
 *
 * Behaviour follows the generated backend: offset/limit paging with X-Total-Count /
 * X-Result-Count, TMF630 filters (JSONPath `filter=` + attribute style, see below),
 * `sort=-field,field`, 201 on create, 204 on delete, 404 / 400 / 405 with a `message` body.
 * With `backend: 'go'` it answers as the Go service does: every problem of a body in one message,
 * 422 for a required relation that does not exist, attributes the service sets itself.
 * With `domain` it also does what a service made from a domain definition does (mock/domain.ts).
 * State resets on restart.
 */
import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { Refusal, domainApi } from './domain.ts';
import type { Reply, Request } from './domain.ts';

type Item = Record<string, any>;

export interface MockRule {
  field: string;
  /**
   * string: a non-blank string; nonEmptyArray: an array with at least one element;
   * required: there and not null; oneOf: one of `values`, when it is there.
   */
  kind: 'string' | 'nonEmptyArray' | 'required' | 'oneOf';
  message: string;
  values?: string[];
}

export interface MockResource {
  /**
   * Collection path under `apiBase`, e.g. '/partyRevSharingAlgorithm', or a nested one,
   * '/geographicAddress/{geographicAddressId}/geographicSubAddress' (items carry `__parent`).
   */
  path: string;
  /** Name in 404 messages. */
  label: string;
  items: Item[];
  rules: MockRule[];
  /** PATCH /{path}/{id} supported. */
  patch: boolean;
  /** false: there is a list, but no GET of a single one (the hub of the Go service). */
  retrieve?: false;
  /** Set createdDate + lastUpdate on create (lastUpdate on patch). */
  timestamps: boolean;
  /** Only these body fields are kept on create (then @type = `type`); otherwise the whole body. */
  createFields?: string[];
  type?: string;

  // ── backend 'go' only ──
  /** The attributes the service reads on create and on update; it ignores any other. */
  create?: string[];
  update?: string[];
  /** Lists that are in every answer, empty or not. */
  lists?: string[];
  /** Attributes the service sets itself: the values of a new record. */
  managed?: Record<string, unknown>;
  /** Relations to records of this API: one that does not exist is a 422. */
  references?: { field: string; path: string; required?: boolean }[];
}

export interface MockSpec {
  name: string;
  /** The generated service to answer like, errors included (default: the NestJS one). */
  backend?: 'go';
  apiBase: string;
  latencyMs: number;
  /** Lookup collections by full path (e.g. '/mock-policy-api/tmf-api/policyManagement/v5/policy'). */
  lookups: Record<string, { id: string; name: string }[]>;
  resources: MockResource[];
  /** The domain definition the service was made from: signing in, rights, steps, forms (mock/domain.ts). */
  domain?: any;
  /** Milliseconds between two looks for work nobody can do any more (default: 5 minutes, as in the service). */
  tidyEvery?: number;
}

/** Go: how often a record was changed (its ETag), and which request made it. */
const versions = new WeakMap<Item, number>();
const etag = (item: Item) => `"${versions.get(item) ?? 0}"`;

// ─── HTTP helpers ─────────────────────────────────────────────────────────────

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (body === undefined) {
    res.end();
    return;
  }
  if (Buffer.isBuffer(body)) {
    res.end(body);
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function asJson(body: Buffer): any {
  if (body.length === 0) return {};
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}

// ─── List filtering (TMF630, same grammar as the generated backend's common/filter) ─
//   filter=$[?(@.a=='x' && @.b>=2)]       the resource      filter=policy[?(@.name=~/roam/i)]
//     && || ! ( )   == (or =) != < <= > >=   'text' "text" number true false null
//     =~ /literal/ or /literal/i = contains (pattern characters must be escaped)
//     conditions inside list[?( … )] hold for ONE element; filter= params are ANDed
//   attr=v (equality; v1,v2 = any of) · attr.ne|gt|gte|lt|lte=v · list.attr=v (one element)
//   name= (contains, any case) · q= (name or description contains) · sort=-a,b (or a:DESC)
// Unlike the backend there is no per-resource whitelist: an unknown attribute just never matches.

type Pred = (scope: unknown) => boolean;

const RESERVED = new Set(['offset', 'limit', 'sort', 'fields', 'filter', 'q', 'name']);
const ATTR_OPS: Record<string, string> = { eq: '==', ne: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=' };
const SYMBOLS = ['&&', '||', '==', '!=', '<=', '>=', '=~', '?(', '$', '@', '[', ']', '(', ')', '.', '!', '<', '>', '='];

class FilterError extends Error {}
const fail = (message: string): never => {
  throw new FilterError(`Invalid filter: ${message}`);
};

/** Values at `path`; a list on the way contributes each of its elements. */
function valuesAt(value: unknown, path: string[]): unknown[] {
  if (Array.isArray(value)) return value.flatMap((v) => valuesAt(v, path));
  if (path.length === 0) return [value];
  if (value === null || typeof value !== 'object') return [undefined];
  return valuesAt((value as Record<string, unknown>)[path[0]], path.slice(1));
}

function order(actual: unknown, expected: unknown): number {
  if (typeof actual === 'number' && typeof expected === 'number') return actual - expected;
  const a = Date.parse(String(actual));
  const b = Date.parse(String(expected));
  if (!Number.isNaN(a) && !Number.isNaN(b) && typeof actual === 'string') return a - b;
  return String(actual).localeCompare(String(expected));
}

function compare(actual: unknown, op: string, expected: unknown, ignoreCase = false): boolean {
  const absent = actual === undefined || actual === null;
  if (expected === null) return op === '==' ? absent : !absent;
  if (op === '!=') return absent || String(actual) !== String(expected);
  if (absent) return false;
  if (op === 'contains') {
    const a = String(actual);
    const e = String(expected);
    return ignoreCase ? a.toLowerCase().includes(e.toLowerCase()) : a.includes(e);
  }
  if (op === '==') return String(actual) === String(expected);
  const diff = order(actual, expected);
  if (op === '>') return diff > 0;
  if (op === '>=') return diff >= 0;
  if (op === '<') return diff < 0;
  return diff <= 0;
}

const condition = (path: string[], op: string, expected: unknown, ignoreCase?: boolean): Pred =>
  (scope) => {
    const values = valuesAt(scope, path);
    // != / == null hold when no value matches the other way round
    return op === '!=' ? values.every((v) => compare(v, op, expected)) : values.some((v) => compare(v, op, expected, ignoreCase));
  };

const KEYWORDS: Record<string, boolean | null> = { true: true, false: false, null: null };

type Tok = { t: 'sym' | 'name' | 'str' | 'num' | 'kw' | 're'; v: any; i?: boolean; at: number };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i += 1;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      let v = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) j += 1;
        v += src[j];
        j += 1;
      }
      if (j >= src.length) fail(`unterminated string at ${i}`);
      toks.push({ t: 'str', v, at: i });
      i = j + 1;
    } else if (c === '/') {
      const prev = toks[toks.length - 1];
      if (prev?.t !== 'sym' || prev.v !== '=~') fail(`unexpected "/" at ${i}`);
      let j = i + 1;
      let v = '';
      while (j < src.length && src[j] !== '/') {
        if (src[j] === '\\') j += 1;
        else if (/[.*+?^${}()|[\]]/.test(src[j])) fail(`=~ takes a literal text: escape "${src[j]}" (at ${j})`);
        v += src[j] ?? '';
        j += 1;
      }
      if (j >= src.length) fail(`unterminated /…/ at ${i}`);
      const flags = /^[a-z]*/.exec(src.slice(j + 1))![0];
      if (flags && flags !== 'i') fail(`unsupported /…/${flags} flags (only i)`);
      toks.push({ t: 're', v, i: flags === 'i', at: i });
      i = j + 1 + flags.length;
    } else if (/[0-9]/.test(c) || (c === '-' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^-?\d+(\.\d+)?([eE][-+]?\d+)?/.exec(src.slice(i))![0];
      toks.push({ t: 'num', v: Number(m), at: i });
      i += m.length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_]\w*/.exec(src.slice(i))![0];
      toks.push({ t: ['true', 'false', 'null'].includes(m) ? 'kw' : 'name', v: m, at: i });
      i += m.length;
    } else {
      const sym = SYMBOLS.find((s) => src.startsWith(s, i)) ?? fail(`unexpected "${c}" at ${i}`);
      toks.push({ t: 'sym', v: sym, at: i });
      i += sym.length;
    }
  }
  return toks;
}

/** One `filter=` value → a predicate on an item. */
function parseJsonPath(src: string): Pred {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const isSym = (v: string) => peek()?.t === 'sym' && peek().v === v;
  const expect = (v: string) => {
    if (!isSym(v)) fail(`expected "${v}" at ${peek()?.at ?? src.length}`);
    pos += 1;
  };
  const name = (): string => {
    const t = peek();
    if (t?.t !== 'name') fail(`expected an attribute name at ${t?.at ?? src.length}`);
    pos += 1;
    return t.v;
  };
  const segment = (): string => {
    if (!isSym('@')) return name();
    pos += 1;
    return `@${name()}`;
  };

  function comparison(): Pred {
    expect('@');
    if (isSym('.')) pos += 1;
    const path = [segment()];
    while (isSym('.')) {
      pos += 1;
      path.push(segment());
    }
    const op = peek();
    if (op?.t !== 'sym' || !['==', '=', '!=', '<', '<=', '>', '>=', '=~'].includes(op.v)) fail(`expected a comparison at ${op?.at ?? src.length}`);
    pos += 1;
    const val = peek() ?? fail('missing value at the end');
    pos += 1;
    if (op.v === '=~') {
      if (val.t !== 're') fail(`=~ takes /text/ or /text/i at ${val.at}`);
      return condition(path, 'contains', val.v, val.i);
    }
    if (val.t === 'sym' || val.t === 'name') fail(`expected a value at ${val.at}`);
    const value = val.t === 'kw' ? KEYWORDS[val.v] : val.v;
    return condition(path, op.v === '=' ? '==' : op.v, value);
  }
  function unary(): Pred {
    if (isSym('!')) {
      pos += 1;
      const p = unary();
      return (s) => !p(s);
    }
    if (isSym('(')) {
      pos += 1;
      const p = or();
      expect(')');
      return p;
    }
    return comparison();
  }
  function and(): Pred {
    const items = [unary()];
    while (isSym('&&')) {
      pos += 1;
      items.push(unary());
    }
    return (s) => items.every((p) => p(s));
  }
  function or(): Pred {
    const items = [and()];
    while (isSym('||')) {
      pos += 1;
      items.push(and());
    }
    return (s) => items.some((p) => p(s));
  }

  let list: string | null = null;
  if (isSym('$')) pos += 1;
  else list = name();
  expect('[');
  expect('?(');
  const pred = or();
  expect(')');
  expect(']');
  if (pos !== toks.length) fail(`unexpected text at ${peek().at}`);
  if (list === null) return pred;
  return (item) => {
    const elements = (item as Record<string, unknown>)[list];
    return Array.isArray(elements) && elements.some(pred);
  };
}

/** Attribute-style keys → predicates; `list.a=1&list.b=2` must hold for one element. */
function attributePredicates(params: URLSearchParams): Pred[] {
  const preds: Pred[] = [];
  const perList = new Map<string, Pred[]>();
  for (const [key, raw] of params.entries()) {
    if (RESERVED.has(key) || /^choice(For$|With\.)/.test(key) || raw === '') continue; // what is chosen, for a domain: domain.ts
    const path = key.split('.');
    const op = path.length > 1 && ATTR_OPS[path[path.length - 1]] ? ATTR_OPS[path.pop()!] : '==';
    const anyOf = op === '==' ? raw.split(',') : [raw];
    const build = (p: string[]): Pred => {
      const alts = anyOf.map((v) => condition(p, op, v));
      return (s) => alts.some((a) => a(s));
    };
    if (path.length > 1) {
      perList.set(path[0], [...(perList.get(path[0]) ?? []), build(path.slice(1))]);
    } else {
      preds.push(build(path));
    }
  }
  for (const [list, items] of perList) {
    preds.push((item) => {
      const v = (item as Record<string, unknown>)[list];
      return Array.isArray(v) ? v.some((el) => items.every((p) => p(el))) : items.every((p) => p(v));
    });
  }
  return preds;
}

function listPredicates(params: URLSearchParams): Pred[] {
  const contains = (attrs: string[], text: string): Pred => (item) =>
    attrs.some((a) => compare((item as Record<string, unknown>)[a], 'contains', text, true));
  const preds: Pred[] = [];
  const name = params.get('name');
  if (name) preds.push(contains(['name'], name));
  const q = params.get('q');
  if (q) preds.push(contains(['name', 'description'], q));
  const filters = params.getAll('filter').filter(Boolean);
  if (filters.length > 10) fail('more than 10 filter= parameters');
  return [...preds, ...filters.map(parseJsonPath), ...attributePredicates(params)];
}

function sortItems(items: Item[], raw: string[]): Item[] {
  const keys = raw.flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean).map((k) => {
    const colon = /^(.+):(asc|desc)$/i.exec(k);
    if (colon) return { attr: colon[1], sign: colon[2].toUpperCase() === 'DESC' ? -1 : 1 };
    return k.startsWith('-') ? { attr: k.slice(1), sign: -1 } : { attr: k.replace(/^\+/, ''), sign: 1 };
  });
  if (!keys.length) return items;
  return [...items].sort((a, b) => {
    for (const { attr, sign } of keys) {
      const [x, y] = [a[attr], b[attr]];
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''));
      if (d) return d * sign;
    }
    return 0;
  });
}

function listResponse(res: ServerResponse, items: Item[], params: URLSearchParams) {
  let preds: Pred[];
  try {
    preds = listPredicates(params);
  } catch (err) {
    if (err instanceof FilterError) return send(res, 400, { code: '400', reason: 'Bad Request', message: err.message });
    throw err;
  }
  const result = sortItems(items.filter((item) => preds.every((p) => p(item))), params.getAll('sort'));
  const offset = Math.max(0, Number(params.get('offset') ?? 0) || 0);
  const limit = Math.max(1, Number(params.get('limit') ?? 10) || 10);
  const page = result.slice(offset, offset + limit).map((item) => project(item, params.get('fields')));
  send(res, 200, page, {
    'X-Total-Count': String(result.length),
    'X-Result-Count': String(page.length),
  });
}

/** What is wrong with a body, one message per rule. On update an attribute may be missing, not null. */
function problems(rules: MockRule[], body: any, creating = true): string[] {
  return rules.flatMap((r) => {
    const v = body?.[r.field];
    const given = v !== undefined && v !== null;
    switch (r.kind) {
      case 'required':
        if (creating) return given ? [] : [r.message];
        return v === null ? [`${r.field} must not be null`] : [];
      case 'oneOf':
        return given && !r.values!.includes(String(v)) ? [r.message] : [];
      case 'string':
        return typeof v !== 'string' || !v.trim() ? [r.message] : [];
      default:
        return !Array.isArray(v) || v.length === 0 ? [r.message] : [];
    }
  });
}

/** `?fields=name,version`: those attributes, and the ones that are always there. */
function project(item: Item, fields: string | null): Item {
  if (!fields) return item;
  const wanted = new Set(['id', 'href', '@type', ...fields.split(',')]);
  return Object.fromEntries(Object.entries(item).filter(([k]) => wanted.has(k)));
}

// ─── Plugin ───────────────────────────────────────────────────────────────────

export function mockApi(spec: MockSpec): Plugin {
  const go = spec.backend === 'go';
  // fresh copies: the seed module stays untouched
  const stores = spec.resources.map((r) => ({ ...r, items: structuredClone(r.items) }));
  // `/a/{id}/b` (a resource nested under a parent record) or `/a`, each optionally `/{id}`
  const routes = stores.map((store) => ({
    store,
    nested: store.path.includes('{'),
    re: new RegExp(`^${store.path.replace(/\{[^}]+\}/g, '([^/]+)')}(?:/([^/]+))?/?$`),
  }));

  const made = new Map<string, string>();

  type Store = (typeof stores)[number];
  const related = (path: string, id: unknown) => stores.find((s) => s.path === path)?.items.find((x) => x.id === id);

  /** What the API returns: an item without the mock's own parent marker. */
  function visible(r: Store, { __parent: _parent, ...item }: Item): Item {
    if (!go) return item;
    for (const list of r.lists ?? []) item[list] ??= [];
    for (const { field, path } of r.references ?? []) {
      const target = item[field] && related(path, item[field].id);
      if (target) item[field] = { id: target.id, href: target.href, ...(target.name ? { name: target.name } : {}), '@referredType': target['@type'] };
    }
    return item;
  }

  function refuse(res: ServerResponse, status: number, message: string) {
    const code = String(status);
    // "name is required; policy[1].id must be a string", and once more attribute by attribute
    const listed = [...message.matchAll(/(?:^|; )(@?\w[\w@.[\]]*) ((?:is|must|references) .+?)(?=; |$)/g)].map(([, path, problem]) => ({ path, message: problem }));
    const errors = (status === 400 || status === 422) && listed.length ? { errors: listed } : {};
    return send(res, status, go ? { code, reason: STATUS_CODES[status], message, status: code, '@type': 'Error', ...errors } : { message });
  }

  /** The attributes of a request the Go service would store, or the answer it refuses the request with. */
  function accepted(r: Store, body: Item, creating: boolean): { values: Item } | { status: number; message: string } {
    const wrong = problems(r.rules, body, creating);
    if (wrong.length) return { status: 400, message: wrong.join('; ') };
    const known = (creating ? r.create : r.update) ?? [];
    const values = Object.fromEntries(Object.entries(body).filter(([k]) => known.includes(k) && !(k in (r.managed ?? {}))));
    const gone = (r.references ?? []).filter(({ field, path }) => values[field] && !related(path, values[field].id));
    const refused = gone.map(({ field }) => `${field} references ${values[field].id}, which does not exist`);
    if (refused.length) return { status: 422, message: refused.join('; ') };
    return { values };
  }

  /** An item with other values; null takes one away. It counts as changed once more. */
  function change(r: Store, index: number, values: Item): Item {
    const before = r.items[index];
    const next = { ...before, ...values, ...('lastUpdate' in before ? { lastUpdate: new Date().toISOString() } : {}) };
    r.items[index] = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== null)) as Item;
    versions.set(r.items[index], (versions.get(before) ?? 0) + 1);
    return r.items[index];
  }

  const store = (collection: string) => stores.find((s) => s.path === `/${collection}`)!;
  const domain = spec.domain && domainApi(spec.domain, {
    base: spec.apiBase,
    rows: (collection) => store(collection).items,
    show: (collection, row) => visible(store(collection), row),
    etag,
    change: (collection, id, values) => change(store(collection), store(collection).items.findIndex((i) => i.id === id), values),
  });
  if (domain) setInterval(domain.tidy, spec.tidyEvery ?? 300_000).unref();
  const ACTIONS: Record<string, string> = { POST: 'create', PATCH: 'update', DELETE: 'delete' };

  async function handle(r: Store, asked: Request, res: ServerResponse, id: string | undefined, params: URLSearchParams, parentId?: string) {
    const gate = domain?.gate(asked, r.path.slice(1), ACTIONS[asked.method] ?? (id ? 'read' : 'list'));
    // a nested collection holds the items of one parent record
    const inScope = (it: Item) => (parentId === undefined || it.__parent === parentId) && (!gate || gate.sees(it));
    const items = r.items;
    const index = id ? items.findIndex((a) => a.id === id && inScope(a)) : -1;
    if (id && index === -1) return refuse(res, 404, `${r.label} ${id} not found`);
    const collection = parentId === undefined ? r.path : r.path.replace(/\{[^}]+\}/, encodeURIComponent(parentId));

    switch (asked.method) {
      case 'GET':
        if (id && r.retrieve === false) return refuse(res, 405, 'Method not allowed');
        return id
          ? send(res, 200, project(visible(r, items[index]), params.get('fields')), go ? { ETag: etag(items[index]) } : {})
          : listResponse(res, items.filter(inScope).map((it) => visible(r, it)), params);
      case 'POST': {
        if (id) return refuse(res, 405, 'Method not allowed');
        let body = asJson(asked.body);
        if (!body) return refuse(res, 400, 'Invalid JSON body');
        const key = go && asked.header('idempotency-key');
        const first = key && items.find((it) => it.id === made.get(`${r.path} ${key}`));
        if (first) return send(res, 201, visible(r, first), { ETag: etag(first) });
        if (go && r.create) {
          const result = accepted(r, body, true);
          if ('status' in result) return refuse(res, result.status, result.message);
          body = { ...(gate ? gate.values(result.values) : result.values), ...r.managed };
        } else {
          const [error] = problems(r.rules, body);
          if (error) return refuse(res, 400, error);
        }
        const newId = randomUUID();
        const href = `${spec.apiBase}${collection}/${newId}`;
        const now = new Date().toISOString();
        const created: Item = r.createFields
          ? {
              id: newId,
              href,
              ...Object.fromEntries(r.createFields.filter((f) => body[f] !== undefined && body[f] !== '').map((f) => [f, body[f]])),
              ...(r.type ? { '@type': r.type } : {}),
            }
          : { ...body, id: newId, href, ...(r.timestamps ? { createdDate: now, lastUpdate: now } : {}) };
        const insert = () => { items.unshift(parentId === undefined ? created : { ...created, __parent: parentId }); return created; };
        if (gate) gate.store(undefined, insert);
        else insert();
        if (key) made.set(`${r.path} ${key}`, newId);
        return send(res, 201, visible(r, created), go ? { ETag: '"0"' } : {});
      }
      case 'PATCH': {
        if (!id || !r.patch) return refuse(res, 405, 'Method not allowed');
        const body = asJson(asked.body);
        if (!body) return refuse(res, 400, 'Invalid JSON body');
        if (go && r.update) {
          const seen = asked.header('if-match');
          if (seen && seen !== etag(items[index])) return refuse(res, 412, `${r.label} ${id} has been changed in the meantime`);
          const result = accepted(r, body, false);
          if ('status' in result) return refuse(res, result.status, result.message);
          const before = items[index];
          const values = gate ? gate.values(result.values, before) : result.values;
          const after = gate ? gate.store(before, () => change(r, index, values)) : change(r, index, values);
          return send(res, 200, visible(r, after), { ETag: etag(after) });
        }
        const { id: _ignoredId, href: _ignoredHref, createdDate: _ignoredCreated, ...patch } = body;
        items[index] = { ...items[index], ...patch, ...(r.timestamps ? { lastUpdate: new Date().toISOString() } : {}) };
        return send(res, 200, visible(r, items[index]));
      }
      case 'DELETE':
        if (!id) return refuse(res, 405, 'Method not allowed');
        if (gate) gate.remove(items[index], () => items.splice(index, 1));
        else items.splice(index, 1);
        return send(res, 204);
      default:
        return refuse(res, 405, 'Method not allowed');
    }
  }

  return {
    name: `${spec.name}:mock-api`,
    configureServer(server) {
      server.config.logger.info(`  ➜  ${spec.name} mock API enabled (in-memory, resets on restart)`);

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://mock.local');

        const lookup = spec.lookups[url.pathname];
        if (lookup) {
          const q = (url.searchParams.get('name') ?? '').toLowerCase();
          const limit = Number(url.searchParams.get('limit') ?? 20) || 20;
          await new Promise((r) => setTimeout(r, spec.latencyMs));
          return send(res, 200, lookup.filter((i) => i.name.toLowerCase().includes(q)).slice(0, limit));
        }

        if (!url.pathname.startsWith(spec.apiBase)) return next();

        const rel = url.pathname.slice(spec.apiBase.length);
        // the generated Go services say what the caller may do; here that is everything
        if (rel === '/access' && spec.backend === 'go' && !domain) return send(res, 200, { subject: 'demo', name: 'Demo User', permissions: {} });
        await new Promise((r) => setTimeout(r, spec.latencyMs));
        const body = await readBody(req).catch(() => null);
        if (!body) return undefined; // the page was left before it had sent everything
        const asked: Request = { method: req.method ?? 'GET', path: rel, params: url.searchParams, header: (name) => req.headers[name] as string | undefined, body };
        /** What the service says to a request it does not carry out. */
        const failed = (err: unknown) => {
          if (!(err instanceof Refusal)) return send(res, 500, { message: err instanceof Error ? err.message : 'Mock error' });
          const { status, message, problem, errors, headers } = err;
          return send(res, status, { code: String(status), reason: STATUS_CODES[status], message, status: String(status), '@type': 'Error', ...(problem ? { problem } : {}), ...(errors ? { errors } : {}) }, headers);
        };
        try {
          const reply: Reply | undefined = await domain?.answer(asked);
          if (reply) return send(res, reply.status, reply.body, reply.headers);
        } catch (err) {
          return failed(err);
        }
        for (const route of routes) {
          const m = route.re.exec(rel);
          if (!m) continue;
          const [parentId, id] = route.nested ? [decodeURIComponent(m[1]), m[2]] : [undefined, m[1]];
          try {
            return await handle(route.store, asked, res, id, url.searchParams, parentId);
          } catch (err) {
            return failed(err);
          }
        }
        return send(res, 404, { message: `Unknown resource ${rel}` });
      });
    },
  };
}
