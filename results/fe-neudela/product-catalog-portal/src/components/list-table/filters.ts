import { contains, isOneOf, quoted } from '../../service/jsonpath';
import { TEXT } from '../../text';
import { formatDateRangeLabel } from './format';
import type { FilterCondition, ListTableFilterField, NameFilter } from './types';

// Filter conditions → TMF630 JSONPath `filter=` params (the generated backend's common/filter):
//   text  → @.attr=~/value/i                  (contains, any case — as the search box)
//   date  → @.attr>='start of day' && @.attr<='end of day'   (ISO, local calendar days)
//   is    → (@.attr=='a' || @.attr=='b')
// Conditions on the resource itself share one `$[?( … && … )]`; a condition on an embedded
// list is its own `list[?( … )]`, so each chip matches on any element. All params are ANDed.

export type QueryValue = string | string[];

export function emptyCondition(field: ListTableFilterField): FilterCondition {
  if (field.type === 'options') return { field: field.key, type: 'is', values: [] };
  return field.type === 'date'
    ? { field: field.key, type: 'date', from: null, to: null }
    : { field: field.key, type: 'text', value: '' };
}

export function isComplete(c: FilterCondition): boolean {
  if (c.type === 'is') return c.values.length > 0;
  return c.type === 'date' ? Boolean(c.from || c.to) : c.value.trim() !== '';
}

/** 'YYYY-MM-DD' (local) ⇄ Date */
export function toYmd(date: Date | null): string | null {
  if (!date) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromYmd(ymd: string | null): Date | null {
  if (!ymd) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function startOfDayIso(ymd: string): string {
  return fromYmd(ymd)!.toISOString();
}

function endOfDayIso(ymd: string): string {
  const d = fromYmd(ymd)!;
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

/** One condition → its JSONPath predicates, relative to its scope (`attr` may be `ref.id`). */
function predicates(c: FilterCondition, attr: string, dayOnly = false): string[] {
  const at = `@.${attr}`;
  if (c.type === 'text') return [contains(attr, c.value.trim())];
  if (c.type === 'is') return [isOneOf(attr, c.values)];
  const out: string[] = [];
  if (c.from) out.push(`${at}>=${quoted(dayOnly ? c.from : startOfDayIso(c.from))}`);
  if (c.to) out.push(`${at}<=${quoted(dayOnly ? c.to : endOfDayIso(c.to))}`);
  return out;
}

/** The conditions as `filter=` params (one per scope; the backend ANDs them). */
export function toJsonPathFilters(filters: FilterCondition[], fields: ListTableFilterField[]): string[] {
  const root: string[] = [];
  const lists: string[] = [];
  for (const c of filters) {
    if (!isComplete(c)) continue;
    const field = fields.find((f) => f.key === c.field);
    const preds = predicates(c, field?.param ?? c.field, field?.dayOnly);
    if (field?.list) lists.push(`${field.list}[?(${preds.join(' && ')})]`);
    else root.push(...preds);
  }
  return [...(root.length ? [`$[?(${root.join(' && ')})]`] : []), ...lists];
}

/** Appends the conditions to `params` as `filter=` (an existing `filter` is kept and ANDed). */
export function appendFilterParams(
  params: Record<string, unknown>,
  filters: FilterCondition[],
  fields: ListTableFilterField[],
): void {
  const out = params as Record<string, QueryValue>;
  const next = toJsonPathFilters(filters, fields);
  if (!next.length) return;
  out.filter = [...[out.filter ?? []].flat(), ...next];
}

/** TMF630 sort: `name` ascending, `-name` descending. */
export function toSortParam(columnKey: string, direction: 'asc' | 'desc'): string {
  return direction === 'desc' ? `-${columnKey}` : columnKey;
}

/** Chip text, e.g. { label: 'Name contains', value: '“video”' }. */
export function describeFilter(c: FilterCondition, field: ListTableFilterField | undefined, nameFilter: NameFilter): { label: string; value: string } {
  const name = field?.label ?? c.field;
  if (c.type === 'text') return { label: TEXT.list.contains(name), value: `“${c.value.trim()}”` };
  if (c.type === 'is') {
    const { label, text } = nameFilter(c.field, c.values);
    return { label: TEXT.list.is(label), value: text };
  }
  return { label: name, value: formatDateRangeLabel(fromYmd(c.from), fromYmd(c.to)) };
}
