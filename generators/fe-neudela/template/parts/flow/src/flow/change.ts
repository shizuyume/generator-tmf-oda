import { graphOf, isBuiltIn } from './graph';
import type { Graph } from './graph';
import { at as valueAt, exitsOf, joinOf, stepOf } from './kinds';
import type { At, Kinds } from './kinds';
import { filled, listsFor } from './sources';
import { WORDS } from './text';
import type { Arrangement, Line, Trunk } from './arrange';
import { ATTENTION, START, UNDO } from './types';
import type { Action, Branch, Catalog, FlowDocument, Outcome, Start, Step } from './types';

// What can be done with a flow. Every change gives a new document and leaves the old one as it was; a step is
// always connected, so nobody ever draws a line. What cannot be reached any more goes along, and is named.

/** Changed, with the steps that are gone because nothing leads to them any more. */
export interface Changed { document: FlowDocument; gone: Step[]; /** The step it was about. */ id?: string }

// ── a place in a flow ──

/** Where something can be put: on ways that lead to the same place. */
export interface Spot {
  ways: { from: string; at: At }[];
  /** Steps whose ways meet right here. */
  joins: string[];
  /** What comes after it. */
  to?: string;
}

/** A line stands for all its ways. (A folded step leads to where its ways meet.) */
export const onLine = (l: Line): Spot => ({
  ways: l.exits.filter((e) => e.name !== 'join').map((e) => ({ from: l.from, at: e.at })),
  joins: l.exits.some((e) => e.name === 'join') ? [l.from] : [],
  to: l.target,
});
export const onTrunk = (p: Arrangement, t: Trunk): Spot => ({
  ways: p.lines.filter((l) => l.to === t.to).flatMap((l) => onLine(l).ways),
  joins: t.joins,
  to: t.target,
});

/** What it can be told apart by on screen. */
export const lineKey = (l: Line) => `${l.from}|${l.exits[0].name}`;
export const trunkKey = (t: Trunk) => `*|${t.to}`;
export function spotAt(p: Arrangement, key: string): Spot | undefined {
  const line = p.lines.find((l) => lineKey(l) === key);
  if (line) return onLine(line);
  const trunk = p.trunks.find((t) => trunkKey(t) === key);
  return trunk && onTrunk(p, trunk);
}

// ── writing into a document ──

/** The same thing with another value at this place; undefined takes it out, and what is empty then goes too. */
export function setIn<T>(thing: T, [key, ...rest]: At, value: unknown): T {
  const now: any = thing ?? (typeof key === 'number' ? [] : {});
  const next = rest.length ? setIn(now[key], rest, value) : value;
  if (Array.isArray(now)) {
    const copy = [...now];
    if (next === undefined && rest.length === 0) copy.splice(Number(key), 1);
    else copy[Number(key)] = next;
    return copy as T;
  }
  const { [key]: _old, ...others } = now;
  const gone = next === undefined || (rest.length > 0 && value === undefined && typeof next === 'object' && next !== null && !Array.isArray(next) && Object.keys(next).length === 0);
  return gone ? others : key in now ? Object.fromEntries(Object.entries(now).map(([k, v]) => [k, k === key ? next : v])) as T : { ...now, [key]: next };
}

/** A step, or what starts the flow, with another value at a place. */
export const write = (d: FlowDocument, id: string, place: At, value: unknown): FlowDocument => (id === START ? setIn(d, place, value) : { ...d, steps: d.steps.map((s) => (s.id === id ? setIn(s, place, value) : s)) });
export const read = (d: FlowDocument, id: string, place: At): any => valueAt(id === START ? d : stepOf(d, id), place);

function lead(d: FlowDocument, { ways, joins }: Omit<Spot, 'to'>, to: string | undefined): FlowDocument {
  let now = d;
  for (const w of ways) now = write(now, w.from, w.at, to);
  for (const id of joins) now = write(now, id, ['join'], to);
  return now;
}

