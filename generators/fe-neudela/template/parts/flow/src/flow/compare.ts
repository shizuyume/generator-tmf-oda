import { graphOf, isBuiltIn } from './graph';
import type { Graph } from './graph';
import { exitsOf, joinOf } from './kinds';
import type { At, Kinds } from './kinds';
import { arrange } from './arrange';
import type { Arrangement } from './arrange';
import { at, exitWords, isObject, moneyWords, shown, spanWords, targetWords, titleOf, valueWords, whenWords, whoWords } from './say';
import type { Ctx } from './say';
import { actionOf, calledAt, eventOf, queryOf } from './sources';
import { renameSteps, setIn, tidy } from './change';
import { WORDS, high, low } from './text';
import { START } from './types';
import type { FlowDocument, Inputs, Step, Value, When, Who } from './types';

// How two versions of a flow differ, step by step: a step that was moved is moved, not gone and new. And how what
// two people changed at the same time is brought together.

export interface Difference {
  kind: 'added' | 'removed' | 'moved' | 'changed';
  /** The step; START for what starts and stops the flow, null for the flow itself. */
  step: string | null;
  /** Where in it: ['input', 'amount']. */
  at?: At;
  before?: unknown;
  now?: unknown;
  /** Where the way of a step leads. */
  leads?: boolean;
}

/** Keys in another order are no difference. */
export function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a).filter((k) => a[k] !== undefined);
  return keys.length === Object.keys(b).filter((k) => b[k] !== undefined).length && keys.every((k) => equal(a[k], b[k]));
}

/** What is told apart one by one; anything else is one thing. */
const PARTS = ['input', 'where', 'refused', 'overdue', 'otherwise', 'retry'];
const LISTS = ['branches', 'outcomes'];

/** The places in which two steps differ. */
function parts(before: Record<string, any>, now: Record<string, any>): { at: At; before: unknown; now: unknown }[] {
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((k) => k !== 'id' && !equal(before[k], now[k])).flatMap((k) => {
    const [a, b] = [before[k], now[k]];
    const inside = (x: any, y: any, place: At) => [...new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])].filter((n) => !equal(x?.[n], y?.[n])).map((n) => ({ at: [...place, n], before: x?.[n], now: y?.[n] }));
    if (PARTS.includes(k)) return inside(a, b, [k]);
    if (LISTS.includes(k) && Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.flatMap((x, i) => (equal(x, b[i]) ? [] : inside(x, b[i], [k, i])));
    return [{ at: [k], before: a, now: b }];
  });
}

/** The steps in the order they are read: a step, its branches, then straight on. */
export function reading(p: Arrangement): string[] {
  const out: string[] = [];
  const under = new Map<string, string[]>();
  for (const [id, by] of p.owner) if (by !== null) under.set(by, [...(under.get(by) ?? []), id]);
  const visit = (id: string) => {
    if (p.places.get(id)?.kind === 'step' && id !== START) out.push(id);
    const main = p.ways.get(id)?.find((w) => w.main)?.to;
    const all = under.get(id) ?? [];
    const last = all.find((x) => p.trunks.some((t) => t.to === x && t.joins.includes(id))) ?? main;
    for (const x of [...all.filter((y) => y !== last), ...all.filter((y) => y === last)]) visit(x);
  };
  visit(START);
  return out;
}
const orderOf = (g: Graph) => reading(arrange(g, { heightOf: () => 72 }));

/** The longest run of steps that are in the same order in both. */
function common(a: string[], b: string[]): Set<string> {
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out = new Set<string>();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { out.add(a[i]); i += 1; j += 1; } else if (best[i + 1][j] >= best[i][j + 1]) i += 1;
    else j += 1;
  }
  return out;
}

