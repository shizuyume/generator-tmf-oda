import { useEffect, useRef } from 'react';
import { Check, CloudOff, LoaderCircle, Wrench } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import { formatTime } from '../components/list-table/format';
import type { Definition } from '../fill/engine';
import { TEXT } from '../text';
import type { Faults } from './definition';
import type { Keeping } from './keeping';
import { ruleAbout, titleOf } from './sentences';
import type { Found } from './sentences';
import { WORDS } from './text';

// What is told around the form: whether it is kept, what is still missing, what was removed, and what is broken.

/** Whether what is on screen is with the service. */
export function Sign({ keeping: { state, savedAt } }: Readonly<{ keeping: Keeping }>) {
  const T = WORDS.keeping;
  if (state.kind === 'waiting' || state.kind === 'sending') return <span className="bd-sign"><LoaderCircle size={16} className="rs-spin" aria-hidden="true" />{T.saving}</span>;
  if (state.kind === 'kept') return <span className="bd-sign"><Check size={16} aria-hidden="true" />{savedAt ? T.saved(formatTime(savedAt)) : T.own}</span>;
  return <span className="bd-sign bd-sign--off"><CloudOff size={16} aria-hidden="true" />{T.waiting}</span>;
}

/** Why what is on screen is not with the service: as long as it is not, and in sight. */
export function Unkept({ keeping }: Readonly<{ keeping: Keeping }>) {
  const { state } = keeping;
  if (state.kind === 'refused' && !state.stale) return <p className="bd-bar__note" role="alert">{WORDS.keeping.refused(state.message)}</p>;
  if (state.kind !== 'unreachable') return null;
  return (
    <p className="bd-bar__note" role="status">
      {WORDS.keeping.unreachable}
      <button type="button" className="bd-add" onClick={() => { void keeping.flush(); }}>{TEXT.problems.retry}</button>
    </p>
  );
}

/** What was removed, with the way back; after a while only the button for one step back is left. */
export function Gone({ what, onUndo, onDone }: Readonly<{ what: string; onUndo: () => void; onDone: () => void }>) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const timer = setTimeout(() => done.current(), 10_000);
    return () => clearTimeout(timer);
  }, [what]);
  return (
    <div ref={(box) => box?.querySelector('.neuron-alert__close')?.setAttribute('aria-label', TEXT.dialog.dismiss)} className="lab-toast bd-gone">
      <NeuronAlert key={what} role={undefined} variant="success" title={what} actions={[{ label: WORDS.undo, onClick: onUndo }]} dismissible onDismiss={onDone} />
    </div>
  );
}

/** What is broken in a form that was put together elsewhere, and what will be done about it. */
export function Repair({ d, faults, onRepair }: Readonly<{ d: Definition; faults: Faults; onRepair?: () => void }>) {
  const T = WORDS.broken;
  const { lost, twins, rules } = faults;
  const list = (title: string, all: string[]) => all.length > 0 && <><p>{title}</p><ul className="bd-list">{all.map((x, i) => <li key={i}>{x}</li>)}</ul></>;
  return (
    <NeuronAlert
      variant="warning"
      title={T.title}
      description={(
        <>
          {list(T.lost(lost.length, WORDS.lostSection), lost.map((f) => titleOf(d, { kind: 'field', code: f.code })))}
          {list(T.rules(rules.length), rules.map((r) => ruleAbout(d, r)))}
          {twins.length > 0 && (twins.some(Boolean) ? list(T.twins, twins.filter(Boolean)) : <p>{T.twins.replace(/:$/, '.')}</p>)}
          <p>{T.below}</p>
          {onRepair && <NeuronButton size="sm" variant="primary" leadingIcon={<Wrench size={16} />} onClick={onRepair}>{T.repair}</NeuronButton>}
        </>
      )}
    />
  );
}

/** What is still missing, each thing a way to its place. */
export function OpenList({ d, faults, onPick, onClose }: Readonly<{ d: Definition; faults: Found[]; onPick: (found: Found) => void; onClose: () => void }>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current!.querySelector('button')!.focus();
    const outside = (e: MouseEvent) => { if (!box.current!.parentElement!.contains(e.target as Node)) onClose(); };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
    // as it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={box}
      className="bd-open__list"
      role="region"
      aria-label={WORDS.openTitle}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        box.current!.parentElement!.querySelector('button')!.focus();
        onClose();
      }}
    >
      <h2>{WORDS.openTitle}</h2>
      <ul>
        {faults.map((x, i) => (
          <li key={i}>
            <button type="button" onClick={() => onPick(x)}>
              <strong>{x.spot ? titleOf(d, x.spot) : WORDS.form}</strong>
              <span>{x.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
