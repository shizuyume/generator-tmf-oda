import type { ReactNode } from 'react';
import { CircleAlert, Info } from 'lucide-react';
import type { Run } from './types';
import { W, causeText, runSentence } from './words';

// Where a process is, in a sentence, and when it waits for somebody, why and what can be done about it; how it ended,
// by whom, and what could not be taken back. What can be done is offered next to it (Act.tsx).

const R = W.run;

export default function Cause({ run, children }: Readonly<{ run: Run; children?: ReactNode }>) {
  const stuck = run.attention && run.steps.filter((s) => s.step === run.attention!.step && s.state === 'stuck').at(-1);
  if (run.attention) {
    const { cause, todo } = causeText(run.attention.code, run.attention.params, stuck ? stuck.attempts : undefined);
    return (
      <section className="pr-cause pr-cause--bad" aria-label={runSentence(run)}>
        <h2 className="pr-cause__title"><CircleAlert size={18} aria-hidden="true" />{runSentence(run)}</h2>
        <p className="pr-cause__why">{cause}</p>
        {todo && <p className="pr-cause__todo">{todo}</p>}
        {children}
      </section>
    );
  }
  const left = run.ended?.left ?? [];
  return (
    <section className="pr-cause" aria-label={runSentence(run)}>
      <h2 className="pr-cause__title"><Info size={18} aria-hidden="true" />{runSentence(run)}</h2>
      {run.ended?.by && <p className="pr-cause__why">{R.endedBy(run.ended.by.name ?? '', run.ended.reason ?? null)}</p>}
      {left.length > 0 && <p className="pr-cause__why">{R.left}: {left.map((l) => `${l.title}${l.why ? ` (${l.why})` : ''}`).join('; ')}</p>}
      {children}
    </section>
  );
}
