import { calledAt } from './sources';
import { at } from './say';
import type { Ctx } from './say';
import type { Step } from './types';

/** Every way to data in a step. */
export function pathsIn(thing: unknown, key = ''): string[] {
  if (typeof thing === 'string') {
    if (['from', 'field', 'each', 'some', 'every', 'none', 'rows'].includes(key) && /^(start|steps|item|event|run|now)/.test(thing)) return [thing];
    return key === 'text' ? [...thing.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]) : [];
  }
  if (Array.isArray(thing)) return thing.flatMap((x) => (typeof x === 'string' && key === 'show' ? [x] : pathsIn(x, key)));
  if (thing && typeof thing === 'object') return Object.entries(thing).flatMap(([k, v]) => (key === 'match' && typeof v === 'string' ? [v] : k === 'none' && typeof v === 'string' && !v.includes('.') ? [] : pathsIn(v, k)));
  return [];
}

/** Which other steps read what some steps leave behind, and what of it. */
export function usesOf(ctx: Ctx, ids: ReadonlySet<string>): { step: Step; what: string }[] {
  const seen = new Set<string>();
  return ctx.graph.document.steps.filter((s) => !ids.has(s.id)).flatMap((step) => pathsIn(step).flatMap((path) => {
    const from = /^steps\.([a-z0-9-]+)/.exec(path)?.[1];
    if (!from || !ids.has(from) || seen.has(`${step.id} ${path}`)) return [];
    seen.add(`${step.id} ${path}`);
    return [{ step, what: calledAt(at(ctx, step.id), path)?.name ?? path }];
  }));
}

/** The fields of what starts the flow that anything in it reads: what a made-up example needs. */
export function readsOfStart(ctx: Ctx): string[] {
  const d = ctx.graph.document;
  const all = [...pathsIn(d.start), ...d.steps.flatMap((s) => pathsIn(s)), ...(d.stop ?? []).flatMap((s) => pathsIn(s))];
  return [...new Set(all.filter((p) => p.startsWith('start.')).map((p) => p.slice(6)))];
}
