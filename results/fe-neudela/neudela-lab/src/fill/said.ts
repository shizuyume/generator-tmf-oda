import { fromMoment } from '../components/form/moments';
import { LOCALE, formatDateTime, formatTime } from '../components/list-table/format';
import { tooHigh, tooLow } from '../resource/rules';
import { problemText } from '../resource/serverErrors';
import { dayText } from '../resource/summarize';
import { TEXT } from '../text';
import { hasOptions, isEmpty } from './engine';
import type { Answer, Answers, Definition, FormField, FormProblem } from './engine';
import { WORDS } from './text';

// Questions and answers in words: what was answered, what a question accepts, and what is wrong with an answer.

export const isPicture = (type: string) => type.startsWith('image/');

/** What can be answered to the two kinds of questions with two answers. */
export const TWO: Partial<Record<FormField['type'], { value: string; label: string }[]>> = {
  yes_no: [{ value: 'yes', label: TEXT.form.yes }, { value: 'no', label: TEXT.form.no }],
  pass_fail: [{ value: 'pass', label: WORDS.form.pass }, { value: 'fail', label: WORDS.form.fail }],
};

export const optionsOf = (definition: Definition, field: FormField) => TWO[field.type]
  ?? definition.options.filter((o) => o.fieldCode === field.code).map(({ value, label }) => ({ value, label }));

/** The media types a question takes. */
export const acceptedBy = (definition: Definition, { code, type }: FormField): string[] => {
  const own = definition.files.filter((f) => f.fieldCode === code).map((f) => f.mimeType);
  return own.length > 0 || type !== 'photo_upload' ? own : ['image/jpeg', 'image/png'];
};

/** "JPG, PNG, PDF" */
export const kindsSaid = (accept: string[]) => accept.map((type) => type.replace(/^.*\//, '').replace('jpeg', 'jpg').toUpperCase()).join(', ');
export const sizeSaid = (bytes: number) => (bytes >= 1024 * 1024 ? `${numberSaid(String(Math.round((bytes / 1024 / 1024) * 10) / 10))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// ── numbers ──

const POINT = new Intl.NumberFormat(LOCALE).formatToParts(1.5).find((p) => p.type === 'decimal')!.value;

/** `12.5` as it is written in the language of the app: `12,5`. */
export const numberSaid = (value: string) => value.replace('.', POINT);

/**
 * What somebody typed as the answer it means: a comma is a point, and 1.000.000 has no points at all. A text that is
 * no number stays as it is, so that it can be told what is wrong with it.
 */
export function numberMeant(typed: string, whole: boolean): string {
  const text = typed.replace(/\s/g, '');
  if (whole) return /^-?\d{1,3}([.,]\d{3})+$/.test(text) ? text.replace(/[.,]/g, '') : text;
  const marks = text.match(/[.,]/g) ?? [];
  const point = marks.at(-1);
  // the same sign twice groups thousands; of two different ones the last is the point
  if (marks.length > 1 && marks.filter((m) => m === point).length > 1) return text.replace(/[.,]/g, '');
  const at = point ? text.lastIndexOf(point) : -1;
  return at < 0 ? text : `${text.slice(0, at).replace(/[.,]/g, '')}.${text.slice(at + 1)}`;
}

/** Typed to its end: `12.` is 12. */
export const numberDone = (value: string) => value.replace(/^(-?)\./, '$10.').replace(/\.$/, '');

/** The steps of a scale; it goes from 1 to 5 unless the form says otherwise. */
export function scaleOf({ minValue, maxValue }: FormField): { min: number; max: number } {
  return { min: Number(minValue || 1), max: Number(maxValue || 5) };
}

// ── answers ──

/** An answer as somebody reads it; several have a line each. */
export function answerSaid(definition: Definition, field: FormField, value: Answer | null | undefined): string {
  if (isEmpty(value)) return '';
  if (Array.isArray(value) || TWO[field.type] || hasOptions(field.type)) {
    const options = optionsOf(definition, field);
    return [value!].flat().map((v) => options.find((o) => o.value === v)?.label ?? v).join('\n');
  }
  const text = value!;
  switch (field.type) {
    case 'checkbox': return text === 'true' ? TEXT.form.yes : TEXT.form.no;
    case 'rating': return WORDS.form.of(text, String(scaleOf(field).max));
    case 'number': case 'decimal': return [numberSaid(text), field.unit].filter(Boolean).join(' ');
    case 'date': return dayText(text);
    case 'time': case 'date_time': {
      const moment = fromMoment(field.type === 'time' ? `2000-01-01T${text}` : text);
      if (!moment) return text;
      return field.type === 'time' ? formatTime(moment) : formatDateTime(moment.toISOString());
    }
    default: return text;
  }
}

/** What a new form starts with, as its author set it. */
export const startingAnswers = ({ fields }: Definition): Answers => Object.fromEntries(
  fields.filter((f) => !isEmpty(f.defaultValue)).map((f) => [f.code, f.type === 'multi_select' ? f.defaultValue!.split(',') : f.defaultValue!]),
);

// ── limits and problems ──

/** What a question accepts, said before anything goes wrong. A scale and files show it themselves. */
export function limitsSaid({ type, minValue: min, maxValue: max, decimalPlaces }: FormField): string {
  if (type === 'number' || type === 'decimal') {
    const range = min && max ? TEXT.form.between(numberSaid(min), numberSaid(max)) : min && min !== '0' ? TEXT.form.min(numberSaid(min)) : max ? TEXT.form.max(numberSaid(max)) : '';
    return [range, decimalPlaces ? TEXT.form.decimals(decimalPlaces) : ''].filter(Boolean).join(' ');
  }
  if (type === 'date' || type === 'time' || type === 'date_time') return [min && tooLow(min), max && tooHigh(max)].filter(Boolean).join(' ');
  if (type === 'multi_select') {
    if (min && max && min !== max) return WORDS.form.chooseBetween(min, max);
    return min ? TEXT.form.chooseAtLeast(Number(min)) : max ? TEXT.form.chooseAtMost(Number(max)) : '';
  }
  return (type === 'short_text' || type === 'long_text') && min && Number(min) > 1 ? TEXT.form.minLength(Number(min)) : '';
}

/** What is wrong with an answer, for this kind of question. */
export function problemSaid({ type }: FormField, problem: Pick<FormProblem, 'code' | 'params'>): string {
  const { code, params = {} } = problem;
  if (code === 'required') {
    if (type === 'digital_signature') return WORDS.form.sign;
    if (type === 'checkbox') return WORDS.form.tick;
    if (type === 'multi_select') return WORDS.form.chooseSome;
    return TWO[type] || hasOptions(type) || type === 'rating' ? WORDS.form.chooseOne : TEXT.form.required;
  }
  if (type === 'number' && code === 'type') return WORDS.form.whole;
  if (type === 'photo_upload' && code === 'files-min') return WORDS.files.photosAtLeast(Number(params.min));
  if (type === 'photo_upload' && code === 'files-max') return WORDS.files.photosAtMost(Number(params.max));
  if ((type === 'number' || type === 'decimal') && (code === 'min' || code === 'max')) return TEXT.form[code](numberSaid(params[code]));
  return problemText(problem);
}

/** Nothing is wrong with the answer: there is none yet, or not enough of it. */
export const isMissing = ({ code }: Pick<FormProblem, 'code'>) => code === 'required' || code === 'files-min';
