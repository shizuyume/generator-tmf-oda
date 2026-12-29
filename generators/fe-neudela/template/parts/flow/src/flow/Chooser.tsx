import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ArrowRight, ClipboardPaste, Plus, Search } from 'lucide-react';
import type { Choice, Clip } from './change';
import { reading } from './compare';
import type { Arrangement } from './arrange';
import { known } from './kinds';
import Panel from './Panel';
import { Box, Tile, TileOf } from './parts/bits';
import { ICON_OF, iconOf, subWords, titleOf } from './say';
import type { Ctx } from './say';
import { ATTENTION, UNDO } from './types';
import { WORDS } from './text';
import { SCREEN } from './words';

const T = SCREEN.choose;
const K = WORDS.kinds;

export interface Offer { key: string; title: string; hint?: string; sign: ReactNode; words: string; act: () => void }
export interface OfferGroup { title: string; all: Offer[] }

/** Something to look for, and what was found, in groups. The arrow keys go from one to the next. */
export function Offers({ groups, search, none, autoFocus = true, onLeave }: Readonly<{ groups: OfferGroup[]; search: string; none: string; autoFocus?: boolean; onLeave?: () => void }>) {
  const [words, setWords] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const wanted = words.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = groups.map((g) => ({ ...g, all: g.all.filter((o) => wanted.every((w) => o.words.toLowerCase().includes(w))) })).filter((g) => g.all.length);
  const onKey = (e: KeyboardEvent) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>('input, .fw-opt')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') all[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    else if (e.key === 'Enter' && i === 0 && found.length) all[1]?.click();
    else if (e.key === 'Escape' && onLeave) onLeave();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={box} onKeyDown={onKey}>
      {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
      <label className="fw-find"><Search size={16} aria-hidden="true" /><input autoFocus={autoFocus} type="search" placeholder={search} aria-label={search} value={words} onChange={(e) => setWords(e.target.value)} /></label>
      <div className="fw-opts">
        {found.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3>{g.title}</h3>
            {g.all.map((o) => <button key={o.key} type="button" className="fw-opt" onClick={o.act}>{o.sign}<span><strong>{o.title}</strong>{o.hint && <small>{o.hint}</small>}</span></button>)}
          </section>
        ))}
      </div>
      {found.length === 0 && <p className="fw-muted" role="status" style={{ marginTop: 16 }}>{none}</p>}
    </div>
  );
}