export function differences(before: FlowDocument, now: FlowDocument, kinds?: Kinds): Difference[] {
  const [old, own] = [graphOf(before, kinds), graphOf(now, kinds)];
  const [was, is] = [orderOf(old), orderOf(own)];
  const both = new Set(is.filter((id) => old.steps.has(id)));
  const stays = common(was.filter((id) => both.has(id)), is.filter((id) => both.has(id)));
  const settled = (id: string | undefined) => !id || isBuiltIn(id) || stays.has(id) || own.steps.get(id)?.type === 'end' || old.steps.get(id)?.type === 'end';
  /** The first step on a way that was there before and has not moved. */
  const further = (g: Graph, id: string | undefined): string | undefined => {
    const seen = new Set<string>();
    let next = id;
    while (!settled(next) && !seen.has(next!)) {
      seen.add(next!);
      const step = g.steps.get(next!);
      if (!step) return next;
      next = joinOf(step) ?? g.exits.get(step.id)![0]?.to;
    }
    return next;
  };
  /** Another target is only worth a word when it does not follow from what was added, moved or taken out. */
  const elsewhere = (a: unknown, b: unknown) => further(old, a as string) !== further(own, b as string);

  const out: Difference[] = [];
  const flow = (key: keyof FlowDocument) => { if (!equal(before[key], now[key])) out.push({ kind: 'changed', step: null, at: [key], before: before[key], now: now[key] }); };
  (['title', 'description', 'owner'] as const).forEach(flow);
  const { next: from, ...started } = before.start ?? {};
  const { next: to, ...starts } = now.start ?? {};
  for (const k of new Set([...Object.keys(started), ...Object.keys(starts)])) {
    const [a, b] = [(started as any)[k], (starts as any)[k]];
    if (!equal(a, b)) out.push({ kind: 'changed', step: START, at: ['start', k], before: a, now: b });
  }
  if (elsewhere(from ?? before.steps[0]?.id, to ?? now.steps[0]?.id)) out.push({ kind: 'changed', step: START, at: ['start', 'next'], before: from, now: to, leads: true });
  if (!equal(before.stop, now.stop)) out.push({ kind: 'changed', step: START, at: ['stop'], before: before.stop, now: now.stop });
  if (!equal(before.defaults, now.defaults)) out.push({ kind: 'changed', step: null, at: ['defaults'], before: before.defaults, now: now.defaults });

  const all = [...is, ...now.steps.filter((s) => !is.includes(s.id)).map((s) => s.id)];
  for (const id of all) {
    const [a, b] = [old.steps.get(id), own.steps.get(id)!];
    if (!a) {
      if (b.type !== 'end') out.push({ kind: 'added', step: id });
      continue;
    }
    const moved = both.has(id) && !stays.has(id) && b.type !== 'end';
    if (moved) out.push({ kind: 'moved', step: id });
    const on = [a, b].map((s) => exitsOf(s, undefined, kinds)[0]?.at.join('.'));
    const exits = new Set([...exitsOf(a, undefined, kinds), ...exitsOf(b, undefined, kinds)].map((e) => e.at.join('.')));
    for (const p of parts(a, b)) {
      if (p.at[0] === 'join' || (moved && on.includes(p.at.join('.')))) continue; // follows from where it is
      if (!exits.has(p.at.join('.'))) out.push({ kind: 'changed', step: id, ...p });
      else if (elsewhere(p.before, p.now) || p.before === undefined || p.now === undefined) out.push({ kind: 'changed', step: id, ...p, leads: true });
    }
  }
  for (const s of before.steps) if (!own.steps.has(s.id) && s.type !== 'end') out.push({ kind: 'removed', step: s.id });
  return out;
}

// ── in words ──

/** The names of data on the list of an approval, and the like. */
const listWords = (ctx: Ctx, all: unknown) => (Array.isArray(all) && all.length ? WORDS.list(all.map((x) => low(calledAt(ctx, typeof x === 'string' ? x : x.field ?? x.from ?? '')?.name ?? shown(x)))) : '—');

/** The value at a place of a step, as somebody would say it. */
function partWords(ctx: Ctx, step: Step | undefined, place: At, value: unknown): string {
  if (value === undefined) return WORDS.unset;
  const [key, second] = place;
  const last = place.at(-1);
  if (last === 'when') return whenWords(key === 'when' && step?.event ? { ...ctx, event: step.event } : ctx, value as When);
  switch (key) {
    case 'due': case 'for': return spanWords(value as string);
    case 'retry': return spanWords(value as string);
    case 'remind': return WORDS.list((value as string[]).map(spanWords));
    case 'who': case 'owner': return whoWords(ctx, value as Who);
    case 'show': case 'except': return listWords(ctx, value);
    case 'until': return valueWords(ctx, value as Value);
    case 'action': return actionOf(ctx.catalog, value as string)?.title ?? String(value);
    case 'find': return queryOf(ctx.catalog, value as string)?.title ?? String(value);
    case 'event': return eventOf(ctx.catalog, value as string)?.title ?? String(value);
    case 'rows': return calledAt(ctx, value as string)?.name ?? String(value);
    case 'flow': return ctx.catalog?.flows.find((f) => f.id === value)?.title ?? String(value);
    case 'input': case 'where': return valueWords(ctx, value as Value | Inputs, actionOf(ctx.catalog, step?.action)?.input[String(second)]);
    case 'as': return value === 'stopped' ? WORDS.sub.stopped : WORDS.sub.completed;
    case 'atOnce': return WORDS.lines(Number(value));
    case 'branches': case 'outcomes': return Array.isArray(value) ? WORDS.list((value as any[]).map((x, i) => x.title ?? WORDS.way(i + 1))) : `“${String(value)}”`;
    case 'undo': return value === 'none' ? WORDS.wrong.act.leave : isObject(value) && 'by' in value ? whoWords(ctx, value.by) : actionOf(ctx.catalog, (value as any).action)?.title ?? WORDS.unset;
    default: return isObject(value) && 'value' in value && 'unit' in value ? moneyWords(value as any) : typeof value === 'object' ? '…' : typeof value === 'string' ? `“${value}”` : shown(value);
  }
}

