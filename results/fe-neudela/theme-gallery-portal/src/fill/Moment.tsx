import { formatDateTime } from '../components/list-table/format';
import { momentSaid } from './when';
import './fill.css';

/** A point in time: on screen the way people say it, on paper with its date, because that is read on another day. */
export default function Moment({ at, said = (when) => when }: Readonly<{ at: string; /** The words around it. */ said?: (when: string) => string }>) {
  return (
    <>
      <span className="fi-now">{said(momentSaid(at))}</span>
      <span className="fi-date">{said(formatDateTime(at))}</span>
    </>
  );
}
