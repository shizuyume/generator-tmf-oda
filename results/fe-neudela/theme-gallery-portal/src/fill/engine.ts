// What a form made from records shows, requires and accepts. No React and nothing of the app in here:
// the same rules are in the Go service (platform/forms), and generators/shared/forms/vectors.json is
// what both are tested with. The service decides; here they answer while somebody is still typing.

export type FieldType =
  | 'short_text' | 'long_text' | 'number' | 'decimal' | 'date' | 'time' | 'date_time'
  | 'single_select' | 'multi_select' | 'radio_button' | 'checkbox' | 'yes_no' | 'pass_fail' | 'rating'
  | 'photo_upload' | 'file_attachment' | 'digital_signature'
  | 'instruction' | 'section_header' | 'static_information';

export interface FormSection { code: string; name: string; description?: string }
export interface FormField {
  code: string;
  sectionCode: string;
  type: FieldType;
  label: string;
  content?: string;
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
  minValue?: string;
  maxValue?: string;
  unit?: string;
  decimalPlaces?: number;
  format?: string;
  minFiles?: number;
  maxFiles?: number;
  maxFileSizeKb?: number;
}
export interface FormOption { fieldCode: string; value: string; label: string }
export interface FormFile { fieldCode: string; mimeType: string }
export interface FormRule { code: string; action: 'show' | 'hide' | 'require'; targetFieldCode?: string; targetSectionCode?: string; conjunction?: 'and' | 'or' }
export type Operator =
  | 'equals' | 'not_equals' | 'checked' | 'unchecked' | 'contains' | 'not_contains' | 'less_than' | 'greater_than'
  | 'in_range' | 'out_of_range' | 'before' | 'after' | 'filled' | 'empty';
export interface FormCondition { ruleCode: string; triggerFieldCode: string; operator: Operator; value?: string; valueTo?: string }

export interface Definition {
  sections: FormSection[];
  fields: FormField[];
  options: FormOption[];
  files: FormFile[];
  rules: FormRule[];
  conditions: FormCondition[];
}

export type Answer = string | string[];
export type Answers = Record<string, Answer | null | undefined>;
/** Field → how many files it has. */
export type FileCounts = Record<string, number | undefined>;

/** One thing that is wrong; the words for it are in src/text. */
export interface FormProblem { path: string; code: string; params?: Record<string, string> }

// ── kinds of fields ──

const STATIC = new Set<FieldType>(['instruction', 'section_header', 'static_information']);
const FILES = new Set<FieldType>(['photo_upload', 'file_attachment', 'digital_signature']);
const CHOICES = new Set<FieldType>(['single_select', 'radio_button', 'multi_select']);
const NUMBERS = new Set<FieldType>(['number', 'decimal', 'rating']);
const TIMES = new Set<FieldType>(['date', 'time', 'date_time']);
const FIXED: Partial<Record<FieldType, string[]>> = { yes_no: ['yes', 'no'], pass_fail: ['pass', 'fail'], checkbox: ['true', 'false'] };

export const takesAnswer = (type: FieldType) => !STATIC.has(type);
export const takesFiles = (type: FieldType) => FILES.has(type);
export const hasOptions = (type: FieldType) => CHOICES.has(type);

/** What can be asked of the answer to a field; nothing: it sets off no rule. */
export function operatorsOf(type: FieldType): Operator[] {
  if (type === 'checkbox') return ['checked', 'unchecked'];
  if (type === 'multi_select') return ['contains', 'not_contains', 'filled', 'empty'];
  if (NUMBERS.has(type)) return ['equals', 'not_equals', 'less_than', 'greater_than', 'in_range', 'out_of_range', 'filled', 'empty'];
  if (TIMES.has(type)) return ['before', 'after', 'equals', 'filled', 'empty'];
  if (type === 'short_text' || type === 'long_text') return ['filled', 'empty'];
  if (FILES.has(type) || STATIC.has(type)) return [];
  return ['equals', 'not_equals', 'filled', 'empty'];
}

// ── values ──

export const isEmpty = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && value.length === 0);

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;

function isDay(text: string) {
  const [, y, m, d] = DAY.exec(text) ?? [];
  if (!y) return false;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
}

