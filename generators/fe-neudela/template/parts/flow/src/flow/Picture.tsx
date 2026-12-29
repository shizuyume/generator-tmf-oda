import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Circle, Maximize, Minus, Plus, Repeat, ChevronsUpDown, Trash2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CARD, PITCH } from './arrange';
import type { Arrangement, Line, Place, Point } from './arrange';
import { lineKey, trunkKey } from './change';
import { iconNamed } from './icons';
import { at, iconOf, startWords, subWords, targetWords, titleOf, wayWords } from './say';
import type { Ctx } from './say';
import { START } from './types';
import type { Step } from './types';
import { Tile, TileOf, Tool } from './parts/bits';
import { WORDS } from './text';
import { SCREEN } from './words';
import { beside, goes, useGlide, useView } from './useView';
import type { View } from './useView';
import './flow.css';

// A flow as a picture: cards and, behind them, one drawing with all lines. Where everything is was worked out before
// (arrange.ts); nothing is measured here.

/** How things are with a step: a strip below its card. The sign and the words say it, the colour only once more. */
export interface Mark { is: 'wrong' | 'known' | 'done' | 'here' | 'waiting' | 'stuck' | 'refused' | 'undone' | 'undoing' | 'skipped' | 'ahead' | 'off' | 'stop' | 'added' | 'changed' | 'moved'; icon: LucideIcon; words: string }
/** Whether the process went along a line: thick, or broken. */
export type Went = 'on' | 'off' | undefined;

/** What can be changed; without it, the picture can only be looked at. */
export interface Editing {
  /** The place somebody is about to put something. */
  adding?: string;
  onAdd: (spot: string) => void;
  onMove: (id: string, spot: string) => void;
  onRemove: (id: string) => void;
  /** Alt with an arrow key. */
  onStep: (id: string, by: 1 | -1) => void;
  /** The flow has as many steps as it can. */
  full?: boolean;
  onUnfold: (id: string) => void;
}
export interface PictureProps {
  ctx: Ctx;
  p: Arrangement;
  label: string;
  picked?: string;
  onPick?: (id: string) => void;
  onLeave?: () => void;
  mark?: (id: string) => Mark | undefined;
  went?: (line: Line) => Went;
  edit?: Editing;
  /** It opens with this card in the middle. */
  begin?: string;
  whole?: boolean;
  covered?: number;
  viewRef?: (view: View) => void;
}

const [SIDE, TOP, BELOW] = [150, 36, 72];

/** A line with round corners, that ends a little above the arrow at its end. */
function drawn(points: Point[]): string {
  return points.map(([x, y], i) => {
    if (i === 0) return `M${x} ${y}`;
    const next = points[i + 1];
    if (!next) return `L${x} ${y - 7}`;
    const cut = ([tx, ty]: Point): Point => {
      const d = Math.hypot(tx - x, ty - y) || 1;
      const r = Math.min(10, d / 2);
      return [x + ((tx - x) / d) * r, y + ((ty - y) / d) * r];
    };
    const [[x1, y1], [x2, y2]] = [cut(points[i - 1]), cut(next)];
    return `L${x1} ${y1}Q${x} ${y} ${x2} ${y2}`;
  }).join('');
}

const Card = memo(function Card({ ctx, step, place, mark, picked, stop, tab, more, editable, onPick, onRemove }: Readonly<{ ctx: Ctx; step: Step | null; place: Place; mark?: Mark; picked: boolean; /** Where the Tab key stops. */ stop?: string; tab: boolean; more: string; editable: boolean; onPick?: (id: string) => void; onRemove?: (id: string) => void }>) {
  const id = step?.id ?? START;
  const start = step ? null : startWords(ctx);
  const [title, sub] = step ? [titleOf(step), subWords(ctx, step)] : [start!.title, start!.sub];
  const Icon = mark?.icon;
  return (
    <div className={`fw-card${mark ? ` is-${mark.is}` : ''}${picked ? ' is-picked' : ''}${title.length > 22 ? ' is-long' : ''}`} data-id={id} style={{ left: place.x - CARD / 2, top: place.y, height: place.h }}>
      <button type="button" className="fw-card__main" tabIndex={tab ? 0 : -1} aria-current={picked || undefined} aria-label={[title, sub, mark?.words, more].filter(Boolean).join('. ')} onClick={() => onPick?.(id)}>
        {step ? <Tile ctx={ctx} step={step} /> : <TileOf type="start" icon="Zap" />}
        <span className="fw-card__text"><strong>{title}</strong><span>{sub}</span></span>
      </button>
      {picked && editable && step && <Tool icon={Trash2} size={16} label={SCREEN.removeStep(title)} keys="Delete" className="fw-card__more" tabIndex={-1} onClick={() => onRemove?.(id)} />}
      {mark && Icon && <div className="fw-card__say"><Icon size={14} aria-hidden="true" /><span>{mark.words}</span></div>}
      {stop && <span className="dt-sr-only">{stop}</span>}
    </div>
  );
});

