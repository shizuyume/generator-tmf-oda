import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ExternalLink, Plus } from 'lucide-react';
import { NeuronAlert } from 'neudela';
import { PAGES } from '../../app/pages';
import { DetailCard } from '../../components/detail/DetailCard';
import { LOCALE, formatDateTime, formatNumber, formatRelativeTime } from '../../components/list-table/format';
import StatusBadge from '../../components/StatusBadge';
import { statusFieldOf, valueLabelsOf } from '../../layout';
import type { HomeBlock, HomeLink } from '../../layout/types';
import { at } from '../../resource/expr';
import type { Place } from '../../resource/place';
import { toAddress } from '../../resource/address';
import { lowerFirst } from '../../resource/rules';
import { useAccess } from '../../service/access';
import { TEXT } from '../../text';
import { Columns, Donut, Ring, Stacked } from './charts';
import { countPerValue, countRecords, sumRecords, useLoaded } from './records';
import type { PageInfo, Where } from './records';

// Blocks of the Overview (`pages.home` in spec/layout.yaml). Each asks for its own records, so one
// that fails or is slow leaves the others alone; each leads to the page it is about.

export type Block<K extends HomeBlock['block']> = Extract<HomeBlock, { block: K }>;

const PERCENT = new Intl.NumberFormat(LOCALE, { style: 'percent' });

export const labelOf = (page: PageInfo, attribute: string) => page.labels[attribute] ?? attribute;
/** What a value of an attribute is called on the page itself. */
const named = (key: string, attribute: string, value: unknown) => valueLabelsOf(key)[attribute]?.[String(value)]
  ?? PAGES[key].options[attribute]?.find((o) => o.value === String(value))?.label ?? String(value);
const allNamed = (key: string, attribute: string, values: Where[string]) => [values].flat().map((v) => named(key, attribute, v)).join(TEXT.list.or);

export const addressOf = (key: string, place: Partial<Place> = {}) => `${PAGES[key].path}${toAddress({ list: {}, ...place })}`;
/** The list with only these records. */
const only = (key: string, where: Where) => addressOf(key, { list: { filters: Object.entries(where).map(([field, values]) => ({ field, type: 'is', values: [values].flat() })) } });

export const withUnit = (value: string, unit?: string) => (unit ? `${unit} ${value}` : value);

export const Waiting = ({ rows }: Readonly<{ rows: number }>) => (
  <div className="hm-waiting" aria-busy="true">{Array.from({ length: rows }, (_, i) => <div key={i} className="dt-skel dt-skel--text" />)}</div>
);

export const Failed = ({ error, retry }: Readonly<{ error: string; retry: () => void }>) => (
  <div className="hm-failed"><NeuronAlert variant="danger" size="sm" title={error} actions={[{ label: TEXT.home.retry, onClick: retry }]} /></div>
);

/** One number: how many records there are, or how many with certain values; or what a number of them comes to. */
export function Metric({ block: { page: key, title, where, note, sum, unit, look = 'plain' } }: Readonly<{ block: Block<'metric'> }>) {
  const page = PAGES[key];
  const { data: found, error, retry } = useLoaded(async (signal) => {
    const [value, all] = await Promise.all([
      sum ? sumRecords(page.service.list, sum, where, signal) : countRecords(page.service.list, where, signal),
      look === 'ring' ? countRecords(page.service.list, {}, signal) : undefined,
    ]);
    return { value, all };
  });
  const data = found?.value;
  const share = found?.all ? found.value / found.all : 0;
  const values = Object.entries(where ?? {}).map(([attribute, v]) => allNamed(key, attribute, v)).join(', ');
  return (
    <section className={`dt-card hm-metric hm-metric--${look}`}>
      {look === 'ring' && <Ring share={share} label={found ? PERCENT.format(share) : ''} />}
      <h2 className="hm-metric__title">
        <Link to={only(key, where ?? {})}>{title ?? [page.label, values].filter(Boolean).join(': ')}</Link>
      </h2>
      <p className={sum ? 'hm-metric__value hm-metric__value--long' : 'hm-metric__value'} aria-busy={data === undefined && !error}>
        {data === undefined ? (error ? '—' : <span className="dt-skel hm-metric__waiting" />) : withUnit(formatNumber(data), unit)}
        {found?.all !== undefined && <span className="hm-metric__all"> / {formatNumber(found.all)}</span>}
      </p>
      {error
        ? <p className="hm-metric__note">{TEXT.home.uncounted}. <button type="button" className="dt-link" title={error} onClick={retry}>{TEXT.home.retry}</button></p>
        : note && <p className="hm-metric__note">{note}</p>}
    </section>
  );
}