/** Everything that leads to a step. `within` = only out of these. */
function into(g: Graph, id: string, within?: ReadonlySet<string>): Omit<Spot, 'to'> {
  const { document: d, steps } = g;
  const ways = [...g.exits].filter(([from]) => from !== START).flatMap(([from, exits]) => exits.filter((e) => e.to === id).map((e) => ({ from, at: e.at })));
  const own = [
    ...(g.exits.get(START)![0].to === id ? [{ from: START, at: ['start', 'next'] as At }] : []),
    ...(d.stop ?? []).flatMap((s, i) => (s.next === id ? [{ from: START, at: ['stop', i, 'next'] as At }] : [])),
    ...(['refused', 'failed'] as const).flatMap((k) => (d.defaults?.[k] === id ? [{ from: START, at: ['defaults', k] as At }] : [])),
  ];
  const joins = [...steps.values()].filter((s) => joinOf(s) === id).map((s) => s.id);
  return within ? { ways: ways.filter((w) => within.has(w.from)), joins: joins.filter((j) => within.has(j)) } : { ways: [...own, ...ways], joins };
}

/** Takes out what a change has cut off, and what the view still says about it. */
export function tidy(before: FlowDocument, after: FlowDocument, kinds?: Kinds): Changed {
  const [was, is] = [graphOf(before, kinds).reached, graphOf(after, kinds).reached];
  // what nobody came to before is not lost by this change: it stays, and is said to be so
  const gone = after.steps.filter((s) => was.has(s.id) && !is.has(s.id));
  const lost = new Set(gone.map((s) => s.id));
  const steps = gone.length ? after.steps.filter((s) => !lost.has(s.id)) : after.steps;
  return { document: seen({ ...after, steps }), gone };
}

/** The view only names what is there. */
function seen(d: FlowDocument): FlowDocument {
  if (!d.view) return d;
  const ids = new Set(d.steps.map((s) => s.id));
  const { straight, folded, ...rest } = d.view;
  const lines = Object.entries(straight ?? {}).filter(([id, name]) => ids.has(id) && exitsOf(stepOf(d, id)!).some((e) => e.name === name));
  const closed = (folded ?? []).filter((id) => ids.has(id));
  return { ...d, view: { ...rest, ...(straight ? { straight: Object.fromEntries(lines) } : {}), ...(folded ? { folded: closed } : {}) } };
}

// ── names ──

/** A name for a step, from what it is called first; it stays when the step is called something else. */
export function idFor(d: FlowDocument, title: string, taken: Iterable<string> = []): string {
  const ids = new Set([...d.steps.map((s) => s.id), ...taken, UNDO, ATTENTION]);
  const base = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 44).replace(/-+$/, '') || 'step';
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** An end of this name, one that is there already if there is one. */
function endOf(d: FlowDocument, stopped: boolean): { document: FlowDocument; id: string } {
  const title = stopped ? WORDS.fresh.stopped : WORDS.fresh.end;
  const there = d.steps.find((s) => s.type === 'end' && (s.as === 'stopped') === stopped && s.title === title);
  if (there) return { document: d, id: there.id };
  const id = idFor(d, title);
  return { document: { ...d, steps: [...d.steps, { id, type: 'end', title, ...(stopped ? { as: 'stopped' as const } : {}) }] }, id };
}

// ── adding ──

/** What was chosen to come next. */
export type Choice =
  | { type: 'action'; name: string; action: Action }
  | { type: 'find'; name?: string; title?: string }
  | { type: 'flow'; name?: string; title?: string }
  | { type: 'waitEvent'; name?: string; title?: string }
  | { type: string; title?: string; exit?: string };

/** What a new step begins with. It leads on by itself, so there is no way that leads nowhere. */
function fresh(choice: Choice, id: string, to: string, kinds?: Kinds): Step {
  const T = WORDS.fresh as Record<string, string>;
  const name = 'name' in choice ? choice.name : undefined;
  const title = 'title' in choice ? choice.title : undefined;
  const base = { id, title: title ?? T[choice.type] ?? kinds?.get(choice.type)?.title ?? '', type: choice.type };
  switch (choice.type) {
    case 'action': return { ...base, title: (choice as { action: Action }).action.title, action: name, input: {}, next: to };
    case 'find': return { ...base, ...(name ? { find: name } : {}), where: {}, take: 'one', none: ATTENTION, next: to };
    case 'decision': return { ...base, branches: [{ title: WORDS.way(1), next: to }], otherwise: { title: WORDS.out.otherwise, next: to } };
    case 'approval': return { ...base, due: '1d', outcomes: [{ id: 'approved', title: WORDS.approve, next: to }, { id: 'rejected', title: WORDS.reject, note: 'required', next: UNDO }], overdue: { next: UNDO } };
    case 'wait': return { ...base, for: '1d', next: to };
    case 'waitEvent': return { ...base, ...(name ? { event: name } : {}), due: '7d', overdue: { next: ATTENTION }, next: to };
    case 'parallel': return { ...base, branches: [1, 2].map((n) => ({ title: WORDS.part(n), next: to })), join: to };
    case 'each': return { ...base, do: to, join: to };
    case 'flow': return { ...base, ...(name ? { flow: name } : {}), input: {}, next: to };
    case 'undo': return { ...base, next: to };
    default: {
      const main = exitsOf(base as Step, undefined, kinds)[0];
      return main ? setIn(base as Step, main.at, to) : base as Step;
    }
  }
}

