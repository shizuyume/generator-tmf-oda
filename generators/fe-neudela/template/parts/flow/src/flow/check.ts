import { graphOf, isBuiltIn } from './graph';
import { exitsOf, known } from './kinds';
import { titleOf, spanWords } from './say';
import type { Ctx } from './say';
import { actionOf, componentOf, eventOf, queryOf } from './sources';
import { WORDS } from './text';
import { OPERATORS, START } from './types';
import type { Action, Catalog, Field, FlowDocument, Inputs, Problem, Step, Undoing, Value, When, Who } from './types';

// What is still empty, found while somebody fills it in. Everything else is found by the service, which says it
// with every save: the rules of a flow are written down in one place only.

const empty = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);

/** An input that says nothing yet: no data, no words. */
function emptyValue(value: Value | Inputs | undefined): boolean {
  if (empty(value)) return true;
  if (typeof value !== 'object') return false;
  if ('from' in value!) return empty(value.from);
  if ('text' in value!) return empty((value as { text: string }).text);
  if ('value' in value!) return empty((value as { value: unknown }).value);
  return 'each' in value! && empty(value.each);
}

/** A condition of which a part is not chosen yet. */
export function openRule(when: When | undefined): boolean {
  if (!when) return true;
  if ('all' in when || 'any' in when) {
    const parts = 'all' in when ? when.all : when.any;
    return parts.length === 0 || parts.some(openRule);
  }
  if ('where' in when) return empty('some' in when ? when.some : 'every' in when ? when.every : when.none) || openRule(when.where);
  const operator = OPERATORS.find((o) => o in when);
  if (empty(when.field) || !operator) return true;
  const side = when[operator];
  return operator === 'filled' ? false : Array.isArray(side) ? side.length === 0 || side.some((x) => emptyValue(x as Value)) : emptyValue(side as Value);
}

const openWho = (who: Who | undefined): boolean => !who || ('any' in who ? who.any.length === 0 || who.any.some(openWho) : 'role' in who ? empty(who.role) : emptyValue(who.person as Value));

type Found = Omit<Problem, 'step' | 'level'> & { level?: Problem['level'] };

function inputsOf(at: string, given: Inputs | undefined, wanted: Record<string, Field>): Found[] {
  return Object.entries(wanted).flatMap(([name, field]): Found[] => {
    if (field.hidden) return [];
    const value = given?.[name];
    if (field.required && emptyValue(value)) return [{ field: `${at}.${name}`, code: 'input-required', params: { title: field.title } }];
    if (field.type !== 'list' || typeof value !== 'object' || !('each' in value)) return [];
    return Object.entries(field.of ?? {}).flatMap(([key, part]): Found[] => (part.required && emptyValue((value.as as Inputs | undefined)?.[key])
      ? [{ field: `${at}.${name}.as.${key}`, code: 'input-required', params: { title: `${part.title} (${field.title})` } }] : []));
  });
}

function inStep(ctx: Ctx, step: Step): Found[] {
  const { catalog } = ctx;
  const T = WORDS.change.field;
  const missing = (field: string, title: string): Found => ({ field, code: 'input-required', params: { title } });
  switch (step.type) {
    case 'action': {
      if (!step.action) return [{ field: 'action', code: 'action-missing' }];
      const action = actionOf(catalog, step.action);
      if (!action) return catalog ? [{ field: 'action', code: 'action-gone', params: { title: step.title, instead: likeAction(catalog, step)?.[0] } }] : [];
      return inputsOf('input', step.input, action.input);
    }
    case 'find': {
      if (!step.find) return [{ field: 'find', code: 'find-missing' }];
      return catalog && !queryOf(catalog, step.find) ? [{ field: 'find', code: 'find-gone' }] : [];
    }
    case 'decision': return [
      ...((step.branches ?? []).length < 1 ? [{ field: 'branches', code: 'branch-missing' }] : []),
      ...(step.branches ?? []).flatMap((b, i) => (openRule(b.when) ? [missing(`branches.${i}.when`, WORDS.change.rule(b.title || WORDS.way(i + 1)))] : [])),
    ];
    case 'approval': return [
      ...(openWho(step.who) ? [{ field: 'who', code: 'who-missing' }] : []),
      ...((step.outcomes ?? []).length < 1 ? [{ field: 'outcomes', code: 'outcome-missing' }] : []),
    ];
    case 'wait': return step.for || (step.until && !empty(step.until.from)) ? [] : [missing('for', T.for)];
    case 'waitEvent': {
      if (!step.event) return [{ field: 'event', code: 'event-missing' }];
      if (catalog && !eventOf(catalog, step.event)) return [{ field: 'event', code: 'event-gone' }];
      return [...(empty(Object.values(step.match ?? {})[0]) ? [{ field: 'match', code: 'match-missing' }] : []), ...(step.when && openRule(step.when) ? [missing('when', T.when)] : [])];
    }
    case 'parallel': return [...((step.branches ?? []).length < 2 ? [{ field: 'branches', code: 'branch-missing' }] : []), ...(step.join ? [] : [{ field: 'join', code: 'no-join' }])];
    case 'each': return [...(step.rows ? [] : [missing('rows', T.rows)]), ...(step.join ? [] : [{ field: 'join', code: 'no-join' }])];
    case 'flow': {
      if (!step.flow) return [{ field: 'flow', code: 'flow-missing' }];
      const flow = catalog?.flows.find((f) => f.id === step.flow);
      if (!flow) return catalog ? [{ field: 'flow', code: 'flow-gone' }] : [];
      return inputsOf('input', step.input, Object.fromEntries((flow.ask ?? []).map((a) => [a.name, { ...a, title: a.title ?? a.name } as Field])));
    }
    default: {
      const parts = known(step.type) ? [] : ctx.kinds.get(step.type)?.parts ?? [];
      return parts.filter((p) => p.required && empty(p.at.split('.').reduce((x: any, key) => x?.[key], step))).map((p) => missing(p.at, p.title));
    }
  }
}

