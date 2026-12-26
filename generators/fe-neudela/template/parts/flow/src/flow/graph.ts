import { exitsOf, joinOf, waits } from './kinds';
import type { Exit, Kinds } from './kinds';
import { ATTENTION, START, UNDO } from './types';
import type { FlowDocument, Step } from './types';

// How the steps of a flow hang together: what leads where, what can be reached, and what has certainly been done
// by the time a step begins.

export interface Arrival { from: string; exit: Exit }

export interface Graph {
  document: FlowDocument;
  steps: Map<string, Step>;
  /** Of every step, and of what starts the flow (START); the way straight on first. */
  exits: Map<string, Exit[]>;
  into: Map<string, Arrival[]>;
  /** Everything a process can come to. */
  reached: Set<string>;
}

/** A target every flow has, or an id no step has. */
export const isStep = (g: Graph, id: string | undefined): id is string => !!id && g.steps.has(id);
export const isBuiltIn = (id: string | undefined): boolean => id === UNDO || id === ATTENTION;

export const firstOf = (d: FlowDocument): string | undefined => d.start?.next ?? d.steps[0]?.id;

/** Targets that are not on the way of any one step: what stops the flow, and what every step falls back to. */
function around(d: FlowDocument): Exit[] {
  const exit = (at: Exit['at'], to: string | undefined): Exit[] => (to === undefined ? [] : [{ name: at.join('.'), at, to, main: false, told: true, must: false }]);
  return [
    ...(d.stop ?? []).flatMap((s, i) => exit(['stop', i, 'next'], s.next)),
    ...exit(['defaults', 'refused'], d.defaults?.refused),
    ...exit(['defaults', 'failed'], d.defaults?.failed),
  ];
}

function from(steps: Map<string, Step>, exits: Map<string, Exit[]>, starts: (string | undefined)[]): Set<string> {
  const reached = new Set<string>();
  const open = starts.filter((id): id is string => !!id && steps.has(id));
  while (open.length) {
    const id = open.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    for (const to of [...exits.get(id)!.map((e) => e.to), joinOf(steps.get(id)!)]) if (to && steps.has(to) && !reached.has(to)) open.push(to);
  }
  return reached;
}

export function graphOf(d: FlowDocument, kinds?: Kinds): Graph {
  const steps = new Map(d.steps.map((s) => [s.id, s]));
  const exits = new Map(d.steps.map((s) => [s.id, exitsOf(s, d.view?.straight?.[s.id], kinds)]));
  const first = firstOf(d);
  const plain = from(steps, exits, [first]);
  // what is only reached from the side is drawn as a way of its own out of the start
  const beside: Exit[] = [];
  let reached = plain;
  for (const e of around(d)) {
    if (!steps.has(e.to!) || reached.has(e.to!)) continue;
    beside.push(e);
    reached = new Set([...reached, ...from(steps, exits, [e.to])]);
  }
  exits.set(START, [{ name: 'next', at: ['start', 'next'], to: first, main: true, told: false, must: true }, ...beside]);
  const into = new Map<string, Arrival[]>([...steps.keys()].map((id) => [id, []]));
  for (const [id, own] of exits) for (const exit of own) if (exit.to) into.get(exit.to)?.push({ from: id, exit });
  return { document: d, steps, exits, into, reached };
}

/** Everything inside the ways that go on together from a step, up to where they meet: one set for each way. */
export function inside(g: Graph, id: string): Set<string>[] {
  const join = joinOf(g.steps.get(id)!);
  return g.exits.get(id)!.map((exit) => {
    const own = new Set<string>();
    const open = [exit.to];
    while (open.length) {
      const next = open.pop();
      if (!next || next === join || next === id || own.has(next) || !g.steps.has(next)) continue;
      own.add(next);
      open.push(...g.exits.get(next)!.map((e) => e.to), joinOf(g.steps.get(next)!));
    }
    return own;
  });
}

/** The steps that go on together (`parallel`, `each`) around each step, the innermost first. */
export function within(g: Graph): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const sized = [...g.steps.values()].filter((s) => joinOf(s) !== undefined).map((s) => ({ id: s.id, all: new Set(inside(g, s.id).flatMap((x) => [...x])) })).sort((a, b) => a.all.size - b.all.size);
  for (const { id, all } of sized) for (const step of all) found.set(step, [...(found.get(step) ?? []), id]);
  return found;
}

