import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, PlugZap } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { apiGet, apiGetList, apiSend, getErrorMessage, isAborted } from '../../service/api';
import { FLOW } from '../components';
import { apiAt } from '../service';
import { Question, Reason } from './Act';
import { newKey } from './service';
import { CODE, W, causeText, problemText, whenText } from './words';

// How the engine is doing, above the list of processes for whoever handles them (flow-api.md, 9): a part that does
// not answer and how many processes wait for it, said once, so that fourteen of them do not read as fourteen problems;
// and the events that could not be worked with, to be worked with again or thrown away with a reason.

const E = W.engine;
const at = (path: string) => `${apiAt(FLOW!)}${path}`;
const AGAIN_MS = 30_000;

interface Target { component: string; title: string; state: 'up' | 'down'; since: string | null; waiting: number }
interface State { targets: Target[]; events: { waiting: number; failed: number } }
interface Failed { id: string; name: string; title: string; about: { resource: string | null; id: string; name: string | null } | null; at: string; attempts: number; problem: { code: string; params?: Record<string, unknown> } | null }

export default function Engine({ onChange, onMessage }: Readonly<{ onChange: () => void; onMessage: (text: string, severity?: 'success' | 'error') => void }>) {
  const [engine, setEngine] = useState<State | null>(null);
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<Failed[] | null>(null);
  const [dropping, setDropping] = useState<Failed | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      setEngine(await apiGet<State>(at('/engine'), undefined, signal));
      if (open) setEvents((await apiGetList<Failed>(at('/event'), { status: 'failed', limit: 50 }, signal)).data);
    } catch (err) {
      if (!isAborted(err)) setEngine((was) => was);
    }
  }, [open]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    const timer = setInterval(() => { if (!document.hidden) void load(request.signal); }, AGAIN_MS);
    return () => { request.abort(); clearInterval(timer); };
  }, [load]);
  if (!engine) return null;
  const down = engine.targets.filter((t) => t.state === 'down');
  const act = async (event: Failed, how: 'retry' | 'drop') => {
    setBusy(true);
    setError(null);
    try {
      await apiSend('POST', at(`/event/${encodeURIComponent(event.id)}/${how}`), how === 'drop' ? { reason: reason.trim() } : {}, { key: key.current });
      key.current = newKey();
      setDropping(null);
      await load();
      onMessage(how === 'drop' ? E.dropped : E.retried);
      onChange();
    } catch (err) {
      const said = problemText(err) ?? getErrorMessage(err);
      if (how === 'drop') setError(said);
      else onMessage(said, 'error');
    } finally {
      setBusy(false);
    }
  };
  if (!down.length && !engine.events.failed) return null;
  return (
    <section className="pr-engine" aria-label={E.label}>
      {down.map((t) => (
        <p key={t.component} className="pr-note pr-note--danger"><PlugZap size={16} aria-hidden="true" /><span>{E.down(t.title, t.since ? whenText(t.since) : '', t.waiting)}</span></p>
      ))}
      {engine.events.failed > 0 && (
        <div className="pr-note pr-note--warn pr-engine__events">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{E.failed(engine.events.failed)}</span>
          <button type="button" className="dt-link" aria-expanded={open} onClick={() => { setOpen(!open); if (!open) void apiGetList<Failed>(at('/event'), { status: 'failed', limit: 50 }).then(({ data }) => setEvents(data)); }}>{open ? E.hide : E.show}</button>
        </div>
      )}
      {open && events && (
        <ul className="pr-events">
          {events.map((e) => (
            <li key={e.id}>
              <span className="pr-events__what"><strong>{e.title}</strong>{e.about?.name || e.about?.id ? `: ${e.about.name ?? e.about.id}` : ''}</span>
              <span className="pr-muted">{whenText(e.at)} · {E.tries(e.attempts)}{e.problem ? ` · ${CODE.short[e.problem.code] ?? e.problem.code}` : ''}</span>
              {e.problem && <span className="pr-muted">{causeText(e.problem.code, e.problem.params as Record<string, unknown>).cause}</span>}
              <span className="pr-events__do">
                <NeuronButton type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void act(e, 'retry')}>{E.retry}</NeuronButton>
                <NeuronButton type="button" size="sm" variant="secondary" disabled={busy} onClick={() => { setDropping(e); setReason(''); setError(null); }}>{E.drop}</NeuronButton>
              </span>
            </li>
          ))}
        </ul>
      )}
      {dropping && (
        <Question title={E.dropTitle(dropping.title)} body={E.dropBody} act={E.drop.replace(/…$/, '')} danger busy={busy} error={error} ready={!!reason.trim()} onClose={() => setDropping(null)} onAct={() => void act(dropping, 'drop')}>
          <Reason value={reason} onChange={setReason} />
        </Question>
      )}
    </section>
  );
}
