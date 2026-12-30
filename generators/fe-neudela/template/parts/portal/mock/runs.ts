/**
 * The processes and tasks of the orchestrator, in memory for `npm run dev:mock` (docs: flow-api.md, 4, 5 and 9). A Vite
 * plugin of its own: it answers what begins with `run`, `task`, `absence`, `event` or `engine` below the
 * orchestrator's base path, and
 * passes everything else on, so that `flow` and `catalog` of the same component can be answered by another one
 * (mock/flow.ts). Who asks, and what they may do, it asks the app itself (`GET /access`, with the same cookie).
 *
 * Processes are made from the flows of the application and the records of the mock: some of every status when the
 * server starts, and another one whenever a record is made that a flow begins with. They go on as a small engine
 * would: an action takes a moment, an approval waits for somebody, an answer moves its process along, a component that
 * does not answer leaves its process for somebody to look at. Tests set up what they need at /__mock/runs.
 * State resets on restart.
 */
import { STATUS_CODES } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { putAt, readRecord, splitId, valueAt, writeRecord } from '../src/portal/shape.ts';
import { bodyOf, madeRecord, send, state, whoAsks } from './portal.ts';
import type { MockCollection, MockComponent, PortalMock, Processes, Who } from './portal.ts';

type Rec = Record<string, any>;

// ── what the processes are made from (mock/processes.ts) ──

export interface Field { type: string; title: string; to?: string | string[] | null; of?: Record<string, Field>; options?: { value: unknown; title: string }[]; personal?: true }
interface SeedAction {
  title: string;
  component: string;
  resource: string;
  kind: string;
  to?: string;
  idempotent: boolean;
  input: Record<string, Field>;
  output: Record<string, Field>;
  refusals: { code: string; title: string }[];
  undo: { action: string; title?: string } | { never: string } | null;
}
export interface ProcessSeed {
  language: string;
  component: string;
  basePath: string;
  /** What the components are called, by id. */
  components: Record<string, string>;
  roles: { id: string; title: string }[];
  /** flow/v1, as they came with the application: version 1 of each. */
  flows: Rec[];
  actions: Record<string, SeedAction>;
  events: Record<string, { title: string; resource: string }>;
  resources: Record<string, { title: string; nameField: string | null; fields: Record<string, Field> }>;
}

/** What the engine says itself, in the language of the application. */
const SAID = {
  id: { done: 'Sudah dikerjakan', outcome: 'Keputusan', note: 'Catatan', by: 'Diputuskan oleh' },
  en: { done: 'Done', outcome: 'Decision', note: 'Note', by: 'Decided by' },
};

// ── processes ──

interface Person { id: string; name: string | null }
interface Shows { title: string; type: string; value?: unknown; more?: number; personal?: true }
type Status = 'held' | 'running' | 'waiting' | 'attention' | 'undoing' | 'completed' | 'undone' | 'cancelled';
type StepState = 'ready' | 'working' | 'waiting' | 'done' | 'refused' | 'stuck' | 'skipped' | 'stopped' | 'undone';
/** Ways that go on at the same time, or the rows of a list, until they meet at `join`. */
interface Group { id: number; join?: string; open: number; parent: Group | null; owner: number; row: number | null; item: Rec | null }
interface Token { at: string; group: Group | null; row: number | null; item: Rec | null }
interface Back { state: 'possible' | 'never' | 'manual' | 'working' | 'done' | 'failed'; title?: string; why?: string; text?: string; at?: string; action?: string; by?: Rec }
/** One time a process came to a step, or took one back (`undo`). */
interface Visit {
  seq: number;
  step: string;
  kind: 'do' | 'undo';
  of?: number;
  nth: number;
  group: Group | null;
  row: number | null;
  item: Rec | null;
  state: StepState;
  startedAt: string;
  endedAt: string | null;
  input?: Shows[];
  output?: Shows[];
  /** What later steps read as steps.<step>. */
  out?: Rec;
  attempts?: number;
  lastAt?: string;
  /** When the component is asked (again). */
  nextAt?: number;
  /** It is not done before somebody says so: a sample that stays as it is. */
  slow?: boolean;
  component?: string;
  action?: string;
  unsure?: boolean;
  chose?: Rec;
  decided?: Rec;
  refused?: { code: string; title: string };
  problem?: { code: string; params: Rec; since: string };
  waits?: { kind: 'person' | 'time' | 'event' | 'flow'; who?: Rec[]; title: string | null; due: string | null };
  rows?: { total: number; done: number };
  skipped?: { by: Person | null; reason: string; at: string };
  back?: Back;
  exit?: string;
  child?: string;
  task?: string;
}
interface Leaving { undo: boolean; next?: string; why: string; title?: string | null; by?: Person | null; reason?: string | null; visit?: number }
/** How a sample goes where nobody can know beforehand. */
interface Script {
  /** The outcome every approval gets, by its place in the list; undefined = it waits. */
  approve?: number;
  by?: Person;
  refuse?: Record<string, string>;
  /** `end` = the last action before the end it comes to; `first` = the first action. */
  stuck?: { at: string; code: string; params?: Rec; attempts?: number };
  working?: string;
  slow?: boolean;
  due?: number;
  /** Nobody may decide its approvals. */
  nobody?: boolean;
  /** Its first decision cannot be made. */
  unclear?: boolean;
  /** It is put aside before it begins: the flow is paused, or too many processes run. */
  held?: boolean;
  /** What takes its steps back is refused. */
  undoFails?: boolean;
}
interface Run {
  id: string;
  number: number;
  flow: string;
  version: number;
  doc: Rec;
  about: { resource: string; id: string; name: string | null } | null;
  start: Rec;
  key: string | null;
  status: Status;
  held: boolean;
  visits: Visit[];
  tokens: Token[];
  groups: number;
  seq: number;
  left: Rec[];
  startedAt: string;
  changedAt: string;
  endedAt: string | null;
  startedBy: { kind: string; title: string | null; who: Person | null };
  ended: { as: string; title: string | null; by: Person | null; reason: string | null; left: Rec[] } | null;
  leaving: Leaving | null;
  log: Rec[];
  rev: number;
  parent: string | null;
  children: string[];
  script: Script;
  /** Given as the service would answer: only to be looked at. */
  frozen?: Rec;
}
interface Task {
  id: string;
  run: string;
  seq: number;
  kind: 'approval' | 'undo';
  title: string;
  state: 'open' | 'decided' | 'closed';
  show: Shows[];
  who: Rec[];
  roles: string[];
  persons: string[];
  except: string[];
  submitted: { by: Person | null; at: string };
  askedAt: string;
  due: string | null;
  late: boolean;
  aboutChangedAt: string | null;
  decided: Rec | null;
  closed: Rec | null;
  overAt: string | null;
  rev: number;
}
interface Absence { id: string; person: Person; roles: string[]; substitute: Person; from: string; until: string; reason: string | null }

/** What somebody can do about a step that waits for them, by why it does (flow-api.md, 8). */
const MAY: Record<string, string[]> = {
  'no-answer': ['retry', 'skip', 'cancel'], refused: ['retry', 'skip', 'cancel'], 'not-allowed': ['retry', 'skip', 'cancel'], input: ['skip', 'cancel'],
  unclear: ['skip', 'cancel'], gone: ['skip', 'cancel'], chosen: ['retry', 'skip', 'cancel'], nobody: ['retry', 'skip', 'cancel'], 'undo-failed': ['retry', 'skip'],
  'too-long': ['cancel'], internal: ['retry', 'cancel'],
};
const LIVE: StepState[] = ['ready', 'working', 'waiting', 'stuck'];
/** The first words below the base path of the orchestrator that this plugin answers; the others are passed on. */
export const WORDS = ['run', 'task', 'absence', 'event', 'engine'];
/** A component is asked this long after a step begins, again this often while it does not answer, and this many times. */
const CALL_MS = 700;
const AGAIN_MS = 1500;
const TRIES = 5;

// ── time ──

/** The time of a sample as it is being made; null = now. */
let fake: number | null = null;
const nowMs = () => fake ?? Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const stamp = () => iso(nowMs());
const SPANS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const spanOf = (text: unknown): number | null => { const [, n, unit] = /^(\d+)([mhdw])$/.exec(String(text ?? '')) ?? []; return n ? Number(n) * SPANS[unit] : null; };

class Refusal extends Error {
  status: number;
  problem?: string;
  errors?: Rec[];
  constructor(status: number, message: string, problem?: string, errors?: Rec[]) {
    super(message);
    this.status = status;
    this.problem = problem;
    this.errors = errors;
  }
}
const inputError = (path: string, code: string, problem = 'input') => new Refusal(400, `${path} is not right`, problem, [{ path, code, message: code }]);