/** Does leaving a step this way mean that it has a result? Somebody who did not answer has not decided anything. */
const gives = (step: Step, exit: Exit) => ['next', 'outcomes'].includes(String(exit.at[0]));

export interface Known {
  /** Has a result, whatever way the process came. */
  sure: Set<string>;
  /** Has one on some ways only. */
  maybe: Set<string>;
}

/** What has been done when a step begins. */
export function knownAt(g: Graph, id: string): Known {
  const { sure, any } = resultsOf(g);
  const mine = sure.get(id) ?? new Set<string>();
  return { sure: mine, maybe: new Set([...(any.get(id) ?? [])].filter((x) => !mine.has(x))) };
}

const results = new WeakMap<Graph, { sure: Map<string, Set<string>>; any: Map<string, Set<string>> }>();

function resultsOf(g: Graph) {
  const before = results.get(g);
  if (before) return before;
  const ids = [START, ...g.reached];
  const all = new Set(g.reached);
  const sure = new Map<string, Set<string>>(ids.map((id) => [id, id === START ? new Set() : new Set(all)]));
  const any = new Map<string, Set<string>>(ids.map((id) => [id, new Set()]));
  // where ways that go on together meet, everything done on any of them is done
  const meets = new Map<string, { step: Step; ways: Set<string>[] }[]>();
  for (const id of g.reached) {
    const step = g.steps.get(id)!;
    const join = joinOf(step);
    if (join !== undefined && g.steps.has(join)) meets.set(join, [...(meets.get(join) ?? []), { step, ways: inside(g, id) }]);
  }
  const after = (a: Arrival, of: Map<string, Set<string>>) => {
    const step = g.steps.get(a.from);
    const had = of.get(a.from) ?? new Set<string>();
    return step && gives(step, a.exit) ? new Set([...had, a.from]) : had;
  };
  const both = (sets: Set<string>[]) => (sets.length ? new Set([...sets[0]].filter((x) => sets.every((s) => s.has(x)))) : new Set<string>());
  for (let changed = true; changed;) {
    changed = false;
    for (const id of g.reached) {
      const arrivals = g.into.get(id)!.filter((a) => a.from === START || g.reached.has(a.from));
      const groups: Set<string>[] = [];
      const maybe = new Set<string>();
      let rest = arrivals;
      for (const { step, ways } of meets.get(id) ?? []) {
        const own = arrivals.filter((a) => a.from === step.id || ways.some((w) => w.has(a.from)));
        rest = rest.filter((a) => !own.includes(a));
        // what is done for every line belongs to that line
        const each = step.type === 'each';
        const together = new Set(sure.get(step.id));
        if (!each) {
          for (const w of ways) for (const x of both(own.filter((a) => w.has(a.from)).map((a) => after(a, sure)))) together.add(x);
        }
        groups.push(together);
        for (const x of any.get(step.id)!) maybe.add(x);
        if (!each) for (const a of own) for (const x of after(a, any)) maybe.add(x);
      }
      const now = both([...groups, ...rest.map((a) => after(a, sure))]);
      for (const a of rest) for (const x of after(a, any)) maybe.add(x);
      if (now.size !== sure.get(id)!.size || maybe.size !== any.get(id)!.size) {
        sure.set(id, now);
        any.set(id, maybe);
        changed = true;
      }
    }
  }
  const found = { sure, any };
  results.set(g, found);
  return found;
}

/** Steps that lead back to themselves without anything on the way that waits: a process would go round for ever. */
export function circles(g: Graph): string[][] {
  const found: string[][] = [];
  const state = new Map<string, 1 | 2>();
  const path: string[] = [];
  const visit = (id: string) => {
    state.set(id, 1);
    path.push(id);
    for (const { to } of g.exits.get(id)!) {
      if (!isStep(g, to) || waits(g.steps.get(to)!)) continue;
      if (state.get(to) === 1) found.push(path.slice(path.indexOf(to)));
      else if (!state.has(to)) visit(to);
    }
    path.pop();
    state.set(id, 2);
  };
  for (const id of g.reached) if (!state.has(id) && !waits(g.steps.get(id)!)) visit(id);
  return found;
}

/** Everything that can still come after a step, itself only when a way leads back to it. */
export function after(g: Graph, id: string): Set<string> {
  return from(g.steps, g.exits, [...(g.exits.get(id) ?? []).map((e) => e.to), g.steps.has(id) ? joinOf(g.steps.get(id)!) : undefined]);
}
