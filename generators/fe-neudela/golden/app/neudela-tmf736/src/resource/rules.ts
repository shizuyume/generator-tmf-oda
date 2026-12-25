import { formatDateRangeLabel } from '../components/list-table/format';
import { TEXT } from '../text';
import { at } from './expr';
import type { ItemFieldConfig, ListLimits, MinItems, ScalarFieldConfig } from './types';
import { hasContent, isFilled } from './values';
import type { Values } from './values';

// What a field accepts besides something of its own kind: the limits of the API (from the generator)
// and the rules of spec/layout.yaml, both part of its config. Plain functions, without a form.

type OneValue = ScalarFieldConfig | Extract<ItemFieldConfig, { kind: 'value' }>;

/** Characters as a database counts them: an emoji is one. */
export const lengthOf = (value: unknown) => [...String(value ?? '').trim()].length;

/** Texts that read the same: letter case and extra spaces do not tell two names apart. */
export const plain = (value: unknown) => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** A label within a sentence: "Name" → "name", "URL" stays. */
export const lowerFirst = (label: string) => (/^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

function isHttpUrl(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// ── one value ──

type Text = Extract<OneValue, { kind: 'text' | 'url' | 'textarea' | 'value' }>;

/** Too long is known while typing; everything else once the user is done. */
export function tooLong(field: Text, value: unknown): string | null {
  const over = field.maxLength === undefined ? 0 : lengthOf(value) - field.maxLength;
  return over > 0 ? TEXT.form.maxLength(field.maxLength!, over) : null;
}

function textProblem(field: Text, value: string): string | null {
  if (field.kind === 'url' && !isHttpUrl(value)) return field.pattern?.message ?? TEXT.form.url;
  if (field.minLength !== undefined && lengthOf(value) < field.minLength) return TEXT.form.minLength(field.minLength);
  if (field.pattern?.regex && !new RegExp(field.pattern.regex, 'u').test(value)) return field.pattern.message;
  return tooLong(field, value);
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

function numberProblem(field: Extract<OneValue, { kind: 'number' }>, value: string, beside: Values): string | null {
  if (!NUMBER.test(value)) return TEXT.form.number;
  const n = Number(value);
  if (field.integer && !Number.isInteger(n)) return TEXT.form.wholeNumber;
  const { min = -Infinity, max = Infinity, notBefore } = field;
  if (n < min || n > max) {
    if (max === Infinity) return TEXT.form.min(String(min));
    return min === -Infinity ? TEXT.form.max(String(max)) : TEXT.form.between(String(min), String(max));
  }
  const other = notBefore && String(beside[notBefore.field] ?? '').trim();
  return other && NUMBER.test(other) && n < Number(other) ? notBefore!.message : null;
}

const twoDigits = (n: number) => String(n).padStart(2, '0');
/** The user's calendar day of a moment, in an order texts sort by: `2026-01-31`. */
const dayOf = (moment: Date) => `${moment.getFullYear()}-${twoDigits(moment.getMonth() + 1)}-${twoDigits(moment.getDate())}`;
const limitDay = (limit: string) => (limit === 'today' ? dayOf(new Date()) : limit);
/** A limit as the user reads it: "today", "Jan 31, 2026". */
const limitText = (limit: string) => (limit === 'today' ? TEXT.form.today : formatDateRangeLabel(new Date(`${limit}T00:00:00`), new Date(`${limit}T00:00:00`)));

function dateProblem(field: Extract<OneValue, { kind: 'date' }>, value: string, beside: Values): string | null {
  const day = dayOf(new Date(value));
  if (field.min && day < limitDay(field.min)) return TEXT.form.earliest(limitText(field.min));
  if (field.max && day > limitDay(field.max)) return TEXT.form.latest(limitText(field.max));
  const other = field.notBefore && beside[field.notBefore.field];
  // the same day is fine: the form picks days, a time of day may come from elsewhere
  return other && day < dayOf(new Date(String(other))) ? field.notBefore!.message : null;
}

function jsonProblem(field: Extract<OneValue, { kind: 'json' }>, value: string): string | null {
  const wanted = field.jsonType === 'array' ? TEXT.form.jsonList : TEXT.form.jsonObject;
  try {
    const parsed: unknown = JSON.parse(value);
    const type = Array.isArray(parsed) ? 'array' : parsed === null ? 'null' : typeof parsed;
    return type === field.jsonType ? null : wanted;
  } catch {
    return wanted;
  }
}

/** What is wrong with a value, in words for the user; null = nothing. `beside` = the values next to it: of the form, its object or its list entry. */
export function problemWith(field: OneValue, value: unknown, beside: Values = {}): string | null {
  const text = String(value ?? '').trim();
  // a checkbox always has an answer, two options to choose from do not
  if (field.kind === 'boolean' && field.control !== 'yes-no') return null;
  if (text === '') return field.required ? (field.required === true ? TEXT.form.required : field.required.message) : null;
  if (field.kind === 'boolean') return null;
  if (field.kind === 'number') return numberProblem(field, text, beside);
  if (field.kind === 'date') return dateProblem(field, text, beside);
  if (field.kind === 'json') return jsonProblem(field, text);
  if (field.kind === 'datetime' || field.kind === 'time') return null;
  return field.kind === 'enum' ? null : textProblem(field, text);
}

// ── a list ──

/** What an entry says at a path, for comparison. A relation is its id; one without (a value in its place) its name. */
function said(entry: unknown, path: string): unknown {
  const value = at(entry, path);
  if (path.endsWith('.id')) return String(value || at(entry, path.replace(/id$/, 'name')) || '');
  if (Array.isArray(value)) return value.map((v) => said({ v }, 'v'));
  if (value && typeof value === 'object') return Object.keys(value).filter((k) => k !== '__source').sort().map((k) => [k, said(value, k)]);
  return typeof value === 'string' ? plain(value) : value ?? '';
}

/** Entries that repeat an earlier one: index → index of the first. */
export function repeats(entries: unknown[], uniqueBy: string[] | undefined): Map<number, number> {
  const out = new Map<number, number>();
  if (!uniqueBy?.length) return out;
  const first = new Map<string, number>();
  entries.forEach((entry, i) => {
    if (!hasContent(said(entry, uniqueBy[0]))) return;
    const key = JSON.stringify(uniqueBy.map((path) => said(entry, path)));
    if (first.has(key)) out.set(i, first.get(key)!);
    else first.set(key, i);
  });
  return out;
}

/** Does a list have the entries it needs? The message if not. */
export function tooFew(minItems: MinItems | undefined, entries: unknown[]): string | null {
  if (!minItems) return null;
  const filled = entries.filter((e) => [minItems.path].flat().some((p) => isFilled(e, p))).length;
  return filled < (minItems.count ?? 1) ? minItems.message : null;
}

/** What else is wrong with a list as a whole. */
export function listProblem({ maxItems, uniqueBy }: ListLimits, entries: unknown[]): string | null {
  if (maxItems !== undefined && entries.length > maxItems) return TEXT.form.atMost(maxItems);
  return repeats(entries, uniqueBy).size ? TEXT.form.repeated : null;
}

// ── editing ──

/**
 * On edit, a field left as it was is not checked: it is not sent, and a rule may be younger than the
 * record. A field compared with another one counts as changed when either is. `opened` = the values
 * the form was opened with, null when creating.
 */
export const leftAlone = (opened: Values | null, values: Values, ...paths: string[]) => !!opened && paths.every((path) => {
  const name = path.split('.')[0];
  return JSON.stringify(opened[name]) === JSON.stringify(values[name]);
});
