/**
 * Requests to the TMF API of this app (TMF630: offset / limit paging with X-Total-Count).
 *
 * Every failure is an ApiError whose `kind` a page can act on and whose `message` is meant for the
 * user (src/text.ts); the service's own words are in `detail`. Reads are tried a second time after
 * a passing fault; writes never are, because the first one may have been carried out. The API base
 * path comes from src/app/env.ts (per app). Requests carry no key: people sign in at the gateway, and
 * while developing the dev server adds the key of the backend. API_BASE_URL defaults to same-origin because the Vite
 * dev server proxies /tmf-api (see vite.config.ts).
 */
import { ACCESS, TMF_BASE } from '../app/env';
import { TEXT } from '../text';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
/** No answer after this long counts as none. */
export const TIMEOUT_MS = 20_000;
/** A file may go over a slow connection. */
const FILE_TIMEOUT_MS = 75_000;
/** A read refused for its rate waits this long at most before its second try. */
const LONGEST_WAIT_MS = 5_000;

export interface ListParams {
  offset?: number;
  limit?: number;
  fields?: string;
  /** string[] repeats the query key (several filters on one attribute, ANDed). */
  [key: string]: string | number | string[] | undefined;
}

export interface ListResponse<T> {
  data: T[];
  total: number;
  resultCount: number;
}

export type ApiErrorKind =
  /** 400: `detail` names the attributes and what is wrong with them. */
  | 'validation'
  /** 409 on create. */
  | 'exists'
  /** 412, or 409 on update: someone else changed the record at the same moment. */
  | 'modified'
  /** 409 on delete. */
  | 'in-use'
  /** 422: a related record is gone. */
  | 'missing-reference'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'rate-limited'
  | 'unavailable'
  | 'timeout'
  | 'network'
  | 'unexpected';

export interface AttributeProblem {
  /** `policy[1].id` */
  path: string;
  message: string;
  /** The same for a program, where the service says it: `min`, { min: '0' }. */
  code?: string;
  params?: Record<string, string>;
}

/** Called whenever the service answers that it does not know the user (any more). */
export const unauthorized = new Set<() => void>();
/** Called when the user may not do something the app thought they may: their rights have changed. */
export const forbidden = new Set<() => void>();
/** When the service last answered somebody who is signed in: every request keeps a session alive. */
export const contact = { at: 0 };

export class ApiError extends Error {
  kind: ApiErrorKind;
  /** 0 when there was no answer. */
  status: number;
  /** The service's own message. */
  detail: string;
  /** 429: how long the service asked to wait. */
  retryAfterMs?: number;
  /** What is wrong with which attribute, when the service says so one by one. */
  problems?: AttributeProblem[];
  /** The reason in one word, where the status alone does not tell: `not-yours`, `closed`. */
  problem?: string;

  constructor(kind: ApiErrorKind, message: string, { status = 0, detail = '', retryAfterMs, problems, problem }: { status?: number; detail?: string; retryAfterMs?: number; problems?: AttributeProblem[]; problem?: string } = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.detail = detail;
    this.retryAfterMs = retryAfterMs;
    this.problems = problems;
    this.problem = problem;
  }
}

/** The caller gave up on the request (a newer one replaced it): nothing to report. */
export const isAborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  console.error(error); // a fault of the app itself: the user gets a sentence, the console the rest
  return TEXT.errors.unexpected;
}

function kindOf(status: number, method: string, named = false): ApiErrorKind {
  if (status === 400) return 'validation';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 410) return 'not-found';
  if (status === 412) return 'modified';
  if (status === 409 && named) return 'exists'; // it says which attribute another record has already
  if (status === 409) return method === 'POST' ? 'exists' : method === 'DELETE' ? 'in-use' : 'modified';
  if (status === 422) return 'missing-reference';
  if (status === 429) return 'rate-limited';
  if (status === 502 || status === 503 || status === 504) return 'unavailable';
  return 'unexpected';
}

