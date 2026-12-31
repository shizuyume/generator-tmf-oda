import { LOCALE, formatDateTime, formatNumber } from '../components/list-table/format';
import { joinOf, known, stepOf } from './kinds';
import type { Exit, Kinds } from './kinds';
import { isBuiltIn } from './graph';
import type { Arrangement, Way } from './arrange';
import { aboutOf, actionOf, calledAt, eventOf, fieldAt, queryOf, resourceOf } from './sources';
import type { Here } from './sources';
import { WORDS, high, low } from './text';
import { ATTENTION, OPERATORS, START, UNDO } from './types';
import type { Compare, Each, Field, From, Inputs, Money, Operator, Problem, Quantity, Side, Start, Step, Value, When, Who } from './types';

// A flow in words: on the lines and cards of the picture, in the list, in the summary, and where two versions are
// compared. It is always the same sentence for the same thing, and all of them follow from the flow itself.

/** What a sentence is about; `kinds` for steps only the service knows. */
export interface Ctx extends Here { kinds: Kinds; currency: string }
export const at = (ctx: Ctx, step: string, more: Partial<Here> = {}): Ctx => ({ ...ctx, rows: undefined, event: undefined, ...more, step });

// ── values ──

export const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function moneyWords({ value, unit }: Money): string {
  try {
    return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: unit, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${formatNumber(value)} ${unit}`.trim(); // not a currency code
  }
}

export function spanWords(span: string | undefined): string {
  const [, n, unit] = /^(\d+)([mhdw])$/.exec(span ?? '') ?? [];
  return n ? WORDS.span(Number(n), unit as 'm' | 'h' | 'd' | 'w') : span ?? WORDS.unset;
}

/** `P1DT2H` → `1 hari 2 jam`; '' for no time at all. */
export function lengthWords(iso: string | undefined): string {
  const [, d, h, m] = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:[\d.]+S)?)?$/.exec(iso ?? '') ?? [];
  return ([[d, 'd'], [h, 'h'], [m, 'm']] as const).filter(([n]) => Number(n) > 0).map(([n, unit]) => WORDS.span(Number(n), unit)).join(' ');
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayWords = (day: string) => new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

/** A value as it is, for somebody to read. */
export function shown(value: unknown, field?: Pick<Field, 'type' | 'options'>): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) return WORDS.list(value.map((v) => shown(v, field)));
  if (isObject(value)) {
    if ('unit' in value) return moneyWords(value as Money);
    if ('units' in value) return `${formatNumber((value as Quantity).amount)} ${value.units}`;
    if ('startDateTime' in value || 'endDateTime' in value) return [value.startDateTime, value.endDateTime].map((v) => (v ? formatDateTime(v) : '…')).join(' – ');
    if ('title' in value) return String(value.title);
    return String(value.name ?? value.id ?? '');
  }
  if (typeof value === 'boolean') return value ? WORDS.yes : WORDS.no;
  const option = field?.options?.find((o) => String(o.value) === String(value));
  if (option) return option.title;
  if (typeof value === 'number') return formatNumber(value);
  if (field?.type === 'date' || field?.type === 'datetime') return DAY.test(value as string) ? dayWords(value as string) : formatDateTime(value as string);
  return String(value);
}

/** Data somewhere in the flow, by its name in a sentence: `nilai pesanan`. */
export function fromWords(ctx: Here, from: From): string {
  const called = calledAt(ctx, from.from, from.take);
  let words = called ? low(called.name) : WORDS.unset;
  if (from.plus) words = WORDS.later(words, spanWords(from.plus));
  if (from.minus) words = WORDS.earlier(words, spanWords(from.minus));
  return from.or === undefined ? words : `${words}${WORDS.unless(shown(from.or))}`;
}

/** A sentence with data in it: the names of the data in brackets, or what they are of an example. */
export function textWords(ctx: Here, text: string, put: (path: string, name: string) => string = (_, name) => `[${name}]`): string {
  return text.replace(/\{([^{}]+)\}/g, (all, path: string) => {
    const called = calledAt(ctx, path);
    return called ? put(path, called.name) : all;
  });
}

export const isFrom = (v: unknown): v is From => isObject(v) && 'from' in v;
export const isEach = (v: unknown): v is Each => isObject(v) && 'each' in v;
export const isText = (v: unknown): v is { text: string } => isObject(v) && 'text' in v && Object.keys(v).length === 1;
export const isFixed = (v: unknown): v is { value: any } => isObject(v) && 'value' in v && Object.keys(v).length === 1;

/** Whatever an input is filled with, in a few words. */
export function valueWords(ctx: Here, value: Value | Inputs | undefined, field?: Field): string {
  if (value === undefined || value === '') return WORDS.unset;
  if (isFrom(value)) return fromWords(ctx, value);
  if (isText(value)) return `“${textWords(ctx, value.text)}”`;
  if (isFixed(value)) return shown(value.value, field);
  if (isEach(value)) return `${low(WORDS.sub.each(fieldAt(ctx, value.each)?.field.title ?? WORDS.unset))}`;
  if (isObject(value)) return WORDS.list(Object.entries(value).map(([name, v]) => `${low(field?.of?.[name]?.title ?? name)} ${valueWords(ctx, v as Value, field?.of?.[name])}`));
  return typeof value === 'string' && !field?.options && field?.type !== 'date' && field?.type !== 'datetime' ? `“${value}”` : shown(value, field);
}

// ── conditions ──

export const operatorOf = (c: Compare): Operator => OPERATORS.find((o) => o in c) ?? 'is';

/** What is compared with what, as one clause: `nilai pesanan paling sedikit Rp 10.000.000`. */
export function whenWords(ctx: Here, when: When | undefined, inner = false): string {
  if (!when) return WORDS.unset;
  if ('all' in when || 'any' in when) {
    const parts = 'all' in when ? when.all : when.any;
    if (parts.length === 0) return WORDS.unset;
    const words = parts.map((c) => whenWords(ctx, c, parts.length > 1));
    const joined = 'all' in when ? WORDS.list(words) : WORDS.either(words);
    return inner && parts.length > 1 ? `(${joined})` : joined;
  }
  if ('where' in when) {
    const [how, path] = 'some' in when ? ['some' as const, when.some] : 'every' in when ? ['every' as const, when.every] : ['none' as const, when.none];
    const rows = calledAt(ctx, path);
    return WORDS[how](rows ? low(rows.name) : WORDS.unset, whenWords({ ...ctx, rows: path }, when.where, true));
  }
  const found = fieldAt(ctx, when.field);
  const called = calledAt(ctx, when.field, when.take);
  const what = called ? low(called.name) : WORDS.unset;
  const operator = operatorOf(when);
  const T = WORDS.sign;
  const field = when.take === 'count' ? undefined : found?.field;
  if (operator === 'filled') return `${what} ${when.filled ? T.filled : T.empty}`;
  if (field?.type === 'boolean' && (operator === 'is' || operator === 'isNot') && typeof when[operator] === 'boolean') return `${what} ${(operator === 'is') === when[operator] ? T.yes : T.no}`;
  const side = (s: Side | undefined) => (isFrom(s) ? fromWords(ctx, s) : s === undefined || s === '' ? WORDS.unset : shown(isFixed(s) ? s.value : s, field));
  if (operator === 'in' || operator === 'notIn') return `${what} ${T[operator]} ${WORDS.either(when[operator]!.map(side))}`;
  if (operator === 'between') return `${what} ${T.between} ${WORDS.list(when.between!.map(side))}`;
  return `${what} ${T[operator]} ${side(when[operator] as Side)}`;
}

/** The names of what a condition looks at. */
export function lookedAt(ctx: Here, when: When | undefined): string[] {
  if (!when) return [];
  if ('all' in when || 'any' in when) return ('all' in when ? when.all : when.any).flatMap((c) => lookedAt(ctx, c));
  if ('where' in when) return lookedAt(ctx, { field: 'some' in when ? when.some : 'every' in when ? when.every : when.none, filled: true });
  const called = calledAt(ctx, when.field, when.take);
  return called ? [low(called.name)] : [];
}
const unique = (all: string[]) => [...new Set(all)];

// ── people ──

export function whoWords(ctx: Here, who: Who | undefined): string {
  if (!who) return WORDS.unset;
  if ('any' in who) return WORDS.either(who.any.map((w) => whoWords(ctx, w)));
  if ('role' in who) return ctx.catalog?.roles.find((r) => r.id === who.role)?.title ?? who.role;
  if (isFrom(who.person)) return fromWords(ctx, who.person);
  return shown(isFixed(who.person) ? who.person.value : who.person);
}

// ── steps ──

export const titleOf = (step: Step | undefined): string => step?.title?.trim() || (step ? kindTitle(step) : WORDS.out.gone);
const kindTitle = (step: Step) => WORDS.kinds[known(step.type) ? step.type : 'other'].title;

/** Where a way leads, in the words of its end. */
export function targetWords(ctx: Here, to: string | undefined): string {
  if (!to) return WORDS.out.open;
  if (to === UNDO) return WORDS.out.undo;
  if (to === ATTENTION) return WORDS.out.attention;
  return titleOf(ctx.graph.steps.get(to));
}

/** One way out of a step. */
export function exitWords(ctx: Here, id: string, exit: Exit): string {
  const T = WORDS.out;
  const [part, key] = exit.at;
  if (id === START) {
    if (part === 'stop') return ctx.graph.document.stop?.[Number(key)]?.title ?? eventOf(ctx.catalog, ctx.graph.document.stop?.[Number(key)]?.event)?.title ?? T.stopped;
    return part === 'defaults' ? (key === 'refused' ? T.refusedAnywhere : T.failedAnywhere) : '';
  }
  const step = ctx.graph.steps.get(id)!;
  switch (part) {
    case 'refused': return key === 'other' ? T.other : actionOf(ctx.catalog, step.action)?.refusals.find((r) => r.code === key)?.title ?? T.refused;
    case 'failed': return T.failed;
    case 'none': return T.none;
    case 'stopped': return T.stopped;
    case 'overdue': return T.overdue(step.due && spanWords(step.due));
    case 'otherwise': return step.otherwise?.title || T.otherwise;
    case 'branches': return step.branches?.[Number(key)]?.title || (step.type === 'parallel' ? WORDS.part(Number(key) + 1) : WORDS.way(Number(key) + 1));
    case 'outcomes': return step.outcomes?.[Number(key)]?.title || (step.outcomes?.[Number(key)]?.id ?? '');
    case 'do': return T.each(step.rows ? fieldAt(ctx, step.rows)?.field.title ?? WORDS.unset : WORDS.unset);
    default: return 'exits' in (step as object) ? '' : kindExit(ctx as Ctx, step, exit);
  }
}
const kindExit = (ctx: Ctx, step: Step, exit: Exit) => ctx.kinds?.get(step.type)?.exits?.find((e) => e.at === exit.at.join('.'))?.title ?? '';

/** All ways that lead to the same place, on one line of the picture. */
export function wayWords(ctx: Here, id: string, way: Pick<Way, 'exits' | 'told'>): string {
  const T = WORDS.out;
  const words = way.exits.map((e) => exitWords(ctx, id, e)).filter(Boolean);
  const type = ctx.graph.steps.get(id)?.type;
  if (words.length > 1 && way.exits.length === ctx.graph.exits.get(id)!.length) return type === 'approval' ? T.anyAnswer : type === 'decision' || type === 'parallel' ? T.anyWay : T.anyhow;
  // why an action was refused takes a whole sentence, so there is only room for one
  const most = type === 'action' ? 1 : 2;
  return words.length > most ? T.more(words.slice(0, most).join(', '), words.length - most) : words.map((w, i) => (i ? low(w) : w)).join(` ${WORDS.or} `);
}

/** The most telling input of an action: what it is done for, how much it is, or what it says. */
function detail(ctx: Here, step: Step): { kind: 'each' | 'worth' | 'with' | 'this'; name: string; value: string } | undefined {
  const inputs = Object.entries(step.input ?? {});
  const fields = actionOf(ctx.catalog, step.action)?.input ?? {};
  const each = inputs.find(([, v]) => isEach(v));
  if (each) return { kind: 'each', name: '', value: fieldAt(ctx, (each[1] as Each).each)?.field.title ?? WORDS.unset };
  const money = inputs.find(([name, v]) => fields[name]?.type === 'money' && v !== undefined);
  if (money) return { kind: 'worth', name: fields[money[0]].title, value: valueWords(ctx, money[1], fields[money[0]]) };
  const said = inputs.find(([name, v]) => typeof v === 'string' && v && fields[name]?.type === 'text');
  if (said) return { kind: 'with', name: fields[said[0]].title, value: String(said[1]) };
  const [name, record] = inputs.find(([n, v]) => isFrom(v) && ['reference', 'record'].includes(fields[n]?.type)) ?? [];
  const called = isFrom(record) ? calledAt(ctx, record.from) : undefined;
  return called ? { kind: 'this', name: fields[name!].title, value: called.name } : undefined;
}

export const scheduleWords = ({ every, on = [], at: hour }: NonNullable<Start['schedule']>) => (every === 'day' ? WORDS.sub.day(hour)
  : every === 'week' ? WORDS.sub.week(WORDS.list(on.map((d) => WORDS.days[d as keyof typeof WORDS.days] ?? String(d))), hour) : WORDS.sub.month(WORDS.list(on.map(String)), hour));

/** What starts the flow: on its card. */
export function startWords(ctx: Here): { title: string; sub: string } {
  const { event, manual, schedule, when } = ctx.graph.document.start ?? {};
  const here = { ...ctx, step: START };
  const said = rule(here, when);
  // without the catalog a rule cannot be told: then it is not said either, nor that there is none
  const only = said && (ctx.catalog ? WORDS.sub.only(said) : '');
  if (event) return { title: eventOf(ctx.catalog, event)?.title ?? WORDS.data.start, sub: only ?? WORDS.sub.event };
  if (schedule) return { title: WORDS.kinds.wait.title, sub: scheduleWords(schedule) };
  if (manual) return { title: WORDS.sub.manual, sub: only ?? ((manual.ask ?? []).map((a) => a.title ?? a.name).join(', ') || WORDS.sub.event) };
  return { title: WORDS.data.start, sub: WORDS.sub.nothing };
}

export const stopWords = (ctx: Here): string | undefined => {
  const all = (ctx.graph.document.stop ?? []).map((s) => s.title ?? eventOf(ctx.catalog, s.event)?.title ?? '').filter(Boolean);
  return all.length ? WORDS.sub.stopsWhen(WORDS.either(all.map((t, i) => (i ? low(t) : t)))) : undefined;
};

/** What a step does, in a few words below its name. */
export function subWords(ctx: Ctx, step: Step): string {
  const here = at(ctx, step.id);
  const T = WORDS.sub;
  // whoever may not read the catalog is not told that something is not chosen: only what kind of step it is
  if (!ctx.catalog && ['action', 'find', 'decision', 'approval', 'waitEvent', 'each', 'flow'].includes(step.type)) return T.who(WORDS.kinds[step.type as 'action'].title, step.due && spanWords(step.due));
  switch (step.type) {
    case 'action': {
      const action = actionOf(ctx.catalog, step.action);
      const d = detail(here, step);
      if (!step.action) return T.choose;
      if (!d) return action?.title ?? WORDS.kinds.action.title; // never the name a program has for it
      return d.kind === 'each' ? T.each(d.value) : d.kind === 'with' ? `${d.name}: ${d.value}` : d.kind === 'worth' ? `${d.name}: ${d.value}` : d.value;
    }
    case 'find': {
      const about = step.find && resourceOf(ctx.catalog, aboutOf(step.find));
      const by = Object.keys(step.where ?? {}).map((k) => (k === 'id' ? '' : (about || undefined)?.fields[k]?.title ?? k)).filter(Boolean);
      return about ? `${about.title}${by.length ? `, ${low(T.by(low(WORDS.list(by))))}` : ''}` : T.choose;
    }
    case 'decision': {
      const fields = unique((step.branches ?? []).flatMap((b) => lookedAt(here, b.when)));
      return fields.length ? T.by(WORDS.list(fields)) : T.noRule;
    }
    case 'approval': return step.who ? T.who(whoWords(here, step.who), step.due && spanWords(step.due)) : T.nobody;
    case 'wait': return step.for ? T.span(spanWords(step.for)) : step.until ? T.until(fromWords(here, step.until)) : T.noSpan;
    case 'waitEvent': return step.event ? T.event2(eventOf(ctx.catalog, step.event)?.title ?? WORDS.kinds.waitEvent.title, step.due && spanWords(step.due)) : T.noEvent;
    case 'parallel': return T.ways(step.branches?.length ?? 0);
    case 'each': {
      const rows = step.rows && fieldAt(here, step.rows)?.field.title;
      return rows ? (step.atOnce && step.atOnce > 1 ? T.atOnce(rows, step.atOnce) : rows) : T.choose;
    }
    case 'flow': return ctx.catalog?.flows.find((f) => f.id === step.flow)?.title ?? step.flow ?? T.choose;
    case 'undo': return T.undo;
    case 'end': return step.as === 'stopped' ? T.stopped : T.completed;
    default: return ctx.kinds.get(step.type)?.title ?? WORDS.kinds.other.title;
  }
}

/** The name of a lucide icon for a step. */
export function iconOf(ctx: Here & { kinds?: Kinds }, step: Step): string {
  if (step.type === 'action') return actionOf(ctx.catalog, step.action)?.icon ?? (actionOf(ctx.catalog, step.action)?.kind === 'create' ? 'FilePlus2' : 'SquarePen');
  if (step.type === 'end') return step.as === 'stopped' ? 'CircleSlash' : 'Flag';
  return ICON_OF[step.type] ?? ctx.kinds?.get(step.type)?.icon ?? 'CircleHelp';
}
export const ICON_OF: Record<string, string> = { find: 'Search', decision: 'Split', approval: 'UserCheck', wait: 'Hourglass', waitEvent: 'Zap', parallel: 'Workflow', each: 'ListChecks', flow: 'CornerDownRight', undo: 'Undo2', end: 'Flag', action: 'SquarePen' };

// ── the whole flow ──

/** Part of a sentence; `b` is what stands out in it. */
export type Bit = string | { b: string };
export interface Told {
  step: string;
  says: Bit[];
  ways: ToldWay[];
}
export interface ToldWay {
  when: string;
  steps: Told[];
  /** How it ends; absent = it comes back to where it began. */
  then?: string;
  /** The step it goes on with. */
  to?: string;
}
export interface Story extends Omit<ToldWay, 'when'> { intro: string; stops: { when: string; then: string }[] }

export const plainOf = (says: Bit[]): string => says.map((b) => (typeof b === 'string' ? b : b.b)).join('');

function sentence(ctx: Ctx, step: Step): Bit[] {
  const here = at(ctx, step.id);
  const T = WORDS.story;
  const title = { b: titleOf(step) };
  switch (step.type) {
    case 'action': {
      const d = detail(here, step);
      const more = !d ? '' : d.kind === 'each' ? ` ${T.each(d.value)}` : d.kind === 'worth' ? ` ${T.worth(d.value)}` : d.kind === 'with' ? ` ${T.with(low(d.name), d.value)}` : '';
      return [title, `${more}.`];
    }
    case 'decision': {
      const fields = unique((step.branches ?? []).flatMap((b) => lookedAt(here, b.when)));
      return fields.length ? [T.check(WORDS.list(fields))] : [title, `: ${low(WORDS.sub.noRule)}.`];
    }
    case 'approval': {
      if (!step.who) return [title, `: ${low(WORDS.sub.nobody)}.`];
      const one = (step.outcomes?.length ?? 0) < 2;
      const words = (one ? T.task : T.ask)(whoWords(here, step.who), step.due && spanWords(step.due));
      return one ? [title, `: ${low(words)}.`] : [words, '.'];
    }
    case 'wait': return [step.for ? T.wait(spanWords(step.for)) : step.until ? T.until(fromWords(here, step.until)) : `${WORDS.sub.noSpan}.`];
    case 'waitEvent': return step.event ? [T.waitEvent(low(eventOf(ctx.catalog, step.event)?.title ?? step.event), rule({ ...here, event: step.event }, step.when), step.due && spanWords(step.due))] : [`${WORDS.sub.noEvent}.`];
    case 'parallel': return [T.together];
    case 'each': return [T.lines(step.rows ? fieldAt(here, step.rows)?.field.title ?? WORDS.unset : WORDS.unset)];
    case 'flow': return [T.flow(ctx.catalog?.flows.find((f) => f.id === step.flow)?.title ?? step.flow ?? WORDS.unset)];
    case 'undo': return [T.undo];
    default: return [title, '.'];
  }
}

/** A condition as a part of a sentence, when there is one. */
const rule = (ctx: Here, when: When | undefined) => { const words = whenWords(ctx, when); return words === WORDS.unset ? undefined : words; };

/** When a way is taken, as the beginning of a sentence. */
export function ifWords(ctx: Ctx, step: Step, way: Way): string {
  const here = at(ctx, step.id);
  const T = WORDS.story;
  if (step.type === 'parallel') return T.way(wayWords(here, step.id, way));
  if (step.type === 'decision') {
    return T.if(WORDS.either(way.exits.map((e) => (e.at[0] === 'otherwise' ? low(exitWords(here, step.id, e)) : whenWords(here, step.branches?.[Number(e.at[1])]?.when, way.exits.length > 1)))));
  }
  const [answers, rest] = [way.exits.filter((e) => e.at[0] === 'outcomes'), way.exits.filter((e) => e.at[0] !== 'outcomes')];
  const words = [...(answers.length ? [T.answered(WORDS.either(answers.map((e) => `“${exitWords(here, step.id, e)}”`)))] : []), ...rest.map((e) => T.happens(exitWords(here, step.id, e)))];
  return T.if(WORDS.either(words));
}

/** The flow in sentences, in the order of the picture: `p` says what hangs under what. */
export function story(ctx: Ctx, p: Arrangement): Story {
  const { steps, document: d } = ctx.graph;
  const T = WORDS.story;

  const ending = (way: Way): Pick<ToldWay, 'then' | 'to'> => {
    const place = p.places.get(way.to)!;
    if (place.kind === 'open') return { then: T.then.open };
    if (place.kind === 'again') return { then: T.then.back(titleOf(steps.get(way.target!))), to: way.target };
    if (place.kind === 'end') {
      if (way.target === UNDO) return { then: T.then.undo };
      if (way.target === ATTENTION) return { then: T.then.attention };
      const end = steps.get(way.target!);
      return end ? { then: end.as === 'stopped' ? T.then.stopped(titleOf(end)) : T.then.done, to: end.id } : { then: WORDS.out.gone };
    }
    return { then: T.then.goOn(titleOf(steps.get(way.target!))), to: way.target };
  };

  /** From a step on, until it ends or comes to where other ways are told. `meet` = where it has to come back to. */
  const chain = (from: string, way: Way, meet?: string): Omit<ToldWay, 'when'> => {
    const told: Told[] = [];
    let [last, now] = [from, way];
    for (;;) {
      if (now.to === meet) return { steps: told };
      const step = steps.get(now.to);
      if (p.places.get(now.to)!.kind !== 'step' || !step || p.owner.get(now.to) !== last) return { steps: told, ...ending(now) };
      const ways = p.ways.get(step.id)!;
      const join = joinOf(step);
      const own = join === undefined ? undefined : p.trunks.find((t) => t.joins.includes(step.id))?.to;
      const parts = own === undefined ? ways.filter((w) => !w.main) : ways;
      told.push({ step: step.id, says: sentence(ctx, step), ways: parts.filter((w) => own === undefined || w.to !== own || step.type === 'parallel').map((w) => ({ when: step.type === 'each' ? '' : ifWords(ctx, step, w), ...chain(step.id, w, own ?? meet) })) });
      const main = own === undefined ? ways.find((w) => w.main) : { to: own, target: join, exits: [], main: true, told: false, back: false } as Way;
      if (!main) return { steps: told };
      [last, now] = [step.id, main];
    }
  };

  const { event, manual, schedule, when } = d.start ?? {};
  const here = at(ctx, START);
  const intro = event ? T.whenever(low(eventOf(ctx.catalog, event)?.title ?? event), rule(here, when)) : schedule ? T.schedule(scheduleWords(schedule)) : manual ? T.manual : T.nothing;
  return {
    intro,
    ...chain(START, p.ways.get(START)!.find((w) => w.main)!),
    stops: (d.stop ?? []).map((x) => {
      const to = x.next ?? UNDO;
      return { when: T.stop(low(x.title ?? eventOf(ctx.catalog, x.event)?.title ?? '')), then: to === UNDO ? T.stopUndo : to === ATTENTION ? T.stopAttention : T.stopGo(titleOf(stepOf(d, to))) };
    }),
  };
}

/** The summary as lines of text, a branch further in than its step. */
export function storyText({ intro, steps, then, stops }: Story): string {
  const { so } = WORDS.story;
  const lines = (all: Told[], pad: string): string[] => all.flatMap((t, i) => [
    `${pad}${pad ? '-' : `${i + 1}.`} ${plainOf(t.says)}`,
    ...t.ways.flatMap((w) => [...(w.when ? [`${pad}   ${w.when}${w.steps.length || !w.then ? '' : ` ${w.then}.`}`] : []), ...lines(w.steps, `${pad}   `), ...(w.steps.length && w.then ? [`${pad}   ${so(w.then)}.`] : [])]),
  ]);
  return [intro, ...lines(steps, ''), ...(then ? [`${high(so(then))}.`] : []), ...stops.map((x) => `${x.when}: ${low(x.then)}`)].join('\n');
}

// ── what is not right ──

/** What the service or the canvas itself found, as a sentence. */
export function problemWords(ctx: Ctx, { code, params = {}, step }: Problem): string {
  const name = (id: unknown) => (isBuiltIn(String(id)) ? targetWords(ctx, String(id)) : ctx.graph.steps.has(String(id)) ? titleOf(ctx.graph.steps.get(String(id))) : String(id));
  const all = (v: unknown, one: (x: any) => string) => (Array.isArray(v) ? WORDS.list(v.map(one)) : typeof v === 'string' ? v : undefined);
  const own = ctx.graph.steps.get(step ?? '');
  const refusals = actionOf(ctx.catalog, own?.action)?.refusals ?? [];
  const spoken = {
    ...params,
    ...(params.title ? { title: String(params.title) } : {}),
    ...(params.step ? { step: name(params.step) } : {}),
    ...(params.steps ? { steps: Array.isArray(params.steps) ? [...params.steps, params.steps[0]].map(name).join(', ') : String(params.steps) } : {}),
    ...(params.refusals ? { refusals: all(params.refusals, (r) => (isObject(r) ? r.title : refusals.find((x) => x.code === r)?.title ?? String(r))) } : {}),
    ...(params.action ? { action: actionOf(ctx.catalog, String(params.action))?.title ?? String(params.action) } : {}),
    ...(params.instead ? { instead: actionOf(ctx.catalog, String(params.instead))?.title ?? String(params.instead) } : {}),
    ...(params.most && typeof params.most === 'string' ? { most: spanWords(params.most) } : {}),
  };
  return (WORDS.wrong.code[code] ?? (() => WORDS.wrong.other))(spoken);
}
/** The problems of one step in a few words. */
export function shortWords(ctx: Ctx, all: Problem[]): string {
  const [first] = all;
  const words = WORDS.wrong.short[first.code] ?? problemWords(ctx, first).replace(/\.$/, '');
  return all.length > 1 ? WORDS.wrong.more(words, all.length - 1) : words;
}
export const queryTitle = (ctx: Here, name: string | undefined) => queryOf(ctx.catalog, name)?.title;
