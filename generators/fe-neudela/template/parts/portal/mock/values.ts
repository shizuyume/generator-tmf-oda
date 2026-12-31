/**
 * Paths, values and conditions of flows and of the simple actions of the front door (flow-api.md, 1), over records in
 * the names of the pages: an amount is a number next to its unit there. And the moments of the examples, which
 * `tmfgen solution run --seed` reads by the same rule. Only for `npm run dev:mock`, and that.
 */
type Rec = Record<string, any>;

export const iso = (ms: number) => new Date(ms).toISOString();
const SPANS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
export const spanOf = (text: unknown): number | null => { const [, n, unit] = /^(\d+)([mhdw])$/.exec(String(text ?? '')) ?? []; return n ? Number(n) * SPANS[unit] : null; };

export const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
/** A record in the names of the pages, without what only the mock keeps for writing it back. */
export const clean = (v: any): any => (Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__raw').map(([k, x]) => [k, clean(x)])) : v);

/** What a place in a process holds: `start.customer`, `steps.reserve.record.id`, `item.quantity`. A list gives all of its rows. */
export function read(scope: Rec, path: string): any {
  let here: any = scope;
  for (const key of path.split('.')) {
    if (Array.isArray(here)) here = here.flatMap((row) => { const x = row?.[key]; return x === undefined ? [] : [x].flat(); });
    else here = here?.[key];
  }
  return here;
}
export const taken = (value: any, take?: string) => {
  if (!take || !Array.isArray(value)) return value;
  const numbers = value.map(Number).filter((n) => !Number.isNaN(n));
  switch (take) {
    case 'first': return value[0];
    case 'last': return value.at(-1);
    case 'count': return value.length;
    case 'sum': return numbers.reduce((a, b) => a + b, 0);
    case 'min': return numbers.length ? Math.min(...numbers) : undefined;
    case 'max': return numbers.length ? Math.max(...numbers) : undefined;
    default: return value;
  }
};
const plainText = (v: any): string => (v && typeof v === 'object' ? String(v.name ?? v.title ?? v.id ?? '') : String(v ?? ''));
/** An input of a step: written as is, read from a place, words with places in them, a record, or a row for every one. */
export function valueOf(spec: any, scope: Rec): any {
  if (spec === null || typeof spec !== 'object') return spec;
  if ('from' in spec) {
    let value = taken(read(scope, spec.from), spec.take);
    if (isEmpty(value) && 'or' in spec) value = spec.or;
    const plus = spanOf(spec.plus) ?? (spanOf(spec.minus) === null ? null : -spanOf(spec.minus)!);
    return plus !== null && !Number.isNaN(Date.parse(value)) ? iso(Date.parse(value) + plus) : value;
  }
  if ('text' in spec) return String(spec.text).replace(/\{([^}]+)\}/g, (_, path: string) => plainText(taken(read(scope, path.trim()), undefined)));
  if ('each' in spec) {
    const rows = read(scope, spec.each);
    return (Array.isArray(rows) ? rows : []).map((item) => {
      const own = { ...scope, item };
      return typeof spec.as === 'object' && !('from' in spec.as) ? Object.fromEntries(Object.entries(spec.as).map(([k, x]) => [k, valueOf(x, own)])) : valueOf(spec.as, own);
    });
  }
  if ('value' in spec) return spec.value;
  return spec;
}

// ── conditions (flow-api.md, 1): true, false, or null when they cannot be judged ──

