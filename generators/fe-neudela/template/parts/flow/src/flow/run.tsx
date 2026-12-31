import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CircleDot, CircleSlash, CircleX, Hourglass, LoaderCircle, Minus, SkipForward, TriangleAlert, Undo2 } from 'lucide-react';
import { CURRENCY } from '../portal/components';
import { useAccess } from '../service/access';
import { arrange, CARD_HEIGHT, SAYS_HEIGHT } from './arrange';
import type { Line } from './arrange';
import { contextOf } from './check';
import { after } from './graph';
import { kindsOf } from './kinds';
import Picture from './Picture';
import type { Mark, Went } from './Picture';
import { exitsTaken, momentWords, stateOf, visitsOf } from './progress';
import type { Is } from './progress';
import { FLOWS, catalog as readCatalog } from './service';
import { START } from './types';
import type { Catalog, Run, RunStep } from './types';
import { WORDS } from './text';
import './flow.css';

// A process on the picture of the flow it follows: how far it is, what it waits for, and where it is stuck. The
// version of the flow is the one the process began with, whatever has been published since. What can be done about
// a process, and the sentences around it, are on the page of that process.

const ICON = { done: Check, here: LoaderCircle, waiting: Hourglass, stuck: TriangleAlert, refused: CircleX, undone: Undo2, undoing: Undo2, skipped: SkipForward, ahead: CircleDot, off: Minus, stop: CircleSlash } as const;

export function RunPicture({ run, picked, onPick, say }: Readonly<{ run: Run; picked?: string; onPick?: (step: string) => void; /** What is said about a step on its page: the picture then says the same. */ say?: (step: RunStep) => string | undefined }>) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const { may, known } = useAccess();
  // whoever may only look at processes does not get it: then the names of the steps have to do
  const allowed = known && may(FLOWS, 'read');
  useEffect(() => {
    if (!allowed) return undefined;
    let there = true;
    readCatalog().then((c) => { if (there) setCatalog(c); }, () => {});
    return () => { there = false; };
  }, [allowed]);
  const kinds = useMemo(() => kindsOf([], catalog), [catalog]);
  const ctx = useMemo(() => contextOf(catalog, run.document, { kinds, currency: CURRENCY }), [catalog, run.document, kinds]);
  const p = useMemo(() => arrange(ctx.graph, { heightOf: () => CARD_HEIGHT + SAYS_HEIGHT }), [ctx.graph]);
  const visits = useMemo(() => visitsOf(run), [run]);
  const over = !!run.endedAt || ['completed', 'undone', 'cancelled'].includes(run.status);

  /** What the process is at now, and what can still come after it. */
  const now = useMemo(() => [...visits].filter(([, all]) => ['ready', 'working', 'waiting', 'stuck'].includes(all.at(-1)!.state)).map(([id]) => id), [visits]);
  const ahead = useMemo(() => new Set(over || run.status === 'undoing' ? [] : now.length ? now.flatMap((id) => [...after(ctx.graph, id)]) : visits.size === 0 ? [...ctx.graph.reached] : []), [now, over, run.status, visits, ctx.graph]);

  const mark = useCallback((id: string): Mark => {
    const mine = (is: Is, words: string): Mark => ({ is, icon: ICON[is], words });
    if (id === START) {
      const stopped = run.ended?.by == null && run.document.stop?.some((s) => s.title && s.title === run.ended?.title);
      return stopped ? mine('stop', `${WORDS.run.stoppedBy(run.ended!.title!)}${run.endedAt ? ` ${momentWords(run.endedAt)}` : ''}`) : mine('done', WORDS.run.begun(momentWords(run.startedAt)));
    }
    const all = visits.get(id);
    if (!all) return ahead.has(id) ? mine('ahead', WORDS.run.ahead) : mine('off', WORDS.run.off);
    const { is, words } = stateOf(all);
    // the page of the process says what a step waits for; one that takes back others waits for nobody
    return mine(is, (all.at(-1)!.type === 'undo' ? undefined : say?.(all.at(-1)!)) ?? words);
  }, [visits, ahead, run, say]);

  const went = useCallback((line: Line): Went => {
    const taken = exitsTaken(run, line.from, visits.get(line.from));
    const names = line.exits.map((e) => e.name);
    const on = line.from === START ? visits.size > 0 || over : names.some((n) => taken.has(n));
    const there = !line.target || !ctx.graph.steps.has(line.target) || ctx.graph.steps.get(line.target)!.type === 'end' ? over || run.status === 'undoing' || run.status === 'attention' : visits.has(line.target);
    if (on && there && line.exits.some((e) => e.name !== 'next' || visits.get(line.from)?.at(-1)?.state !== 'working')) return 'on';
    // it may still go there
    if (!over && (now.includes(line.from) || ahead.has(line.from))) return undefined;
    return 'off';
  }, [run, visits, over, now, ahead, ctx.graph]);

  const T = WORDS.run;
  // what could not be taken back is over as a step, and is what somebody has to look at
  const first = [...visits].find(([id, all]) => p.places.has(id) && stateOf(all).is === 'stuck')?.[0] ?? now[0] ?? [...visits.keys()].filter((id) => p.places.has(id)).at(-1);
  return (
    <div className="lab-page fw">
      <div className="fw-run">
        <div className="fw-run__bar fw-legend">{([['done', 'done'], ['waiting', 'waiting'], ['stuck', 'stuck'], ['undone', 'undone'], ['ahead', 'ahead'], ['off', 'off']] as const).map(([is, key]) => { const Icon = ICON[is]; return <span key={is}><Icon size={14} aria-hidden="true" />{T.key[key]}</span>; })}</div>
        <Picture ctx={ctx} p={p} label={T.picture} picked={picked} onPick={onPick && ((id) => { if (id !== START) onPick(id); })} mark={mark} went={went} begin={picked ?? first} />
      </div>
    </div>
  );
}
