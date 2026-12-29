import { useEffect, useRef, useState } from 'react';
import { PAGES } from '../../app/pages';
import { RECORDS } from '../../app/records';
import { formatNumber } from '../../components/list-table/format';
import type { Scalar } from '../../layout/types';
import { getErrorMessage, isAborted } from '../../service/api';
import { isOneOf } from '../../service/jsonpath';
import { useBack } from '../availability';
import { amountText, moneyText, shortMoney } from '../format';
import type { PortalService, Stats, StatsQuery } from '../service';

export type Where = Record<string, Scalar | Scalar[]>;

/** Not before the beginning of a day, here. */
export interface Since { attribute: string; day: string }
/** `where` of a block as the question a list is asked with. */
export const filterOf = (where: Where = {}, since?: Since) => {
  const tests = [...Object.entries(where).map(([attribute, wanted]) => isOneOf(attribute, [wanted].flat())), ...(since ? [`@.${since.attribute}>='${new Date(`${since.day}T00:00`).toISOString()}'`] : [])];
  return tests.length ? { filter: `$[?(${tests.join(' && ')})]` } : {};
};

/** Figures over all records of a page; the service counts them, so there can be any number. */
export const askStats = (key: string, { where, since, ...query }: StatsQuery & { where?: Where; since?: Since }, signal?: AbortSignal): Promise<Stats> => (PAGES[key].service as PortalService).stats({ ...query, ...filterOf(where, since) }, signal);

interface Asked<T> {
  data?: T;
  error?: string;
  /** What is shown belongs to the question before this one; the answer is on its way. */
  stale: boolean;
  retry: () => void;
}

/** Asks when the page opens, when `question` changes and when the component is back; until then the last answer stays. */
export function useAsked<T>(question: string, path: string | undefined, load: (signal: AbortSignal) => Promise<T>): Asked<T> {
  const [state, setState] = useState<{ data?: T; error?: string; of?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const back = useBack(path);
  const ask = useRef(load);
  ask.current = load;
  useEffect(() => {
    const request = new AbortController();
    ask.current(request.signal).then(
      (data) => { if (!request.signal.aborted) setState({ data, of: question }); },
      (err: unknown) => { if (!isAborted(err) && !request.signal.aborted) setState((s) => ({ ...s, error: getErrorMessage(err), of: question })); },
    );
    return () => request.abort();
  }, [question, attempt, back]);
  return { data: state.data, error: state.error, stale: state.of !== question && state.data !== undefined, retry: () => { setState({}); setAttempt((n) => n + 1); } };
}

// ── how a number is written ──

/** What an attribute of a page holds: `productOrderItem.quantity` is about the rows of a list. */
function kindOf(key: string, attribute?: string): 'money' | 'quantity' | undefined {
  const [name, inner] = (attribute ?? '').split('.');
  const shape = RECORDS[key]?.shape?.[name];
  const kind = (inner ? shape?.of?.[inner] : shape)?.kind;
  return kind === 'money' || kind === 'quantity' ? kind : undefined;
}

export interface Writer { whole: (value: number) => string; short: (value: number) => string }
/** A sum is written in its unit; a count is a number of records, which `noun` says. */
export function writerOf(key: string, sum?: string, unit?: string): Writer {
  const kind = kindOf(key, sum);
  if (kind === 'money') return { whole: (v) => moneyText(v, unit) ?? '', short: (v) => shortMoney(v, unit) };
  if (kind === 'quantity') return { whole: (v) => amountText(v, unit) ?? '', short: (v) => formatNumber(v) };
  return { whole: (v) => (sum ? formatNumber(v) : `${formatNumber(v)} ${PAGES[key].noun[v === 1 ? 0 : 1]}`), short: (v) => formatNumber(v) };
}
