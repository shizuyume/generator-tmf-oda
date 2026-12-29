import { Fragment, useMemo } from 'react';
import { Activity, CornerDownRight, Lightbulb, Undo2 } from 'lucide-react';
import type { Arrangement } from './arrange';
import Panel from './Panel';
import { Box, TileOf } from './parts/bits';
import { story } from './say';
import type { Bit, Ctx, Told, ToldWay } from './say';
import type { FlowInfo } from './types';
import { WORDS, high } from './text';

const T = WORDS.story;

const Words = ({ says }: Readonly<{ says: Bit[] }>) => says.map((b, i) => <Fragment key={i}>{typeof b === 'string' ? b : <b>{b.b}</b>}</Fragment>);

/** The flow in sentences; each leads to its step. */
export function Story({ ctx, p, picked, onPick }: Readonly<{ ctx: Ctx; p: Arrangement; picked?: string; onPick?: (id: string) => void }>) {
  const told = useMemo(() => story(ctx, p), [ctx, p]);
  const branch = (w: ToldWay, i: number) => (
    <div key={i} className="fw-story__if">
      <CornerDownRight size={14} aria-hidden="true" />
      <div>
        {w.when && <span>{w.when} </span>}
        {w.steps.map((s, k) => (
          <Fragment key={s.step}>
            {k > 0 && ' '}
            {onPick ? <button type="button" className="fw-told" onClick={() => onPick(s.step)}><Words says={s.says} /></button> : <Words says={s.says} />}
            {s.ways.map(branch)}
          </Fragment>
        ))}
        {w.then && <span> {w.steps.length ? high(T.so(w.then)) : w.then}.</span>}
      </div>
    </div>
  );
  const line = (s: Told) => (
    <li key={s.step}>
      {onPick ? <button type="button" className={picked === s.step ? 'is-on' : undefined} onClick={() => onPick(s.step)}><Words says={s.says} /></button> : <p><Words says={s.says} /></p>}
      {s.ways.map(branch)}
    </li>
  );
  return (
    <>
      <h3 className="fw-h3">{told.intro}</h3>
      <ol className="fw-story">{told.steps.map(line)}</ol>
      {told.then && <p className="fw-muted">{high(T.so(told.then))}.</p>}
      {told.stops.map((s) => <Box key={s.when} icon={Undo2}><b>{s.when}</b><br />{s.then}</Box>)}
    </>
  );
}

/** What the panel says while nothing is picked. */
export default function Summary({ ctx, p, info, fixed, sheet, onPick, onClose }: Readonly<{ ctx: Ctx; p: Arrangement; info: FlowInfo; fixed: boolean; sheet: boolean; onPick: (id: string) => void; onClose?: () => void }>) {
  const running = (info.runs?.running ?? 0) + (info.runs?.waiting ?? 0) + (info.runs?.attention ?? 0) + (info.runs?.undoing ?? 0);
  return (
    <Panel title={T.title} sub={T.made} sign={<TileOf type="story" icon="ListChecks" />} rest sheet={sheet} onClose={sheet ? onClose : undefined}>
      <Story ctx={ctx} p={p} onPick={onPick} />
      {running > 0 && info.version && !fixed && <Box icon={Activity}>{T.running(running, info.version.number)}</Box>}
      {!fixed && <Box icon={Lightbulb}>{T.hint}</Box>}
    </Panel>
  );
}