/** What the place is called: `Batas waktu`, `Syarat di atas 10 juta`. */
function placeWords(ctx: Ctx, step: Step | undefined, place: At): string {
  const F = WORDS.change.field;
  const [key, second, third] = place;
  if (key === 'input') return actionOf(ctx.catalog, step?.action)?.input[String(second)]?.title ?? String(second);
  if (key === 'branches' && third === 'when') return WORDS.change.rule(step?.branches?.[Number(second)]?.title || WORDS.way(Number(second) + 1));
  if ((key === 'branches' || key === 'outcomes') && third === 'title') return F.title;
  if (key === 'outcomes' && third === 'note') return F.note;
  return F[String(key)] ?? String(key);
}

/** One difference as a sentence. `was` = the flow before. */
export function differenceWords(ctx: Ctx, was: Ctx, d: Difference): string {
  const T = WORDS.change;
  if (d.step === null || d.step === START) {
    const [key, part] = d.at!;
    if (key === 'title') return T.was(T.flowTitle, `“${d.before}”`, `“${d.now}”`);
    if (key === 'description') return `${T.description}: ${d.now ? `“${d.now}”` : WORDS.unset}.`;
    if (key === 'owner') return T.was(T.owner, partWords(was, undefined, ['owner'], d.before), partWords(ctx, undefined, ['owner'], d.now));
    if (key === 'defaults') return `${T.defaults}.`;
    if (key === 'stop') return `${T.stop}: ${WORDS.list(((d.now as FlowDocument['stop']) ?? []).map((x) => low(x.title ?? eventOf(ctx.catalog, x.event)?.title ?? x.event))) || '—'}.`;
    if (d.leads) return T.leads(T.start, `“${targetWords(ctx, d.now as string)}”`, `“${targetWords(was, d.before as string)}”`);
    const start = (c: Ctx, v: unknown) => (part === 'when' ? whenWords(at(c, START), v as When) : part === 'event' ? eventOf(c.catalog, v as string)?.title ?? WORDS.unset : v === undefined ? WORDS.unset : '…');
    return part === 'when' || part === 'event' ? T.was(part === 'when' ? T.field.when : T.start, start(was, d.before), start(ctx, d.now)) : `${T.start}.`;
  }
  const own = ctx.graph.steps.get(d.step);
  const old = was.graph.steps.get(d.step);
  const title = titleOf(own ?? old);
  if (d.kind === 'removed') return T.removed(title);
  if (d.kind === 'added' || d.kind === 'moved') {
    const p = arrange(ctx.graph, { heightOf: () => 72 });
    const before = p.owner.get(d.step);
    const after = before && before !== START ? titleOf(ctx.graph.steps.get(before)) : undefined;
    return d.kind === 'moved' ? T.moved(title, after ?? low(T.start)) : after ? T.addedAfter(title, after) : T.added(title);
  }
  const place = d.at!;
  const [here, there] = [at(ctx, d.step), at(was, d.step)];
  if (place[0] === 'title') return T.titled(String(d.before ?? ''), String(d.now ?? ''));
  if (d.leads) {
    const exits = [...exitsOf(own!, undefined, ctx.kinds), ...exitsOf(old!, undefined, ctx.kinds)];
    const exit = exits.find((e) => e.at.join('.') === place.join('.'));
    const way = exit ? exitWords(ctx.graph.steps.has(d.step) && exitsOf(own!, undefined, ctx.kinds).includes(exit) ? here : there, d.step, exit) : '';
    return T.leads(high(way) || T.next, `“${targetWords(ctx, d.now as string | undefined)}”`, d.before === undefined ? WORDS.unset : `“${targetWords(was, d.before as string)}”`);
  }
  const what = placeWords(here, own, place);
  if (d.before === undefined) return T.set(what, partWords(here, own, place, d.now));
  return d.now === undefined ? T.unset(what, partWords(there, old, place, d.before)) : T.was(what, partWords(there, old, place, d.before), partWords(here, own, place, d.now));
}

