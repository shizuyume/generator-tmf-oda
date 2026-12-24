import { isList } from '../layout/fields';
import type { AnyField } from '../layout/fields';
import type { Scalar } from '../layout/types';
import { at } from './expr';

// The values of a form, by field name: what an untouched one holds, and what is in it.

export type Values = Record<string, any>;

const byName = (fields: AnyField[], value: (f: AnyField) => unknown): Values => Object.fromEntries(fields.map((f) => [f.name, value(f)]));

function emptyValue(f: AnyField): unknown {
  if (f.kind === 'ref') return { id: '', name: '' };
  if (f.kind === 'group') return emptyItem(f.fields);
  if (isList(f)) return [];
  // a checkbox nobody touched says nothing (''), one that was ticked and unticked says no (false)
  return f.kind === 'boolean' && f.required && f.control !== 'yes-no' ? false : '';
}

/** Nothing filled in. */
export const emptyItem = (fields: AnyField[]): Values => byName(fields, emptyValue);

// ── what a new record, or a new entry of a list, starts with ──

/** The start of the user's day, as the API takes it. */
export const toIsoDay = (d: Date | null) => (d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString() : '');

function given(f: AnyField, value: Scalar): unknown {
  if (f.kind === 'boolean') return value;
  if (f.kind === 'date') return toIsoDay(value === 'today' ? new Date() : new Date(`${value}T00:00:00`));
  return String(value); // numbers are typed as text
}

function startValue(f: AnyField): unknown {
  if (f.kind === 'group') return { ...newItem(f.fields), ...byName(f.fields.filter((x) => f.default && x.name in f.default), (x) => given(x, f.default![x.name])) };
  if (f.kind === 'repeatable') return Array.from({ length: f.initialItems }, () => newItem(f.item.fields));
  return 'default' in f && f.default !== undefined ? given(f, f.default as Scalar) : emptyValue(f);
}

/** Empty but for the defaults. */
export const newItem = (fields: AnyField[]): Values => byName(fields, startValue);

/**
 * An object of which only the defaults of its fields are there was not filled in: it goes as empty
 * (a currency without an amount is no price). Not so with a default of the object itself. `isNew` = the
 * values are of something that started with its defaults.
 */
export function withoutUnused(fields: AnyField[], values: Values, isNew: (values: Values) => boolean): Values {
  const out = { ...values };
  for (const f of fields) {
    if (isList(f)) out[f.name] = ((values[f.name] ?? []) as Values[]).map((entry) => withoutUnused(f.item.fields, entry, isNew));
    else if (f.kind === 'group' && !f.default && isNew(values) && JSON.stringify(values[f.name]) === JSON.stringify(newItem(f.fields))) out[f.name] = emptyItem(f.fields);
  }
  return out;
}

// ── what is in it ──

/** Has anything been filled in, at any depth? */
export function hasContent(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasContent);
  if (value && typeof value === 'object') return Object.values(value).some(hasContent);
  return value !== undefined && value !== null && value !== '';
}

/** Is the field at `path` filled in? A relation (`policy.id`) also when it only has a name: a value the service had without an id. */
export const isFilled = (values: unknown, path: string) => hasContent(at(values, path))
  || (path.endsWith('.id') && hasContent(at(values, path.replace(/id$/, 'name'))));

/** Lookups the fields pick from. */
export function lookupsIn(fields: AnyField[]): string[] {
  return [...new Set(fields.flatMap((f) => {
    if (f.kind === 'ref') return [f.lookup];
    return isList(f) ? lookupsIn(f.item.fields) : [];
  }))];
}

/** Required objects left empty: the path of their first field, with the message for it. */
export function emptyGroups(fields: AnyField[], values: Values, prefix = ''): { path: string; message: string }[] {
  return fields.flatMap((f) => {
    if (f.kind === 'group') return f.required && !hasContent(values[f.name]) ? [{ path: `${prefix}${f.name}.${f.fields[0].name}`, message: f.required.message }] : [];
    if (!isList(f)) return [];
    return ((values[f.name] as Values[] | undefined) ?? []).flatMap((item, i) => emptyGroups(f.item.fields, item, `${prefix}${f.name}.${i}.`));
  });
}
