// Days and hours as a form holds them: `2026-01-31`, `06:00`, `2026-01-31T06:00`. They are those of the
// user's own clock, and texts like these sort by time.

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;

const two = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const hourOf = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
export const momentOf = (d: Date) => `${dayOf(d)}T${hourOf(d)}`;

/** The start of the day; null for a text that is none, `2026-02-30` too. */
export function fromDay(text: string): Date | null {
  const [, y, m, d] = (DAY.exec(text) ?? []).map(Number);
  if (!y) return null;
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

export const isHour = (text: string) => HOUR.test(text);
/** `today` and `todayT17:00` as a layout has them, with the day it is. */
export const onDay = (text: string) => text.replace(/^today/, dayOf(new Date()));

/** The next time it is this late: today, or tomorrow once that has passed. */
export function nextAt(hour: string, now: Date) {
  const today = `${dayOf(now)}T${hour}`;
  return today > momentOf(now) ? today : `${dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))}T${hour}`;
}

/** The point in time; null for a text that is none, or only half of one (`2026-01-31T`). */
export function fromMoment(text: string): Date | null {
  const [day, hour = ''] = text.split('T');
  const date = fromDay(day);
  if (!date || !isHour(hour)) return null;
  const [h, min] = hour.split(':').map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, min);
}
