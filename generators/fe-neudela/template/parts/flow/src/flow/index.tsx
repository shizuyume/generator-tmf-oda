import { useCallback, useEffect, useState } from 'react';
import { NeuronAlert } from 'neudela';
import { Toast, useToast } from '../components/Toast';
import { usePlace } from '../resource/place';
import { useAccess } from '../service/access';
import { isAborted } from '../service/api';
import { problemOf } from '../service/problem';
import { TEXT } from '../text';
import Composer from './Composer';
import FlowHome from './FlowHome';
import FlowList from './FlowList';
import { FLOWS, catalog as readCatalog, flows } from './service';
import type { Catalog, Draft, FlowInfo } from './types';
import { SCREEN } from './words';
import './flow.css';

/** The flows of the app at /flow: all of them, one of them, and the place where one is put together. */
export default function FlowPage() {
  const { place, go } = usePlace();
  const { may, known } = useAccess();
  const { toast, showToast, closeToast } = useToast();
  // nothing is offered before the service has said what this person may do
  const rights = { update: known && may(FLOWS, 'update'), publish: known && may(FLOWS, 'publish') };
  return (
    <>
      {place.id ? <One key={place.id} id={place.id} building={place.form === 'build'} known={known} rights={rights} onMessage={showToast} onGone={() => go({}, { replace: true })} /> : <FlowList mayCreate={rights.update} />}
      <Toast toast={toast} onClose={closeToast} />
    </>
  );
}

function One({ id, building, known, rights, onMessage, onGone }: Readonly<{ id: string; building: boolean; known: boolean; rights: { update: boolean; publish: boolean }; onMessage: ReturnType<typeof useToast>['showToast']; onGone: () => void }>) {
  const [info, setInfo] = useState<FlowInfo | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [parts, setParts] = useState<{ catalog: Catalog | null; failed: boolean }>({ catalog: null, failed: false });
  /** Counts how often the flow was published or thrown away: then a draft begins anew. */
  const [round, setRound] = useState(0);

  const loadCatalog = useCallback(() => { setParts((p) => ({ ...p, failed: false })); readCatalog().then((c) => setParts({ catalog: c, failed: false }), () => setParts({ catalog: null, failed: true })); }, []);
  useEffect(loadCatalog, [loadCatalog]);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [now, own] = await Promise.all([flows.get(id, signal), building ? flows.draft(id, signal) : null]);
      setInfo(now);
      setDraft(own);
      setError(null);
    } catch (err) {
      if (!isAborted(err)) setError(err);
    }
  }, [id, building]);
  useEffect(() => {
    const request = new AbortController();
    setDraft(null);
    void load(request.signal);
    return () => request.abort();
  }, [load]);
  const reload = useCallback(async () => { await load(); setRound((n) => n + 1); }, [load]);

  if (error && !info) {
    const { message, canRetry, gone } = problemOf(error);
    return <div className="lab-page"><NeuronAlert variant="danger" title={SCREEN.all.one} description={gone ? SCREEN.all.gone : message} actions={[...(canRetry ? [{ label: SCREEN.retry, onClick: () => { void load(); } }] : []), { label: SCREEN.back, onClick: onGone }]} /></div>;
  }
  // the names of everything come from the catalog: without it a flow could not be read. What was kept on this
  // computer, and whether anything can be changed, depend on who is here: the composer reads them once
  if (!known || !info || (building && !draft) || (!parts.catalog && !parts.failed)) {
    return (
      <div className="lab-page fw" aria-busy="true">
        <span className="dt-sr-only" role="status">{TEXT.page.loading}</span>
        <div className="fw-skel" style={{ width: 280, height: 30 }} />
        <div className="fw-skel" style={{ height: 420 }} />
      </div>
    );
  }
  return building
    ? <Composer key={round} info={info} draft={draft!} catalog={parts.catalog} failed={parts.failed} onCatalog={loadCatalog} reload={reload} onMessage={onMessage} rights={rights} />
    : <FlowHome key={`${info.version?.number}`} info={info} catalog={parts.catalog} reload={reload} rights={rights} onMessage={onMessage} />;
}