/** All of it in a few sentences: what somebody might write as a note. */
export function noteOf(ctx: Ctx, was: Ctx, all: Difference[]): string {
  const said = all.map((d) => {
    const words = differenceWords(ctx, was, d);
    return d.kind === 'changed' && d.step && d.step !== START && d.at?.[0] !== 'title' ? `${titleOf(ctx.graph.steps.get(d.step))}, ${low(words)}` : words;
  });
  let note = '';
  for (const s of said) {
    if (note.length + s.length > 480) return `${note} …`;
    note = `${note} ${s}`.trim();
  }
  return note;
}

// ── two people at the same time ──

/** Both changed the same thing, each in another way. */
export interface Clash {
  step: string | null;
  at: At;
  base: unknown;
  mine: unknown;
  theirs: unknown;
  /** One took the step out while the other changed it. */
  gone?: 'mine' | 'theirs';
}
export interface Merged {
  /** Both together; where they clash, mine. */
  document: FlowDocument;
  clashes: Clash[];
  /** What the other one changed that is in it now. */
  took: Difference[];
}

const NOT = Symbol('not there');

/** Both versions of a value on the ground of the one before. */
function together(base: any, mine: any, theirs: any, place: At, clash: (at: At, base: unknown, mine: unknown, theirs: unknown) => void): any {
  if (equal(mine, theirs)) return mine;
  if (equal(base, mine)) return theirs;
  if (equal(base, theirs)) return mine;
  if (isObject(base) && isObject(mine) && isObject(theirs) && !['from', 'text', 'value', 'each'].some((k) => k in mine || k in theirs)) {
    const keys = [...new Set([...Object.keys(theirs), ...Object.keys(mine)])];
    return Object.fromEntries(keys.map((k) => [k, together(base[k], mine[k], theirs[k], [...place, k], clash)]).filter(([, v]) => v !== undefined));
  }
  if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs) && base.length === mine.length && base.length === theirs.length && base.some(isObject)) return base.map((b, i) => together(b, mine[i], theirs[i], [...place, i], clash));
  clash(place, base, mine, theirs);
  return mine;
}

export function merge(base: FlowDocument, mine: FlowDocument, theirs: FlowDocument, kinds?: Kinds): Merged {
  const clashes: Clash[] = [];
  const by = (d: FlowDocument) => new Map(d.steps.map((s) => [s.id, s]));
  const [b, own, other] = [by(base), by(mine), by(theirs)];
  // both added a step and gave it the same name: mine gets another one
  const twice = mine.steps.filter((s) => !b.has(s.id) && other.has(s.id) && !equal(s, other.get(s.id))).map((s) => s.id);
  if (twice.length) {
    const taken = new Set([...own.keys(), ...other.keys()]);
    const names = new Map(twice.map((id): [string, string] => {
      let n = 2;
      while (taken.has(`${id}-${n}`)) n += 1;
      taken.add(`${id}-${n}`);
      return [id, `${id}-${n}`];
    }));
    return merge(base, renameSteps(mine, names), theirs, kinds);
  }

  const steps: Step[] = [];
  const order = [...theirs.steps.map((s) => s.id), ...mine.steps.map((s) => s.id).filter((id) => !other.has(id))];
  for (const id of order) {
    const [was, m, t] = [b.get(id), own.get(id), other.get(id)];
    if (m && t) steps.push(together(was ?? NOT, m, t, [], (at, x, y, z) => clashes.push({ step: id, at, base: x, mine: y, theirs: z })));
    else if (!was) steps.push((m ?? t)!);
    else if (m ? !equal(was, m) : !equal(was, t)) {
      // taken out here, changed there: it stays until somebody says so
      clashes.push({ step: id, at: [], base: was, mine: m, theirs: t, gone: m ? 'theirs' : 'mine' });
      steps.push((m ?? t)!);
    }
  }
  const flat = (key: 'title' | 'description' | 'owner' | 'start' | 'stop' | 'defaults') => {
    const v = together(base[key], mine[key], theirs[key], [key], (at, x, y, z) => clashes.push({ step: null, at, base: x, mine: y, theirs: z }));
    return v === undefined ? {} : { [key]: v };
  };
  const view = together(base.view, mine.view, theirs.view, ['view'], () => {});
  const rest = Object.fromEntries(Object.entries({ ...theirs, ...mine }).filter(([k]) => !['title', 'description', 'owner', 'start', 'stop', 'defaults', 'steps', 'view'].includes(k)));
  let whole = { ...rest, ...flat('title'), ...flat('description'), ...flat('owner'), ...flat('start'), ...flat('stop'), ...flat('defaults'), steps, ...(view ? { view } : {}) } as FlowDocument;
  // a step that stays although one of us took it out needs its ways back
  for (const c of clashes) if (c.gone) whole = reattached(whole, base, c.step!);
  return { document: whole, clashes, took: differences(mine, whole, kinds) };
}

