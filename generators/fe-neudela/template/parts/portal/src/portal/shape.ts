// Where what a page knows is kept in the records of an API. A page says `customer`; the API has it at
// `relatedParty[role=Customer].partyOrPartyRole`. Here records are read into the names of the pages, and what
// was filled in is written back to its place, next to everything the pages do not know.
//
//   a.b            an attribute of an object
//   (nothing)      the row itself, in a list of references
//   list[0]        the first row; list[role=Customer] the first one that has this value; list[] every row
//
// An amount is a number next to its unit (`total`, `totalUnit`), a period two points in time (`validForStart`,
// `validForEnd`). A reference that can lead to several pages has the page in its id: `party.individual/ind-1`.
// The mock API reads and writes by the same rules (mock/portal.ts).

export type Scalar = string | number | boolean;
type Rec = Record<string, any>;

export interface Attribute {
  at: string;
  kind?: 'money' | 'quantity' | 'period' | 'reference' | 'list';
  /** list: what a row has. */
  of?: Shape;
  /** reference: the pages it can lead to, each with the class the API calls it by. */
  to?: Record<string, string>;
  /** reference: what goes along with it. */
  with?: Record<string, Scalar>;
}
export type Shape = Record<string, Attribute>;
/** What is sent besides what was filled in, by place; `{n}` = the number of the row. */
export type Fixed = Record<string, Scalar>;
/** One request of the API as the pages see it: what is asked for, and where each of it goes. */
export interface Request {
  /** `{record}` is the id of the record it is about. */
  path: string;
  /** The attribute of the request that is the record itself. */
  record?: string;
  shape: Shape;
  fixed?: Fixed;
  headers?: Record<string, string>;
  /** It answers with a record of another page. */
  answers?: string;
  /** It is a simple action of the front door, with an address of its own, and what that works out (kontrak/bff-api.md, 3). */
  door?: true;
  told?: { name: string; title: string; kind?: 'money' | 'quantity' }[];
}

export interface Collection {
  component: string;
  path: string;
  /** Absent: the attributes are called what they are in the API. */
  shape?: Shape;
  fixed?: Fixed;
  /** Attributes with the time of saving. */
  now?: string[];
  create?: Request;
  steps?: Record<string, Request>;
}
/** The currency and the unit of what names none. */
export interface Units { currency: string; unit: string }

// ── places ──

interface Step { name: string; row?: 'all' | number | { key: string; is: string } }

const known = new Map<string, Step[]>();
export function stepsOf(at: string): Step[] {
  const found = known.get(at);
  if (found) return found;
  const steps = [...at.matchAll(/([^.[\]]+)(?:\[([^\]]*)\])?(?:\.|$)/g)].map(([, name, inside]): Step => {
    if (inside === undefined) return { name };
    const [key, ...is] = inside.split('=');
    return { name, row: inside === '' ? 'all' : /^\d+$/.test(inside) ? Number(inside) : { key, is: is.join('=') } };
  });
  known.set(at, steps);
  return steps;
}

const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const rowIn = (list: any[], row: number | { key: string; is: string }) => (typeof row === 'number' ? row : list.findIndex((x) => String(x?.[row.key]) === row.is));

export function valueAt(record: unknown, at: string): any {
  let here: any = record;
  for (const { name, row } of stepsOf(at)) {
    here = here?.[name];
    if (row !== undefined && row !== 'all') here = listOf(here)[rowIn(listOf(here), row)];
  }
  return here;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';
/** Nothing in it but what kind of thing it is. */
const isBare = (o: unknown) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => k.startsWith('@'));

/** Puts a value at its place; what is on the way there is made. An empty one takes away what is there. */
export function putAt(record: Rec, at: string, value: unknown): void {
  const steps = stepsOf(at);
  const put = (here: Rec, i: number): void => {
    const { name, row } = steps[i];
    const last = i === steps.length - 1;
    if (row === undefined) {
      if (!last) {
        const inner = here[name] && typeof here[name] === 'object' ? here[name] : {};
        put(inner, i + 1);
        if (isBare(inner)) delete here[name];
        else here[name] = inner;
      } else if (isEmpty(value)) delete here[name];
      else here[name] = value;
      return;
    }
    const list = listOf(here[name]);
    if (row === 'all') {
      list.forEach((x) => { if (last) Object.assign(x, value); else put(x, i + 1); });
      return;
    }
    let index = rowIn(list, row);
    if (index < 0 || index >= list.length) {
      if (isEmpty(value)) return;
      index = list.push(typeof row === 'number' ? {} : { [row.key]: row.is }) - 1;
    }
    const kept = typeof row === 'number' ? {} : { [row.key]: row.is };
    if (last) list[index] = isEmpty(value) ? kept : { ...list[index], ...(value as Rec) };
    else put(list[index], i + 1);
    // a row that says no more than which one it is
    if (Object.keys(list[index]).every((k) => k.startsWith('@') || k in kept)) list.splice(index, 1);
    here[name] = list;
  };
  put(record, 0);
}