/** Is it written the way an answer of this type is? */
function wellFormed(type: FieldType, value: unknown): boolean {
  if (type === 'multi_select') return Array.isArray(value) && value.every((v) => typeof v === 'string');
  if (typeof value !== 'string') return false;
  const text = value.trim();
  switch (type) {
    case 'number': return /^-?\d+$/.test(text);
    case 'rating': return /^\d+$/.test(text);
    case 'decimal': return /^-?\d+(\.\d+)?$/.test(text);
    case 'date': return isDay(text);
    case 'time': return HOUR.test(text);
    case 'date_time': return text[10] === 'T' && isDay(text.slice(0, 10)) && HOUR.test(text.slice(11));
    case 'checkbox': return FIXED.checkbox!.includes(text);
    default: return true;
  }
}

/** Below, equal or above; both are well formed. Days and hours are in the order of their letters. */
function order(type: FieldType, a: string, b: string): number {
  if (NUMBERS.has(type)) return Number(a) - Number(b);
  return a.trim() < b.trim() ? -1 : a.trim() > b.trim() ? 1 : 0;
}

const optionsOf = (definition: Definition, field: FormField) => FIXED[field.type] ?? definition.options.filter((o) => o.fieldCode === field.code).map((o) => o.value);

// ── what is on screen ──

/** The fields in the order of the form; those of no section are left out. */
export const inOrder = ({ sections, fields }: Definition) => sections.flatMap((s) => fields.filter((f) => f.sectionCode === s.code));

function holds({ operator, value = '', valueTo = '' }: FormCondition, trigger: FormField | undefined, answers: Answers, shown: ReadonlySet<string>): boolean {
  if (!trigger || !shown.has(trigger.code)) return false; // a hidden one has no answer, not even an empty one
  const answer = answers[trigger.code];
  if (trigger.type === 'checkbox') {
    const ticked = answer === 'true';
    return operator === 'checked' ? ticked : operator === 'unchecked' && !ticked;
  }
  if (isEmpty(answer)) return operator === 'empty';
  if (operator === 'filled') return true;
  if (operator === 'empty' || !wellFormed(trigger.type, answer)) return false;
  if (Array.isArray(answer)) return answer.includes(value) ? operator === 'contains' : operator === 'not_contains';
  const by = (other: string) => order(trigger.type, answer!, other);
  switch (operator) {
    case 'equals': return by(value) === 0;
    case 'not_equals': return by(value) !== 0;
    case 'less_than': case 'before': return by(value) < 0;
    case 'greater_than': case 'after': return by(value) > 0;
    case 'in_range': return by(value) >= 0 && by(valueTo) <= 0;
    case 'out_of_range': return by(value) < 0 || by(valueTo) > 0;
    default: return false;
  }
}

export interface Shown { shown: Set<string>; required: Set<string>; sections: Set<string> }

/** Which fields are there, and which of them have to be answered. A trigger comes before what depends on it. */
export function evaluate(definition: Definition, answers: Answers): Shown {
  const { sections, fields, rules, conditions } = definition;
  const byCode = new Map(fields.map((f) => [f.code, f]));
  const out: Shown = { shown: new Set(), required: new Set(), sections: new Set() };
  const met = (rule: FormRule) => {
    const own = conditions.filter((c) => c.ruleCode === rule.code).map((c) => holds(c, byCode.get(c.triggerFieldCode), answers, out.shown));
    return rule.conjunction === 'or' ? own.some(Boolean) : own.length > 0 && own.every(Boolean);
  };
  const visible = (about: FormRule[]) => {
    const show = about.filter((r) => r.action === 'show');
    return (show.length === 0 || show.some(met)) && !about.some((r) => r.action === 'hide' && met(r));
  };
  for (const s of sections) {
    if (!visible(rules.filter((r) => r.targetSectionCode === s.code))) continue;
    out.sections.add(s.code);
    for (const f of fields.filter((x) => x.sectionCode === s.code)) {
      const about = rules.filter((r) => r.targetFieldCode === f.code);
      if (!visible(about)) continue;
      out.shown.add(f.code);
      if (takesAnswer(f.type) && (f.required || about.some((r) => r.action === 'require' && met(r)))) out.required.add(f.code);
    }
  }
  return out;
}

// ── answers ──

type Problem = { code: string; params?: Record<string, string> } | null;
const wrong = (code: string, params?: Record<string, unknown>): Problem => ({ code, ...(params ? { params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) } : {}) });

const lengthOf = (text: string) => [...text].length;

/** A format this browser cannot read is for the service to check: the form has to open all the same. */
function fits(format: string, text: string): boolean {
  try {
    return new RegExp(`^(?:${format})$`, 'u').test(text);
  } catch {
    return true;
  }
}