/** Whatever led to a step before, and leads past it now, leads to it again. */
function reattached(d: FlowDocument, base: FlowDocument, id: string): FlowDocument {
  const ids = new Set(d.steps.map((s) => s.id));
  let now = d;
  const step = d.steps.find((s) => s.id === id)!;
  const on = joinOf(step) ?? exitsOf(step)[0]?.to;
  for (const s of base.steps) {
    if (!ids.has(s.id)) continue;
    for (const e of exitsOf(s)) {
      const here = e.at.reduce((x: any, k) => x?.[k], now.steps.find((x) => x.id === s.id));
      if (e.to === id && here === on) now = { ...now, steps: now.steps.map((x) => (x.id === s.id ? setIn(x, e.at, id) : x)) };
    }
  }
  if ((base.start?.next ?? base.steps[0]?.id) === id && now.start?.next === on) now = { ...now, start: { ...now.start, next: id } };
  return now;
}

/** The answer to a clash, put into what was brought together. */
export function settle(d: FlowDocument, c: Clash, keep: 'mine' | 'theirs', kinds?: Kinds): FlowDocument {
  if (c.gone) {
    // whoever took it out is right: it goes; else it stays as the other one has it
    if (c.gone === keep) {
      const step = d.steps.find((s) => s.id === c.step);
      if (!step) return d;
      const on = joinOf(step) ?? exitsOf(step)[0]?.to;
      const past = { ...d, ...(d.start?.next === c.step ? { start: { ...d.start, next: on } } : {}), steps: d.steps.filter((s) => s.id !== c.step).map((s) => exitsOf(s, undefined, kinds).filter((e) => e.to === c.step).reduce((x, e) => setIn(x, e.at, on), joinOf(s) === c.step ? { ...s, join: on } : s)) };
      return tidy(d, past, kinds).document;
    }
    return d;
  }
  const value = keep === 'mine' ? c.mine : c.theirs;
  const now = c.step === null ? setIn(d, c.at, value) : { ...d, steps: d.steps.map((s) => (s.id === c.step ? (c.at.length ? setIn(s, c.at, value) : value as Step) : s)) };
  return tidy(d, now, kinds).document;
}

/** What both changed, and to what: for the question which one goes on. */
export function clashWords(ctx: Ctx, was: Ctx, c: Clash): { what: string; mine: string; theirs: string } {
  const step = ctx.graph.steps.get(c.step ?? '') ?? was.graph.steps.get(c.step ?? '');
  const title = c.step === null ? '' : titleOf(step);
  if (c.gone) {
    const gone = WORDS.change.kind.removed;
    return { what: title, mine: c.gone === 'mine' ? gone : WORDS.change.kind.changed, theirs: c.gone === 'theirs' ? gone : WORDS.change.kind.changed };
  }
  const exit = step && exitsOf(step, undefined, ctx.kinds).find((e) => e.at.join('.') === c.at.join('.'));
  if (exit || c.at.at(-1) === 'next') {
    const way = exit && c.step ? exitWords(at(ctx, c.step), c.step, exit) : '';
    return { what: [title, low(way)].filter(Boolean).join(', '), mine: targetWords(ctx, c.mine as string), theirs: targetWords(was, c.theirs as string) };
  }
  const own = c.step === null ? ctx : at(ctx, c.step);
  const what = c.at[0] === 'title' && c.step === null ? WORDS.change.flowTitle : placeWords(own, step, c.at);
  return { what: [title, title ? low(what) : what].filter(Boolean).join(': '), mine: partWords(own, step, c.at, c.mine), theirs: partWords(own, step, c.at, c.theirs) };
}
