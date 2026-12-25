// Where the calendar or the list of a field opens: below the field, or above it where there is only room
// for it there.

const HANGING = '.fm-dialog--fit:not([data-scrolls])';

/** A dialog that is as large as its form has nothing to scroll: what opens in it may hang over its edge. */
export const hangs = (field: Element) => !!field.closest(HANGING);

/** The part of the window that is there for it: what scrolls around the field, else all between the bars. */
function frameOf(field: Element): { top: number; bottom: number } {
  if (hangs(field)) return { top: 0, bottom: window.innerHeight };
  const dialog = field.closest('.neuron-modal__body');
  if (dialog) return dialog.getBoundingClientRect();
  const bar = field.closest('.fl-page')?.querySelector<HTMLElement>('.fl-bar')?.offsetHeight ?? 0;
  return { top: 60, bottom: window.innerHeight - bar };
}

/** `box` = what is around the field and its popover; the style sheet turns a popover of `data-popover="up"` around. */
export function placePopover(box: HTMLElement, field: Element, popover: HTMLElement) {
  delete box.dataset.popover;
  const frame = frameOf(field);
  const [{ top, bottom }, needed] = [field.getBoundingClientRect(), popover.offsetHeight + 12];
  if (frame.bottom - bottom >= needed) return;
  if (top - frame.top >= needed) box.dataset.popover = 'up';
  else if (hangs(field)) {
    // a low window: then the dialog does scroll
    field.closest<HTMLElement>(HANGING)!.dataset.scrolls = '';
    popover.scrollIntoView({ block: 'nearest' });
  } else {
    // no room on either side, as for a calendar on a phone: it comes out from behind the bar, as far as the field stays in sight
    (field.closest('.neuron-modal__body') ?? window).scrollBy({ top: Math.min(needed - (frame.bottom - bottom), top - frame.top) });
  }
}
