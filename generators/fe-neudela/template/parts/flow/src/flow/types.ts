// A flow as the service keeps it (flow/v1), what one can be put together from (GET /catalog), and what the
// service says about it. What is not named here is kept as it is: a newer service may know more.

export type Scalar = string | number | boolean;
export type Take = 'first' | 'last' | 'count' | 'sum' | 'min' | 'max';

// ── values ──

/** Read from somewhere: `start.customer`, `steps.reserve.record.id`, `item.quantity`, `now`. */
export interface From { from: string; take?: Take; or?: Scalar; plus?: string; minus?: string }
/** Words with data between braces: `Pesanan {start.customer}`. */
export interface Words { text: string }
/** An amount with its unit, or a record that was picked. */
export interface Fixed { value: unknown }
/** One line for each entry of a list. */
export interface Each { each: string; when?: When; as: Value | Inputs }
export type Value = Scalar | From | Words | Fixed | Each;
export interface Inputs { [name: string]: Value }

export interface Money { value: number; unit: string }
export interface Quantity { amount: number; units: string }

// ── conditions ──

export type Side = Scalar | From | { value: Money | Quantity };
/** How two things are compared; exactly one of them is in a condition. */
export const OPERATORS = ['filled', 'is', 'isNot', 'in', 'notIn', 'contains', 'atLeast', 'atMost', 'moreThan', 'lessThan', 'between', 'before', 'after', 'on'] as const;
export type Operator = (typeof OPERATORS)[number];
export type Compare = { field: string; take?: Take } & { [K in Operator]?: K extends 'filled' ? boolean : K extends 'in' | 'notIn' ? Scalar[] : K extends 'between' ? [Side, Side] : Side };
export interface All { all: When[] }
export interface Any { any: When[] }
/** About the lines of a list. */
export type Lines = { where: When } & ({ some: string } | { every: string } | { none: string });
export type When = All | Any | Lines | Compare;

// ── who ──

export type Who = { role: string } | { person: Side } | { any: Who[] };

// ── the flow ──

export interface Ask { name: string; type: FieldType; title?: string; required?: boolean; to?: string | string[] | null; min?: number; max?: number; [more: string]: unknown }
export interface Schedule { every: 'day' | 'week' | 'month'; on?: (string | number)[]; at: string }
export interface Start {
  event?: string;
  manual?: { ask?: Ask[] };
  schedule?: Schedule;
  when?: When;
  next?: string;
  about?: string;
  key?: string | Words;
}
export interface Stop { title?: string; event: string; match?: Record<string, string>; when?: When; next?: string }
export interface Retry { for: string }
export interface Defaults { retry?: Retry; failed?: string; refused?: string }

export const STEP_TYPES = ['action', 'find', 'decision', 'approval', 'wait', 'waitEvent', 'parallel', 'each', 'flow', 'undo', 'end'] as const;
export type StepType = (typeof STEP_TYPES)[number];

export interface Branch { title?: string; when?: When; next?: string }
export interface Outcome { id: string; title?: string; note?: 'optional' | 'required'; next?: string }
export type Shown = string | { field: string; of: string[] };
/** What happens to a step that is finished when the process is called off. */
export type Undoing = 'none' | { action: string; input?: Inputs } | { by: Who; text: string };

export interface Step {
  id: string;
  type: StepType | (string & {});
  title?: string;
  note?: string;
  next?: string;
  // action
  action?: string;
  input?: Inputs;
  retry?: Retry;
  failed?: string;
  refused?: Record<string, string>;
  undo?: Undoing;
  // find
  find?: string;
  where?: Inputs;
  take?: 'one' | 'list';
  none?: string;
  // decision, parallel
  branches?: Branch[];
  otherwise?: { title?: string; next?: string };
  join?: string;
  // approval
  who?: Who;
  except?: Side[];
  due?: string;
  remind?: string[];
  show?: Shown[];
  outcomes?: Outcome[];
  overdue?: { next: string };
  // wait, waitEvent
  for?: string;
  until?: From;
  event?: string;
  match?: Record<string, string>;
  when?: When;
  since?: string;
  // each
  rows?: string;
  atOnce?: number;
  do?: string;
  // flow
  flow?: string;
  stopped?: string;
  // end
  as?: 'completed' | 'stopped';
  [more: string]: unknown;
}

