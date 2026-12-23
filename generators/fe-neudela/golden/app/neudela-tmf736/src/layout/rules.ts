import type { FieldConfig, FormConfig, GroupFieldConfig, ItemFieldConfig, MinItems, ScalarFieldConfig, Unique } from '../resource/types';
import { TEXT } from '../text';

// `form.rules` of spec/layout.yaml, written into the fields they are about. Which rule fits which
// field was checked by tools/checkLayout.mjs.

export interface FieldRules {
  /** true, or the message. */
  required?: true | string;
  minLength?: number;
  maxLength?: number;
  /** A number; a day (`2026-01-31`, `today`) for a date; entries for a list. */
  min?: number | string;
  max?: number | string;
  /** A regular expression, with the message for a value that does not match. */
  pattern?: string;
  message?: string;
  unique?: Unique;
  /** The field next to it this one must not come before; false = drop the generated rule. */
  notBefore?: string | false;
  /** Object: its fields in ascending order, `[startDateTime, endDateTime]`. */
  order?: string[] | false;
  /** List: what tells its entries apart; false = drop the generated rule. */
  uniqueBy?: string[] | false;
}

type AnyField = FieldConfig | ItemFieldConfig;
type ListField = Extract<AnyField, { kind: 'repeatable' | 'list' }>;
type OneValue = Exclude<AnyField, ListField | GroupFieldConfig>;

const isList = (f: AnyField): f is ListField => f.kind === 'repeatable' || f.kind === 'list';
const inside = (f: AnyField): AnyField[] => (isList(f) ? f.item.fields : f.kind === 'group' ? f.fields : []);

/** The field without `keys`, and with `set` where it has a value. */
function changed<T extends object>(field: T, set: Record<string, unknown>): T {
  const out = { ...field } as Record<string, unknown>;
  for (const [k, v] of Object.entries(set)) {
    if (v === undefined) continue;
    if (v === false) delete out[k];
    else out[k] = v;
  }
  return out as T;
}

const messageOf = (required: true | string | undefined) => (required === undefined ? undefined : { message: required === true ? TEXT.form.required : required });

function sibling(name: string, beside: AnyField[]): { field: string; message: string } {
  const other = beside.find((f) => f.name === name) as ScalarFieldConfig;
  const say = other.kind === 'number' ? TEXT.form.notBelow : TEXT.form.notBefore;
  return { field: name, message: say(other.label) };
}

function withValueRules<T extends OneValue>(field: T, r: FieldRules, beside: AnyField[]): T {
  return changed(field, {
    required: messageOf(r.required),
    minLength: r.minLength,
    maxLength: r.maxLength,
    min: r.min,
    max: r.max,
    pattern: r.pattern === undefined ? undefined : { regex: r.pattern, message: r.message },
    unique: r.unique,
    notBefore: typeof r.notBefore === 'string' ? sibling(r.notBefore, beside) : r.notBefore,
  });
}

/** Where an entry has something in it: a relation by its id, anything else by itself. */
const contents = (fields: AnyField[]) => fields.map((f) => (f.kind === 'ref' ? `${f.name}.id` : f.name));

function withListRules<T extends ListField>(field: T, r: FieldRules): T {
  const least = r.required ? Math.max(1, Number(r.min ?? 1)) : (r.min as number | undefined);
  const minItems: MinItems | undefined = least === undefined ? undefined : {
    path: field.minItems?.path ?? contents(field.item.fields),
    count: least,
    message: typeof r.required === 'string' ? r.required : TEXT.form.atLeast(least),
  };
  const out = changed(field, { maxItems: r.max, uniqueBy: r.uniqueBy, minItems });
  return minItems && out.kind === 'repeatable' ? { ...out, section: { ...out.section, required: true, hint: TEXT.form.leastHint(least!) } } : out;
}

function withGroupRules(field: GroupFieldConfig, r: FieldRules): GroupFieldConfig {
  const { order } = r;
  const after = (name: string) => (order ? order[order.indexOf(name) - 1] : undefined);
  const fields = order === undefined ? field.fields : field.fields.map((f) => changed(f, {
    notBefore: after(f.name) ? sibling(after(f.name)!, field.fields) : false,
  }));
  const required = messageOf(r.required);
  return { ...field, fields, ...(required ? { required, hint: 'Required', collapsed: false } : {}) };
}

function withRule(field: AnyField, path: string[], r: FieldRules, beside: AnyField[]): AnyField {
  if (path.length === 0) {
    if (isList(field)) return withListRules(field, r);
    return field.kind === 'group' ? withGroupRules(field, r) : withValueRules(field, r, beside);
  }
  const fields = inside(field);
  const next = fields.map((f) => (f.name === path[0] ? withRule(f, path.slice(1), r, fields) : f));
  return (isList(field) ? { ...field, item: { ...field.item, fields: next } } : { ...field, fields: next }) as AnyField;
}

/** A form with the rules of its page; a rule is named by the path of its field: `name`, `validFor`, `price.value`. */
export function withRules(form: FormConfig, rules: Record<string, FieldRules> = {}): FormConfig {
  let fields: AnyField[] = form.fields;
  for (const [path, rule] of Object.entries(rules)) {
    const [name, ...rest] = path.split('.');
    fields = fields.map((f) => (f.name === name ? withRule(f, rest, rule, fields) : f));
  }
  return { ...form, fields: fields as FieldConfig[] };
}
