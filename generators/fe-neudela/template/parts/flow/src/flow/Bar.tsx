import type { ReactNode } from 'react';
import { Check, CloudOff, Eye, List, ListChecks, LoaderCircle, Play, Redo2, Undo2, Workflow } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { formatTime } from '../components/list-table/format';
import { Tool } from './parts/bits';
import type { Keeping } from './keeping';
import { WORDS } from './text';
import { SCREEN } from './words';

/** The picture or the list: the same flow. */
export function Shown({ shown, onChange }: Readonly<{ shown: 'picture' | 'list'; onChange: (to: 'picture' | 'list') => void }>) {
  return (
    <div className="fw-seg" role="group" aria-label={SCREEN.howShown}>
      {(['picture', 'list'] as const).map((key) => {
        const Icon = key === 'picture' ? Workflow : List;
        return <button key={key} type="button" aria-pressed={shown === key} aria-label={SCREEN[key]} title={SCREEN[key]} onClick={() => onChange(key)}><Icon size={16} aria-hidden="true" /><span>{SCREEN[key]}</span></button>;
      })}
    </div>
  );
}

/** Whether what is on screen is with the service. */
function Sign({ keeping: { state, savedAt } }: Readonly<{ keeping: Keeping }>) {
  if (state.kind === 'waiting' || state.kind === 'sending') return <span className="fw-sign"><LoaderCircle size={16} className="rs-spin" aria-hidden="true" />{SCREEN.saving}</span>;
  if (state.kind === 'kept') return <span className="fw-sign"><Check size={16} aria-hidden="true" />{savedAt ? SCREEN.saved(formatTime(savedAt)) : SCREEN.saves}</span>;
  return <span className="fw-sign fw-sign--off"><CloudOff size={16} aria-hidden="true" />{SCREEN.unsaved}</span>;
}

/** What is always at hand: a step back, whether the flow is kept, what it still needs, trying and publishing it. */
export default function Bar({ keeping, fixed, undo, redo, shown, onShown, find, open, notes, onOpen, onTry, onPublish, publishLabel, note }: Readonly<{
  keeping: Keeping;
  /** It can only be looked at. */
  fixed: boolean;
  undo?: () => void;
  redo?: () => void;
  shown: 'picture' | 'list';
  onShown: (to: 'picture' | 'list') => void;
  find?: ReactNode;
  /** How much has to be completed; null = it cannot be told yet. */
  open: number | null;
  /** How much is good to know. */
  notes: number;
  onOpen: () => void;
  onTry?: () => void;
  onPublish?: () => void;
  publishLabel: string;
  note?: ReactNode;
}>) {
  if (fixed) return <div className="fw-bar"><span className="fw-sign"><Eye size={16} aria-hidden="true" />{SCREEN.onlyLook}</span><div className="fw-bar__end">{find}<Shown shown={shown} onChange={onShown} /></div>{note}</div>;
  const { state } = keeping;
  return (
    <div className="fw-bar">
      <Tool icon={Undo2} label={SCREEN.undo} keys="Ctrl+Z" off={!undo} onClick={undo} />
      <Tool icon={Redo2} label={SCREEN.redo} keys="Ctrl+Y" off={!redo} onClick={redo} />
      <Sign keeping={keeping} />
      <span className="fw-bar__rule" />
      <Shown shown={shown} onChange={onShown} />
      {find}
      <div className="fw-bar__end fw-bar__acts">
        {open === null ? null : open > 0
          ? <button type="button" className="fw-warn" onClick={onOpen}><ListChecks size={16} aria-hidden="true" />{WORDS.wrong.open(open)}</button>
          : <span className="fw-sign fw-sign--good"><Check size={16} aria-hidden="true" />{WORDS.wrong.ready}{notes > 0 && <button type="button" className="fw-link" onClick={onOpen}>{WORDS.wrong.notes(notes)}</button>}</span>}
        {onTry && <NeuronButton variant="secondary" leadingIcon={<Play size={16} />} onClick={onTry}>{SCREEN.try}</NeuronButton>}
        {onPublish && <NeuronButton variant="primary" disabled={state.kind === 'unreachable' || state.kind === 'refused'} onClick={onPublish}>{publishLabel}</NeuronButton>}
      </div>
      {state.kind === 'unreachable' && <p className="fw-bar__note" role="status">{SCREEN.offline}<button type="button" className="fw-link" onClick={() => { void keeping.flush(); }}>{SCREEN.now}</button></p>}
      {note}
    </div>
  );
}