/** How it is shown. It changes nothing about how the flow runs. */
export interface View { straight?: Record<string, string>; folded?: string[] }

export interface FlowDocument {
  apiVersion: 'flow/v1';
  kind: 'Flow';
  name: string;
  title?: string;
  description?: string;
  owner?: Who;
  start?: Start;
  stop?: Stop[];
  defaults?: Defaults;
  steps: Step[];
  view?: View;
}

/** Targets every flow has: everything is undone and the process stops, or it waits for somebody. */
export const UNDO = 'undo';
export const ATTENTION = 'attention';
/** What starts a flow is on a card of its own; no step can have this id. */
export const START = '@start';

// ── what a flow can be put together from: capabilities/v1 of each part of the app ──

export type FieldType = 'text' | 'number' | 'integer' | 'boolean' | 'date' | 'time' | 'datetime' | 'choice' | 'money' | 'quantity' | 'period' | 'reference' | 'record' | 'list' | 'file';
export interface Field {
  type: FieldType;
  title: string;
  help?: string;
  at?: string;
  options?: { value: Scalar; title: string }[];
  open?: boolean;
  /** The resource it refers to, or several; null = nobody in this app keeps it. */
  to?: string | string[] | null;
  of?: Record<string, Field>;
  hidden?: boolean;
  personal?: boolean;
  // only what is asked for
  required?: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  maxLength?: number;
}
export interface Resource {
  title: string;
  plural?: string;
  nameField: string | string[] | null;
  path: string;
  fields: Record<string, Field>;
  states?: { field: string; moves: { from: string | null; to: string; action: string }[] };
}
export interface EventInfo { title: string; resource: string }
export interface Refusal { code: string; title: string }
export interface Action {
  title: string;
  description?: string;
  icon?: string;
  tone?: 'brand' | 'neutral' | 'danger';
  resource: string;
  kind: 'change' | 'create';
  from?: string[];
  to?: string;
  input: Record<string, Field>;
  output: Record<string, Field>;
  does?: string[];
  emits?: string[];
  refusals: Refusal[];
  undo: { action: string; input: Record<string, string>; title?: string } | { never: string };
  example?: Record<string, unknown>;
  hidden?: boolean;
  retired?: { since: string; instead?: string; why?: string };
}
export interface Query { title: string; resource: string; call: { method: string; path: string }; filters: string[] }
export interface Component {
  component: string;
  title: string;
  basePath: string;
  resources: Record<string, Resource>;
  events: Record<string, EventInfo>;
  actions: Record<string, Action>;
  queries: Record<string, Query>;
}

export type PartKind = 'text' | 'value' | 'rows' | 'when' | 'branches' | 'outcomes' | 'who' | 'span' | 'event' | 'action' | 'find' | 'flow' | 'choice' | 'switch';
export interface Part { at: string; kind: PartKind | (string & {}); title: string; required?: boolean; options?: { value: Scalar; title: string }[] }
export interface ExitInfo { at: string; title?: string; main?: boolean }
/** A kind of step, as data: one that this app has never heard of can still be drawn and filled in. */
export interface Kind { type: string; title: string; hint?: string; icon?: string; group?: string; parts?: Part[]; exits?: ExitInfo[]; says?: string }

export interface Catalog {
  components: Component[];
  flows: { id: string; title: string; ask?: Ask[] | null }[];
  roles: { id: string; title: string }[];
  steps: Kind[];
  limits: { steps: number; rows?: number; retry?: string; wait?: string };
}

// ── what the service says ──

