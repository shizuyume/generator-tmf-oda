import { NeuronButton, NeuronCheckbox } from 'neudela';
import { TEXT } from '../../text';
import { OpenLink } from '../OpenLink';
import ListTableRowMenu from './ListTableRowMenu';
import type { ListTableMobileCard, ListTableRowAction } from './types';

interface Props<T> {
  rows: T[];
  getKey: (row: T) => string;
  renderCard: (row: T) => ListTableMobileCard;
  actionsOf: (row: T) => ListTableRowAction<T>[];
  selectable: boolean;
  /** When set (and not selectable), each card leads with its row number. */
  rowNumberOffset?: number;
  selectedKeys: string[];
  onToggle: (key: string, checked: boolean) => void;
  onRowClick?: (row: T) => void;
  rowHref?: (row: T) => string | undefined;
  ariaLabel: string;
}

// Below 768px the table becomes a card list (as in the design): id + badge, title,
// secondary lines, and the row actions as full-size labelled buttons.
export default function ListTableMobileList<T>({
  rows,
  getKey,
  renderCard,
  actionsOf,
  selectable,
  rowNumberOffset,
  selectedKeys,
  onToggle,
  onRowClick,
  rowHref,
  ariaLabel,
}: Readonly<Props<T>>) {
  // more than a card has room for: the first one as a button, the others behind "⋯", the same in every card
  const roomy = rows.every((row) => actionsOf(row).length <= 3);
  return (
    <ul className="lt-cards" aria-label={ariaLabel}>
      {rows.map((row, index) => {
        const key = getKey(row);
        const card = renderCard(row);
        const all = actionsOf(row);
        const rowActions = roomy ? all : all.slice(0, 1);
        const selected = selectedKeys.includes(key);
        const main = (
          <>
            <span className="lt-card__top">
              {card.id ? <span className="lt-card__id" title={card.id}>{card.id}</span> : <span className="lt-card__title">{card.title}</span>}
              {card.badge}
            </span>
            {card.id && <span className="lt-card__title">{card.title}</span>}
            {card.subtitle && <span className="lt-card__sub">{card.subtitle}</span>}
            {card.meta && <span className="lt-card__meta">{card.meta}</span>}
          </>
        );
        return (
          <li key={key} className={`lt-card${selected ? ' is-selected' : ''}`}>
            {!selectable && rowNumberOffset !== undefined && (
              <span className="lt-card__no">{rowNumberOffset + index + 1}.</span>
            )}
            {selectable && (
              <span className="lt-card__check">
                <NeuronCheckbox
                  checked={selected}
                  onChange={(checked) => onToggle(key, checked)}
                  aria-label={TEXT.list.select(card.title)}
                />
              </span>
            )}
            <div className="lt-card__body">
              {onRowClick
                ? <OpenLink className="lt-card__main" href={rowHref?.(row)} onOpen={() => onRowClick(row)}>{main}</OpenLink>
                : <div className="lt-card__main">{main}</div>}
              {rowActions.length > 0 && (
                <div className="lt-card__actions">
                  {rowActions.map((a) => (
                    <NeuronButton
                      key={a.key}
                      type="button"
                      variant="secondary"
                      leadingIcon={a.icon}
                      className={`lt-card__action lt-card__action--${a.tone ?? 'neutral'}`}
                      aria-label={a.ariaLabel(row)}
                      onClick={() => a.onClick(row)}
                    >
                      {a.label}
                    </NeuronButton>
                  ))}
                  {all.length > rowActions.length && <ListTableRowMenu row={row} actions={all.slice(rowActions.length)} label={TEXT.list.actionsFor(card.title)} />}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
