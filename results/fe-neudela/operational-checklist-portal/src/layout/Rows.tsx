import type { CSSProperties, ReactNode } from 'react';
import { TEXT } from '../text';
import type { ArrangedColumn, ArrangedRow, Spans } from './types';

/** The widths as CSS variables; layout.css takes the one for the width there is. */
export const spanStyle = (spans: Spans) => ({ '--base': spans.base, '--md': spans.md, '--lg': spans.lg }) as CSSProperties;

type Render<T> = (item: T, index: number) => ReactNode;

function Column<T>({ column, render }: Readonly<{ column: ArrangedColumn<T>; render: Render<T> }>) {
  const inside = column.items.map(render);
  if (column.area === 'aside') return <aside className="dt-overview__aside" aria-label={TEXT.record.aside}>{inside}</aside>;
  if (column.area === 'main') return <div className="dt-overview__main">{inside}</div>;
  return <div className={column.sticky ? 'fl-col fl-col--sticky' : 'fl-col'} style={spanStyle(column.spans!)}>{inside}</div>;
}

/** What a page shows, in rows and columns: 12 columns whose widths depend on how wide the page is. */
export function Rows<T>({ rows, render }: Readonly<{ rows: ArrangedRow<T>[]; render: Render<T> }>) {
  return (
    <div className="fl-rows">
      {rows.map((row, i) => {
        // side cards without anything beside them share the whole width
        const look = row.template && (row.columns.some((c) => c.area === 'main') ? row.template : 'aside-only');
        return (
          <div key={row.key ?? i} className={look ? `dt-overview dt-overview--${look}` : 'fl-row'}>
            {row.columns.map((column, j) => <Column key={column.key ?? j} column={column} render={render} />)}
          </div>
        );
      })}
    </div>
  );
}