export const numberIn = (v: any) => (v && typeof v === 'object' ? Number(v.value ?? v.amount) : typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
export const unitIn = (v: any) => (v && typeof v === 'object' ? v.unit ?? v.units : undefined);
export const sideOf = (side: any, scope: Rec) => (side && typeof side === 'object' && 'from' in side ? taken(read(scope, side.from), side.take) : side && typeof side === 'object' && 'value' in side ? side.value : side);
export const idIn = (v: any) => (v && typeof v === 'object' ? String(v.id ?? '') : String(v));
export const OPERATORS = ['filled', 'is', 'isNot', 'in', 'notIn', 'contains', 'atLeast', 'atMost', 'moreThan', 'lessThan', 'between', 'before', 'after', 'on'];

export function compare(c: Rec, scope: Rec): boolean | null {
  const op = OPERATORS.find((o) => o in c);
  if (!op) return null;
  const raw = taken(read(scope, c.field), c.take);
  if (op === 'filled') return c.filled === !isEmpty(raw);
  if (isEmpty(raw)) return false;
  if (Array.isArray(raw) && op !== 'contains') return null;
  const other = sideOf(c[op], scope);
  switch (op) {
    case 'is': case 'isNot': { const same = idIn(raw) === idIn(other); return op === 'is' ? same : !same; }
    case 'in': case 'notIn': { const inside = [other].flat().some((x) => idIn(x) === idIn(raw)); return op === 'in' ? inside : !inside; }
    case 'contains': return Array.isArray(raw) ? raw.some((x) => idIn(x) === idIn(other)) : String(raw).includes(String(other));
    case 'before': case 'after': case 'on': {
      const [a, b] = [Date.parse(raw), Date.parse(other)];
      if (Number.isNaN(a) || Number.isNaN(b)) return null;
      return op === 'before' ? a < b : op === 'after' ? a > b : new Date(a).toDateString() === new Date(b).toDateString();
    }
    default: {
      const value = numberIn(raw);
      const unit = read(scope, `${c.field}Unit`) ?? unitIn(raw);
      const sides = op === 'between' ? [other].flat().map((x) => sideOf(x, scope)) : [other];
      if (Number.isNaN(value) || sides.some((s) => Number.isNaN(numberIn(s)))) return null;
      if (sides.some((s) => unitIn(s) && unit && unitIn(s) !== unit)) return null;
      const [low, high] = sides.map(numberIn);
      return op === 'atLeast' ? value >= low : op === 'atMost' ? value <= low : op === 'moreThan' ? value > low : op === 'lessThan' ? value < low : value >= low && value <= high;
    }
  }
}
export function holds(w: Rec | undefined, scope: Rec): boolean | null {
  if (!w) return true;
  const all = (list: (boolean | null)[], every: boolean) => (list.includes(null) ? null : every ? list.every(Boolean) : list.some(Boolean));
  if (w.all) return all(w.all.map((x: Rec) => holds(x, scope)), true);
  if (w.any) return all(w.any.map((x: Rec) => holds(x, scope)), false);
  for (const kind of ['some', 'every', 'none']) {
    if (!(kind in w)) continue;
    const rows = read(scope, w[kind]);
    if (!Array.isArray(rows)) return null;
    const each = rows.map((item) => holds(w.where, { ...scope, item }));
    if (each.includes(null)) return null;
    if (kind === 'some') return each.some(Boolean);
    return kind === 'every' ? rows.length > 0 && each.every(Boolean) : !each.some(Boolean);
  }
  return compare(w, scope);
}
export const comparisons = (w: Rec | undefined): Rec[] => (!w ? [] : w.all ? w.all.flatMap(comparisons) : w.any ? w.any.flatMap(comparisons) : 'field' in w ? [w] : comparisons(w.where));

// ── examples ──

/** `-3d 09:12`, `+2d`, `-40m`: a moment from now on, so that the examples never grow old. */
export function momentOf(text: string, now = new Date()): string | null {
  const [, much, unit, clock] = /^([+-]\d+)([dhm])(?: (\d\d:\d\d))?$/.exec(text) ?? [];
  if (!much) return null;
  const at = new Date(now);
  if (unit === 'd') at.setDate(at.getDate() + Number(much));
  else at.setTime(at.getTime() + Number(much) * (unit === 'h' ? 3_600_000 : 60_000));
  if (clock) at.setHours(Number(clock.slice(0, 2)), Number(clock.slice(3)), 0, 0);
  // what was done today was not done later today
  if (Number(much) <= 0 && at > now) at.setTime(now.getTime() - 60_000 * (1 + (Number(clock?.slice(3) ?? 0) % 50)));
  return at.toISOString();
}
/** Every such moment in an example. */
export const dated = (value: any): any => {
  if (typeof value === 'string') return momentOf(value) ?? value;
  if (Array.isArray(value)) return value.map(dated);
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dated(v)])) : value;
};
