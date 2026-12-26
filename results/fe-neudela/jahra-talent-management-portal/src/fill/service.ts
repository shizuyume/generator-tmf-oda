import { TMF_BASE } from '../app/env';
import { ApiError } from '../service';
import { apiGet, apiSend, contact, forbidden, unauthorized } from '../service/api';
import type { ApiErrorKind } from '../service/api';
import { TEXT } from '../text';
import type { Answers } from './engine';
import type { FillDocument, FillFile } from './types';

// The requests of work that is filled in (generators/be-go/docs/app-contract.md, 7).

export interface Saved { savedAt: string; revision: string }
/** A question that has to be corrected, and why. */
export interface Mark { code: string; note?: string }

const BASE = `${import.meta.env.VITE_API_BASE_URL ?? ''}${TMF_BASE}`;
/** A photo on a slow connection takes as long as it takes, but not without moving on. */
const STANDSTILL_MS = 30_000;
/** What a browser still sends for a page that is gone. */
const LAST_BYTES = 60_000;

const KINDS: Record<number, ApiErrorKind> = { 400: 'validation', 401: 'unauthorized', 403: 'forbidden', 404: 'not-found', 429: 'rate-limited', 502: 'unavailable', 503: 'unavailable', 504: 'unavailable' };

/** What the service answered to a request that does not go through service/api.ts. */
function answered<T>(status: number, text: string): T {
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    // no answer of the service
  }
  if (status === 401) unauthorized.forEach((tell) => tell());
  else {
    contact.at = Date.now();
    if (status === 403 && !body?.problem) forbidden.forEach((tell) => tell());
  }
  if (status >= 200 && status < 300 && body) return body;
  const kind = KINDS[status] ?? 'unexpected';
  throw new ApiError(kind, kind === 'unauthorized' ? TEXT.errors['signed-out'] : TEXT.errors[kind], { status, detail: String(body?.message ?? ''), problem: body?.problem, problems: body?.errors });
}

/** Sends a file and tells how much of it has gone; the requests of the app cannot do that, and give up after a fixed time. */
function upload(address: string, file: Blob, tell: (share: number) => void): Promise<FillFile> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    let timer = 0;
    const moving = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => request.abort(), STANDSTILL_MS);
    };
    const lost = () => reject(new ApiError('network', TEXT.errors.network));
    request.open('POST', `${BASE}${address}`);
    request.setRequestHeader('Content-Type', file.type);
    request.upload.onprogress = ({ loaded, total }) => {
      moving();
      tell(loaded / total);
    };
    request.onload = () => {
      try {
        resolve(answered<FillFile>(request.status, request.responseText));
      } catch (err) {
        reject(err);
      }
    };
    request.onerror = lost;
    request.onabort = lost;
    request.onloadend = () => clearTimeout(timer);
    moving();
    request.send(file);
  });
}

export function fillService(collection: string, id: string) {
  const here = `${collection}/${encodeURIComponent(id)}`;
  const filesOf = (code: string) => `${here}/fill/${encodeURIComponent(code)}/file`;
  return {
    read: (round?: number, signal?: AbortSignal) => apiGet<FillDocument>(`${here}/fill`, round ? { round: String(round) } : undefined, signal),
    start: () => apiSend<FillDocument>('POST', `${here}/start`, {}),
    /** Only the answers that are given change; null takes one away. */
    save: (answers: Answers, revision: string) => apiSend<Saved>('PUT', `${here}/fill`, { answers }, { seen: revision }),
    /**
     * The same for a page that may be gone before the answer comes. Whatever happened elsewhere meanwhile, these
     * answers were given last: no revision goes along, which could only lead to a question nobody is there to answer.
     */
    saveLast: async (answers: Answers): Promise<Saved> => {
      const body = new Blob([JSON.stringify({ answers })], { type: 'application/json' });
      let response: Response;
      try {
        response = await fetch(`${BASE}${here}/fill`, { method: 'PUT', body, keepalive: body.size < LAST_BYTES });
      } catch {
        throw new ApiError('network', TEXT.errors.network);
      }
      return answered<Saved>(response.status, await response.text());
    },
    addFile: (code: string, file: Blob, name: string, tell: (share: number) => void) => upload(`${filesOf(code)}?name=${encodeURIComponent(name)}`, file, tell),
    removeFile: (code: string, file: string) => apiSend('DELETE', `${filesOf(code)}/${encodeURIComponent(file)}`),
    /** Sent again with the same key, it is still sent once. */
    submit: (body: { answers: Answers; note?: string }, key: string) => apiSend<FillDocument>('POST', `${here}/submit`, body, { key }),
    /** `seen` = the revision of the round that was looked at: an old screen decides about nothing newer. */
    approve: (seen: string) => apiSend<FillDocument>('POST', `${here}/approve`, {}, { seen }),
    revise: (note: string, fields: Mark[], seen: string) => apiSend<FillDocument>('POST', `${here}/revise`, { note, fields }, { seen }),
  };
}

export type FillService = ReturnType<typeof fillService>;
