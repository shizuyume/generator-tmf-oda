import { fromDay, hourOf, momentOf, nextAt, onDay } from '../components/form/moments';
import { isList } from '../layout/fields';
import type { AnyField } from '../layout/fields';
import type { Scalar } from '../layout/types';
import { at } from './expr';
import type { Choice, OptionsFrom } from './types';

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
  const text = String(value); // numbers are typed as text
  const now = new Date();
  if (f.kind === 'time') return text === 'now' ? hourOf(now) : text;
  if (f.kind !== 'date' && f.kind !== 'datetime') return text;
  if (text === 'now') return momentOf(now);
  if (text.startsWith('nextT')) return nextAt(text.slice(5), now);
  const day = onDay(text);
  if (f.kind === 'datetime') return day.includes('T') ? day : `${day}T00:00`;
  return f.dayOnly ? day : toIsoDay(fromDay(day));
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

// ── a list of choices ──

const choiceOf = (entry: Values, { kind, name }: AnyField) => String(at(entry, kind === 'ref' ? `${name}.id` : name) ?? '');

/** What the entries of a list are, where each is no more than one choice: ids of a relation, or values. */
export const chosenIn = (entries: Values[], choice: AnyField): string[] => entries.map((e) => choiceOf(e, choice)).filter(Boolean);

/** The list with these chosen. An entry that stays keeps all the service has of it; so does one that is a value in the place of a relation. */
export function withChosen(entries: Values[], choice: AnyField, chosen: string[], nameOf: (id: string) => string): Values[] {
  return [
    ...entries.filter((e) => !choiceOf(e, choice) && hasContent(e[choice.name])),
    ...chosen.map((id) => entries.find((e) => choiceOf(e, choice) === id) ?? { [choice.name]: choice.kind === 'ref' ? { id, name: nameOf(id) } : id }),
  ];
}

/** The entries of a list as options for a field that is about one of them; an entry without the attribute it is known by is none yet. */
export function optionsIn(entries: unknown, { value, label }: OptionsFrom): Choice[] {
  const texts = (Array.isArray(entries) ? entries : []).map((entry) => [value, label ?? value].map((path) => String(at(entry, path) ?? '').trim()));
  return texts.filter(([known], i) => known && texts.findIndex(([k]) => k === known) === i).map(([known, name]) => ({ value: known, label: name || known }));
}

/** Lookups the fields pick from; one whose choices depend on the rest of the form asks for its own. */
export function lookupsIn(fields: AnyField[]): string[] {
  return [...new Set(fields.flatMap((f) => {
    if (f.kind === 'ref') return f.choice ? [] : [f.lookup];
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
