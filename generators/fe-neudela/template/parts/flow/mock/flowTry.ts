/**
 * A flow gone through once without changing anything (flow-api.md, 3: `draft/try`), for the mock API. What nobody can
 * know beforehand is taken from the answers; without one, an action succeeds and somebody gives the first answer.
 */
import { joinOf, stepOf } from '../src/flow/kinds.ts';
import { firstOf } from '../src/flow/graph.ts';
import { holds, isEmpty, resolve, valueOf } from '../src/flow/rules.mjs';
import { actionOf, aboutOf, eventOf, fieldAt, named, resourceOf } from '../src/flow/sources.ts';
import type { Here } from '../src/flow/sources.ts';
import { graphOf } from '../src/flow/graph.ts';
import { OPERATORS } from '../src/flow/types.ts';
import type { Answer, Because, Catalog, Chose, Compare, Field, FlowDocument, Inputs, Shows, Step, Tried, When } from '../src/flow/types.ts';

const MOST = 400;
const LENGTH: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 };
const minutes = (span: string | undefined) => { const [, n, unit] = /^(\d+)([mhdw])$/.exec(span ?? '') ?? []; return n ? Number(n) * LENGTH[unit] : 0; };
const lasting = (all: number) => {
  const [d, h, m] = [Math.floor(all / 1440), Math.floor((all % 1440) / 60), all % 60];
  return all === 0 ? 'PT0S' : `P${d ? `${d}D` : ''}${h || m ? `T${h ? `${h}H` : ''}${m ? `${m}M` : ''}` : ''}`;
};

/** A value for somebody to read, by the kind of its field. */
function shows(field: Field, value: any): Shows {
  if (field.type === 'list') return { title: field.title, type: 'list', value: (Array.isArray(value) ? value : [value]).slice(0, 50).map((row) => Object.entries(field.of ?? {}).filter(([k, f]) => !f.hidden && !isEmpty(row?.[k])).map(([k, f]) => shows(f, row[k]))) };
  if (field.type === 'choice') return { title: field.title, type: 'choice', value: { value, title: field.options?.find((o) => String(o.value) === String(value))?.title ?? String(value) } };
  if (field.type === 'reference' || field.type === 'record') return { title: field.title, type: field.type, value: { resource: Array.isArray(field.to) ? field.to[0] : field.to ?? null, id: value?.id ?? value, name: value?.name ?? value?.number ?? value?.id ?? String(value) } };
  return { title: field.title, type: field.type, value };
}
const shown = (fields: Record<string, Field>, values: Record<string, any> | undefined) => Object.entries(fields).filter(([k, f]) => !f.hidden && !isEmpty(values?.[k])).map(([k, f]) => shows(f, values![k]));

