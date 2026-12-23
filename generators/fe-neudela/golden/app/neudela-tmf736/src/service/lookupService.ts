/**
 * Lookups (LOVs) behind the relation pickers of the create dialogs: the user selects a
 * referenced entity instead of typing an id. Every lookup calls the API that owns the entity
 * directly; its contract is a LookupConfig (src/app/lookups.ts, one per relation).
 *
 * The referenced service is not required to be up: a missing base URL, a network failure, a
 * non-OK response or no response at all throws a LookupError whose message is shown under the
 * picker, so the form still opens and explains why the options are missing.
 */
import { TIMEOUT_MS, apiGetList, getErrorMessage, isAborted } from './api';
import { contains } from './jsonpath';

export interface LookupOption {
  id: string;
  name: string;
  href?: string;
}

interface LookupBase {
  /** Plural noun for messages, e.g. "policies". */
  noun: string;
  /** Human name of the owning service, e.g. "Policy Management". */
  service: string;
  path: string;
  limit: number;
}

/** A resource of this app's own API: the same connection, access and filters as its pages. */
export interface OwnLookup extends LookupBase {
  own: true;
  /** The attributes a record is shown and searched by (its name, or what stands in for one). */
  labelFields: string[];
}

export interface ExternalLookup extends LookupBase {
  /** Host of the owning service (env); the base path and resource path are appended. */
  baseUrl: string | undefined;
  basePath: string;
  /** Query parameter carrying the search text (TMF630 attribute filter). */
  queryParam: string;
  labelField: string;
  valueField: string;
}

export type LookupConfig = OwnLookup | ExternalLookup;

export type LookupErrorReason = 'unconfigured' | 'unavailable';

export class LookupError extends Error {
  reason: LookupErrorReason;

  constructor(reason: LookupErrorReason, message: string) {
    super(message);
    this.name = 'LookupError';
    this.reason = reason;
  }
}

async function searchOwn({ path, limit, labelFields, noun }: OwnLookup, query: string, signal?: AbortSignal): Promise<LookupOption[]> {
  const searched = labelFields.length ? labelFields : ['id'];
  try {
    const { data } = await apiGetList<Record<string, any>>(path, {
      offset: 0,
      limit,
      fields: ['id', ...labelFields].join(','),
      ...(query ? { filter: `$[?(${searched.map((f) => contains(f, query)).join(' || ')})]` } : {}),
    }, signal);
    return data.map((d) => ({ id: String(d.id), name: labelFields.map((f) => d[f]).filter(Boolean).join(' · '), href: d.href }));
  } catch (err) {
    if (isAborted(err)) throw err;
    throw new LookupError('unavailable', `Couldn't load ${noun}. ${getErrorMessage(err)}`);
  }
}

async function searchExternal(config: ExternalLookup, query: string, signal?: AbortSignal): Promise<LookupOption[]> {
  if (!config.baseUrl) {
    throw new LookupError('unconfigured', `Couldn't load ${config.noun} — the ${config.service} service isn't connected yet.`);
  }
  const params = new URLSearchParams({ limit: String(config.limit) });
  if (query) params.set(config.queryParam, query);
  const unavailable = new LookupError('unavailable', `Couldn't load ${config.noun} — the ${config.service} service is unavailable. Reopen the form to try again.`);

  // no X-API-Key here: this app's key is for its own API, not for another host
  let data: unknown;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await fetch(`${config.baseUrl}${config.basePath}${config.path}?${params}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok) throw unavailable;
    data = await res.json();
  } catch (err) {
    if (isAborted(err)) throw err;
    throw unavailable;
  }
  if (!Array.isArray(data)) throw unavailable;
  return data.map((d: Record<string, any>) => ({
    id: String(d[config.valueField]),
    name: String(d[config.labelField] ?? d[config.valueField]),
    href: d.href,
  }));
}

export const searchLookup = (config: LookupConfig, query: string, signal?: AbortSignal): Promise<LookupOption[]> => (
  'own' in config ? searchOwn(config, query.trim(), signal) : searchExternal(config, query.trim(), signal)
);
