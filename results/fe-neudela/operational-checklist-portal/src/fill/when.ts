import { dayOf } from '../components/form/moments';
import { LOCALE, formatTime } from '../components/list-table/format';
import { WORDS } from './text';

// Points in time the way people say them: "today 17:00", "Monday, 28 Dec 09:00", "2 days late".

const NEAR = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'short' });
const FAR = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });

const MINUTE = 60_000;
const UNITS: ['day' | 'hour' | 'minute', number][] = [['day', 24 * 60 * MINUTE], ['hour', 60 * MINUTE], ['minute', MINUTE]];

const daysFrom = (now: Date, days: number) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));

/** Is it today? */
export const isToday = (iso: string, now = new Date()) => dayOf(new Date(iso)) === dayOf(now);

export function momentSaid(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const day = dayOf(at);
  const known = [[0, WORDS.when.today], [1, WORDS.when.tomorrow], [-1, WORDS.when.yesterday]].find(([n]) => daysFrom(now, n as number) === day);
  const said = known ? known[1] as string : (at.getFullYear() === now.getFullYear() ? NEAR : FAR).format(at);
  return `${said} ${formatTime(at)}`;
}

/** "2 days": how long ago something was, in the largest unit that fits. */
function sinceSaid(iso: string, now: Date): string {
  const gone = Math.max(now.getTime() - Date.parse(iso), MINUTE);
  const [unit, size] = UNITS.find(([, ms]) => gone >= ms)!;
  return new Intl.NumberFormat(LOCALE, { style: 'unit', unit, unitDisplay: 'long' }).format(Math.floor(gone / size));
}

export const isPast = (iso: string | null | undefined, now = new Date()): iso is string => !!iso && Date.parse(iso) <= now.getTime();

/** Until when: "today 17:00", or "2 days late" once that has passed. */
export const dueSaid = (iso: string, now = new Date()) => (isPast(iso, now) ? WORDS.when.late(sinceSaid(iso, now)) : momentSaid(iso, now));
