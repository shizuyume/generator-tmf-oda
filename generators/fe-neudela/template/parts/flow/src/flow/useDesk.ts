import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { stepOf } from './kinds';
import { START } from './types';
import type { FlowDocument } from './types';
import { SCREEN } from './words';

// The flow on the desk: what it is now, and what it was before. How it is only shown (`view`) is no step that can be
// taken back.

interface Kept { document: FlowDocument; picked?: string }
/** Steps that can be taken back. */
const MOST = 200;
/** Whoever types on after a shorter pause is still at the same step. */
const PAUSE_MS = 1_000;

export interface How {
  /** What is picked afterwards; null = nothing, absent = what was. */
  picked?: string | null;
  /** Changes of the same name that follow each other closely are one step: the letters of a word. */
  as?: string;
  /** Said to somebody who does not see it. */
  said?: string;
}

export interface Desk {
  document: FlowDocument;
  picked?: string;
  pick: (id: string | undefined) => void;
  change: (next: FlowDocument, how?: How) => void;
  /** Only how it is shown. */
  look: (next: FlowDocument) => void;
  undo?: () => void;
  redo?: () => void;
  say: (words: string) => void;
  said: { text: string; n: number };
}

export function useDesk(start: FlowDocument, first?: string): Desk {
  const [{ past, now, next }, setSteps] = useState<{ past: Kept[]; now: FlowDocument; next: Kept[] }>({ past: [], now: start, next: [] });
  const there = (d: FlowDocument, id: string | undefined) => (id === START || stepOf(d, id) ? id : undefined);
  const [picked, setPicked] = useState<string | undefined>(there(start, first));
  const [said, setSaid] = useState({ text: '', n: 0 });
  const last = useRef({ as: '', at: 0 });

  const say = useCallback((text: string) => setSaid(({ n }) => ({ text, n: n + 1 })), []);
  const change = useCallback((document: FlowDocument, { picked: to, as = '', said: words }: How = {}) => {
    const typing = as !== '' && last.current.as === as && Date.now() - last.current.at < PAUSE_MS;
    last.current = { as, at: Date.now() };
    setSteps((s) => (s.now === document ? s : { past: typing && s.past.length ? s.past : [...s.past.slice(-MOST + 1), { document: s.now, picked }], now: document, next: [] }));
    setPicked((was) => there(document, to === undefined ? was : to ?? undefined));
    if (words) say(words);
  }, [picked, say]);
  const look = useCallback((document: FlowDocument) => setSteps((s) => ({ ...s, now: document })), []);

  const turn = (back: boolean) => {
    const to = back ? past.at(-1) : next[0];
    if (!to) return;
    const here = { document: now, picked };
    last.current = { as: '', at: 0 };
    // how it is shown stays as it is now
    const document = now.view ? { ...to.document, view: now.view } : to.document;
    setSteps(back ? { past: past.slice(0, -1), now: document, next: [here, ...next] } : { past: [...past, here], now: document, next: next.slice(1) });
    setPicked(there(document, to.picked) ?? there(document, picked));
    say(back ? SCREEN.undone : SCREEN.redone);
  };

  return { document: now, picked, pick: setPicked, change, look, undo: past.length ? () => turn(true) : undefined, redo: next.length ? () => turn(false) : undefined, say, said };
}

/** Ctrl+Z and Ctrl+Y, wherever the focus is; not while something is asked. */
export function useStepKeys(root: RefObject<HTMLElement | null>, { undo, redo }: Pick<Desk, 'undo' | 'redo'>, on: boolean) {
  const now = useRef({ undo, redo });
  now.current = { undo, redo };
  useEffect(() => {
    if (!on) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y') || !root.current || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault(); // a field would only take back its own letters
      (key === 'y' || e.shiftKey ? now.current.redo : now.current.undo)?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [root, on]);
}

/**
 * How wide something is: what is next to each other goes by the page, not by the window. The element may change
 * (building, trying and the changes of a flow are pages in the same place), so it is looked for after every render.
 */
export function useWidth(box: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth));
  const watched = useRef<{ el: HTMLElement; watch: ResizeObserver } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (el === (watched.current?.el ?? null)) return;
    watched.current?.watch.disconnect();
    watched.current = null;
    if (!el) return;
    setWidth(el.clientWidth);
    // one that has left the page measures nothing: it is not the page that has become narrow
    const watch = new ResizeObserver(([entry]) => { if (entry.target.isConnected) setWidth(entry.contentRect.width); });
    watch.observe(el);
    watched.current = { el, watch };
  });
  useEffect(() => () => { watched.current?.watch.disconnect(); watched.current = null; }, []);
  return width;
}

/** As high as there is room below what is above it: the page is not scrolled, only what is in it. */
export function useRoom(box: RefObject<HTMLElement | null>) {
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const dock = document.querySelector<HTMLElement>('.lab-shell--nav-dock .lab-sidebar')?.offsetHeight ?? 0;
    el.style.setProperty('--fw-room', `${Math.max(460, window.innerHeight - top - dock)}px`);
  }, [box]);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { watch.disconnect(); window.removeEventListener('resize', measure); };
  }, [measure]);
  // another element in the same place has its room too
  const measured = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (box.current === measured.current) return;
    measured.current = box.current;
    measure();
  });
}

/** What was chosen last for all flows: the picture or the list. */
export function useShown(narrow: boolean): ['picture' | 'list', (to: 'picture' | 'list') => void] {
  const KEY = 'flow:shown';
  const [chosen, setChosen] = useState<string | null>(() => { try { return localStorage.getItem(KEY); } catch { return null; } });
  const choose = (to: 'picture' | 'list') => {
    setChosen(to);
    try { localStorage.setItem(KEY, to); } catch { /* only for now */ }
  };
  return [chosen === 'picture' || chosen === 'list' ? chosen : narrow ? 'list' : 'picture', choose];
}
