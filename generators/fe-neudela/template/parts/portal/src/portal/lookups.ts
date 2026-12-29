import { TEXT } from '../text';
import { getErrorMessage, isAborted } from '../service/api';
import type { ListParams, ListResponse } from '../service/api';
import { contains, isOneOf } from '../service/jsonpath';
import { LookupError } from '../service/lookupService';
import type { LookupMore, LookupOption, OwnLookup } from '../service/lookupService';
import { evaluate } from '../resource/expr';
import type { Expr } from '../resource/expr';

// A picker over the records of other components, searched where they are kept, with the rights of whoever is looking.
// One that can lead to records of several kinds searches all of them at once, and says of each what it is.

export interface Source {
  page: string;
  title: string;
  list: (params: ListParams, signal?: AbortSignal) => Promise<ListResponse<any>>;
  /** What a record is called, and what tells it apart from another one of that name. */
  name: Expr;
  detail?: Expr;
  /** The attributes these are read from, and the ones that are searched. */
  fields: string[];
  searched: string[];
  /** When it was made, or what comes closest to that. */
  date?: string;
}
export interface PortalLookup extends OwnLookup { sources: Source[] }

/** Several kinds take turns, so that the first ones of each are in sight. */
function inTurns<T>(lists: T[][]): T[] {
  return Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => (i < l.length ? [l[i]] : []))).flat();
}

export async function searchPortal({ sources, limit, where = {}, noun }: PortalLookup, text: string, signal?: AbortSignal, { params, id }: LookupMore = {}): Promise<LookupOption[]> {
  const query = text.trim();
  const several = sources.length > 1;
  const offered = Object.entries({ ...where, ...(id ? { id } : {}) }).map(([attribute, value]) => isOneOf(attribute, [value])).join(' && ');
  const answers = await Promise.allSettled(sources.map(async ({ page, title, list, name, detail, fields, searched }) => {
    const found = query && searched.map((f) => contains(f, query)).join(' || ');
    const filter = [offered, found && (offered ? `(${found})` : found)].filter(Boolean).join(' && ');
    const { data } = await list({ offset: 0, limit: Math.ceil(limit / sources.length), fields: fields.join(','), ...(filter ? { filter: `$[?(${filter})]` } : {}), ...params }, signal);
    return data.map((record): LookupOption => ({
      id: several ? `${page}/${record.id}` : String(record.id),
      name: String(evaluate(name, record) ?? '') || title,
      detail: [several ? title : undefined, detail && evaluate(detail, record)].filter(Boolean).join(' · '),
    }));
  }));
  const good = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []));
  if (good.length === 0) {
    const { reason } = answers[0] as PromiseRejectedResult;
    if (isAborted(reason)) throw reason;
    throw new LookupError('unavailable', TEXT.lookup.notLoaded(noun, getErrorMessage(reason)));
  }
  return inTurns(good);
}
