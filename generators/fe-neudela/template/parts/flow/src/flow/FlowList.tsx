import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CirclePause, Hourglass, Play, Plus, Search, Undo2 } from 'lucide-react';
import { NeuronAlert, NeuronBadge, NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { OpenLink } from '../components/OpenLink';
import PageTitle from '../components/PageTitle';
import { formatDateRangeLabel, formatDateTime, formatRelativeTime } from '../components/list-table/format';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { usePlace } from '../resource/place';
import { isAborted } from '../service/api';
import { problemOf } from '../service/problem';
import { useExamples } from './Begin';
import { TileOf } from './parts/bits';
import { refusalWords } from './refused';
import { scheduleWords } from './say';
import { flows } from './service';
import type { FlowInfo, RunCounts } from './types';
import { SCREEN } from './words';
import './flow.css';

const T = SCREEN.all;
const H = SCREEN.home;
export const STATE_VARIANT = { draft: 'info', active: 'success', paused: 'gray', broken: 'error' } as const;
const PAGE = 24;

export const dayOf = (moment: string) => { const day = new Date(moment); day.setHours(0, 0, 0, 0); return formatDateRangeLabel(day, day); };
export const startsOf = ({ start }: FlowInfo) => (!start ? H.startsNot : start.kind === 'event' ? H.startsWith(start.title ?? start.event ?? '') : start.kind === 'manual' ? H.startsManual
  : start.schedule ? [scheduleWords(start.schedule), start.nextAt && H.next(formatDateTime(start.nextAt))].filter(Boolean).join('. ') : H.startsTime);

/** How many processes a flow has now, those that need somebody first. */
export function Counts({ runs }: Readonly<{ runs?: RunCounts }>) {
  const all = ([['attention', CircleAlert], ['waiting', Hourglass], ['running', Play], ['undoing', Undo2], ['held', CirclePause]] as const).filter(([k]) => (runs?.[k] ?? 0) > 0);
  return <ul className="fw-flow__counts">{all.length ? all.map(([k, Icon]) => <li key={k} className={k === 'attention' ? 'is-bad' : undefined}><Icon size={14} aria-hidden="true" />{H.now[k](runs![k])}</li>) : <li>{H.quiet}</li>}</ul>;
}

/** All flows of the app. */
export default function FlowList({ mayCreate }: Readonly<{ mayCreate: boolean }>) {
  const { place, go, up, hrefOf } = usePlace();
  const [words, setWords] = useState(place.list.search ?? '');
  const asked = useDebouncedValue(words.trim());
  const [state, setState] = useState<{ all: FlowInfo[]; total: number; loading: boolean; error?: unknown }>({ all: [], total: 0, loading: true });
  const [again, setAgain] = useState(0);
  const [most, setMost] = useState(PAGE);
  useEffect(() => {
    const request = new AbortController();
    setState((s) => ({ ...s, loading: true, error: undefined }));
    flows.list({ limit: most, ...(asked ? { q: asked } : {}) }, request.signal)
      .then(({ data, total }) => setState({ all: data, total, loading: false }))
      .catch((error: unknown) => { if (!isAborted(error)) setState((s) => ({ ...s, loading: false, error })); });
    return () => request.abort();
  }, [asked, most, again]);
  const { all, total, loading, error } = state;
  const create = mayCreate ? () => go({ form: 'new' }, { still: true }) : undefined;
  return (
    <div className="lab-page fw" aria-busy={loading}>
      <header className="lab-page__header">
        <div><PageTitle className="lab-page__title">{SCREEN.title}</PageTitle><p className="lab-page__subtitle">{SCREEN.about}</p></div>
        {create && <NeuronButton variant="primary" leadingIcon={<Plus size={16} />} onClick={create}>{SCREEN.create}</NeuronButton>}
      </header>
      {(total > 6 || words) && <div className="fw-tools"><label className="fw-find"><Search size={16} aria-hidden="true" /><input type="search" placeholder={T.search} aria-label={T.search} value={words} onChange={(e) => setWords(e.target.value)} /></label></div>}
      {!!error && <NeuronAlert variant="danger" title={T.failed} description={problemOf(error, SCREEN.title.toLowerCase()).message} actions={[{ label: SCREEN.retry, onClick: () => setAgain((n) => n + 1) }]} />}
      {loading && all.length === 0 && <div className="fw-cards">{[0, 1, 2].map((i) => <div key={i} className="fw-skel" style={{ height: 172 }} />)}</div>}
      {!loading && !error && all.length === 0 && (asked
        ? <p className="fw-muted" role="status">{T.noMatch(asked)}</p>
        : <div className="fw-empty"><TileOf type="action" icon="Workflow" /><h2>{T.empty}</h2><p>{T.emptyBody}</p>{create && <NeuronButton variant="primary" leadingIcon={<Plus size={16} />} onClick={create}>{SCREEN.create}</NeuronButton>}</div>)}
      <div className="fw-cards">
        {all.map((f) => (
          <article key={f.id} className="fw-flow">
            <div className="fw-flow__top">
              <TileOf type="action" icon="Workflow" />
              <div><h2><OpenLink href={hrefOf?.(f.id)} onOpen={() => go({ id: f.id })}>{f.title}</OpenLink></h2><p>{startsOf(f)}</p></div>
              <NeuronBadge variant={STATE_VARIANT[f.state] ?? 'gray'} size="sm" pill>{H.state[f.state] ?? f.state}</NeuronBadge>
            </div>
            {f.description && <p>{f.description}</p>}
            <p>{[f.version && `${H.version(f.version.number)}, ${dayOf(f.version.publishedAt)}`, f.draft && H.draft(f.draft.changedBy?.name ?? SCREEN.clash.somebody, formatRelativeTime(f.draft.changedAt)), f.offered && H.offered].filter(Boolean).join(' · ')}</p>
            {f.state !== 'draft' && <Counts runs={f.runs} />}
          </article>
        ))}
      </div>
      {all.length < total && <div style={{ textAlign: 'center' }}><NeuronButton variant="secondary" loading={loading} onClick={() => setMost(most + PAGE)}>{T.more}</NeuronButton></div>}
      {place.form === 'new' && mayCreate && <NewFlow onClose={up} onMade={(id) => go({ id, form: 'build' }, { replace: true })} />}
    </div>
  );
}

/** A new flow: its name, and what it begins as. */
function NewFlow({ onClose, onMade }: Readonly<{ onClose: () => void; onMade: (id: string) => void }>) {
  const F = SCREEN.fresh;
  const examples = useExamples();
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState<string>('');
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const name = useRef<HTMLInputElement>(null);
  const key = useRef(crypto.randomUUID());
  useEffect(() => { name.current?.focus(); }, []);
  const make = async () => {
    if (!title.trim()) { setState({ busy: false, error: F.nameless }); name.current?.focus(); return; }
    setState({ busy: true });
    const model = examples.find((f) => f.id === from);
    try {
      const made = await flows.create({ title: title.trim(), from: model ? { flow: model.id, version: model.version!.number } : 'empty' }, key.current);
      onMade(made.id);
    } catch (err) {
      key.current = crypto.randomUUID();
      setState({ busy: false, error: refusalWords(err) });
    }
  };
  const option = (id: string, t: string, hint: string) => <button key={id} type="button" role="radio" aria-checked={from === id} className="fw-opt" onClick={() => setFrom(id)}><TileOf type={id ? 'action' : 'end'} icon={id ? 'Workflow' : 'FilePlus2'} size={16} /><span><strong>{t}</strong><small>{hint}</small></span></button>;
  return (
    <Dialog open onClose={onClose} size="lg" className="fw-dialog" showCloseButton={false} title={F.title}
      footer={<div className="lab-modal-actions"><NeuronButton variant="secondary" disabled={state.busy} onClick={onClose}>{SCREEN.cancel}</NeuronButton><NeuronButton variant="primary" loading={state.busy} disabled={state.busy} onClick={() => { void make(); }}>{F.do}</NeuronButton></div>}
    >
      <form className="fw" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <label className="fw-field" style={{ display: 'block' }}><span className="fw-label">{F.name}<i aria-hidden="true">*</i></span><span className={`fw-input${state.error ? ' is-empty' : ''}`}><input ref={name} value={title} placeholder={F.nameHint} maxLength={200} aria-invalid={!!state.error} onChange={(e) => { setTitle(e.target.value); if (state.error) setState({ busy: false }); }} /></span></label>
        {state.error && <p role="alert" className="fw-eg" style={{ color: 'var(--color-danger)' }}>{state.error}</p>}
        <div className="fw-part" role="radiogroup" aria-label={F.from}>
          <h3>{F.from}</h3>
          {option('', F.empty, F.emptyHint)}
          {examples.map((f) => option(f.id, F.copy(f.title), f.description ?? startsOf(f)))}
        </div>
      </form>
    </Dialog>
  );
}
