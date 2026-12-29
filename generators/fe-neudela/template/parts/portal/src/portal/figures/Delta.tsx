import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { LOCALE } from '../../components/list-table/format';
import { WORDS } from '../text';

const PERCENT = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 0 });

/** How a figure compares with the same time before: an arrow, a percentage and the words for it, never a colour alone. */
export function Delta({ now, before, better = 'up', days }: Readonly<{ now: number; before: number; better?: 'up' | 'down' | 'none'; days: number }>) {
  const T = WORDS.figures;
  const change = before ? (now - before) / Math.abs(before) : now ? null : 0;
  const rounded = change === null ? null : Math.round(change * 100);
  const direction = rounded === null || rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'same';
  const tone = direction === 'same' || better === 'none' ? 'neutral' : direction === better ? 'good' : 'bad';
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const share = rounded === null ? '' : PERCENT.format(Math.abs(rounded) / 100);
  const said = rounded === null ? T.fresh : direction === 'up' ? T.more(share) : direction === 'down' ? T.less(share) : T.same;
  return (
    <span className={`fg-delta fg-delta--${tone}`}>
      <Icon size={14} aria-hidden="true" />
      <span>{said}</span>
      <span className="fg-delta__than">{rounded === null ? T.last(days) : direction === 'same' ? '' : T.compared(days)}</span>
    </span>
  );
}
