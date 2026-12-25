import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { CONTROL } from '../components/form/focusProblem';
import type { Definition, FieldType, FormCondition } from '../fill/engine';
import { addField, addSection, duplicate, fieldsIn, further, isThere, loose, moveField, moveSection, positionOf, remove, sameSpot, without } from './definition';
import type { Position, Spot } from './definition';
import { nameOf } from './sentences';
import type { Part } from './sentences';
import { WORDS } from './text';

// The form on the desk: what it is now, was before and what of it is picked, and what can be done with it. What
// would leave a condition without its question asks first.

interface Step { definition: Definition; spot: Spot | null }
/** Steps that can be taken back. */
const MOST = 200;
/** Whoever types on after a shorter pause is still at the same step. */
const PAUSE_MS = 1_000;

/**
 * Where the keyboard goes on: at the picked thing itself, at the same control of it, or in its settings.
 * `stay` = where it is, unless that is gone.
 */
export type Focus = 'card' | 'same' | 'stay' | 'settings' | { part: Part };

export interface How {
  /** What is picked afterwards; absent = what was. */
  spot?: Spot | null;
  /** Changes of the same name that follow each other closely are one step: the letters of a word. */
  as?: string;
  /** Said to somebody who does not see it. */
  said?: string;
  focus?: Focus;
}

/** Something is about to be removed or moved that conditions depend on. */
export interface Asked { what: 'remove' | 'move'; name: string; lost: FormCondition[]; go: () => void }

export const keyOf = ({ kind, code }: Spot) => `${kind}:${code}`;

export interface Desk {
  definition: Definition;
  picked: Spot | null;
  /** The settings are open, where they lie over the form. */
  open: boolean;
  /** Nothing here can be changed. */
  fixed: boolean;
  pick: (spot: Spot, focus?: Focus) => void;
  close: () => void;
  change: (next: Definition, how?: How) => void;
  /** A question goes to this place, or after what is picked; a section after the one something is picked in. */
  add: (type: FieldType, at?: Position) => void;
  addSection: () => void;
  move: (spot: Spot, to: Position | number) => void;
  /** One further up or down. */
  step: (spot: Spot, by: 1 | -1) => void;
  remove: (spot: Spot) => void;
  /** Part of a question goes, on which conditions may depend; `then` = once it is gone. */
  lose: (after: Definition, name: string, then: () => void) => void;
  duplicate: (spot: Spot) => void;
  /** What was added has its words now. */
  settle: (code: string) => void;
}

