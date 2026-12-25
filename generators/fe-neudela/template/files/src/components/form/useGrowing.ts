import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

const MOTION = { duration: 180, easing: 'ease-out' };

/**
 * A dialog as large as what is in it. It grows when there is more, and never gets smaller while it is
 * open, so the buttons do not move away from under the pointer. Once the window has no more room its
 * middle scrolls (`data-scrolls`); until then calendars and lists may hang over its edge.
 */
export function useGrowing(content: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    if (!on) return undefined;
    const form = content.current!;
    const dialog = form.closest<HTMLElement>('.fm-dialog')!;
    const body = form.parentElement!;
    let tallest = 0;
    let shown = { width: 0, height: 0, view: '' };
    let growing: Animation | undefined;

    const fit = () => {
      if (growing?.playState === 'running') return; // looks again when it is done
      dialog.style.removeProperty('--fm-tallest');
      tallest = Math.max(tallest, dialog.offsetHeight);
      dialog.style.setProperty('--fm-tallest', `${tallest}px`);
      const { paddingTop, paddingBottom } = getComputedStyle(body);
      dialog.toggleAttribute('data-scrolls', form.offsetHeight > body.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) + 1);

      const now = { width: dialog.offsetWidth, height: dialog.offsetHeight, view: `${window.innerWidth} ${window.innerHeight}` };
      const [from, to] = [shown, now].map(({ width, height }) => ({ maxWidth: `${width}px`, height: `${height}px` }));
      // another window size is no growth
      const grew = shown.view === now.view && (now.width > shown.width || now.height > shown.height);
      shown = now;
      if (!grew || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      dialog.dataset.growing = '';
      growing = dialog.animate([from, to], MOTION);
      growing.onfinish = () => {
        delete dialog.dataset.growing;
        fit();
      };
    };
    const watch = new ResizeObserver(fit);
    watch.observe(form);
    window.addEventListener('resize', fit); // there may be less room now, or more
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [content, on]);
}