/** A step at a place. What is certain about it is filled in; `end` ends the ways there. */
export function insert(d: FlowDocument, spot: Spot, choice: Choice, catalog: Catalog | null, kinds?: Kinds): Changed {
  if (choice.type === 'end') {
    const { document, id } = endOf(d, choice.type === 'end' && 'exit' in choice && choice.exit === 'stopped');
    return { ...tidy(d, lead(document, spot, id), kinds), id };
  }
  // a way that led nowhere ends after the new step
  const on = spot.to === undefined || choice.type === 'undo' ? endOf(d, choice.type === 'undo') : { document: d, id: spot.to };
  const id = idFor(on.document, 'action' in choice ? choice.action.title : ('title' in choice && choice.title) || fresh(choice, '', '', kinds).title || choice.type);
  const step = fresh(choice, id, on.id, kinds);
  let now = lead({ ...on.document, steps: placed(on.document, spot, step) }, spot, id);
  const here = { catalog, graph: graphOf(now, kinds), step: id };
  if ('action' in choice) now = write(now, id, ['input'], filled(here, choice.action.input));
  if (choice.type === 'flow') {
    const asked = catalog?.flows.find((f) => f.id === step.flow)?.ask ?? [];
    now = write(now, id, ['input'], filled(here, Object.fromEntries(asked.map((a) => [a.name, { ...a, title: a.title ?? a.name }]))));
  }
  if (choice.type === 'each') {
    const lists = listsFor(here).filter((s) => !s.skipped);
    if (lists.length === 1) now = write(now, id, ['rows'], lists[0].path);
  }
  return { ...tidy(d, now, kinds), id };
}

/** The steps with a new one, next to where it belongs: whoever reads the file finds it there. */
function placed(d: FlowDocument, spot: Spot, ...steps: Step[]): Step[] {
  const before = d.steps.findIndex((s) => s.id === spot.to);
  const after = Math.max(-1, ...spot.ways.map((w) => d.steps.findIndex((s) => s.id === w.from)));
  const index = after >= 0 ? after + 1 : before >= 0 ? before : d.steps.length;
  return [...d.steps.slice(0, index), ...steps, ...d.steps.slice(index)];
}

// ── taking out and moving ──

/** Where a step goes on: straight on, or for ways that go on together, where they meet. */
export const onOf = (step: Step, straight?: string, kinds?: Kinds): string | undefined => joinOf(step) ?? exitsOf(step, straight, kinds)[0]?.to;
const straightOf = (d: FlowDocument, id: string) => d.view?.straight?.[id];
/** The same for a step of a flow; undefined when it leads back to itself. */
const afterOf = (d: FlowDocument, id: string, kinds?: Kinds) => { const on = onOf(stepOf(d, id)!, straightOf(d, id), kinds); return on === id ? undefined : on; };

/** The ways that could go on when a step is taken out, when there is more than one. */
export function waysOn(d: FlowDocument, id: string, kinds?: Kinds): { at: At; to: string }[] {
  const step = stepOf(d, id)!;
  const ways = exitsOf(step, straightOf(d, id), kinds).filter((e) => e.to && !isBuiltIn(e.to));
  const seenAt = new Set<string>();
  return ways.flatMap((e) => (seenAt.has(e.to!) || e.to === joinOf(step) ? [] : (seenAt.add(e.to!), [{ at: e.at, to: e.to! }])));
}

