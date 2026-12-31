import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { NeuronAlert } from 'neudela';
import type { NeuronTableColumn } from 'neudela';
import PageTitle from '../../components/PageTitle';
import { Toast, useToast } from '../../components/Toast';
import ListTable from '../../components/list-table/ListTable';
import type { FilterCondition, ListTableFilterField } from '../../components/list-table/types';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePlace } from '../../resource/place';
import { useAccess } from '../../service/access';
import type { ListQuery } from '../../resource/place';
import { apiGetList, ApiError, isAborted } from '../../service/api';
import { problemOf } from '../../service/problem';
import type { Problem } from '../../service/problem';
import { useBack } from '../availability';
import { FLOW } from '../components';
import { apiAt } from '../service';
import Act from './Act';
import Engine from './Engine';
import RunPage from './RunPage';
import Start from './Start';
import { RunStatus } from './marks';
import { RUNS, mayKnowFlows, runs } from './service';
import type { RunLine, Status } from './types';
import { CODE, W, aboutText, runSentence, statusWord, whenText } from './words';
import './runs.css';

// All processes at /run: a few at a time, filtered and counted by the service, the newest first. Which ones: those that
// go on, those that wait for somebody, those that ended. A process opens at /run/<id> (RunPage.tsx).

const R = W.run;
const PAGE = 25;
const STATUSES: Status[] = ['held', 'running', 'waiting', 'attention', 'undoing', 'completed', 'undone', 'cancelled'];
/** The quick choices above the list, and the statuses each is. */
const CHIPS: { key: keyof typeof R.chips; statuses: Status[] }[] = [
  { key: 'all', statuses: [] },
  { key: 'active', statuses: ['held', 'running', 'waiting', 'attention', 'undoing'] },
  { key: 'attention', statuses: ['attention'] },
  { key: 'running', statuses: ['running'] },
  { key: 'waiting', statuses: ['waiting'] },
  { key: 'ended', statuses: ['completed', 'undone', 'cancelled'] },
];
interface Known { id: string; title: string; start?: { title?: string | null } | null }

const valuesOf = (filters: FilterCondition[] = [], field: string) => filters.flatMap((f) => (f.field === field && f.type === 'is' ? f.values.map(String) : []));
/** What the service is asked, from what the list shows: everything but its page. */
function questionOf({ search, filters = [] }: ListQuery): Record<string, string | undefined> {
  const day = filters.find((f) => f.field === 'startedAt' && f.type === 'date') as Extract<FilterCondition, { type: 'date' }> | undefined;
  const next = (d: string) => { const x = new Date(`${d}T00:00`); x.setDate(x.getDate() + 1); return x.toISOString(); };
  return {
    q: search?.trim() || undefined,
    status: valuesOf(filters, 'status').join(',') || undefined,
    flow: valuesOf(filters, 'flow')[0],
    from: day?.from ? new Date(`${day.from}T00:00`).toISOString() : undefined,
    until: day?.to ? next(day.to) : undefined,
  };
}

/** What a process is at now, and since or until when. */
function nowOf(r: RunLine): { what: ReactNode; when: string } {
  const one = r.now.find((n) => n.state === 'stuck') ?? r.now.find((n) => n.waits) ?? r.now[0];
  // how it ended, and when below that: a whole sentence has no room here
  if (!one) return { what: r.endedAt ? r.ended?.title ?? statusWord(r) : '—', when: r.endedAt ? whenText(r.endedAt) : '' };
  const when = r.attention ? R.since(whenText(r.attention.since)) : one.waits?.due ? R.until(whenText(one.waits.due)) : R.since(whenText(r.changedAt));
  return { what: one.title, when };
}

export default function RunsPage() {
  const { place } = usePlace();
  const { toast, showToast, closeToast } = useToast();
  return (
    <>
      {place.id
        ? <RunPage key={place.id} id={place.id} act={(run, reload) => <Act run={run} reload={reload} onMessage={showToast} />} />
        : <RunList onMessage={showToast} />}
      <Toast toast={toast} onClose={closeToast} />
    </>
  );
}