/** The scale of a rating is 1 to 5 unless it says otherwise. */
const limitsOf = ({ type, minValue, maxValue }: FormField) => (type === 'rating' ? { min: minValue || '1', max: maxValue || '5' } : { min: minValue || undefined, max: maxValue || undefined });

/** What is wrong with an answer that is there. */
function problemWith(definition: Definition, field: FormField, value: Answer): Problem {
  const { type, decimalPlaces, format } = field;
  if (!wellFormed(type, value)) return wrong('type', { type });
  const { min, max } = limitsOf(field);
  if (FIXED[type] || CHOICES.has(type)) {
    const chosen = new Set([value].flat());
    const options = optionsOf(definition, field);
    if ([...chosen].some((v) => !options.includes(v))) return wrong('option');
    if (type !== 'multi_select') return null;
    if (min !== undefined && chosen.size < Number(min)) return wrong('choices-min', { min });
    return max !== undefined && chosen.size > Number(max) ? wrong('choices-max', { max }) : null;
  }
  const text = value as string;
  if (type === 'short_text' || type === 'long_text') {
    if (min !== undefined && lengthOf(text.trim()) < Number(min)) return wrong('min-length', { min });
    if (max !== undefined && lengthOf(text.trim()) > Number(max)) return wrong('max-length', { max });
    return format && type === 'short_text' && !fits(format, text.trim()) ? wrong('format') : null;
  }
  if (min !== undefined && order(type, text, min) < 0) return wrong('min', { min });
  if (max !== undefined && order(type, text, max) > 0) return wrong('max', { max });
  if (type === 'decimal' && decimalPlaces !== undefined && (text.trim().split('.')[1] ?? '').length > decimalPlaces) return wrong('decimals', { max: decimalPlaces });
  return null;
}

/** How many files a field needs, if any. */
export const filesNeeded = (field: FormField, required: boolean) => (required ? Math.max(field.minFiles ?? 1, 1) : field.minFiles ?? 0);

/** What is wrong with one field that is on screen. */
export function fieldProblem(definition: Definition, field: FormField, value: Answer | null | undefined, files: number, required: boolean): Problem {
  if (!takesAnswer(field.type)) return null;
  if (field.type === 'digital_signature') return required && files === 0 ? wrong('required') : null;
  if (FILES.has(field.type)) {
    const min = filesNeeded(field, required);
    if ((required || files > 0) && files < min) return wrong('files-min', { min });
    return field.maxFiles && files > field.maxFiles ? wrong('files-max', { max: field.maxFiles }) : null;
  }
  if (isEmpty(value) || (field.type === 'checkbox' && value === 'false')) return required ? wrong('required') : null;
  return problemWith(definition, field, value!);
}

/** Everything that keeps the form from being sent, in the order of the form. */
export function checkAnswers(definition: Definition, answers: Answers, files: FileCounts): FormProblem[] {
  const { shown, required } = evaluate(definition, answers);
  return inOrder(definition).filter((f) => shown.has(f.code)).flatMap((f) => {
    const problem = fieldProblem(definition, f, answers[f.code], files[f.code] ?? 0, required.has(f.code));
    return problem ? [{ path: f.code, ...problem }] : [];
  });
}

export function progressOf(definition: Definition, answers: Answers, files: FileCounts) {
  const { shown } = evaluate(definition, answers);
  const asked = inOrder(definition).filter((f) => shown.has(f.code) && takesAnswer(f.type));
  return { done: asked.filter((f) => (FILES.has(f.type) ? (files[f.code] ?? 0) > 0 : !isEmpty(answers[f.code]))).length, total: asked.length };
}

// ── the definition ──

/** The service keeps no entry without its texts: this stands in for the words nobody has written yet (src/builder). */
export const NO_WORDS = '…';
const isUnsaid = (text: string) => isEmpty(text) || !text.replaceAll(NO_WORDS, '').trim();

