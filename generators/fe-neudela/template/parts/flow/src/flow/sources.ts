import { knownAt, within } from './graph';
import type { Graph } from './graph';
import { read } from './rules.mjs';
import { WORDS } from './text';
import { START } from './types';
import type { Action, Ask, Catalog, Component, Each, EventInfo, Field, FieldType, FlowDocument, From, Inputs, Query, Resource, Step, Take, Value } from './types';

// What an input of a step can be filled with: the data of whatever started the flow, the results of steps that
// have been done by then, the line that is being worked on. Everything is found by the names in the catalog, so
// nobody ever writes a path.

// ── looking things up ──

const partOf = (catalog: Catalog | null, name: string | null | undefined): Component | undefined => (name ? catalog?.components.find((c) => c.component === name.split('.')[0]) : undefined);
export const componentOf = partOf;
export const resourceOf = (catalog: Catalog | null, name: string | null | undefined): Resource | undefined => partOf(catalog, name)?.resources[name!.slice(name!.indexOf('.') + 1)];
export const actionOf = (catalog: Catalog | null, name: string | undefined): Action | undefined => partOf(catalog, name)?.actions[name!];
export const eventOf = (catalog: Catalog | null, name: string | undefined): EventInfo | undefined => partOf(catalog, name)?.events[name!];
export const queryOf = (catalog: Catalog | null, name: string | undefined): Query | undefined => partOf(catalog, name)?.queries[name!];
/** `order.productOrder.created` → `order.productOrder`. */
export const aboutOf = (name: string): string => name.split('.').slice(0, 2).join('.');
export const listOf = (to: Field['to']): string[] => (Array.isArray(to) ? to : to ? [to] : []);

// ── the data at a path ──

/** Something data is read from: a field, or the whole of what started the flow. */
export interface Node extends Field { /** A record, of which the fields can be read. */ whole?: boolean }

const plain = (type: FieldType, title: string, more: Partial<Field> = {}): Field => ({ type, title, ...more });

/** What can be read inside of something. */
function partsOf(catalog: Catalog | null, node: Node): Record<string, Field> {
  const T = WORDS.data;
  if (node.type === 'list' || (node.whole && node.of)) return node.of ?? {};
  if (node.type === 'record') {
    const [first] = listOf(node.to);
    return { id: plain('text', T.number, { hidden: true }), ...resourceOf(catalog, first)?.fields };
  }
  if (node.type === 'reference') return { id: plain('text', T.number, { hidden: true }), name: plain('text', T.name, { hidden: true }) };
  if (node.type === 'money') return { value: plain('number', T.amount, { hidden: true }), unit: plain('text', T.currency, { hidden: true }) };
  if (node.type === 'quantity') return { amount: plain('number', T.amount), units: plain('text', T.unit, { hidden: true }) };
  if (node.type === 'period') return { startDateTime: plain('datetime', T.begins), endDateTime: plain('datetime', T.ends) };
  return {};
}

/** Where one is in a flow, and what is around: that decides what can be read. */
export interface Here {
  catalog: Catalog | null;
  graph: Graph;
  /** The step that is filled in; START for what starts the flow. */
  step: string;
  /** Within the lines of this list: `each` of a value, `where` of a condition. */
  rows?: string;
  /** Something that happens is judged: `event.x` is there. */
  event?: string;
}

const PERSON = (): Field => plain('reference', WORDS.data.madeBy, { to: null });

function startOf(catalog: Catalog | null, d: FlowDocument): Node {
  const { event, manual } = d.start ?? {};
  if (event) {
    const about = aboutOf(event);
    return { type: 'record', title: resourceOf(catalog, about)?.title ?? WORDS.data.start, to: about };
  }
  return { type: 'record', title: WORDS.data.asked, to: null, whole: true, of: Object.fromEntries((manual?.ask ?? []).map((a: Ask) => [a.name, { ...a, title: a.title ?? a.name } as Field])) };
}

