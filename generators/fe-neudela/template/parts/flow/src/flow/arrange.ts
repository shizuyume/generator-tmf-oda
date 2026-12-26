import { joinOf } from './kinds';
import type { Exit } from './kinds';
import type { Graph } from './graph';
import { START } from './types';

// Where everything of a flow is drawn. The way straight on runs down on the left, the others to its right, and
// ways that meet come together above the next step. The height of a card is known beforehand, so nothing is
// measured on screen: the same flow always gives the same picture.
//
//   1. the ways: every way that ends gets an end of its own, right below its last step
//   2. how far down: below everything that leads there
//   3. which column: a branch is arranged once, then put as near to its step as it fits
//   4. the lines; where one would run through a card, the place where the ways meet moves down, and it begins anew

/** From one column to the next. */
export const PITCH = 280;
export const CARD = 240;
export const CARD_HEIGHT = 72;
/** A card that also says how things are. */
export const SAYS_HEIGHT = 28;
export const END_HEIGHT = 28;
/** From a card to where its ways part. */
const BUS = 14;
/** Between two steps. */
const PLAIN = 48;
/** The same where something is written on the line. */
const TOLD = 90;
/** Where ways meet, above the next step. */
const TRUNK = 52;
/** Around a card. */
const ROOM = 14;
/** Around what is done for every line of a list. */
const FRAME = 14;

export type Point = [number, number];

/** One line out of a step: a way of its own, or several that lead to the same place for the same reason. */
export interface Way {
  /** What it leads to in the picture: a step, or an end of its own. */
  to: string;
  /** What it leads to in the flow. */
  target?: string;
  exits: Exit[];
  main: boolean;
  told: boolean;
  /** To a step the process has been at before. */
  back: boolean;
}

export type PlaceKind =
  | 'step'
  /** Where a way ends: at a step of the kind `end`, or one of the targets every flow has. */
  | 'end'
  /** A way that leads nowhere yet. */
  | 'open'
  /** A way back to a step further up. */
  | 'again'
  /** Ways that are not shown now. */
  | 'folded';

export interface Place { x: number; y: number; h: number; kind: PlaceKind; target?: string; of?: string }
export interface Line extends Way { from: string; points: Point[]; label?: Point; plus: Point }
/** Where ways meet: a step put here is for all that come by. */
export interface Trunk { to: string; target?: string; plus: Point; joins: string[] }
/** What is done for every line of a list. */
export interface Frame { of: string; x: number; y: number; w: number; h: number }

export interface Arrangement {
  places: Map<string, Place>;
  lines: Line[];
  trunks: Trunk[];
  frames: Frame[];
  ways: Map<string, Way[]>;
  /** The step each hangs under. */
  owner: Map<string, string | null>;
  /** Steps in the order they are read: straight on first. */
  order: string[];
  columns: number;
  height: number;
}

export interface Look {
  heightOf: (id: string) => number;
  /** Steps whose ways are not shown, except the one straight on. */
  folded?: ReadonlySet<string>;
}

export function arrange(g: Graph, look: Look): Arrangement {
  /** How much further down ways have to meet, so that no line runs through a card. */
  const lower = new Map<string, number>();
  for (let round = 0; ; round += 1) {
    const picture = once(g, look, lower);
    const crossing = round < 12 ? crossed(picture, lower) : [];
    if (crossing.length === 0) return picture;
    for (const { to, by } of crossing) lower.set(to, Math.max(lower.get(to) ?? 0, by));
  }
}

function crossed({ places, lines }: Arrangement, lower: Map<string, number>) {
  const cards = [...places.values()];
  return lines.flatMap(({ to, points }) => {
    if (points.length < 4) return [];
    const [[x1, at], [x2]] = points.slice(-3, -1);
    const hit = cards.filter((c) => c.x > Math.min(x1, x2) && c.x < Math.max(x1, x2) && c.y - 6 < at && at < c.y + c.h + 6);
    return hit.length ? [{ to, by: (lower.get(to) ?? 0) + Math.max(...hit.map((c) => c.y + c.h)) + 18 - at }] : [];
  });
}

type Taken = [from: number, to: number, kind: 'card' | 'line' | 'across'];
/** A branch as it is arranged: what is taken in each column, and the ways out of it that still have to meet something. */
interface Shape { by: Taken[][]; cols: Map<string, number>; open: { c: number; at: number; to: string }[] }

