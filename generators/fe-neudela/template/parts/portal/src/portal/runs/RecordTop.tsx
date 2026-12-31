import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Activity, CircleAlert, Clock3, Info, Play } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { SOURCES } from '../../app/lookups';
import { PAGES } from '../../app/pages';
import type { DetailTab } from '../../components/detail/DetailTabs';
import { evaluate } from '../../resource/expr';
import type { ResourceConfig } from '../../resource/types';
import { useAccess } from '../../service/access';
import { apiGetList, apiSend, isAborted } from '../../service/api';
import { FLOW, PROCESSED, RESOURCES } from '../components';
import { apiAt } from '../service';
import Start, { startable, startableFor } from './Start';
import type { Startable } from './Start';
import { RunStatus } from './marks';
import { RUNS, mayKnowFlows, newKey, runs } from './service';
import type { RunLine } from './types';
import { W, runSentence, whenText } from './words';
import './runs.css';

// The processes of a record, on its page (04-portal-induk.md 3.6): a line above the tabs and above the form that
// changes it, for each that goes on, and a tab with all of them. Whoever may read the record reads them in short; who
// may read processes opens them. When a process moves on, the record is read again where it is. The kinds of records
// the flows of the application are about always have the tab; any other has it once a process is about it (a flow
// put together later), and says nothing while there is none or the processes cannot be read.

const R = W.record;
const AGAIN_MS = 10_000;
/** A record whose process has not begun by now never got the event (RabbitMQ was down). */
const LATE_MS = 30_000;
const LIVE = ['held', 'running', 'waiting', 'attention', 'undoing'];
/** What matters most: what waits for somebody, then what waits for something, then the rest. */
const ORDER = ['attention', 'waiting', 'undoing', 'running', 'held'];

interface Starts { id: string; title: string; start?: { kind: string; about?: string | null; conditional?: boolean } | null; state: string }

const pageOf = (path?: string) => Object.entries(PAGES).find(([, p]) => p.service.path === path)?.[0];
const open = (line: RunLine) => line.id && `${PAGES[`${FLOW}.run`]?.path ?? '/run'}/${encodeURIComponent(line.id)}`;

function Row({ line, more, readable }: Readonly<{ line: RunLine; more: number; readable: boolean }>) {
  const href = readable && open(line);
  const Icon = line.status === 'attention' ? CircleAlert : line.status === 'waiting' ? Clock3 : Activity;
  return (
    <div className={`pr-record${line.status === 'attention' ? ' pr-record--bad' : ''}`} role="status">
      <p className="pr-record__now"><Icon size={16} aria-hidden="true" /><span>{runSentence(line)}</span></p>
      <p className="pr-record__of">
        <span>{R.of(line.number, line.flow.title)}{more > 0 && ` · ${R.more(more)}`}</span>{' '}
        {href && <Link className="dt-link" to={href}>{R.open}</Link>}
      </p>
    </div>
  );
}

/** All processes of the record, on its tab. */
function Tab({ lines, error, readable, noun, start }: Readonly<{ lines: RunLine[] | null; error: boolean; readable: boolean; noun: string; start: ReactNode }>) {
  if (start) return <><div className="pr-record-start">{start}</div><Tab lines={lines} error={error} readable={readable} noun={noun} start={null} /></>;
  if (error && !lines) return <p className="pr-note pr-note--warn"><Info size={16} aria-hidden="true" />{R.failed(noun)}</p>;
  if (!lines) return <div className="dt-skel dt-skel--card" aria-busy="true" />;
  if (!lines.length) return <p className="pr-empty">{R.empty(noun)}</p>;
  return (
    <ul className="pr-record-runs">
      {lines.map((l) => {
        const href = readable && open(l);
        return (
          <li key={l.number}>
            <span className="pr-record-runs__what">{href ? <Link className="lab-relation" to={href}>{R.of(l.number, l.flow.title)}</Link> : R.of(l.number, l.flow.title)}</span>
            <span className="pr-muted">{runSentence(l)} · {R.began(whenText(l.startedAt))}</span>
            <RunStatus run={l} />
          </li>
        );
      })}
    </ul>
  );
}

/** The flow that would have begun for this record, when it begins for every one of them: then a missing process means the event was lost. */
function useUnconditional(page: string | undefined, wanted: boolean): Starts | null {
  const [flow, setFlow] = useState<Starts | null>(null);
  useEffect(() => {
    if (!wanted || !page) return undefined;
    const request = new AbortController();
    apiGetList<Starts>(`${apiAt(FLOW!)}/flow`, { limit: 100 }, request.signal)
      .then(({ data }) => setFlow(data.find((f) => f.state === 'active' && f.start?.kind === 'event' && f.start.about === page && !f.start.conditional) ?? null), () => setFlow(null));
    return () => request.abort();
  }, [page, wanted]);
  return flow;
}

