import type { FilterCondition } from '../components/list-table/types';
import type { Scalar } from '../layout/types';
import { above, isList } from './place';
import type { ListQuery, Place } from './place';

// A place as the end of an address, after that of its page, and back:
//   ?q=fiber&page=2&size=25&sort=-lastUpdate&filter.name=home&is.lifecycleStatus=Active     the list
//   /new · /offer-001?tab=pricing · /offer-001/edit                          a form, a record, its form
//   /check-001/fill · /version-001/build                 a form made from records: filled in, put together
// Somebody may have typed or shortened it: what makes no sense is left out.

const FILTER = 'filter.';
const IS = 'is.';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** true and 1 are not the texts "true" and "1": a text that would be read as something else is written in quotes. */
const written = (v: Scalar) => (typeof v === 'string' && parsed(v) !== v ? JSON.stringify(v) : String(v));
function parsed(text: string): Scalar {
  try {
    const value: unknown = JSON.parse(text);
    return ['string', 'number', 'boolean'].includes(typeof value) ? value as Scalar : text;
  } catch {
    return text;
  }
}

export function toQuery({ page, pageSize, search, filters = [], sort }: ListQuery): string {
  const query = new URLSearchParams();
  if (search) query.set('q', search);
  if (page) query.set('page', String(page + 1));
  if (pageSize) query.set('size', String(pageSize));
  if (sort !== undefined) query.set('sort', sort ? `${sort.direction === 'desc' ? '-' : ''}${sort.columnKey}` : '');
  for (const f of filters) {
    if (f.type === 'text') query.append(`${FILTER}${f.field}`, f.value);
    else if (f.type === 'date') query.append(`${FILTER}${f.field}`, `${f.from ?? ''}..${f.to ?? ''}`);
    else for (const v of f.values) query.append(`${IS}${f.field}`, written(v));
  }
  const text = query.toString();
  return text && `?${text}`;
}

function filterOf(field: string, value: string): FilterCondition | [] {
  const [from, to, more] = value.split('..');
  const days = [from, to].filter(Boolean);
  if (to !== undefined && more === undefined && days.length && days.every((d) => DAY.test(d))) return { field, type: 'date', from: from || null, to: to || null };
  return value ? { field, type: 'text', value } : [];
}

export function fromQuery(text: string): ListQuery {
  const query = new URLSearchParams(text);
  const count = (name: string) => (/^[1-9]\d{0,5}$/.test(query.get(name) ?? '') ? Number(query.get(name)) : undefined);
  const [page, pageSize, search, sort] = [count('page'), count('size'), query.get('q'), query.get('sort')];
  const names = [...new Set(query.keys())];
  const filters = [
    ...names.filter((n) => n.startsWith(FILTER)).flatMap((n) => query.getAll(n).flatMap((v) => filterOf(n.slice(FILTER.length), v))),
    ...names.filter((n) => n.startsWith(IS)).map((n): FilterCondition => ({ field: n.slice(IS.length), type: 'is', values: query.getAll(n).map(parsed) })),
  ];
  return {
    ...(page && page > 1 ? { page: page - 1 } : {}),
    ...(pageSize ? { pageSize } : {}),
    ...(search ? { search } : {}),
    ...(sort === null ? {} : { sort: sort ? { columnKey: sort.replace(/^-/, ''), direction: sort.startsWith('-') ? 'desc' : 'asc' } : null }),
    ...(filters.length ? { filters } : {}),
  };
}

/** A record whose id is "new" is not the form for a new one. */
const segment = (id: string) => (id === 'new' ? '%6Eew' : encodeURIComponent(id));

export function toAddress(place: Place): string {
  if (isList(place)) return toQuery(place.list);
  const { id, form, tab, item } = place;
  const query = new URLSearchParams({ ...(tab ? { tab } : {}), ...(item ? { item } : {}) }).toString();
  return `${id ? `/${segment(id)}` : ''}${form ? `/${form}` : ''}${query && `?${query}`}`;
}

const FORMS = ['edit', 'fill', 'build'] as const;

/** `behind` = the query of the list a record or form was opened from. */
export function fromAddress(path: string, query: string, { behind = '', fromList = false } = {}): Place {
  const [first, second] = path.split('/').filter(Boolean);
  if (!first) return { list: fromQuery(query) };
  const list = fromQuery(behind);
  if (first === 'new') return { form: 'new', list };
  const said = new URLSearchParams(query);
  const [tab, item] = [said.get('tab'), said.get('item')];
  const form = FORMS.find((f) => f === second);
  return {
    id: decoded(first),
    ...(form ? { form, ...(fromList ? { fromList } : {}) } : {}),
    ...(tab ? { tab } : {}),
    ...(tab && item ? { item } : {}),
    list,
  };
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Does `to` belong right under `from`? Then the way up is the way back. */
export const isUnder = (to: Place, from: Place) => toAddress(above(to)) === toAddress(from);

/** Whether a value from the data may become a link: a page or a path, never `javascript:` and the like. */
export function isWebAddress(value: string): boolean {
  return URL.canParse(value, 'https://here') && /^https?:$/.test(new URL(value, 'https://here').protocol);
}