/** Fills in what nobody is asked for, where there is something to go with it and nothing yet. */
export function fill(record: Rec, fixed: Fixed = {}): void {
  for (const [at, value] of Object.entries(fixed)) {
    const steps = stepsOf(at);
    const walk = (here: any, i: number, n: number): void => {
      if (!here || typeof here !== 'object') return;
      const { name, row } = steps[i];
      if (row !== undefined) listOf(here[name]).forEach((x, j) => { if (row === 'all' || rowIn(here[name], row) === j) walk(x, i + 1, j + 1); });
      else if (i < steps.length - 1) walk(here[name], i + 1, n);
      else if (here[name] === undefined) here[name] = value === '{n}' ? String(n) : value;
    };
    walk(record, 0, 0);
  }
}

/** The attribute of the record a place is in. */
export const topOf = (at: string) => stepsOf(at)[0]?.name ?? '';

// ── references ──

export const splitId = (id: string): { page?: string; id: string } => {
  const [, page, own] = /^([a-z][a-z0-9]*\.[A-Za-z][\w-]*)\/(.+)$/.exec(id) ?? [];
  return page ? { page, id: own } : { id };
};
const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id);

function referenceOf(value: any, { to = {} }: Attribute): Rec | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const pages = Object.keys(to);
  const page = pages.length > 1 ? pages.find((p) => to[p] === (value['@referredType'] ?? value['@type']?.replace(/Ref$/, ''))) : pages[0];
  const id = value.id === undefined ? undefined : String(value.id);
  // a number people know something by is a name; the id of a machine is not
  const name = value.name || (id && !isUuid(id) ? id : undefined);
  return id === undefined && !name ? undefined : { ...(id === undefined ? {} : { id: pages.length > 1 && page ? `${page}/${id}` : id }), ...(name ? { name } : {}) };
}

function referenceTo(value: any, { to = {}, with: more = {} }: Attribute, before: any): Rec | null {
  const picked = value && splitId(String(value.id ?? ''));
  if (!picked?.id) return null;
  const pages = Object.keys(to);
  const type = to[picked.page ?? pages[0]];
  const same = before?.id === picked.id ? before : {};
  return { ...same, id: picked.id, ...(value.name ? { name: value.name } : {}), ...(type ? { '@type': `${type}Ref`, '@referredType': type } : {}), ...more };
}

// ── records ──

/** Where a row of a list keeps the row it was read from, so that what no page shows is sent back with it. */
export const RAW = '__raw';

/** A record in the names of the pages; `id` is always there. */
export function readRecord(shape: Shape, raw: Rec): Rec {
  const out: Rec = raw.id === undefined ? {} : { id: raw.id };
  for (const [name, attribute] of Object.entries(shape)) {
    const value = valueAt(raw, attribute.at);
    if (isEmpty(value)) continue;
    switch (attribute.kind) {
      case 'money': Object.assign(out, plain({ [name]: number(value.value ?? value), [`${name}Unit`]: value.unit })); break;
      case 'quantity': Object.assign(out, plain({ [name]: number(value.amount ?? value), [`${name}Unit`]: value.units })); break;
      case 'period': Object.assign(out, plain({ [`${name}Start`]: value.startDateTime, [`${name}End`]: value.endDateTime })); break;
      case 'reference': Object.assign(out, plain({ [name]: referenceOf(value, attribute) })); break;
      case 'list': out[name] = listOf(value).map((row) => ({ ...readRecord(attribute.of!, row), [RAW]: row })); break;
      default: out[name] = value;
    }
  }
  return out;
}
const plain = (o: Rec) => Object.fromEntries(Object.entries(o).filter(([, v]) => !isEmpty(v)));
const number = (v: unknown) => (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : typeof v === 'object' ? undefined : v);