/** Everything that is still empty, step by step in the order of the flow. */
export function missing(ctx: Ctx): Problem[] {
  const { document: d, steps, reached } = ctx.graph;
  const found: Problem[] = [];
  const add = (step: string | null, all: Found[]) => found.push(...all.map((f) => ({ level: 'error' as const, ...f, step })));
  const { event, manual, schedule, when } = d.start ?? {};
  add(null, [
    ...(event || manual || schedule ? [] : [{ field: 'start', code: 'start-missing' }]),
    ...(ctx.graph.exits.get(START)![0].to ? [] : [{ field: 'start.next', code: 'start-missing' }]),
    ...(event && ctx.catalog && !eventOf(ctx.catalog, event) ? [{ field: 'start.event', code: 'event-gone' }] : []),
    ...(when && openRule(when) ? [{ field: 'start.when', code: 'input-required', params: { title: WORDS.change.field.when } }] : []),
    ...(d.stop ?? []).flatMap((s, i) => (empty(s.event) ? [{ field: `stop.${i}.event`, code: 'event-missing' }] : [])),
  ]);
  for (const step of d.steps) {
    if (!reached.has(step.id)) continue; // whatever nobody comes to is said as such
    add(step.id, [
      ...inStep(ctx, step),
      ...exitsOf(step, undefined, ctx.kinds).flatMap((e): Found[] => (!e.to
        ? [{ field: e.at.join('.'), code: 'next-missing', params: e.told && e.at.length > 1 ? { title: wayTitle(step, e.at) } : {} }]
        : isBuiltIn(e.to) || steps.has(e.to) ? [] : [{ field: e.at.join('.'), code: 'step-missing' }])),
      ...(empty(step.title) && step.type !== 'end' ? [{ field: 'title', code: 'title-missing', level: 'warning' as const }] : []),
    ]);
  }
  return found;
}

const wayTitle = (step: Step, at: (string | number)[]) => {
  const [part, i] = at;
  const own = part === 'branches' ? step.branches?.[Number(i)]?.title : part === 'outcomes' ? step.outcomes?.[Number(i)]?.title : part === 'otherwise' ? step.otherwise?.title ?? WORDS.out.otherwise : undefined;
  return own || (part === 'branches' ? WORDS.way(Number(i) + 1) : titleOf(step));
};

/** What this canvas looks for by itself: for these the last word of the service is out of date as soon as something changes. */
const OWN = new Set(['start-missing', 'next-missing', 'step-missing', 'branch-missing', 'outcome-missing', 'action-missing', 'event-missing', 'find-missing', 'flow-missing', 'action-gone', 'event-gone', 'find-gone', 'flow-gone', 'input-required', 'match-missing', 'who-missing', 'title-missing', 'no-join']);

/** Both together: what is empty now, and what the service found in what was saved last (`about`), where that is still as it was. */
export function problemsOf(ctx: Ctx, service: Problem[] = [], about?: FlowDocument): Problem[] {
  const own = missing(ctx);
  const same = (id: string) => about === undefined || about === ctx.graph.document || JSON.stringify(about.steps.find((s) => s.id === id)) === JSON.stringify(ctx.graph.steps.get(id));
  // without a catalog this canvas cannot tell what an action asks for. What the service finds where this canvas does not
  // look (what stops the flow, where branches meet) keeps it from being published all the same, so it is shown while
  // the flow is as the service saw it
  const seen = about === undefined || about === ctx.graph.document;
  const more = service.filter((p) => (!OWN.has(p.code) || !ctx.catalog || (seen && !own.some((o) => o.step === p.step && o.code === p.code))) && (p.step === null || (ctx.graph.steps.has(p.step) && same(p.step))) && !own.some((o) => o.step === p.step && o.code === p.code && o.field === p.field));
  const order = new Map([null, ...ctx.graph.document.steps.map((s) => s.id)].map((id, i) => [id, i]));
  return [...own, ...more].sort((a, b) => Number(a.level === 'warning') - Number(b.level === 'warning') || order.get(a.step)! - order.get(b.step)!);
}