function parse(text: string): any {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorFrom(response: Response, method: string, text: string): ApiError {
  const body = parse(text);
  const kind = kindOf(response.status, method, Array.isArray(body?.errors));
  const detail = String(body?.message ?? body?.error ?? '');
  const requestId = response.headers.get('X-Request-ID');
  let message: string = TEXT.errors[kind];
  if (kind === 'unauthorized' && ACCESS) message = TEXT.errors['signed-out'];
  if (kind === 'unexpected' && requestId) message = `${message} ${TEXT.errorReference(requestId)}`;
  if (kind === 'validation' && detail) message = `${TEXT.form.notAccepted} ${detail}`;
  return new ApiError(kind, message, {
    status: response.status,
    detail,
    ...(Array.isArray(body?.errors) ? { problems: body.errors } : {}),
    ...(typeof body?.problem === 'string' ? { problem: body.problem } : {}),
    ...(kind === 'rate-limited' ? { retryAfterMs: Number(response.headers.get('Retry-After') ?? 1) * 1000 } : {}),
  });
}

type QueryParams = Record<string, string | number | string[] | undefined>;

function buildQueryString(params?: QueryParams): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    // an array repeats the key (`name=a&name=b`) — conditions on the same attribute are ANDed
    const values = Array.isArray(value) ? value : [value];
    values.forEach((v) => {
      if (v !== undefined && v !== '') {
        searchParams.append(key, String(v));
      }
    });
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

/** The version of each record as the service sent it (its ETag), by the record itself. */
const versions = new WeakMap<object, string>();

interface RequestOptions {
  headers?: Record<string, string>;
  method?: string;
  /** Sent as JSON; a Blob is sent as it is. */
  body?: any;
  params?: QueryParams;
  signal?: AbortSignal;
}

/** One try: the answer with its text, or an ApiError. */
async function send(url: string, method: string, init: RequestInit, signal?: AbortSignal): Promise<{ response: Response; text: string }> {
  const timeout = AbortSignal.timeout(init.body instanceof Blob ? FILE_TIMEOUT_MS : TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { ...init, method, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    text = await response.text();
  } catch (err) {
    if (signal?.aborted) throw new DOMException('Superseded', 'AbortError');
    if (!timeout.aborted) throw new ApiError('network', TEXT.errors.network, { detail: err instanceof Error ? err.message : '' });
    throw new ApiError('timeout', method === 'GET' ? TEXT.errors.timeout : TEXT.errors[ACCESS ? 'timeout-saving-again' : 'timeout-saving']);
  }
  const error = response.ok ? null : errorFrom(response, method, text);
  // a wrong password says nothing about the session
  if (response.status === 401 && error?.problem !== 'credentials') unauthorized.forEach((tell) => tell());
  else contact.at = Date.now();
  if (response.status === 403 && !error?.problem) forbidden.forEach((tell) => tell());
  if (error) throw error;
  return { response, text };
}

/** How long to wait before a read is tried again; null = it would not help. */
function secondTryAfter(error: unknown): number | null {
  if (!(error instanceof ApiError)) return null;
  if (error.kind === 'network' || error.kind === 'unavailable') return 400;
  return error.retryAfterMs !== undefined && error.retryAfterMs <= LONGEST_WAIT_MS ? error.retryAfterMs : null;
}

async function request<T>(endpoint: string, { method = 'GET', body, params, signal, headers }: RequestOptions = {}): Promise<{ data: T; headers: Headers }> {
  const url = `${API_BASE_URL}${TMF_BASE}${endpoint}${buildQueryString(params)}`;
  const file = body instanceof Blob;
  const init: RequestInit = {
    headers: { 'Content-Type': file ? body.type : 'application/json', ...headers },
    body: file ? body : body ? JSON.stringify(body) : undefined,
  };

  let answer: { response: Response; text: string };
  try {
    answer = await send(url, method, init, signal);
  } catch (err) {
    const wait = method === 'GET' ? secondTryAfter(err) : null;
    if (wait === null) throw err;
    await new Promise((resolve) => { setTimeout(resolve, wait); });
    if (signal?.aborted) throw new DOMException('Superseded', 'AbortError');
    answer = await send(url, method, init, signal);
  }

  const { response, text } = answer;
  if (method === 'DELETE') {
    // 202 = Accepted (async task-based delete), 204 = Deleted (sync immediate)
    return { data: { accepted: response.status === 202 } as unknown as T, headers: response.headers };
  }
  // 202 Accepted (an async PATCH) carries no body; anything else is JSON
  const data = parse(text);
  if (text && data === undefined) throw new ApiError('unexpected', TEXT.errors.unexpected, { status: response.status, detail: 'the answer is not JSON' });
  const version = response.headers.get('ETag');
  if (version && data && typeof data === 'object') versions.set(data, version);
  return { data, headers: response.headers };
}

export async function apiGet<T>(endpoint: string, params?: Record<string, string | undefined>, signal?: AbortSignal): Promise<T> {
  const { data } = await request<T>(endpoint, { params, signal });
  return data;
}

export async function apiGetList<T>(endpoint: string, params?: QueryParams, signal?: AbortSignal): Promise<ListResponse<T>> {
  const { data, headers } = await request<T[]>(endpoint, { params, signal });
  if (!Array.isArray(data)) throw new ApiError('unexpected', TEXT.errors.unexpected, { detail: 'the answer is not a list' });
  const total = Number(headers.get('X-Total-Count') ?? data.length);
  const resultCount = Number(headers.get('X-Result-Count') ?? data.length);
  return { data, total, resultCount };
}

/** `key`: sent again with the same key, the request returns the record of the first one instead of making another. */
export async function apiPost<T>(endpoint: string, body: any, key?: string): Promise<T> {
  const { data } = await request<T>(endpoint, { method: 'POST', body, headers: key ? { 'Idempotency-Key': key } : undefined });
  return data;
}

/** `seen`: the record the change is based on; if it has been changed since, the service refuses (kind `modified`). */
export async function apiPatch<T>(endpoint: string, body: any, seen?: object): Promise<T> {
  const version = seen && versions.get(seen);
  const { data } = await request<T>(endpoint, { method: 'PATCH', body, headers: version ? { 'If-Match': version } : undefined });
  return data;
}

/** Everything else one can do: an action of a record, a file, the session. `seen` and `key` as above. */
export async function apiSend<T>(method: 'POST' | 'PUT' | 'DELETE', endpoint: string, body?: any, { key, seen, params, signal }: { key?: string; seen?: string | object; params?: QueryParams; signal?: AbortSignal } = {}): Promise<T> {
  const version = typeof seen === 'string' ? seen : seen && versions.get(seen);
  const { data } = await request<T>(endpoint, { method, body, params, signal, headers: { ...(key ? { 'Idempotency-Key': key } : {}), ...(version ? { 'If-Match': version } : {}) } });
  return data;
}

export async function apiDelete(endpoint: string): Promise<{ accepted: boolean }> {
  const { data } = await request<{ accepted: boolean }>(endpoint, { method: 'DELETE' });
  return data;
}
