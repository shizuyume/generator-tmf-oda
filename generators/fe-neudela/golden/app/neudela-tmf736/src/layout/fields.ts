import type { FieldConfig, FormConfig, GroupFieldConfig, ItemFieldConfig } from '../resource/types';

// Changing a field of a form config by its path, wherever it is: `name`, `price.value` in an object,
// `taxItems.taxRate` in a list.

export type AnyField = FieldConfig | ItemFieldConfig;
export type ListField = Extract<AnyField, { kind: 'repeatable' | 'list' }>;
export type OneValue = Exclude<AnyField, ListField | GroupFieldConfig>;

export const isList = (f: AnyField): f is ListField => f.kind === 'repeatable' || f.kind === 'list';
const inside = (f: AnyField): AnyField[] => (isList(f) ? f.item.fields : f.kind === 'group' ? f.fields : []);

/** `beside` = the fields next to it, itself among them. */
type Change = (field: AnyField, beside: AnyField[]) => AnyField;

function changeAt(fields: AnyField[], [name, ...rest]: string[], change: Change): AnyField[] {
  return fields.map((f) => {
    if (f.name !== name) return f;
    if (rest.length === 0) return change(f, fields);
    const next = changeAt(inside(f), rest, change);
    return (isList(f) ? { ...f, item: { ...f.item, fields: next } } : { ...f, fields: next }) as AnyField;
  });
}

/** The form with `change` applied to every field `settings` names. */
export function changeFields<S>(form: FormConfig, settings: Record<string, S> | undefined, change: (field: AnyField, setting: S, beside: AnyField[]) => AnyField): FormConfig {
  const fields = Object.entries(settings ?? {}).reduce<AnyField[]>((all, [path, setting]) => changeAt(all, path.split('.'), (f, beside) => change(f, setting, beside)), form.fields);
  return { ...form, fields: fields as FieldConfig[] };
}

/** The field with `set` where it has a value, and without what is false in it. */
export function changed<T extends object>(field: T, set: Record<string, unknown>): T {
  const out = { ...field } as Record<string, unknown>;
  for (const [k, v] of Object.entries(set)) {
    if (v === undefined) continue;
    if (v === false) delete out[k];
    else out[k] = v;
  }
  return out as T;
}
