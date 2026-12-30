import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { ChevronLeft, History, ListOrdered, Workflow } from 'lucide-react';
import { NeuronAlert } from 'neudela';
import { DetailTabPanel, DetailTabs } from '../../components/detail/DetailTabs';
import type { DetailTab } from '../../components/detail/DetailTabs';
import PageTitle from '../../components/PageTitle';
import { loadAgain } from '../../fresh';
import { usePlace } from '../../resource/place';
import { ApiError, getErrorMessage, isAborted } from '../../service/api';
import { useBack } from '../availability';
import Cause from './Cause';
import { RecordName } from './Shown';
import { StepDetail, Timeline } from './Timeline';
import { RunStatus } from './marks';
import { RUNS, runs } from './service';
import type { LogLine, Run, RunStep } from './types';
import { W, logText, stepSentence, whenText } from './words';
import './runs.css';

// One process at /run/<id>: where it is and why, its steps as a timeline, the picture of its flow, and its history.
// Read again every 10 seconds while it goes on and the page is seen.

const R = W.run;
const AGAIN_MS = 10_000;

/** The picture of a process, where the app has the flow part (src/flow); without it the timeline says everything. */
type Picture = ComponentType<{ run: Run; picked?: string; onPick?: (step: string) => void; say?: (step: RunStep) => string | undefined }>;
const PICTURES = import.meta.glob<{ RunPicture: Picture }>('../../flow/run.tsx');
const drawn = PICTURES['../../flow/run.tsx'];
const RunPicture = drawn ? lazy(() => drawn().then((m) => ({ default: m.RunPicture })).catch(loadAgain)) : null;

function useRun(id: string) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<unknown>(null);
  const back = useBack(RUNS.path);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      setRun(await runs.get(id, signal));
      setError(null);
    } catch (err) {
      if (!isAborted(err)) setError(err);
    }
  }, [id]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load, back]);
  const over = !!run && (!!run.endedAt || ['completed', 'undone', 'cancelled'].includes(run.status));
  useEffect(() => {
    if (over) return undefined;
    const timer = setInterval(() => { if (!document.hidden) void load(); }, AGAIN_MS);
    return () => clearInterval(timer);
  }, [over, load]);
  return { run, error, reload: load };
}

function Log({ id }: Readonly<{ id: string }>) {
  const [lines, setLines] = useState<LogLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const request = new AbortController();
    runs.log(id, { limit: 500 }, request.signal).then(({ data }) => setLines(data), (err: unknown) => { if (!isAborted(err)) setError(getErrorMessage(err)); });
    return () => request.abort();
  }, [id]);
  if (error) return <NeuronAlert variant="danger" title={R.failed} description={error} />;
  if (!lines) return <div className="dt-skel dt-skel--card" aria-busy="true" />;
  return (
    <ol className="pr-log">
      {lines.map((l, i) => (
        <li key={i}><time dateTime={l.at}>{whenText(l.at)}</time><span>{logText(l)}</span></li>
      ))}
    </ol>
  );
}

/** The picture, and under it what the step picked in it was given and did: the same as in the timeline. */
function PictureTab({ run }: Readonly<{ run: Run }>) {
  const [picked, setPicked] = useState<string>();
  const step = picked ? run.steps.filter((s) => s.step === picked).at(-1) : undefined;
  if (!RunPicture) return null;
  return (
    <div className="pr-picture">
      <Suspense fallback={<div className="dt-skel dt-skel--card" aria-busy="true" />}>
        <RunPicture run={run} say={stepSentence} picked={picked} onPick={setPicked} />
      </Suspense>
      <div className="pr-picture__step" aria-live="polite">
        {step ? (
          <>
            <h3 className="pr-step__title">{step.title}</h3>
            <p className="pr-muted">{stepSentence(step)}</p>
            <StepDetail step={step} />
          </>
        ) : <p className="pr-muted">{R.pickStep}</p>}
      </div>
    </div>
  );
}

export default function RunPage({ id, act }: Readonly<{ id: string; /** What can be done about it, beside its cause (Act.tsx). */ act?: (run: Run, reload: () => Promise<void>) => ReactNode }>) {
  const { place, go, listHref } = usePlace();
  const { run, error, reload } = useRun(id);
  const [picked, setPicked] = useState<string>();
  const tabs: DetailTab[] = [
    { key: 'steps', label: R.tabs.steps, icon: <ListOrdered size={16} /> },
    ...(RunPicture && run?.document ? [{ key: 'picture', label: R.tabs.picture, icon: <Workflow size={16} /> }] : []),
    { key: 'log', label: R.tabs.log, icon: <History size={16} /> },
  ];
  const tab = tabs.find((t) => t.key === place.tab)?.key ?? 'steps';
  const back = <a className="pr-back" href={listHref} onClick={(e) => { e.preventDefault(); go({}); }}><ChevronLeft size={16} aria-hidden="true" />{R.back}</a>;

  if (!run) {
    if (error) {
      const kind = error instanceof ApiError ? error.kind : undefined;
      return (
        <div className="lab-page pr-run">
          {back}
          <NeuronAlert variant={kind === 'not-found' ? 'warning' : 'danger'} title={kind === 'not-found' ? R.gone : kind === 'forbidden' ? R.denied : R.failed} description={kind === 'not-found' || kind === 'forbidden' ? undefined : getErrorMessage(error)} actions={kind === 'not-found' || kind === 'forbidden' ? undefined : [{ label: R.retry, onClick: () => { void reload(); } }]} />
        </div>
      );
    }
    return (
      <div className="lab-page pr-run" aria-busy="true">
        {back}
        <div className="dt-skel dt-skel--title" />
        {[0, 1, 2, 3].map((i) => <div key={i} className="dt-skel dt-skel--text" />)}
      </div>
    );
  }
  const name = run.about?.name ?? run.flow.title;
  const started = run.startedBy && (run.startedBy.kind === 'event' ? R.started.event(run.startedBy.title ?? '') : run.startedBy.kind === 'flow' ? R.started.flow(run.startedBy.title ?? '') : run.startedBy.kind === 'schedule' ? R.started.schedule : R.started.manual(run.startedBy.who?.name ?? ''));
  return (
    <div className="lab-page pr-run">
      {back}
      <header className="pr-run__head">
        <div>
          <PageTitle className="lab-page__title">{run.number} <RecordName value={run.about} fallback={name} /></PageTitle>
          <p className="lab-page__subtitle">
            {run.flow.version ? R.version(run.flow.title, run.flow.version) : run.flow.title} · {R.began(whenText(run.startedAt))}{started ? ` · ${started}` : ''}
          </p>
        </div>
        <RunStatus run={run} />
      </header>
      {error !== null && <NeuronAlert variant="warning" size="sm" title={R.failed} description={R.later} />}
      <Cause run={run}>{act?.(run, () => reload())}</Cause>
      <DetailTabs idPrefix="run" ariaLabel={R.tabsLabel} tabs={tabs} value={tab} onChange={(key) => go({ id, tab: key === 'steps' ? undefined : key }, { replace: true, still: true })} />
      <DetailTabPanel idPrefix="run" tabKey={tab}>
        {tab === 'steps' && <Timeline run={run} picked={picked} onPick={setPicked} />}
        {tab === 'picture' && <PictureTab run={run} />}
        {tab === 'log' && <Log key={run.changedAt} id={run.id} />}
      </DetailTabPanel>
    </div>
  );
}
