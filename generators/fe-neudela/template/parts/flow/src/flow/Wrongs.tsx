import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { fixesOf } from './check';
import type { Fix } from './check';
import Panel from './Panel';
import { problemWords, titleOf } from './say';
import type { Ctx } from './say';
import type { Problem } from './types';
import { WORDS } from './text';

const T = WORDS.wrong;

/** What is not right yet, each with the button that puts it right. */
export function ProblemList({ ctx, problems, onFix }: Readonly<{ ctx: Ctx; problems: Problem[]; onFix?: (p: Problem, fix: Fix) => void }>) {
  return (
    <ul className="fw-wrongs">
      {problems.map((p, i) => {
        const Icon = p.level === 'error' ? TriangleAlert : Info;
        return (
          <li key={i} className={p.level === 'error' ? undefined : 'is-known'}>
            <strong><Icon size={16} aria-hidden="true" />{p.step ? titleOf(ctx.graph.steps.get(p.step)) : T.whole}</strong>
            <p>{problemWords(ctx, p)}</p>
            {onFix && <div className="fw-wrongs__acts">{fixesOf(ctx, p).map((f) => <NeuronButton key={f.label} size="sm" variant="secondary" onClick={() => onFix(p, f)}>{f.label}</NeuronButton>)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export default function Wrongs({ ctx, problems, onFix, onClose }: Readonly<{ ctx: Ctx; problems: Problem[]; onFix: (p: Problem, fix: Fix) => void; onClose: () => void }>) {
  const [wrong, others] = [problems.filter((p) => p.level === 'error'), problems.filter((p) => p.level !== 'error')];
  return (
    <Panel title={wrong.length ? T.title(wrong.length) : T.ready} sub={wrong.length ? T.before : undefined} sheet focusKey="wrong" sign={<span className="fw-tile"><CircleAlert size={18} aria-hidden="true" /></span>} onClose={onClose}>
      <ProblemList ctx={ctx} problems={wrong} onFix={onFix} />
      {others.length > 0 && <><h3 className="fw-h3" style={{ marginTop: wrong.length ? 24 : 0 }}>{T.known}</h3><ProblemList ctx={ctx} problems={others} onFix={onFix} /></>}
    </Panel>
  );
}
