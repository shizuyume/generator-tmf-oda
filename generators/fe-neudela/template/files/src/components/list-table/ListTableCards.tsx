import type { ReactNode } from 'react';
import { TEXT } from '../../text';
import { OpenLink } from '../OpenLink';
import ListTableRowMenu from './ListTableRowMenu';
import type { ListTableCard, ListTableRowAction } from './types';

export interface CardsProps<T> {
  rows: T[];
  getKey: (row: T) => string;
  renderCard: (row: T) => ListTableCard;
  actionsOf: (row: T) => ListTableRowAction<T>[];
  rowLabel: (row: T) => string;
  onRowClick?: (row: T) => void;
  rowHref?: (row: T) => string | undefined;
  ariaLabel: string;
}

const Field = ({ label, children }: Readonly<{ label: string; children: ReactNode }>) => (
  <div className="lt-tile__field">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

// The rows as cards side by side (ListTable view="cards"): for a few records that are easier told
// apart by what they are than by their columns. The title opens the record, and so does the card
// around it; the row menu stays on top. `stacked`: under each other, in a column of a board.
export default function ListTableCards<T>({ rows, getKey, renderCard, actionsOf, rowLabel, onRowClick, rowHref, ariaLabel, stacked = false }: Readonly<CardsProps<T> & { stacked?: boolean }>) {
  return (
    <ul className={stacked ? 'lt-tiles lt-tiles--stacked' : 'lt-tiles'} aria-label={ariaLabel}>
      {rows.map((row) => {
        const card = renderCard(row);
        const rowActions = actionsOf(row);
        return (
          <li key={getKey(row)} className="lt-tile">
            <div className="lt-tile__head">
              <h3 className="lt-tile__title">
                {onRowClick ? <OpenLink href={rowHref?.(row)} onOpen={() => onRowClick(row)}>{card.title}</OpenLink> : card.title}
              </h3>
              {card.badge}
              {rowActions.length > 0 && <ListTableRowMenu row={row} actions={rowActions} label={TEXT.list.actionsFor(rowLabel(row))} />}
            </div>
            <dl className="lt-tile__fields">
              {card.fields.map((f) => <Field key={f.key} label={f.label}>{f.value}</Field>)}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