function once(g: Graph, { heightOf, folded }: Look, lower: Map<string, number>): Arrangement {
  const { steps } = g;
  const isEnd = (id: string) => !steps.has(id) || steps.get(id)!.type === 'end';

  // ── 1. the ways ──
  const ways = new Map<string, Way[]>();
  const nodes = new Map<string, Omit<Place, 'x' | 'y'>>();
  const seen = new Map<string, 1 | 2>(); // 1 = on the way here, 2 = done
  const order: string[] = [];
  /** Where the ways of these steps meet, by what it is called in the picture. */
  const joins = new Map<string, string>();
  /** The joins around the step that is being looked at. */
  const inside: { join: string; of: string }[] = [];
  const small = (id: string, kind: PlaceKind, more: Partial<Place>) => {
    if (nodes.has(id)) return;
    nodes.set(id, { h: END_HEIGHT, kind, ...more });
    ways.set(id, []);
    order.push(id);
    seen.set(id, 2);
  };

  /** It is only drawn for the way that leads to it: an end, or a way back. */
  const nodeIs = (to: string, target: string | undefined) => target !== undefined && to !== target;
  /**
   * Several answers or refusals that lead to the same place are one line. The ways of a decision are not, unless
   * they begin something that is only theirs: on each of them something else can come yet.
   */
  const together = (id: string, target: string | undefined): boolean => {
    const type = steps.get(id)?.type;
    if (target === undefined || type === undefined || type === 'parallel') return false;
    return type !== 'decision' || (!isEnd(target) && g.into.get(target)!.every((a) => a.from === id && !a.exit.main));
  };

  const visit = (id: string) => {
    seen.set(id, 1);
    nodes.set(id, { h: heightOf(id), kind: 'step' });
    const join = steps.has(id) ? joinOf(steps.get(id)!) : undefined;
    const closed = !!folded?.has(id);
    const all = g.exits.get(id)!;
    const shown = closed && join === undefined ? all.filter((e) => e.main) : closed ? [] : all;
    const own: Way[] = [];
    const add = (to: string, target: string | undefined, exit: Exit) => {
      const known = exit.main ? undefined : own.find((w) => !w.main && w.target === target && together(id, target));
      if (known) {
        known.exits.push(exit);
        known.told ||= exit.told;
        return;
      }
      // an end belongs to one way only
      const at = nodeIs(to, target) && own.some((w) => w.to === to) ? `${to}:${exit.name}` : to;
      own.push({ to: at, target, exits: [exit], main: exit.main, told: exit.told, back: false });
    };

    // the ways of a step that go on together meet below all of them, so that place is known first
    if (join !== undefined) {
      const at = isEnd(join) ? `${join}@${id}` : seen.get(join) === 1 ? `${join}<${id}` : join;
      if (at !== join) small(at, isEnd(join) ? 'end' : 'again', { target: join });
      else if (!seen.has(join)) visit(join);
      joins.set(id, at);
      inside.push({ join, of: id });
    }
    for (const e of shown) {
      const meet = [...inside].reverse().find((x) => x.join === e.to);
      if (!e.to) add(`${id}:${e.name}`, undefined, e);
      else if (meet) add(joins.get(meet.of)!, e.to, e);
      else if (isEnd(e.to)) add(`${e.to}@${id}`, e.to, e);
      else if (seen.get(e.to) === 1) add(`${e.to}<${id}`, e.to, e);
      else add(e.to, e.to, e);
    }
    if (closed) {
      const rest = all.filter((e) => !shown.includes(e));
      if (join !== undefined) add(joins.get(id)!, join, { name: 'join', at: ['join'], to: join, main: true, told: false, must: true });
      if (rest.length) own.push({ to: `+${id}`, exits: rest, main: own.length === 0, told: false, back: false });
    }
    if (own.length && !own.some((w) => w.main)) own[0].main = true;
    ways.set(id, own);
    for (const w of own) {
      if (!seen.has(w.to)) {
        if (w.to === `+${id}`) small(w.to, 'folded', { of: id });
        else if (w.target === undefined) small(w.to, 'open', { of: id });
        else if (w.to.startsWith(`${w.target}<`)) small(w.to, 'again', { target: w.target });
        else if (isEnd(w.target)) small(w.to, 'end', { target: w.target });
        else visit(w.to);
      }
      w.back = nodes.get(w.to)!.kind === 'again';
    }
    if (join !== undefined) inside.pop();
    seen.set(id, 2);
    order.push(id);
  };
  visit(START);
  order.reverse(); // every step after all that lead to it

  // ── each step hangs under the first way that reaches it, the way straight on before the others ──
  const owner = new Map<string, string | null>([[START, null]]);
  /** The way each hangs on. */
  const held = new Map<string, Way>();
  const claim = (id: string) => {
    const own = ways.get(id)!;
    const join = joins.get(id);
    const mine = join !== undefined && !owner.has(join) ? join : undefined;
    if (mine !== undefined) owner.set(mine, id); // not to its last step: what comes after it is not a part of it
    for (const w of [...own.filter((x) => x.main), ...own.filter((x) => !x.main)]) {
      if (owner.has(w.to)) continue;
      owner.set(w.to, id);
      held.set(w.to, w);
      claim(w.to);
    }
    if (mine !== undefined) claim(mine);
  };
  claim(START);
  const under = new Map<string, string[]>();
  for (const [id, by] of owner) if (by !== null) under.set(by, [...(under.get(by) ?? []), id]);
  /** Everything that hangs under a step, up to where its ways meet. */
  const partsOf = (id: string): string[] => {
    const found: string[] = [];
    const open = (under.get(id) ?? []).filter((x) => x !== joins.get(id));
    while (open.length) {
      const next = open.pop()!;
      found.push(next);
      open.push(...(under.get(next) ?? []));
    }
    return found;
  };
  const partOf = new Map<string, string[]>();
  for (const [id, join] of joins) if (owner.get(join) === id) partOf.set(id, partsOf(id));

  // ── 2. how far down ──
  const into = new Map<string, { from: string; way: Way }[]>([...nodes.keys()].map((id) => [id, []]));
  for (const id of order) for (const way of ways.get(id)!) into.get(way.to)!.push({ from: id, way });
  const met = new Map<string, string[]>();
  for (const [id, join] of joins) met.set(join, [...(met.get(join) ?? []), id]);
  const place = new Map(order.map((id, i) => [id, i]));
  const y = new Map<string, number>();
  const below = (id: string) => y.get(id)! + nodes.get(id)!.h;
  const parts = (id: string) => ways.get(id)!.length > 1;
  const gap = (id: string, w: Way) => (parts(id) || w.told ? TOLD : PLAIN);
  const isMeeting = (id: string) => into.get(id)!.length > 1 || met.has(id);
  for (const id of order) {
    const above = into.get(id)!.map(({ from, way }) => below(from) + gap(from, way));
    for (const of of met.get(id) ?? []) {
      above.push(below(of) + PLAIN);
      for (const x of partOf.get(of) ?? []) if (place.get(x)! < place.get(id)!) above.push(below(x) + FRAME + 4);
    }
    y.set(id, above.length === 0 ? 0 : Math.max(...above) + (isMeeting(id) ? TRUNK + (lower.get(id) ?? 0) : 0));
  }
  const meetOf = (id: string) => y.get(id)! - TRUNK + 2;

  // ── 3. which column ──
  const slot = (id: string, w: Way) => `${id}>${w.exits[0].name}`;
  const take = (s: Shape, c: number, from: number, to: number, kind: Taken[2]) => { (s.by[c] ??= []).push([from, to, kind]); };
  const clash = ([a, b, k]: Taken, [c, d, l]: Taken) => a < d && c < b && (k === 'across' ? l === 'card' : l === 'across' ? k === 'card' : true);
  const fits = (s: Shape, t: Shape, k: number) => t.by.every((own, c) => !s.by[c + k] || own.every((p) => !s.by[c + k].some((q) => clash(p, q))));
  const between = (c1: number, c2: number) => Array.from({ length: Math.max(0, Math.abs(c1 - c2) - 1) }, (_, i) => Math.min(c1, c2) + 1 + i);
  const clear = (s: Shape, c1: number, c2: number, at: number) => between(c1, c2).every((c) => !s.by[c]?.some(([a, b, kind]) => kind === 'card' && a < at + 4 && at - 4 < b));
  const across = (s: Shape, c1: number, c2: number, at: number) => between(c1, c2).forEach((c) => take(s, c, at - 4, at + 4, 'across'));
  const merge = (s: Shape, t: Shape, k: number) => {
    t.by.forEach((own, c) => { s.by[c + k] = [...(s.by[c + k] ?? []), ...own]; });
    for (const [id, c] of t.cols) s.cols.set(id, c + k);
    s.open.push(...t.open.map((o) => ({ ...o, c: o.c + k })));
    s.open = s.open.filter((o) => {
      if (!s.cols.has(o.to)) return true;
      across(s, o.c, s.cols.get(o.to)!, o.at);
      return false;
    });
  };
  const frames: Frame[] = [];
  const build = (id: string): Shape => {
    const s: Shape = { by: [], cols: new Map([[id, 0]]), open: [] };
    const own = ways.get(id)!;
    const hangs = (w: Way) => held.get(w.to) === w;
    /** The line down in its own column, to its step or to where it meets others. */
    const down = (t: Shape, w: Way, from: number) => {
      take(t, 0, from, hangs(w) ? y.get(w.to)! - ROOM : meetOf(w.to), 'line');
      if (hangs(w)) merge(t, build(w.to), 0);
      else t.open.push({ c: 0, at: meetOf(w.to), to: w.to });
      return t;
    };
    take(s, 0, y.get(id)! - ROOM, below(id) + ROOM, 'card');
    const main = own.find((w) => w.main);
    if (main) down(s, main, below(id) + ROOM);
    const bus = below(id) + BUS;
    const branches = own.filter((w) => !w.main).map((w) => down({ by: [], cols: new Map(hangs(w) ? [] : [[slot(id, w), 0]]), open: [] }, w, bus));
    const set = (t: Shape) => {
      const can = (k: number, strict: boolean) => fits(s, t, k) && (!strict || (clear(s, 0, k, bus) && t.open.every((o) => clear(s, s.cols.get(o.to) ?? -1, k + o.c, o.at))));
      let k = 1;
      while (k <= s.by.length && !can(k, true)) k += 1;
      if (!can(k, true)) {
        k = 1;
        while (!can(k, false)) k += 1;
      }
      merge(s, t, k);
      across(s, 0, k, bus);
    };
    const join = joins.get(id);
    const step = steps.get(id);
    const mine = join !== undefined && owner.get(join) === id;
    // what comes back to the way straight on is nearer than what ends by itself: its line home crosses nothing
    const [home, away] = [branches.filter((b) => b.open.length > 0), branches.filter((b) => b.open.length === 0)];
    if (mine) {
      // all of it is inside; what comes after it is below, and nothing else may come in between
      [...home, ...away].forEach(set);
      if (step?.type === 'each' && !folded?.has(id)) {
        const own2 = partOf.get(id)!.filter((x) => s.cols.has(x));
        const [top, bottom] = [below(id) + BUS + 20, Math.max(meetOf(join) - 8, ...own2.map((x) => below(x) + FRAME))];
        const last = Math.max(0, ...own2.map((x) => s.cols.get(x)!));
        for (let c = 0; c <= last; c += 1) take(s, c, top, bottom, 'card');
        frames.push({ of: id, x: 0, y: top, w: last, h: bottom - top }); // the columns are not known yet
      }
      merge(s, build(join), 0);
    } else [...home, ...away].forEach(set);
    return s;
  };
  const { cols } = build(START);
  const places = new Map<string, Place>([...nodes].map(([id, n]) => [id, { ...n, x: cols.get(id)! * PITCH, y: y.get(id)! }]));

  /** How many frames are inside this one: each needs a little more room. */
  const deep = (f: Frame): number => Math.max(0, ...frames.filter((x) => x !== f && partOf.get(f.of)!.includes(x.of)).map((x) => deep(x) + 1));
  const framed = frames.map((f) => {
    const pad = Math.min(FRAME + 4 * deep(f), 19);
    return { of: f.of, x: places.get(f.of)!.x - CARD / 2 - pad, y: f.y, w: f.w * PITCH + CARD + 2 * pad, h: f.h };
  });

  // ── 4. the lines, their words, and where a step can be added on the part that is theirs alone ──
  const lines: Line[] = [];
  for (const id of order) {
    for (const w of ways.get(id)!) {
      const [from, to] = [places.get(id)!, places.get(w.to)!];
      const x = held.get(w.to) === w ? to.x : w.main ? from.x : cols.get(slot(id, w))! * PITCH;
      const bus = below(id) + BUS;
      const points: Point[] = [[from.x, below(id)]];
      if (x !== from.x) points.push([from.x, bus], [x, bus]);
      if (x !== to.x) points.push([x, meetOf(w.to)], [to.x, meetOf(w.to)]);
      points.push([to.x, to.y]);
      const top = parts(id) || w.told ? bus + 8 : below(id) + 8;
      lines.push({ ...w, from: id, points, ...(w.told ? { label: [x, top + 12] as Point } : {}), plus: [x, w.told ? top + 42 : top + 16] });
    }
  }
  const trunks = [...nodes.keys()].filter(isMeeting).map((id): Trunk => ({ to: id, target: nodes.get(id)!.kind === 'step' ? id : nodes.get(id)!.target, plus: [places.get(id)!.x, places.get(id)!.y - 26], joins: met.get(id) ?? [] }));
  const all = [...places.values()];
  return {
    places, lines, trunks, frames: framed, ways, owner,
    order: order.filter((id) => nodes.get(id)!.kind === 'step'),
    columns: Math.max(...all.map((p) => p.x)) / PITCH + 1,
    height: Math.max(...all.map((p) => p.y + p.h)),
  };
}
