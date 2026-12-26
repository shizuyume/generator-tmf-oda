import { TEXT } from '../../text';
import StatusBadge from '../StatusBadge';
import ListTableCards from './ListTableCards';
import { formatNumber } from './format';
import type { CardsProps } from './ListTableCards';
import type { ListTableBoardColumns } from './types';

// The rows as a board (ListTable view="board"): a column per status, in the order the API gives them, with
// the cards of the card view. The number above a column counts the cards on this page of the list, like
// everything below the toolbar.
export default function ListTableBoard<T>({ board: { values, of }, renderCard, ...cards }: Readonly<Omit<CardsProps<T>, 'ariaLabel'> & { board: ListTableBoardColumns<T> }>) {
  const others = [...new Set(cards.rows.map(of))].filter((v) => !values.some((o) => o.value === v)).map((value) => ({ value, label: value || TEXT.home.notSet }));
  return (
    <div className="lt-board">
      {[...values, ...others].map(({ value, label }) => {
        const rows = cards.rows.filter((r) => of(r) === value);
        return (
          <section key={value} className="lt-board__column" aria-label={label}>
            <h3 className="lt-board__head"><StatusBadge status={value} label={label} /><span className="lt-board__count">{formatNumber(rows.length)}</span></h3>
            {/* the column says the status already */}
            <ListTableCards {...cards} rows={rows} renderCard={(r) => ({ ...renderCard(r), badge: undefined })} ariaLabel={label} stacked />
          </section>
        );
      })}
    </div>
  );
}