export interface Person { id: string; name: string }
export interface Problem { step: string | null; field?: string | null; code: string; level: 'error' | 'warning'; params?: Record<string, any> }
export interface Version { number: number; source: string; note?: string | null; publishedAt: string; publishedBy?: Person | null; runs?: number; warnings?: Problem[] }
export interface RunCounts { held: number; running: number; waiting: number; attention: number; undoing: number }
export interface FlowInfo {
  id: string;
  title: string;
  description?: string | null;
  origin: 'yaml' | 'canvas' | (string & {});
  state: 'draft' | 'active' | 'paused' | 'broken';
  start?: { kind: 'event' | 'manual' | 'schedule'; title?: string | null; event?: string | null; about?: string | null; conditional?: boolean; ask?: Ask[] | null; schedule?: Schedule; /** When it begins next; null while it is paused. */ nextAt?: string | null } | null;
  version?: Version | null;
  draft?: { basedOn?: number | null; changedAt: string; changedBy?: Person | null } | null;
  offered?: { number: number } | null;
  runs?: RunCounts;
  problems?: Problem[];
}
export interface Draft { document: FlowDocument; basedOn?: number | null; newest?: number | null; changedAt?: string | null; changedBy?: Person | null }

// ── a value as the service sends it, to be read by somebody ──

export interface Shows { title: string; type: FieldType; value?: any; more?: number; personal?: boolean }

export interface Because { title: string; type: FieldType; value?: any; is: Operator; than?: any; holds: boolean }
export interface Chose { branch: number | null; title?: string; because?: Because[] }

/** What a trial did, step by step. */
export interface Tried {
  /** `undone` = everything that was done is taken back, and it leads nowhere from there. */
  end: { step: string | null; title: string; as: 'completed' | 'stopped' | 'undone' } | null;
  problems: Problem[];
  /** `kind: undo` = the step is taken back, under the title of what does that. */
  steps: { step: string; title: string; type: string; kind?: 'do' | 'undo'; result: string; refused?: Refusal; outcome?: { id: string; title: string }; chose?: Chose; input?: Shows[]; output?: Shows[]; after?: string; next?: string | null; row?: number | null }[];
}
/** What answers for what nobody can know beforehand: what an action does, what somebody decides, what is waited for. */
export interface Answer { refused?: string; outcome?: string; overdue?: boolean; event?: Record<string, unknown>; output?: Record<string, unknown>; stopped?: boolean; none?: boolean; failed?: boolean }

// ── a process that runs, drawn with the flow it follows ──

export type StepState = 'ready' | 'working' | 'waiting' | 'done' | 'refused' | 'stuck' | 'skipped' | 'stopped' | 'undone';
export interface RunStep {
  step: string;
  visit?: number;
  row?: number | null;
  title: string;
  type: string;
  state: StepState;
  startedAt?: string;
  endedAt?: string;
  attempts?: number;
  lastAt?: string;
  nextAt?: string;
  input?: Shows[];
  output?: Shows[];
  chose?: Chose;
  decided?: { outcome: string; title: string; by?: Person | null; insteadOf?: Person | null; note?: string | null; at: string };
  refused?: Refusal;
  problem?: { code: string; params?: Record<string, any> };
  waits?: { kind: 'person' | 'time' | 'event' | 'flow'; who?: ({ role: { id: string; title: string } } | { person: Person })[]; title?: string | null; due?: string | null };
  rows?: { total: number; done: number; stuck: number };
  skipped?: { by?: Person | null; reason?: string; at: string };
  undo?: { state: 'possible' | 'never' | 'manual' | 'working' | 'done' | 'failed'; title?: string; why?: string; at?: string };
}
export interface Run {
  id?: string;
  number: number;
  flow: { id: string; title: string; version?: number };
  status: 'held' | 'running' | 'waiting' | 'attention' | 'undoing' | 'completed' | 'undone' | 'cancelled';
  startedAt: string;
  endedAt?: string | null;
  startedBy?: { kind: string; title?: string | null; who?: Person | null };
  ended?: { as?: 'completed' | 'stopped'; title?: string | null; by?: Person | null; reason?: string | null; left?: unknown } | null;
  steps: RunStep[];
  document: FlowDocument;
}