/** What comes next at a place: somebody picks what is needed, not a kind of step. */
export default function Chooser({ ctx, p, clip, failed, onRetry, target, onChoose, onConnect, onPaste, onClose }: Readonly<{
  ctx: Ctx;
  p: Arrangement;
  clip?: Clip | null;
  /** What can be chosen could not be read. */
  failed: boolean;
  onRetry: () => void;
  /** Where the way leads now. */
  target?: string;
  onChoose: (choice: Choice) => void;
  onConnect: (to: string) => void;
  onPaste: () => void;
  onClose: () => void;
}>) {
  const { catalog, graph, kinds } = ctx;
  const [connecting, setConnecting] = useState(false);

  const groups = useMemo((): OfferGroup[] => {
    const kind = (type: keyof typeof K, more: Partial<Choice> & { title?: string } = {}): Offer => ({
      key: type, title: kinds.get(type)?.title ?? K[type].title, hint: kinds.get(type)?.hint ?? K[type].hint, sign: <TileOf type={type} icon={ICON_OF[type]} size={16} />, words: `${K[type].title} ${K[type].hint}`, act: () => onChoose({ ...more, type }),
    });
    const others = [...kinds.values()].filter((k) => !known(k.type)).map((k): Offer => ({ key: k.type, title: k.title, hint: k.hint, sign: <TileOf type={k.type} icon={k.icon ?? 'CircleHelp'} size={16} />, words: `${k.title} ${k.hint ?? ''}`, act: () => onChoose({ type: k.type, title: k.title }) }));
    const end = (key: string, icon: string, title: string, hint: string, act: () => void): Offer => ({ key, title, hint, sign: <TileOf type="end" icon={icon} size={16} />, words: `${title} ${hint}`, act });
    return [
      ...(clip ? [{ title: T.paste, all: [{ key: 'paste', title: clip.steps.find((s) => s.id === clip.first)?.title ?? '', hint: T.pasteHint(clip.steps.find((s) => s.id === clip.first)?.title ?? '', clip.steps.length - 1), sign: <span className="fw-tile"><ClipboardPaste size={16} aria-hidden="true" /></span>, words: T.paste, act: onPaste }] }] : []),
      { title: WORDS.groups.flow, all: [kind('decision'), kind('approval'), kind('wait'), kind('waitEvent'), ...others] },
      ...(catalog?.components ?? []).flatMap((c): OfferGroup[] => {
        const all = Object.entries(c.actions).filter(([, a]) => !a.hidden && !a.retired);
        return all.length ? [{ title: c.title, all: all.map(([name, action]): Offer => ({ key: name, title: action.title, hint: action.description ?? action.does?.[0], sign: <TileOf type="action" icon={action.icon ?? (action.kind === 'create' ? 'FilePlus2' : 'SquarePen')} size={16} />, words: `${action.title} ${action.description ?? ''} ${(action.does ?? []).join(' ')} ${c.title}`, act: () => onChoose({ type: 'action', name, action }) })) }] : [];
      }),
      { title: T.ends, all: [
        end('end', 'Flag', K.end.title, K.end.hint, () => onChoose({ type: 'end' })),
        end('stopped', 'CircleSlash', T.stopped, T.stoppedHint, () => onChoose({ type: 'end', exit: 'stopped' })),
        end(UNDO, 'Undo2', T.undoAll, T.undoAllHint, () => onConnect(UNDO)),
        end(ATTENTION, 'UserCheck', T.attention, T.attentionHint, () => onConnect(ATTENTION)),
      ] },
      { title: WORDS.groups.rare, all: [kind('parallel'), kind('each'), kind('find'), kind('flow'), kind('undo')] },
      { title: T.here, all: [{ key: 'connect', title: T.connect, hint: T.connectSub, sign: <span className="fw-tile"><ArrowRight size={16} aria-hidden="true" /></span>, words: `${T.connect} ${T.connectSub}`, act: () => setConnecting(true) }] },
    ];
  }, [catalog, kinds, clip, onChoose, onConnect, onPaste]);

  const steps = useMemo((): OfferGroup[] => {
    const ids = [...reading(p), ...graph.document.steps.filter((s) => s.type === 'end').map((s) => s.id)];
    return [{ title: T.here, all: [...new Set(ids)].filter((id) => id !== target).map((id): Offer => { const s = graph.steps.get(id)!; return { key: id, title: titleOf(s), hint: subWords(ctx, s), sign: s.type === 'end' ? <TileOf type="end" icon={iconOf(ctx, s)} size={16} /> : <Tile ctx={ctx} step={s} size={16} />, words: `${titleOf(s)} ${subWords(ctx, s)}`, act: () => onConnect(id) }; }) }];
  }, [ctx, graph, p, target, onConnect]);

  return (
    <Panel title={connecting ? T.connect : T.title} sub={connecting ? T.connectSub : T.sub} sheet sign={<span className="fw-tile"><Plus size={18} aria-hidden="true" /></span>} onClose={connecting ? () => setConnecting(false) : onClose}>
      {failed && !connecting && <Box tone="warn">{T.unavailable} <button type="button" className="fw-link" onClick={onRetry}>{SCREEN.retry}</button></Box>}
      <Offers key={String(connecting)} groups={connecting ? steps : groups} search={T.search} none={T.none} onLeave={connecting ? () => setConnecting(false) : onClose} />
    </Panel>
  );
}
