import { useEffect } from 'react';
import type { RefObject } from 'react';

/**
 * Keeps the item of `current` in sight in a row that is wider than the screen (the menu and the tabs
 * on a phone). Only the row moves, never the page.
 */
export function useCentered(row: RefObject<HTMLElement | null>, item: string, current: unknown) {
  useEffect(() => {
    const [box, target] = [row.current!, row.current!.querySelector<HTMLElement>(item)];
    if (!target || box.scrollWidth <= box.clientWidth) return;
    const left = box.scrollLeft + target.getBoundingClientRect().left - box.getBoundingClientRect().left;
    box.scrollTo({ left: left - (box.clientWidth - target.offsetWidth) / 2 });
  }, [row, item, current]);
}
