import { ApiError, apiGet, apiGetList, apiSend } from '../../service/api';
import type { ListResponse } from '../../service/api';
import { downMessage, heardFrom, notHeardFrom, isSilent } from '../availability';
import { FLOW, PEOPLE } from '../components';
import { apiAt } from '../service';
import type { Absence, LogLine, Person, Run, RunLine, Task } from './types';

// The processes and tasks of the orchestrator (docs: flow-api.md, 4 and 5). What it refuses comes as an ApiError with
// the reason in one word (`problem`); runs/words.ts has the sentences. A component that does not answer is noted, so
// that the notice above the app names it and its pages look again by themselves.

const at = (path: string) => `${apiAt(FLOW!)}${path}`; // these pages are only in an app that has an orchestrator
const one = (word: string, id: string, more = '') => at(`/${word}/${encodeURIComponent(id)}${more}`);
/** What the rights on processes are about: useAccess().may(RUNS, 'handle'). */
export const RUNS = { get path() { return at('/run'); } };
const KEPT = { get path() { return at('/flow'); } };
/** Whoever reads the flows, or may begin a process, is told which there are; nobody else is, so they need not ask. */
export const mayKnowFlows = (may: (service: { path?: string }, action: string) => boolean) => may(KEPT, 'read') || may(RUNS, 'start');

async function heard<T>(asked: Promise<T>): Promise<T> {
  try {
    const answer = await asked;
    heardFrom(FLOW!);
    return answer;
  } catch (err) {
    if (!isSilent(err)) throw err;
    notHeardFrom(FLOW!);
    const { kind, status, detail, problem } = err as ApiError;
    throw new ApiError(kind, downMessage(FLOW!), { status, detail, problem });
  }
}

type Query = Record<string, string | number | undefined>;

export const runs = {
  list: (query: Query, signal?: AbortSignal): Promise<ListResponse<RunLine>> => heard(apiGetList<RunLine>(at('/run'), query, signal)),
  get: (id: string, signal?: AbortSignal) => heard(apiGet<Run>(one('run', id), undefined, signal)),
  log: (id: string, query: Query = {}, signal?: AbortSignal) => heard(apiGetList<LogLine>(one('run', id, '/log'), query, signal)),
  /** The processes of a record; whoever may only read the record gets them in short. */
  of: (resource: string, id: string, signal?: AbortSignal) => heard(apiGetList<RunLine>(at('/run'), { about: `${resource}/${id}`, limit: 50 }, signal)),
};

export const tasks = {
  mine: (status: 'open' | 'decided' | 'closed', query: Query = {}, signal?: AbortSignal) => heard(apiGetList<Task>(at('/task'), { mine: 'true', status, ...query }, signal)),
  get: (id: string, signal?: AbortSignal) => heard(apiGet<Task>(one('task', id), undefined, signal)),
  /** `seen` = the task as it was read: an answer to something that has changed since is refused. */
  decide: (task: Task, body: { outcome: string; note?: string }, key: string) => heard(apiSend<Task>('POST', one('task', task.id, '/decide'), body, { key, seen: task })),
};

export const absences = {
  mine: (signal?: AbortSignal) => heard(apiGet<Absence[]>(at('/absence'), { mine: 'true' }, signal)),
  add: (body: { substitute: string; substituteName?: string; from: string; until: string; reason?: string }, key: string) => heard(apiSend<Absence>('POST', at('/absence'), body, { key })),
  drop: (id: string) => heard(apiSend<unknown>('DELETE', one('absence', id))),
};

/** People by name, to choose who stands in for somebody (kontrak/access.example.json). */
export const people = (q: string, signal?: AbortSignal) => apiGet<(Person & { detail?: string | null })[]>(`${apiAt(PEOPLE!)}/access/person`, { q }, signal);

/** A key nobody else uses, for an answer sent more than once. (`crypto.randomUUID` is only there on https and localhost.) */
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Something about the tasks of the user changed here: the count in the menu is asked again. */
export const TASKS_CHANGED = 'portal:tasks';
export const tasksChanged = () => window.dispatchEvent(new Event(TASKS_CHANGED));