/** Bars shown at most; the values after them are counted together. */
const BARS = 8;

/** Parts a donut or a divided bar can have, one colour each. */
const PARTS = 6;

/** How many records there are per value: bars or columns on one scale, or the parts of a whole, the number written out for each. */
export function Breakdown({ block: { page: key, by, title, values, chart = 'bars' } }: Readonly<{ block: Block<'breakdown'> }>) {
  const page = PAGES[key];
  const listed = values?.map(String);
  const { data, error, retry } = useLoaded((signal) => countPerValue(page.service.list, by, listed ?? page.options[by]?.map((o) => o.value) ?? [], signal));

  let body: ReactNode;
  if (error) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={4} />;
  else if (data.total === 0) body = <p className="dt-empty">{TEXT.home.noRecords(page.noun[1])}</p>;
  else {
    // in the order that was asked for, else that of the API; free text by how often it is there
    const order = listed ?? page.options[by]?.map((o) => o.value);
    const found = [...data.counts].filter(([value, n]) => (listed ? listed.includes(value) : n > 0));
    found.sort(([a, x], [b, y]) => (order ? (order.indexOf(a) + 1 || Infinity) - (order.indexOf(b) + 1 || Infinity) || y - x : y - x));
    const whole = chart === 'donut' || chart === 'stacked';
    const most = listed ? listed.length : BARS;
    const bars = found.slice(0, whole ? Math.min(most, PARTS) : most).map(([value, count]) => ({ value, label: named(key, by, value), count, to: only(key, { [by]: value }) }));
    const rest = data.total - bars.reduce((sum, b) => sum + b.count, 0);
    const restLabel = data.restIsEmpty && rest === data.rest ? TEXT.home.notSet : TEXT.home.other;
    const largest = Math.max(rest, ...bars.map((b) => b.count));
    const bar = (label: string, count: number) => (
      <>
        <span className="hm-bar__label">{label}</span>
        <span className="hm-bar__track" aria-hidden="true"><span className="hm-bar__fill" style={{ width: `${(count / largest) * 100}%` }} /></span>
        <span className="hm-bar__count">{formatNumber(count)}</span>
      </>
    );
    const describe = (label: string, count: number) => ({
      title: TEXT.home.percent(PERCENT.format(count / data.total), formatNumber(data.total)),
      'aria-label': TEXT.home.share(label, formatNumber(count), formatNumber(data.total), page.noun[1]),
    });
    // a value keeps its colour, whichever others are there
    const place = (value: string, i: number) => (order && order.length <= PARTS && order.includes(value) ? order.indexOf(value) : i);
    const parts = [...bars.map((b, i) => ({ ...b, colour: `var(--chart-${place(b.value, i) + 1})` })), ...(rest > 0 ? [{ value: '', label: restLabel, count: rest, colour: 'var(--chart-rest)', to: undefined }] : [])]
      .map((p) => ({ ...p, says: describe(p.label, p.count) }));
    if (chart === 'donut') body = <Donut parts={parts} total={data.total} noun={page.noun[data.total === 1 ? 0 : 1]} />;
    else if (chart === 'stacked') body = <Stacked parts={parts} />;
    else if (chart === 'columns') body = <Columns parts={parts} />;
    else body = (
      <ul className="hm-bars">
        {bars.map((b) => <li key={b.value}><Link className="hm-bar" to={only(key, { [by]: b.value })} {...describe(b.label, b.count)}>{bar(b.label, b.count)}</Link></li>)}
        {rest > 0 && <li><div className="hm-bar hm-bar--rest" role="img" {...describe(restLabel, rest)}>{bar(restLabel, rest)}</div></li>}
      </ul>
    );
  }
  return <DetailCard title={title ?? TEXT.home.by(page.label, lowerFirst(labelOf(page, by)))} flush>{body}</DetailCard>;
}