// ── how it is put right ──

export interface Fix {
  label: string;
  /** Opens the step, at this input of it. */
  field?: string;
  /** Or changes the flow at once. */
  change?: (d: FlowDocument) => FlowDocument;
  /** The step itself is to go. */
  remove?: boolean;
}

const patched = (id: string, patch: (s: Step) => Step) => (d: FlowDocument): FlowDocument => ({ ...d, steps: d.steps.map((s) => (s.id === id ? patch(s) : s)) });

export function fixesOf(ctx: Ctx, p: Problem): Fix[] {
  const A = WORDS.wrong.act;
  const field = p.field ?? undefined;
  const open = (label: string, where = field): Fix => ({ label, field: where });
  const undo = (label: string, value: Undoing): Fix => ({ label, field: 'undo', change: patched(p.step!, (s) => ({ ...s, undo: value })) });
  switch (p.code) {
    case 'input-required': return [open(p.params?.title ? WORDS.wrong.fill(String(p.params.title)) : WORDS.wrong.fix)];
    case 'action-gone': {
      const like = p.step && ctx.catalog ? likeAction(ctx.catalog, ctx.graph.steps.get(p.step)!) : undefined;
      const name = like?.[0] ?? (typeof p.params?.instead === 'string' && actionOf(ctx.catalog, p.params.instead) ? p.params.instead : undefined);
      return [...(name ? [{ label: A.replace(actionOf(ctx.catalog, name)!.title), field: 'action', change: patched(p.step!, (s) => withAction(ctx.catalog, s, name)) }] : []), open(A.other, 'action')];
    }
    case 'unreachable': return [open(A.connect), { label: A.remove, remove: true }];
    case 'field-later': return [open(A.instead)];
    case 'many-values': return [open(A.pick)];
    case 'undo-open': return [undo(A.byHand, { by: ctx.graph.document.owner ?? { role: '' }, text: '' }), undo(A.leave, 'none')];
    case 'undo-blocked': return [undo(A.leave, 'none')];
    case 'refusal-open': return [open(A.own, 'refused')];
    case 'due-open': return [open(A.limit, 'due')];
    case 'overdue-open': return [open(A.time, 'overdue')];
    case 'title-missing': return [open(A.name, 'title')];
    case 'loop': return [open(A.circle)];
    default: return [open(WORDS.wrong.fix)];
  }
}

const wordsOf = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** The action of the same part of the app that is most like one that is gone. */
export function likeAction(catalog: Catalog, step: Step): [string, Action] | undefined {
  const component = componentOf(catalog, step.action);
  const old = wordsOf(`${step.title ?? ''} ${(step.action ?? '').split('.').slice(1).join(' ').replace(/([A-Z-])/g, ' $1')}`);
  const [best] = Object.entries(component?.actions ?? {}).filter(([, a]) => !a.hidden && !a.retired)
    .map(([name, a]) => ({ name, a, n: [...wordsOf(`${a.title} ${name.split('.').slice(1).join(' ')}`)].filter((w) => old.has(w)).length }))
    .sort((x, y) => y.n - x.n);
  return best && best.n > 0 ? [best.name, best.a] : undefined;
}

/** Another action for a step: what still fits stays filled in. */
export function withAction(catalog: Catalog | null, step: Step, name: string): Step {
  const action = actionOf(catalog, name);
  const keep = <T,>(all: Record<string, T> | undefined, fits: (key: string) => boolean) => Object.fromEntries(Object.entries(all ?? {}).filter(([key]) => fits(key)));
  const input = keep(step.input, (key) => key in (action?.input ?? {}));
  const refused = keep(step.refused, (code) => code === 'other' || !!action?.refusals.some((r) => r.code === code));
  const { undo: _undo, refused: _refused, ...rest } = step;
  return { ...rest, action: name, input, ...(Object.keys(refused).length ? { refused } : {}) };
}

/** A flow without problems of its own is one the service may still refuse; this only says that nothing is empty. */
export const complete = (ctx: Ctx) => missing(ctx).every((p) => p.level !== 'error');
/** A flow with all that is needed to read it. `more` may be that of another version: only what is the same for both is taken from it. */
export const contextOf = (catalog: Catalog | null, document: FlowDocument, { kinds, currency }: Pick<Ctx, 'kinds' | 'currency'>): Ctx => ({ catalog, graph: graphOf(document, kinds), step: START, kinds, currency });
export { spanWords };
