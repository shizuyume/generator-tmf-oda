import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CalendarClock, ChevronRight, CircleCheck, MapPin, UserRound } from 'lucide-react';
import { Link } from 'react-router';
import { NeuronAlert } from 'neudela';
import ReviewsWaiting from '../access/ReviewsWaiting';
import { itemsPage, waitingReviews } from '../access/waiting';
import type { WaitingReview } from '../access/waiting';
import { PAGES } from '../app/pages';
import { loadAgain, tryAgain } from '../fresh';
import { toAddress } from '../resource/address';
import type { ResourceConfig } from '../resource/types';
import { getErrorMessage, isAborted } from '../service';
import { useAccess } from '../service/access';
import { TEXT, capital } from '../text';
import { State } from './Head';
import { WORDS } from './text';
import { dueSaid, isPast, isToday, momentSaid } from './when';
import { listTasks } from './work';
import type { Task, Tasks, Wanted } from './work';
import './fill.css';

const T = WORDS.list;

/** Asked for at once, and again for each "more". */
const PAGE = 20;
/** Shown of a group that need not be read to its end. */
const GLANCE = 3;

/** The pages of the app. Only the one with the work is read, when this block is on the start page. */
const CONFIGS = import.meta.glob<{ config: ResourceConfig }>('../pages/*/config.ts');

interface Loaded extends Partial<Tasks> { error?: string; more: () => void; retry: () => void }

/** The work that fits, a page at a time; null = it is not asked for. It is read again when somebody comes back to the page. */
function useTasks(config: ResourceConfig, wanted: Wanted | null, latest = false): Loaded {
  const [state, setState] = useState<Partial<Tasks> & { error?: string }>({});
  const asked = wanted && JSON.stringify(wanted);
  const size = useRef(PAGE);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!asked) return;
    try {
      setState(await listTasks(config, JSON.parse(asked), { limit: size.current, latest }, signal));
    } catch (err) {
      if (!isAborted(err)) setState((before) => ({ ...before, error: getErrorMessage(err) }));
    }
  }, [config, asked, latest]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    const look = () => { if (document.visibilityState === 'visible') void load(request.signal); };
    document.addEventListener('visibilitychange', look);
    return () => {
      request.abort();
      document.removeEventListener('visibilitychange', look);
    };
  }, [load]);
  return {
    ...(asked ? state : { tasks: [], total: 0 }),
    more: () => { size.current += PAGE; void load(); },
    retry: () => { setState({}); void load(); },
  };
}

/** The access reviews that wait for a decision of this user; read again when somebody comes back to the page. */
function useReviews(items: ReturnType<typeof itemsPage>, me: string | undefined): { reviews?: WaitingReview[]; error?: string; retry: () => void } {
  const [state, setState] = useState<{ reviews?: WaitingReview[]; error?: string }>({});
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!items || !me) return;
    try {
      setState({ reviews: await waitingReviews(items, me, signal) });
    } catch (err) {
      if (!isAborted(err)) setState((before) => ({ ...before, error: getErrorMessage(err) }));
    }
  }, [items, me]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    const look = () => { if (document.visibilityState === 'visible') void load(request.signal); };
    document.addEventListener('visibilitychange', look);
    return () => {
      request.abort();
      document.removeEventListener('visibilitychange', look);
    };
  }, [load]);
  return { ...(items && me ? state : { reviews: [] }), retry: () => { setState({}); void load(); } };
}

function Card({ config, task: { name, title, place, status, due, opens, who }, to, person }: Readonly<{ config: ResourceConfig; task: Task; to: string; /** Whose work it is. */ person: boolean }>) {
  const early = opens && !isPast(opens);
  const finished = config.fill!.status.done === status || config.fill!.status.review === status;
  const late = isPast(due) && !finished;
  return (
    <li>
      {/* the way back is the way one came: to this list */}
      <Link className="fi-task" to={to} state={{ back: true }}>
        <span className="fi-task__main">
          <strong>{title}</strong>
          <span className="fi-task__facts">
            {place.length > 0 && <span><MapPin size={16} aria-hidden="true" />{place.join(' · ')}</span>}
            {person && who?.name && <span><UserRound size={16} aria-hidden="true" />{who.name}</span>}
            {due && !finished && <span className={late ? 'is-late' : undefined}><CalendarClock size={16} aria-hidden="true" />{capital(early ? T.from(momentSaid(opens)) : dueSaid(due))}</span>}
          </span>
          <State config={config} status={status} />
          <span className="dt-sr-only">{name}</span>
        </span>
        <ChevronRight size={20} aria-hidden="true" />
      </Link>
    </li>
  );
}

interface GroupProps {
  config: ResourceConfig;
  title: string;
  tone?: 'danger' | 'warning';
  tasks: Task[];
  /** How many there are in all; more than `tasks`: they are asked for when somebody wants to see them. */
  total?: number;
  /** Only the first are shown. */
  glance?: boolean;
  person?: boolean;
  to: (task: Task) => string;
  onMore?: () => void;
}

