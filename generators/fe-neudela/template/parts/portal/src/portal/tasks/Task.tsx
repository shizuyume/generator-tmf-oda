import { useEffect, useRef, useState } from 'react';
import { CircleAlert, Clock3, Info, UserRoundCheck } from 'lucide-react';
import { NeuronButton } from 'neudela';
import Dialog from '../../components/Dialog';
import { ApiError } from '../../service/api';
import { Facts, RecordName } from '../runs/Shown';
import { newKey, tasks } from '../runs/service';
import type { Outcome, Task } from '../runs/types';
import { W, aboutText, askText, clockText, consequences, fromNow, lower, nounOf, outcomeDone, whenText } from '../runs/words';

// One task: what it is about, by when, what each answer leads to, and the answer itself. An answer is asked once more
// with what it leads to, and sent with the version of the task that was read and a key of its own: tapping twice, or
// pressing again after the connection was gone, is one answer.

const T = W.task;

/** Why a task can no longer be answered, in a sentence; `mine` = the user answered it. */
export function overText(task: Task, me?: string): string | null {
  if (task.decided) {
    const outcome = outcomeDone(task.decided.title);
    return task.decided.by?.id === me ? T.decidedMine(task.decided.title, whenText(task.decided.at)) : T.decidedBy(outcome, task.decided.by?.name ?? '', whenText(task.decided.at));
  }
  if (task.closed) {
    if (task.closed.why === 'overdue') return T.closed.overdue(clockText(task.due ?? task.closed.at));
    if (task.closed.why === 'stop') return T.closed.stop(task.closed.title ?? '');
    return T.closed[task.closed.why];
  }
  return null;
}

/** What a refused answer means, in a sentence. */
export function refusalText(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const params = err.problems?.[0]?.params as Record<string, any> | undefined;
  switch (err.problem) {
    case 'decided': return params ? T.decided(outcomeDone(params.title ?? params.outcome ?? ''), params.by?.name ?? '', fromNow(params.at)) : null;
    case 'closed': return params?.why === 'overdue' ? T.closed.overdue(clockText(params.at)) : params?.why === 'stop' ? T.closed.stop(params.title ?? '') : params?.why ? T.closed[params.why as 'cancelled' | 'undone'] : null;
    case 'own-work': return T.ownWork;
    case 'not-yours': return T.notYours;
    case 'changed': return T.changedSince;
    default: return null;
  }
}

