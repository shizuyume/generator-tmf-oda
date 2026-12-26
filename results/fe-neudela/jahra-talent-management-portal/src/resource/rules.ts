import { dayOf, fromDay, fromMoment, hourOf, isHour, momentOf, onDay } from '../components/form/moments';
import { formatDateRangeLabel, formatDateTime } from '../components/list-table/format';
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
    if (max === Infinity) return tooLow(String(min));
    return min === -Infinity ? tooHigh(String(max)) : TEXT.form.between(String(min), String(max));
  }
  const other = notBefore && String(beside[notBefore.field] ?? '').trim();
  return other && NUMBER.test(other) && n < Number(other) ? notBefore!.message : null;
}

type Clock = Extract<OneValue, { kind: 'date' | 'datetime' | 'time' }>;

/** A value as a text that sorts by time; '' = there is no whole one. A `date` is compared by its day: a time of day may come from elsewhere. */
function clockOf(kind: Clock['kind'], value: string): string {
  if (kind === 'time') return isHour(value) ? value : '';
  if (kind === 'datetime') return fromMoment(value) ? value : '';
  return fromDay(value) ? value : dayOf(new Date(value));
}

/** The first and the last a limit lets through: a day is a whole one for a point in time. */
function limitsOf(kind: Clock['kind'], limit: string): [first: string, last: string] {
  const now = new Date();
  if (limit === 'now') return kind === 'time' ? [hourOf(now), hourOf(now)] : [momentOf(now), momentOf(now)];
  const text = onDay(limit);
  return kind === 'datetime' && !text.includes('T') ? [`${text}T00:00`, `${text}T23:59`] : [text, text];
}

/** Is a limit a day or an hour, and not a number? */
const isClock = (limit: string) => limit === 'now' || isHour(limit) || !!fromDay(onDay(limit)) || !!fromMoment(onDay(limit));

/** What a value has to be when it is under the first or over the last one allowed. */
export const tooLow = (min: string) => (isClock(min) ? TEXT.form.earliest(limitText(min)) : TEXT.form.min(min));
export const tooHigh = (max: string) => (isClock(max) ? TEXT.form.latest(limitText(max)) : TEXT.form.max(max));

/** A limit as the user reads it: "today", "Jan 31, 2026", "06:00". */
function limitText(limit: string): string {
  if (limit === 'today' || limit === 'now') return TEXT.form[limit];
  if (isHour(limit)) return limit;
  const moment = fromMoment(onDay(limit));
  return moment ? formatDateTime(moment.toISOString()) : formatDateRangeLabel(fromDay(limit), fromDay(limit));
}

function clockProblem({ kind, min, max, notBefore }: Clock, value: string, beside: Values): string | null {
  const at = clockOf(kind, value);
  if (!at) return kind === 'time' ? TEXT.form.hourWanted : value.startsWith('T') ? TEXT.form.dayMissing : TEXT.form.hourMissing;
  if (min && at < limitsOf(kind, min)[0]) return tooLow(min);
  if (max && at > limitsOf(kind, max)[1]) return tooHigh(max);
  const other = notBefore ? String(beside[notBefore.field] ?? '') : '';
  // the same is fine, and so is any hour of the day it is compared with
  return other && at < (kind === 'datetime' && fromDay(other) ? other : clockOf(kind, other)) ? notBefore!.message : null;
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
  if (field.kind === 'date' || field.kind === 'datetime' || field.kind === 'time') return clockProblem(field, text, beside);
  if (field.kind === 'json') return jsonProblem(field, text);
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