function Group({ config, title, tone, tasks, total = tasks.length, glance = false, person = false, to, onMore }: Readonly<GroupProps>) {
  const id = useId();
  const [count, setCount] = useState(glance ? GLANCE : Infinity);
  if (tasks.length === 0) return null;
  const shown = tasks.slice(0, count);
  const next = Math.min(total - shown.length, PAGE);
  return (
    <section className="fi-group" aria-labelledby={id}>
      <h2 id={id} className={tone && `is-${tone}`}>{title}<span className="fi-group__count" aria-hidden="true">{total}</span><span className="dt-sr-only">{T.count(total)}</span></h2>
      <ul>{shown.map((t) => <Card key={t.id} config={config} task={t} to={to(t)} person={person} />)}</ul>
      {next > 0 && <button type="button" className="fi-more" onClick={() => { if (tasks.length < shown.length + next) onMore?.(); setCount((n) => n + PAGE); }}>{T.more(next)}</button>}
    </section>
  );
}

function Work({ config, page }: Readonly<{ config: ResourceConfig; page: string }>) {
  const { me, may } = useAccess();
  const { status, who } = config.fill!;
  const { service, actions = [] } = config;
  const does = me !== undefined && may(service, 'fill');
  const checks = !!status.review && may(service, 'approve');
  // the step that gives work to somebody asks for whom
  const assign = actions.find((a) => a.form?.fields.some((f) => f.name === who));
  const assigns = !!assign && may(service, assign.name);

  const revise = useTasks(config, does && status.revise ? { status: [status.revise], who: me, open: true } : null);
  const open = useTasks(config, does ? { status: [status.open, status.filling], who: me, open: true } : null);
  const review = useTasks(config, checks ? { status: [status.review] } : null);
  const nobody = useTasks(config, assigns ? { status: [status.open, status.filling, status.revise], who: null } : null);
  const finished = useTasks(config, does ? { status: [status.review, status.done], who: me } : null, true);

  const items = itemsPage(may);
  const access = useReviews(items, me);

  const lists = [revise, open, review, nobody, finished];
  const failed = [...lists, access].filter((l) => l.error);
  const alert = failed.length > 0 && <NeuronAlert variant="danger" title={T.failed} description={failed[0].error} actions={[{ label: TEXT.problems.retry, onClick: () => failed.forEach((l) => l.retry()) }]} />;
  const unread = lists.some((l) => !l.tasks) || !(access.reviews ?? access.error);
  if (alert && unread) return alert;
  if (unread) return <div className="fi-tasks" aria-busy="true"><span className="dt-sr-only" role="status">{TEXT.page.loading}</span><div className="dt-skel dt-skel--text" /><div className="dt-skel fi-task__skel" /><div className="dt-skel fi-task__skel" /></div>;

  const late = open.tasks!.filter((t) => isPast(t.due));
  const begun = open.tasks!.filter((t) => !isPast(t.due) && (!t.opens || isPast(t.opens)));
  const today = begun.filter((t) => t.due && isToday(t.due));
  const later = open.tasks!.filter((t) => !late.includes(t) && !today.includes(t));
  // they are in the order of their time: what has not been read yet comes after the last one
  const last = [later, today, late].find((list) => list.length > 0);
  const upTo = (list: Task[]) => ({ tasks: list, total: list.length + (list === last ? open.total! - open.tasks!.length : 0), onMore: open.more });
  const waiting = review.tasks!.filter((t) => t.who?.id !== me); // nobody checks their own work
  const clear = [revise.tasks!, late, today, waiting, nobody.tasks!, access.reviews ?? []].every((list) => list.length === 0);

  const address = (form?: 'fill') => (t: Task) => `${PAGES[page].path}${toAddress({ id: t.id, form, list: {} })}`;
  const shared = { config, to: address('fill') };
  return (
    <div className="fi-tasks">
      {alert}
      <Group {...shared} title={T.revise} tone="warning" tasks={revise.tasks!} total={revise.total} onMore={revise.more} />
      <Group {...shared} title={T.late} tone="danger" {...upTo(late)} />
      <Group {...shared} title={T.today} {...upTo(today)} />
      {clear && <p className="fi-clear"><CircleCheck size={24} aria-hidden="true" />{does ? T.empty : T.nothing}</p>}
      <Group {...shared} title={T.review} tasks={waiting} total={review.total! - (review.tasks!.length - waiting.length)} glance person onMore={review.more} />
      <Group {...shared} title={T.nobody} tasks={nobody.tasks!} total={nobody.total} glance to={address()} onMore={nobody.more} />
      {items && <ReviewsWaiting items={items} reviews={access.reviews ?? []} />}
      <Group {...shared} title={clear ? T.next : T.later} {...upTo(later)} glance />
      <Group {...shared} title={T.finished} tasks={finished.tasks!.slice(0, GLANCE)} />
    </div>
  );
}

/** What there is to do for whoever is signed in, the most urgent first: their own work, what waits for their decision, and what nobody has been asked to do. */
export default function WorkBlock({ page }: Readonly<{ page: string }>) {
  const [config, setConfig] = useState<ResourceConfig | 'failed' | null>(null);
  useEffect(() => {
    let here = true;
    CONFIGS[`../pages${PAGES[page].path}/config.ts`]().catch(loadAgain).then((m) => { if (here) setConfig(m.config); }, () => { if (here) setConfig('failed'); });
    return () => { here = false; };
  }, [page]);
  if (config === 'failed') return <NeuronAlert variant="danger" title={T.failed} description={TEXT.page.help} actions={[{ label: TEXT.problems.retry, onClick: tryAgain }]} />;
  return config?.fill ? <Work config={config} page={page} /> : null;
}
