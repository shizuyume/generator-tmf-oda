import { ApiError, apiDelete, apiGet, apiGetList, apiPatch, apiPost, apiSend } from './api';
import type { ListParams } from './api';
import { REFUSED } from './text';

/**
 * A refusal the service gives a reason for says it in the user's words. It is none of the conflicts that may be
 * gone at the next try, whatever its status.
 */
function explained(error: unknown): never {
  if (!(error instanceof ApiError) || !error.problem || !(error.problem in REFUSED)) throw error;
  const { status, detail, problems, problem } = error;
  throw new ApiError(problems ? error.kind : 'forbidden', REFUSED[problem], { status, detail, problems, problem });
}

/**
 * CRUD binding of one TMF resource collection (TMF630: list with offset/limit and
 * X-Total-Count, retrieve, create, partial update, delete). `endpoint` is the collection
 * path under the API base path, e.g. '/partyRevSharingAlgorithm'.
 */
export function resourceService<T = any, TCreate = any, TUpdate = any>(endpoint: string) {
  const record = (id: string) => `${endpoint}/${encodeURIComponent(id)}`;
  return {
    path: endpoint,
    list: (params?: ListParams, signal?: AbortSignal) => apiGetList<T>(endpoint, params, signal),
    get: (id: string, signal?: AbortSignal) => apiGet<T>(record(id), undefined, signal),
    create: (body: TCreate, key?: string) => apiPost<T>(endpoint, body, key).catch(explained),
    patch: (id: string, body: TUpdate, seen?: object) => apiPatch<T>(record(id), body, seen).catch(explained),
    remove: (id: string) => apiDelete(record(id)).catch(explained),
    /** Takes a step with a record, such as `cancel`; sent again with the same key, it is still taken once. */
    act: (id: string, action: string, body?: object, seen?: object, key?: string) => apiSend<T>('POST', `${record(id)}/${action}`, body ?? {}, { seen, key }).catch(explained),
    /** What the user can do with a record now. */
    actions: (id: string, signal?: AbortSignal) => apiGet<string[]>(`${record(id)}/actions`, undefined, signal),
    /** Puts a file in an attribute that holds one, or takes it out. */
    putFile: (id: string, attribute: string, file: Blob) => apiSend<T>('PUT', `${record(id)}/${attribute}`, file).catch(explained),
    removeFile: (id: string, attribute: string) => apiSend<unknown>('DELETE', `${record(id)}/${attribute}`).catch(explained),
  };
}

/**
 * A collection nested under a parent record (OAS path `/parent/{parentId}/child`): bound to one
 * parent id, it is the same CRUD binding as resourceService.
 */
export function nestedResourceService<T = any, TCreate = any, TUpdate = any>(template: string) {
  return (parentId: string) => resourceService<T, TCreate, TUpdate>(template.replace(/\{[^}]+\}/, encodeURIComponent(parentId)));
}
