import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PAGES } from '../../app/pages';
import { DetailCard } from '../../components/detail/DetailCard';
import { LOCALE, formatNumber } from '../../components/list-table/format';
import type { Period } from '../../layout/types';
import { at } from '../../resource/expr';
import { TEXT } from '../../text';
import { Failed, Waiting, addressOf, labelOf, withUnit } from './HomeBlocks';
import type { Block } from './HomeBlocks';
import { OverTime } from './charts';
import { perPeriod, useLoaded } from './records';

// Blocks of the Overview about numbers of the records: over time, and which records have the largest.

const LAST: Record<Period, number> = { day: 14, week: 12, month: 12 };
const day = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const SHORT: Record<Period, Intl.DateTimeFormat> = { day, week: day, month: new Intl.DateTimeFormat(LOCALE, { month: 'short' }) };
const FULL = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
const MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });

/** A week by its first and last day. */
function nameOf(from: Date, per: Period): string {
  if (per === 'month') return MONTH.format(from);
  return per === 'day' ? FULL.format(from) : FULL.formatRange(from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6));
}

export function Trend({ block: { page: key, by, title, per = 'day', last = LAST[per], until = 'today', sum, unit, chart = 'columns' } }: Readonly<{ block: Block<'trend'> }>) {
  const page = PAGES[key];
  const { data, error, retry } = useLoaded((signal) => perPeriod(page.service.list, { by, sum, per, last, until }, signal));
  const heading = title ?? page.label;
  let body: ReactNode;
  if (error) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={5} />;
  else if (data.length === 0) body = <p className="dt-empty">{TEXT.home.noRecords(page.noun[1])}</p>;
  else {
    const points = data.map(({ from, value }) => ({ key: String(from.getTime()), label: SHORT[per].format(from), full: nameOf(from, per), value }));
    const write = (value: number) => (sum ? withUnit(formatNumber(value), unit) : `${formatNumber(value)} ${page.noun[value === 1 ? 0 : 1]}`);
    body = <OverTime points={points} chart={chart} write={write} whole={!sum} title={heading} />;
  }
  return <DetailCard title={heading} actions={<Link className="dt-link" to={page.path} aria-label={TEXT.record.viewAllOf(page.noun[1])}>{TEXT.record.viewAll}</Link>}>{body}</DetailCard>;
}

export function Ranking({ block: { page: key, by, label, title, unit, limit = 5 } }: Readonly<{ block: Block<'ranking'> }>) {
  const page = PAGES[key];
  const { data, error, retry } = useLoaded((signal) => page.service.list({ offset: 0, limit, sort: `-${by}`, fields: [...new Set(['id', page.title, label, by])].filter(Boolean).join() }, signal));
  const ranked = data?.data.filter((r) => typeof at(r, by) === 'number') ?? [];
  let body: ReactNode;
  if (error) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={limit} />;
  else if (ranked.length === 0) body = <p className="dt-empty">{TEXT.home.noRecords(page.noun[1])}</p>;
  else {
    const largest = Math.max(...ranked.map((r) => Number(at(r, by)))) || 1;
    body = (
      <ol className="hm-bars">
        {ranked.map((r) => {
          const value = Number(at(r, by));
          return (
            <li key={r.id}>
              <Link className="hm-bar" to={addressOf(key, { id: String(r.id) })}>
                <span className="hm-bar__label">{String(at(r, label ?? page.title) || at(r, page.title) || r.id)}</span>
                <span className="hm-bar__track" aria-hidden="true"><span className="hm-bar__fill" style={{ width: `${Math.max((value / largest) * 100, 0)}%` }} /></span>
                <span className="hm-bar__count">{withUnit(formatNumber(value), unit)}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    );
  }
  return <DetailCard title={title ?? `${page.label}: ${labelOf(page, by)}`} flush>{body}</DetailCard>;
}
