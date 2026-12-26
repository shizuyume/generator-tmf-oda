import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Position, Spot } from './definition';
import { keyOf } from './desk';
import type { Desk } from './desk';

// Dragging by a grip, with a mouse, a pen or a finger. (What browsers have for it does nothing on a tablet.) It
// says between which rows something was let go; the same can be done with the keys.

/** Near the edge of what scrolls, it scrolls. */
const EDGE = 72;
const FASTEST = 14;

function scrollerOf(pane: HTMLElement): Element {
  let box: HTMLElement | null = pane;
  while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
  return box ?? document.scrollingElement!;
}

/** `rows` = what it can be put between, `row` = its own. `drop` gets how many of the rows are above it, itself not counted. */
export function startDrag(down: ReactPointerEvent<HTMLElement>, { pane, row, rows, drop }: { pane: HTMLElement; row: HTMLElement; rows: HTMLElement[]; drop: (above: number) => void }) {
  if (down.button !== 0) return;
  const grip = down.currentTarget;
  const others = rows.filter((r) => r !== row);
  const line = pane.appendChild(Object.assign(document.createElement('div'), { className: 'bd-line' }));
  const scroller = scrollerOf(pane);
  let y = down.clientY;
  let above = -1;

  const look = () => {
    above = others.filter((r) => { const { top, height } = r.getBoundingClientRect(); return top + height / 2 < y; }).length;
    const [before, after] = [others[above - 1], others[above]];
    const at = after ? after.getBoundingClientRect().top : before?.getBoundingClientRect().bottom ?? 0;
    line.style.top = `${at - pane.getBoundingClientRect().top + pane.scrollTop - 1}px`;
  };
  const roll = () => {
    const page = scroller === document.scrollingElement;
    const { top, bottom } = page ? { top: 60, bottom: window.innerHeight } : scroller.getBoundingClientRect();
    const out = y < top + EDGE ? y - top - EDGE : Math.max(0, y - bottom + EDGE);
    if (out) {
      scroller.scrollBy(0, Math.max(-FASTEST, Math.min(FASTEST, out / 4)));
      look();
    }
    frame = requestAnimationFrame(roll);
  };
  const move = (e: PointerEvent) => { y = e.clientY; look(); };
  const end = (e: Event) => {
    cancelAnimationFrame(frame);
    line.remove();
    delete row.dataset.dragging;
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', end);
    grip.removeEventListener('pointercancel', end);
    document.removeEventListener('keydown', escape, true);
    if (e.type === 'pointerup' && Math.abs(y - down.clientY) > 4) drop(above); // less is a click
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    end(e);
  };

  grip.setPointerCapture(down.pointerId);
  row.dataset.dragging = '';
  look();
  let frame = requestAnimationFrame(roll);
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  document.addEventListener('keydown', escape, true);
}

/** The place between two rows, given what is above it. */
function positionAfter(above: Spot[], sections: string[]): Position {
  const at = above.map((r) => r.kind).lastIndexOf('section');
  // nothing goes above the first section
  return at < 0 ? { section: sections[0], index: 0 } : { section: above[at].code, index: above.length - at - 1 };
}

/** What happens when something is dragged by its grip within a pane whose rows are marked with `data-drop`. */
export function dragRow(desk: Desk, spot: Spot, e: ReactPointerEvent<HTMLElement>) {
  const pane = e.currentTarget.closest<HTMLElement>('[data-pane]')!;
  const rows = [...pane.querySelectorAll<HTMLElement>(spot.kind === 'section' ? '[data-drop="section"]' : '[data-drop]')];
  const row = rows.find((r) => r.dataset.spot === keyOf(spot))!;
  const spots = rows.filter((r) => r !== row).map((r): Spot => ({ kind: r.dataset.drop as Spot['kind'], code: r.dataset.spot!.slice(r.dataset.drop!.length + 1) }));
  desk.pick(spot, 'same');
  startDrag(e, { pane, row, rows, drop: (above) => desk.move(spot, spot.kind === 'section' ? above : positionAfter(spots.slice(0, above), desk.definition.sections.map((s) => s.code))) });
}
