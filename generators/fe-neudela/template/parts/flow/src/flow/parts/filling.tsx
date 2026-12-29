import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { targetWords, titleOf } from '../say';
import type { Ctx } from '../say';
import { ATTENTION, UNDO } from '../types';
import type { FlowDocument, Problem } from '../types';
import type { At } from '../kinds';
import { WORDS } from '../text';
import { SCREEN } from '../words';
import { Tool } from './bits';

// What the fields of a step need from around them, so that none of it is handed down through all of them.

export interface Filling {
  ctx: Ctx;
  /** The step (START for what starts the flow). */
  id: string;
  /** Nothing can be changed. */
  fixed: boolean;
  /** Another value at a place of the step; changes of the same `as` that follow each other closely are one. */
  set: (at: At, value: unknown, as?: string) => void;
  /** The whole flow, changed in another way. */
  change: (next: FlowDocument) => void;
  /** Where a way leads. `add` = something new is put there. */
  lead: (at: At, to: string | undefined) => void;
  add: (at: At) => void;
  pick: (id: string) => void;
  problems: Problem[];
  /** An example of what starts the flow, by the names of the catalog: what a field would be. */
  sample?: { name: string; data: Record<string, any> } | null;
  /** What data comes from is chosen beside the panel. */
  host: RefObject<HTMLElement | null>;
}
const FillingContext = createContext<Filling | null>(null);
export const FillingProvider = FillingContext.Provider;
export const useFilling = (): Filling => useContext(FillingContext)!;

/** What is wrong with a field, or with something inside of it. */
export const wrongAt = (problems: Problem[], at: string) => problems.find((p) => p.level === 'error' && (p.field === at || p.field?.startsWith(`${at}.`)));

/** The name of a field, and what is said below it. */
export function Labelled({ label, need, more, eg, field, children }: Readonly<{ label: ReactNode; need?: boolean; more?: ReactNode; eg?: ReactNode; field?: string; children: (id: string) => ReactNode }>) {
  const id = useId();
  return (
    <div className="fw-field" data-field={field}>
      <span className="fw-label" id={id}>{label}{need === true && <i aria-hidden="true">*</i>}{need === false && <small>{SCREEN.step.optional}</small>}{more}</span>
      {children(id)}
      {eg && <small className="fw-eg">{eg}</small>}
    </div>
  );
}

/** Beside the panel, next to the field it belongs to; on a phone at the bottom. */
export function Pop({ title, opener, onClose, children }: Readonly<{ title: string; opener: RefObject<HTMLElement | null>; onClose: () => void; children: ReactNode }>) {
  const { host } = useFilling();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const [pop, field, desk] = [box.current, opener.current, host.current];
    if (!pop || !field || !desk) return undefined;
    const put = () => {
      const [f, d] = [field.getBoundingClientRect(), desk.getBoundingClientRect()];
      pop.style.top = `${Math.max(12, Math.min(f.top - d.top - 14, d.height - pop.offsetHeight - 12))}px`;
    };
    put();
    const watch = new ResizeObserver(put);
    watch.observe(pop);
    return () => watch.disconnect();
  }, [host, opener]);
  useEffect(() => {
    const from = opener.current;
    (box.current?.querySelector<HTMLElement>('[data-first], input:not([type="hidden"]), button.fw-pop__one, select') ?? box.current)?.focus({ preventScroll: true });
    const outside = (e: MouseEvent) => {
      const at = e.target as HTMLElement;
      // a calendar of the page hangs elsewhere
      if (!box.current?.contains(at) && !from?.contains(at) && at.isConnected) close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
      from?.focus({ preventScroll: true });
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', key, true); };
  }, [opener]);
  return host.current && createPortal(
    <div ref={box} className="fw-pop" role="dialog" aria-label={title} tabIndex={-1}>
      <h2 className="fw-pop__title">{title}<Tool icon={X} label={SCREEN.close} size={16} onClick={() => { onClose(); opener.current?.focus({ preventScroll: true }); }} /></h2>
      {children}
    </div>,
    host.current,
  );
}

/** Where a way leads: any step, an end, or one of the two every flow has. */
export function GoTo({ at, to, label, usual, plus = true }: Readonly<{ at: At; to: string | undefined; label: string; /** What happens while nothing is chosen, for a way that need not be there. */ usual?: string; plus?: boolean }>) {
  const { ctx, id, fixed, lead, add } = useFilling();
  const { steps, document } = ctx.graph;
  const own = document.steps.filter((s) => s.type !== 'end' && s.id !== id);
  const ends = document.steps.filter((s) => s.type === 'end');
  return (
    <span className="fw-line2" data-field={at.join('.')}>
      <span className={`fw-input${to === undefined && usual === undefined ? ' is-empty' : ''}`}>
        <select aria-label={label} value={to ?? ''} disabled={fixed} onChange={(e) => lead(at, e.target.value || undefined)}>
          {(usual !== undefined || to === undefined) && <option value="">{usual ?? WORDS.out.open}</option>}
          {to !== undefined && to !== UNDO && to !== ATTENTION && !steps.has(to) && <option value={to}>{targetWords(ctx, to)}</option>}
          <optgroup label={SCREEN.choose.here}>{own.map((s) => <option key={s.id} value={s.id}>{titleOf(s)}</option>)}</optgroup>
          <optgroup label={SCREEN.choose.ends}>
            {ends.map((s) => <option key={s.id} value={s.id}>{titleOf(s)}</option>)}
            <option value={UNDO}>{WORDS.out.undo}</option>
            <option value={ATTENTION}>{WORDS.out.attention}</option>
          </optgroup>
        </select>
      </span>
      {plus && !fixed && <Tool icon={Plus} label={SCREEN.step.addThere} size={16} onClick={() => add(at)} />}
    </span>
  );
}
