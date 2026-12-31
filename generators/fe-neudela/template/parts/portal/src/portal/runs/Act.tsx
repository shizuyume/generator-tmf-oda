import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Ban, RotateCw, SkipForward, UserRoundPlus } from 'lucide-react';
import { NeuronButton } from 'neudela';
import Dialog from '../../components/Dialog';
import { ApiError, apiGetList, apiSend, getErrorMessage } from '../../service/api';
import { CURRENCY, FLOW } from '../components';
import { apiAt } from '../service';
import { PersonPicker, RecordPicker, pickable } from './Pick';
import { newKey } from './service';
import type { Person, Run, RunStep, Task } from './types';
import { W, problemText } from './words';

// What can be done about a process that waits for somebody (flow-api.md, 8), each with what it leads to before it is
// pressed: Retry says which step is done again, Skip what comes after it, and calling it off what is taken back and
// what cannot be, from how each step is taken back. Skipping and calling off want a reason.

const A = W.act;
type Rec = Record<string, any>;
const at = (path: string) => `${apiAt(FLOW!)}${path}`;

/** One question, with what the answer leads to, and something to write or choose. */
export function Question({ title, body, act, danger, busy, error, ready = true, onAct, onClose, children }: Readonly<{
  title: string; body: ReactNode; act: string; danger?: boolean; busy?: boolean; error?: string | null; ready?: boolean; onAct: () => void; onClose: () => void; children?: ReactNode;
}>) {
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} size="md" showCloseButton={false} title={title}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton type="button" variant="secondary" disabled={busy} onClick={onClose}>{A.back}</NeuronButton>
          <NeuronButton type="button" variant={danger ? 'danger' : 'primary'} loading={busy} disabled={!ready} onClick={onAct}>{act}</NeuronButton>
        </div>
      )}
    >
      <div className="pr-answer">
        <div className="pr-answer__body">{body}</div>
        {children}
        {error && <p className="pr-answer__error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

/** A reason, which some answers want. */
export function Reason({ value, onChange, label = A.reason }: Readonly<{ value: string; onChange: (v: string) => void; label?: string }>) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  return (
    <label className="pr-answer__field">
      <span>{label}<i aria-hidden="true"> *</i></span>
      <textarea ref={field} rows={2} value={value} aria-required="true" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

type Doing = { kind: 'retry' | 'notDone' | 'skip' | 'happened' | 'cancel' | 'hand' };

/** What is taken back when the process is called off, what cannot be, and what somebody has to do. */
function leaving(run: Run): string[] {
  const done = run.steps.filter((s) => s.state === 'done' && s.undo).reverse();
  const back = done.filter((s) => s.undo!.state === 'possible').map((s) => s.undo!.title ?? s.title);
  const keep = done.filter((s) => s.undo!.state === 'never').map((s) => (s.undo!.why ? `${s.title} (${s.undo!.why})` : s.title));
  const manual = done.filter((s) => s.undo!.state === 'manual').map((s) => s.undo!.text ?? s.title);
  return [A.cancelEnds, ...(back.length ? [A.cancelBack(back.join(', '))] : []), ...(keep.length ? [A.cancelKeep(keep.join(', '))] : []), ...(manual.length ? [A.cancelManual(manual.join('; '))] : [])];
}

export default function Act({ run, reload, onMessage }: Readonly<{ run: Run; reload: () => Promise<void>; onMessage: (text: string, severity?: 'success' | 'error') => void }>) {
  const [doing, setDoing] = useState<Doing | null>(null);
  const [reason, setReason] = useState('');
  const [undo, setUndo] = useState(true);
  /** The way a decision goes: a branch, null = otherwise, undefined = not chosen yet. */
  const [way, setWay] = useState<number | null | undefined>(undefined);
  /** What later steps need of a step that is skipped: a record that was chosen, or what was typed. */
  const [output, setOutput] = useState<Record<string, { id: string; name: string } | string | null>>({});
  const [wanted, setWanted] = useState<{ path: string; params?: Rec }[]>([]);
  const [to, setTo] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsure, setUnsure] = useState(false);
  const key = useRef(newKey());
  const may = run.may ?? [];
  if (!may.length) return null;

  const stuck: RunStep | undefined = run.attention ? run.steps.filter((s) => s.step === run.attention!.step && s.state === 'stuck').at(-1) : undefined;
  const code = run.attention?.code;
  const step = run.document?.steps.find((s) => s.id === run.attention?.step);
  const title = stuck?.title ?? step?.title ?? '';
  const component = String(run.attention?.params?.component ?? '');
  const isUnsure = unsure || (code === 'no-answer' && !!run.attention?.params?.unsure);
  /** It is taking a step back that does not go. */
  const undoing = code === 'undo-failed';
  const nextTitle = step?.next ? run.document.steps.find((s) => s.id === step.next) : undefined;

  const open = (kind: Doing['kind']) => { setDoing({ kind }); setReason(''); setError(null); setWay(undefined); setOutput({}); setTo(null); key.current = newKey(); };
  const close = () => { setDoing(null); setWanted([]); };
  const send = async (path: string, body: Rec, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiSend('POST', at(path), body, { key: key.current, seen: run });
      close();
      onMessage(done);
      await reload();
    } catch (err) {
      if (err instanceof ApiError && err.problem === 'unsure') { setUnsure(true); close(); onMessage(problemText(err) ?? getErrorMessage(err), 'error'); return; }
      if (err instanceof ApiError && err.problem === 'needs-output') { setWanted((err.problems ?? []).map((p) => ({ path: p.path.replace(/^output\./, ''), params: p.params as Rec | undefined }))); setError(problemText(err)); return; }
      if (err instanceof ApiError && ['changed', 'ended', 'status'].includes(err.problem ?? '')) { close(); onMessage(problemText(err) ?? getErrorMessage(err), 'error'); await reload(); return; }
      setError(problemText(err) ?? getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const id = encodeURIComponent(run.id);
  const stepBody = (more: Rec = {}) => ({ ...(stuck ? { step: stuck.step } : {}), ...more });
  const outputs: Rec = {};
  for (const [path, value] of Object.entries(output)) {
    if (!value) continue;
    const type = wanted.find((w) => w.path === path)?.params?.type;
    const keys = path.split('.');
    const inner = keys.slice(0, -1).reduce<Rec>((o, k) => (o[k] ??= {}), outputs); // `record.total` is inside of the record
    inner[keys.at(-1)!] = typeof value !== 'string' ? { id: value.id.replace(/^[a-z][a-z0-9]*\.[A-Za-z][\w-]*\//, ''), name: value.name } : type === 'money' ? { value: Number(value), unit: CURRENCY } : ['number', 'integer'].includes(type) ? Number(value) : value;
  }

  const handOver = async () => {
    setBusy(true);
    setError(null);
    try {
      // the task of the step that nobody may decide; one whose deadline led here is closed, and can be handed over as well
      let task: Task | undefined;
      for (const status of ['open', 'closed']) task ??= (await apiGetList<Task>(at('/task'), { status, limit: 200 })).data.find((t) => t.run.id === run.id);
      if (!task) throw new ApiError('not-found', W.task.gone);
      await apiSend('POST', at(`/task/${encodeURIComponent(task.id)}/handOver`), { to: { person: to!.id, name: to!.name }, reason: reason.trim() }, { key: key.current });
      close();
      onMessage(A.handedOver(to!.name ?? to!.id));
      await reload();
    } catch (err) {
      setError(problemText(err) ?? getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const buttons: ReactNode[] = [];
  if (may.includes('retry')) {
    buttons.push(isUnsure
      ? <NeuronButton key="notDone" type="button" variant="primary" leadingIcon={<RotateCw size={16} />} onClick={() => open('notDone')}>{A.notDone}</NeuronButton>
      : <NeuronButton key="retry" type="button" variant="primary" leadingIcon={<RotateCw size={16} />} onClick={() => open('retry')}>{A.retry}</NeuronButton>);
  }
  if (may.includes('skip')) buttons.push(<NeuronButton key="skip" type="button" variant="secondary" leadingIcon={<SkipForward size={16} />} onClick={() => open(isUnsure ? 'happened' : 'skip')}>{isUnsure ? A.happened : A.skip}</NeuronButton>);
  if (code === 'nobody' || code === 'chosen') buttons.push(<NeuronButton key="hand" type="button" variant="secondary" leadingIcon={<UserRoundPlus size={16} />} onClick={() => open('hand')}>{A.handOver}</NeuronButton>);
  if (may.includes('cancel')) buttons.push(<NeuronButton key="cancel" type="button" variant="danger" leadingIcon={<Ban size={16} />} onClick={() => open('cancel')}>{A.cancel}</NeuronButton>);

  let dialog: ReactNode = null;
  if (doing?.kind === 'retry' || doing?.kind === 'notDone') {
    dialog = <Question title={A.retryTitle(title)} body={doing.kind === 'notDone' ? A.notDoneBody(component) : step?.type === 'action' || undoing ? A.retrySafe(component || title) : A.retryAgain} act={A.retry} busy={busy} error={error} onClose={close}
      onAct={() => void send(`/run/${id}/retry`, stepBody(doing.kind === 'notDone' ? { sure: 'not-done' } : {}), A.retried)} />;
  }
  if (doing?.kind === 'skip' || doing?.kind === 'happened') {
    const branches = step?.type === 'decision' ? [...((step.branches as { title?: string }[]) ?? []).map((b, i) => ({ i, title: b.title ?? String(i + 1) })), { i: null as number | null, title: (step.otherwise as { title?: string })?.title ?? W.run.otherwise }] : null;
    const body = doing.kind === 'happened' ? A.happenedBody(title) : undoing ? A.skipBack(title) : nextTitle && nextTitle.type !== 'end' ? A.skipNext(title, nextTitle.title ?? nextTitle.id) : A.skipEnd(title);
    const missing = wanted.filter((w) => !output[w.path]);
    dialog = (
      <Question title={A.skipTitle(title)} body={body} act={doing.kind === 'happened' ? A.happened.replace(/…$/, '') : A.skip.replace(/…$/, '')} busy={busy} error={error} onClose={close} ready={!!reason.trim() && (!branches || way !== undefined) && missing.length === 0}
        onAct={() => void send(`/run/${id}/skip`, stepBody({ reason: reason.trim(), ...(branches ? { output: { branch: way } } : Object.keys(outputs).length ? { output: outputs } : {}) }), A.skipped)}>
        {branches && (
          <fieldset className="pr-ways">
            <legend>{A.chooseWay}</legend>
            {branches.map((b) => <label key={String(b.i)}><input type="radio" name="way" checked={way === b.i} onChange={() => setWay(b.i)} />{b.title}</label>)}
          </fieldset>
        )}
        {wanted.map((w) => (
          <div key={w.path} className="pr-answer__field" role="group" aria-label={String(w.params?.title ?? w.path)}>
            <span>{A.chooseOutput(String(w.params?.title ?? w.path))}<i aria-hidden="true"> *</i></span>
            {pickable(w.params?.to)
              ? <RecordPicker to={w.params!.to} value={(output[w.path] as { id: string; name: string }) ?? null} onChange={(o) => setOutput((x) => ({ ...x, [w.path]: o }))} placeholder={A.search} none={A.none} label={String(w.params?.title ?? w.path)} />
              : <input type={['number', 'integer', 'money'].includes(String(w.params?.type)) ? 'number' : 'text'} value={String(output[w.path] ?? '')} onChange={(e) => setOutput((x) => ({ ...x, [w.path]: e.target.value }))} />}
          </div>
        ))}
        <Reason value={reason} onChange={setReason} />
      </Question>
    );
  }
  if (doing?.kind === 'cancel') {
    const parts = leaving(run);
    dialog = (
      <Question title={A.cancelTitle} body={<>{(undo ? parts : [A.cancelEnds]).map((p) => <p key={p}>{p}</p>)}</>} act={A.cancel.replace(/…$/, '')} danger busy={busy} error={error} onClose={close} ready={!!reason.trim()}
        onAct={() => void send(`/run/${id}/cancel`, { reason: reason.trim(), undo }, A.cancelled)}>
        <fieldset className="pr-ways">
          <label><input type="radio" name="undo" checked={undo} onChange={() => setUndo(true)} />{A.cancelUndo}</label>
          <label><input type="radio" name="undo" checked={!undo} onChange={() => setUndo(false)} />{A.cancelPlain}</label>
        </fieldset>
        <Reason value={reason} onChange={setReason} />
      </Question>
    );
  }
  if (doing?.kind === 'hand') {
    dialog = (
      <Question title={A.handTitle(title)} body={A.handBody} act={A.handOver.replace(/…$/, '')} busy={busy} error={error} onClose={close} ready={!!to && !!reason.trim()} onAct={() => void handOver()}>
        <div className="pr-answer__field" role="group" aria-label={A.handWho}>
          <span>{A.handWho}<i aria-hidden="true"> *</i></span>
          <PersonPicker value={to} onChange={setTo} placeholder={A.search} none={A.none} label={A.handWho} />
        </div>
        <Reason value={reason} onChange={setReason} />
      </Question>
    );
  }
  return (
    <>
      <div className="pr-act">{buttons}</div>
      {dialog}
    </>
  );
}
