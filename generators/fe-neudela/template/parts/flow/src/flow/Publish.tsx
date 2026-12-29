import { useEffect, useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { NeuronButton } from 'neudela';
import Dialog from '../components/Dialog';
import { ApiError, getErrorMessage } from '../service/api';
import { DifferenceList, useVersion } from './Changes';
import { contextOf } from './check';
import { differences, noteOf } from './compare';
import { arrange } from './arrange';
import { Box, Section } from './parts/bits';
import { problemWords, startWords, titleOf } from './say';
import type { Ctx } from './say';
import { flows } from './service';
import { Story } from './Summary';
import type { FlowInfo, Problem, Version } from './types';
import { WORDS } from './text';
import { SCREEN } from './words';
import './flow.css';

const T = SCREEN.out;

/** What is said when the service does not publish it, and what somebody else has done meanwhile. */
export function refusal(ctx: Ctx, err: unknown): { words: string; newest?: number } {
  if (!(err instanceof ApiError)) return { words: getErrorMessage(err) };
  const R = WORDS.refused;
  const params = (err.problems?.[0]?.params ?? {}) as Record<string, any>;
  switch (err.problem) {
    case 'rights': return { words: R.rights(WORDS.list((err.problems ?? []).map((p) => `“${titleOf(ctx.graph.steps.get(String((p.params as Record<string, any> | undefined)?.step ?? p.path))) }”`))) };
    case 'behind': return { words: R.behind(params.by?.name ?? '', String(params.newest)), newest: Number(params.newest) };
    case 'problems': return { words: R.problems };
    case 'unchanged': return { words: R.unchanged };
    case 'exists': return { words: R.exists };
    case 'shape': return { words: R.shape };
    case 'changed': return { words: R.changed };
    default: return { words: err.message };
  }
}

/** A flow is published: what has changed, what happens then, and a word about it for later. `again` = an older version. */
export default function Publish({ ctx, info, seen, again, offered, warnings = [], onClose, onDone, onProblems, onChanged, onChanges }: Readonly<{
  ctx: Ctx;
  info: FlowInfo;
  /** The draft that is published. */
  seen?: object;
  /** Instead of the draft: this version once more. */
  again?: number;
  /** …which is the one the app came with. */
  offered?: boolean;
  /** What is good to know about it. */
  warnings?: Problem[];
  onClose: () => void;
  onDone: (version: Version) => void;
  onProblems?: (all: Problem[]) => void;
  onChanged?: () => void;
  onChanges?: () => void;
}>) {
  const now = info.version?.number ?? 0;
  const { document } = useVersion(info);
  const was = useMemo(() => (document ? contextOf(ctx.catalog, document, ctx) : null), [ctx, document]);
  const all = useMemo(() => (was ? differences(was.graph.document, ctx.graph.document, ctx.kinds) : []), [was, ctx]);
  const [note, setNote] = useState<string | null>(null);
  const written = note ?? (again ? T.againDo(again) : was ? noteOf(ctx, was, all) : '');
  const [state, setState] = useState<{ busy: boolean; error?: string; newest?: number }>({ busy: false });
  const key = useRef(crypto.randomUUID());
  const running = (info.runs?.running ?? 0) + (info.runs?.waiting ?? 0) + (info.runs?.attention ?? 0) + (info.runs?.undoing ?? 0);
  useEffect(() => { key.current = crypto.randomUUID(); }, [written]);

  const publish = async (over?: number) => {
    setState({ busy: true });
    try {
      onDone(await flows.publish(info.id, { note: written.trim(), ...(again ? { version: again } : {}), ...(over ? { over } : {}), ...(offered ? { offered: true } : {}) }, over ? crypto.randomUUID() : key.current, again ? undefined : seen));
    } catch (err) {
      const problem = err instanceof ApiError ? err.problem : undefined;
      if (problem === 'problems' && onProblems) { onProblems((err as ApiError).problems as unknown as Problem[]); return; }
      if (problem === 'changed' && onChanged) { onChanged(); return; }
      const { words, newest } = refusal(ctx, err);
      setState({ busy: false, error: words, newest });
    }
  };

  return (
    <Dialog
      open onClose={() => { if (!state.busy) onClose(); }} size="lg" className="fw-dialog" showCloseButton={false}
      title={offered ? T.offered : again ? T.again(again) : T.title(now + 1)}
      description={again && !offered ? T.againBody(again, now + 1) : undefined}
      footer={(
        <div className="lab-modal-actions">
          <NeuronButton variant="secondary" disabled={state.busy} onClick={onClose}>{SCREEN.cancel}</NeuronButton>
          {state.newest !== undefined
            ? <>{onChanges && <NeuronButton variant="secondary" onClick={onChanges}>{T.behind.look}</NeuronButton>}<NeuronButton variant="primary" loading={state.busy} disabled={state.busy} onClick={() => { void publish(state.newest); }}>{T.behind.over(state.newest)}</NeuronButton></>
            : <NeuronButton variant="primary" loading={state.busy} disabled={state.busy} onClick={() => { void publish(); }}>{offered ? T.offeredDo : again ? T.againDo(again) : SCREEN.publishDraft(now + 1)}</NeuronButton>}
        </div>
      )}
    >
      <div className="fw">
        {state.error && <Box tone="bad">{state.error}</Box>}
        <Section title={now ? T.changed(now) : T.first}>
          {document === undefined ? <div className="fw-skel" style={{ height: 80 }} /> : was ? (all.length ? <DifferenceList ctx={ctx} was={was} all={all} /> : <p className="fw-muted">{SCREEN.changes.none(now)}</p>) : <Story ctx={ctx} p={arrange(ctx.graph, { heightOf: () => 72 })} />}
        </Section>
        <Section title={T.effect}>
          <Box tone="info" icon={Info}>{T.fresh(now + 1, startWords(ctx).title)}<br /><b>{running && now ? T.running(running, now) : T.noRunning}</b></Box>
        </Section>
        {warnings.length > 0 && <Section title={T.warnings}><ul className="bd-list">{warnings.slice(0, 5).map((p, i) => <li key={i}>{p.step ? `${titleOf(ctx.graph.steps.get(p.step))}: ` : ''}{problemWords(ctx, p)}</li>)}</ul></Section>}
        <Section title={T.note} more={T.noteHint}>
          <span className="fw-input"><textarea rows={3} aria-label={T.note} placeholder={T.notePlace} value={written} onChange={(e) => setNote(e.target.value)} /></span>
        </Section>
      </div>
    </Dialog>
  );
}