/** What a step leaves behind; null = nothing that can be read. */
export function resultOf(catalog: Catalog | null, step: Step): Node | null {
  const T = WORDS.data;
  const own = (of: Record<string, Field>): Node => ({ type: 'record', title: step.title ?? '', to: null, whole: true, of });
  switch (step.type) {
    case 'action': {
      const action = actionOf(catalog, step.action);
      return action ? own(action.output) : null;
    }
    case 'find': {
      const query = queryOf(catalog, step.find);
      if (!query) return null;
      const about = aboutOf(step.find!);
      const resource = resourceOf(catalog, about);
      return step.take === 'list'
        ? own({ rows: plain('list', resource?.plural ?? resource?.title ?? T.rows, { to: about, of: { id: plain('text', T.number, { hidden: true }), ...resource?.fields } }) })
        : { type: 'record', title: resource?.title ?? '', to: about };
    }
    case 'waitEvent': return eventOf(catalog, step.event) ? { type: 'record', title: resourceOf(catalog, aboutOf(step.event!))?.title ?? '', to: aboutOf(step.event!) } : null;
    case 'approval': return own({
      outcome: plain('choice', T.answer, { options: (step.outcomes ?? []).map((o) => ({ value: o.id, title: o.title ?? o.id })) }),
      by: plain('reference', T.decidedBy, { to: null }),
      note: plain('text', T.note),
      at: plain('datetime', T.decidedAt),
    });
    case 'flow': return own({ outcome: plain('text', T.outcome) });
    default: return null;
  }
}

/** One line of a list: a record itself where the list is of records that were found. */
const rowOf = (list: Node): Node => (typeof list.to === 'string' ? { type: 'record', title: list.title, to: list.to } : { type: 'record', title: list.title, to: null, whole: true, of: list.of });

/** The data at a path, and whether a list was on the way: then there are several of it. */
export interface Found { field: Node; many: boolean; /** Titles on the way there, the last one its own. */ names: string[] }

function walk(catalog: Catalog | null, from: Node, rest: string): Found | undefined {
  let node: Node = from;
  let many = false;
  const names: string[] = [];
  while (rest) {
    const parts = partsOf(catalog, node);
    // a name in the catalog may have dots of its own
    const key = Object.keys(parts).filter((k) => rest === k || rest.startsWith(`${k}.`) || rest.startsWith(`${k}[`)).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) return undefined;
    node = parts[key];
    names.push(node.title);
    rest = rest.slice(key.length);
    const picked = /^\[([^\]]*)\]/.exec(rest);
    if (picked) rest = rest.slice(picked[0].length);
    if (node.type === 'list' && (picked ? picked[1] === '' : true) && rest) many = true;
    // one line of the list
    if (node.type === 'list' && picked && picked[1] !== '') node = rowOf(node);
    if (rest.startsWith('.')) rest = rest.slice(1);
    else if (rest) return undefined;
  }
  return { field: node, many, names };
}

/** Where a path begins: the thing itself, and what is left of the path. */
function rootOf(here: Here, path: string): { node: Node; rest: string; step?: Step } | undefined {
  const { catalog, graph } = here;
  const [root] = path.split('.', 1);
  const rest = path.slice(root.length + 1);
  const T = WORDS.data;
  switch (root) {
    case 'start': {
      const node = startOf(catalog, graph.document);
      return rest === 'by' ? { node: { type: 'record', title: node.title, to: null, whole: true, of: { by: PERSON() } }, rest } : { node, rest };
    }
    case 'steps': {
      const id = rest.split('.', 1)[0];
      const step = graph.steps.get(id);
      const node = step && resultOf(catalog, step);
      return node ? { node, rest: rest.slice(id.length + 1), step } : undefined;
    }
    case 'item': {
      const rows = here.rows ?? rowsAround(here);
      const list = rows && fieldAt({ ...here, rows: undefined }, rows);
      return list && list.field.type === 'list' ? { node: rowOf(list.field), rest } : undefined;
    }
    case 'event': return here.event ? { node: { type: 'record', title: resourceOf(catalog, aboutOf(here.event))?.title ?? '', to: aboutOf(here.event) }, rest } : undefined;
    case 'run': return { node: { type: 'record', title: T.process, to: null, whole: true, of: { number: plain('number', T.processNumber), startedAt: plain('datetime', T.processStart) } }, rest };
    case 'now': return rest ? undefined : { node: { type: 'datetime', title: T.now }, rest };
    default: return undefined;
  }
}

