// Processes, their steps and the tasks of people, as the orchestrator answers them (docs/solution-engine/kontrak/
// flow-api.md, 4 and 5). What is not named here is kept as it is: a newer service may say more.

export interface Person { id: string; name: string | null }
/** A record somebody can be led to; `resource: null` = nobody in this application keeps it. */
export interface Ref { resource: string | null; id: string; name: string | null }
/** A value for somebody to read. Personal values of a process come without one. */
export interface Shows { title: string; type: string; value?: any; more?: number; personal?: boolean }

export type Status = 'held' | 'running' | 'waiting' | 'attention' | 'undoing' | 'completed' | 'undone' | 'cancelled';
export type StepState = 'ready' | 'working' | 'waiting' | 'done' | 'refused' | 'stuck' | 'skipped' | 'stopped' | 'undone';

export interface Waits { kind: 'person' | 'time' | 'event' | 'flow'; who?: Who[]; title?: string | null; due?: string | null }
export type Who = { role: { id: string; title: string } } | { person: Person };
export interface Now { step?: string; title: string; state: StepState; waits?: Waits }
export interface Attention { step: string; code: string; since: string; params?: Record<string, any> }
export interface Ended { as: 'completed' | 'stopped' | 'undone' | 'cancelled'; title?: string | null; by?: Person | null; reason?: string | null; left?: { step: string; title: string; why?: string }[] }

/** A process in a list; without `id`, `about` and `attention` for whoever may only read the record it is about. */
export interface RunLine {
  id?: string;
  number: number;
  flow: { id: string; title: string; version?: number };
  about?: Ref | null;
  status: Status;
  now: Now[];
  attention?: Attention | null;
  startedAt: string;
  changedAt: string;
  endedAt: string | null;
  ended?: Pick<Ended, 'as' | 'title'> | null;
}

export interface Because { title: string; type: string; value?: any; is: string; than?: any; holds: boolean }
export interface RunStep {
  step: string;
  visit?: number;
  row?: number | null;
  title: string;
  type: string;
  state: StepState;
  startedAt?: string;
  endedAt?: string | null;
  attempts?: number;
  lastAt?: string;
  nextAt?: string | null;
  input?: Shows[];
  output?: Shows[];
  chose?: { branch: number | null; title?: string | null; because?: Because[] };
  decided?: { outcome: string; title: string; by?: Person | null; insteadOf?: Person | null; note?: string | null; at: string };
  refused?: { code: string; title: string };
  problem?: { code: string; params?: Record<string, any> };
  waits?: Waits;
  rows?: { total: number; done: number; stuck: number };
  skipped?: { by?: Person | null; reason?: string; at: string };
  undo?: { state: 'possible' | 'never' | 'manual' | 'working' | 'done' | 'failed'; title?: string; why?: string; text?: string; at?: string; problem?: { code: string; params?: Record<string, any> } };
}
export interface Family { id: string; number: number; flow: { id: string; title: string }; status: Status }
export interface Run extends RunLine {
  id: string;
  startedBy?: { kind: string; title?: string | null; who?: Person | null };
  ended?: Ended | null;
  steps: RunStep[];
  parent?: Family | null;
  children?: Family[];
  /** What the caller can do about it now. */
  may: ('retry' | 'skip' | 'cancel')[];
  /** The flow as this process follows it, at its own version. */
  document: { steps: { id: string; type: string; title?: string; next?: string; [more: string]: unknown }[]; [more: string]: unknown };
}
export interface LogLine { at: string; code: string; step: string | null; title: string | null; who: Person | null; params: Record<string, any> }

/** What follows from an answer, in order, as far as it can be told (flow-api.md, 5). */
export interface Then { kind: 'do' | 'undo' | 'keep' | 'wait' | 'depends' | 'attention' | 'end'; title: string; manual?: boolean; why?: string; as?: 'completed' | 'stopped' }
export interface Outcome { id: string; title: string; note: 'optional' | 'required'; then?: Then[] }
export interface Task {
  id: string;
  title: string;
  kind: 'approval' | 'undo';
  state: 'open' | 'decided' | 'closed';
  flow: { id: string; title: string };
  run: { id: string; number: number };
  about: Ref | null;
  aboutChangedAt: string | null;
  submitted: { by: Person | null; at: string } | null;
  show: Shows[];
  outcomes: Outcome[];
  due: string | null;
  late: boolean;
  overdue?: { then: Then[] } | null;
  who: Who[];
  insteadOf: Person | null;
  askedAt: string;
  decided: { outcome: string; title: string; by: Person | null; insteadOf?: Person | null; note?: string | null; at: string } | null;
  closed: { why: 'overdue' | 'stop' | 'cancelled' | 'undone'; title?: string; at: string } | null;
  may: boolean;
  why: 'own-work' | 'not-yours' | 'decided' | 'closed' | null;
}
export interface Absence { id: string; person: Person; substitute: Person; from: string; until: string; reason: string | null }
