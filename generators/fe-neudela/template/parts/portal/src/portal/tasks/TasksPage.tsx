import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Clock3, UserRoundX } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import PageTitle from '../../components/PageTitle';
import { Toast, useToast } from '../../components/Toast';
import { loadAgain } from '../../fresh';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { HOME } from '../../layout';
import { usePlace } from '../../resource/place';
import { useAccess } from '../../service/access';
import { ApiError, getErrorMessage, isAborted } from '../../service/api';
import { useBack } from '../availability';
import { RUNS, tasks, tasksChanged } from '../runs/service';
import type { Outcome, Task } from '../runs/types';
import { W, aboutText, fromNow, outcomeDone, valueText, whenText } from '../runs/words';
import AbsenceDialog from './Absence';
import TaskPanel, { overText, refusalText } from './Task';
import '../runs/runs.css';

// Tasks of the user at /task: those that wait for them, the one that is due first at the top; what they decided lately;
// and the work of forms and reviews where the application has some. Read again every 30 seconds while the page is
// seen, and when somebody comes back to it. A task that somebody else answered does not vanish: it says who and when.

const T = W.task;
const PAGE = 20;
const AGAIN_MS = 30_000;
const WorkBlock = lazy(() => import('../../fill/WorkBlock').catch(loadAgain));

/** Work blocks of the Overview: forms to fill in and access reviews. */
const WORK = (HOME?.rows ?? []).flat().flatMap((column) => column.blocks as { block: string; page?: string }[]).flatMap((b) => (b.block === 'work' && b.page ? [b.page] : []));

interface Listed { open: Task[]; total: number; decided: Task[] }

function useTasks(size: number) {
  const [listed, setListed] = useState<Listed | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Tasks that were waiting and are not any more, as they are now. */
  const [gone, setGone] = useState<Task[]>([]);
  const before = useRef<Task[]>([]);
  const back = useBack(RUNS.path);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [open, decided] = await Promise.all([tasks.mine('open', { limit: size }, signal), tasks.mine('decided', { limit: 5 }, signal)]);
      const left = before.current.filter((t) => !open.data.some((x) => x.id === t.id));
      before.current = open.data;
      setListed({ open: open.data, total: open.total, decided: decided.data });
      setError(null);
      if (left.length) {
        const now = await Promise.all(left.map((t) => tasks.get(t.id, signal).catch(() => null)));
        setGone((g) => [...now.filter((t): t is Task => !!t && t.state !== 'open'), ...g.filter((x) => !left.some((t) => t.id === x.id))].slice(0, 5));
      }
    } catch (err) {
      if (!isAborted(err)) setError(getErrorMessage(err));
    }
  }, [size]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    const timer = setInterval(() => { if (!document.hidden) void load(request.signal); }, AGAIN_MS);
    const look = () => { if (!document.hidden) void load(request.signal); };
    document.addEventListener('visibilitychange', look);
    return () => {
      request.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [load, back]);
  return { listed, error, gone, reload: load };
}

/** A line of the list: what it is about, the amount, and by when. */
function Line({ task, on, href, onOpen, gone, me }: Readonly<{ task: Task; on: boolean; href?: string; onOpen: () => void; gone?: boolean; me?: string }>) {
  const money = task.show.find((s) => s.type === 'money');
  return (
    <li>
      <a className={`pr-line${on ? ' is-on' : ''}${gone ? ' pr-line--gone' : ''}`} href={href} aria-current={on ? 'true' : undefined} onClick={(e) => { e.preventDefault(); onOpen(); }}>
        <span className="pr-line__title">{task.about?.name ?? task.title}</span>
        <span className="pr-line__sub">{task.about ? task.title : task.flow.title}</span>
        {money && <span className="pr-line__amount">{valueText(money)}</span>}
        {gone ? <span className="pr-line__due">{overText(task, me)}</span>
          : task.due && <span className={`pr-line__due${task.late ? ' pr-line__due--late' : ''}`}><Clock3 size={14} aria-hidden="true" />{T.dueShort(whenText(task.due))}</span>}
      </a>
    </li>
  );
}

function Skeleton() {
  return (
    <ul className="pr-lines" aria-busy="true">
      {[0, 1, 2].map((i) => <li key={i}><div className="dt-skel pr-skel-line" /></li>)}
    </ul>
  );
}