const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
/** A record in the names of the pages, without what only the mock keeps for writing it back. */
const clean = (v: any): any => (Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__raw').map(([k, x]) => [k, clean(x)])) : v);
const uuid = (kind: number, n: number) => `0197f1c${kind}-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** How many processes of a flow there are, by the statuses of those that go on. */
export interface Counts { held: number; running: number; waiting: number; attention: number; undoing: number }

export function runsMock(mock: PortalMock, seed: ProcessSeed = { language: 'id', component: mock.flow?.id ?? 'flow', basePath: mock.flow?.base ?? '/api/flow/v1', components: {}, roles: [], flows: [], actions: {}, events: {}, resources: {} }): Plugin & Processes & { count: (flow: string) => Counts } {
  const SAY = SAID[seed.language === 'en' ? 'en' : 'id'];
  const runs = new Map<string, Run>();
  const tasks = new Map<string, Task>();
  const absences = new Map<string, Absence>();
  const replies = new Map<string, { status: number; body?: unknown; headers: Record<string, string> }>();
  /** Versions of flows as the processes know them: from the application, and from the flow part when it says. */
  const versions = new Map<string, Map<number, Rec>>(seed.flows.map((d) => [d.name, new Map([[1, d]])]));
  const newest = (flow: string) => Math.max(...versions.get(flow)!.keys());
  let numbers = 1000;
  let counter = 0;
  /** Samples are being made: no record changes, and every step at once. */
  let building = false;
  /** Looking ahead at what an answer leads to: nothing is changed, and it stops where nobody can tell. */
  let ahead: { then: Rec[]; over: boolean; unknown: string[] } | null = null;
  /** Events of records reach the processes (RabbitMQ is up). */
  let hearing = true;

  // ── the application ──

  const tmf = (id: string): MockComponent | undefined => mock.tmf.find((c) => c.id === id);
  const collectionOf = (page: string): { component: MockComponent; collection: MockCollection } | undefined => {
    const component = tmf(page.split('.')[0]);
    const collection = component?.collections.find((c) => c.page === page);
    return component && collection ? { component, collection } : undefined;
  };
  /** A record of the mock in the names of the pages. */
  const seen = (c: MockCollection, item: Rec): Rec => clean({ ...readRecord(c.shape, item), id: item.id });
  const aboutOf = (doc: Rec): string | null => {
    if (doc.start?.event) return seed.events[doc.start.event]?.resource ?? doc.start.event.split('.').slice(0, 2).join('.');
    const asked = doc.start?.manual?.ask?.find((a: Rec) => `start.${a.name}` === doc.start.about);
    return asked ? [asked.to].flat()[0] ?? null : null;
  };
  const nameOf = (page: string, record: Rec) => { const field = seed.resources[page]?.nameField; return String((field && record[field]) ?? record.name ?? record.id ?? ''); };

  /** The records of the component people sign in to, by the name of their resource. */
  const signIn = mock.components.find((c) => c.apiBase === mock.people?.base);
  const rows = (name: string): Rec[] => {
    const r = signIn?.domain?.resources.find((x: Rec) => x.name === name);
    return r ? signIn!.resources.find((x) => x.path === `/${r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1)}`)?.items ?? [] : [];
  };
  /** The roles that have a feature in the matrix: one of its columns, or one of its buttons. */
  function rolesWith(feature: string, { column, button }: { column?: string; button?: string }): string[] {
    const matrix = signIn?.domain?.access?.matrix;
    if (!matrix) return [];
    return rows(matrix.resource).filter((r) => r[matrix.feature]?.id === feature && ((column && r[matrix.columns[column]]) || (button && (r[matrix.buttons?.list] ?? []).some((b: Rec) => b[matrix.buttons.action] === button)))).map((r) => String(r[matrix.role].id));
  }
  /** The people of the application as its component keeps them today: who they are, and which roles they hold. */
  function people(): { persons: (Person & { roles: string[] })[]; roles: { id: string; title: string }[] } {
    const spec = signIn;
    if (!spec?.domain) return { persons: [], roles: seed.roles };
    const { login, role, grant } = spec.domain.access;
    const today = new Date().toISOString();
    const held = rows(grant.resource).filter((g) => !(g[grant.until] && g[grant.until] <= today));
    const active = Object.entries(login.active ?? {});
    return {
      persons: rows(login.resource).filter((p) => active.every(([k, v]) => p[k] === v)).map((p) => ({ id: String(p.id), name: p[login.display ?? 'name'] ?? null, roles: held.filter((g) => g[grant.user]?.id === p.id).map((g) => String(g[grant.role].id)) })),
      roles: rows(role.resource).map((r) => ({ id: String(r.id), title: r.name ?? r.title ?? String(r.id) })),
    };
  }
  const personOf = (id: string): Person => ({ id, name: people().persons.find((p) => p.id === id)?.name ?? null });
  const roleTitle = (id: string) => people().roles.find((r) => r.id === id)?.title ?? seed.roles.find((r) => r.id === id)?.title ?? id;

  // ── values ──

  /** What a place in a process holds: `start.customer`, `steps.reserve.record.id`, `item.quantity`. A list gives all of its rows. */
  function read(scope: Rec, path: string): any {
    let here: any = scope;
    for (const key of path.split('.')) {
      if (Array.isArray(here)) here = here.flatMap((row) => { const x = row?.[key]; return x === undefined ? [] : [x].flat(); });
      else here = here?.[key];
    }
    return here;
  }
  const taken = (value: any, take?: string) => {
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
  function scopeOf(run: Run, at?: { row: number | null; item: Rec | null }): Rec {
    const steps: Rec = {};
    for (const v of run.visits) if (v.kind === 'do' && v.out && ['done', 'skipped', 'undone', 'refused'].includes(v.state)) steps[v.step] = v.out;
    return { start: run.start, steps, item: at?.item ?? undefined, run: { number: run.number, startedAt: run.startedAt }, now: stamp() };
  }
  const plainText = (v: any): string => (v && typeof v === 'object' ? String(v.name ?? v.title ?? v.id ?? '') : String(v ?? ''));
  /** An input of a step: written as is, read from a place, words with places in them, a record, or a row for every one. */
  function valueOf(spec: any, scope: Rec): any {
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

  const numberIn = (v: any) => (v && typeof v === 'object' ? Number(v.value ?? v.amount) : typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  const unitIn = (v: any) => (v && typeof v === 'object' ? v.unit ?? v.units : undefined);
  const sideOf = (side: any, scope: Rec) => (side && typeof side === 'object' && 'from' in side ? taken(read(scope, side.from), side.take) : side && typeof side === 'object' && 'value' in side ? side.value : side);
  const idIn = (v: any) => (v && typeof v === 'object' ? String(v.id ?? '') : String(v));
  const OPERATORS = ['filled', 'is', 'isNot', 'in', 'notIn', 'contains', 'atLeast', 'atMost', 'moreThan', 'lessThan', 'between', 'before', 'after', 'on'];

  function compare(c: Rec, scope: Rec): boolean | null {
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
  function holds(w: Rec | undefined, scope: Rec): boolean | null {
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
  const comparisons = (w: Rec | undefined): Rec[] => (!w ? [] : w.all ? w.all.flatMap(comparisons) : w.any ? w.any.flatMap(comparisons) : 'field' in w ? [w] : comparisons(w.where));
  /** Why a branch was taken, or why none was: every comparison of it, with what it read. */
  const because = (run: Run, w: Rec | undefined, scope: Rec): Rec[] => comparisons(w).flatMap((c) => {
    const op = OPERATORS.find((o) => o in c) ?? 'is';
    const meta = metaOf(run, c.field);
    const value = shown(meta, taken(read(scope, c.field), c.take), read(scope, `${c.field}Unit`), true);
    return [{ title: meta?.title ?? c.field.split('.').at(-1), type: meta?.type ?? 'text', ...(value && 'value' in value ? { value: value.value } : {}), is: op, than: sideOf(c[op], scope), holds: compare(c, scope) === true }];
  });

  // ── what people read of a value (flow-api.md, 2) ──

  /** What a place of a process is, for whoever reads it: its title and kind. */
  function metaOf(run: Run, path: string): Field | undefined {
    const [root, name, ...rest] = path.split('.');
    if (root === 'start') {
      const asked = run.doc.start?.manual?.ask?.find((a: Rec) => a.name === name);
      let meta: Field | undefined = asked ? { type: asked.type, title: asked.title ?? asked.name, to: asked.to } : run.about ? seed.resources[run.about.resource]?.fields[name] : undefined;
      for (const key of rest) meta = meta?.of?.[key];
      return meta;
    }
    if (root === 'steps') {
      const [field, ...inner] = rest;
      const s = stepOf(run, name);
      if (s?.type === 'approval') return field === 'note' ? { type: 'text', title: SAY.note } : field === 'by' ? { type: 'text', title: SAY.by } : { type: 'text', title: SAY.outcome };
      let meta: Field | undefined = s?.action ? seed.actions[s.action]?.output[field] : undefined;
      for (const key of inner) meta = meta?.of?.[key];
      return meta;
    }
    return undefined;
  }
  const refOf = (v: any, to: Field['to']): Rec | null => {
    if (!v || typeof v !== 'object') return v === undefined || v === null ? null : { resource: [to].flat()[0] ?? null, id: String(v), name: null };
    const { page, id } = splitId(String(v.id ?? ''));
    const resource = page ?? (typeof to === 'string' ? to : Array.isArray(to) && to.length === 1 ? to[0] : null);
    const named = resource ? seed.resources[resource]?.nameField : null;
    return { resource: resource ?? null, id, name: v.name ?? (named ? v[named] : null) ?? null };
  };
  /** One value as the service sends it; `open` = personal values too, as a task shows them to whoever decides. */
  function shown(meta: Field | undefined, value: any, unit?: any, open = false, columns?: string[]): Shows | null {
    if (isEmpty(value)) return null;
    const title = meta?.title ?? '';
    const type = meta?.type ?? (typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text');
    if (meta?.personal && !open) return { title, type, personal: true };
    switch (type) {
      case 'reference': case 'record': return { title, type, value: refOf(value, meta?.to) };
      case 'money': return { title, type, value: { value: numberIn(value), unit: unit ?? unitIn(value) ?? null } };
      case 'quantity': return { title, type, value: { amount: numberIn(value), units: unit ?? unitIn(value) ?? null } };
      case 'choice': return { title, type, value: { value, title: meta?.options?.find((o) => o.value === value)?.title ?? String(value) } };
      case 'list': {
        const rows = (Array.isArray(value) ? value : [value]).map((row: Rec) => Object.entries(meta?.of ?? {}).filter(([k]) => !columns || columns.includes(k))
          .flatMap(([k, f]) => { const one = shown(f, row?.[k], row?.[`${k}Unit`], open); return one ? [one] : []; }));
        return { title, type, value: rows.slice(0, 50), ...(rows.length > 50 ? { more: rows.length - 50 } : {}) };
      }
      default: return { title, type, value };
    }
  }
  const unitFor = (spec: any, scope: Rec) => (spec && typeof spec === 'object' && 'from' in spec ? read(scope, `${spec.from}Unit`) : undefined);
  /** What a step was given, in the names of its action. */
  function inputsOf(run: Run, s: Rec, v: Visit, open = false): Shows[] {
    const scope = scopeOf(run, v);
    const fields = s.action ? seed.actions[s.action]?.input ?? {} : {};
    return Object.entries(s.input ?? {}).flatMap(([name, spec]) => {
      const meta = fields[name] ?? { type: 'text', title: name };
      const one = shown(meta, valueOf(spec, scope), unitFor(spec, scope), open);
      return one ? [one] : [];
    });
  }
  /** What a task shows: only what the flow names, so it can be read without the right to see the record. */
  function showsOf(run: Run, s: Rec, v: Visit): Shows[] {
    const scope = scopeOf(run, v);
    return (s.show ?? []).flatMap((item: string | Rec) => {
      const path = typeof item === 'string' ? item : item.field;
      const one = shown(metaOf(run, path), read(scope, path), read(scope, `${path}Unit`), true, typeof item === 'string' ? undefined : item.of);
      return one ? [one] : [];
    });
  }

  // ── the engine ──

  const stepOf = (run: Run, id: string): Rec | undefined => run.doc.steps?.find((s: Rec) => s.id === id);
  const titleOf = (run: Run, id: string): string => stepOf(run, id)?.title ?? id;
  const visitOf = (run: Run, seq: number | undefined) => run.visits.find((v) => v.seq === seq);
  const isLive = (v: Visit) => LIVE.includes(v.state);
  const active = (run: Run) => run.visits.filter(isLive);
  function log(run: Run, code: string, v: Visit | null, who: Person | null = null, params: Rec = {}) {
    if (!ahead) run.log.push({ at: stamp(), code, step: v?.step ?? null, title: v ? titleOf(run, v.step) : null, who, params });
  }
  function statusOf(run: Run): Status {
    if (run.ended) return ['completed', 'stopped'].includes(run.ended.as) ? 'completed' : run.ended.as as Status;
    if (run.held) return 'held';
    const live = active(run);
    if (live.some((v) => v.state === 'stuck')) return 'attention';
    if (run.leaving) return 'undoing';
    return live.some((v) => v.state === 'ready' || v.state === 'working') || run.tokens.length ? 'running' : 'waiting';
  }
  const busy = new Set<string>();
  function touch(run: Run) {
    run.status = statusOf(run);
    run.rev += 1;
    run.changedAt = stamp();
    const waits = !run.ended && !run.held && (run.tokens.length > 0 || active(run).some((v) => v.state === 'working' || (v.state === 'waiting' && !!v.waits?.due)));
    if (waits && !run.frozen) busy.add(run.id);
    else busy.delete(run.id);
  }

  function goTo(run: Run, target: string | undefined, from: Visit) {
    if (target === 'undo') return leave(run, { undo: true, why: 'step', title: titleOf(run, from.step) });
    if (target === 'attention') return stick(run, from, 'chosen', { exit: from.exit ?? 'next' });
    if (target) run.tokens.push({ at: target, group: from.group, row: from.row, item: from.item });
    return undefined;
  }
  function finish(run: Run, v: Visit, end: StepState, target: string | undefined, exit = 'next') {
    v.state = end;
    v.endedAt = stamp();
    v.exit = exit;
    delete v.nextAt;
    delete v.problem;
    closeTask(run, v, 'overdue');
    goTo(run, target, v);
  }
  function stick(run: Run, v: Visit, code: string, params: Rec = {}) {
    v.state = 'stuck';
    v.problem = { code, params, since: stamp() };
    delete v.nextAt;
    log(run, 'stuck', v, null, { code });
    if (ahead) { ahead.then.push({ kind: 'attention', title: titleOf(run, v.step) }); ahead.over = true; }
  }
  function close(run: Run, v: Visit, end: StepState, why: string) {
    v.state = end;
    v.endedAt = stamp();
    v.exit = why;
    delete v.nextAt;
    closeTask(run, v, why);
  }
  /** Looking ahead ends at a step that waits, that splits, or that reads what was only thought to be done. */
  function stops(s: Rec): boolean {
    if (!ahead) return false;
    const reads = s.type === 'decision' && (s.branches ?? []).flatMap((b: Rec) => comparisons(b.when)).some((c: Rec) => ahead!.unknown.some((u) => c.field.startsWith(`steps.${u}.`)));
    const kind = ['flow', 'parallel', 'each'].includes(s.type) ? 'do' : ['approval', 'wait', 'waitEvent'].includes(s.type) ? 'wait' : reads ? 'depends' : null;
    if (!kind) return false;
    ahead.then.push({ kind, title: s.title ?? s.id });
    ahead.over = true;
    return true;
  }

  function enter(run: Run, { at, group, row, item }: Token) {
    if (group && group.join === at) return arrive(run, group);
    const s = stepOf(run, at);
    if (!s || stops(s)) return undefined;
    const v: Visit = { seq: ++run.seq, step: at, kind: 'do', nth: 1 + run.visits.filter((x) => x.kind === 'do' && x.step === at && x.row === row).length, group, row, item, state: 'ready', startedAt: stamp(), endedAt: null };
    run.visits.push(v);
    const kind = KINDS[s.type];
    return kind ? kind(run, v, s) : stick(run, v, 'gone', { title: s.title ?? s.id });
  }
  const placeOf = (run: Run, at: string, s: Rec): boolean => {
    if (at === 'first') return run.visits.filter((v) => v.kind === 'do' && stepOf(run, v.step)?.type === 'action').length === 1;
    if (at === 'end') return stepOf(run, s.next)?.type === 'end' && stepOf(run, s.next)?.as !== 'stopped';
    return at === s.id;
  };
  const KINDS: Record<string, (run: Run, v: Visit, s: Rec) => void> = {
    action(run, v, s) {
      const a = seed.actions[s.action];
      v.action = s.action;
      v.component = a?.component ?? String(s.action ?? '').split('.')[0];
      v.input = inputsOf(run, s, v);
      if (ahead) {
        ahead.then.push({ kind: 'do', title: s.title ?? s.id });
        ahead.unknown.push(s.id);
        v.out = {};
        v.back = backOf(s);
        finish(run, v, 'done', s.next);
        return;
      }
      v.state = 'working';
      v.attempts = 0;
      v.nextAt = nowMs() + CALL_MS;
      if (run.script.working && placeOf(run, run.script.working, s)) {
        v.attempts = 1;
        v.lastAt = stamp();
        v.slow = !!run.script.slow;
        delete run.script.working;
      }
    },
    find(run, v, s) {
      const where = Object.fromEntries(Object.entries(s.where ?? {}).map(([k, x]) => [k, valueOf(x, scopeOf(run, v))]));
      const page = s.find ? String(s.find).split('.').slice(0, 2).join('.') : '';
      const found = collectionOf(page);
      const rows = found ? found.collection.items.map((item) => seen(found.collection, item)).filter((r) => Object.entries(where).every(([k, x]) => idIn(r[k]) === idIn(x))) : [];
      if (s.take === 'one' && rows.length === 0 && !building && !ahead) return finish(run, v, 'done', s.none ?? 'attention', 'none');
      v.out = s.take === 'list' ? { rows } : rows[0] ?? { ...where };
      return finish(run, v, 'done', s.next);
    },
    decision(run, v, s) {
      const scope = scopeOf(run, v);
      for (const [i, b] of (s.branches ?? []).entries()) {
        const judged = run.script.unclear ? null : holds(b.when, scope);
        if (judged === null) {
          delete run.script.unclear;
          const [first] = comparisons(b.when);
          return stick(run, v, 'unclear', { title: (first && metaOf(run, first.field)?.title) ?? b.title ?? s.title });
        }
        if (judged) {
          v.chose = { branch: i, title: b.title ?? null, because: because(run, b.when, scope) };
          log(run, 'chose', v, null, { branch: b.title ?? i });
          return finish(run, v, 'done', b.next, `branches.${i}`);
        }
      }
      v.chose = { branch: null, title: s.otherwise?.title ?? null, because: (s.branches ?? []).flatMap((b: Rec) => because(run, b.when, scope)) };
      log(run, 'chose', v, null, { branch: s.otherwise?.title ?? null });
      return finish(run, v, 'done', s.otherwise?.next, 'otherwise');
    },
    approval(run, v, s) {
      const span = spanOf(s.due);
      const due = run.script.due ?? (span === null ? null : nowMs() + span);
      v.state = 'waiting';
      v.waits = { kind: 'person', who: [], title: null, due: due === null ? null : iso(due) };
      ask(run, v, s.who, s.except);
    },
    wait(run, v, s) {
      const until = s.until ? Date.parse(valueOf(s.until, scopeOf(run, v))) : nowMs() + (spanOf(s.for) ?? 0);
      v.state = 'waiting';
      v.waits = { kind: 'time', title: null, due: iso(Number.isNaN(until) ? nowMs() : until) };
    },
    waitEvent(_run, v, s) {
      const span = spanOf(s.due);
      v.state = 'waiting';
      v.waits = { kind: 'event', title: seed.events[s.event]?.title ?? null, due: span === null ? null : iso(nowMs() + span) };
    },
    parallel(run, v, s) {
      v.state = 'done';
      v.endedAt = stamp();
      v.exit = 'branches';
      const branches = s.branches ?? [];
      const group: Group = { id: ++run.groups, join: s.join, open: branches.length, parent: v.group, owner: v.seq, row: v.row, item: v.item };
      for (const b of branches) run.tokens.push({ at: b.next, group, row: v.row, item: v.item });
    },
    each(run, v, s) {
      const rows = read(scopeOf(run, v), s.rows);
      const list: Rec[] = Array.isArray(rows) ? rows : [];
      v.rows = { total: list.length, done: 0 };
      if (!list.length) return finish(run, v, 'done', s.join, 'do');
      v.state = 'waiting';
      const group: Group = { id: ++run.groups, join: s.join, open: list.length, parent: v.group, owner: v.seq, row: v.row, item: v.item };
      list.forEach((item, i) => run.tokens.push({ at: s.do, group, row: i + 1, item }));
      return undefined;
    },
    flow(run, v, s) {
      const doc = versions.get(s.flow);
      if (!doc) return stick(run, v, 'gone', { title: s.title ?? s.id });
      const scope = scopeOf(run, v);
      const given = Object.fromEntries(Object.entries(s.input ?? {}).map(([k, x]) => [k, valueOf(x, scope)]));
      const child = begin(doc.get(newest(s.flow))!, newest(s.flow), given, { kind: 'flow', title: run.doc.title ?? run.flow, who: null }, null, run.script, run.id);
      v.state = 'waiting';
      v.waits = { kind: 'flow', title: s.title ?? null, due: null };
      v.child = child.id;
      run.children.push(child.id);
      return undefined;
    },
    undo(run, v, s) {
      // it waits while what was done is taken back, as the engine has it
      v.state = 'waiting';
      leave(run, { undo: true, next: s.next, why: 'step', visit: v.seq });
    },
    end(run, v, s) {
      v.state = 'done';
      v.endedAt = stamp();
      end(run, s.as ?? 'completed', s.title ?? null, null, null);
    },
  };

  /** The ways that went on at the same time, or the rows of a list, that meet again. */
  function arrive(run: Run, group: Group) {
    group.open -= 1;
    const owner = visitOf(run, group.owner);
    if (owner?.rows) owner.rows.done += 1;
    if (group.open > 0) return;
    if (owner && owner.state === 'waiting') { owner.state = 'done'; owner.endedAt = stamp(); owner.exit = 'do'; }
    if (group.join) run.tokens.push({ at: group.join, group: group.parent, row: group.row, item: group.item });
  }

  /** Asks a component to do the action of a step: done, refused, or no answer. */
  function call(run: Run, v: Visit) {
    const s = stepOf(run, v.step)!;
    const a = seed.actions[v.action!];
    v.attempts = (v.attempts ?? 0) + 1;
    v.lastAt = stamp();
    const { stuck, refuse } = run.script;
    if (stuck && placeOf(run, stuck.at, s)) {
      delete run.script.stuck;
      v.attempts = stuck.attempts ?? v.attempts;
      v.unsure = !!stuck.params?.unsure;
      return stick(run, v, stuck.code, stuck.params ?? {});
    }
    if (refuse?.[s.id]) {
      const code = refuse[s.id];
      delete refuse[s.id];
      v.refused = { code, title: a?.refusals.find((r) => r.code === code)?.title ?? code };
      log(run, 'refused', v, null, { code });
      const known = s.refused?.[code];
      return finish(run, v, 'refused', known ?? run.doc.defaults?.refused ?? 'undo', known ? `refused.${code}` : 'refused.other');
    }
    if (!building && state.down.includes(v.component!)) {
      if (v.attempts >= TRIES) return stick(run, v, 'no-answer', { component: seed.components[v.component!] ?? v.component, for: '1h', ...(a?.idempotent === false ? { unsure: true } : {}) });
      log(run, 'retry', v, null, { code: 'component-down', attempt: v.attempts });
      v.nextAt = nowMs() + AGAIN_MS;
      return undefined;
    }
    v.out = outcomeOf(run, v, s, a);
    v.output = Object.entries(v.out).flatMap(([k, x]) => { const one = shown(a?.output[k], x); return one && a?.output[k] ? [one] : []; });
    v.back = backOf(s);
    log(run, 'done', v);
    return finish(run, v, 'done', s.next);
  }

  /** What an action did: a record it changed, or one it made. Samples find the one the records already have. */
  function outcomeOf(run: Run, v: Visit, s: Rec, a: SeedAction | undefined): Rec {
    if (!a) return {};
    const [component, , name] = String(s.action).split('.');
    const step = tmf(component)?.steps.find((x) => x.name === name);
    const about = run.about && collectionOf(run.about.resource);
    const record = about && about.collection.items.find((x) => x.id === run.about!.id);
    if (step?.changes && about && record && step.changes.collection === about.collection.path && !building && about.collection.status) {
      putAt(record, about.collection.status, step.changes.to);
      if ('lastUpdate' in about.collection.shape) record.lastUpdate = stamp();
    }
    const target = step?.makes && tmf(component)?.collections.find((c) => c.path === step.makes!.collection);
    if (!target) return record && about ? { record: { id: record.id, name: nameOf(about.collection.page, seen(about.collection, record)) } } : {};
    // what refers to the record the process is about
    const refers = Object.entries(target.shape).filter(([, x]) => x.kind === 'reference' && run.about && Object.keys(x.to ?? {}).includes(run.about.resource)).map(([k]) => k);
    const theirs = target.items.find((x) => refers.some((k) => splitId(String(seen(target, x)[k]?.id ?? '')).id === run.about?.id));
    if (theirs || building) return theirs ? { record: { id: theirs.id, name: nameOf(target.page, seen(target, theirs)) } } : {};
    const scope = scopeOf(run, v);
    const values: Rec = Object.fromEntries(Object.entries(s.input ?? {}).map(([k, x]) => [k, valueOf(x, scope)]).filter(([k, x]) => k in target.shape && !isEmpty(x)));
    for (const k of refers) values[k] = { id: run.about!.id, name: run.about!.name };
    const made = madeRecord(tmf(component)!, target, writeRecord(target.shape, values, mock.units), step!.makes!.to);
    return { record: { id: made.id, name: nameOf(target.page, seen(target, made)) } };
  }

  /** How a step that was just done can be taken back: as the flow says, or as its component does. */
  function backOf(s: Rec): Back | undefined {
    if (s.undo === 'none') return { state: 'never' };
    if (s.undo?.by) return { state: 'manual', by: s.undo.by, text: s.undo.text };
    if (s.undo?.action) return { state: 'possible', action: s.undo.action, title: seed.actions[s.undo.action]?.title ?? s.undo.action };
    const undo = seed.actions[s.action]?.undo;
    if (!undo) return undefined;
    if ('never' in undo) return { state: 'never', why: undo.never };
    return { state: 'possible', action: undo.action, title: undo.title ?? seed.actions[undo.action]?.title ?? undo.action };
  }

  // ── leaving: taken back from the last to the first (03-mesin-alur.md, 3.5) ──

  const pending = (v: Visit) => !!v.child || (!!v.action && v.kind === 'do' && (v.state === 'working' || !!v.unsure));
  function leave(run: Run, l: Leaving) {
    if (run.ended) return;
    if (run.leaving) {
      const from = visitOf(run, run.leaving.visit);
      if (from && isLive(from)) close(run, from, 'stopped', l.why);
      l.undo = l.undo || run.leaving.undo;
    } else {
      log(run, 'undoing', l.visit ? visitOf(run, l.visit) ?? null : null, l.by ?? null, { why: l.why, ...(l.title ? { title: l.title } : {}) });
    }
    run.leaving = l;
    run.tokens = [];
    for (const v of active(run)) if (v.kind === 'do' && v.seq !== l.visit && !pending(v)) close(run, v, 'stopped', l.why);
    goOn(run);
  }
  function goOn(run: Run) {
    const l = run.leaving;
    if (!l || run.ended || active(run).some((v) => v.seq !== l.visit)) return undefined;
    if (l.undo) {
      const last = run.visits.filter((v) => v.kind === 'do' && v.state === 'done' && (v.back?.state === 'possible' || v.back?.state === 'manual')).at(-1);
      if (last) return takeBack(run, last);
      run.left = run.visits.filter((v) => v.kind === 'do' && v.state === 'done' && v.back).map((v) => ({ step: v.step, title: titleOf(run, v.step), ...(v.back!.why ? { why: v.back!.why } : {}) }));
      if (ahead) for (const x of run.left) ahead.then.push({ kind: 'keep', title: x.title, ...(x.why ? { why: x.why } : {}) });
    }
    run.leaving = null;
    const from = visitOf(run, l.visit);
    const asked = !!from && isLive(from);
    if (asked && l.next === 'attention') return stick(run, from!, 'chosen', { exit: 'next' });
    if (asked) { from!.state = 'done'; from!.endedAt = stamp(); from!.exit = 'next'; }
    if (!l.next || l.next === 'undo') return end(run, 'undone', l.title ?? null, l.by ?? null, l.reason ?? null);
    run.tokens.push({ at: l.next, group: from?.group ?? null, row: from?.row ?? null, item: from?.item ?? null });
    return undefined;
  }
  function takeBack(run: Run, v: Visit) {
    const u: Visit = { seq: ++run.seq, step: v.step, kind: 'undo', of: v.seq, nth: v.nth, group: v.group, row: v.row, item: v.item, state: 'ready', startedAt: stamp(), endedAt: null };
    v.back!.state = 'working';
    run.visits.push(u);
    if (ahead) {
      ahead.then.push({ kind: 'undo', title: v.back!.text || v.back!.title || titleOf(run, v.step), ...(v.back!.by ? { manual: true } : {}) });
      return tookBack(run, u);
    }
    if (v.back!.by) {
      u.state = 'waiting';
      u.waits = { kind: 'person', who: [], title: null, due: null };
      log(run, 'asked', u, null, { text: v.back!.text });
      return ask(run, u, v.back!.by, []);
    }
    u.state = 'working';
    u.action = v.back!.action;
    u.component = String(v.back!.action ?? '').split('.')[0];
    u.attempts = 0;
    u.nextAt = nowMs() + CALL_MS;
    u.slow = !!run.script.slow;
    return undefined;
  }
  function tookBack(run: Run, u: Visit) {
    u.state = 'done';
    u.endedAt = stamp();
    delete u.nextAt;
    const v = visitOf(run, u.of);
    if (v?.back) {
      v.state = 'undone';
      v.back.state = 'done';
      v.back.at = stamp();
      log(run, 'undone', v, null, { title: v.back.title ?? v.back.text ?? null });
    }
    goOn(run);
  }
  /** The component is asked to take a step back. */
  function callBack(run: Run, u: Visit) {
    u.attempts = (u.attempts ?? 0) + 1;
    u.lastAt = stamp();
    const failing = !!run.script.undoFails;
    if (failing || (!building && state.down.includes(u.component!))) {
      if (failing || u.attempts >= TRIES) {
        delete run.script.undoFails;
        const v = visitOf(run, u.of);
        if (v?.back) v.back.state = 'failed';
        return stick(run, u, 'undo-failed', { component: seed.components[u.component!] ?? u.component });
      }
      u.nextAt = nowMs() + AGAIN_MS;
      return undefined;
    }
    return tookBack(run, u);
  }
  function end(run: Run, as: string, title: string | null, by: Person | null, reason: string | null) {
    for (const v of active(run)) close(run, v, 'stopped', 'end');
    run.leaving = null;
    run.tokens = [];
    run.ended = { as, title, by, reason, left: run.left };
    run.endedAt = stamp();
    log(run, 'ended', null, by, { as, ...(title ? { title } : {}) });
    const parent = run.parent ? runs.get(run.parent) : undefined;
    const waiting = parent?.visits.find((v) => v.child === run.id && isLive(v));
    if (parent && waiting && !ahead) {
      const s = stepOf(parent, waiting.step)!;
      waiting.out = { outcome: as };
      finish(parent, waiting, 'done', as === 'completed' || !s.stopped ? s.next : s.stopped, as === 'completed' || !s.stopped ? 'next' : 'stopped');
      settle(parent);
    }
  }
  /** Somebody ends the process, with or without taking back what was done. */
  function cancel(run: Run, undo: boolean, by: Person | null, reason: string) {
    log(run, 'cancelled', null, by, { undo });
    if (undo) leave(run, { undo: true, why: 'cancel', by, reason });
    else end(run, 'cancelled', null, by, reason);
  }
  /** An event that ends the process, as a rule of its flow says. */
  function stop(run: Run, rule: Rec) {
    const target = rule.next ?? 'undo';
    log(run, 'stopped', null, null, { title: rule.title ?? null, event: rule.event });
    leave(run, { undo: target === 'undo', ...(target === 'undo' ? {} : { next: target }), why: 'stop', title: rule.title ?? null });
  }

  /** Does what can be done now: every step at once while samples are made and while looking ahead. */
  function settle(run: Run) {
    const instant = building || !!ahead;
    for (let i = 0; i < 5000; i += 1) {
      if (run.ended || run.held || ahead?.over) break;
      const token = run.tokens.shift();
      if (token) {
        if (building) fake! += 3000;
        enter(run, token);
        continue;
      }
      const due = instant ? active(run).find((v) => v.state === 'working' && !v.slow) : undefined;
      if (!due) break;
      if (building) fake! += 2000;
      if (due.kind === 'undo') callBack(run, due);
      else call(run, due);
    }
    if (!ahead) touch(run);
  }

  // ── tasks (flow-api.md, 5) ──

  /** Who may decide: roles, persons, or either; and who may not, because they asked for it themselves. */
  function deciders(run: Run, who: Rec | undefined, except: Rec[] | undefined) {
    const roles: string[] = [];
    const persons: string[] = [];
    const scope = scopeOf(run);
    const personIn = (side: any): string | null => { const value = sideOf(side, scope); return value === undefined || value === null ? null : idIn(value); };
    const walk = (w: Rec | undefined) => {
      if (!w) return;
      if (w.role) roles.push(String(w.role));
      if (w.person) { const id = personIn(w.person); if (id) persons.push(id); }
      for (const x of w.any ?? []) walk(x);
    };
    walk(who);
    const without = (except ?? [{ from: 'start.by' }]).map(personIn).filter((x): x is string => !!x);
    return { roles, persons, except: without, who: [...roles.map((id) => ({ role: { id, title: roleTitle(id) } })), ...persons.map((id) => ({ person: personOf(id) }))] };
  }
  function ask(run: Run, v: Visit, who: Rec | undefined, except: Rec[] | undefined) {
    if (ahead) return;
    const back = v.kind === 'undo' ? visitOf(run, v.of)?.back : undefined;
    const d = deciders(run, who, except);
    v.waits!.who = d.who;
    const task: Task = {
      id: uuid(3, ++counter), run: run.id, seq: v.seq, kind: back ? 'undo' : 'approval', title: back?.text || titleOf(run, v.step), state: 'open',
      show: back ? [] : showsOf(run, stepOf(run, v.step)!, v), who: d.who, roles: d.roles, persons: d.persons, except: d.except,
      submitted: { by: run.start.by ? { id: run.start.by.id, name: run.start.by.name ?? null } : null, at: run.startedAt },
      askedAt: stamp(), due: v.waits!.due, late: false, aboutChangedAt: null, decided: null, closed: null, overAt: null, rev: 1,
    };
    tasks.set(task.id, task);
    v.task = task.id;
    log(run, 'asked', v);
    const anybody = !run.script.nobody && (d.persons.some((id) => !d.except.includes(id)) || people().persons.some((p) => !d.except.includes(p.id) && p.roles.some((r) => d.roles.includes(r))));
    if (!anybody && mock.people) stick(run, v, 'nobody', { title: titleOf(run, v.step) });
  }
  /** The task of a visit that is over for another reason than an answer. */
  function closeTask(run: Run, v: Visit, why: string) {
    const task = v.task && tasks.get(v.task);
    if (!task || task.state !== 'open' || ahead) return;
    const title = run.leaving?.title ?? run.ended?.title ?? null;
    task.state = 'closed';
    task.closed = { why: why === 'stop' || why === 'cancel' ? (why === 'cancel' ? 'cancelled' : 'stop') : why === 'overdue' ? 'overdue' : 'undone', ...(title ? { title } : {}), at: stamp() };
    task.overAt = stamp();
    task.rev += 1;
  }
  /** An answer to a visit that waits for somebody. */
  function decideVisit(run: Run, v: Visit, outcome: string, note: string | null, by: Person | null, insteadOf: Person | null) {
    if (v.kind === 'undo') return tookBack(run, v);
    const s = stepOf(run, v.step)!;
    const i = (s.outcomes ?? []).findIndex((o: Rec) => o.id === outcome);
    const o = s.outcomes?.[i] ?? { id: outcome };
    const at = stamp();
    v.out = { outcome, by, note, at, insteadOf };
    v.decided = { outcome, title: o.title ?? outcome, by, insteadOf, note, at };
    log(run, 'decided', v, by, { outcome: o.title ?? outcome, ...(insteadOf ? { insteadOf: insteadOf.name } : {}) });
    return finish(run, v, 'done', o.next, `outcomes.${i}`);
  }
  function decideTask(task: Task, outcome: string, note: string | null, by: Person, insteadOf: Person | null) {
    const run = runs.get(task.run)!;
    const v = visitOf(run, task.seq)!;
    task.state = 'decided';
    task.decided = { outcome, title: task.kind === 'undo' ? SAY.done : stepOf(run, v.step)?.outcomes?.find((o: Rec) => o.id === outcome)?.title ?? outcome, by, insteadOf, note, at: stamp() };
    task.overAt = stamp();
    task.rev += 1;
    decideVisit(run, v, outcome, note, by, insteadOf);
    settle(run);
  }
  /** What follows from an answer, when everything goes well, up to where the process waits. Nothing is changed. */
  function foresee(run: Run, task: Task, answer: string): Rec[] {
    const copy = structuredClone(run);
    const was = fake;
    ahead = { then: [], over: false, unknown: [] };
    try {
      const v = visitOf(copy, task.seq)!;
      for (const x of active(copy)) if (x.seq !== v.seq && x.state === 'working') x.state = 'waiting';
      if (answer) decideVisit(copy, v, answer, null, null, null);
      else { fake = task.due ? Date.parse(task.due) : nowMs(); due(copy, v); }
      if (v.state === 'stuck') return [{ kind: 'attention', title: titleOf(copy, v.step) }];
      settle(copy);
      if (copy.ended && !ahead.over) ahead.then.push({ kind: 'end', title: copy.ended.title, as: copy.ended.as });
      return ahead.then;
    } finally {
      ahead = null;
      fake = was;
    }
  }
  /** Whom somebody stands in for today. */
  const standsFor = (id: string) => [...absences.values()].filter((a) => a.substitute.id === id && Date.parse(a.from) <= Date.now() && Date.parse(a.until) > Date.now());
  const meant = (task: Task, id: string, roles: string[]) => task.persons.includes(id) || task.roles.some((r) => roles.includes(r));
  function mayDecide(task: Task, who: Who): { insteadOf?: Person; why?: string } {
    if (task.state !== 'open') return { why: task.state };
    if (task.except.includes(who.id)) return { why: 'own-work' };
    if (meant(task, who.id, who.roleIds)) return {};
    const other = standsFor(who.id).find((a) => meant(task, a.person.id, a.roles) && !task.except.includes(a.person.id));
    return other ? { insteadOf: other.person } : { why: 'not-yours' };
  }
  const visible = (task: Task, who: Who, reads: boolean) => reads || meant(task, who.id, who.roleIds) || task.decided?.by?.id === who.id || standsFor(who.id).some((a) => meant(task, a.person.id, a.roles));

  // ── what the service answers ──

  const flowTitle = (run: Run) => run.doc.title ?? run.flow;
  function waitsJSON(v: Visit, full: boolean) {
    if (v.state !== 'waiting' || !v.waits) return undefined;
    const { kind, who, title, due: until } = v.waits;
    return { kind, ...(full && kind === 'person' ? { who: who ?? [] } : {}), title, due: until };
  }
  const visitTitle = (run: Run, v: Visit) => (v.kind === 'undo' ? visitOf(run, v.of)?.back?.title ?? titleOf(run, v.step) : titleOf(run, v.step));
  const nowOf = (run: Run, full: boolean) => active(run).filter((v) => !(v.rows && v.state === 'waiting')).map((v) => {
    const waits = waitsJSON(v, full);
    return { ...(full ? { step: v.step } : {}), title: visitTitle(run, v), state: v.state, ...(waits ? { waits } : {}) };
  });
  function attentionOf(run: Run) {
    const v = active(run).find((x) => x.state === 'stuck');
    return v?.problem ? { step: v.step, code: v.problem.code, since: v.problem.since, params: v.problem.params } : null;
  }
  /** A process in a list. */
  function runJSON(run: Run): Rec {
    if (run.frozen) { const { id, number, flow, about, status, now, attention, startedAt, changedAt, endedAt } = run.frozen; return { id, number, flow, about, status, now, attention, startedAt, changedAt, endedAt }; }
    return { id: run.id, number: run.number, flow: { id: run.flow, title: flowTitle(run), version: run.version }, about: run.about, status: run.status, now: nowOf(run, true), attention: attentionOf(run), startedAt: run.startedAt, changedAt: run.changedAt, endedAt: run.endedAt };
  }
  /** A process for somebody who may see the record it is about, but not processes (flow-api.md, 4). */
  function summaryJSON(run: Run): Rec {
    const full = run.frozen ?? { ...runJSON(run), now: nowOf(run, false), ended: run.ended };
    return {
      number: full.number, flow: { id: full.flow.id, title: full.flow.title }, status: full.status,
      now: (full.now ?? []).map((n: Rec) => ({ title: n.title, state: n.state, ...(n.waits ? { waits: { kind: n.waits.kind, title: n.waits.title ?? null, due: n.waits.due ?? null } } : {}) })),
      startedAt: full.startedAt, changedAt: full.changedAt, endedAt: full.endedAt, ended: full.ended ? { as: full.ended.as, title: full.ended.title ?? null } : null,
    };
  }
  function stepJSON(run: Run, v: Visit): Rec {
    const s = stepOf(run, v.step) ?? {};
    const failing = run.visits.find((u) => u.kind === 'undo' && u.of === v.seq && u.state === 'stuck');
    const undo = v.back && { state: v.back.state, ...(v.back.title ? { title: v.back.title } : {}), ...(v.back.why ? { why: v.back.why } : {}), ...(v.back.text ? { text: v.back.text } : {}), ...(v.back.at ? { at: v.back.at } : {}), ...(failing?.problem ? { state: 'failed', problem: { code: failing.problem.code, params: failing.problem.params } } : {}) };
    const stuck = v.rows ? run.visits.filter((x) => x.group?.owner === v.seq && x.state === 'stuck').length : 0;
    return {
      step: v.step, visit: v.nth, row: v.row, title: titleOf(run, v.step), type: s.type ?? 'action', state: v.state, startedAt: v.startedAt, endedAt: v.endedAt,
      ...(v.input?.length ? { input: v.input } : {}),
      ...(s.type === 'action' ? { output: v.output ?? [] } : {}),
      ...(v.attempts !== undefined ? { attempts: v.attempts } : {}),
      ...(v.attempts && v.attempts > 1 && isLive(v) ? { lastAt: v.lastAt, nextAt: v.nextAt === undefined ? null : iso(v.nextAt) } : {}),
      ...(v.chose ? { chose: v.chose } : {}),
      ...(v.decided ? { decided: v.decided } : {}),
      ...(v.refused ? { refused: v.refused } : {}),
      ...(waitsJSON(v, true) ? { waits: waitsJSON(v, true) } : {}),
      ...(v.rows ? { rows: { total: v.rows.total, done: v.rows.done, stuck } } : {}),
      ...(v.problem && v.state === 'stuck' ? { problem: { code: v.problem.code, params: v.problem.params } } : {}),
      ...(v.skipped ? { skipped: v.skipped } : {}),
      ...(undo ? { undo } : {}),
    };
  }
  /** What can be done about a process now (flow-api.md, 8). */
  function can(run: Run): string[] {
    if (run.ended || run.frozen) return [];
    const out = [...new Set(active(run).filter((v) => v.state === 'stuck').flatMap((v) => MAY[v.problem!.code] ?? []))];
    return run.leaving || out.includes('cancel') ? out : [...out, 'cancel'];
  }
  function runFull(run: Run, handles: boolean): Rec {
    if (run.frozen) return { ...run.frozen, may: handles ? run.frozen.may ?? [] : [] };
    const family = (id: string) => { const r = runs.get(id); return r && { id: r.id, number: r.number, flow: { id: r.flow, title: flowTitle(r) }, status: r.status }; };
    return {
      ...runJSON(run),
      startedBy: run.startedBy,
      ended: run.ended && { as: run.ended.as, title: run.ended.title, by: run.ended.by, reason: run.ended.reason, left: run.ended.left },
      steps: run.visits.filter((v) => v.kind === 'do').map((v) => stepJSON(run, v)),
      parent: run.parent ? family(run.parent) ?? null : null,
      children: run.children.map(family).filter(Boolean),
      may: handles ? can(run) : [],
      document: run.doc,
    };
  }
  function taskJSON(task: Task, who: Who, full: boolean): Rec {
    const run = runs.get(task.run)!;
    const { insteadOf, why } = mayDecide(task, who);
    const s = stepOf(run, visitOf(run, task.seq)?.step ?? '') ?? {};
    const open = full && task.state === 'open';
    const outcomes = task.kind === 'undo'
      ? [{ id: 'done', title: SAY.done, note: 'optional', ...(open ? { then: foresee(run, task, 'done') } : {}) }]
      : (s.outcomes ?? []).map((o: Rec) => ({ id: o.id, title: o.title ?? o.id, note: o.note ?? 'optional', ...(open ? { then: foresee(run, task, o.id) } : {}) }));
    return {
      id: task.id, title: task.title, kind: task.kind, state: task.state, flow: { id: run.flow, title: flowTitle(run) }, run: { id: run.id, number: run.number },
      about: run.about, aboutChangedAt: task.aboutChangedAt, submitted: task.submitted, show: task.show, outcomes, due: task.due, late: task.late,
      ...(full ? { overdue: open && task.kind === 'approval' && s.overdue && task.due ? { then: foresee(run, task, '') } : null } : {}),
      who: task.who, insteadOf: insteadOf ?? null, askedAt: task.askedAt, decided: task.decided, closed: task.closed, may: !why, why: why ?? null,
    };
  }

  // ── beginning ──

  function begin(doc: Rec, version: number, start: Rec, startedBy: Run['startedBy'], about: Run['about'], script: Script, parent: string | null = null): Run {
    numbers += 1;
    const key = doc.start?.key ? String(valueOf(typeof doc.start.key === 'string' ? { from: doc.start.key } : doc.start.key, { start, now: stamp() }) ?? '') || null : null;
    const run: Run = {
      id: uuid(2, numbers), number: numbers, flow: doc.name, version, doc, about, start, key, status: 'running', held: false, visits: [], tokens: [], groups: 0, seq: 0, left: [],
      startedAt: stamp(), changedAt: stamp(), endedAt: null, startedBy, ended: null, leaving: null, log: [], rev: 0, parent, children: [], script: structuredClone(script),
    };
    runs.set(run.id, run);
    log(run, 'started', null, startedBy.who, startedBy.kind === 'event' ? { event: startedBy.title } : {});
    const first = doc.start?.next ?? doc.steps?.[0]?.id;
    if (script.held) { run.held = true; log(run, 'held', null); }
    if (first) run.tokens.push({ at: first, group: null, row: null, item: null });
    settle(run);
    return run;
  }
  /** A record that a flow begins with: what the process starts from, and what it is about. */
  function startFor(page: string, record: Rec, by: Person | null): { start: Rec; about: Run['about'] } {
    const start = { ...record, ...(by ? { by } : {}) };
    return { start, about: { resource: page, id: String(record.id), name: nameOf(page, record) } };
  }
  const liveFor = (flow: string, key: string | null) => (key ? [...runs.values()].find((r) => r.flow === flow && r.key === key && !r.ended) : undefined);

  // ── samples: some of every status, made from the flows of the application and the records of the mock ──

  /** The statuses a flow gives the record it is about, by its actions. */
  function statusAfter(run: Run): string | null {
    let status: string | null = null;
    for (const v of run.visits) {
      if (v.kind !== 'do' || v.state !== 'done' || !v.action) continue;
      const [component, , name] = v.action.split('.');
      const step = tmf(component)?.steps.find((x) => x.name === name);
      if (step?.changes && run.about && step.changes.collection === collectionOf(run.about.resource)?.collection.path) status = step.changes.to;
    }
    return status;
  }
  function samples() {
    const today = new Date();
    const at = (days: number, clock: string) => { const d = new Date(today); d.setDate(d.getDate() + days); d.setHours(Number(clock.slice(0, 2)), Number(clock.slice(3)), 0, 0); return d.getTime(); };
    const soon = at(0, '17:00') > Date.now() + 2 * 3_600_000 ? at(0, '17:00') : Date.now() + 3 * 3_600_000;
    building = true;
    try {
      for (const doc of seed.flows) {
        const page = doc.start?.event ? aboutOf(doc) : null;
        const found = page && collectionOf(page);
        if (!page || !found || !found.collection.items.length) continue;
        const { collection } = found;
        const made = collection.made[0];
        const records = [...collection.items].sort((a, b) => String(valueAt(b, made ?? 'id') ?? '').localeCompare(String(valueAt(a, made ?? 'id') ?? ''))).slice(0, 40);
        const status = (item: Rec) => (collection.status ? String(valueAt(item, collection.status) ?? '') : '');
        const changeOf = (action: unknown) => { const [component, , name] = String(action ?? '').split('.'); const step = tmf(component)?.steps.find((x) => x.name === name); return step?.changes?.collection === collection.path ? step.changes.to : null; };
        /** What the actions of the flow can make of the status of the record. */
        const produced = new Set((doc.steps ?? []).map((s: Rec) => changeOf(s.action)).filter(Boolean));
        const approvers = new Set((doc.steps ?? []).filter((s: Rec) => s.type === 'approval' && s.who?.role).map((s: Rec) => s.who.role));
        const persons = people().persons;
        const eligible = persons.filter((p) => p.roles.some((r) => approvers.has(r)));
        // somebody whose work it is, before somebody who may do everything
        const matrix = signIn?.domain?.access?.matrix;
        const breadth = (x: { roles: string[] }) => (matrix ? rows(matrix.resource).filter((r) => x.roles.includes(String(r[matrix.role]?.id))).length : 0);
        const first = (roles: string[]) => { const [p] = persons.filter((x) => x.roles.some((r) => roles.includes(r)) && !eligible.some((e) => e.id === x.id)).sort((a, b) => breadth(a) - breadth(b)); return p ? { id: p.id, name: p.name } : null; };
        // who makes such records, and who looks after processes
        const submitter = first(rolesWith(page.replace('.', '-'), { column: 'create' }));
        const handler = first(rolesWith(`${seed.component}-run`, { button: `${seed.component}:run.handle` }));
        const ended = doc.steps?.find((s: Rec) => s.type === 'action' && doc.steps.find((x: Rec) => x.id === s.next)?.type === 'end' && doc.steps.find((x: Rec) => x.id === s.next)?.as !== 'stopped');
        const silent = { component: seed.components[seed.actions[ended?.action]?.component ?? ''] ?? '', for: '1h' };
        const refusing = doc.steps?.find((s: Rec) => s.type === 'action' && s.refused && Object.keys(s.refused).length);
        // the status of the record when a rule of the flow stops it: { field: event.state, is: cancelled }
        const statusName = Object.entries(collection.shape).find(([, x]) => x.at === collection.status)?.[0] ?? collection.status;
        const stopsAt = comparisons(doc.stop?.[0]?.when).find((c) => collection.status && c.field === `event.${statusName}` && 'is' in c)?.is ?? null;
        // and when the flow begins with it: { field: start.state, is: acknowledged }
        const startsAt = comparisons(doc.start?.when).find((c) => collection.status && c.field === `start.${statusName}` && 'is' in c)?.is ?? null;
        const waits = (r: Run) => r.status === 'waiting' && active(r).some((v) => v.waits?.kind === 'person');
        interface Want { script: Script; ok: (run: Run) => boolean; then?: (run: Run) => void; expect?: (after: string | null) => string | null; live?: boolean }
        const wants: Want[] = [
          { script: { due: soon }, ok: waits, live: true },
          { script: { due: at(1, '09:00') }, ok: waits, live: true },
          { script: { approve: 0, stuck: { at: 'end', code: 'no-answer', attempts: 14, params: { ...silent, unsure: true } } }, ok: (r) => r.status === 'attention', live: true },
          { script: { working: 'first', slow: true }, ok: (r) => r.status === 'running', live: true },
          { script: { held: true }, ok: (r) => r.status === 'held', live: true },
          { script: { approve: 0, stuck: { at: 'end', code: 'no-answer', attempts: 9, params: silent }, slow: true }, ok: (r) => r.status === 'attention', then: (r) => cancel(r, true, handler, '-'), live: true },
          { script: { approve: 0 }, ok: (r) => r.ended?.as === 'completed' },
          { script: { approve: 0, by: eligible[1] ?? eligible[0] }, ok: (r) => r.ended?.as === 'completed' },
          ...(refusing ? [{ script: { refuse: { [refusing.id]: Object.keys(refusing.refused)[0] } }, ok: (r: Run) => r.ended?.as === 'stopped' }] : []),
          { script: { approve: 1 }, ok: (r) => r.ended?.as === 'stopped' },
          ...(doc.stop?.length ? [{ script: { approve: 0, stuck: { at: 'end', code: 'no-answer', attempts: 3, params: silent } }, ok: (r: Run) => r.status === 'attention', then: (r: Run) => stop(r, r.doc.stop[0]), expect: () => stopsAt }] : []),
          { script: { approve: 0, stuck: { at: 'end', code: 'no-answer', attempts: 6, params: silent } }, ok: (r) => r.status === 'attention', then: (r) => cancel(r, false, handler, '-') },
        ];
        const used = new Set<string>();
        const attempt = (item: Rec, want: Want, exact: boolean): Run | null => {
          fake = (Date.parse(String(valueAt(item, made ?? '') ?? '')) || Date.now() - 86_400_000) + 2000;
          const { start, about } = startFor(page, seen(collection, item), submitter);
          const run = begin(doc, 1, start, { kind: 'event', title: seed.events[doc.start.event]?.title ?? null, who: null }, about, want.script);
          for (let n = 0; n < 6 && want.script.approve !== undefined; n += 1) {
            const open = [...tasks.values()].find((t) => t.run === run.id && t.state === 'open');
            if (!open) break;
            fake += 3_600_000 + 1_200_000 * (run.number % 3);
            const by = want.script.by ?? eligible[run.number % Math.max(1, eligible.length)];
            const outcomes = stepOf(run, visitOf(run, open.seq)!.step)?.outcomes ?? [];
            if (!outcomes[want.script.approve] && open.kind === 'approval') break;
            decideTask(open, open.kind === 'undo' ? 'done' : outcomes[want.script.approve].id, null, by ? { id: by.id, name: by.name } : { id: 'flow', name: null }, null);
          }
          fake += 600_000;
          const fits = want.ok(run);
          if (fits && want.then) { fake += 3_600_000; want.then(run); settle(run); }
          const after = statusAfter(run);
          const expected = want.expect ? want.expect(after) : after;
          const same = expected === null ? !produced.has(status(item)) : expected === status(item);
          // what has ended may have been changed by somebody since; what goes on has the status its process gave it
          if (!fits || (!same && (exact || !(want.live || want.expect || (expected !== null && !produced.has(status(item))))))) {
            for (const id of [run.id, ...run.children]) { runs.delete(id); busy.delete(id); }
            for (const [id, t] of tasks) if (t.run === run.id) tasks.delete(id);
            return null;
          }
          // a record whose status does not fit its process gets the one it would have
          if (!same && collection.status && (want.live || want.expect) && (expected ?? startsAt)) putAt(item, collection.status, expected ?? startsAt);
          return run;
        };
        for (const want of wants) {
          for (const exact of [true, false]) {
            const item = records.find((x) => !used.has(String(x.id)) && attempt(x, want, exact));
            if (item) { used.add(String(item.id)); break; }
          }
        }
        // the older records have had their processes
        const before: Want[] = [{ script: { approve: 0 }, ok: (r) => !!r.ended }, ...(refusing ? [{ script: { refuse: { [refusing.id]: Object.keys(refusing.refused)[0] } }, ok: (r: Run) => !!r.ended }] : []), { script: { approve: 1 }, ok: (r) => !!r.ended }];
        for (const item of records.slice(0, 30)) {
          if (used.has(String(item.id))) continue;
          if (before.some((want) => attempt(item, want, true)) || attempt(item, before[0], false)) used.add(String(item.id));
        }
      }
    } finally {
      building = false;
      fake = null;
    }
    // numbered in the order they began
    const all = [...runs.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const renamed = new Map<string, string>();
    all.forEach((run, i) => { run.number = 1001 + i; renamed.set(run.id, uuid(2, run.number)); });
    runs.clear();
    for (const run of all) {
      run.id = renamed.get(run.id)!;
      run.parent = run.parent && (renamed.get(run.parent) ?? null);
      run.children = run.children.map((c) => renamed.get(c) ?? c);
      runs.set(run.id, run);
      touch(run);
      run.rev = 1;
    }
    for (const task of tasks.values()) task.run = renamed.get(task.run) ?? task.run;
    numbers = 1000 + all.length;
  }
  samples();

  // ── what happens to records: events (flow-api.md, 1, 10) ──

  async function versionFor(flow: string, cookie?: string): Promise<{ doc: Rec; version: number; held: boolean }> {
    const known = { doc: versions.get(flow)!.get(newest(flow))!, version: newest(flow), held: false };
    if (!cookie || !mock.flow) return known;
    try {
      const base = `http://127.0.0.1:${port}${seed.basePath}/flow/${encodeURIComponent(flow)}`;
      const info = await fetch(base, { headers: { cookie } }).then((r) => (r.ok ? r.json() : null)) as Rec | null;
      const n = info?.version?.number;
      if (!n) return known;
      if (!versions.get(flow)!.has(n)) {
        const version = await fetch(`${base}/version/${n}`, { headers: { cookie } }).then((r) => (r.ok ? r.json() : null)) as Rec | null;
        if (version?.document) versions.get(flow)!.set(n, version.document);
      }
      return versions.get(flow)!.has(n) ? { doc: versions.get(flow)!.get(n)!, version: n, held: info.state === 'paused' } : known;
    } catch {
      return known;
    }
  }
  let port = 0;

  async function heard(event: string, page: string, record: Rec, by: Person | null, cookie?: string) {
    for (const flow of versions.keys()) {
      const { doc, version, held } = await versionFor(flow, cookie);
      if (doc.start?.event !== event) continue;
      const { start, about } = startFor(page, record, by);
      if (holds(doc.start.when, { start, now: stamp() }) !== true) continue;
      const key = doc.start.key ? String(valueOf(typeof doc.start.key === 'string' ? { from: doc.start.key } : doc.start.key, { start }) ?? '') : null;
      if (liveFor(flow, key)) continue;
      const run = begin(doc, version, start, { kind: 'event', title: seed.events[event]?.title ?? null, who: null }, about, {});
      if (held) { run.held = true; log(run, 'held', null); touch(run); }
    }
    for (const run of runs.values()) {
      if (run.ended || run.frozen) continue;
      const scope = { ...scopeOf(run), event: record };
      const matches = (rule: Rec) => rule.event === event && Object.entries(rule.match ?? {}).every(([a, b]) => idIn(read(scope, a)) === idIn(read(scope, String(b)))) && holds(rule.when, scope) === true;
      const rule = (run.doc.stop ?? []).find(matches);
      if (rule && !run.leaving) { stop(run, rule); settle(run); continue; }
      for (const v of active(run)) {
        const s = stepOf(run, v.step);
        if (v.state === 'waiting' && s?.type === 'waitEvent' && matches(s)) { v.out = record; log(run, 'event', v, null, { event: seed.events[event]?.title ?? event }); finish(run, v, 'done', s.next); settle(run); }
      }
      if (run.about?.resource === page && run.about.id === String(record.id)) {
        for (const task of tasks.values()) if (task.run === run.id && task.state === 'open') { task.aboutChangedAt = stamp(); task.rev += 1; }
      }
    }
  }

  // ── handling (flow-api.md, 4 and 8) ──

  /** What later steps read of a step: what has to be given when it is skipped. */
  function needed(run: Run, step: string): string[] {
    const out = new Set<string>();
    const pattern = new RegExp(`steps\\.${step.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.([A-Za-z0-9_]+)`, 'g');
    for (const s of run.doc.steps ?? []) if (s.id !== step) for (const [, field] of JSON.stringify(s).matchAll(pattern)) out.add(field);
    return [...out];
  }
  /** Somebody does a step again; `notDone`: they made sure it did not happen. */
  function retry(run: Run, v: Visit, by: Person | null, notDone: boolean) {
    log(run, 'retried', v, by, { code: v.problem?.code });
    const s = stepOf(run, v.step)!;
    delete v.problem;
    if (v.kind === 'undo') {
      const of = visitOf(run, v.of);
      if (of?.back) of.back.state = 'working';
      v.state = 'working';
      v.nextAt = nowMs() + CALL_MS;
      return;
    }
    if (s.type === 'action') {
      v.state = 'working';
      if (notDone) v.unsure = false;
      v.nextAt = nowMs() + CALL_MS;
      return;
    }
    // what is not a call is entered again: a decision judged, an approval asked anew
    v.state = 'ready';
    delete v.chose;
    KINDS[s.type]?.(run, v, s);
  }
  /** Somebody skips a step: what it would have given, they give. */
  function skip(run: Run, v: Visit, by: Person | null, reason: string, output: Rec) {
    log(run, 'skipped', v, by, {});
    const s = stepOf(run, v.step)!;
    v.skipped = { by, reason, at: stamp() };
    if (v.kind === 'undo') {
      // done by somebody by hand
      v.state = 'skipped';
      v.endedAt = stamp();
      delete v.problem;
      const of = visitOf(run, v.of);
      if (of?.back) { of.back.state = 'done'; of.back.at = stamp(); of.state = 'undone'; }
      goOn(run);
      return;
    }
    v.out = output;
    closeTask(run, v, 'overdue');
    if (s.type === 'decision') {
      const i = typeof output.branch === 'number' ? output.branch : null;
      const b = i === null ? null : s.branches?.[i];
      v.chose = { branch: b ? i : null, title: (b ? b.title : s.otherwise?.title) ?? null, because: [] };
      finish(run, v, 'skipped', b ? b.next : s.otherwise?.next, b ? `branches.${i}` : 'otherwise');
      return;
    }
    if (s.type === 'approval') {
      const i = Math.max(0, (s.outcomes ?? []).findIndex((o: Rec) => o.id === output.outcome));
      finish(run, v, 'skipped', s.outcomes?.[i]?.next, `outcomes.${i}`);
      return;
    }
    finish(run, v, 'skipped', s.type === 'each' || s.type === 'parallel' ? s.join : s.next);
  }
  /** A task that nobody may answer, or that waits for somebody on purpose, given to one person. */
  function handOver(run: Run, task: Task, to: Person, by: Person | null, reason: string) {
    const v = visitOf(run, task.seq)!;
    task.who = [{ person: to }];
    task.persons = [to.id];
    task.roles = [];
    task.rev += 1;
    if (v.waits) v.waits.who = task.who;
    if (v.state === 'stuck') { delete v.problem; v.state = 'waiting'; }
    log(run, 'handed-over', v, by, { to: to.name ?? to.id, reason });
  }

  /** Events that could not be worked with (flow-api.md, 9). */
  const failed = new Map<string, Rec>();
  {
    const doc = seed.flows.find((d) => d.start?.event);
    const page = doc && aboutOf(doc);
    const found = page ? collectionOf(page) : undefined;
    const item = found?.collection.items[found.collection.items.length - 1];
    if (doc && page && found && item) {
      const statusField = Object.entries(found.collection.shape).find(([, x]) => x.at === found.collection.status)?.[0];
      failed.set('9001', { id: '9001', name: doc.start.event, title: seed.events[doc.start.event]?.title ?? doc.start.event, about: { resource: page, id: String(item.id), name: null }, at: iso(Date.now() - 2 * 3_600_000), attempts: 10, problem: { code: 'unclear', params: { title: (statusField && seed.resources[page!]?.fields[statusField]?.title) ?? statusField ?? '' } } });
    }
  }
  let events = 9001;

  /** How the engine is doing: who does not answer, how many wait for them, and events that failed. */
  function engine(): Rec {
    const live = [...runs.values()].filter((r) => !r.ended && !r.frozen).flatMap((r) => active(r));
    const heardOf = [...new Set(seed.flows.flatMap((d) => [d.start?.event, ...(d.stop ?? []).map((x: Rec) => x.event), ...(d.steps ?? []).map((x: Rec) => x.event)]).filter(Boolean).map((e) => String(e).split('.')[0]))].sort();
    const targets = Object.entries(seed.components).filter(([id]) => id !== seed.component && id !== mock.people?.id).map(([id, title]) => {
      const waiting = live.filter((v) => v.component === id && ((v.attempts ?? 0) > 1 || v.problem?.code === 'no-answer' || v.problem?.code === 'undo-failed'));
      const down = waiting.length > 0 || state.down.includes(id);
      const since = waiting.map((v) => v.problem?.since ?? v.startedAt).sort()[0] ?? null;
      return { component: id, title, state: down ? 'down' : 'up', since: down ? since : null, waiting: waiting.length };
    });
    return {
      lagSeconds: 0,
      due: live.filter((v) => v.state === 'working' || (v.waits?.due && Date.parse(v.waits.due) <= Date.now())).length,
      sources: heardOf.map((id) => ({ component: id, title: seed.components[id] ?? id, by: 'direct', connected: true, lastEventAt: null })),
      targets,
      events: { waiting: 0, failed: [...failed.values()].filter((e) => !e.state).length },
    };
  }

  /** A step that waited until a moment that has come. */
  function due(run: Run, v: Visit): boolean {
    const s = stepOf(run, v.step);
    if (!s || v.state !== 'waiting' || !v.waits?.due || Date.parse(v.waits.due) > nowMs()) return false;
    if (s.type === 'wait') { finish(run, v, 'done', s.next); return true; }
    if (['approval', 'waitEvent'].includes(s.type) && v.kind === 'do') {
      if (s.overdue?.next) { log(run, 'overdue', v); finish(run, v, 'done', s.overdue.next, 'overdue'); return true; }
      const task = v.task && tasks.get(v.task);
      if (task && !task.late) { task.late = true; task.rev += 1; log(run, 'overdue', v); return true; }
    }
    return false;
  }
  /** The engine at work: what is due now is done. */
  function sweep() {
    for (const id of [...busy]) {
      const run = runs.get(id);
      if (!run || run.ended || run.held) { busy.delete(id); continue; }
      let changed = run.tokens.length > 0;
      for (const v of active(run)) {
        if (v.state === 'working' && !v.slow && v.nextAt !== undefined && v.nextAt <= Date.now()) {
          if (v.kind === 'undo') callBack(run, v);
          else call(run, v);
          changed = true;
        } else if (due(run, v)) changed = true;
      }
      if (changed) settle(run);
    }
  }
  const timer = setInterval(sweep, 400);
  timer.unref?.();

  // ── requests ──

  const page = <T,>(all: T[], params: URLSearchParams) => {
    const offset = Math.max(0, Number(params.get('offset') ?? 0) || 0);
    const limit = Math.min(1000, Math.max(0, Number(params.get('limit') ?? 20) || 20));
    const some = all.slice(offset, offset + limit);
    return { status: 200, body: some, headers: { 'X-Total-Count': String(all.length), 'X-Result-Count': String(some.length) } };
  };
  const findRun = (id: string) => { const run = runs.get(id); if (!run) throw new Refusal(404, 'Not found'); return run; };
  const findTask = (id: string) => { const task = tasks.get(id); if (!task) throw new Refusal(404, 'Not found'); return task; };
  const person = (who: Who): Person => ({ id: who.id, name: who.name });
  const fresh = (req: IncomingMessage, rev: number) => {
    const seen = req.headers['if-match'];
    if (seen !== undefined && seen !== `"${rev}"`) throw new Refusal(412, 'It was changed since it was read', 'changed');
  };
  type Reply = { status: number; body?: unknown; headers?: Record<string, string> };
  const tagged = (body: unknown, rev: number, req: IncomingMessage): Reply => (req.headers['if-none-match'] === `"${rev}"` ? { status: 304, headers: { ETag: `"${rev}"` } } : { status: 200, body, headers: { ETag: `"${rev}"` } });

  async function answer(req: IncomingMessage, [word, id, sub]: string[], params: URLSearchParams): Promise<Reply> {
    const method = req.method ?? 'GET';
    const who = await whoAsks(req, mock.people);
    if (!who) throw new Refusal(401, 'Invalid or missing credentials', 'session');
    const rights: string[] = mock.people ? who.components[seed.component]?.run ?? [] : ['read', 'start', 'handle'];
    const may = (what: string) => rights.includes(what);
    const body = method === 'POST' ? await bodyOf(req).catch(() => { throw new Refusal(400, 'The body is not JSON', 'input'); }) : {};

    if (word === 'run') {
      if (!id && method === 'GET') {
        const about = params.get('about');
        if (!may('read') && !about) throw new Refusal(403, 'Forbidden');
        if (!may('read')) {
          const [resource, own] = [about!.slice(0, about!.indexOf('/')), about!.slice(about!.indexOf('/') + 1)];
          const found = collectionOf(resource);
          if (state.down.includes(resource.split('.')[0])) throw Object.assign(new Refusal(503, `${resource.split('.')[0]} does not answer`, 'component-down'), { component: resource.split('.')[0] });
          if (!found || !found.collection.items.some((x) => String(x.id) === own) || !(who.components[found.component.id]?.[resource.split('.')[1]] ?? []).includes('read')) throw new Refusal(404, 'Not found');
        }
        const statuses = params.get('status')?.split(',').filter(Boolean);
        const q = params.get('q')?.trim().toLowerCase().replace(/^#/, '');
        const [from, until] = [params.get('from'), params.get('until')].map((x) => (x ? Date.parse(x) : NaN));
        const mine = params.get('mine') === 'true' ? (run: Run) => (run.doc.owner ? (run.doc.owner.role ? who.roleIds.includes(run.doc.owner.role) : idIn(run.doc.owner.person) === who.id) : may('handle')) : () => true;
        const all = [...runs.values()].filter((run) => {
          const json = run.frozen ?? run;
          const status = json.status;
          return (!params.get('flow') || (run.frozen ? run.frozen.flow.id : run.flow) === params.get('flow'))
            && (!statuses || statuses.includes(status))
            && (!about || `${json.about?.resource}/${json.about?.id}` === about)
            && (!q || String(json.number) === q || String(json.about?.name ?? '').toLowerCase().includes(q))
            && (Number.isNaN(from) || Date.parse(json.startedAt) >= from) && (Number.isNaN(until) || Date.parse(json.startedAt) < until)
            && mine(run);
        }).sort((a, b) => (b.frozen?.number ?? b.number) - (a.frozen?.number ?? a.number));
        return page(all.map(may('read') ? runJSON : summaryJSON), params);
      }
      if (id && method === 'GET') {
        if (!may('read')) throw new Refusal(403, 'Forbidden');
        const run = findRun(id);
        if (sub === 'log') return page(run.frozen?.log ?? run.log, params);
        if (sub) throw new Refusal(404, 'Not found');
        return tagged(runFull(run, may('handle')), run.rev, req);
      }
      if (!id && method === 'POST') {
        if (!may('start')) throw new Refusal(403, 'Forbidden');
        const name = String(body.flow ?? '').trim();
        if (!name) throw inputError('flow', 'required');
        if (!versions.has(name)) throw new Refusal(404, 'Not found');
        const { doc, version, held } = await versionFor(name, req.headers.cookie);
        if (held) throw new Refusal(409, 'The flow is paused', 'paused');
        let start: Rec;
        let about: Run['about'] = null;
        if (doc.start?.event) {
          const said = String(body.about ?? '');
          const page = aboutOf(doc);
          const [resource, own] = [said.slice(0, said.indexOf('/')), said.slice(said.indexOf('/') + 1)];
          if (!said.includes('/')) throw inputError('about', 'required');
          if (resource !== page) throw inputError('about', 'type');
          const found = collectionOf(resource);
          if (state.down.includes(resource.split('.')[0])) throw Object.assign(new Refusal(503, `${resource.split('.')[0]} does not answer`, 'component-down'), { component: resource.split('.')[0] });
          const item = found?.collection.items.find((x) => String(x.id) === own);
          const readable = !mock.people || (who.components[found?.component.id ?? '']?.[resource.split('.')[1]] ?? []).includes('read');
          if (!found || !item || !readable) throw new Refusal(404, 'Not found');
          ({ start, about } = startFor(resource, seen(found.collection, item), person(who)));
        } else if (doc.start?.manual) {
          const given: Rec = body.start ?? {};
          const wrong: Rec[] = [];
          start = { by: person(who) };
          for (const ask of doc.start.manual.ask ?? []) {
            const value = given[ask.name];
            if (isEmpty(value)) { if (ask.required) wrong.push({ path: `start.${ask.name}`, code: 'required', message: 'required' }); continue; }
            if (ask.type === 'reference' && [ask.to].flat().length) {
              const ref = splitId(String(value?.id ?? value));
              const there = [ask.to].flat().some((page: string) => collectionOf(ref.page ?? page)?.collection.items.some((x) => String(x.id) === ref.id));
              if (!there) throw new Refusal(422, 'A record is not there', 'input', [{ path: `start.${ask.name}`, code: 'reference', message: 'reference' }]);
              const page = ref.page ?? [ask.to].flat()[0];
              const found = collectionOf(page)!;
              start[ask.name] = { ...seen(found.collection, found.collection.items.find((x) => String(x.id) === ref.id)!), id: ref.id };
            } else start[ask.name] = value;
          }
          if (wrong.length) throw new Refusal(400, 'Some answers are not right', 'input', wrong);
          const at = doc.start.about ? read({ start }, doc.start.about) : null;
          const page = aboutOf(doc);
          if (at && page) about = { resource: page, id: String(at.id), name: nameOf(page, at) };
        } else throw new Refusal(409, 'The flow begins by itself', 'status');
        if (holds(doc.start.when, { start, now: stamp() }) === false) throw new Refusal(409, 'The conditions of the flow are not met', 'not-met');
        const key = doc.start.key ? String(valueOf(typeof doc.start.key === 'string' ? { from: doc.start.key } : doc.start.key, { start }) ?? '') : null;
        const other = liveFor(name, key);
        if (other) throw new Refusal(409, 'A process for the same thing is under way', 'running', [{ code: 'running', message: 'running', params: { run: other.id, number: other.number } }]);
        const run = begin(doc, version, start, { kind: 'manual', title: null, who: person(who) }, about, {});
        return { status: 201, body: may('read') ? runFull(run, may('handle')) : summaryJSON(run), headers: { ETag: `"${run.rev}"` } };
      }
      if (id && method === 'POST' && ['retry', 'skip', 'cancel'].includes(sub)) {
        if (!may('handle')) throw new Refusal(403, 'Forbidden');
        const run = findRun(id);
        if (run.ended || run.frozen?.endedAt) throw new Refusal(409, 'The process has ended', 'ended');
        if (run.frozen) throw new Refusal(409, 'This cannot be done now', 'status');
        fresh(req, run.rev);
        const by = person(who);
        if (sub === 'cancel') {
          const reason = String(body.reason ?? '').trim();
          if (!reason) throw inputError('reason', 'required', 'reason');
          cancel(run, body.undo !== false, by, reason);
        } else {
          const step = body.step === undefined ? '' : String(body.step);
          const v = active(run).find((x) => x.state === 'stuck' && (!step || x.step === step));
          if (sub === 'skip' && !String(body.reason ?? '').trim()) throw inputError('reason', 'required', 'reason');
          if (!v || !(MAY[v.problem!.code] ?? []).includes(sub)) throw new Refusal(409, 'This cannot be done now', 'status');
          if (sub === 'retry') {
            if (v.unsure && body.sure !== 'not-done') throw new Refusal(409, 'Nobody knows whether it was done; it has to be looked up first', 'unsure');
            retry(run, v, by, body.sure === 'not-done');
          } else {
            const output: Rec = body.output && typeof body.output === 'object' ? body.output : {};
            const missing = v.kind === 'do' && stepOf(run, v.step)?.type === 'action' ? needed(run, v.step).filter((f) => isEmpty(output[f])) : [];
            const meta = seed.actions[stepOf(run, v.step)?.action]?.output ?? {};
            if (missing.length) throw new Refusal(409, 'Later steps need the result of this one', 'needs-output', missing.map((f) => ({ path: `output.${f}`, code: 'required', message: 'required', params: { title: meta[f]?.title ?? f, type: meta[f]?.type ?? 'text', ...(meta[f]?.to ? { to: meta[f].to } : {}) } })));
            skip(run, v, by, String(body.reason).trim(), output);
          }
        }
        settle(run);
        return { status: 200, body: runFull(run, true), headers: { ETag: `"${run.rev}"` } };
      }
      throw new Refusal(405, 'Method not allowed');
    }

    if (word === 'engine') {
      if (!may('handle')) throw new Refusal(403, 'Forbidden');
      if (method !== 'GET' || id) throw new Refusal(405, 'Method not allowed');
      return { status: 200, body: engine() };
    }

    if (word === 'event') {
      if (!may('handle')) throw new Refusal(403, 'Forbidden');
      if (!id && method === 'GET') {
        const status = params.get('status') ?? 'failed';
        return page([...failed.values()].filter((e) => (e.state ?? 'failed') === status).map(({ state: _state, ...e }) => e).sort((a, b) => Number(b.id) - Number(a.id)), params);
      }
      if (id && method === 'POST' && ['retry', 'drop'].includes(sub)) {
        const event = failed.get(id);
        if (sub === 'drop' && !String(body.reason ?? '').trim()) throw inputError('reason', 'required', 'reason');
        if (!event || event.state) throw new Refusal(409, 'This cannot be done now', 'status');
        if (sub === 'drop') event.state = 'dropped';
        else {
          event.state = 'done';
          const found = collectionOf(event.about.resource);
          const item = found?.collection.items.find((x) => String(x.id) === event.about.id);
          if (found && item) await heard(event.name, event.about.resource, seen(found.collection, item), null, req.headers.cookie);
        }
        return { status: 204 };
      }
      throw new Refusal(405, 'Method not allowed');
    }

    if (word === 'task') {
      if (!id && method === 'GET') {
        const mine = params.get('mine') === 'true';
        if (!mine && !may('read')) throw new Refusal(403, 'Forbidden');
        const status = params.get('status') ?? 'open';
        if (!['open', 'decided', 'closed'].includes(status)) throw inputError('status', 'unknown');
        const others = standsFor(who.id);
        // what waits for somebody is what they may decide: not what the one they stand in for asked for themselves
        const all = [...tasks.values()].filter((t) => t.state === status && (!mine || (status === 'decided' ? t.decided?.by?.id === who.id
          : !t.except.includes(who.id) && (meant(t, who.id, who.roleIds) || others.some((a) => meant(t, a.person.id, a.roles) && !t.except.includes(a.person.id)))))).sort((a, b) => (status === 'open'
          ? (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.askedAt.localeCompare(b.askedAt)
          : (b.overAt ?? '').localeCompare(a.overAt ?? '')));
        return page(all.map((t) => taskJSON(t, who, false)), params);
      }
      const task = findTask(id);
      if (!visible(task, who, may('read'))) throw new Refusal(404, 'Not found');
      if (method === 'GET' && !sub) return tagged(taskJSON(task, who, true), task.rev, req);
      if (method === 'POST' && sub === 'decide') {
        const outcome = String(body.outcome ?? '').trim();
        if (!outcome) throw inputError('outcome', 'required');
        const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
        const { why } = mayDecide(task, who);
        if (why === 'own-work') throw new Refusal(403, 'Nobody decides about what they asked for themselves', 'own-work');
        if (why === 'not-yours') throw new Refusal(403, 'This task is for somebody else', 'not-yours');
        if (task.state === 'decided') throw new Refusal(409, 'Somebody has decided already', 'decided', [{ code: 'decided', message: 'decided', params: task.decided }]);
        if (task.state === 'closed') throw new Refusal(409, 'The task is closed', 'closed', [{ code: 'closed', message: 'closed', params: task.closed }]);
        fresh(req, task.rev);
        const run = runs.get(task.run)!;
        const s = stepOf(run, visitOf(run, task.seq)!.step)!;
        if (task.kind === 'undo' ? outcome !== 'done' : !(s.outcomes ?? []).some((o: Rec) => o.id === outcome)) throw inputError('outcome', 'unknown');
        if (task.kind === 'approval' && s.outcomes.find((o: Rec) => o.id === outcome).note === 'required' && !note) throw inputError('note', 'required', 'note');
        decideTask(task, outcome, note, person(who), mayDecide(task, who).insteadOf ?? null);
        return tagged(taskJSON(task, who, true), task.rev, req);
      }
      if (method === 'POST' && sub === 'handOver') {
        if (!may('handle')) throw new Refusal(403, 'Forbidden');
        const to = String(body.to?.person ?? '').trim();
        if (!to) throw inputError('to.person', 'required');
        if (!String(body.reason ?? '').trim()) throw inputError('reason', 'required', 'reason');
        const run = runs.get(task.run)!;
        const v = visitOf(run, task.seq);
        if (task.state !== 'open' || !v || !isLive(v) || (v.state === 'stuck' && !['nobody', 'chosen'].includes(v.problem?.code ?? ''))) throw new Refusal(409, 'The task is closed', 'closed');
        handOver(run, task, { id: to, name: body.to?.name ?? personOf(to).name }, person(who), String(body.reason).trim());
        settle(run);
        return tagged(taskJSON(task, who, true), task.rev, req);
      }
      throw new Refusal(405, 'Method not allowed');
    }

    if (word === 'absence') {
      if (!id && method === 'GET') {
        const mine = params.get('mine') === 'true';
        if (!mine && !may('handle')) throw new Refusal(403, 'Forbidden');
        const all = [...absences.values()].filter((a) => Date.parse(a.until) > Date.now() && (!mine || a.person.id === who.id || a.substitute.id === who.id)).sort((a, b) => a.from.localeCompare(b.from));
        return { status: 200, body: all.map(({ roles: _roles, ...a }) => a) };
      }
      if (!id && method === 'POST') {
        const substitute = String(body.substitute ?? '').trim();
        if (!substitute) throw inputError('substitute', 'required');
        const [from, until] = [body.from ? Date.parse(body.from) : Date.now(), body.until ? Date.parse(body.until) : NaN];
        if (Number.isNaN(from)) throw inputError('from', 'type');
        if (!body.until) throw inputError('until', 'required');
        if (Number.isNaN(until)) throw inputError('until', 'type');
        if (substitute === who.id) throw inputError('substitute', 'own');
        if (until <= from || until < Date.now()) throw inputError('until', 'too-early');
        if (until - from > 60 * 86_400_000) throw inputError('until', 'too-long');
        const absence: Absence = { id: uuid(4, ++counter), person: person(who), roles: who.roleIds, substitute: { id: substitute, name: body.substituteName ?? personOf(substitute).name }, from: iso(from), until: iso(until), reason: body.reason?.trim() || null };
        absences.set(absence.id, absence);
        const { roles: _roles, ...shown } = absence;
        return { status: 201, body: shown };
      }
      if (id && method === 'DELETE') {
        const absence = absences.get(id);
        if (!absence || (absence.person.id !== who.id && !may('handle'))) throw new Refusal(404, 'Not found');
        absences.delete(id);
        return { status: 204 };
      }
      throw new Refusal(405, 'Method not allowed');
    }
    throw new Refusal(404, 'Not found');
  }

  // ── what tests and the panel set up (/__mock/runs) ──

  async function control(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      send(res, 200, {
        runs: [...runs.values()].map((r) => ({ ...runJSON(r), startedBy: r.frozen?.startedBy ?? r.startedBy })),
        tasks: [...tasks.values()].map((t) => ({ id: t.id, title: t.title, kind: t.kind, state: t.state, run: t.run, number: runs.get(t.run)?.number, about: runs.get(t.run)?.about, roles: t.roles, persons: t.persons, except: t.except, due: t.due })),
      });
      return;
    }
    const body = await bodyOf(req);
    const said: Rec = {};
    if (typeof body.events === 'boolean') hearing = body.events;
    if (body.late) {
      const task = findTask(body.late);
      const run = runs.get(task.run)!;
      const v = visitOf(run, task.seq)!;
      task.due = iso(Date.now() - 1000);
      if (v.waits) v.waits.due = task.due;
      due(run, v);
      settle(run);
      said.task = task.id;
    }
    if (body.answer) {
      const task = findTask(body.answer);
      const holders = people().persons.filter((p) => !task.except.includes(p.id) && (task.persons.includes(p.id) || p.roles.some((r) => task.roles.includes(r))));
      const by = holders.find((p) => p.id === body.by) ?? holders.find((p) => p.id !== body.not) ?? holders[0];
      if (!by || task.state !== 'open') throw new Refusal(409, 'Nobody else can answer it', 'status');
      const run = runs.get(task.run)!;
      const outcome = body.outcome ?? (task.kind === 'undo' ? 'done' : stepOf(run, visitOf(run, task.seq)!.step)?.outcomes?.[0]?.id);
      decideTask(task, outcome, body.note ?? null, { id: by.id, name: by.name }, null);
      said.task = task.id;
      said.by = by;
    }
    if (body.start) {
      // a flow of the test's own is a version of the flow of that name
      if (body.start.document) {
        const known = versions.get(body.start.document.name) ?? versions.set(body.start.document.name, new Map()).get(body.start.document.name)!;
        known.set(Math.max(0, ...known.keys()) + 1, body.start.document);
      }
      const name = body.start.document?.name ?? body.start.flow;
      const doc = name ? versions.get(name)?.get(newest(name)) : seed.flows[0];
      const p = doc && aboutOf(doc);
      const found = p && collectionOf(p);
      const item = found && found.collection.items.find((x) => String(x.id) === String(body.start.about));
      if (!doc || !found || !item) throw new Refusal(404, 'No such record');
      const by = body.start.by ? personOf(body.start.by) : null;
      const { start, about } = startFor(p, seen(found.collection, item), by);
      const run = begin(doc, newest(doc.name), start, { kind: 'event', title: seed.events[doc.start.event]?.title ?? null, who: null }, about, body.start.script ?? {});
      said.run = run.id;
    }
    if (body.failed) {
      for (let i = 0; i < Number(body.failed); i += 1) {
        const model = [...failed.values()][0];
        if (!model) break;
        events += 1;
        failed.set(String(events), { ...structuredClone(model), id: String(events), state: undefined, at: stamp() });
      }
      said.failed = [...failed.values()].filter((e) => !e.state).length;
    }
    if (body.cancel) {
      const run = findRun(body.cancel.run);
      cancel(run, body.cancel.undo !== false, body.cancel.by ? personOf(body.cancel.by) : null, body.cancel.reason ?? '-');
      settle(run);
      said.run = run.id;
    }
    if (Array.isArray(body.put)) {
      for (const json of body.put) {
        const run: Run = {
          id: json.id, number: json.number, flow: json.flow.id, version: json.flow.version ?? 1, doc: json.document, about: json.about ?? null, start: {}, key: null, status: json.status, held: false, visits: [], tokens: [], groups: 0, seq: 0, left: [],
          startedAt: json.startedAt, changedAt: json.changedAt, endedAt: json.endedAt, startedBy: json.startedBy, ended: json.ended, leaving: null, log: json.log ?? [], rev: 1, parent: null, children: [], script: {}, frozen: json,
        };
        runs.set(run.id, run);
      }
      said.put = body.put.length;
    }
    if (body.many) {
      const models = [...runs.values()].filter((r) => !r.frozen && !r.parent);
      for (let i = 0; i < Number(body.many) && models.length; i += 1) {
        const model = models[i % models.length];
        const copy: Run = { ...structuredClone({ ...model, frozen: undefined }), frozen: undefined };
        numbers += 1;
        copy.number = numbers;
        copy.id = uuid(2, numbers);
        const back = (i % 59) * 86_400_000 + (i % 24) * 3_600_000;
        copy.startedAt = iso(Date.parse(model.startedAt) - back);
        copy.changedAt = iso(Date.parse(model.changedAt) - back);
        copy.visits.forEach((v) => { delete v.task; v.slow = true; });
        runs.set(copy.id, copy);
      }
      said.runs = runs.size;
    }
    send(res, 200, said);
  }

  return {
    name: 'portal:mock-runs',
    configureServer(server) {
      server.httpServer?.once('listening', () => { const address = server.httpServer!.address(); port = typeof address === 'object' && address ? address.port : 0; });
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://mock.local');
        const path = url.pathname.startsWith(`${seed.basePath}/`) ? url.pathname.slice(seed.basePath.length + 1).split('/').map(decodeURIComponent) : [];
        if (!WORDS.includes(path[0])) return next();
        port ||= req.socket.localPort ?? 0;
        const key = req.method === 'POST' && req.headers['idempotency-key'] ? `${req.url} ${String(req.headers['idempotency-key'])}` : undefined;
        const again = key && replies.get(key);
        const reply = (r: Reply) => {
          res.statusCode = r.status;
          res.setHeader('X-Mock-Part', 'runs');
          res.setHeader('Cache-Control', 'no-cache');
          for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v);
          if (r.body === undefined) { res.end(); return; }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(r.body));
        };
        if (again) { reply(again); return undefined; }
        answer(req, path, url.searchParams).then((r) => { if (key && r.status < 500) replies.set(key, { status: r.status, body: r.body, headers: r.headers ?? {} }); reply(r); }, (err: unknown) => {
          const refusal = err instanceof Refusal ? err : new Refusal(500, err instanceof Error ? err.message : 'Mock error');
          if (!(err instanceof Refusal)) server.config.logger.error(`runs mock: ${err instanceof Error ? err.stack : String(err)}`);
          const body: Rec = { code: String(refusal.status), reason: STATUS_CODES[refusal.status], status: String(refusal.status), message: refusal.message, ...(refusal.problem ? { problem: refusal.problem } : {}), ...(refusal.errors ? { errors: refusal.errors } : {}) };
          const component = (refusal as Refusal & { component?: string }).component;
          if (component) body.component = component;
          reply({ status: refusal.status, body, headers: component ? { 'Retry-After': '1' } : {} });
        });
        return undefined;
      });
    },
    /** How many processes of a flow there are, by status: for the list of flows (mock/flow.ts). */
    count(flow: string) {
      const out: Counts = { held: 0, running: 0, waiting: 0, attention: 0, undoing: 0 };
      for (const run of runs.values()) {
        const status = (run.frozen?.status ?? run.status) as keyof Counts;
        if ((run.frozen?.flow.id ?? run.flow) === flow && status in out) out[status] += 1;
      }
      return out;
    },
    onChange({ page: changed, kind, record, by, cookie }) {
      if (!hearing) return;
      const events = kind === 'created' ? [`${changed}.created`] : [`${changed}.changed`, `${changed}.stateChanged`];
      void (async () => { for (const event of events) await heard(event, changed, clean(record), by ? { id: by.id, name: by.name } : null, cookie); })();
    },
    control,
  };
}
