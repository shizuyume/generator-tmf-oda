import { apiGet, apiGetList, apiSend } from '../service/api';
import type { ListResponse } from '../service/api';
import { FLOW } from '../portal/components';
import { apiAt } from '../portal/service';
import type { Answer, Service } from './keeping';
import type { Answer as Told, Catalog, Draft, FlowDocument, FlowInfo, Problem, Resource, Tried, Version } from './types';

// The part of the orchestrator's API in which flows are kept (docs: flow-api.md, 3). Whatever it refuses comes as
// an ApiError with the reason in one word (`problem`); the words for those are in text.ts.

const at = (path: string) => `${apiAt(FLOW!)}${path}`; // these pages are only in an app that has an orchestrator
const flow = (id: string, more = '') => at(`/flow/${encodeURIComponent(id)}${more}`);
/** What the rights on flows are about: useAccess().may(FLOWS, 'update'). */
export const FLOWS = { get path() { return at('/flow'); } };

export const flows = {
  list: (params: { offset?: number; limit?: number; q?: string; origin?: string } = {}, signal?: AbortSignal): Promise<ListResponse<FlowInfo>> => apiGetList<FlowInfo>(at('/flow'), params, signal),
  get: (id: string, signal?: AbortSignal) => apiGet<FlowInfo>(flow(id), undefined, signal),
  create: (body: { title: string; from: 'empty' | { flow: string; version?: number } }, key: string) => apiSend<FlowInfo>('POST', at('/flow'), body, { key }),
  draft: (id: string, signal?: AbortSignal) => apiGet<Draft>(flow(id, '/draft'), undefined, signal),
  keep: (id: string, document: FlowDocument, seen: object) => apiSend<Answer>('PUT', flow(id, '/draft'), { document }, { seen }),
  drop: (id: string, seen?: object) => apiSend<unknown>('DELETE', flow(id, '/draft'), undefined, { seen }),
  check: (id: string, document?: FlowDocument) => apiSend<{ ok: boolean; problems: Problem[] }>('POST', flow(id, '/draft/check'), document ? { document } : undefined),
  /** Nothing is changed by it. */
  try: (id: string, body: { document: FlowDocument; start: Record<string, unknown>; answers: Record<string, Told> }, signal?: AbortSignal) => apiSend<Tried>('POST', flow(id, '/draft/try'), body, { signal }),
  publish: (id: string, body: { note: string; version?: number; over?: number; offered?: boolean }, key: string, seen?: object) => apiSend<Version>('POST', flow(id, '/publish'), body, { key, seen }),
  versions: (id: string, params: { offset?: number; limit?: number } = {}, signal?: AbortSignal) => apiGetList<Version>(flow(id, '/version'), params, signal),
  version: (id: string, number: number, signal?: AbortSignal) => apiGet<Version & { document: FlowDocument }>(flow(id, `/version/${number}`), undefined, signal),
  exportAt: (id: string, number: number) => flow(id, `/version/${number}/export`),
  pause: (id: string) => apiSend<FlowInfo>('POST', flow(id, '/pause')),
  resume: (id: string, body?: { held: 'start' | 'drop'; reason?: string }) => apiSend<FlowInfo>('POST', flow(id, '/resume'), body),
};

let known: Promise<Catalog> | undefined;
/** What a flow can be put together from; asked once, and again after it could not be read. */
export function catalog(): Promise<Catalog> {
  known ??= apiGet<Catalog>(at('/catalog')).catch((err: unknown) => {
    known = undefined;
    throw err;
  });
  return known;
}

/** Where the drafts of one flow are kept. */
export const keeperOf = (id: string): Service => ({ read: () => flows.draft(id), write: (document, seen) => flows.keep(id, document, seen) });

/** Records of another part of the app, as its own API gives them, the newest first: to try a flow with, or to pick one. */
export async function recordsOf(component: string, resource: Resource, params: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<Record<string, any>[]> {
  const { data } = await apiGetList<Record<string, any>>(`${apiAt(component)}${resource.path}`, params, signal);
  return data;
}
