import { CalendarClock, ChevronRight, KeyRound } from 'lucide-react';
import { Link } from 'react-router';
import { PAGES } from '../app/pages';
import { formatDateTime } from '../components/list-table/format';
import { toAddress } from '../resource/address';
import { dayText } from '../resource/summarize';
import type { WaitingReview, itemsPage } from './waiting';
import { WORDS } from './text';

const T = WORDS.waiting;
const isDay = (text: string) => /^\d{4}-\d\d-\d\d$/.test(text);

/** Among the work on the start page: the access reviews in which this user still has to decide something. */
export default function ReviewsWaiting({ items, reviews }: Readonly<{ items: NonNullable<ReturnType<typeof itemsPage>>; reviews: WaitingReview[] }>) {
  if (reviews.length === 0) return null;
  const { page, tab } = items.review!.period;
  return (
    <section className="fi-group" aria-labelledby="ac-waiting">
      <h2 id="ac-waiting">{T.title}<span className="fi-group__count" aria-hidden="true">{reviews.length}</span><span className="dt-sr-only">{T.count(reviews.length)}</span></h2>
      <ul>
        {reviews.map(({ id, name, due, left }) => (
          <li key={id}>
            <Link className="fi-task" to={`${PAGES[page].path}${toAddress({ id, tab, list: {} })}`} state={{ back: true }}>
              <span className="fi-task__main">
                <strong>{name}</strong>
                <span className="fi-task__facts">
                  <span><KeyRound size={16} aria-hidden="true" />{T.left(left)}</span>
                  {due && <span><CalendarClock size={16} aria-hidden="true" />{T.due(isDay(due) ? dayText(due) : formatDateTime(due))}</span>}
                </span>
              </span>
              <ChevronRight size={20} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