const twice = (list: string[]) => new Set(list).size !== list.length;
const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
/** The service knows no looking ahead or behind and no references back. */
const isPattern = (text: string) => {
  try {
    return !!new RegExp(`^(?:${text})$`, 'u') && !/\(\?<?[=!]|\\[1-9]/.test(text);
  } catch {
    return false;
  }
};

function checkField(definition: Definition, f: FormField, i: number): string | null {
  const { sections, fields, options, files } = definition;
  const { type } = f;
  // the service keeps one answer for a code, and tells neither case nor spaces apart; in the address of a photo it is one part
  if (isEmpty(f.code) || f.code.includes('/') || fields.findIndex((x) => plain(x.code) === plain(f.code)) !== i || !sections.some((s) => s.code === f.sectionCode)) return 'VP-00';
  if (isUnsaid(f.label) || ((type === 'instruction' || type === 'static_information') && isEmpty(f.content))) return 'VP-04';
  const own = options.filter((o) => o.fieldCode === f.code);
  if (CHOICES.has(type) && (own.length < 2 || own.some((o) => isEmpty(o.value) || isUnsaid(o.label)) || twice(own.map((o) => o.value)) || twice(own.map((o) => plain(o.label))))) return 'VP-05';
  const { min, max } = limitsOf(f);
  // the limits of a text or of several choices are numbers of characters and of choices
  const limit: FieldType = NUMBERS.has(type) || TIMES.has(type) ? type : 'rating';
  if (!FILES.has(type) && !STATIC.has(type)) {
    if ([min, max].some((v) => v !== undefined && !wellFormed(limit, v)) || (min !== undefined && max !== undefined && order(limit, min, max) > 0)) return 'VP-06';
    if (!isEmpty(f.format) && !isPattern(f.format!)) return 'VP-06';
    if (!isEmpty(f.defaultValue) && problemWith(definition, f, type === 'multi_select' ? f.defaultValue!.split(',') : f.defaultValue!)) return 'VP-06';
  }
  if (type === 'photo_upload' || type === 'file_attachment') {
    const { minFiles, maxFiles } = f;
    if (!files.some((x) => x.fieldCode === f.code) || (minFiles !== undefined && maxFiles !== undefined && minFiles > maxFiles) || (f.required && minFiles === 0)) return 'VP-07';
  }
  return null;
}

function checkRule(definition: Definition, rule: FormRule, place: Map<string, number>): string | null {
  const { sections, fields, conditions } = definition;
  const target = fields.find((f) => f.code === rule.targetFieldCode);
  const section = sections.find((s) => s.code === rule.targetSectionCode);
  if (!target === !section) return 'VP-08'; // one of them, not both and not neither
  if (rule.action === 'require' && !(target && takesAnswer(target.type))) return 'VP-08';
  const own = conditions.filter((c) => c.ruleCode === rule.code);
  if (own.length === 0) return 'VP-08';
  const known = new Map(fields.map((f) => [f.code, f]));
  for (const { triggerFieldCode, operator, value, valueTo } of own) {
    const trigger = known.get(triggerFieldCode);
    if (!trigger || !operatorsOf(trigger.type).includes(operator)) return 'VP-08';
    if (['checked', 'unchecked', 'filled', 'empty'].includes(operator)) continue;
    const range = operator === 'in_range' || operator === 'out_of_range';
    const values = range ? [value, valueTo] : [value];
    if (values.some((v) => isEmpty(v))) return 'VP-08';
    if (FIXED[trigger.type] || CHOICES.has(trigger.type)) {
      if (!optionsOf(definition, trigger).includes(value!)) return 'VP-08';
    } else if (values.some((v) => !wellFormed(trigger.type, v)) || (range && order(trigger.type, value!, valueTo!) > 0)) return 'VP-08';
  }
  const at = target ? place.get(target.code) : Math.min(...fields.filter((f) => f.sectionCode === section!.code).map((f) => place.get(f.code) ?? Infinity));
  return own.some((c) => !((place.get(c.triggerFieldCode) ?? Infinity) < at!)) ? 'VP-09' : null;
}

/** What keeps a definition from being published; `attributes` = those of its record that have to be filled in. */
export function checkDefinition(definition: Definition, attributes: Record<string, unknown> = {}): FormProblem[] {
  const { sections, fields, rules } = definition;
  const place = new Map(inOrder(definition).map((f, i) => [f.code, i]));
  const found: [string, string | null | false][] = [
    ...Object.entries(attributes).map(([name, value]): [string, string | false] => [name, isEmpty(value) && 'VP-01']),
    ['', (sections.length === 0 || !fields.some((f) => takesAnswer(f.type))) && 'VP-02'],
    ...sections.map((s, i): [string, string | false] => [`section.${s.code}`, isEmpty(s.code) || sections.findIndex((x) => x.code === s.code) !== i ? 'VP-00' : (isUnsaid(s.name) || !fields.some((f) => f.sectionCode === s.code)) && 'VP-03']),
    ...fields.map((f, i): [string, string | null] => [`field.${f.code}`, checkField(definition, f, i)]),
    ...rules.map((r): [string, string | null] => [`rule.${r.code}`, checkRule(definition, r, place)]),
  ];
  return found.flatMap(([path, code]) => (code ? [{ path, code }] : []));
}
