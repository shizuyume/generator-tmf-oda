import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CalendarClock, ChartColumn, Table2 } from 'lucide-react';
import { RECORDS } from '../../app/records';
import { SOURCES } from '../../app/lookups';
import { PAGES } from '../../app/pages';
import { FIGURE_ICONS } from '../../app/icons';
import { DetailCard } from '../../components/detail/DetailCard';
import { LOCALE, formatNumber, formatRelativeTime } from '../../components/list-table/format';
import StatusBadge from '../../components/StatusBadge';
import { statusFieldOf, valueLabelsOf } from '../../layout';
import { toAddress } from '../../resource/address';
import { evaluate } from '../../resource/expr';
import { lowerFirst } from '../../resource/rules';
import { Failed, Waiting } from '../../pages/overview/HomeBlocks';
import { Columns, Donut, Ring, Stacked } from '../../pages/overview/charts';
import type { Part } from '../../pages/overview/charts';
import { TEXT } from '../../text';
import { capital } from '../../text/capital';
import { amountText, moneyText } from '../format';
import type { Stats, StatsGroup } from '../service';
import { WORDS } from '../text';
import { askStats, filterOf, useAsked, writerOf } from './ask';
import type { Where } from './ask';
import { Delta } from './Delta';
import TimeChart, { Spark, TimeTable } from './TimeChart';
import type { Per, Period } from './TimeChart';
import { periodsOf, useRange } from './range';
import { useWork } from './work';
import './figures.css';

// The blocks of the Overview that count and compare (tools/portalBlocks.mjs says what each can have). Every one asks
// for its own figures, so a component that does not answer takes away its own blocks only.

const PERCENT = new Intl.NumberFormat(LOCALE, { style: 'percent' });
const T = WORDS.figures;

const addressOf = (key: string, where: Where = {}) => `${PAGES[key].path}${toAddress({ list: { filters: Object.entries(where).map(([field, values]) => ({ field, type: 'is', values: [values].flat() })) } })}`;
const recordAt = (key: string, id: string) => `${PAGES[key].path}${toAddress({ id, list: {} })}`;
const All = ({ page, where }: Readonly<{ page: string; where?: Where }>) => <Link className="dt-link" to={addressOf(page, where)} aria-label={TEXT.record.viewAllOf(PAGES[page].noun[1])}>{TEXT.record.viewAll}</Link>;

/** What a value of an attribute is called on its own page. */
const named = (key: string, attribute: string, value: string) => valueLabelsOf(key)[attribute]?.[value] ?? PAGES[key].options[attribute]?.find((o) => o.value === value)?.label ?? value;