export function useDesk({ start, fixed, root, settle }: Readonly<{ start: Definition; fixed: boolean; root: RefObject<HTMLElement | null>; settle: (code: string) => void }>) {
  const [{ past, now, next }, setSteps] = useState<{ past: Step[]; now: Definition; next: Step[] }>({ past: [], now: start, next: [] });
  const [picked, setPicked] = useState<Spot | null>(null);
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [said, setSaid] = useState({ text: '', n: 0 });
  /** What was removed last, while it is easy to get back. */
  const [gone, setGone] = useState<string | null>(null);
  const last = useRef({ as: '', at: 0 });
  /** Where the keyboard goes once what was done is on screen: part of the same change, or an effect of an earlier one would take it. */
  const [wanted, setWanted] = useState<{ focus: Focus; pane: string; part: string } | null>(null);

  const say = useCallback((text: string) => setSaid(({ n }) => ({ text, n: n + 1 })), []);
  const goOn = useCallback((focus: Focus) => {
    const control = document.activeElement?.closest<HTMLElement>('[data-part]');
    const pane = control?.closest<HTMLElement>('[data-pane]')?.dataset.pane ?? 'canvas';
    setWanted({ focus, pane, part: control?.dataset.part ?? 'main' });
  }, []);

  // after a dialog that closes has given the focus back
  useEffect(() => {
    if (!wanted || !picked) return;
    const { focus, pane, part } = wanted;
    if (focus === 'stay' && document.activeElement !== document.body) return;
    const control = (where: string, which: string) => {
      const found = root.current?.querySelector<HTMLElement>(`[data-pane="${where}"] [data-spot="${CSS.escape(keyOf(picked))}"] [data-part="${which}"]`);
      return found?.checkVisibility() ? found : null; // the outline may have closed
    };
    const setting = (which?: string) => root.current?.querySelector<HTMLElement>(`[data-pane="settings"] [data-setting${which ? `="${which}"` : ''}]`);
    const itself = control(pane, 'main') ?? control('canvas', 'main');
    const target = focus === 'card' ? itself
      : focus === 'same' || focus === 'stay' ? control(pane, part) ?? itself
        : setting(focus === 'settings' ? 'name' : focus.part) ?? setting() ?? itself;
    const field = target?.matches(CONTROL) ? target : target?.querySelector<HTMLElement>(CONTROL);
    field?.focus({ preventScroll: focus === 'card' || focus === 'same' });
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.select();
    // what is picked belongs to the same change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  const pick = useCallback((spot: Spot, focus?: Focus) => {
    if (focus) goOn(focus);
    setPicked((before) => (sameSpot(before, spot) ? before : spot));
    if (focus !== 'same') setOpen(true); // the arrow keys only go past
  }, [goOn]);

  const change = useCallback((definition: Definition, { spot, as = '', said: words, focus }: How = {}) => {
    const typing = as !== '' && last.current.as === as && Date.now() - last.current.at < PAUSE_MS;
    last.current = { as, at: Date.now() };
    if (focus) goOn(focus);
    setSteps((s) => ({ past: typing ? s.past : [...s.past.slice(-MOST), { definition: s.now, spot: picked }], now: definition, next: [] }));
    if (spot !== undefined) setPicked(spot);
    if (focus === 'settings') setOpen(true);
    setGone(null);
    if (words) say(words);
  }, [picked, say, goOn]);

  /** One back, or one forward again. */
  const turn = useCallback((back: boolean) => {
    const to = back ? past.at(-1) : next[0];
    if (!to) return;
    const here = { definition: now, spot: picked };
    last.current = { as: '', at: 0 };
    // from the form to what came back; whoever is at a button or in a field stays there
    goOn(document.activeElement?.closest('[data-pane="canvas"], [data-pane="outline"]') ? 'same' : 'stay');
    setSteps(back ? { past: past.slice(0, -1), now: to.definition, next: [here, ...next] } : { past: [...past, here], now: to.definition, next: next.slice(1) });
    setPicked([to.spot, picked].find((s) => s && isThere(to.definition, s)) ?? null);
    setGone(null);
    say(back ? WORDS.undone : WORDS.redone);
  }, [past, next, now, picked, say, goOn]);

  /** Another form to start from: there is nothing before it. */
  const restart = useCallback((definition: Definition, words: string) => {
    setSteps({ past: [], now: definition, next: [] });
    setPicked(null);
    say(words);
  }, [say]);

  /** Does it at once, or asks when conditions would no longer work. */
  const carefully = (what: Asked['what'], name: string, after: Definition, how: How, then?: () => void) => {
    const before = loose(now);
    const lost = loose(after).filter((c) => !before.includes(c));
    const go = () => {
      setAsked(null);
      change(without(after, lost), how);
      then?.();
    };
    if (lost.length === 0) go();
    else setAsked({ what, name, lost, go });
  };

  const placeIn = (d: Definition, spot: Spot) => {
    if (spot.kind === 'section') return WORDS.moved(d.sections.findIndex((s) => s.code === spot.code) + 1, d.sections.length);
    const { section, index } = positionOf(d, spot.code);
    return WORDS.moved(index + 1, fieldsIn(d, section).length, nameOf(d, { kind: 'section', code: section }));
  };

  /** What is beside it: the next one, the one before, else what it was in. */
  const beside = (spot: Spot): Spot | null => {
    const all = spot.kind === 'section' ? now.sections : fieldsIn(now, positionOf(now, spot.code).section);
    const at = all.findIndex((x) => x.code === spot.code);
    const other = all[at + 1] ?? all[at - 1];
    if (other) return { kind: spot.kind, code: other.code };
    return spot.kind === 'section' ? null : { kind: 'section', code: positionOf(now, spot.code).section };
  };

  /** Where a question comes that is added without a place: after the picked one, at the end of the picked section, or at the very end. */
  const placeFor = (d: Definition): Position => {
    if (picked?.kind === 'field') {
      const { section, index } = positionOf(d, picked.code);
      return { section, index: index + 1 };
    }
    const section = picked?.code ?? d.sections.at(-1)!.code;
    return { section, index: fieldsIn(d, section).length };
  };

  const move: Desk['move'] = (spot, to) => {
    const after = typeof to === 'number' ? moveSection(now, spot.code, to) : moveField(now, spot.code, to);
    carefully('move', nameOf(now, spot), after, { spot, said: placeIn(after, spot), focus: 'stay' });
  };

  const desk: Desk = {
    definition: now,
    picked,
    open,
    fixed,
    pick,
    close: () => { goOn('card'); setOpen(false); },
    change,
    add: (type, at) => {
      // the first question of an empty form brings its section along
      const d = now.sections.length > 0 ? now : addSection(now, WORDS.sectionName(1)).definition;
      const place = at ?? placeFor(d);
      const { definition, spot } = addField(d, type, place);
      change(definition, { spot, said: WORDS.added(WORDS.kinds[type].name, nameOf(d, { kind: 'section', code: place.section })), focus: 'settings' });
    },
    addSection: () => {
      const after = picked && (picked.kind === 'section' ? picked.code : positionOf(now, picked.code).section);
      const { definition, spot } = addSection(now, WORDS.sectionName(now.sections.length + 1), after ?? undefined);
      change(definition, { spot, said: WORDS.sectionAdded, focus: 'settings' });
    },
    move,
    step: (spot, by) => {
      const at = now.sections.findIndex((s) => s.code === spot.code) + by;
      const to = spot.kind === 'field' ? further(now, spot.code, by) : now.sections[at] && at;
      if (to !== null && to !== undefined) move(spot, to);
    },
    remove: (spot) => {
      const inside = spot.kind === 'section' ? fieldsIn(now, spot.code).length : 0;
      const words = inside ? WORDS.sectionRemoved(nameOf(now, spot), inside) : WORDS.removed(nameOf(now, spot));
      carefully('remove', nameOf(now, spot), remove(now, spot), { spot: beside(spot), said: words, focus: 'card' }, () => { setOpen(false); setGone(words); });
    },
    lose: (after, name, then) => carefully('remove', WORDS.quoted(name), after, { said: WORDS.removed(WORDS.quoted(name)) }, then),
    duplicate: (spot) => {
      const { definition, spot: copy } = duplicate(now, spot, WORDS.copyOf);
      change(definition, { spot: copy, said: WORDS.copied, focus: 'settings' });
    },
    settle,
  };

  return {
    desk,
    undo: past.length ? () => turn(true) : undefined,
    redo: next.length ? () => turn(false) : undefined,
    restart,
    asked,
    leaveIt: () => setAsked(null),
    gone,
    forget: () => setGone(null),
    said,
  };
}

