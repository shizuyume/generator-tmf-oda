import type { FormConfig, GroupFieldConfig, MinItems, ScalarFieldConfig, Unique } from '../resource/types';
import { TEXT } from '../text';
import { changeFields, changed, isList } from './fields';
import type { AnyField, ListField, OneValue } from './fields';

// `form.rules` of spec/layout.yaml, written into the fields they are about. Which rule fits which
// field was checked by tools/checkLayout.mjs.

export interface FieldRules {
  /** true, or the message. */
  required?: true | string;
  minLength?: number;
  maxLength?: number;
  /** A number; for a date a day (`2026-01-31`, `today`), for a time an hour (`06:00`, `now`), for a point in time either or both; entries for a list. */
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

const messageOf = (required: true | string | undefined) => (required === undefined ? undefined : { message: required === true ? TEXT.form.required : required });

/** Not before the field `name` next to it, in words that name it. */
export function sibling(name: string, beside: AnyField[]): { field: string; message: string } {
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
    message: typeof r.required === 'string' ? r.required : TEXT.form[field.control ? 'chooseAtLeast' : 'atLeast'](least),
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
  return { ...field, fields, ...(required ? { required, hint: TEXT.form.mandatory, collapsed: false } : {}) };
}

/** A form with the rules of its page; a rule is named by the path of its field. */
export const withRules = (form: FormConfig, rules?: Record<string, FieldRules>): FormConfig => changeFields(form, rules, (field, rule, beside) => {
  if (isList(field)) return withListRules(field, rule);
  return field.kind === 'group' ? withGroupRules(field, rule) : withValueRules(field, rule, beside);
});
