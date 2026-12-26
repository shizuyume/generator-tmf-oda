/**
 * What the orchestrator finds in a flow before it is published (flow-api.md, 6), as far as somebody who puts one
 * together with the mock API meets it. What is empty is found by the canvas itself (src/flow/check.ts); the rest is
 * here only for the mock. The service has the last word.
 */
import { after, circles, graphOf, inside, isBuiltIn, knownAt } from '../src/flow/graph.ts';
import type { Graph } from '../src/flow/graph.ts';
import { contextOf, missing } from '../src/flow/check.ts';
import { joinOf } from '../src/flow/kinds.ts';
import { actionOf, eventOf, fieldAt } from '../src/flow/sources.ts';
import type { Here } from '../src/flow/sources.ts';
import type { Catalog, FlowDocument, Problem, Step } from '../src/flow/types.ts';

type Found = Omit<Problem, 'step'>;

/** Every piece of data a step reads, with where it is written. */
function readsOf(step: Step): { path: string; at: string; or: boolean; take: boolean; whole: boolean; rows?: string; event?: string }[] {
  const out: ReturnType<typeof readsOf> = [];
  const walk = (v: any, at: string, more: { rows?: string; event?: string }) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}.${i}`, more));
    else if (v && typeof v === 'object') {
      if (typeof v.from === 'string') out.push({ path: v.from, at, or: v.or !== undefined, take: !!v.take, whole: false, ...more });
      if (typeof v.field === 'string' && !Array.isArray(v.of)) out.push({ path: v.field, at, or: 'filled' in v, take: !!v.take || 'contains' in v, whole: false, ...more });
      if (typeof v.text === 'string') for (const [, path] of v.text.matchAll(/\{([^{}]+)\}/g)) out.push({ path, at, or: false, take: true, whole: false, ...more });
      const rows = v.each ?? v.some ?? v.every ?? v.none;
      if (typeof rows === 'string' && ('as' in v || 'where' in v)) out.push({ path: rows, at, or: false, take: true, whole: true, ...more });
      for (const [k, x] of Object.entries(v)) if (!['from', 'field', 'text', 'each', 'some', 'every', 'none'].includes(k)) walk(x, `${at}.${k}`, (k === 'as' || k === 'where') && typeof rows === 'string' ? { ...more, rows } : more);
    }
  };
  for (const key of ['input', 'where', 'branches', 'until', 'who', 'except', 'undo'] as const) if (step[key] !== undefined) walk(step[key], key, {});
  if (step.when) walk(step.when, 'when', { event: step.event });
  if (step.rows) out.push({ path: step.rows, at: 'rows', or: false, take: true, whole: true });
  for (const [i, x] of (step.show ?? []).entries()) out.push({ path: typeof x === 'string' ? x : x.field, at: `show.${i}`, or: true, take: true, whole: true });
  return out;
}

export function checkFlow(document: FlowDocument, catalog: Catalog): Problem[] {
  const ctx = contextOf(catalog, document, { kinds: new Map(), currency: 'IDR' });
  const g: Graph = graphOf(document);
  const found: Problem[] = missing(ctx).map((p) => p);
  const add = (step: string | null, code: string, level: Problem['level'], field?: string, params: Record<string, unknown> = {}) => found.push({ step, code, level, ...(field ? { field } : {}), ...(Object.keys(params).length ? { params } : {}) } as Problem);
  const title = (id: string) => g.steps.get(id)?.title ?? id;

  const ids = document.steps.map((s) => s.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) add(id, 'id-taken', 'error');
  if (document.steps.length > catalog.limits.steps) add(null, 'too-many', 'error', 'steps', { most: catalog.limits.steps });
  for (const s of document.steps) if (!g.reached.has(s.id)) add(s.id, 'unreachable', 'error');
  for (const round of circles(g)) add(round[0], 'loop', 'error', undefined, { steps: round });

  const branches = new Map<string, string>();
  for (const s of document.steps) {
    const join = joinOf(s);
    if (!join || !g.reached.has(s.id)) continue;
    const ways = inside(g, s.id);
    ways.forEach((own, i) => {
      for (const id of own) {
        branches.set(id, s.id);
        if (ways.some((other, j) => j !== i && other.has(id))) add(id, 'outside-branch', 'error', undefined, { title: title(id) });
        if (g.steps.get(id)!.type === 'end') add(id, 'end-in-branch', 'error');
      }
    });
  }

  for (const s of document.steps) {
    if (!g.reached.has(s.id)) continue;
    const own: Found[] = [];
    const say = (code: string, level: Problem['level'], field?: string, params?: Record<string, unknown>) => own.push({ code, level, ...(field ? { field } : {}), ...(params ? { params } : {}) });
    const rest = after(g, s.id);
    const leads = [...g.exits.get(s.id)!.map((e) => e.to), joinOf(s)];
    if (s.type !== 'end' && ![...rest].some((id) => g.steps.get(id)!.type === 'end' || g.exits.get(id)!.some((e) => isBuiltIn(e.to))) && !leads.some((to) => isBuiltIn(to)) && leads.some(Boolean)) say('no-end', 'error');

    const { sure, maybe } = knownAt(g, s.id);
    for (const r of readsOf(s)) {
      const here: Here = { catalog, graph: g, step: s.id, rows: r.rows, event: r.event };
      const from = /^steps\.([a-z][a-z0-9-]*)/.exec(r.path)?.[1];
      const data = fieldAt(here, r.path);
      if (from && g.steps.has(from) && !sure.has(from)) {
        if (!r.or) say('field-later', 'error', r.at, { title: data?.names.at(-1) ?? title(from), step: from });
        if (!maybe.has(from)) continue;
      }
      if (!data) say('field-unknown', 'error', r.at, { title: r.path });
      else if (data.many && !r.take && !r.whole) say('many-values', 'error', r.at, { title: data.names.at(-1) });
    }

    if (s.type === 'action') {
      const action = actionOf(catalog, s.action);
      if (action) {
        const open = action.refusals.filter((x) => !s.refused?.[x.code] && !s.refused?.other);
        if (open.length && !document.defaults?.refused) say('refusal-open', 'warning', 'refused', { refusals: open.map((x) => x.code) });
        const fails = [...rest].some((id) => ['action', 'approval', 'flow'].includes(g.steps.get(id)!.type)) || [...rest].some((id) => g.exits.get(id)!.some((e) => e.to === 'undo') || g.steps.get(id)!.type === 'undo');
        if ('never' in action.undo && s.undo === undefined && fails) say('undo-open', 'error', 'undo', { why: action.undo.never });
        if (action.retired) say('retired', 'warning', 'action', action.retired.instead ? { instead: action.retired.instead } : undefined);
        if (document.start?.event && action.emits?.includes(document.start.event)) say('starts-itself', 'warning', 'action', { action: s.action });
        for (const name of Object.keys(s.input ?? {})) if (!(name in action.input)) say('input-unknown', 'error', `input.${name}`, { title: name });
      }
    }
    if (s.type === 'approval' || s.type === 'waitEvent') {
      if (!s.due) say('due-open', 'warning', 'due');
      else if (!s.overdue) say('overdue-open', 'warning', 'overdue');
    }
    if (s.type === 'approval') {
      const roles = (who: Step['who']): string[] => (!who ? [] : 'any' in who ? who.any.flatMap(roles) : 'role' in who ? [who.role] : []);
      for (const role of roles(s.who)) if (role && !catalog.roles.some((r) => r.id === role)) say('who-unknown', 'error', 'who', { title: role });
    }
    if (s.type === 'decision') {
      const fields = (when: any): any[] => (!when ? [] : [...(when.all ?? when.any ?? []).flatMap(fields), ...(when.field ? [when] : [])]);
      const asked = (s.branches ?? []).flatMap((b) => fields(b.when)).filter((c) => c.filled !== undefined).map((c) => c.field);
      (s.branches ?? []).forEach((b, i) => {
        for (const c of fields(b.when)) {
          const data = fieldAt({ catalog, graph: g, step: s.id }, c.field);
          if (!data || c.filled !== undefined) continue;
          if (!asked.includes(c.field) && data.field.type !== 'choice' && !c.take) say('maybe-empty', 'warning', `branches.${i}.when`, { title: data.names.at(-1) });
          if (data.field.type === 'money' && ['atLeast', 'atMost', 'moreThan', 'lessThan', 'is'].some((k) => typeof c[k] === 'number')) say('unit-open', 'warning', `branches.${i}.when`, { title: data.names.at(-1) });
        }
      });
    }
    if (s.event && !eventOf(catalog, s.event)) say('event-gone', 'error', 'event');
    for (const f of own) if (!found.some((x) => x.step === s.id && x.code === f.code && x.field === f.field)) found.push({ ...f, step: s.id });
  }
  return found;
}