/** Ctrl+Z and Ctrl+Y, wherever the focus is; not while something is asked. */
export function useStepKeys(root: RefObject<HTMLElement | null>, undo?: () => void, redo?: () => void) {
  const now = useRef({ undo, redo });
  now.current = { undo, redo };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y') || !root.current || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault(); // a field would only take back its own letters
      (key === 'y' || e.shiftKey ? now.current.redo : now.current.undo)?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [root]);
}

/** What is picked is in sight, in the form as well as in the outline. */
export function useInSight(root: RefObject<HTMLElement | null>, { picked, open }: Desk, elsewhere: boolean) {
  const at = picked && keyOf(picked);
  useEffect(() => {
    if (!at) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.current?.querySelectorAll(`[data-spot="${CSS.escape(at)}"]`).forEach((row) => row.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }));
  }, [root, at, open, elsewhere]);
}

/** The keys of a row in the form or the outline: the arrow keys go to another one, with Alt they take it along. */
export const rowKeys = (desk: Desk, spot: Spot, rows: Spot[]) => (e: KeyboardEvent) => {
  const at = rows.findIndex((r) => sameSpot(r, spot));
  const to: Record<string, Spot | undefined> = { ArrowDown: rows[at + 1], ArrowUp: rows[at - 1], Home: rows[0], End: rows.at(-1) };
  if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    if (!desk.fixed) desk.step(spot, e.key === 'ArrowDown' ? 1 : -1);
  } else if (e.key in to) {
    if (to[e.key]) desk.pick(to[e.key]!, 'same');
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && !desk.fixed) desk.remove(spot);
  else if (e.key === 'Escape' && desk.open) desk.close();
  else return;
  e.preventDefault();
};

/** Everything in the form from top to bottom. */
export const rowsOf = (d: Definition): Spot[] => d.sections.flatMap((s) => [{ kind: 'section' as const, code: s.code }, ...fieldsIn(d, s.code).map((f) => ({ kind: 'field' as const, code: f.code }))]);