/** The list whose lines the step works on, one after the other. */
export function rowsAround({ graph, step }: Here): string | undefined {
  const around = within(graph).get(step)?.map((id) => graph.steps.get(id)!).find((s) => s.type === 'each');
  return around?.rows;
}

export function fieldAt(here: Here, path: string): Found | undefined {
  const root = rootOf(here, path);
  return root && (root.rest ? walk(here.catalog, root.node, root.rest) : { field: root.node, many: false, names: [] });
}

// ── how it is called ──

/** On a little plate what it comes from, and next to it what it is: [Pesanan] Nilai pesanan. */
export interface Called { plate: string; name: string }

export function calledAt(here: Here, path: string, take?: Take): Called | undefined {
  const root = rootOf(here, path);
  const found = fieldAt(here, path);
  if (!root || !found) return undefined;
  const T = WORDS.data;
  // the number of a record stands for the record
  const names = path.endsWith('.id') ? found.names.slice(0, -1) : found.names;
  const inList = found.many && names.length > 1;
  const plate = inList ? names.at(-2)! : root.step ? root.step.title ?? T.step : path === 'now' ? '' : root.node.title;
  const whole = () => (path.startsWith('item') ? T.line : path === 'now' ? T.now : T.itself(root.node.title));
  const name = names.at(-1) ?? whole();
  return { plate, name: take ? T.takes[take](name) : name };
}

// ── what fits an input ──

export interface Source extends Called {
  path: string;
  take?: Take;
  field: Field;
  /** The step it comes from, when the process may have gone past it. */
  skipped?: string;
  /** Why it cannot be used here; absent = it can. */
  not?: string;
}
export interface SourceGroup { title: string; all: Source[] }

const NUMBERS: FieldType[] = ['number', 'integer'];
const TIMES: FieldType[] = ['date', 'datetime'];
const overlap = (a: Field, b: Field) => {
  const [x, y] = [listOf(a.to), listOf(b.to)];
  // nobody in this app keeps it: then only the same name says that it is the same thing
  return x.length === 0 || y.length === 0 ? x.length === y.length && a.title === b.title : x.some((t) => y.includes(t));
};

/** Whether something can be put into an input. A list on the way needs one value picked out of several. */
export function fits(wanted: Field, given: Field): boolean {
  const [w, g] = [wanted.type, given.type];
  if (w === 'reference' || w === 'record') return (g === 'reference' || g === 'record') && overlap(wanted, given);
  if (NUMBERS.includes(w)) return NUMBERS.includes(g);
  if (TIMES.includes(w)) return TIMES.includes(g);
  if (w === 'text') return ['text', 'choice', 'number', 'integer', 'date', 'time', 'datetime'].includes(g);
  if (w === 'choice') return g === 'text' || (g === 'choice' && given.options!.some((o) => wanted.options!.some((x) => x.value === o.value)));
  return w === g;
}

/** Ways to make one value out of those of a list. */
function takesFor(wanted: Field, given: Field): Take[] {
  if (['money', 'quantity', 'number', 'integer'].includes(given.type)) return ['sum', 'max', 'min'];
  return wanted.type === 'list' ? [] : ['first', 'last'];
}

const DEEP = 3;

/** Data that is not for an input: put into a sentence, judged by a rule, or shown to somebody who decides. */
export type Use = 'words' | 'rule' | 'shown';
const SAID: FieldType[] = ['text', 'choice', 'number', 'integer', 'money', 'quantity', 'date', 'time', 'datetime', 'reference', 'period'];

