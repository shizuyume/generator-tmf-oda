import { useId, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { LOCALE } from '../../components/list-table/format';
import { scaleOf } from '../../pages/overview/charts';
import { WORDS } from '../text';
import type { Writer } from './ask';

// A figure over time: columns for how many, a line for what something comes to, with the same time before as a thin
// grey line. Pointing at it, or the arrow keys, tell one period; the table has them all.

export interface Period { from: string; until: string; value: number }

const dateOf = (day: string) => new Date(`${day}T00:00`);
const SHORT = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
const DAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
const LONG = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
const LONG_MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });

export type Per = 'day' | 'week' | 'month';
const nameOf = ({ from, until }: Pick<Period, 'from' | 'until'>, per: Per) => (per === 'day' ? DAY.format(dateOf(from)) : per === 'month' ? LONG_MONTH.format(dateOf(from)) : LONG.formatRange(dateOf(from), dateOf(until)));
const labelOf = ({ from }: Period, per: Per) => (per === 'month' ? MONTH : SHORT).format(dateOf(from));

export default function TimeChart({ periods, before, chart, per, write, title }: Readonly<{ periods: Period[]; before?: Period[]; chart: 'columns' | 'line' | 'area'; per: Per; write: Writer; title: string }>) {
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  const T = WORDS.figures;
  const n = periods.length;
  const most = Math.max(0, ...periods.map((p) => p.value), ...(before ?? []).map((p) => p.value));
  const ticks = scaleOf(most, periods.every((p) => Number.isInteger(p.value)) && most < 10);
  const top = ticks.at(-1)!;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (value: number) => 100 - (Math.max(value, 0) / top) * 100;
  const lineOf = (list: Period[]) => list.slice(0, n).map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(3)} ${y(p.value).toFixed(3)}`).join('');
  const path = lineOf(periods);

  // as many names of periods as there is room for on a phone, the last one always among them
  const every = Math.max(1, Math.ceil(n / 6));
  const named = (i: number) => (n - 1 - i) % every === 0;

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * n))));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) setActive((i) => Math.min(n - 1, Math.max(0, (i ?? (step > 0 ? -1 : n)) + step)));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(n - 1);
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };
  const at = active === null ? undefined : periods[active];
  return (
    <div className="tc" data-chart={chart}>
      {before && (
        <ul className="tc-legend" aria-hidden="true">
          <li><span className="tc-key" />{T.now}</li>
          <li><span className="tc-key tc-key--before" />{T.beforeThat}</li>
        </ul>
      )}
      <div className="tc-body">
        <div className="tc-scale" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>{write.short(t)}</span>)}</div>
        <div
          className="tc-plot"
          role="group"
          tabIndex={0}
          aria-label={T.chart(title)}
          aria-describedby={id}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
        >
          {ticks.map((t) => <span key={t} className="tc-line" style={{ bottom: `${(t / top) * 100}%` }} />)}
          {chart === 'columns' && periods.map((p, i) => (
            <span key={p.from} className={`tc-column${active === i ? ' is-active' : ''}`} style={{ left: `${x(i)}%`, height: `${100 - y(p.value)}%`, width: `min(24px, ${62 / n}%)` }} />
          ))}
          {(before || chart !== 'columns') && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {chart === 'area' && n > 1 && <path className="tc-area" d={`${path}L${x(n - 1)} 100L${x(0)} 100Z`} />}
              {before && <path className="tc-stroke tc-stroke--before" d={lineOf(before)} />}
              {chart !== 'columns' && <path className="tc-stroke" d={path} />}
            </svg>
          )}
          {chart !== 'columns' && <span className="tc-dot" style={{ left: `${x(active ?? n - 1)}%`, top: `${y(periods[active ?? n - 1]?.value ?? 0)}%` }} />}
          {at && active !== null && (
            <>
              <span className="tc-cross" style={{ left: `${x(active)}%` }} />
              <div className={`tc-tip${active < n / 3 ? ' tc-tip--start' : active >= (2 * n) / 3 ? ' tc-tip--end' : ''}`} style={{ left: `${x(active)}%` }}>
                <strong>{write.whole(at.value)}</strong>
                <span>{nameOf(at, per)}</span>
                {before?.[active] && <span className="tc-tip__before">{T.before(write.whole(before[active].value))}</span>}
              </div>
            </>
          )}
        </div>
        <div className="tc-names" aria-hidden="true">{periods.map((p, i) => (named(i) ? <span key={p.from} className={((n - 1 - i) / every) % 2 ? 'tc-name--between' : undefined} style={{ left: `${x(i)}%` }}>{labelOf(p, per)}</span> : null))}</div>
      </div>
      <p id={id} className="dt-sr-only" role="status">{at ? `${nameOf(at, per)}: ${write.whole(at.value)}` : T.keys}</p>
    </div>
  );
}

/** The same figures to be read one by one. */
export function TimeTable({ periods, before, per, write, title }: Readonly<{ periods: Period[]; before?: Period[]; per: Per; write: Writer; title: string }>) {
  const T = WORDS.figures;
  return (
    <div className="fg-table">
      <table>
        <caption className="dt-sr-only">{title}</caption>
        <thead><tr><th scope="col">{T.period}</th><th scope="col">{T.now}</th>{before && <th scope="col">{T.beforeThat}</th>}</tr></thead>
        <tbody>
          {[...periods].reverse().map((p, i) => {
            const was = before?.[periods.length - 1 - i];
            return <tr key={p.from}><th scope="row">{nameOf(p, per)}</th><td>{write.whole(p.value)}</td>{before && <td>{was ? write.whole(was.value) : '—'}</td>}</tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The course of a figure in a line without words, next to the figure itself. */
export function Spark({ values }: Readonly<{ values: number[] }>) {
  const most = Math.max(...values, 0) || 1;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * 100;
  const y = (v: number) => 30 - (Math.max(v, 0) / most) * 27;
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join('');
  return (
    <svg className="fg-spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <path className="fg-spark__area" d={`${path}L100 32L0 32Z`} />
      <path className="fg-spark__line" d={path} />
    </svg>
  );
}