function RunList({ onMessage }: Readonly<{ onMessage: (text: string, severity?: 'success' | 'error') => void }>) {
  const { place, go, hrefOf } = usePlace();
  const { may } = useAccess();
  const list = place.list;
  const [search, setSearch] = useState(list.search ?? '');
  const typed = useDebouncedValue(search, 300);
  const ask = useCallback((next: Partial<ListQuery>) => go({ list: { ...list, page: undefined, ...next } }, { replace: true, still: true }), [go, list]);
  useEffect(() => { if ((typed || undefined) !== list.search) ask({ search: typed || undefined }); }, [typed]);

  const [rows, setRows] = useState<RunLine[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [denied, setDenied] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [flows, setFlows] = useState<Known[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const back = useBack(RUNS.path);
  const page = list.page ?? 0;
  const size = list.pageSize ?? PAGE;
  const question = useMemo(() => questionOf(list), [list]);
  const key = JSON.stringify(question);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    runs.list({ ...question, offset: page * size, limit: size }, request.signal).then(
      ({ data, total: all }) => { setRows(data); setTotal(all); setProblem(null); setLoading(false); },
      (err: unknown) => {
        if (isAborted(err)) return;
        setLoading(false);
        if (err instanceof ApiError && err.kind === 'forbidden') setDenied(true);
        else setProblem(problemOf(err, R.noun[1]));
      },
    );
    return () => request.abort();
  }, [key, page, size, attempt, back]);

  // how many there are of each choice, with the rest of what is asked
  useEffect(() => {
    const request = new AbortController();
    const { status: _status, ...rest } = question;
    Promise.all(CHIPS.map((c) => runs.list({ ...rest, ...(c.statuses.length ? { status: c.statuses.join(',') } : {}), limit: 1 }, request.signal).then(({ total: n }) => [c.key, n] as const)))
      .then((all) => setCounts(Object.fromEntries(all)), () => {});
    return () => request.abort();
  }, [key, attempt, back]);

  // the flows, to choose from; whoever may not read them chooses from what the list has
  const listed = mayKnowFlows(may);
  useEffect(() => {
    if (!listed) return undefined;
    const request = new AbortController();
    apiGetList<Known>(`${apiAt(FLOW!)}/flow`, { limit: 100 }, request.signal).then(({ data }) => setFlows(data), () => setFlows(null));
    return () => request.abort();
  }, [listed]);
  const known = flows ?? [...new Map(rows.map((r) => [r.flow.id, { id: r.flow.id, title: r.flow.title }])).values()];
  const example = flows?.find((f) => f.start?.title)?.start?.title ?? null;

  const chosen = valuesOf(list.filters, 'status').sort().join(',');
  const chip = CHIPS.find((c) => [...c.statuses].sort().join(',') === chosen)?.key;
  const choose = (statuses: Status[]) => ask({ filters: [...(list.filters ?? []).filter((f) => f.field !== 'status'), ...(statuses.length ? [{ field: 'status', type: 'is' as const, values: statuses }] : [])] });

  const columns = useMemo<NeuronTableColumn<RunLine>[]>(() => [
    {
      key: 'number', label: R.columns.process, render: (_v, r) => (
        <span className="lt-cell-stack">
          <span className="lt-cell-stack__main">{r.number} {aboutText(r.about ?? null) || r.flow.title}</span>
          <span className="lt-cell-stack__sub">{r.flow.title}</span>
        </span>
      ),
    },
    {
      key: 'now', label: R.columns.now, width: 260, render: (_v, r) => {
        const { what, when } = nowOf(r);
        return <span className="lt-cell-stack"><span className="lt-cell-stack__main">{what}</span>{when && <span className="lt-cell-stack__sub">{when}</span>}</span>;
      },
    },
    { key: 'status', label: R.columns.status, width: 190, render: (_v, r) => <RunStatus run={r} /> },
  ], []);
  const filterFields = useMemo<ListTableFilterField[]>(() => [
    { key: 'status', label: R.columns.status, type: 'options', options: STATUSES.map((s) => ({ value: s, label: CODE.status[s] })) },
    ...(known.length > 1 ? [{ key: 'flow', label: R.columns.flow, type: 'options' as const, options: known.map((f) => ({ value: f.id, label: f.title })) }] : []),
    { key: 'startedAt', label: R.columns.started, type: 'date' },
  ], [known]);

  if (denied) return <div className="lab-page"><header className="lab-page__header"><PageTitle className="lab-page__title">{R.title}</PageTitle></header><NeuronAlert variant="warning" title={R.denied} /></div>;
  return (
    <div className="lab-page pr-runs">
      <header className="lab-page__header pr-runs__head">
        <PageTitle className="lab-page__title">{R.title}</PageTitle>
        {may(RUNS, 'start') && <Start onOpen={(id) => go({ id })} onStarted={(run) => { onMessage(W.start.started(run.number)); if (run.id) go({ id: run.id }); else setAttempt((n) => n + 1); }} />}
      </header>
      {may(RUNS, 'handle') && <Engine onChange={() => setAttempt((n) => n + 1)} onMessage={onMessage} />}
      <div className="pr-chips" role="radiogroup" aria-label={R.chipsLabel}>
        {CHIPS.map((c) => (
          <button key={c.key} type="button" role="radio" aria-checked={chip === c.key} className={`pr-chip${chip === c.key ? ' is-on' : ''}${c.key === 'attention' && counts.attention ? ' pr-chip--bad' : ''}`} onClick={() => choose(c.statuses)}>
            {R.chips[c.key]}{counts[c.key] !== undefined && <span className="pr-chip__count">{counts[c.key]}</span>}
          </button>
        ))}
      </div>
      <ListTable<RunLine>
        title={R.title}
        noun={R.noun}
        columns={columns}
        minTableWidth={640}
        rows={rows}
        rowKey="number"
        total={total}
        loading={loading}
        problem={problem}
        onRetry={() => setAttempt((n) => n + 1)}
        onRefresh={() => setAttempt((n) => n + 1)}
        compact
        onRowClick={(r) => r.id && go({ id: r.id })}
        rowHref={(r) => (r.id ? hrefOf?.(r.id) : undefined)}
        renderMobileCard={(r) => ({ id: String(r.number), title: `${r.number} ${aboutText(r.about ?? null) || r.flow.title}`, subtitle: runSentence(r), badge: <RunStatus run={r} /> })}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={R.search}
        sortOptions={[]}
        sort={null}
        onSortChange={() => {}}
        filterFields={filterFields}
        filters={list.filters ?? []}
        onFiltersChange={(filters) => ask({ filters: filters.length ? filters : undefined })}
        nameFilter={(attribute, values) => ({
          label: filterFields.find((f) => f.key === attribute)?.label ?? attribute,
          text: values.map((v) => (attribute === 'status' ? statusWord({ status: String(v) as Status }) : known.find((f) => f.id === v)?.title ?? String(v))).join(W.or),
        })}
        onClear={() => { setSearch(''); ask({ search: undefined, filters: undefined }); }}
        page={page}
        pageSize={size}
        pageSizeOptions={[25, 50, 100]}
        onPageChange={(p) => go({ list: { ...list, page: p || undefined } }, { replace: true })}
        onPageSizeChange={(n) => ask({ pageSize: n })}
        emptyTitle={list.search || list.filters?.length ? R.emptyFiltered : R.empty}
        emptyBody={list.search || list.filters?.length ? '' : R.emptyBody(example)}
      />
    </div>
  );
}
