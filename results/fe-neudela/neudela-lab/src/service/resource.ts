import { apiDelete, apiGet, apiGetList, apiPatch, apiPost, apiSend } from './api';
import type { ListParams } from './api';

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
    create: (body: TCreate, key?: string) => apiPost<T>(endpoint, body, key),
    patch: (id: string, body: TUpdate, seen?: object) => apiPatch<T>(record(id), body, seen),
    remove: (id: string) => apiDelete(record(id)),
    /** Takes a step with a record, such as `cancel`. */
    act: (id: string, action: string, body?: object, seen?: object) => apiSend<T>('POST', `${record(id)}/${action}`, body ?? {}, { seen }),
    /** What the user can do with a record now. */
    actions: (id: string, signal?: AbortSignal) => apiGet<string[]>(`${record(id)}/actions`, undefined, signal),
  };
}

/**
 * A collection nested under a parent record (OAS path `/parent/{parentId}/child`): bound to one
 * parent id, it is the same CRUD binding as resourceService.
 */
export function nestedResourceService<T = any, TCreate = any, TUpdate = any>(template: string) {
  return (parentId: string) => resourceService<T, TCreate, TUpdate>(template.replace(/\{[^}]+\}/, encodeURIComponent(parentId)));
}
