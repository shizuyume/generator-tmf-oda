import { useEffect, useRef, useState } from 'react';
import type { Scalar } from '../../layout/types';
import type { ResourceService, ReviewConfig } from '../../resource/types';
import { getErrorMessage } from '../../service';
import { isOneOf } from '../../service/jsonpath';

// What the Overview asks the service: how many records there are, per value, and the latest ones.

/** A resource page, as the Overview uses it (src/app/pages.ts). */
export interface PageInfo {
  path: string;
  label: string;
  noun: [string, string];
  service: Pick<ResourceService, 'list' | 'path'>;
  /** The attribute that names a record. */
  title: string;
  /** The attribute with the time of the last change, if records have one. */
  changed?: string;
  /** The label of the create button; absent when nothing can be created. */
  create?: string;
  /** What the attributes are called. */
  labels: Record<string, string>;
  /** Attributes with a fixed list of values. */
  options: Record<string, { value: string; label: string }[]>;
  /** The records are what is decided in access reviews (src/access): by whom, and which review they are of. */
  review?: Pick<ReviewConfig, 'reviewer' | 'decision' | 'undecided'> & {
    /** The step that decides. */
    decide: string;
    /** The page of the reviews: `by` = the reference to one, `tab` = where its items are, `due` = until when. */
    period: { page: string; by: string; tab: string; open: ReviewConfig['open']; due?: string };
  };
}

type List = ResourceService['list'];
export type Where = Record<string, Scalar | Scalar[]>;

/** How many records have these values; every one of them has to fit. */
export async function countRecords(list: List, where: Where = {}, signal?: AbortSignal): Promise<number> {
  const tests = Object.entries(where).map(([attribute, wanted]) => isOneOf(attribute, [wanted].flat()));
  const { total } = await list({ limit: 1, fields: 'id', ...(tests.length ? { filter: `$[?(${tests.join(' && ')})]` } : {}) }, signal);
  return total;
}

export interface Shares {
  total: number;
  /** value → how many records have it */
  counts: Map<string, number>;
  /** Records with none of these values. */
  rest: number;
  /** The rest has no value at all; otherwise it may have one that was not asked about. */
  restIsEmpty: boolean;
}

const PAGE = 100;
/** Values the service is asked to count, one request each. */
const ASKED = 12;

/**
 * How many records there are per value of an attribute, every count exact: a page of records says which
 * values there are, and if there are more records than that, the service counts the most common ones.
 * `wanted` = values to count in any case.
 */
export async function countPerValue(list: List, attribute: string, wanted: string[], signal?: AbortSignal): Promise<Shares> {
  const { data, total } = await list({ offset: 0, limit: PAGE, fields: `id,${attribute}` }, signal);
  let counts = new Map(wanted.map((v) => [v, 0]));
  for (const record of data) {
    const value = String(record[attribute] ?? '');
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const all = data.length >= total;
  if (!all) {
    const others = [...counts].filter(([v]) => !wanted.includes(v)).sort(([, a], [, b]) => b - a).map(([v]) => v);
    const asked = [...wanted, ...others.slice(0, Math.max(0, ASKED - wanted.length))];
    const exact = await Promise.all(asked.map((v) => countRecords(list, { [attribute]: v }, signal)));
    counts = new Map(asked.map((v, i) => [v, exact[i]]));
  }
  return { total, counts, rest: total - [...counts.values()].reduce((sum, n) => sum + n, 0), restIsEmpty: all };
}

interface Loaded<T> {
  data?: T;
  error?: string;
  retry: () => void;
}

/** The answer of `load`, asked for once; nothing yet = neither data nor error. */
export function useLoaded<T>(load: (signal: AbortSignal) => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const ask = useRef(load);
  ask.current = load; // while developing, the layout can change under it
  useEffect(() => {
    const request = new AbortController();
    const settle = (next: { data?: T; error?: string }) => { if (!request.signal.aborted) setState(next); };
    ask.current(request.signal).then((data) => settle({ data }), (err) => { if (!request.signal.aborted) settle({ error: getErrorMessage(err) }); });
    return () => request.abort();
  }, [attempt]);
  return { ...state, retry: () => { setState({}); setAttempt((n) => n + 1); } };
}
