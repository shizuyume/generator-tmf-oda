import { NeuronAlert } from 'neudela';
import type { MatrixRow } from '../access/matrix';
import { WORDS, listed } from './text';

/** What the service says a right is odd without: a column or the action of a button, and the features of which one has to be readable. */
type Row = MatrixRow & { needs?: { for: string; any: string[] }[] };

/** The rights in these rows that are of little use together, in sentences. */
export function oddIn(rows: Row[]): string[] {
  const T = WORDS.odd;
  return [...new Set(rows.flatMap((row) => (row.needs ?? []).flatMap(({ for: what, any }) => {
    const button = row.buttons.find((b) => b.action === what);
    const others = rows.filter((r) => any.includes(r.feature));
    if (!(button ? button.allowed : row.rights[what]) || !others.length || others.some((r) => r.rights.read)) return [];
    const names = listed(others.map((r) => r.name), 'disjunction');
    return [button ? T.button(button.label, names) : T.column(T.can[what] ?? what, row.name, names)];
  })))];
}

/** Said while the boxes are ticked: whoever sets the rights may mean it, so nothing is refused. */
export default function OddRights({ rows }: Readonly<{ rows: MatrixRow[] }>) {
  const odd = oddIn(rows);
  return (
    <div role="status" hidden={!odd.length}>
      {odd.length > 0 && <NeuronAlert variant="warning" size="sm" title={WORDS.odd.title} description={odd.length === 1 ? odd[0] : <ul className="po-odd">{odd.map((o) => <li key={o}>{o}</li>)}</ul>} />}
    </div>
  );
}