/** The attribute a name of a page is about, and which part of it: `totalUnit` is the unit of `total`. */
function partOf(shape: Shape, name: string): { key: string; attribute: Attribute; part?: 'unit' | 'start' | 'end' } | null {
  if (Object.hasOwn(shape, name)) return { key: name, attribute: shape[name] };
  for (const [end, part, kinds] of [['Unit', 'unit', ['money', 'quantity']], ['Start', 'start', ['period']], ['End', 'end', ['period']]] as const) {
    const key = name.endsWith(end) ? name.slice(0, -end.length) : '';
    if (Object.hasOwn(shape, key) && (kinds as readonly string[]).includes(shape[key].kind ?? '')) return { key, attribute: shape[key], part };
  }
  return null;
}

/**
 * What was filled in, as the API takes it: only the attributes it touches, each whole, because a change
 * replaces an attribute as a whole. `raw` = the record as the API gave it.
 */
export function writeRecord(shape: Shape, values: Rec, units: Units, raw: Rec = {}): Rec {
  const body: Rec = {};
  const touched = new Set<string>();
  const open = (at: string) => {
    const top = topOf(at);
    if (!top || touched.has(top)) return;
    touched.add(top);
    if (raw[top] !== undefined) body[top] = structuredClone(raw[top]);
  };
  for (const [name, value] of Object.entries(values)) {
    const found = partOf(shape, name);
    if (!found || (found.part === 'unit')) continue;
    const { key, attribute, part } = found;
    const { at, kind } = attribute;
    open(at);
    const before = valueAt(raw, at);
    let next: unknown = value;
    if (kind === 'money') next = isEmpty(value) ? null : { ...(before && typeof before === 'object' ? before : {}), unit: values[`${key}Unit`] ?? before?.unit ?? units.currency, value };
    else if (kind === 'quantity') next = isEmpty(value) ? null : { ...(before && typeof before === 'object' ? before : {}), amount: value, units: values[`${key}Unit`] ?? before?.units ?? units.unit };
    else if (kind === 'period') {
      const now = valueAt(body, at) ?? {};
      next = plain({ ...now, [part === 'start' ? 'startDateTime' : 'endDateTime']: value });
      if (Object.keys(next as Rec).length === 0) next = null;
    } else if (kind === 'reference') next = referenceTo(value, attribute, before);
    else if (kind === 'list') next = listOf(value).map((row) => ({ ...row[RAW], ...writeRecord(attribute.of!, row, units, row[RAW]) }));
    if (at) putAt(body, at, next);
    else Object.assign(body, next);
  }
  // gone is said with null, not by leaving it out
  for (const top of touched) if (body[top] === undefined && raw[top] !== undefined) body[top] = null;
  return body;
}

// ── questions ──

const COMPARED = /@\.([A-Za-z_][\w.]*)/g;
/** Cuts at `&&` or `||` that stand by themselves, outside of brackets, quotes and /…/. */
function cut(text: string, by: '&&' | '||'): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || (c === '/' && /=~\s*$/.test(text.slice(start, i)))) quote = c;
    else if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (depth === 0 && text.startsWith(by, i)) {
      out.push(text.slice(start, i));
      start = i + 2;
      i += 1;
    }
  }
  return [...out, text.slice(start)].map((t) => t.trim()).filter(Boolean);
}
/** `(a || b)` → `a || b`, when the brackets belong to each other. */
function unwrapped(term: string): string {
  if (!term.startsWith('(') || !term.endsWith(')')) return term;
  const inner = term.slice(1, -1);
  let depth = 0;
  for (const c of inner) {
    if (c === '(') depth += 1;
    if (c === ')') depth -= 1;
    if (depth < 0) return term;
  }
  return inner.trim();
}

/** A name of a page as a path of the API: which list it is in, what that row has to be, and the rest of the way. */
function placeOf(shape: Shape, path: string): { list: string; row: string; rest: string; attribute?: Attribute } {
  const [name, ...more] = path.split('.');
  const found = partOf(shape, name);
  if (!found) return { list: '', row: '', rest: path };
  const { attribute, part } = found;
  const { at, kind } = attribute;
  const end = kind === 'money' ? (part ? 'unit' : 'value') : kind === 'quantity' ? (part ? 'units' : 'amount') : kind === 'period' ? (part === 'end' ? 'endDateTime' : 'startDateTime') : '';
  if (kind === 'list' && more.length) {
    const inner = placeOf(attribute.of!, more.join('.'));
    return { list: stepsOf(at)[0].name, row: '', rest: inner.rest, attribute: inner.attribute };
  }
  if (!at) return { list: '', row: '', rest: more.join('.'), attribute };
  const steps = stepsOf(at);
  const [first, ...others] = steps;
  const way = [...(first.row === undefined ? [first.name] : []), ...others.map((s) => s.name), ...(end ? [end] : []), ...more].join('.');
  if (first.row === undefined) return { list: '', row: '', rest: way, attribute };
  return { list: first.name, row: typeof first.row === 'object' ? `@.${first.row.key}=='${first.row.is}'` : '', rest: way, attribute };
}