/** The latest records, each a way to its own page. */
export function Recent({ block: { page: key, by, title, limit = 5, look = 'list' } }: Readonly<{ block: Block<'recent'> }>) {
  const page = PAGES[key];
  const status = statusFieldOf(key);
  const date = by ?? page.changed!;
  const fields = ['id', page.title, status, date].filter((f, i, all) => f && all.indexOf(f) === i).join();
  const { data, error, retry } = useLoaded((signal) => page.service.list({ offset: 0, limit, fields, sort: `-${date}` }, signal));

  let body: ReactNode;
  if (error) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={Math.min(limit, 5)} />;
  else if (data.data.length === 0) body = <p className="dt-empty">{TEXT.home.noRecords(page.noun[1])}</p>;
  else {
    body = (
      <ul className={`hm-records hm-records--${look}`}>
        {data.data.map((r) => {
          const when = at(r, date) as string | undefined;
          return (
            <li key={r.id}>
              <Link className="hm-record" to={addressOf(key, { id: String(r.id) })}>
                <span className="hm-record__title">{String(at(r, page.title) || r.id)}</span>
                {status && at(r, status) ? <StatusBadge status={String(at(r, status))} label={named(key, status, at(r, status))} /> : null}
                {when && <time className="hm-record__time" dateTime={when} title={formatDateTime(when)}>{formatRelativeTime(when)}</time>}
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <DetailCard title={title ?? (by ? TEXT.home.latest : TEXT.home.recent)(page.noun[1])} flush actions={<Link className="dt-link" to={page.path} aria-label={TEXT.record.viewAllOf(page.noun[1])}>{TEXT.record.viewAll}</Link>}>
      {body}
    </DetailCard>
  );
}

function Shortcut({ link: { page: key, create, url, label, note } }: Readonly<{ link: HomeLink }>) {
  const page = key ? PAGES[key] : undefined;
  const Icon = url ? ExternalLink : create ? Plus : ArrowRight;
  const inside = (
    <>
      <span className="hm-link__icon" aria-hidden="true"><Icon size={16} /></span>
      <span className="hm-link__text">
        <span className="hm-link__label">{label ?? ((create && page!.create) || page!.label)}</span>
        {note && <span className="hm-link__note">{note}</span>}
      </span>
    </>
  );
  return url
    ? <a className="hm-link" href={url} target="_blank" rel="noreferrer">{inside}</a>
    : <Link className="hm-link" to={addressOf(key!, create ? { form: 'new' } : {})}>{inside}</Link>;
}

export const mayFollow = ({ page, create }: HomeLink, may: ReturnType<typeof useAccess>['may']) => !page || may(PAGES[page].service, create ? 'create' : 'list');

/** Ways to a page, an empty form or another address. */
export function Links({ block: { title, items, look = 'list' } }: Readonly<{ block: Block<'links'> }>) {
  const { may } = useAccess();
  const heading = title ?? TEXT.home.links;
  const links = <ul className={`hm-links hm-links--${look}`} aria-label={heading}>{items.filter((link) => mayFollow(link, may)).map((link, i) => <li key={i}><Shortcut link={link} /></li>)}</ul>;
  // tiles and buttons stand by themselves
  return look === 'list' ? <DetailCard title={heading} flush>{links}</DetailCard> : links;
}
