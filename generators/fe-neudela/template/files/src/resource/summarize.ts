import { LOCALE, formatDateRangeLabel, formatDateTime } from '../components/list-table/format';
import { TEXT, capital } from '../text';

// Any value of an API response in a few words, by its shape: a period, an amount of money, a
// quantity, a named thing, else "attribute: value" pairs. What a user reads instead of JSON.
// A list has one line per element (a table cell puts them on one line, see render.tsx).

/** Elements of a list written out; the rest is counted. */
const SHOWN = 5;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

type Obj = Record<string, unknown>;

/** "taxIncludedAmount" → "tax included amount" */
const words = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
/** "ProductOfferingRef" → "Product offering" */
export const typeName = (type: string) => capital(words(type.replace(/(?<=.)Ref$/, '')));
/** "2026-01-31" → "Jan 31, 2026"; anything else stays. */
export function dayText(value: string): string {
  const day = new Date(`${value}T00:00:00`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(day.getTime()) ? formatDateRangeLabel(day, day) : value;
}
/** What a log kept of a value, or of the entries of a list: "Aktif: true, Mulai: 2026-01-31" → "Aktif: Ya, Mulai: 31 Jan 2026". */
export const loggedText = (text: string) => text
  .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)/g, (moment) => formatDateTime(moment))
  .replace(/(?<![\w-])\d{4}-\d\d-\d\d(?![\w-])/g, dayText)
  .replace(/(?<=^|: )(true|false)(?=$|,)/gm, (said) => (said === 'true' ? TEXT.form.yes : TEXT.form.no));
const only = (o: Obj, ...keys: string[]) => Object.keys(o).length > 0 && Object.keys(o).every((k) => keys.includes(k));

/** Whole days read as days; anything finer keeps its time. */
function period(start?: string, end?: string): string {
  const dates = [start, end].map((d) => (d ? new Date(d) : null));
  const wholeDays = dates.every((d) => !d || (d.getHours() === 0 && d.getMinutes() === 0) || (d.getUTCHours() === 0 && d.getUTCMinutes() === 0));
  if (wholeDays) return capital(formatDateRangeLabel(dates[0], dates[1]));
  if (start && end) return `${formatDateTime(start)} – ${formatDateTime(end)}`;
  return capital(start ? TEXT.dates.from(formatDateTime(start)) : TEXT.dates.until(formatDateTime(end)));
}

function money(value: number, unit: string): string {
  try {
    return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: unit }).format(value);
  } catch {
    return `${value} ${unit}`; // not a currency code
  }
}

/** Leaves out what says nothing: bookkeeping, empty values, a "no". */
const telling = ([k, v]: [string, unknown]) => !k.startsWith('@') && k !== 'href' && v !== false && inline(v) !== '';

function object(o: Obj): string {
  const own = Object.fromEntries(Object.entries(o).filter(telling));
  if (Object.keys(own).length === 0) return String(o['@schemaLocation'] ?? o['@type'] ?? '');
  if (only(own, 'startDateTime', 'endDateTime')) return period(own.startDateTime as string | undefined, own.endDateTime as string | undefined);
  if (only(own, 'unit', 'value') && typeof own.value === 'number' && own.unit) return money(own.value, String(own.unit));
  if (only(own, 'amount', 'units')) return [own.amount, own.units].filter((x) => x !== undefined).join(' ');
  if (only(own, 'id', 'name', 'version')) return String(own.name ?? own.id ?? own.version);
  const { id, name, value, unitOfMeasure, valueType: _type, ...rest } = own;
  const measured = value !== undefined && typeof value !== 'object' ? [value, unitOfMeasure].filter((x) => x !== undefined).join(' ') : undefined;
  if (measured === undefined) Object.assign(rest, { ...(value !== undefined ? { value } : {}), ...(unitOfMeasure !== undefined ? { unitOfMeasure } : {}) });
  const pairs = Object.entries(rest).map(([k, v]) => (v === true ? words(k).replace(/^is /, '') : `${words(k)}: ${inline(v)}`)).join(', ');
  const lead = [name, measured].filter((x) => x !== undefined).join(': ') || String(id ?? '');
  if (!lead) return capital(pairs);
  return pairs ? `${lead} (${pairs})` : lead;
}

/** Within another value: a list on one line. */
const inline = (value: unknown): string => summarize(value).replace(/\n/g, '; ');

export function summarize(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return (value ? TEXT.form.yes : TEXT.form.no).toLowerCase();
  if (typeof value === 'string') return DATE_TIME.test(value) ? formatDateTime(value) : dayText(value.trim());
  if (Array.isArray(value)) {
    const parts = value.map(inline).filter(Boolean);
    const more = parts.length - SHOWN;
    return [...parts.slice(0, SHOWN), ...(more > 0 ? [TEXT.record.more(more)] : [])].join('\n');
  }
  return typeof value === 'object' ? object(value as Obj) : String(value);
}
