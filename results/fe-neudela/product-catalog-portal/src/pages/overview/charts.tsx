import { Link } from 'react-router';
import { formatCompact, formatNumber } from '../../components/list-table/format';
import { TEXT } from '../../text';
import './charts.css';

// The charts of the Overview, drawn with HTML and a little SVG. Every number is also there as text: beside
// its mark, or in a table for those who cannot see the chart. Colours are tokens (charts.css), so a theme
// and dark mode change them.

export interface Part {
  value: string;
  label: string;
  count: number;
  colour: string;
  /** The records behind it; absent for what is counted together. */
  to?: string;
  /** What the pointer and a screen reader are told. */
  says: { title: string; 'aria-label': string };
}

const share = (count: number, total: number) => (total ? (count / total) * 100 : 0);

/** The arc of a ring from `start` to `start + size`, in percent; the gap between two arcs shows what is behind. */
const Arc = ({ start, size, gap, colour, title }: Readonly<{ start: number; size: number; gap: number; colour: string; title?: string }>) => (
  <circle className="ch-arc" cx="50" cy="50" r="40" pathLength={100} stroke={colour} strokeDasharray={`${Math.max(size - gap, 0.6)} 100`} strokeDashoffset={-start}>{title && <title>{title}</title>}</circle>
);

const Legend = ({ parts }: Readonly<{ parts: Part[] }>) => (
  <ul className="ch-legend">
    {parts.map((p) => {
      const inside = (
        <>
          <span className="ch-swatch" style={{ background: p.colour }} aria-hidden="true" />
          <span className="ch-legend__label">{p.label}</span>
          <span className="ch-legend__count">{formatNumber(p.count)}</span>
        </>
      );
      return <li key={p.value || p.label}>{p.to ? <Link to={p.to} {...p.says}>{inside}</Link> : <span role="img" {...p.says}>{inside}</span>}</li>;
    })}
  </ul>
);

export function Donut({ parts, total, noun }: Readonly<{ parts: Part[]; total: number; noun: string }>) {
  const shown = parts.filter((p) => p.count > 0);
  let start = 0;
  return (
    <div className="ch-donut">
      <div className="ch-donut__ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {shown.map((p) => {
            const size = share(p.count, total);
            const arc = <Arc key={p.value || p.label} start={start} size={size} gap={shown.length > 1 ? 1 : 0} colour={p.colour} title={`${p.label}: ${p.says.title}`} />;
            start += size;
            return arc;
          })}
        </svg>
        <p className="ch-donut__total"><strong>{formatNumber(total)}</strong>{noun}</p>
      </div>
      <Legend parts={parts} />
    </div>
  );
}

/** One bar, divided. */
export const Stacked = ({ parts }: Readonly<{ parts: Part[] }>) => (
  <div className="ch-stacked">
    <div className="ch-stacked__bar" aria-hidden="true">
      {parts.filter((p) => p.count > 0).map((p) => <span key={p.value || p.label} title={`${p.label}: ${p.says.title}`} style={{ flexGrow: p.count, background: p.colour }} />)}
    </div>
    <Legend parts={parts} />
  </div>
);

/** A column per value, its number on top. */
export function Columns({ parts }: Readonly<{ parts: Part[] }>) {
  const largest = Math.max(1, ...parts.map((p) => p.count));
  return (
    <ul className="ch-columns">
      {parts.map((p) => {
        const inside = (
          <>
            <span className="ch-columns__plot" aria-hidden="true">
              <span className="ch-columns__count">{formatNumber(p.count)}</span>
              <span className="ch-columns__bar" style={{ height: `${(p.count / largest) * 84}%` }} />
            </span>
            <span className="ch-columns__label">{p.label}</span>
          </>
        );
        return <li key={p.value || p.label}>{p.to ? <Link to={p.to} {...p.says}>{inside}</Link> : <span role="img" {...p.says}>{inside}</span>}</li>;
      })}
    </ul>
  );
}

/** Which part of the whole a number is. */
export const Ring = ({ share: part, label }: Readonly<{ share: number; label: string }>) => (
  <div className="ch-ring" aria-hidden="true">
    <svg viewBox="0 0 100 100">
      <circle className="ch-ring__track" cx="50" cy="50" r="40" />
      {part > 0 && <Arc start={0} size={part * 100} gap={0} colour="var(--ch-ink)" />}
    </svg>
    <span>{label}</span>
  </div>
);

export interface Point {
  key: string;
  /** Under the chart. */
  label: string;
  /** The whole date, for the pointer. */
  full: string;
  value: number;
}

/** Round numbers from 0 to at least `most`, two or three steps. */
export function scaleOf(most: number, whole: boolean): number[] {
  const rough = Math.max(most, whole ? 1 : 0) / 3 || 1;
  const size = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough - 1e-9)!;
  if (whole) step = Math.max(1, Math.ceil(step));
  const ticks = [0];
  while (ticks.at(-1)! < most - 1e-9 || ticks.length < 2) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

/** A number over time: columns, or a line with or without the area under it. */
export function OverTime({ points, chart, write, whole, title }: Readonly<{ points: Point[]; chart: 'columns' | 'line' | 'area'; write: (value: number) => string; whole: boolean; title: string }>) {
  const ticks = scaleOf(Math.max(0, ...points.map((p) => p.value)), whole);
  const top = ticks.at(-1)!;
  const heightOf = (value: number) => (Math.max(value, 0) / top) * 100;
  const every = Math.ceil(points.length / 7);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${((i + 0.5) / points.length) * 100} ${100 - heightOf(p.value)}`).join('');
  const edge = 50 / points.length;
  return (
    <>
      <div className="ch-time" aria-hidden="true">
        <div className="ch-time__scale">{ticks.map((t) => <span key={t} style={{ bottom: `${heightOf(t)}%` }}>{formatCompact(t)}</span>)}</div>
        <div className="ch-time__plot">
          {ticks.map((t) => <span key={t} className="ch-time__line" style={{ bottom: `${heightOf(t)}%` }} />)}
          {chart !== 'columns' && (
            <svg className="ch-time__path" viewBox="0 0 100 100" preserveAspectRatio="none">
              {chart === 'area' && <path className="ch-area" d={`${path}L${100 - edge} 100L${edge} 100Z`} />}
              <path className="ch-line" d={path} />
            </svg>
          )}
          {points.map((p, i) => (
            <div key={p.key} className="ch-time__point">
              {chart === 'columns'
                ? <span className="ch-time__bar" style={{ height: `${heightOf(p.value)}%` }} />
                : <span className={i === points.length - 1 ? 'ch-dot is-last' : 'ch-dot'} style={{ bottom: `${heightOf(p.value)}%` }} />}
              <span className={`ch-tip${i < points.length / 4 ? ' ch-tip--start' : i >= (points.length * 3) / 4 ? ' ch-tip--end' : ''}`}><strong>{write(p.value)}</strong>{p.full}</span>
              {(points.length - 1 - i) % every === 0 && <span className={`ch-time__label${points.length > 4 && ((points.length - 1 - i) / every) % 2 ? ' ch-time__label--between' : ''}`}>{p.label}</span>}
            </div>
          ))}
        </div>
      </div>
      <table className="dt-sr-only">
        <caption>{TEXT.home.asTable(title)}</caption>
        <thead><tr><th scope="col">{TEXT.home.period}</th><th scope="col">{TEXT.home.value}</th></tr></thead>
        <tbody>{points.map((p) => <tr key={p.key}><th scope="row">{p.full}</th><td>{write(p.value)}</td></tr>)}</tbody>
      </table>
    </>
  );
}
