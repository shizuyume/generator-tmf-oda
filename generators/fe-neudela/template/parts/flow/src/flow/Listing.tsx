import { Fragment, useCallback, useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ArrowRight, ChevronRight, ChevronsUpDown, Circle, CornerDownRight, Plus, Repeat } from 'lucide-react';
import type { Way } from './arrange';
import { lineKey, trunkKey } from './change';
import { iconNamed } from './icons';
import { joinOf } from './kinds';
import type { PictureProps } from './Picture';
import { hiddenBelow } from './Picture';
import { at, ifWords, iconOf, startWords, subWords, targetWords, titleOf, wayWords } from './say';
import { Tile, TileOf } from './parts/bits';
import { WORDS } from './text';
import { SCREEN } from './words';
import { START } from './types';
import './flow.css';

// The same flow as the picture, from top to bottom: what goes straight on is a list, and each branch a list inside
// of it. It is made from the same ways, so it cannot say anything else; and everything can be done here too.

type Props = Omit<PictureProps, 'whole' | 'covered' | 'viewRef' | 'went'> & { /** Above the first step. */ top?: ReactNode };

export default function Listing({ ctx, p, label, picked, onPick, onLeave, mark, edit, begin, top }: Readonly<Props>) {
  const root = useRef<HTMLDivElement>(null);
  const { steps } = ctx.graph;
  const rows = () => [...root.current!.querySelectorAll<HTMLElement>('.fw-row')];
  const show = useCallback((id: string, block: ScrollLogicalPosition) => root.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block }), []);
  useEffect(() => { if (begin) show(begin, 'center'); }, [begin, show]);
  useEffect(() => { if (picked) show(picked, 'nearest'); }, [picked, show]);

  const onKey = (e: KeyboardEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.fw-row');
    const id = row?.dataset.id;
    if (!row || !id) return;
    const all = rows();
    const i = all.indexOf(row);
    if (!e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) all[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    else if (edit && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && id !== START) edit.onStep(id, e.key === 'ArrowDown' ? 1 : -1);
    else if (edit && (e.key === 'Delete' || e.key === 'Backspace') && id !== START) edit.onRemove(id);
    else if (e.key === 'Escape' && onLeave) onLeave();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const row = (id: string): ReactNode => {
    const step = steps.get(id);
    const [title, sub] = step ? [titleOf(step), subWords(ctx, step)] : [startWords(ctx).title, startWords(ctx).sub];
    const m = mark?.(id);
    return (
      <li key={id}>
        <button type="button" className={`fw-row${m ? ` is-${m.is}` : ''}${picked === id ? ' is-picked' : ''}`} data-id={id} aria-current={picked === id || undefined} onClick={() => onPick?.(id)}>
          {step ? <Tile ctx={ctx} step={step} /> : <TileOf type="start" icon="Zap" />}
          <span className="fw-row__text"><strong>{title}</strong><small>{sub}</small>{m && <span className="fw-row__state"><m.icon size={14} aria-hidden="true" />{m.words}</span>}</span>
          {onPick && <ChevronRight size={18} aria-hidden="true" />}
        </button>
      </li>
    );
  };
  const add = (key: string, words: string | null, after?: ReactNode) => (
    <li key={`+${key}`} className={`fw-gap${edit ? '' : ' fw-gap--plain'}`}>
      {edit && <button type="button" data-spot={key} aria-label={words === null ? SCREEN.addStep : undefined} disabled={edit.full} onClick={() => edit.onAdd(key)}><i><Plus size={14} aria-hidden="true" /></i>{words}</button>}
      {after}
    </li>
  );
  /** Where a way leads that is told elsewhere, or ends. */
  const onTo = (from: string, w: Way): ReactNode => {
    const place = p.places.get(w.to)!;
    const step = steps.get(w.target ?? '');
    if (place.kind === 'folded') return <li key={w.to}><button type="button" className="fw-goon" onClick={() => edit?.onUnfold(from)}><ChevronsUpDown size={15} aria-hidden="true" /><span>{WORDS.out.folded(hiddenBelow(ctx, { exits: w.exits, from }))}</span></button></li>;
    const Icon = place.kind === 'again' ? Repeat : place.kind === 'open' ? Circle : place.kind === 'step' ? ArrowRight : iconNamed(step ? iconOf(ctx, step) : w.target === 'undo' ? 'Undo2' : 'UserCheck');
    const words = place.kind === 'again' ? WORDS.out.again(titleOf(step)) : place.kind === 'step' ? SCREEN.goesOn : targetWords(ctx, w.target);
    return <li key={w.to} className={`fw-goon${place.kind === 'open' ? ' is-open' : ''}`}><Icon size={15} aria-hidden="true" /><span>{words}{place.kind === 'step' && <> <b>{titleOf(step)}</b></>}</span></li>;
  };

  /** From a way on, down to its end. `meet` = where the ways around it meet: there it is told by whoever is around. */
  const chain = (from: string, way: Way, meet?: string): ReactNode[] => {
    const out: ReactNode[] = [];
    let [last, now] = [from, way];
    for (;;) {
      if (now.to === meet) return out;
      const id = now.to;
      if (p.places.get(id)!.kind !== 'step' || (p.owner.get(id) !== last && id !== START)) return [...out, onTo(last, now)];
      out.push(row(id));
      const ways = p.ways.get(id)!;
      const step = steps.get(id);
      const trunk = step && joinOf(step) !== undefined ? p.trunks.find((t) => t.joins.includes(id)) : undefined;
      const together = !!trunk && ways.some((w) => w.exits[0].name !== 'join');
      const main = ways.find((w) => w.main);
      for (const w of together ? ways : ways.filter((x) => !x.main)) {
        const line = p.lines.find((l) => l.from === id && l.exits[0].name === w.exits[0].name)!;
        const inner = chain(id, w, together ? trunk!.to : meet);
        const ends = p.places.get(w.to)!.kind !== 'step' || p.owner.get(w.to) !== id;
        out.push(
          <li key={`${id}>${w.exits[0].name}`} className="fw-branch">
            <p className="fw-branch__head"><CornerDownRight size={15} aria-hidden="true" />{step?.type === 'each' ? wayWords(at(ctx, id), id, w) : step ? ifWords(ctx, step, w).replace(/:$/, '') : wayWords(at(ctx, id), id, w)}</p>
            <ol>{edit && w.exits[0].name !== 'join' && p.places.get(w.to)!.kind !== 'folded' && add(lineKey(line), ends ? SCREEN.addStep : null)}{inner}</ol>
          </li>,
        );
      }
      if (together) {
        out.push(add(trunkKey(trunk!), SCREEN.addStep, step!.type === 'parallel' ? <b>{WORDS.out.together}</b> : null));
        [last, now] = [id, { to: trunk!.to, target: trunk!.target, exits: [], main: true, told: false, back: false }];
        if (p.places.get(now.to)!.kind !== 'step' || p.owner.get(now.to) !== id) return trunk!.to === meet ? out : [...out, onTo(id, now)];
        continue;
      }
      if (!main) return out;
      const line = p.lines.find((l) => l.from === id && l.main);
      if (line) out.push(add(lineKey(line), main.told ? null : SCREEN.addStep, main.told ? <b>{wayWords(at(ctx, id), id, main)}</b> : null));
      [last, now] = [id, main];
    }
  };

  const first: Way = { to: START, exits: [], main: true, told: false, back: false };
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={root} className="fw-view fw-view--list" data-view="list" onKeyDown={onKey}>
      <div className="fw-list">{top}<ol aria-label={label}>{chain(START, first).map((x, i) => <Fragment key={i}>{x}</Fragment>)}</ol></div>
    </div>
  );
}
