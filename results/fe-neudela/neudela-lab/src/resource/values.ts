import { at } from './expr';
import type { FieldConfig, ItemFieldConfig } from './types';

// The values of a form, by field name: what an untouched one holds, and what is in it.

export type Values = Record<string, any>;

type AnyField = FieldConfig | ItemFieldConfig;

const emptyRef = () => ({ id: '', name: '' });

function emptyValue(f: AnyField): unknown {
  if (f.kind === 'ref') return emptyRef();
  if (f.kind === 'group') return emptyItem(f.fields);
  if (f.kind === 'list') return [];
  if (f.kind === 'repeatable') return Array.from({ length: f.initialItems }, () => emptyItem(f.item.fields));
  // a checkbox nobody touched says nothing (''), one that was ticked and unticked says no (false)
  if (f.kind === 'boolean') return f.required ? false : '';
  return '';
}

export const emptyItem = (fields: AnyField[]): Values => Object.fromEntries(fields.map((f) => [f.name, emptyValue(f)]));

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
    return f.kind === 'repeatable' || f.kind === 'list' ? lookupsIn(f.item.fields) : [];
  }))];
}

/** Required objects left empty: the path of their first field, with the message for it. */
export function emptyGroups(fields: AnyField[], values: Values, prefix = ''): { path: string; message: string }[] {
  return fields.flatMap((f) => {
    if (f.kind === 'group') return f.required && !hasContent(values[f.name]) ? [{ path: `${prefix}${f.name}.${f.fields[0].name}`, message: f.required.message }] : [];
    if (f.kind !== 'repeatable' && f.kind !== 'list') return [];
    return ((values[f.name] as Values[] | undefined) ?? []).flatMap((item, i) => emptyGroups(f.item.fields, item, `${prefix}${f.name}.${i}.`));
  });
}