/** The answer, after the question with what it leads to. */
function Answer({ task, outcome, onSent, onRefused, onClose }: Readonly<{ task: Task; outcome: Outcome; onSent: (task: Task) => void; onRefused: (err: unknown) => void; onClose: () => void }>) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // one key for this question, kept when it is sent again
  const key = useRef(newKey());
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const required = outcome.note === 'required';
  const { title, body } = askText(task, outcome);
  const send = async () => {
    if (busy) return;
    if (required && !note.trim()) {
      setError(T.noteNeeded);
      field.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSent(await tasks.decide(task, { outcome: outcome.id, ...(note.trim() ? { note: note.trim() } : {}) }, key.current));
    } catch (err) {
      if (err instanceof ApiError && ['network', 'timeout', 'unavailable'].includes(err.kind)) setError(T.offline);
      else if (err instanceof ApiError && err.problem === 'note') setError(T.noteNeeded);
      else onRefused(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={() => { if (!busy) onClose(); }}
      size="md"
      showCloseButton={false}
      title={title}
      description={body}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton type="button" variant="secondary" disabled={busy} onClick={onClose}>{T.cancel}</NeuronButton>
          <NeuronButton type="button" variant={required ? 'danger' : 'primary'} loading={busy} onClick={() => void send()}>{T.send(outcome.title)}</NeuronButton>
        </div>
      )}
    >
      <div className="pr-answer">
        <label className="pr-answer__field">
          <span>{required ? T.note : T.noteOptional}{required && <i aria-hidden="true"> *</i>}</span>
          <textarea ref={field} rows={3} value={note} aria-required={required || undefined} aria-invalid={!!error && required && !note.trim() ? true : undefined} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p className="pr-answer__error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

/** The buttons of the answers: two side by side, the first one the main; more than two under the first. */
function Decide({ task, onAsk }: Readonly<{ task: Task; onAsk: (o: Outcome) => void }>) {
  const label = (o: Outcome) => (task.kind === 'undo' ? T.done : `${o.title}${o.note === 'required' ? '…' : ''}`);
  const [main, ...rest] = task.outcomes;
  if (!main) return null;
  return (
    <div className={`pr-decide pr-decide--${task.outcomes.length > 2 ? 'many' : task.outcomes.length}`}>
      {task.outcomes.length === 2 && <NeuronButton type="button" variant="secondary" onClick={() => onAsk(rest[0])}>{label(rest[0])}</NeuronButton>}
      <NeuronButton type="button" variant="primary" onClick={() => onAsk(main)}>{label(main)}</NeuronButton>
      {task.outcomes.length > 2 && rest.map((o) => <NeuronButton key={o.id} type="button" variant="secondary" onClick={() => onAsk(o)}>{label(o)}</NeuronButton>)}
    </div>
  );
}

export default function TaskPanel({ task, me, said, onAnswered, onRefused }: Readonly<{
  task: Task;
  me?: string;
  /** What happened to an answer, when it was not taken. */
  said?: string | null;
  onAnswered: (task: Task, outcome: Outcome) => void;
  onRefused: (err: unknown) => void;
}>) {
  const [asked, setAsked] = useState<Outcome | null>(null);
  const what = aboutText(task.about) || task.title;
  const noun = nounOf(task.about) ?? task.title.toLowerCase();
  const over = overText(task, me);
  return (
    <article className="pr-task" aria-labelledby={`task-${task.id}`}>
      <header className="pr-task__head">
        <h2 id={`task-${task.id}`} className="pr-task__title">{task.title}</h2>
        <p className="pr-task__about"><RecordName value={task.about} fallback={what} />{task.about && <span className="pr-muted">{`, ${whenText(task.askedAt)}`}</span>}</p>
      </header>
      {task.state === 'open' && (
        <p className={`pr-due${task.late ? ' pr-due--late' : ''}`}>
          <Clock3 size={16} aria-hidden="true" />
          {task.due ? (task.late ? T.late(whenText(task.due)) : T.due(whenText(task.due), fromNow(task.due))) : T.noDue}
        </p>
      )}
      {said && <p className="pr-note pr-note--warn" role="alert"><CircleAlert size={16} aria-hidden="true" />{said}</p>}
      {!said && over && <p className="pr-note" role="status"><Info size={16} aria-hidden="true" />{over}</p>}
      {task.insteadOf && task.state === 'open' && <p className="pr-note"><UserRoundCheck size={16} aria-hidden="true" />{T.insteadOf(task.insteadOf.name ?? '')}</p>}
      {task.why === 'own-work' && <p className="pr-note pr-note--warn"><CircleAlert size={16} aria-hidden="true" />{T.own(noun)}</p>}
      {task.aboutChangedAt && task.state === 'open' && (
        <p className="pr-note pr-note--warn">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{T.changed(noun, clockText(task.aboutChangedAt))} <RecordName value={task.about ? { ...task.about, name: T.open(noun) } : null} /></span>
        </p>
      )}
      <Facts shows={task.show} />
      {task.submitted && <p className="pr-muted pr-task__asked">{task.submitted.by ? T.submitted(task.submitted.by.name ?? '', whenText(task.submitted.at)) : T.submittedAt(whenText(task.submitted.at))}</p>}
      {task.state === 'open' && (
        <dl className="pr-then">
          {consequences(task).map(({ heads, text }) => (
            <div key={heads.join()}>
              <dt>{heads.map((h, i) => (i ? lower(h) : h)).join(W.or)}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="pr-muted pr-task__of">{T.of(task.flow.title, task.run.number)}</p>
      {task.may && !said && <Decide task={task} onAsk={setAsked} />}
      {asked && <Answer task={task} outcome={asked} onClose={() => setAsked(null)} onSent={(after) => { setAsked(null); onAnswered(after, asked); }} onRefused={(err) => { setAsked(null); onRefused(err); }} />}
    </article>
  );
}
