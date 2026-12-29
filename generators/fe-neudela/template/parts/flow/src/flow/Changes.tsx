import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ArrowLeft, ArrowUpDown, Link, Pencil, Plus } from 'lucide-react';
import { NeuronBadge, NeuronButton } from 'neudela';
import { getErrorMessage, isAborted } from '../service/api';
import { arrange, CARD_HEIGHT, SAYS_HEIGHT } from './arrange';
import { Shown } from './Bar';
import { contextOf } from './check';
import { differenceWords, differences, reading } from './compare';
import type { Difference } from './compare';
import Listing from './Listing';
import Panel from './Panel';
import Picture from './Picture';
import type { Mark } from './Picture';
import { Box } from './parts/bits';
import { titleOf } from './say';
import type { Ctx } from './say';
import { flows } from './service';
import { START } from './types';
import type { FlowDocument, FlowInfo } from './types';
import type { ToastSeverity } from '../components/Toast';
import { WORDS } from './text';
import { SCREEN } from './words';
import type { View } from './useView';

const T = SCREEN.changes;
const KIND = WORDS.change.kind;
const VARIANT = { added: 'success', changed: 'info', moved: 'info', removed: 'gray' } as const;

/** The version in force, to compare with. undefined while it is read, null when there is none. */
export function useVersion(info: FlowInfo, number = info.version?.number): { document?: FlowDocument | null; error?: string } {
  const [state, setState] = useState<{ document?: FlowDocument | null; error?: string }>(number ? {} : { document: null });
  useEffect(() => {
    if (!number) return undefined;
    const request = new AbortController();
    flows.version(info.id, number, request.signal).then((v) => setState({ document: v.document }), (err: unknown) => { if (!isAborted(err)) setState({ error: getErrorMessage(err) }); });
    return () => request.abort();
  }, [info.id, number]);
  return state;
}

/** What differs, step by step, in sentences. */
export function DifferenceList({ ctx, was, all, onPick }: Readonly<{ ctx: Ctx; was: Ctx; all: Difference[]; onPick?: (id: string) => void }>) {
  const groups = useMemo(() => {
    const by = new Map<string, Difference[]>();
    for (const d of all) by.set(d.step ?? '', [...(by.get(d.step ?? '') ?? []), d]);
    return [...by];
  }, [all]);
  return (
    <ul className="fw-diff">
      {groups.map(([id, own]) => {
        const step = ctx.graph.steps.get(id) ?? was.graph.steps.get(id);
        const kind = own.find((d) => d.kind !== 'changed')?.kind ?? 'changed';
        const title = id === '' ? WORDS.wrong.whole : id === START ? WORDS.data.start : titleOf(step);
        const here = ctx.graph.steps.has(id);
        return (
          <li key={id}>
            <strong>{onPick && here ? <button type="button" className="fw-link" onClick={() => onPick(id)}>{title}</button> : title}<NeuronBadge variant={VARIANT[kind]} size="sm" pill>{KIND[kind]}</NeuronBadge></strong>
            <ul>{own.map((d, i) => <li key={i}>{differenceWords(ctx, was, d)}</li>)}</ul>
          </li>
        );
      })}
    </ul>
  );
}

const SIGN: Partial<Record<Difference['kind'], Mark>> = {
  added: { is: 'added', icon: Plus, words: KIND.added },
  changed: { is: 'changed', icon: Pencil, words: KIND.changed },
  moved: { is: 'moved', icon: ArrowUpDown, words: KIND.moved },
};

/** The draft beside the version in force: what has changed, in sentences and in the picture. */
export default function Changes({ ctx, info, head, root, narrow, covering, shown, onShown, rights, onBack, onPublish, onMessage, children }: Readonly<{
  ctx: Ctx; info: FlowInfo; head: ReactNode; root: RefObject<HTMLDivElement | null>; narrow: boolean; covering: boolean; shown: 'picture' | 'list'; onShown: (to: 'picture' | 'list') => void;
  rights: { publish: boolean };
  onBack: () => void;
  onPublish?: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
  children?: ReactNode;
}>) {
  const { document, error } = useVersion(info);
  const was = useMemo(() => (document ? contextOf(ctx.catalog, document, ctx) : null), [ctx, document]);
  const all = useMemo(() => (was ? differences(was.graph.document, ctx.graph.document, ctx.kinds) : []), [was, ctx]);
  const marks = useMemo(() => {
    const by = new Map<string, Mark>();
    for (const d of [...all].reverse()) if (d.step && SIGN[d.kind]) by.set(d.step, d.kind === 'changed' && by.get(d.step)?.is === 'moved' ? by.get(d.step)! : SIGN[d.kind]!);
    return by;
  }, [all]);
  const p = useMemo(() => arrange(ctx.graph, { heightOf: (id) => CARD_HEIGHT + (marks.has(id) ? SAYS_HEIGHT : 0) }), [ctx.graph, marks]);
  const mark = useCallback((id: string) => marks.get(id), [marks]);
  const first = useMemo(() => [START, ...reading(p)].find((id) => marks.has(id)), [p, marks]);
  const [picked, setPicked] = useState<string>();
  const view = useRef<View | null>(null);
  const show = (id: string) => { setPicked(id); view.current?.show(id, true); };
  const shared = { ctx, p, label: SCREEN.steps, picked, onPick: show, mark, begin: first };
  return (
    <div ref={root} className="lab-page fw fw--desk">
      {head}
      <div className="fw-bar">
        <NeuronButton variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={onBack}>{SCREEN.trial.back}</NeuronButton>
        <div className="fw-bar__end">
          <Shown shown={shown} onChange={onShown} />
          <NeuronButton className="fw-hide" variant="secondary" leadingIcon={<Link size={16} />} onClick={() => { void navigator.clipboard?.writeText(window.location.href).then(() => onMessage(SCREEN.copied)); }}>{T.link}</NeuronButton>
          {rights.publish && <NeuronButton variant="primary" disabled={!onPublish || (!!was && all.length === 0)} onClick={onPublish}>{SCREEN.publish}</NeuronButton>}
        </div>
      </div>
      <div className="fw-desk">
        {shown === 'picture' ? <Picture key={first ?? ''} {...shared} covered={covering && !narrow ? 388 : 0} viewRef={(v) => { view.current = v; }} /> : <Listing {...shared} />}
        <Panel half={narrow} title={T.title} sub={info.version ? T.from(info.version.number) : undefined}>
          {error && <Box tone="bad">{error}</Box>}
          {document === null && <p className="fw-muted">{T.first}</p>}
          {document === undefined && !error && <div className="fw-skel" style={{ height: 120 }} />}
          {was && (all.length ? <DifferenceList ctx={ctx} was={was} all={all} onPick={show} /> : <p className="fw-muted">{T.none(info.version!.number)}</p>)}
          {!rights.publish && <Box tone="info">{T.askFor}</Box>}
        </Panel>
      </div>
      {children}
    </div>
  );
}