/** Without a step. `follow` = the way that goes on in its place; absent = straight on. */
export function remove(d: FlowDocument, id: string, follow?: string, kinds?: Kinds): Changed {
  const step = stepOf(d, id)!;
  const to = follow === id ? undefined : follow ?? afterOf(d, id, kinds);
  const g = graphOf(d, kinds);
  // what came before it has to lead somewhere, also when the step itself led back to where it was
  const on = to === undefined ? endOf(d, false) : { document: d, id: to };
  const now = lead(on.document, into(g, id), on.id);
  const changed = tidy(d, { ...now, steps: now.steps.filter((s) => s.id !== id) }, kinds);
  return { ...changed, gone: [step, ...changed.gone] };
}

/** A step with everything that only it leads to, up to where it goes on. */
export function wholeOf(d: FlowDocument, id: string, kinds?: Kinds): Set<string> {
  const g = graphOf(d, kinds);
  const left = graphOf(lead(d, into(g, id), afterOf(d, id, kinds)), kinds).reached;
  return new Set([id, ...[...g.reached].filter((x) => !left.has(x))]);
}

/** How often a flow comes back to where it was. */
function backs(g: Graph): number {
  let n = 0;
  const state = new Map<string, 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    const step = g.steps.get(id);
    for (const to of [...g.exits.get(id)!.map((e) => e.to), step && joinOf(step)]) {
      if (!to || !g.steps.has(to)) continue;
      if (state.get(to) === 1) n += 1;
      else if (!state.has(to)) visit(to);
    }
    state.set(id, 2);
  };
  visit(START);
  return n;
}

/** Moves a step, with all that only it leads to. null = it cannot go there: into itself, or the process would go round. */
export function move(d: FlowDocument, id: string, spot: Spot, kinds?: Kinds): Changed | null {
  const g = graphOf(d, kinds);
  const whole = wholeOf(d, id, kinds);
  const on = afterOf(d, id, kinds);
  const outside = spot.ways.filter((w) => !whole.has(w.from));
  if (spot.ways.length + spot.joins.length === 0 || (outside.length < spot.ways.length && !(spot.to === on && outside.length))) return null;
  // right before or right after itself: it is there already
  if (spot.to === id) return null;
  const home = into(g, on ?? '', whole);
  const past = on === undefined ? endOf(d, false) : { document: d, id: on };
  const out = lead(past.document, into(g, id), past.id);
  const target = spot.to === undefined ? endOf(out, false) : { document: out, id: spot.to };
  const now = lead(lead(target.document, home, target.id), { ways: outside, joins: spot.joins.filter((j) => !whole.has(j)) }, id);
  if (backs(graphOf(now, kinds)) > backs(g)) return null;
  const steps = now.steps.filter((s) => !whole.has(s.id));
  const moved = tidy(d, { ...now, steps: placed({ ...now, steps }, { ...spot, ways: outside }, ...now.steps.filter((s) => whole.has(s.id))) }, kinds);
  return moved.document.steps.some((s) => s.id === id) ? { ...moved, id } : null;
}

/** A way leads to a step that is there already. */
export function connect(d: FlowDocument, spot: Spot, to: string | undefined, kinds?: Kinds): Changed {
  return tidy(d, lead(d, spot, to), kinds);
}

// ── copying ──

/** Steps that were copied: into the same flow, or another one. */
export interface Clip { steps: Step[]; first: string; on?: string }

/** `whole` = with everything that only this step leads to. */
export function copy(d: FlowDocument, id: string, whole = false, kinds?: Kinds): Clip {
  const parts = whole ? wholeOf(d, id, kinds) : new Set([id]);
  return { steps: structuredClone(d.steps.filter((s) => parts.has(s.id))), first: id, on: afterOf(d, id, kinds) };
}

export function paste(d: FlowDocument, spot: Spot, clip: Clip, kinds?: Kinds): Changed {
  const on = spot.to === undefined ? endOf(d, false) : { document: d, id: spot.to };
  const names = new Map<string, string>();
  for (const s of clip.steps) names.set(s.id, idFor(on.document, s.title || s.id, names.values()));
  const known = new Set([...on.document.steps.map((s) => s.id), UNDO, ATTENTION]);
  const inside = new Set(clip.steps.map((s) => s.id));
  const steps = clip.steps.map((s) => {
    let copied = renamed({ ...s, id: names.get(s.id)! }, names);
    const ways = [...exitsOf(s, undefined, kinds).map((e) => ({ at: e.at, to: e.to, must: e.must })), ...(joinOf(s) === undefined ? [] : [{ at: ['join'] as At, to: joinOf(s), must: true }])];
    for (const { at, to, must } of ways) {
      const next = to === clip.on && (clip.steps.length === 1 || to === undefined || !inside.has(to)) ? on.id : to === undefined ? undefined : names.get(to) ?? (known.has(to) ? to : must ? on.id : undefined);
      copied = setIn(copied, at, next);
    }
    // alone, a step brings none of its ways along but the one straight on
    return copied;
  });
  const first = names.get(clip.first)!;
  const now = lead({ ...on.document, steps: placed(on.document, spot, ...steps) }, spot, first);
  return { ...tidy(d, now, kinds), id: first };
}

