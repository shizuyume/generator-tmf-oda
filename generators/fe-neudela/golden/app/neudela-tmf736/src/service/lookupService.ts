/**
 * Lookups (LOVs) behind the relation pickers of the create dialogs: the user selects a
 * referenced entity instead of typing an id. Every lookup calls the API that owns the entity
 * directly; its contract is a LookupConfig (src/app/lookups.ts, one per relation).
 *
 * The referenced service is not required to be up: a missing base URL, a network failure, a
 * non-OK response or no response at all throws a LookupError whose message is shown under the
 * picker, so the form still opens and explains why the options are missing.
 */
import { TEXT } from '../text';
import { at } from '../resource/expr';
import { TIMEOUT_MS, apiGetList, getErrorMessage, isAborted } from './api';
import { contains, isOneOf } from './jsonpath';

export interface LookupOption {
  id: string;
  name: string;
  href?: string;
  /** What tells it apart from another one of that name; undefined = its id does. */
  detail?: string;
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
  /** The attributes a record is shown and searched by (its name, or what stands in for one); `person.name` = of a related record. */
  labelFields: string[];
  /** The attribute on the second line; empty = there is none. */
  detail?: string;
  /** Only the records with these values are offered. */
  where?: Record<string, string | number | boolean>;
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

/** What else is asked for: `params` say what it is chosen for (resource/useChoice.ts), `id` = only this one, if it is among them. */
export interface LookupMore {
  params?: Record<string, string>;
  id?: string;
}

export type LookupErrorReason = 'unconfigured' | 'unavailable';

export class LookupError extends Error {
  reason: LookupErrorReason;

  constructor(reason: LookupErrorReason, message: string) {
    super(message);
    this.name = 'LookupError';
    this.reason = reason;
  }
}

async function searchOwn({ path, limit, labelFields, detail, where = {}, noun }: OwnLookup, query: string, signal?: AbortSignal, { params, id }: LookupMore = {}): Promise<LookupOption[]> {
  const shown = detail ? [...labelFields, detail] : labelFields;
  const offered = Object.entries({ ...where, ...(id ? { id } : {}) }).map(([attribute, value]) => isOneOf(attribute, [value])).join(' && ');
  const found = query && (shown.length ? shown : ['id']).map((f) => contains(f, query)).join(' || ');
  const filter = offered && found ? `${offered} && (${found})` : offered || found;
  try {
    const { data } = await apiGetList<Record<string, any>>(path, {
      offset: 0,
      limit,
      fields: [...new Set(['id', ...shown.map((f) => f.split('.')[0])])].join(','),
      ...(filter ? { filter: `$[?(${filter})]` } : {}),
      ...params,
    }, signal);
    return data.map((d) => ({
      id: String(d.id),
      name: labelFields.map((f) => at(d, f)).filter(Boolean).join(' · '),
      href: d.href,
      ...(detail === undefined ? {} : { detail: detail && String(at(d, detail) ?? '') }),
    }));
  } catch (err) {
    if (isAborted(err)) throw err;
    throw new LookupError('unavailable', TEXT.lookup.notLoaded(noun, getErrorMessage(err)));
  }
}

async function searchExternal(config: ExternalLookup, query: string, signal?: AbortSignal): Promise<LookupOption[]> {
  if (!config.baseUrl) {
    throw new LookupError('unconfigured', TEXT.lookup.notConnected(config.noun, config.service));
  }
  const params = new URLSearchParams({ limit: String(config.limit) });
  if (query) params.set(config.queryParam, query);
  const unavailable = new LookupError('unavailable', TEXT.lookup.unavailable(config.noun, config.service));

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

export const searchLookup = (config: LookupConfig, query: string, signal?: AbortSignal, more?: LookupMore): Promise<LookupOption[]> => (
  'own' in config ? searchOwn(config, query.trim(), signal, more) : searchExternal(config, query.trim(), signal)
);
