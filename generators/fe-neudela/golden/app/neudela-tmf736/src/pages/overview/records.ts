import { useEffect, useRef, useState } from 'react';
import type { Period, Scalar } from '../../layout/types';
import type { ResourceService, ReviewConfig } from '../../resource/types';
import { getErrorMessage } from '../../service';
import { isOneOf } from '../../service/jsonpath';
import { TEXT } from '../../text';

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

/** Records that are read at most to add something up. */
const MOST = 2000;

/** What the values of a number come to over all records that have these values. */
export async function sumRecords(list: List, attribute: string, where: Where = {}, signal?: AbortSignal): Promise<number> {
  const tests = Object.entries(where).map(([a, wanted]) => isOneOf(a, [wanted].flat()));
  const page = (offset: number) => list({ offset, limit: PAGE, sort: 'id', fields: `id,${attribute}`, ...(tests.length ? { filter: `$[?(${tests.join(' && ')})]` } : {}) }, signal);
  const first = await page(0);
  // a part of the sum would look like all of it
  if (first.total > MOST) throw new Error(TEXT.home.tooMany(MOST));
  const others = [];
  for (let offset = PAGE; offset < first.total; offset += PAGE) others.push((await page(offset)).data);
  return [first.data, ...others].flat().reduce((sum, r) => sum + (Number(r[attribute]) || 0), 0);
}

export interface Bucket {
  from: Date;
  value: number;
}

/** A day (`2026-01-31`) is that day wherever one is; a moment belongs to the day it is here. */
const dateOf = (value: unknown): Date | null => {
  const text = String(value ?? '');
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00` : text);
  return text && !Number.isNaN(date.getTime()) ? date : null;
};

/** The first day of the period `steps` after the one with this date; weeks begin on Monday. */
function periodOf(date: Date, per: Period, steps = 0): Date {
  const [y, m, d] = [date.getFullYear(), date.getMonth(), date.getDate()];
  if (per === 'month') return new Date(y, m + steps, 1);
  return per === 'week' ? new Date(y, m, d - ((date.getDay() + 6) % 7) + 7 * steps) : new Date(y, m, d + steps);
}

/**
 * How many records there are per period, or what a number of them comes to. The records are read from the
 * latest on, until the first period; of periods that could not be read whole nothing is said.
 */
export async function perPeriod(list: List, { by, sum, per, last, until }: { by: string; sum?: string; per: Period; last: number; until: 'today' | 'latest' }, signal?: AbortSignal): Promise<Bucket[]> {
  let end = until === 'today' ? periodOf(new Date(), per) : undefined;
  const read: { date: Date; value: number }[] = [];
  let whole = false;
  for (let offset = 0; offset < MOST && !whole; offset += PAGE) {
    const { data, total } = await list({ offset, limit: PAGE, sort: `-${by}`, fields: ['id', by, sum].filter(Boolean).join() }, signal);
    for (const r of data) {
      const date = dateOf(r[by]);
      if (!date) continue;
      end ??= periodOf(date, per);
      read.push({ date, value: sum ? Number(r[sum]) || 0 : 1 });
    }
    const oldest = read.at(-1)?.date;
    whole = data.length === 0 || offset + data.length >= total || !!(end && oldest && oldest < periodOf(end, per, 1 - last));
  }
  if (!end) return [];
  const buckets = Array.from({ length: last }, (_, i) => ({ from: periodOf(end, per, i + 1 - last), value: 0 }));
  for (const { date, value } of read) {
    const at = periodOf(date, per).getTime();
    const bucket = buckets.find((b) => b.from.getTime() === at);
    if (bucket) bucket.value += value;
  }
  return whole ? buckets : buckets.filter((b) => b.from > read.at(-1)!.date);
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