/** Data of steps that were copied along is read from the copies. */
function renamed(step: Step, names: Map<string, string>): Step {
  const path = (text: string) => text.replace(/\bsteps\.([a-z][a-z0-9-]*)/g, (all, id: string) => (names.has(id) ? `steps.${names.get(id)}` : all));
  const walk = (v: unknown): any => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && ['from', 'field', 'text', 'each', 'some', 'every', 'none', 'rows'].includes(k) ? path(x) : walk(x)])) : v);
  const { id, title, note, ...rest } = step;
  const read = { ...walk(rest), ...(step.rows ? { rows: path(step.rows) } : {}), ...(step.since && names.has(step.since) ? { since: names.get(step.since) } : {}), ...(step.show ? { show: step.show.map((x) => (typeof x === 'string' ? path(x) : { ...x, field: path(x.field) })) } : {}), ...(step.match ? { match: Object.fromEntries(Object.entries(step.match).map(([k, x]) => [k, path(x)])) } : {}) };
  return { id, ...(title === undefined ? {} : { title }), ...(note === undefined ? {} : { note }), ...read };
}

/** The same flow with other names for some of its steps, wherever they are named. */
export function renameSteps(d: FlowDocument, names: Map<string, string>): FlowDocument {
  const to = (id: string | undefined) => (id === undefined ? undefined : names.get(id) ?? id);
  const start = d.start?.next === undefined ? d.start : { ...d.start, next: to(d.start.next) };
  return seen({
    ...d,
    ...(start ? { start } : {}),
    ...(d.stop ? { stop: d.stop.map((s) => (s.next === undefined ? s : { ...s, next: to(s.next) })) } : {}),
    ...(d.defaults ? { defaults: { ...d.defaults, ...(d.defaults.refused ? { refused: to(d.defaults.refused) } : {}), ...(d.defaults.failed ? { failed: to(d.defaults.failed) } : {}) } } : {}),
    steps: d.steps.map((s) => {
      let now = renamed({ ...s, id: to(s.id)! }, names);
      for (const e of exitsOf(s)) if (e.to !== undefined && names.has(e.to)) now = setIn(now, e.at, to(e.to));
      return s.join !== undefined && names.has(s.join) ? { ...now, join: to(s.join) } : now;
    }),
  });
}

// ── the ways of a step ──

/** As many as the schema has room for. */
export const MOST_WAYS: Record<string, number> = { decision: 20, parallel: 10, approval: 6 };
export const waysIn = (step: Step): number => (step.type === 'approval' ? step.outcomes : step.branches)?.length ?? 0;

/** Another way of a decision, or another part of what goes on together. It leads to where the others go on. */
export function addWay(d: FlowDocument, id: string): FlowDocument {
  const step = stepOf(d, id)!;
  if (waysIn(step) >= (MOST_WAYS[step.type] ?? 0)) return d;
  const n = waysIn(step) + 1;
  if (step.type === 'approval') {
    const all = step.outcomes ?? [];
    let k = all.length + 1;
    while (all.some((o) => o.id === `answer-${k}`)) k += 1;
    return write(d, id, ['outcomes'], [...all, { id: `answer-${k}`, title: `${WORDS.data.answer} ${all.length + 1}`, next: all[0]?.next } as Outcome]);
  }
  const to = step.type === 'parallel' ? step.join : meetingOf(d, step) ?? step.otherwise?.next;
  return write(d, id, ['branches'], [...(step.branches ?? []), { title: step.type === 'parallel' ? WORDS.part(n) : WORDS.way(n), next: to } as Branch]);
}

