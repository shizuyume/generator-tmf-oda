import type { Catalog, FlowDocument, Kind, Step, StepType } from './types';

// The kinds of steps, and the ways out of each. A picture, a list and a change of a flow only ever ask for the
// ways out, so another kind is one more entry here. One the app does not know at all comes from the service as
// data (GET /catalog, `steps`).

/** Where something is written in a step: ['branches', 0, 'next']. */
export type At = (string | number)[];

/** One way out of a step. */
export interface Exit {
  /** What `view` calls it: `otherwise`, `branches.0`. */
  name: string;
  /** Where its target is written. */
  at: At;
  to?: string;
  /** It goes straight down; there is one of them. */
  main: boolean;
  /** Something is written on its line. */
  told: boolean;
  /** Without a target the flow is not finished; the others can be absent. */
  must: boolean;
}

type Out = Omit<Exit, 'main' | 'name'> & { name?: string };
const nameOf = (at: At) => (at.at(-1) === 'next' && at.length > 1 ? at.slice(0, -1) : at).join('.');
const must = (at: At, to: string | undefined, told = false): Out => ({ at, to, told, must: true });
/** Only there once somebody has set it. */
const may = (at: At, to: string | undefined): Out[] => (to === undefined ? [] : [{ at, to, told: true, must: false }]);

const OUT: Record<StepType, (s: Step) => Out[]> = {
  action: (s) => [must(['next'], s.next), ...Object.entries(s.refused ?? {}).flatMap(([code, to]) => may(['refused', code], to)), ...may(['failed'], s.failed)],
  find: (s) => [must(['next'], s.next), ...may(['none'], s.none), ...may(['failed'], s.failed)],
  decision: (s) => [must(['otherwise', 'next'], s.otherwise?.next, true), ...(s.branches ?? []).map((b, i) => must(['branches', i, 'next'], b.next, true))],
  approval: (s) => {
    const all = [...(s.outcomes ?? []).map((o, i) => must(['outcomes', i, 'next'], o.next, true)), ...may(['overdue', 'next'], s.overdue?.next)];
    return all.length > 1 ? all : all.map((e) => ({ ...e, told: false }));
  },
  wait: (s) => [must(['next'], s.next)],
  waitEvent: (s) => [must(['next'], s.next), ...may(['overdue', 'next'], s.overdue?.next)],
  parallel: (s) => (s.branches ?? []).map((b, i) => must(['branches', i, 'next'], b.next, true)),
  each: (s) => [must(['do'], s.do, true)],
  flow: (s) => [must(['next'], s.next), ...may(['stopped'], s.stopped)],
  undo: (s) => [must(['next'], s.next)],
  end: () => [],
};

export const known = (type: string): type is StepType => type in OUT;

/** The value at a place in a step; undefined where there is none. */
export const at = (thing: unknown, path: At): any => path.reduce((x: any, key) => x?.[key], thing);

/** The ways out of a step nobody here knows: `next`, `answers[].next`. */
function told(step: Step, kind?: Kind): Out[] {
  const outs = (kind?.exits ?? [{ at: 'next', main: true }]).flatMap((e) => {
    const [list, rest] = e.at.split('[].');
    const own = (path: At) => ({ at: path, to: at(step, path) as string | undefined, told: !e.main, must: !!e.main });
    if (rest === undefined) return [own(e.at.split('.'))];
    return ((at(step, list.split('.')) ?? []) as unknown[]).map((_, i) => ({ ...own([...list.split('.'), i, ...rest.split('.')]), told: true }));
  });
  return outs.filter((o) => o.must || o.to !== undefined);
}

/** The ways out, the one that goes straight down first. `straight` = the name of that one; without it, the usual one. */
export function exitsOf(step: Step, straight?: string, kinds?: Kinds): Exit[] {
  const outs = (known(step.type) ? OUT[step.type](step) : told(step, kinds?.get(step.type))).map((o) => ({ ...o, name: o.name ?? nameOf(o.at) }));
  const first = Math.max(0, outs.findIndex((o) => o.name === straight));
  return [outs[first], ...outs.filter((_, i) => i !== first)].filter(Boolean).map((o, i) => ({ ...o, main: i === 0 }));
}

/** Where the ways of a step that go on together meet again. */
export const joinOf = (step: Step): string | undefined => (step.type === 'parallel' || step.type === 'each' ? step.join : undefined);

/** It waits for somebody, for a moment, or for something to happen: a flow may come back to where it was over such a step. */
export const waits = (step: Step): boolean => ['approval', 'wait', 'waitEvent', 'flow'].includes(step.type);

/** Kinds by their name, with what the service says about them. */
export type Kinds = Map<string, Kind>;
export const kindsOf = (own: Kind[], catalog?: Pick<Catalog, 'steps'> | null): Kinds => {
  const kinds = new Map(own.map((k) => [k.type, k]));
  for (const k of catalog?.steps ?? []) {
    const mine = kinds.get(k.type);
    // what this app knows by itself it also draws and fills in by itself
    kinds.set(k.type, mine ? { ...mine, ...(k.title ? { title: k.title } : {}), ...(k.hint ? { hint: k.hint } : {}) } : k);
  }
  return kinds;
};

export const stepOf = (d: FlowDocument, id: string | null | undefined): Step | undefined => (id ? d.steps.find((s) => s.id === id) : undefined);