/** Everything that can be read at a place, grouped by where it comes from. What does not fit is at the end, with the reason. */
export function sourcesFor(here: Here, use: Field | Use): SourceGroup[] {
  const { catalog, graph, step } = here;
  /** An input; for the others anything of the right kind will do. */
  const wanted: Field = typeof use === 'string' ? { type: 'text', title: '' } : use;
  const suits = (field: Field) => (use === 'words' ? SAID.includes(field.type) : use === 'rule' ? SAID.includes(field.type) || field.type === 'boolean' || field.type === 'list' : use === 'shown' ? field.type !== 'record' : fits(wanted, field));
  const { sure, maybe } = step === START ? { sure: new Set<string>(), maybe: new Set<string>() } : knownAt(graph, step);
  const T = WORDS.data;
  const groups: SourceGroup[] = [];
  const near: Source[] = [];

  const collect = (title: string, root: string, node: Node, skipped?: string) => {
    const all: Source[] = [];
    const seen = (path: string, field: Field, many: boolean) => {
      const called = calledAt(here, path);
      if (!called) return;
      const one = { path, field, ...called, ...(skipped ? { skipped } : {}) };
      const good = suits(field);
      const counted = { ...one, ...calledAt(here, path, 'count')!, take: 'count' as const };
      if (many && use === 'shown') return; // its list is shown, with columns
      if (good && many && use === 'words') all.push(one); // one after the other
      else if (good && many) for (const take of takesFor(wanted, field)) all.push({ ...one, ...calledAt(here, path, take)!, take });
      else if (good) all.push(...(use === 'rule' && field.type === 'list' ? [counted, one] : [one]));
      else if (!many && field.type === 'list' && NUMBERS.includes(wanted.type)) all.push(counted);
      else if (typeof use !== 'string' && closeTo(wanted, field)) near.push({ ...one, not: T.not(called.name, T.types[field.type], T.types[wanted.type]) });
    };
    if (node.type === 'record' && !node.whole && typeof use !== 'string') seen(root, node, false);
    const inside = (path: string, of: Node, many: boolean, depth: number) => {
      for (const [key, field] of Object.entries(partsOf(catalog, of))) {
        if (field.hidden) continue;
        const next = `${path}.${key}`;
        seen(next, field, many);
        const deeper = field.type === 'list' || (field.type === 'record' && listOf(field.to).length === 1) || field.type === 'period' || (field.type === 'quantity' && NUMBERS.includes(wanted.type));
        if (deeper && depth < DEEP && !(many && field.type === 'list')) inside(next, field, many || field.type === 'list', depth + 1);
      }
    };
    inside(root, node, false, 1);
    if (all.length) groups.push({ title, all });
  };

  const rows = here.rows ?? (step === START ? undefined : rowsAround(here));
  if (here.event) collect(T.event, 'event', rootOf(here, 'event')!.node);
  if (rows) {
    const line = rootOf(here, 'item');
    if (line) collect(line.node.title, 'item', line.node);
  }
  const start = startOf(catalog, graph.document);
  collect(start.title, 'start', start);
  if (wanted.type === 'reference' && wanted.to === null) {
    const by: Source = { path: 'start.by', field: PERSON(), plate: start.title, name: T.madeBy };
    groups.push({ title: T.people, all: [by, ...[...sure, ...maybe].filter((id) => graph.steps.get(id)!.type === 'approval').map((id): Source => ({ path: `steps.${id}.by`, field: PERSON(), ...calledAt(here, `steps.${id}.by`)!, ...(maybe.has(id) ? { skipped: id } : {}) }))] });
  }
  const order = [...graph.document.steps.map((s) => s.id)].reverse();
  for (const id of order) {
    if (!sure.has(id) && !maybe.has(id)) continue;
    const s = graph.steps.get(id)!;
    const node = resultOf(catalog, s);
    // an action that changes a record leaves the same record behind: its data is offered where it came from
    if (s.type === 'action' && actionOf(catalog, s.action)?.kind === 'change') continue;
    if (node) collect(s.title ?? T.step, `steps.${id}`, node, maybe.has(id) ? id : undefined);
  }
  if (use !== 'shown' && use !== 'rule' && (fits(wanted, { type: 'datetime', title: '' }) || fits(wanted, { type: 'number', title: '' }))) {
    const all: Source[] = (['now', 'run.startedAt', 'run.number'] as const).map((path) => ({ path, field: fieldAt(here, path)!.field, ...calledAt(here, path)! })).filter((s) => fits(wanted, s.field) && (wanted.type !== 'text' || s.path !== 'run.number'));
    if (all.length) groups.push({ title: T.process, all });
  }
  // the one that is called the same comes first
  for (const g of groups) g.all.sort((a, b) => Number(b.name === wanted.title) - Number(a.name === wanted.title));
  return near.length ? [...groups, { title: T.unfit, all: near.slice(0, 6) }] : groups;
}

