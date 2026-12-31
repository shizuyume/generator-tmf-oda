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
  const page = field.closest('.fl-page');
  const bar = barOf(field);
  // the head of work that is filled in: above the questions on a phone, beside them on a wide screen
  const head = page?.querySelector('.fi-side')?.getBoundingClientRect();
  return {
    top: Math.max(60, head && head.right > field.getBoundingClientRect().left ? head.bottom : 0),
    bottom: window.innerHeight - (bar ? bar.offsetHeight + (parseFloat(getComputedStyle(bar).bottom) || 0) : 0),
  };
}

const barOf = (field: Element) => field.closest('.fl-page')?.querySelector<HTMLElement>('.fl-bar');

/** The bar lies on the end of the page: what opens in the last fields can only come out from behind it when the page
    is longer. The style sheet (`data-room`) takes that away again as soon as nothing is open. */
function makeRoom(field: Element, needed: number) {
  const bar = barOf(field);
  const home = bar?.parentElement;
  if (!home) return;
  const short = field.getBoundingClientRect().bottom + needed + bar.offsetHeight - home.getBoundingClientRect().bottom;
  if (short <= 0) return;
  home.style.setProperty('--lab-room', `${Math.ceil(home.offsetHeight + short)}px`);
  home.dataset.room = '';
}

/** `box` = what is around the field and its popover; the style sheet turns a popover of `data-popover="up"` around. */
export function placePopover(box: HTMLElement, field: Element, popover: HTMLElement) {
  delete box.dataset.popover;
  delete barOf(field)?.parentElement?.dataset.room;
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
    makeRoom(field, needed);
    (field.closest('.neuron-modal__body') ?? window).scrollBy({ top: Math.min(needed - (frame.bottom - bottom), top - frame.top) });
  }
}