/** The first step all ways of a decision come to, if there is one: a way without steps leads there. */
function meetingOf(d: FlowDocument, step: Step): string | undefined {
  const g = graphOf(d);
  const ways = exitsOf(step).map((e) => {
    const all = new Set<string>();
    const open = [e.to];
    while (open.length) {
      const id = open.shift();
      if (!id || all.has(id)) continue;
      all.add(id);
      if (g.steps.has(id)) open.push(...g.exits.get(id)!.map((x) => x.to), joinOf(g.steps.get(id)!));
    }
    return all;
  });
  return [...(ways[0] ?? [])].find((id) => ways.every((w) => w.has(id)) && id !== step.id && !isBuiltIn(id));
}

/** Names in the view after the ways of a step have another order: `order[new] = old`. */
function reordered(d: FlowDocument, id: string, list: 'branches' | 'outcomes', order: number[]): FlowDocument {
  const step = stepOf(d, id)!;
  const all = (step[list] ?? []) as unknown[];
  const now = write(d, id, [list], order.map((i) => all[i]));
  const name = d.view?.straight?.[id];
  const old = name?.startsWith(`${list}.`) ? Number(name.slice(list.length + 1)) : -1;
  if (old < 0) return now;
  const at = order.indexOf(old);
  return setIn(now, ['view', 'straight', id], at < 0 ? undefined : `${list}.${at}`);
}

/** One of the ways goes, with what only it led to. */
export function dropWay(d: FlowDocument, id: string, place: At, kinds?: Kinds): Changed {
  const [part, i] = place;
  const step = stepOf(d, id)!;
  if (part !== 'branches' && part !== 'outcomes') return tidy(d, write(d, id, place, undefined), kinds);
  const order = ((step[part] ?? []) as unknown[]).map((_, n) => n).filter((n) => n !== Number(i));
  return tidy(d, reordered(d, id, part, order), kinds);
}

/** One place further up or down: a decision takes the first way whose rule holds. */
export function moveWay(d: FlowDocument, id: string, list: 'branches' | 'outcomes', i: number, by: 1 | -1): FlowDocument {
  const order = ((stepOf(d, id)![list] ?? []) as unknown[]).map((_, n) => n);
  if (order[i + by] === undefined) return d;
  [order[i], order[i + by]] = [order[i + by], order[i]];
  return reordered(d, id, list, order);
}

// ── how it is shown ──

export const straighten = (d: FlowDocument, id: string, name: string): FlowDocument => setIn(d, ['view', 'straight', id], name);
export function fold(d: FlowDocument, id: string, closed: boolean): FlowDocument {
  const others = (d.view?.folded ?? []).filter((x) => x !== id);
  return { ...d, view: { ...d.view, folded: closed ? [...others, id] : others } };
}

// ── what starts it ──

/** Something else starts the flow: it stays the same first step; a rule was about the data of what started it before. */
export function withStart(d: FlowDocument, by: Pick<Start, 'event' | 'manual' | 'schedule'>): FlowDocument {
  const { event, manual: _manual, schedule: _schedule, when, about: _about, key: _key, ...rest } = d.start ?? {};
  return { ...d, start: { ...by, ...(when && by.event !== undefined && by.event === event ? { when } : {}), ...rest } };
}

/** The steps of another flow in place of these; its name and its view stay. */
export function like(d: FlowDocument, model: FlowDocument): FlowDocument {
  const { name: _name, title: _title, view, ...rest } = structuredClone(model);
  return { ...d, ...rest, name: d.name, ...(d.title ? { title: d.title } : {}), ...(view ? { view } : {}) };
}

// ── a flow to begin with ──

/** A new flow: it ends at once, and nothing starts it yet. */
export const blank = (name: string, title: string): FlowDocument => ({ apiVersion: 'flow/v1', kind: 'Flow', name, title, start: { next: 'selesai' }, steps: [{ id: 'selesai', title: WORDS.fresh.end, type: 'end' }] });

/** Three flows without any action, to begin with instead of nothing. */
export function outline(kind: 'approval' | 'choice' | 'wait', d: FlowDocument, catalog: Catalog | null): FlowDocument {
  const spot = (x: FlowDocument): Spot => ({ ways: [{ from: START, at: ['start', 'next'] }], joins: [], to: x.start?.next });
  if (kind === 'approval') return insert(d, spot(d), { type: 'approval' }, catalog).document;
  if (kind === 'choice') return insert(d, spot(d), { type: 'decision' }, catalog).document;
  const { document } = insert(d, spot(d), { type: 'decision' }, catalog);
  return insert(document, spot(document), { type: 'wait' }, catalog).document;
}