/**
 * `filter=` in the names of the pages → what the API is asked. Conditions on one row of a list belong in a filter of
 * their own (TMF630). A search in several places at once, some of them inside a list, cannot be asked in one go:
 * a text with a digit in it is looked for where numbers are, any other in names.
 */
export function filtersFor(shape: Shape, given: string | string[] | undefined): string[] {
  const out: string[] = [];
  const root: string[] = [];
  const add = (term: string, within: Shape, list = '') => {
    const alternatives = cut(unwrapped(term), '||');
    const placed = alternatives.map((text) => ({ text, places: [...text.matchAll(COMPARED)].map(([, path]) => placeOf(within, path)) }));
    const listOfTerm = (p: (typeof placed)[number]) => list || p.places[0]?.list || '';
    const lists = [...new Set(placed.map(listOfTerm))];
    const wanted = lists.length < 2 ? lists[0] : listOfTerm(/\d/.test(/(['/])(.*)\1/.exec(alternatives[0].slice(alternatives[0].search(/=[~=]/)))?.[2] ?? '') ? placed[0] : placed.at(-1)!);
    const kept = placed.filter((p) => listOfTerm(p) === wanted);
    const said = kept.map(({ text }) => text.replace(COMPARED, (_all, path: string) => `@.${placeOf(within, path).rest}`).replace(/=='([a-z][a-z0-9]*\.[A-Za-z][\w-]*)\/([^']*)'/g, "=='$2'"));
    const joined = said.length > 1 ? `(${said.join(' || ')})` : said[0];
    if (!wanted) root.push(joined);
    else out.push(`${wanted}[?(${[kept[0].places[0]?.row, joined].filter(Boolean).join(' && ')})]`);
  };
  for (const filter of [given ?? []].flat()) {
    const [, list, inside] = /^\s*(\$|[\w@]+)\[\?\((.*)\)\]\s*$/s.exec(filter) ?? [];
    if (inside === undefined) {
      out.push(filter);
      continue;
    }
    const attribute = list === '$' ? undefined : shape[list];
    for (const term of cut(inside, '&&')) add(term, attribute?.of ?? shape, attribute ? topOf(attribute.at) : list === '$' ? '' : list);
  }
  return [...(root.length ? [`$[?(${root.join(' && ')})]`] : []), ...out];
}

/** `sort=-total` in the names of the pages; what is in a list has no order. */
export function sortFor(shape: Shape, given: string | undefined): string | undefined {
  const keys = (given ?? '').split(',').filter(Boolean).flatMap((key) => {
    const { list, rest } = placeOf(shape, key.replace(/^-/, ''));
    return list ? [] : [`${key.startsWith('-') ? '-' : ''}${rest}`];
  });
  return keys.length ? keys.join(',') : undefined;
}

/** The attributes of the API that these names are read from. */
export const fieldsFor = (shape: Shape, given: string) => [...new Set(['id', ...given.split(',').filter(Boolean).map((name) => { const found = partOf(shape, name); return found ? topOf(found.attribute.at) : name; })])].join(',');

/** `relatedParty[0].partyOrPartyRole.id` in an answer of the API → the name of the page it is about. */
export function nameAt(shape: Shape, path: string): string {
  const bare = (at: string) => at.replace(/\[[^\]]*\]/g, '');
  const said = bare(path);
  const [best] = Object.entries(shape).filter(([, a]) => !a.at || said === bare(a.at) || said.startsWith(`${bare(a.at)}.`)).sort(([, a], [, b]) => b.at.length - a.at.length);
  if (!best) return path;
  const [name, attribute] = best;
  if (attribute.kind !== 'list') return attribute.kind === 'reference' ? `${name}.id` : name;
  const row = /\[(\d+)\]/.exec(path)?.[1];
  const rest = said.slice(bare(attribute.at).length + 1);
  return rest ? `${name}[${row ?? 0}].${nameAt(attribute.of!, rest)}` : name;
}
