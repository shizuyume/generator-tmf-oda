import type { KeyboardEvent, MouseEvent } from 'react';

// NEUDELA GAPS: in the calendar of NeuronDatePicker the keyboard only has Tab, day by day, and no way out;
// a date can only be taken away with the mouse; and the calendar always opens downwards, where it makes
// the page longer. Put on the element around the picker, this gives it what people expect of a date
// field: the arrow keys (a day, a week), Page Up and Page Down (a month), Escape, Delete on the closed
// field, and a calendar that opens to where there is room.

const DAYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const MONTHS: Record<string, number> = { PageUp: -1, PageDown: 1 };
const DAY = '.neuron-datepicker-day';

const triggerIn = (box: HTMLElement) => box.querySelector<HTMLElement>('button[aria-haspopup]')!;
const calendarIn = (box: HTMLElement) => box.querySelector<HTMLElement>('.neuron-datepicker-dropdown');

/** Focuses a day of the month that is open: this one, else the chosen one, else today. */
function focusDay(box: HTMLElement, day?: Date): boolean {
  const days = [...box.querySelectorAll<HTMLElement>(`${DAY}:not(${DAY}--muted)`)];
  const found = day
    ? days.find((d) => d.getAttribute('aria-label') === day.toDateString())
    : days.find((d) => d.matches(`${DAY}--selected, ${DAY}--range-start`)) ?? days.find((d) => d.matches(`${DAY}--today`)) ?? days[0];
  found?.focus();
  return !!found;
}

function goTo(box: HTMLElement, from: HTMLElement, key: string) {
  const start = new Date(from.getAttribute('aria-label')!);
  const { [key]: months } = MONTHS;
  const day = months
    // the last day of a shorter month stands in for the 31st
    ? new Date(start.getFullYear(), start.getMonth() + months, Math.min(start.getDate(), new Date(start.getFullYear(), start.getMonth() + months + 1, 0).getDate()))
    : new Date(start.getFullYear(), start.getMonth(), start.getDate() + DAYS[key]);
  if (focusDay(box, day)) return;
  const [back, on] = box.querySelectorAll<HTMLElement>('.neuron-datepicker-nav-btn');
  (day < start ? back : on).click();
  requestAnimationFrame(() => focusDay(box, day));
}

/** Opens upwards when there is only room for it above the field. */
function placeCalendar(box: HTMLElement) {
  const calendar = calendarIn(box);
  if (!calendar) return;
  delete box.dataset.calendar;
  const frame = box.closest('.neuron-modal__body')?.getBoundingClientRect() ?? { top: 60, bottom: window.innerHeight };
  const bar = box.closest('.fl-page')?.querySelector<HTMLElement>('.fl-bar')?.offsetHeight ?? 0;
  const [field, needed] = [box.getBoundingClientRect(), calendar.offsetHeight + 12];
  if (frame.bottom - bar - field.bottom < needed && field.top - frame.top >= needed) box.dataset.calendar = 'up';
}

/** For the element around a NeuronDatePicker: `<div {...calendarKeys}>`. */
export const calendarKeys = {
  onClick: ({ currentTarget: box }: MouseEvent<HTMLElement>) => { requestAnimationFrame(() => placeCalendar(box)); },
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
    const box = e.currentTarget;
    const [trigger, target, open] = [triggerIn(box), e.target as HTMLElement, !!calendarIn(box)];
    if (open && e.key === 'Escape') {
      trigger.click();
      trigger.focus();
    } else if (open && target.matches(DAY) && (e.key in DAYS || e.key in MONTHS)) {
      goTo(box, target, e.key);
    } else if (!open && target === trigger && ['Enter', ' ', 'ArrowDown'].includes(e.key)) {
      trigger.click();
      requestAnimationFrame(() => focusDay(box));
    } else if (target === trigger && ['Delete', 'Backspace'].includes(e.key)) {
      trigger.querySelector<HTMLElement>('.neuron-datepicker-trigger-clear')?.click();
    } else return;
    e.preventDefault(); // also tells a dialog around it that this Escape was not for it
  },
};