export function tryFlow(catalog: Catalog, document: FlowDocument, start: Record<string, any>, answers: Record<string, Answer>, zone = 'Asia/Jakarta'): Tried {
  const graph = graphOf(document);
  const began = Date.now();
  let passed = 0;
  const { event, manual } = document.start ?? {};
  const fields = event ? resourceOf(catalog, aboutOf(event))?.fields ?? {} : {};
  const data: Record<string, any> = { start: event ? named(start, fields) : start, steps: {}, run: { number: 1, startedAt: new Date(began).toISOString() } };
  void manual;
  const scope = (item?: unknown) => ({ data: { ...data, now: new Date(began + passed * 60_000).toISOString(), ...(item === undefined ? {} : { item }) }, zone });
  const out: Tried = { end: null, problems: [], steps: [] };
  const problem = (step: Step, code: string, field: string, params: Record<string, unknown> = {}) => { out.problems.push({ step: step.id, field, code, level: 'error', params }); return null; };

  const because = (step: Step, when: When | undefined, item: unknown): Because[] => {
    if (!when) return [];
    if ('all' in when || 'any' in when) return ('all' in when ? when.all : when.any).flatMap((w) => because(step, w, item));
    if ('where' in when) return [];
    const here: Here = { catalog, graph, step: step.id };
    const field = fieldAt(here, when.field)?.field ?? { type: 'text' as const, title: when.field };
    const is = OPERATORS.find((o) => o in when)!;
    const side = (when as Compare)[is];
    const than = typeof side === 'object' && side !== null && 'from' in side ? valueOf(side, scope(item)) : typeof side === 'object' && side !== null && 'value' in side ? (side as { value: unknown }).value : side;
    return [{ ...shows(field, resolve(scope(item).data, when.field)[0]), is, than, holds: holds(when, scope(item)) === true }];
  };

  /** What was done and can be undone is taken back, the last one first: each of them is a line of its own. */
  const undoable: { step: Step; title: string; row: number | null }[] = [];
  const takeBack = () => {
    for (const { step, title, row } of undoable.splice(0).reverse()) out.steps.push({ step: step.id, title, type: step.type, kind: 'undo', result: 'done', after: lasting(passed), ...(row === null ? {} : { row }), next: null });
  };

  /** One step; where the process goes on, or null when it cannot. */
  function one(step: Step, item: unknown, row: number | null): string | undefined | null {
    const answer = answers[step.id] ?? {};
    const told = { kind: 'do' as const, step: step.id, title: step.title ?? '', type: step.type, ...(row === null ? {} : { row }) };
    const say = (result: string, next: string | undefined, more: Partial<Tried['steps'][number]> = {}) => { out.steps.push({ ...told, result, after: lasting(passed), ...more, next: next ?? null }); return next; };
    const { refused: refusedTo = 'undo', failed: failedTo = 'attention' } = document.defaults ?? {};
    switch (step.type) {
      case 'action': {
        const action = actionOf(catalog, step.action);
        if (!action) return problem(step, step.action ? 'action-gone' : 'action-missing', 'action');
        const input = (valueOf((step.input ?? {}) as Inputs, scope(item)) ?? {}) as Record<string, any>;
        const lacks = Object.entries(action.input).find(([name, f]) => f.required && !f.hidden && isEmpty(input[name]));
        if (lacks) return problem(step, 'input', `input.${lacks[0]}`, { title: lacks[1].title });
        const given = shown(action.input, input);
        if (answer.refused) {
          const refusal = action.refusals.find((r) => r.code === answer.refused) ?? { code: answer.refused, title: answer.refused };
          return say('refused', step.refused?.[answer.refused] ?? step.refused?.other ?? refusedTo, { input: given, refused: refusal });
        }
        if (answer.failed) {
          passed += minutes(step.retry?.for ?? document.defaults?.retry?.for ?? '1h'); // so long it is asked again
          const to = step.failed ?? failedTo;
          if (to !== 'attention') return say('failed', to, { input: given });
          say('stuck', undefined, { input: given });
          return problem(step, 'no-answer', 'failed');
        }
        const about = `${step.action!.split('.')[0]}.${action.output.record?.to?.toString().split('.')[1] ?? action.resource}`;
        const resource = resourceOf(catalog, about);
        const same = action.kind === 'change' ? resolve(scope(item).data, (step.input?.record as { from?: string } | undefined)?.from ?? '')[0] ?? {} : {};
        const record = { id: `contoh-${out.steps.length + 1}`, ...same, ...(resource?.states && action.to ? { [resource.states.field]: action.to } : {}), ...answer.output };
        data.steps[step.id] = { record };
        const back = 'action' in action.undo ? action.undo : undefined;
        if (step.undo === undefined && back) undoable.push({ step, title: back.title ?? actionOf(catalog, back.action)?.title ?? step.title ?? '', row });
        return say('done', step.next, { input: given, output: action.output.record ? [shows(action.output.record, { id: record.id, name: record.number ?? record.name ?? action.output.record.title })] : [] });
      }
      case 'find': {
        if (answer.none) return say('none', step.none ?? 'attention');
        const resource = resourceOf(catalog, aboutOf(step.find ?? ''));
        const where = (valueOf((step.where ?? {}) as Inputs, scope(item)) ?? {}) as Record<string, any>;
        const like = document.start?.event && aboutOf(document.start.event) === aboutOf(step.find ?? '') ? data.start : { id: 'contoh', ...where };
        data.steps[step.id] = step.take === 'list' ? { rows: [like] } : like;
        return say('done', step.next, { input: shown(resource?.fields ?? {}, where) });
      }
      case 'decision': {
        for (const [i, b] of (step.branches ?? []).entries()) {
          const yes = b.when ? holds(b.when, scope(item)) : false;
          if (yes === null) return problem(step, 'unclear', `branches.${i}.when`, { title: b.title });
          if (yes) return say('done', b.next, { chose: { branch: i, title: b.title, because: because(step, b.when, item) } });
        }
        const last: Chose = { branch: null, title: step.otherwise?.title, because: (step.branches ?? []).flatMap((b) => because(step, b.when, item)) };
        return say('done', step.otherwise?.next, { chose: last });
      }
      case 'approval': {
        if (answer.overdue) {
          passed += minutes(step.due);
          return say('overdue', step.overdue?.next ?? 'attention');
        }
        const outcome = step.outcomes?.find((o) => o.id === answer.outcome) ?? step.outcomes?.[0];
        if (!outcome) return problem(step, 'outcome-missing', 'outcomes');
        data.steps[step.id] = { outcome: outcome.id, by: { id: 'contoh', name: 'Contoh orang' }, note: outcome.note === 'required' ? 'Contoh alasan' : null, at: scope().data.now };
        return say('done', outcome.next, { outcome: { id: outcome.id, title: outcome.title ?? outcome.id } });
      }
      case 'wait': passed += minutes(step.for); return say('done', step.next);
      case 'waitEvent': {
        if (answer.overdue) {
          passed += minutes(step.due);
          return say('overdue', step.overdue?.next ?? 'attention');
        }
        const resource = resourceOf(catalog, aboutOf(step.event ?? ''));
        const same = document.start?.event && aboutOf(document.start.event) === aboutOf(step.event ?? '') ? data.start : {};
        const wanted = Object.fromEntries((step.when && 'all' in step.when ? step.when.all : step.when && 'any' in step.when ? step.when.any.slice(0, 1) : []).flatMap((c) => ('field' in c && typeof c.is === 'string' ? [[c.field.replace(/^event\./, ''), c.is]] : [])));
        data.steps[step.id] = { id: 'contoh', ...same, ...wanted, ...answer.event };
        return say('done', step.next, { output: shown(resource?.fields ?? {}, { ...wanted, ...answer.event }) });
      }
      case 'flow': {
        if (answer.stopped) return say('stopped', step.stopped ?? 'undo');
        data.steps[step.id] = { outcome: 'completed' };
        const asked = catalog.flows.find((f) => f.id === step.flow)?.ask ?? [];
        return say('done', step.next, { input: shown(Object.fromEntries(asked.map((a) => [a.name, { ...a, title: a.title ?? a.name } as Field])), valueOf((step.input ?? {}) as Inputs, scope(item))) });
      }
      case 'undo': takeBack(); return say('done', step.next);
      default: return say('done', step.next);
    }
  }

  /** From a step on, up to where ways meet or the process ends. false = it cannot go on. */
  function run(first: string | undefined, until: string | undefined, item?: unknown, row: number | null = null): boolean {
    for (let id = first; ;) {
      if (id === until && until !== undefined) return true;
      if (id === undefined) { out.problems.push({ step: out.steps.at(-1)?.step ?? null, field: 'next', code: 'next-missing', level: 'error' }); return false; }
      if (id === 'attention') { problem(stepOf(document, out.steps.at(-1)?.step) ?? document.steps[0], 'chosen', 'next'); return false; }
      if (id === 'undo') { const at = out.steps.at(-1); takeBack(); out.end = { step: null, title: at?.title ?? '', as: 'undone' }; return false; }
      if (out.steps.length >= MOST) { out.problems.push({ step: id, code: 'loop', level: 'error', params: {} }); return false; }
      const step = stepOf(document, id);
      if (!step) { out.problems.push({ step: id, code: 'step-missing', level: 'error' }); return false; }
      if (step.type === 'end') { out.end = { step: step.id, title: step.title ?? '', as: step.as ?? 'completed' }; return false; }
      const join = joinOf(step);
      if (join !== undefined) {
        const rows = step.type === 'each' ? resolve(scope(item).data, step.rows ?? '') : [];
        out.steps.push({ step: step.id, title: step.title ?? '', type: step.type, result: 'done', after: lasting(passed), next: step.type === 'each' ? step.do ?? null : step.branches?.[0]?.next ?? null });
        const began2 = passed;
        let longest = passed;
        const parts = step.type === 'each' ? rows.map((x, i) => [step.do, x, i + 1] as const) : (step.branches ?? []).map((b) => [b.next, item, row] as const);
        for (const [to, x, n] of parts) {
          passed = step.type === 'each' ? passed : began2;
          if (!run(to, join, x, n)) return false;
          longest = Math.max(longest, passed);
        }
        passed = longest;
        id = join;
        continue;
      }
      const next = one(step, item, row);
      if (next === null) return false;
      id = next;
    }
  }
  run(firstOf(document), undefined);
  void eventOf;
  return out;
}