/** Not the right kind, but close enough that somebody may look for it. */
const closeTo = (wanted: Field, given: Field) => {
  const amounts: FieldType[] = ['money', 'quantity', 'number', 'integer'];
  return (amounts.includes(wanted.type) && amounts.includes(given.type)) || (wanted.type === 'reference' && given.type === 'reference' && wanted.title === given.title);
};

// ── what is filled in by itself when a step is added ──

const flat = (groups: SourceGroup[]) => groups.flatMap((g) => g.all).filter((s) => !s.not);
export const fromOf = ({ path, take, skipped }: Source): From | null => (skipped ? null : { from: path, ...(take ? { take } : {}) });

/** The inputs of an action, as far as there is only one thing each can mean. */
export function filled(here: Here, inputs: Record<string, Field>): Inputs {
  const out: Inputs = {};
  for (const [name, field] of Object.entries(inputs)) {
    if (field.hidden) continue;
    const value = only(here, field);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

function only(here: Here, field: Field): Value | undefined {
  if (field.type === 'list') return rowsFor(here, field);
  const all = flat(sourcesFor(here, field)).filter((s) => !s.skipped && !s.take);
  if (field.type === 'reference' || field.type === 'record') {
    if (listOf(field.to).length === 0) return undefined;
    // the record the process is about is in many results again: what is nearest to where it began decides
    const deep = ({ path }: Source) => (path.startsWith('item') ? 0 : path === 'start' ? 1 : /^start\.[^.]+$/.test(path) ? 2 : /^steps\.[^.]+(\.record)?$/.test(path) ? 3 : 4);
    const nearest = Math.min(...all.map(deep));
    const same = all.filter((s) => deep(s) === nearest);
    return same.length === 1 ? { from: same[0].path } : undefined;
  }
  const called = all.filter((s) => s.field.type === field.type && s.name === field.title);
  return called.length === 1 ? { from: called[0].path } : undefined;
}

/** One line for each entry of the only list whose entries have all that has to be filled in. */
function rowsFor(here: Here, field: Field): Each | undefined {
  const found = listsFor(here, field).filter((s) => !s.skipped).flatMap((s): Each[] => {
    const inside: Here = { ...here, rows: s.path };
    const as = lineOf(inside, field);
    return Object.entries(field.of ?? {}).every(([name, f]) => !f.required || as[name] !== undefined) ? [{ each: s.path, as }] : [];
  });
  return found.length === 1 ? found[0] : undefined;
}

/** What a line is filled with from an entry of the list, by itself. */
export function lineOf(inside: Here, field: Field): Inputs {
  const as: Inputs = {};
  for (const [name, f] of Object.entries(field.of ?? {})) {
    const own = flat(sourcesFor(inside, f)).filter((x) => x.path.startsWith('item.') && !x.take);
    const [first] = own.length === 1 ? own : own.filter((x) => x.name === f.title);
    if (first) as[name] = { from: first.path };
  }
  return as;
}

/** The lists that can be gone through, for an input that is one, or for a step for every line. */
export function listsFor(here: Here, field: Field = { type: 'list', title: '' }): Source[] {
  return flat(sourcesFor(here, { ...field, type: 'list' }));
}

// ── a record as its API gives it, by the names of the catalog ──

/** `{ orderTotalPrice: [...] }` → `{ total: { value, unit } }`: what a condition or a sentence reads of an example. */
export function named(record: Record<string, any>, fields: Record<string, Field>): Record<string, any> {
  const out: Record<string, any> = { id: record.id, ...(record.name === undefined ? {} : { name: record.name }) };
  for (const [name, field] of Object.entries(fields)) {
    const value = read(record, field.at ?? name);
    if (value === undefined) continue;
    const put = field.type === 'list' && Array.isArray(value) ? value.map((row) => named(row, field.of ?? {})) : value;
    // names with dots are read as a way inside
    const path = name.split('.');
    const last = path.pop()!;
    let into = out;
    for (const key of path) into = into[key] ??= {};
    into[last] = put;
  }
  return out;
}
