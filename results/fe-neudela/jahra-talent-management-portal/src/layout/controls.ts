import type { Expr } from '../resource/expr';
import type { Choice, ChoiceLook, FormConfig, ItemFieldConfig, OptionsFrom, Rule, ScalarFieldConfig } from '../resource/types';
import { TEXT } from '../text';
import { changeFields, changed, isList } from './fields';
import type { AnyField, OneValue } from './fields';
import { sibling } from './rules';
import type { Scalar } from './types';

// `form.controls` of spec/layout.yaml, written into the fields they are about: how a field looks, what
// it says and what it starts with. Which setting fits which field was checked by tools/checkLayout.mjs.

export interface FieldSettings {
  control?: 'input' | 'textarea' | 'dropdown' | ChoiceLook | 'checkbox' | 'yes-no' | 'date-picker' | 'picker' | 'rating' | 'entries' | 'checkboxes' | 'multi-select';
  label?: string;
  hint?: string;
  placeholder?: string;
  /** What a new record, or a new entry of a list, starts with; for an object by field. */
  default?: Scalar | Record<string, Scalar>;
  /** A text becomes a choice of these; a choice keeps these, in this order. */
  options?: (string | { value: string; label?: string; hint?: string })[];
  /** A text becomes a choice of what is in another list of the form. */
  optionsFrom?: OptionsFrom;
  /** Height of a text area. */
  rows?: number;
  /** An object that stays closed until it is opened. */
  collapsed?: boolean;
}

type Kind<K extends OneValue['kind']> = Extract<ScalarFieldConfig | ItemFieldConfig, { kind: K }>;
type Text = Kind<'text' | 'url'> | Kind<'textarea'> | Kind<'value'>;

const choices = (options: NonNullable<FieldSettings['options']>, known: Choice[] = []): Choice[] => options.map((o) => {
  const { value, label, hint } = typeof o === 'string' ? { value: o } : o as { value: string; label?: string; hint?: string };
  return { value, label: label ?? known.find((k) => k.value === value)?.label ?? value, ...(hint ? { description: hint } : {}) };
});

/** The generated message was written for the old name or control ("Enter a name."). */
const neutral = (required: Rule | undefined) => (required ? { required: { message: TEXT.form.required } } : {});

function asChoice(f: Text, { options = [], optionsFrom }: FieldSettings): Kind<'enum'> {
  return {
    kind: 'enum',
    name: f.name,
    label: f.label ?? TEXT.form.value,
    placeholder: TEXT.form.choose,
    options: choices(options),
    ...(optionsFrom ? { optionsFrom } : {}),
    ...neutral(f.required),
    ...(f.helperText ? { helperText: f.helperText } : {}),
  };
}

/** What a text field and a text area have in common. */
function shared(f: Text) {
  const { name, label = TEXT.form.value, placeholder, required, minLength, maxLength, helperText } = f;
  const pattern = f.pattern?.regex ? { regex: f.pattern.regex, message: f.pattern.message } : undefined;
  return changed({ name, label, placeholder }, { required, minLength, maxLength, helperText, pattern });
}

/** The field as another kind, where its control asks for one. */
function converted(f: OneValue, settings: FieldSettings): OneValue {
  const { control, options, optionsFrom } = settings;
  if (f.kind === 'enum') return options ? { ...f, options: choices(options, f.options) } : f;
  if (f.kind === 'text' || f.kind === 'value') {
    if (options || optionsFrom) return asChoice(f, settings);
    return control === 'textarea' ? { ...shared(f), kind: 'textarea', autoResize: true, minRows: 3, maxRows: 10 } as OneValue : f;
  }
  if (f.kind === 'textarea' && control === 'input') return { ...shared(f), kind: 'text', ariaLabel: f.label } as OneValue;
  return f;
}

function withValueSettings(field: OneValue, s: FieldSettings): OneValue {
  const f = converted(field, s);
  return {
    ...changed(f, {
      ...(['radio', 'radio-cards', 'segmented', 'yes-no', 'rating'].includes(s.control ?? '') ? { control: s.control } : {}),
      label: s.label,
      ...(s.label && 'ariaLabel' in f ? { ariaLabel: f.kind === 'value' ? `${s.label} {n}` : s.label } : {}),
      [f.kind === 'boolean' ? 'description' : 'helperText']: s.hint,
      placeholder: s.placeholder,
      ...(s.rows ? { minRows: s.rows, maxRows: Math.max(s.rows, 10) } : {}),
    }),
    ...(s.label && 'required' in f && typeof f.required === 'object' ? neutral(f.required) : {}),
    // false is an answer here
    ...(s.default === undefined ? {} : { default: s.default }),
  } as OneValue;
}

/** Attribute → what its values are called, where the layout gives the options of its field labels of their own. */
export type ValueLabels = Record<string, Record<string, string>>;

export const valueLabels = (controls: Record<string, FieldSettings> = {}): ValueLabels => Object.fromEntries(Object.entries(controls).flatMap(([path, { options = [] }]) => {
  const labels = options.flatMap((o) => (typeof o === 'object' && o.label ? [[o.value, o.label]] : []));
  return labels.length && !path.includes('.') ? [[path, Object.fromEntries(labels)]] : [];
}));

/** A column or an attribute that shows its values by those names. */
export function withValueLabels<T extends { value?: Expr }>(shown: T, attribute: string, labels: ValueLabels): T {
  const known = shown.value && 'oneOf' in shown.value ? shown.value.labels : {};
  return labels[attribute] ? { ...shown, value: { oneOf: attribute, labels: { ...known, ...labels[attribute] } } } : shown;
}

/** Rules that name another field name it as it is called now. */
const renamed = (fields: AnyField[]): AnyField[] => fields.map((f) => {
  if (isList(f)) return { ...f, item: { ...f.item, fields: renamed(f.item.fields) } } as AnyField;
  if (f.kind === 'group') return { ...f, fields: renamed(f.fields) } as AnyField;
  return 'notBefore' in f && f.notBefore ? { ...f, notBefore: sibling(f.notBefore.field, fields) } : f;
});

/** A form with the settings of its page; each is named by the path of its field. */
export function withControls(form: FormConfig, controls?: Record<string, FieldSettings>): FormConfig {
  const out = changeFields(form, controls, (field, s) => {
    if (isList(field)) {
      const title = s.label ? (field.kind === 'list' ? { title: s.label } : { section: { ...field.section, title: s.label } }) : {};
      return changed({ ...field, ...title }, { helperText: s.hint, control: s.control === 'entries' ? false : s.control });
    }
    if (field.kind === 'group') return { ...changed(field, { label: s.label, helperText: s.hint, default: s.default }), ...(s.collapsed === undefined ? {} : { collapsed: s.collapsed }) };
    return withValueSettings(field, s);
  });
  return Object.values(controls ?? {}).some((s) => s.label) ? { ...out, fields: renamed(out.fields) as FormConfig['fields'] } : out;
}