/** The flows somebody may start with such a record: asked once while the page is open, by whoever may start any. */
function useStartable(wanted: boolean): Startable[] {
  const [flows, setFlows] = useState<Startable[]>([]);
  useEffect(() => {
    if (!wanted) return undefined;
    const request = new AbortController();
    startable(request.signal).then(setFlows, () => setFlows([]));
    return () => request.abort();
  }, [wanted]);
  return flows;
}

export function useRecordRuns(config: ResourceConfig, id: string, record: Record<string, any> | null, reload: () => Promise<unknown>): { row: ReactNode; tab: (DetailTab & { content: ReactNode }) | null; warning: string | null } {
  const page = pageOf(config.service.path);
  const wanted = !!page && !!FLOW;
  /** A flow of the application is about such records. */
  const known = !!page && PROCESSED.includes(page);
  const { may } = useAccess();
  const readable = may(RUNS, 'read');
  const [lines, setLines] = useState<RunLine[] | null>(null);
  const [error, setError] = useState(false);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const seen = useRef<string | null>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!wanted) return;
    try {
      const { data } = await runs.of(page!, id, signal);
      setLines(data);
      setError(false);
      // a process that moved on may have changed the record: it is read again, where it is
      const now = data.filter((l) => LIVE.includes(l.status) || l.endedAt).map((l) => `${l.number}:${l.changedAt}`).join();
      if (seen.current !== null && seen.current !== now) void reload();
      seen.current = now;
    } catch (err) {
      if (isAborted(err)) return;
      const kind = (err as { kind?: string }).kind;
      if (kind === 'forbidden' || kind === 'not-found') setDenied(true);
      else setError(true);
    }
  }, [wanted, page, id, reload]);
  const live = (lines ?? []).filter((l) => LIVE.includes(l.status)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);
  const going = live.length > 0;
  useEffect(() => {
    if (!wanted || denied || !(known || going)) return undefined;
    const timer = setInterval(() => { if (!document.hidden) void load(); }, AGAIN_MS);
    return () => clearInterval(timer);
  }, [wanted, denied, known, going, load]);

  const noun = (page && RESOURCES[page]?.noun) ?? '';
  const unconditional = useUnconditional(page, known && !denied && !!lines && lines.length === 0 && mayKnowFlows(may));
  const flows = useStartable(wanted && !denied && may(RUNS, 'start'));
  const offered = useMemo(() => (page && lines ? startableFor(flows, page, lines.length === 0) : []), [flows, page, lines]);
  const navigate = useNavigate();
  const source = page ? SOURCES[page] : undefined;
  const name = record && source ? String(evaluate(source.name, record) ?? '') : '';
  const made = page && record ? record[SOURCES[page]?.date ?? ''] : undefined;
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!unconditional || !made) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [unconditional, made]);
  const missing = !!unconditional && !!made && lines?.length === 0 && clock - Date.parse(String(made)) > LATE_MS;
  const begin = useCallback(async () => {
    if (!unconditional || !page) return;
    setBusy(true);
    try {
      await apiSend('POST', `${apiAt(FLOW!)}/run`, { flow: unconditional.id, about: `${page}/${id}` }, { key: newKey() });
    } catch {
      // somebody began it meanwhile, or it may not begin for this record: what there is now is read
    } finally {
      setBusy(false);
    }
    await load();
  }, [unconditional, page, id, load]);

  const start = offered.length > 0 && page ? (
    <Start about={{ resource: page, id, name }} offered={offered} onStarted={() => void load()} onOpen={(run) => { void navigate(`${PAGES[`${FLOW}.run`]?.path ?? '/run'}/${encodeURIComponent(run)}`); }} />
  ) : null;

  return useMemo(() => {
    if (!wanted || denied || (!known && !lines?.length && !offered.length)) return { row: null, tab: null, warning: null };
    let row: ReactNode = null;
    if (error && !lines) row = <p className="pr-record pr-record--quiet" role="status"><Info size={16} aria-hidden="true" />{R.failed(noun)}</p>;
    else if (!lines) row = <div className="pr-record pr-record--busy dt-skel" aria-busy="true" />;
    else if (live.length) row = <Row line={live[0]} more={live.length - 1} readable={readable} />;
    else if (missing) {
      row = (
        <div className="pr-record pr-record--bad" role="status">
          <p className="pr-record__now"><CircleAlert size={16} aria-hidden="true" /><span>{R.notBegun(noun)}</span></p>
          {may(RUNS, 'start') && <p className="pr-record__of"><NeuronButton type="button" size="sm" variant="secondary" leadingIcon={<Play size={14} />} loading={busy} onClick={() => void begin()}>{R.begin}</NeuronButton></p>}
        </div>
      );
    }
    return {
      row,
      tab: { key: 'process', label: R.tab, icon: <Activity size={16} />, ...(lines ? { count: lines.length } : {}), content: <Tab lines={lines} error={error} readable={readable} noun={noun} start={start} /> },
      warning: live.length ? R.changing(noun, live[0].flow.title) : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `start` is made of what is here
  }, [wanted, known, denied, error, lines, live, readable, missing, noun, may, busy, begin, offered, name, id]);
}
