import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Ellipsis, Pause, Pencil, Play, RotateCcw, Trash2 } from 'lucide-react';
import { NeuronAlert, NeuronBadge, NeuronButton } from 'neudela';
import DetailHeader from '../components/detail/DetailHeader';
import type { ToastSeverity } from '../components/Toast';
import { formatDateTime, formatRelativeTime } from '../components/list-table/format';
import { CURRENCY } from '../portal/components';
import { usePlace } from '../resource/place';
import { getErrorMessage, isAborted } from '../service/api';
import { arrange } from './arrange';
import { Shown } from './Bar';
import { contextOf } from './check';
import { Question } from './dialogs';
import { Counts, STATE_VARIANT, dayOf, startsOf } from './FlowList';
import { kindsOf } from './kinds';
import Listing from './Listing';
import Picture from './Picture';
import Publish from './Publish';
import { Box, Tool } from './parts/bits';
import { problemWords } from './say';
import { flows } from './service';
import { Story } from './Summary';
import type { Catalog, FlowDocument, FlowInfo, Version } from './types';
import { useShown, useWidth } from './useDesk';
import { SCREEN } from './words';
import { WORDS } from './text';
import './flow.css';

const T = SCREEN.home;

/** One flow: what it does, how it is, and its versions. */
export default function FlowHome({ info, catalog, reload, rights, onMessage }: Readonly<{ info: FlowInfo; catalog: Catalog | null; reload: () => Promise<void>; rights: { update: boolean; publish: boolean }; onMessage: (message: string, severity?: ToastSeverity) => void }>) {
  const { go, listHref, name } = usePlace();
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root);
  const [shown, setShown] = useShown(width <= 640);
  useEffect(() => { name?.(info.title); return () => name?.(undefined); }, [name, info.title]);
  const kinds = useMemo(() => kindsOf([], catalog), [catalog]);

  // ── the version that is looked at ──
  const now = info.version?.number;
  const [seen, setSeen] = useState<number | undefined>(undefined);
  const number = seen ?? now;
  const [state, setState] = useState<{ document?: FlowDocument; error?: string }>({});
  useEffect(() => {
    const request = new AbortController();
    setState({});
    (number ? flows.version(info.id, number, request.signal) : flows.draft(info.id, request.signal)).then((v) => setState({ document: v.document }), (err: unknown) => { if (!isAborted(err)) setState({ error: getErrorMessage(err) }); });
    return () => request.abort();
  }, [info.id, number]);
  const ctx = useMemo(() => state.document && contextOf(catalog, state.document, { kinds, currency: CURRENCY }), [state.document, catalog, kinds]);
  const p = useMemo(() => ctx && arrange(ctx.graph, { heightOf: () => 72, folded: new Set(ctx.graph.document.view?.folded ?? []) }), [ctx]);
  const [picked, setPicked] = useState<string>();

  // ── its versions ──
  const [versions, setVersions] = useState<{ all: Version[]; total: number }>({ all: [], total: 0 });
  const [most, setMost] = useState(20);
  useEffect(() => {
    if (!now) return undefined;
    const request = new AbortController();
    flows.versions(info.id, { limit: most }, request.signal).then(({ data, total }) => setVersions({ all: data, total }), () => {});
    return () => request.abort();
  }, [info.id, now, most]);

  const [asked, setAsked] = useState<'pause' | 'resume' | 'drop-held' | 'drop' | { again: number; offered?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const run = useCallback(async (act: () => Promise<unknown>) => {
    setBusy(true);
    try { await act(); setAsked(null); await reload(); } catch (err) { onMessage(getErrorMessage(err), 'error'); setAsked(null); } finally { setBusy(false); }
  }, [reload, onMessage]);
  const build = () => go({ id: info.id, form: 'build' });
  const held = info.runs?.held ?? 0;
  const paused = info.state === 'paused';

  return (
    <div ref={root} className="lab-page fw">
      <DetailHeader
        breadcrumbs={[{ label: SCREEN.title, href: listHref, onClick: () => go({}) }, { label: info.title }]}
        title={info.title}
        badges={<NeuronBadge variant={STATE_VARIANT[info.state] ?? 'gray'} size="sm" pill>{T.state[info.state] ?? info.state}</NeuronBadge>}
        description={info.description ?? startsOf(info)}
        actions={(
          <>
            {rights.publish && now && (paused
              ? <NeuronButton variant="secondary" leadingIcon={<Play size={16} />} onClick={() => (held ? setAsked('resume') : void run(() => flows.resume(info.id)))}>{T.resume}</NeuronButton>
              : <NeuronButton variant="secondary" leadingIcon={<Pause size={16} />} onClick={() => setAsked('pause')}>{T.pause}</NeuronButton>)}
            <NeuronButton variant="primary" leadingIcon={<Pencil size={16} />} onClick={build}>{!rights.update ? SCREEN.look : info.draft ? SCREEN.goOn : SCREEN.build}</NeuronButton>
            {(now || (info.draft && rights.update)) && (
              // eslint-disable-next-line jsx-a11y/no-static-element-interactions
              <span className="fw-menu" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false); }} onKeyDown={(e) => { if (e.key === 'Escape') setMenu(false); }}>
                <Tool icon={Ellipsis} label={T.more} aria-expanded={menu} onClick={() => setMenu(!menu)} />
                {menu && (
                  <div className="fw-menu__list">
                    {now && <button type="button" onClick={() => { setMenu(false); void download(info.id, number ?? now, onMessage); }}><Download size={16} aria-hidden="true" />{T.export}</button>}
                    {info.draft && now && rights.update && <button type="button" className="is-danger" onClick={() => { setMenu(false); setAsked('drop'); }}><Trash2 size={16} aria-hidden="true" />{T.drop}</button>}
                  </div>
                )}
              </span>
            )}
          </>
        )}
      />
      <div className="fw-notes">
        {info.state === 'broken' && <NeuronAlert variant="danger" title={T.state.broken} description={<>{T.broken}{ctx && info.problems?.length ? <> {problemWords(ctx, info.problems[0])}</> : null}</>} actions={rights.update ? [{ label: SCREEN.build, onClick: build }] : undefined} />}
        {paused && <NeuronAlert variant="warning" title={T.state.paused} description={T.paused(held)} />}
        {info.state === 'draft' && <NeuronAlert variant="info" title={T.state.draft} description={T.fresh} />}
        {info.offered && <NeuronAlert variant="info" title={T.offered} actions={[{ label: T.offeredLook, onClick: () => setSeen(info.offered!.number) }]} />}
        {info.draft && now && <NeuronAlert variant="info" title={T.draft(info.draft.changedBy?.name ?? SCREEN.clash.somebody, formatRelativeTime(info.draft.changedAt))} actions={[{ label: rights.update ? SCREEN.goOn : SCREEN.changes.title, onClick: () => go({ id: info.id, form: 'build', ...(rights.update ? {} : { tab: 'changes' }) }) }]} />}
      </div>
      <div className="fw-home">
        <section className="fw-pane" aria-label={SCREEN.steps}>
          <div className="fw-pane__head">
            <h2>{seen !== undefined && seen !== now ? T.seeing(seen) : now ? T.version(now) : SCREEN.draft}</h2>
            {seen !== undefined && seen !== now && <button type="button" className="fw-link" onClick={() => setSeen(undefined)}><ArrowLeft size={14} aria-hidden="true" style={{ verticalAlign: -2 }} /> {T.seeNow}</button>}
            {seen !== undefined && seen === info.offered?.number && rights.publish && <NeuronButton size="sm" variant="primary" onClick={() => setAsked({ again: seen, offered: true })}>{SCREEN.out.offeredDo}</NeuronButton>}
            <Shown shown={shown} onChange={setShown} />
          </div>
          {state.error && <Box tone="bad">{state.error}</Box>}
          {!ctx && !state.error && <div className="fw-canvas"><div className="fw-skel" style={{ flex: 1, borderRadius: 0 }} /></div>}
          {ctx && p && <div className="fw-desk">{shown === 'picture' ? <Picture key={number} ctx={ctx} p={p} label={SCREEN.steps} picked={picked} onPick={setPicked} whole /> : <div className="fw-canvas"><Listing ctx={ctx} p={p} label={SCREEN.steps} picked={picked} onPick={setPicked} /></div>}</div>}
        </section>
        <div className="fw-side">
          <section className="fw-pane" aria-label={WORDS.story.title}>
            <div className="fw-pane__head"><h2>{WORDS.story.title}</h2></div>
            <div className="fw-pane__body">{ctx && p ? <Story ctx={ctx} p={p} picked={picked} onPick={setPicked} /> : <div className="fw-skel" style={{ height: 160 }} />}{now && <div style={{ marginTop: 16 }}>{info.description && info.start?.nextAt && <p className="fw-muted">{T.next(formatDateTime(info.start.nextAt))}</p>}<Counts runs={info.runs} /></div>}</div>
          </section>
          {now && (
            <section className="fw-pane" aria-label={T.versions}>
              <div className="fw-pane__head"><h2>{T.versions}</h2></div>
              <div className="fw-pane__body">
                <ol className="fw-versions">
                  {versions.all.map((v) => (
                    <li key={v.number}>
                      <div>
                        <strong>{T.version(v.number)}</strong>{v.number === now && <> <NeuronBadge variant="success" size="sm" pill>{T.inForce}</NeuronBadge></>}
                        <small>{dayOf(v.publishedAt)}{v.source === 'yaml' ? `, ${T.app}` : v.publishedBy ? `, ${T.by(v.publishedBy.name)}` : ''}</small>
                        {v.note && <p>{v.note}</p>}
                      </div>
                      {v.number !== number && <button type="button" className="fw-link" onClick={() => setSeen(v.number === now ? undefined : v.number)}>{T.see}</button>}
                      {v.number !== now && v.number === seen && rights.publish && <Tool icon={RotateCcw} size={16} label={T.again} onClick={() => setAsked({ again: v.number })} />}
                    </li>
                  ))}
                </ol>
                {versions.all.length < versions.total && <button type="button" className="fw-add" onClick={() => setMost(most + 20)}>{SCREEN.all.more}</button>}
              </div>
            </section>
          )}
        </div>
      </div>
      {asked === 'pause' && <Question title={T.pauseTitle(info.title)} body={T.pauseBody} act={T.pause} busy={busy} onAct={() => { void run(() => flows.pause(info.id)); }} onClose={() => setAsked(null)} />}
      {asked === 'resume' && <Question title={T.resumeTitle(info.title)} body={T.resumeBody(held)} act={T.resumeStart} busy={busy} onAct={() => { void run(() => flows.resume(info.id, { held: 'start' })); }} onClose={() => setAsked(null)}><button type="button" className="fw-link" onClick={() => setAsked('drop-held')}>{T.resumeDrop}</button></Question>}
      {asked === 'drop-held' && <Question danger title={T.resumeTitle(info.title)} body={T.resumeBody(held)} act={T.resumeDrop} ask={T.reason} busy={busy} onAct={(reason) => { void run(() => flows.resume(info.id, { held: 'drop', reason })); }} onClose={() => setAsked(null)} />}
      {asked === 'drop' && <Question danger title={T.drop} body={T.dropBody} act={T.drop} busy={busy} onAct={() => { void run(async () => flows.drop(info.id, await flows.draft(info.id))); }} onClose={() => setAsked(null)} />}
      {typeof asked === 'object' && asked && ctx && <Publish ctx={ctx} info={info} again={asked.again} offered={asked.offered} onClose={() => setAsked(null)} onDone={(v) => { setAsked(null); setSeen(undefined); onMessage(SCREEN.out.done(v.number)); void reload(); }} />}
    </div>
  );
}

/** A version as a file, for whoever keeps the flow with the source of the app. */
async function download(id: string, number: number, onMessage: (message: string, severity?: ToastSeverity) => void) {
  try {
    const answer = await fetch(`${import.meta.env.VITE_API_BASE_URL ?? ''}${flows.exportAt(id, number)}`);
    if (!answer.ok) throw new Error(String(answer.status));
    const address = URL.createObjectURL(await answer.blob());
    Object.assign(document.createElement('a'), { href: address, download: `${id}.flow.yaml` }).click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
  } catch {
    onMessage(SCREEN.all.one, 'error');
  }
}
