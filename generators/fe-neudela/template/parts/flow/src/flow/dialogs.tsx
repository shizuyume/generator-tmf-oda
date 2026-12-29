import { useEffect, useRef, useState } from 'react';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { formatDateTime, formatTime } from '../components/list-table/format';
import { clashWords, settle } from './compare';
import { contextOf } from './check';
import type { KeepState } from './keeping';
import { titleOf } from './say';
import type { Ctx } from './say';
import type { FlowDocument, Step } from './types';
import { SCREEN } from './words';

// What is asked before something is done that somebody may not expect.

const buttons = (all: React.ReactNode) => <div className="lab-modal-actions">{all}</div>;

/** Other steps use what this one does. */
export function UsedDialog({ step, uses, onRemove, onKeep }: Readonly<{ step: Step; uses: { step: Step; what: string }[]; onRemove: () => void; onKeep: () => void }>) {
  const T = SCREEN.used;
  return (
    <Dialog open onClose={onKeep} size="lg" className="fw-dialog" showCloseButton={false} title={T.title(titleOf(step))} description={T.body}
      footer={buttons(<><NeuronButton variant="secondary" onClick={onKeep}>{T.keep}</NeuronButton><NeuronButton variant="danger" onClick={onRemove}>{T.remove}</NeuronButton></>)}
    >
      <ul className="bd-list">{uses.map((u, i) => <li key={i}>{titleOf(u.step)}: {u.what}</li>)}</ul>
    </Dialog>
  );
}

/** A step with several ways goes: which of them goes on in its place? */
export function WhichDialog({ step, ways, onPick, onClose }: Readonly<{ step: Step; ways: { key: string; title: string; words: string }[]; onPick: (key: string) => void; onClose: () => void }>) {
  const T = SCREEN.which;
  const [key, setKey] = useState(ways[0].key);
  return (
    <Dialog open onClose={onClose} size="lg" className="fw-dialog" showCloseButton={false} title={T.title(titleOf(step))} description={T.body}
      footer={buttons(<><NeuronButton variant="secondary" onClick={onClose}>{SCREEN.cancel}</NeuronButton><NeuronButton variant="primary" onClick={() => onPick(key)}>{SCREEN.step.remove}</NeuronButton></>)}
    >
      <div role="radiogroup" aria-label={T.title(titleOf(step))} className="fw">
        {ways.map((w) => <button key={w.key} type="button" role="radio" aria-checked={w.key === key} className="fw-opt" onClick={() => setKey(w.key)}><span><strong>{w.title}</strong><small>{w.words}</small></span></button>)}
      </div>
    </Dialog>
  );
}

/** Somebody else changed the same places: one after the other is asked about, and the rest is there already. */
export function ConflictDialog({ ctx, state, onSettle }: Readonly<{ ctx: Ctx; state: Extract<KeepState, { kind: 'clash' }>; onSettle: (d: FlowDocument) => void }>) {
  const T = SCREEN.clash;
  const [i, setI] = useState(0);
  const now = useRef(state.document);
  const who = state.who?.name ?? T.somebody;
  const clash = state.clashes[i];
  const words = clashWords(contextOf(ctx.catalog, state.document, ctx), contextOf(ctx.catalog, state.theirs.document, ctx), clash);
  const keep = (whose: 'mine' | 'theirs') => {
    now.current = settle(now.current, clash, whose, ctx.kinds);
    if (i + 1 < state.clashes.length) setI(i + 1);
    else onSettle(now.current);
  };
  return (
    <Dialog open onClose={() => {}} closeOnBackdrop={false} closeOnEscape={false} showCloseButton={false} size="lg" className="fw-dialog" title={T.title(who)} description={T.body}>
      <div className="fw">
        <h3 className="fw-h3">{words.what}{state.clashes.length > 1 && <small className="fw-muted" style={{ marginLeft: 8 }}>{T.of(i + 1, state.clashes.length)}</small>}</h3>
        <div className="fw-sides">
          {([['mine', T.mine, words.mine], ['theirs', T.theirs(who), words.theirs]] as const).map(([whose, title, value]) => (
            <div key={whose}><small>{title}</small><b>{value}</b><NeuronButton variant={whose === 'mine' ? 'primary' : 'secondary'} onClick={() => keep(whose)}>{T.use}</NeuronButton></div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/** Changes of an earlier visit that never got to the service. */
export function LeftDialog({ at, onTake, onDrop }: Readonly<{ at: string; onTake: () => void; onDrop: () => void }>) {
  const T = SCREEN.left;
  const day = new Date(at);
  const today = day.toDateString() === new Date().toDateString();
  return (
    <Dialog open onClose={() => {}} closeOnBackdrop={false} closeOnEscape={false} showCloseButton={false} className="fw-dialog" title={T.title} description={T.body(today ? formatTime(day) : formatDateTime(at))}
      footer={buttons(<><NeuronButton variant="secondary" onClick={onDrop}>{T.drop}</NeuronButton><NeuronButton variant="primary" onClick={onTake}>{T.take}</NeuronButton></>)}
    />
  );
}

/** One question with its consequence in a sentence; `ask` = and something to write. */
export function Question({ title, body, act, danger, ask, busy, error, onAct, onClose, children }: Readonly<{ title: string; body: string; act: string; danger?: boolean; ask?: string; busy?: boolean; error?: string; onAct: (words: string) => void; onClose: () => void; children?: React.ReactNode }>) {
  const [words, setWords] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  return (
    <Dialog open onClose={onClose} size="lg" className="fw-dialog" showCloseButton={false} title={title} description={body}
      footer={buttons(<><NeuronButton variant="secondary" disabled={busy} onClick={onClose}>{SCREEN.cancel}</NeuronButton><NeuronButton variant={danger ? 'danger' : 'primary'} loading={busy} disabled={busy || (!!ask && !words.trim())} onClick={() => onAct(words.trim())}>{act}</NeuronButton></>)}
    >
      {(ask || error || children) && (
        <div className="fw">
          {children}
          {ask && <label className="fw-field" style={{ display: 'block' }}><span className="fw-label">{ask}<i aria-hidden="true">*</i></span><span className="fw-input"><textarea ref={field} rows={2} value={words} onChange={(e) => setWords(e.target.value)} /></span></label>}
          {error && <p role="alert" style={{ marginTop: 12, color: 'var(--color-danger)' }}>{error}</p>}
        </div>
      )}
    </Dialog>
  );
}