export default function TasksPage() {
  const { place, go, hrefOf, listHref } = usePlace();
  const { me } = useAccess();
  const { toast, showToast, closeToast } = useToast();
  const phone = useMediaQuery('(max-width: 767px)');
  const [size, setSize] = useState(PAGE);
  const { listed, error, gone, reload } = useTasks(size);
  const [away, setAway] = useState(false);
  // the one that is open: from the address, or on a wide screen the first one that waits
  const picked = place.id ?? (phone ? undefined : listed?.open[0]?.id);
  const [task, setTask] = useState<Task | null>(null);
  const [trouble, setTrouble] = useState<{ id: string; text: string } | null>(null);
  const [said, setSaid] = useState<{ id: string; text: string } | null>(null);

  const read = useCallback(async (id: string, signal?: AbortSignal) => {
    try {
      const one = await tasks.get(id, signal);
      setTask(one);
      setTrouble(null);
    } catch (err) {
      if (isAborted(err)) return;
      const kind = err instanceof ApiError ? err.kind : undefined;
      setTrouble({ id, text: kind === 'not-found' || kind === 'forbidden' ? (place.id ? T.notYours : T.gone) : getErrorMessage(err) });
    }
  }, [place.id]);
  useEffect(() => {
    if (!picked) { setTask(null); return undefined; }
    const request = new AbortController();
    if (task?.id !== picked) setTask(null);
    void read(picked, request.signal);
    return () => request.abort();
    // read again whenever the list is
  }, [picked, listed, read]);

  const answered = (after: Task, outcome: Outcome) => {
    setTask(after);
    setSaid(null);
    showToast(T.sent(outcomeDone(outcome.title), aboutText(after.about) || after.title));
    tasksChanged();
    void reload();
  };
  const refused = async (err: unknown) => {
    const text = refusalText(err) ?? getErrorMessage(err);
    if (picked) {
      setSaid({ id: picked, text });
      await read(picked);
    }
    tasksChanged();
    void reload();
  };

  const open = listed?.open ?? [];
  const all = useMemo(() => [...open, ...gone.filter((g) => !open.some((t) => t.id === g.id))], [open, gone]);
  const showing = task && task.id === picked ? task : null;
  const list = (
    <nav className="pr-tasks__list" aria-label={T.title}>
      <h2 className="pr-tasks__heading">{T.waiting(listed?.total ?? 0)}</h2>
      {error && <p className="pr-note pr-note--warn" role="status">{T.failed}</p>}
      {!listed && !error ? <Skeleton /> : (
        <>
          {all.length === 0 && <p className="pr-empty">{T.empty}</p>}
          <ul className="pr-lines">
            {all.map((t) => <Line key={t.id} task={t} me={me} on={t.id === picked} href={hrefOf?.(t.id)} gone={!open.includes(t)} onOpen={() => { setSaid(null); go({ id: t.id }); }} />)}
          </ul>
          {listed && listed.total > open.length && <NeuronButton type="button" variant="secondary" size="sm" onClick={() => setSize((n) => n + PAGE)}>{T.more(Math.min(PAGE, listed.total - open.length))}</NeuronButton>}
        </>
      )}
      {WORK.length > 0 && (
        <section className="pr-tasks__work" aria-label={T.work(WORK.length)}>
          <h2 className="pr-tasks__heading">{T.work(WORK.length)}</h2>
          {WORK.map((page) => <Suspense key={page} fallback={<div className="dt-skel dt-skel--card" />}><WorkBlock page={page} /></Suspense>)}
        </section>
      )}
      {listed && listed.decided.length > 0 && (
        <>
          <h2 className="pr-tasks__heading">{T.latest}</h2>
          <ul className="pr-lines pr-lines--past">
            {listed.decided.map((t) => (
              <li key={t.id}>
                <a className={`pr-line pr-line--gone${t.id === picked ? ' is-on' : ''}`} href={hrefOf?.(t.id)} onClick={(e) => { e.preventDefault(); go({ id: t.id }); }}>
                  <span className="pr-line__title">{t.about?.name ?? t.title}</span>
                  <span className="pr-line__sub">{t.decided ? `${t.decided.title}, ${fromNow(t.decided.at)}` : t.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </nav>
  );
  const one = (
    <section className="pr-tasks__one" aria-live="polite">
      {phone && <a className="pr-back" href={listHref} onClick={(e) => { e.preventDefault(); go({}); }}><ChevronLeft size={16} aria-hidden="true" />{T.back}</a>}
      {trouble && trouble.id === picked && <NeuronAlert variant="warning" title={trouble.text} />}
      {!trouble && picked && !showing && <div className="pr-task pr-task--busy" aria-busy="true"><div className="dt-skel dt-skel--title" /><div className="dt-skel dt-skel--card" /></div>}
      {showing && <TaskPanel task={showing} me={me} said={said?.id === showing.id ? said.text : null} onAnswered={answered} onRefused={(err) => void refused(err)} />}
      {!picked && !phone && listed && <p className="pr-empty">{open.length ? T.pick : T.empty}</p>}
    </section>
  );
  return (
    <div className={`lab-page pr-tasks${place.id ? ' pr-tasks--one' : ''}`}>
      <header className="lab-page__header pr-tasks__head">
        <PageTitle className="lab-page__title">{T.title}</PageTitle>
        <NeuronButton type="button" variant="secondary" leadingIcon={<UserRoundX size={16} />} onClick={() => setAway(true)}>{T.away}</NeuronButton>
      </header>
      <div className="pr-tasks__body">
        {(!phone || !place.id) && list}
        {(!phone || place.id) && one}
      </div>
      {away && <AbsenceDialog me={me} onClose={() => setAway(false)} onMessage={(text) => showToast(text)} />}
      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