const day = (offset: number, from = new Date()) => {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ── one figure ──

export interface MetricBlock { page: string; title?: string; where?: Where; sum?: string; date?: string; days?: number; better?: 'up' | 'down' | 'none'; note?: string; icon?: string; look?: 'plain' | 'filled' | 'accent' | 'ring' }

export function Metric({ page: key, title, where, sum, date, days: own, better, note, icon, look = 'plain' }: Readonly<MetricBlock>) {
  const range = useRange();
  const days = own ?? range;
  const page = PAGES[key];
  const { data, error, stale, retry } = useAsked(JSON.stringify([key, where, sum, date, days]), page.service.path, async (signal) => {
    const [figures, all] = await Promise.all([askStats(key, { where, sum, ...(date ? { date, per: 'day', last: days } : {}) }, signal), look === 'ring' ? askStats(key, {}, signal) : undefined]);
    return { figures, all };
  });
  const figures = data?.figures;
  const valueOf = (s: { count: number; sum?: number }) => (sum ? s.sum ?? 0 : s.count);
  const write = writerOf(key, sum, figures?.unit);
  const value = figures && valueOf(figures);
  const values = Object.entries(where ?? {}).map(([attribute, v]) => [v].flat().map((x) => named(key, attribute, String(x))).join(TEXT.list.or)).join(', ');
  const Icon = icon ? FIGURE_ICONS[icon] : undefined;
  const share = data?.all?.count ? valueOf(data.figures) / data.all.count : 0;
  return (
    <section className={`dt-card fg-metric fg-metric--${look}`} aria-busy={stale || undefined}>
      <div className="fg-metric__head">
        <h2 className="fg-metric__title"><Link to={addressOf(key, where)}>{title ?? [page.label, values].filter(Boolean).join(': ')}</Link></h2>
        {look === 'ring' ? <Ring share={share} label={data ? PERCENT.format(share) : ''} /> : Icon && <span className="fg-metric__icon" aria-hidden="true"><Icon size={18} /></span>}
      </div>
      <p className="fg-metric__value" title={value === undefined ? undefined : write.whole(value)}>
        {value === undefined ? (error ? '—' : <span className="dt-skel fg-metric__waiting" />) : write.short(value)}
      </p>
      <p className="fg-metric__note">
        {error && !figures ? <>{TEXT.home.uncounted}. <button type="button" className="dt-link" title={error} onClick={retry}>{TEXT.home.retry}</button></>
          : figures?.before ? <Delta now={value!} before={valueOf(figures.before)} better={better} days={days} />
            : note?.replace('{count}', formatNumber(figures?.count ?? 0)) ?? (date ? T.last(days) : data?.all ? T.of(formatNumber(valueOf(data.figures)), `${formatNumber(data.all.count)} ${page.noun[1]}`) : '')}
      </p>
      {figures?.periods && figures.periods.length > 2 && look !== 'ring' && <Spark values={figures.periods.map(valueOf)} />}
    </section>
  );
}

// ── over time ──

export interface TrendBlock { page: string; by: string; title?: string; where?: Where; per?: Per; last?: number; sum?: string; chart?: 'columns' | 'line' | 'area'; total?: boolean; compare?: boolean }

const periodsIn = (s: Stats | undefined, sum?: string): Period[] | undefined => s?.periods?.map((p) => ({ from: p.from, until: p.until, value: sum ? p.sum ?? 0 : p.count }));

export function Trend({ page: key, by, title, where, per: ownPer, last: ownLast, sum, chart = 'columns', total, compare }: Readonly<TrendBlock>) {
  const days = useRange();
  const page = PAGES[key];
  const [asTable, setAsTable] = useState(false);
  const usual = periodsOf(days);
  const per = ownPer ?? usual.per;
  const last = ownLast ?? (ownPer ? { day: 30, week: 12, month: 12 }[ownPer] : usual.last);
  const { data, error, stale, retry } = useAsked(JSON.stringify([key, by, where, sum, per, last, compare]), page.service.path, async (signal) => {
    const question = { where, sum, date: by, per, last };
    const now = await askStats(key, question, signal);
    const first = now.periods?.[0]?.from;
    const before = compare && first ? await askStats(key, { ...question, until: day(-1, new Date(`${first}T00:00`)) }, signal) : undefined;
    return { now, before };
  });
  const heading = title ?? page.label;
  const write = writerOf(key, sum, data?.now.unit);
  const periods = periodsIn(data?.now, sum);
  const before = periodsIn(data?.before, sum);
  const whole = data && (sum ? data.now.sum ?? 0 : data.now.count);
  const length = per === 'day' ? last : per === 'week' ? last * 7 : last * 30;
  let body: ReactNode;
  if (error && !data) body = <Failed error={error} retry={retry} />;
  else if (!periods) body = <Waiting rows={5} />;
  else if (asTable) body = <TimeTable periods={periods} before={before} per={per} write={write} title={heading} />;
  else {
    body = (
      <div className="fg-trend" aria-busy={stale || undefined}>
        {total && (
          <div className="fg-total">
            <strong>{write.short(whole!)}</strong>
            {data?.now.before && <Delta now={whole!} before={(sum ? data.now.before.sum : data.now.before.count) ?? 0} days={length} />}
          </div>
        )}
        {whole === 0 && !before?.some((p) => p.value) ? <p className="dt-empty">{T.nothing(page.noun[1], length)}</p> : <TimeChart periods={periods} before={before} chart={chart} per={per} write={write} title={heading} />}
      </div>
    );
  }
  const Icon = asTable ? ChartColumn : Table2;
  return (
    <DetailCard
      title={heading}
      actions={(
        <>
          {periods && <button type="button" className="fg-switch" aria-pressed={asTable} aria-label={asTable ? T.asChart : T.asTable} title={asTable ? T.asChart : T.asTable} onClick={() => setAsTable((v) => !v)}><Icon size={16} aria-hidden="true" /></button>}
          <All page={key} where={where} />
        </>
      )}
    >
      {body}
    </DetailCard>
  );
}

// ── per value ──

export interface BreakdownBlock { page: string; by: string; title?: string; where?: Where; sum?: string; values?: (string | number | boolean)[]; date?: string; days?: number; chart?: 'bars' | 'columns' | 'donut' | 'stacked' }

/** Parts a donut or a divided bar can have, one colour each; the rest is counted together. */
const PARTS = 6;
const BARS = 8;

interface Bar { key: string; label: string; value: number; to?: string; title: string }

function Bars({ bars, write }: Readonly<{ bars: Bar[]; write: (value: number) => string }>) {
  const largest = Math.max(...bars.map((b) => b.value), 0) || 1;
  return (
    <ul className="fg-bars">
      {bars.map((b) => {
        const inside = (
          <>
            <span className="fg-bar__label">{b.label}</span>
            <span className="fg-bar__value">{write(b.value)}</span>
            <span className="fg-bar__track" aria-hidden="true"><span className="fg-bar__fill" style={{ width: `${Math.max((b.value / largest) * 100, b.value ? 1 : 0)}%` }} /></span>
          </>
        );
        return <li key={b.key}>{b.to ? <Link className="fg-bar" to={b.to} title={b.title}>{inside}</Link> : <div className="fg-bar" title={b.title}>{inside}</div>}</li>;
      })}
    </ul>
  );
}

export function Breakdown({ page: key, by, title, where, sum, values, chart = 'bars' }: Readonly<BreakdownBlock>) {
  const page = PAGES[key];
  const { data, error, stale, retry } = useAsked(JSON.stringify([key, by, where, sum]), page.service.path, (signal) => askStats(key, { where, by, sum, limit: 100 }, signal));
  const heading = title ?? TEXT.home.by(page.label, lowerFirst(page.labels[by] ?? by));
  const write = writerOf(key, sum, data?.unit);
  let body: ReactNode;
  if (error && !data) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={4} />;
  else if (data.count === 0) body = <p className="dt-empty">{TEXT.home.noRecords(page.noun[1])}</p>;
  else {
    const valueOf = (g?: { count: number; sum?: number }) => (g ? (sum ? g.sum ?? 0 : g.count) : 0);
    const whole = valueOf(data);
    // in the order the application gives its values, which is that of the work; free text by how much there is
    const order = values?.map(String) ?? page.options[by]?.map((o) => o.value);
    const groups = data.groups ?? [];
    const listed = order ? order.flatMap((value) => { const g = groups.find((x) => x.value === value); return g || values ? [{ value, g }] : []; }) : groups.map((g) => ({ value: String(g.value), g }));
    const most = chart === 'donut' || chart === 'stacked' ? PARTS : values ? values.length : BARS;
    const kept = listed.length > most ? [...listed].sort((a, b) => valueOf(b.g) - valueOf(a.g)).slice(0, most) : listed;
    const inOrder = listed.filter((x) => kept.includes(x));
    const rest = whole - inOrder.reduce((n, x) => n + valueOf(x.g), 0);
    const says = (value: number) => T.of(write.whole(value), write.whole(whole));
    const bars: Bar[] = [
      ...inOrder.map(({ value, g }) => ({ key: value, label: g?.name ?? named(key, by, value), value: valueOf(g), to: addressOf(key, { ...where, [by]: value }), title: says(valueOf(g)) })),
      ...(rest > 0 ? [{ key: '', label: rest === valueOf(data.empty) ? T.notSet : T.other, value: rest, title: says(rest) }] : []),
    ];
    const parts: Part[] = bars.map((b, i) => ({ value: b.key, label: b.label, count: b.value, colour: b.key ? `var(--chart-${(i % PARTS) + 1})` : 'var(--chart-rest)', to: b.to, says: { title: PERCENT.format(whole ? b.value / whole : 0), 'aria-label': `${b.label}: ${b.title}` } }));
    if (chart === 'donut') body = <Donut parts={parts} total={whole} noun={page.noun[whole === 1 ? 0 : 1]} />;
    else if (chart === 'stacked') body = <Stacked parts={parts} />;
    else if (chart === 'columns') body = <Columns parts={parts} />;
    else body = <Bars bars={bars} write={write.short} />;
  }
  // every bar and every part leads to its own records
  return <DetailCard title={heading} flush><div aria-busy={stale || undefined}>{body}</div></DetailCard>;
}

// ── the most of something ──

export interface RankingBlock { page: string; by: string; sum?: string; where?: Where; title?: string; date?: string; days?: number; limit?: number }

/** The page a group is a record of: `productOrderItem.productOffering` leads to that of the product. */
function pageOfGroup(key: string, by: string, group: StatsGroup): string | undefined {
  const [name, inner] = by.split('.');
  const attribute = RECORDS[key]?.shape?.[name];
  const to = (inner ? attribute?.of?.[inner] : attribute)?.to ?? {};
  const pages = Object.keys(to);
  return pages.length > 1 ? pages.find((p) => to[p] === group.type) : pages[0];
}

export function Ranking({ page: key, by, sum, where, title, date, days: own, limit = 5 }: Readonly<RankingBlock>) {
  const range = useRange();
  const days = own ?? range;
  const page = PAGES[key];
  const { data, error, stale, retry } = useAsked(JSON.stringify([key, by, sum, where, date, days, limit]), page.service.path, (signal) => askStats(key, { where, by, sum, limit, ...(date ? { since: { attribute: date, day: day(1 - days) } } : {}) }, signal));
  const write = writerOf(key, sum, data?.unit);
  let body: ReactNode;
  if (error && !data) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={limit} />;
  else if (!data.groups?.length) body = <p className="dt-empty">{T.nothing(page.noun[1], date ? days : 0)}</p>;
  else {
    body = (
      <Bars
        write={write.short}
        bars={data.groups.map((g) => {
          const to = pageOfGroup(key, by, g);
          return { key: String(g.value), label: g.name ?? named(key, by, String(g.value)), value: sum ? g.sum ?? 0 : g.count, title: `${write.whole(sum ? g.sum ?? 0 : g.count)}, ${formatNumber(g.count)} ${page.noun[g.count === 1 ? 0 : 1]}`, ...(to && PAGES[to] ? { to: recordAt(to, String(g.value)) } : {}) };
        })}
      />
    );
  }
  return <DetailCard title={title ?? page.label} flush><div aria-busy={stale || undefined}>{body}{date && data?.groups?.length ? <p className="fg-foot">{T.last(days)}</p> : null}</div></DetailCard>;
}

// ── records as lines ──

const DAY_MS = 86_400_000;
/** Whole days from today to that one, whatever the hour. */
const daysTo = (on: Date) => Math.round((new Date(on.getFullYear(), on.getMonth(), on.getDate()).getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / DAY_MS);

interface Lines { page: string; due?: string; show?: string; status?: boolean }

/** The attributes a line is made of. */
const attributesIn = ({ page: key, due, show, status }: Lines) => [...new Set([...SOURCES[key].fields, due, show, show && `${show}Unit`, SOURCES[key].date, status && statusFieldOf(key)].filter(Boolean))].join(',');

/** A record by what it is about, then which one it is and when; at the end how much. */
function RecordLines({ records, page: key, due, show, status }: Readonly<Lines & { records: Record<string, any>[] }>) {
  const { name, detail, date } = SOURCES[key];
  const kind = show ? RECORDS[key]?.shape?.[show]?.kind : undefined;
  const field = status ? statusFieldOf(key) : undefined;
  return (
    <ul className="wk-list">
      {records.map((r) => {
        const about = detail && String(evaluate(detail, r) ?? '');
        const own = String(evaluate(name, r) ?? '');
        const left = due && r[due] ? daysTo(new Date(r[due])) : undefined;
        const amount = show && (kind === 'money' ? moneyText(r[show], r[`${show}Unit`]) : kind === 'quantity' ? amountText(r[show], r[`${show}Unit`]) : r[show] !== undefined && formatNumber(Number(r[show])));
        const when = left !== undefined ? (left < 0 ? T.late(-left) : T.due(left)) : !due && date && r[date] ? formatRelativeTime(r[date]) : '';
        return (
          <li key={r.id}>
            <Link className="wk-row" to={recordAt(key, String(r.id))}>
              <span className="wk-row__main">
                <span className="wk-row__title">{about || own || capital(PAGES[key].noun[0])}</span>
                <span className="wk-row__sub">
                  {about && <span>{own}</span>}
                  {when && <span className={left !== undefined && left < 0 ? 'wk-late' : undefined}>{due && <CalendarClock size={13} aria-hidden="true" />}{when}</span>}
                </span>
              </span>
              {field && r[field] ? <StatusBadge status={String(r[field])} label={named(key, field, String(r[field]))} /> : null}
              {amount && <span className="wk-row__amount">{amount}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// ── what there is to do ──

export interface TodoBlock { page: string; where: Where; title?: string; due?: string; show?: string; limit?: number; empty?: boolean }

/** Records in a state somebody has to do something about; nothing there, no block. */
export function Todo({ page: key, where, title, due, show, limit = 3, empty }: Readonly<TodoBlock>) {
  const page = PAGES[key];
  const { date } = SOURCES[key];
  const sort = due ?? (date && `-${date}`);
  const { data, error, retry } = useAsked(JSON.stringify([key, where, due, show, limit]), page.service.path, (signal) => page.service.list({
    offset: 0, limit, ...(sort ? { sort } : {}), fields: attributesIn({ page: key, due, show }), ...filterOf(where),
  }, signal));
  const heading = title ?? `${page.label}: ${Object.entries(where).map(([attribute, v]) => [v].flat().map((x) => named(key, attribute, String(x))).join(TEXT.list.or)).join(', ')}`;
  useWork(`todo ${key} ${JSON.stringify(where)}`, data ? data.total > 0 : error ? true : undefined);
  if (!data && !error) return <div className="dt-skel dt-skel--card" aria-busy="true" />;
  if (data?.total === 0 && !empty) return null;
  return (
    <DetailCard title={heading} count={data && formatNumber(data.total)} flush actions={data && data.total > limit ? <All page={key} where={where} /> : undefined}>
      {!data ? <Failed error={error!} retry={retry} /> : data.total === 0 ? <p className="dt-empty">{WORDS.todo.empty}</p> : <RecordLines records={data.data} page={key} due={due} show={show} />}
    </DetailCard>
  );
}

// ── the latest ──

export interface RecentBlock { page: string; by?: string; title?: string; limit?: number; show?: string; where?: Where; look?: 'list' | 'timeline' | 'tiles' }

export function Recent({ page: key, by, title, limit = 5, show, where, look = 'list' }: Readonly<RecentBlock>) {
  const page = PAGES[key];
  const date = by ?? SOURCES[key].date ?? page.changed!;
  const { data, error, retry } = useAsked(JSON.stringify([key, by, limit, show, where]), page.service.path, (signal) => page.service.list({
    offset: 0, limit, sort: `-${date}`, fields: `${attributesIn({ page: key, show, status: true })},${date}`, ...filterOf(where),
  }, signal));
  let body: ReactNode;
  if (error && !data) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={Math.min(limit, 5)} />;
  else if (data.data.length === 0) body = <p className="dt-empty">{TEXT.home.noRecords(page.noun[1])}</p>;
  else body = <div className={`fg-recent fg-recent--${look}`}><RecordLines records={data.data} page={key} show={show} status /></div>;
  return <DetailCard title={title ?? (by ? TEXT.home.latest : TEXT.home.recent)(page.noun[1])} flush actions={<All page={key} where={where} />}>{body}</DetailCard>;
}

// ── what runs out ──

export interface LowBlock { page: string; of: string; least: string; where?: Where; title?: string; limit?: number }

/** Records read at most to find those below their own limit. */
const PAGE = 100;
const MOST = 500;

/** Records whose number is below the limit each of them has, the emptiest first. */
export function Low({ page: key, of, least, where, title, limit = 5 }: Readonly<LowBlock>) {
  const page = PAGES[key];
  const { name, detail, fields } = SOURCES[key];
  const { data, error, retry } = useAsked(JSON.stringify([key, of, least, where]), page.service.path, async (signal) => {
    const found: Record<string, any>[] = [];
    for (let offset = 0; offset < MOST; offset += PAGE) {
      const { data: rows, total } = await page.service.list({ offset, limit: PAGE, fields: [...new Set([...fields, of, `${of}Unit`, least, `${least}Unit`])].join(','), ...filterOf(where) }, signal);
      found.push(...rows);
      if (offset + rows.length >= total || rows.length === 0) break;
    }
    return found.filter((r) => typeof r[of] === 'number' && typeof r[least] === 'number' && r[of] < r[least]).sort((a, b) => a[of] / a[least] - b[of] / b[least]);
  });
  let body: ReactNode;
  if (error && !data) body = <Failed error={error} retry={retry} />;
  else if (!data) body = <Waiting rows={4} />;
  else if (data.length === 0) body = <p className="dt-empty">{T.enough}</p>;
  else {
    body = (
      <ul className="fg-bars">
        {data.slice(0, limit).map((r) => {
          const about = detail && String(evaluate(detail, r) ?? '');
          const own = String(evaluate(name, r) ?? '');
          const share = Math.max(0, r[of] / r[least]);
          const level = r[of] <= 0 || share < 0.34 ? 'critical' : 'warning';
          return (
            <li key={r.id}>
              <Link className="fg-bar" to={recordAt(key, String(r.id))} title={T.leftOf(formatNumber(r[of]), amountText(r[least], r[`${least}Unit`]) ?? '')}>
                <span className="fg-bar__label">{about || own}{about && own && <small>{own}</small>}</span>
                <span className="fg-bar__value" aria-label={T.leftOf(formatNumber(r[of]), amountText(r[least], r[`${least}Unit`]) ?? '')}>{formatNumber(r[of])} <small>/ {amountText(r[least], r[`${least}Unit`])}</small></span>
                <span className={`fg-bar__track fg-bar__track--${level}`} aria-hidden="true"><span className="fg-bar__fill" style={{ width: `${Math.max(share * 100, 2)}%` }} /></span>
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }
  return <DetailCard title={title ?? page.label} count={data?.length ? formatNumber(data.length) : undefined} flush actions={<All page={key} where={where} />}>{body}</DetailCard>;
}