export default function Picture({ ctx, p, label, picked, onPick, onLeave, mark, went, edit, begin, whole, covered, viewRef }: Readonly<PictureProps>) {
  const { places, lines, trunks, frames, ways } = p;
  const width = (p.columns - 1) * PITCH + 2 * SIDE;
  const height = p.height + TOP + BELOW;
  const view = useView({ width, height, whole, covered });
  const { box, zoom, show } = view;
  viewRef?.(view);
  useGlide(box, p);
  const { steps } = ctx.graph;

  /** The card the keyboard is at: the picked one, or where it was last. */
  const [at0, setAt] = useState<string>(START);
  const here = picked && places.has(picked) ? picked : places.get(at0)?.kind === 'step' ? at0 : START;
  const focus = useCallback((id: string) => {
    box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .fw-card__main`)?.focus({ preventScroll: true });
    show(id);
  }, [box, show]);

  useEffect(() => { if (begin) show(begin, true); }, [begin, show]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
    if (!id || !(e.target as HTMLElement).matches('.fw-card__main')) return;
    if (goes(e)) {
      const next = beside(p, id, e.key);
      if (next) { setAt(next); focus(next); }
    } else if (edit && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && id !== START) edit.onStep(id, e.key === 'ArrowDown' ? 1 : -1);
    else if (edit && (e.key === 'Insert' || e.key === '+')) {
      const line = lines.find((l) => l.from === id && l.main);
      if (line && !edit.full) edit.onAdd(lineKey(line));
    } else if (edit && (e.key === 'Delete' || e.key === 'Backspace') && id !== START) edit.onRemove(id);
    else if (e.key === 'Escape' && onLeave) onLeave();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const drag = useDrag(view, edit, ctx);
  /** What comes after a card, for whoever does not see the lines. */
  const spoken = useMemo(() => new Map([...ways].map(([id, all]) => [id, all.filter((w) => w.told).map((w) => `${wayWords(at(ctx, id), id, w)}: ${w.target && steps.has(w.target) ? titleOf(steps.get(w.target)) : targetWords(ctx, w.target)}`).join('. ')])), [ways, ctx, steps]);
  const drawnLines = lines.map((line) => ({ line, is: went?.(line) }));
  const plus = (key: string, [x, y]: Point, after: string) => (
    <button key={key} type="button" tabIndex={-1} className={`fw-plus${edit?.adding === key ? ' is-open' : ''}`} style={{ left: x, top: y }} data-spot={key} aria-label={SCREEN.addAfter(after)} title={SCREEN.addHere} disabled={edit?.full} onClick={() => edit!.onAdd(key)}><Plus size={14} aria-hidden="true" /></button>
  );

  return (
    <div className="fw-canvas">
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div ref={box} className="fw-view" data-view="picture" onPointerDown={drag} onKeyDown={onKey} onFocus={(e) => { const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id; if (id) setAt(id); }}>
        <div className="fw-fit" style={{ width: width * zoom, height: height * zoom }}>
          <div className="fw-sheet" role="group" aria-label={label} style={{ width, height, transform: `scale(${zoom})` }}>
            <div className="fw-origin" style={{ left: SIDE, top: TOP }}>
              {frames.map((f) => <div key={f.of} className="fw-frame" style={{ left: f.x, top: f.y, width: f.w, height: f.h }} />)}
              <svg className="fw-lines" width="1" height="1" aria-hidden="true">
                {/* what the process went along is on top */}
                {[...drawnLines].sort((a, b) => Number(a.is === 'on') - Number(b.is === 'on')).map(({ line, is }) => {
                  const [x, y] = line.points.at(-1)!;
                  return (
                    <g key={lineKey(line)} className={is ? `is-${is}` : undefined}>
                      <path className="fw-line" d={drawn(line.points)} />
                      <path className="fw-tip" d={`M${x - 5.5} ${y - 9}L${x} ${y - 1}L${x + 5.5} ${y - 9}Z`} />
                    </g>
                  );
                })}
              </svg>
              {drawnLines.filter(({ line }) => line.label).map(({ line, is }) => (
                <button key={lineKey(line)} type="button" tabIndex={-1} className={`fw-say${is ? ` is-${is}` : ''}`} style={{ left: line.label![0], top: line.label![1] }} title={wayWords(at(ctx, line.from), line.from, line)} onClick={() => onPick?.(line.from)}>{wayWords(at(ctx, line.from), line.from, line)}</button>
              ))}
              {trunks.filter((t) => t.joins.some((id) => steps.get(id)?.type === 'parallel')).map((t) => <span key={t.to} className="fw-meet" style={{ left: t.plus[0] + 20, top: t.plus[1] }}>{WORDS.out.together}</span>)}
              {edit && lines.filter((l) => !l.back || !l.main).map((l) => plus(lineKey(l), l.plus, l.from === START ? startWords(ctx).title : titleOf(steps.get(l.from))))}
              {edit && trunks.map((t) => plus(trunkKey(t), t.plus, SCREEN.allWays))}
              {[...places].filter(([, n]) => n.kind === 'step').map(([id, n]) => (
                <Card key={id} ctx={ctx} step={steps.get(id) ?? null} place={n} mark={mark?.(id)} picked={picked === id} tab={here === id} more={spoken.get(id) ?? ''} editable={!!edit} onPick={onPick} onRemove={edit?.onRemove} />
              ))}
              {[...places].filter(([, n]) => n.kind !== 'step').map(([id, n]) => <End key={id} ctx={ctx} place={n} line={lines.find((l) => l.to === id)} went={went} onPick={onPick} onUnfold={edit?.onUnfold} />)}
            </div>
          </div>
        </div>
      </div>
      <div className="fw-zoom" role="group" aria-label={SCREEN.size}>
        <Tool icon={Minus} label={SCREEN.smaller} onClick={() => view.zoomBy(-0.1)} />
        <output aria-live="off">{Math.round(zoom * 100)}%</output>
        <Tool icon={Plus} label={SCREEN.larger} onClick={() => view.zoomBy(0.1)} />
        <Tool icon={Maximize} size={16} label={SCREEN.fit} onClick={view.fit} />
      </div>
    </div>
  );
}

/** Where a way ends, leads back, or has nothing yet. */
function End({ ctx, place, line, went, onPick, onUnfold }: Readonly<{ ctx: Ctx; place: Place; line?: Line; went?: (line: Line) => Went; onPick?: (id: string) => void; onUnfold?: (id: string) => void }>) {
  const step = ctx.graph.steps.get(place.target ?? '');
  const is = line && went?.(line);
  const T = WORDS.out;
  const [Icon, words] = place.kind === 'folded' ? [ChevronsUpDown, T.folded(hiddenBelow(ctx, line!))] as const
    : place.kind === 'again' ? [Repeat, T.again(titleOf(step))] as const
      : place.kind === 'open' ? [Circle, T.open] as const
        : [iconNamed(step ? iconOf(ctx, step) : place.target === 'undo' ? 'Undo2' : place.target === 'attention' ? 'UserCheck' : 'CircleAlert'), targetWords(ctx, place.target)] as const;
  const shape = `fw-end fw-end--${place.kind}${is ? ` is-${is}` : ''}`;
  const inside = <><Icon size={13} aria-hidden="true" /><span>{words}</span></>;
  const act = place.kind === 'folded' ? onUnfold && (() => onUnfold(place.of!)) : (place.kind === 'again' || (step?.type === 'end' && !!onUnfold)) && onPick ? () => onPick(place.target!) : undefined;
  return act
    ? <button type="button" tabIndex={-1} className={shape} style={{ left: place.x, top: place.y }} title={words} onClick={act}>{inside}</button>
    : <span className={shape} style={{ left: place.x, top: place.y }} title={words}>{inside}</span>;
}

/** How many steps are behind the ways that are not shown. */
export function hiddenBelow(ctx: Ctx, line: Pick<Line, 'exits' | 'from'>): number {
  const { graph } = ctx;
  const main = graph.exits.get(line.from)!.find((e) => e.main)?.to;
  const seen = new Set<string>();
  const after = (from: (string | undefined)[], into: Set<string>) => {
    const open = [...from];
    while (open.length) {
      const id = open.pop();
      if (!id || into.has(id) || !graph.steps.has(id) || graph.steps.get(id)!.type === 'end') continue;
      into.add(id);
      open.push(...graph.exits.get(id)!.map((e) => e.to), graph.steps.get(id)!.join);
    }
  };
  after([graph.steps.get(line.from)?.join ?? main], seen);
  const hidden = new Set<string>();
  after(line.exits.map((e) => e.to), hidden);
  return [...hidden].filter((id) => !seen.has(id) && id !== line.from).length;
}

/** A card is pulled to another +, or the ground to another part of the picture. Only with a mouse or a pen: a finger scrolls. */
function useDrag({ box }: View, edit: Editing | undefined, ctx: Ctx) {
  const now = useRef({ edit, ctx });
  now.current = { edit, ctx };
  return useCallback((down: ReactPointerEvent<HTMLDivElement>) => {
    const v = box.current;
    const target = down.target as HTMLElement;
    if (!v || down.button !== 0 || down.pointerType === 'touch' || target.closest('.fw-plus, .fw-say, .fw-card__more, .fw-end')) return;
    const card = now.current.edit && target.closest<HTMLElement>('.fw-card');
    const id = card?.dataset.id;
    const [x0, y0, left, top] = [down.clientX, down.clientY, v.scrollLeft, v.scrollTop];
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    let moved = false;
    let frame = 0;
    let [x, y] = [x0, y0];

    const look = () => {
      const near = [...v.querySelectorAll<HTMLElement>('.fw-plus')].map((plus) => { const r = plus.getBoundingClientRect(); return { plus, d: Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y) }; }).sort((a, b) => a.d - b.d)[0];
      const next = near && near.d < 70 ? near.plus : null;
      if (next !== over) { over?.classList.remove('is-over'); next?.classList.add('is-over'); over = next; }
    };
    /** Near the edge it goes on by itself. */
    const roll = () => {
      const r = v.getBoundingClientRect();
      const edge = (a: number, from: number, to: number) => (a < from + 48 ? a - from - 48 : a > to - 48 ? a - to + 48 : 0) / 4;
      const [dx, dy] = [edge(x, r.left, r.right), edge(y, r.top, r.bottom)];
      if (dx || dy) { v.scrollBy(Math.max(-14, Math.min(14, dx)), Math.max(-14, Math.min(14, dy))); look(); }
      frame = requestAnimationFrame(roll);
    };
    const move = (e: PointerEvent) => {
      [x, y] = [e.clientX, e.clientY];
      if (!moved && Math.hypot(x - x0, y - y0) < 6) return;
      if (!moved) {
        moved = true;
        if (id && id !== START) {
          const step = now.current.ctx.graph.steps.get(id)!;
          ghost = v.closest('.fw')!.appendChild(Object.assign(document.createElement('div'), { className: 'fw-ghost', textContent: titleOf(step) }));
          v.classList.add('is-moving');
          card!.classList.add('is-pulled');
          frame = requestAnimationFrame(roll);
        } else v.classList.add('is-pulling');
      }
      if (ghost) { Object.assign(ghost.style, { left: `${x + 12}px`, top: `${y + 12}px` }); look(); } else if (!id) v.scrollTo(left - (x - x0), top - (y - y0));
    };
    const end = (e: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', escape, true);
      cancelAnimationFrame(frame);
      ghost?.remove();
      over?.classList.remove('is-over');
      card?.classList.remove('is-pulled');
      v.classList.remove('is-moving', 'is-pulling');
      if (moved) {
        // the click that ends it is none
        const quiet = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener('click', quiet, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', quiet, { capture: true }), 0);
      }
      if (e.type === 'pointerup' && ghost && over && id) now.current.edit?.onMove(id, over.dataset.spot!);
    };
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(e); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', escape, true);
  }, [box]);
}
