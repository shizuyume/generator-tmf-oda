import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { Arrangement } from './arrange';

// How the picture of a flow is looked at: how large it is, which part of it, and which card the keyboard is at. It
// scrolls like any other page; pulling the ground with a mouse, two fingers and Ctrl with the wheel do so as well.

const [SMALLEST, LARGEST] = [0.4, 1.5];
const between = (n: number) => Math.max(SMALLEST, Math.min(LARGEST, Math.round(n * 100) / 100));
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface View {
  box: RefObject<HTMLDivElement | null>;
  zoom: number;
  zoomBy: (by: number) => void;
  /** All of it in sight, as far as it can still be read. */
  fit: () => void;
  /** A card in sight; `middle` = in the middle of what is seen. */
  show: (id: string, middle?: boolean) => void;
}

export function useView({ width, height, whole, covered = 0 }: { width: number; height: number; /** It opens with all of it in sight, and not at its beginning. */ whole?: boolean; /** So much of the right side lies under a panel. */ covered?: number }): View {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  /** The point that stays where it is while the size changes. */
  const still = useRef<{ x: number; y: number; at: [number, number] } | null>(null);

  const change = useCallback((to: number | ((now: number) => number), at?: [number, number]) => {
    setZoom((now) => {
      const next = between(typeof to === 'function' ? to(now) : to);
      const v = box.current;
      if (v && next !== now) {
        const [px, py] = at ?? [v.clientWidth / 2, v.clientHeight / 2];
        still.current = { x: (v.scrollLeft + px) / now, y: (v.scrollTop + py) / now, at: [px, py] };
      }
      return next;
    });
  }, []);
  useLayoutEffect(() => {
    const [v, s] = [box.current, still.current];
    if (!v || !s) return;
    v.scrollTo(s.x * zoom - s.at[0], s.y * zoom - s.at[1]);
    still.current = null;
  }, [zoom]);

  const sized = useRef({ width, height, covered });
  sized.current = { width, height, covered };
  const fitted = useCallback((least: number, all: boolean) => {
    const v = box.current;
    if (!v) return 1;
    const { width: w, height: h, covered: c } = sized.current;
    return Math.max(least, Math.min(1, (v.clientWidth - c) / w, all ? v.clientHeight / h : 1));
  }, []);
  const fit = useCallback(() => change(fitted(SMALLEST, true)), [change, fitted]);
  // before anything is seen: small enough for what goes on side by side, and never so small that it cannot be read
  useLayoutEffect(() => { setZoom(between(fitted(0.75, !!whole))); }, [fitted, whole]);

  useEffect(() => {
    const v = box.current;
    if (!v) return undefined;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = v.getBoundingClientRect();
      change((now) => now * Math.exp(-e.deltaY / 300), [e.clientX - r.left, e.clientY - r.top]);
    };
    // two fingers: how far apart they are
    const fingers = new Map<number, PointerEvent>();
    let [apart, from] = [0, 1];
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      fingers.set(e.pointerId, e);
      if (fingers.size === 2) { apart = spread(); setZoom((now) => { from = now; return now; }); }
    };
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, e);
      if (fingers.size !== 2 || !apart) return;
      const [a, b] = [...fingers.values()];
      const r = v.getBoundingClientRect();
      change(from * (spread() / apart), [(a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top]);
    };
    const up = (e: PointerEvent) => { fingers.delete(e.pointerId); };
    v.addEventListener('wheel', wheel, { passive: false });
    v.addEventListener('pointerdown', down);
    v.addEventListener('pointermove', move);
    for (const name of ['pointerup', 'pointercancel', 'pointerleave'] as const) v.addEventListener(name, up);
    return () => {
      v.removeEventListener('wheel', wheel);
      v.removeEventListener('pointerdown', down);
      v.removeEventListener('pointermove', move);
      for (const name of ['pointerup', 'pointercancel', 'pointerleave'] as const) v.removeEventListener(name, up);
    };
  }, [change]);

  const show = useCallback((id: string, middle = false) => {
    const v = box.current;
    const card = v?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    if (!v || !card) return;
    const [c, r] = [card.getBoundingClientRect(), v.getBoundingClientRect()];
    const right = r.right - sized.current.covered;
    const near = 24;
    const [w, h] = [right - r.left, r.height];
    const x = middle ? c.left - r.left - (w - c.width) / 2 : c.left < r.left + near ? c.left - r.left - near : c.right > right - near ? c.right - right + near : 0;
    const y = middle ? c.top - r.top - (h - c.height) / 2 : c.top < r.top + near ? c.top - r.top - near : c.bottom > r.bottom - near ? c.bottom - r.bottom + near + 40 : 0;
    if (x || y) v.scrollBy({ left: x, top: y, behavior: calm() ? 'auto' : 'smooth' });
  }, []);

  return { box, zoom, zoomBy: (by) => change((now) => now + by), fit, show };
}

/** The next card for an arrow key: down along the way, right into a branch, up and left to where it came from. */
export function beside(p: Arrangement, id: string, key: string): string | undefined {
  const ways = p.ways.get(id) ?? [];
  const step = (to: string | null | undefined) => (to && p.places.get(to)?.kind === 'step' ? to : undefined);
  const join = p.trunks.find((t) => t.joins.includes(id))?.to;
  switch (key) {
    case 'ArrowDown': return step(ways.find((w) => w.main)?.to) ?? step(join);
    case 'ArrowRight': return ways.filter((w) => !w.main).map((w) => step(w.to)).find(Boolean);
    case 'ArrowUp': case 'ArrowLeft': return step(p.owner.get(id));
    default: return undefined;
  }
}
/** Whether a key goes from card to card. */
export const goes = (e: KeyboardEvent) => !e.altKey && !e.ctrlKey && !e.metaKey && ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key);

/** What moved glides to its new place, and what is new appears; not for whoever wants less movement. */
export function useGlide(box: RefObject<HTMLElement | null>, p: Arrangement) {
  const before = useRef<Arrangement | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = p;
    if (!was || was === p || calm() || !box.current) return;
    for (const card of box.current.querySelectorAll<HTMLElement>('[data-id]')) {
      const [a, b] = [was.places.get(card.dataset.id!), p.places.get(card.dataset.id!)];
      if (!b) continue;
      if (a && (a.x !== b.x || a.y !== b.y)) card.animate([{ translate: `${a.x - b.x}px ${a.y - b.y}px` }, { translate: '0 0' }], { duration: 220, easing: 'ease' });
      else if (!a) card.animate([{ opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1 }], { duration: 220 });
    }
  }, [box, p]);
}
