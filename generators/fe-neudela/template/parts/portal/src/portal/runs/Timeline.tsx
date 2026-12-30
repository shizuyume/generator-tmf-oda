import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PAGES } from '../../app/pages';
import { FLOW } from '../components';
import { Facts } from './Shown';
import { StepMark } from './marks';
import type { Run, RunStep } from './types';
import { CODE, W, becauseText, causeText, fill, stepSentence, whenText } from './words';

// A process step by step, as it went: ways that went on at the same time under their own titles, the steps of every
// line of a list folded under the step that did them, another flow as a link to its process. A step opens to what it
// was given and gave, why a way was chosen, who decided, and what became of taking it back.

const R = W.run;
/** A long process shows its beginning and its end; the middle is folded. */
const MOST = 50;
const EDGE = 20;

/** Which way of which step that splits a step is on, from the flow the process follows. */
function waysOf(run: Run): Map<string, { split: string; way: number; title: string }> {
  const out = new Map<string, { split: string; way: number; title: string }>();
  const all = run.document?.steps ?? [];
  const steps = new Map(all.map((s) => [s.id, s]));
  for (const s of all) {
    if (s.type !== 'parallel') continue;
    ((s.branches as { title?: string; next?: string }[] | undefined) ?? []).forEach((b, way) => {
      const seen = new Set<string>();
      const walk = (id: string | undefined) => {
        if (!id || seen.has(id) || id === s.join || !steps.has(id)) return;
        seen.add(id);
        if (!out.has(id)) out.set(id, { split: s.id, way, title: b.title ?? String(way + 1) });
        const step = steps.get(id)!;
        for (const next of [step.next, ...Object.values((step.refused as Record<string, string>) ?? {}), ...((step.branches as { next?: string }[]) ?? []).map((x) => x.next), (step.otherwise as { next?: string })?.next, ...((step.outcomes as { next?: string }[]) ?? []).map((o) => o.next), step.do as string | undefined]) walk(next as string | undefined);
      };
      walk(b.next);
    });
  }
  return out;
}

/** What a step was given and did, and what became of it. */
export function StepDetail({ step, child }: Readonly<{ step: RunStep; child?: { id: string; number: number } }>) {
  const lines: ReactNode[] = [];
  if (step.problem && step.state === 'stuck') { const { cause, todo } = causeText(step.problem.code, step.problem.params, step.attempts); lines.push(<p key="cause" className="pr-note pr-note--warn"><span>{cause} {todo}</span></p>); }
  if (step.chose?.because?.length) {
    lines.push(
      <div key="why" className="pr-step__why">
        <strong>{R.because}</strong>
        <ul>{step.chose.because.map((b, i) => <li key={i}>{becauseText(b)}: {b.holds ? R.holds : R.holdsNot}</li>)}</ul>
      </div>,
    );
  }
  if (step.decided) lines.push(<p key="decided">{R.decided(step.decided.title, step.decided.by?.name ?? null)}{step.decided.insteadOf ? ` (${R.instead(step.decided.insteadOf.name ?? '')})` : ''}, {whenText(step.decided.at)}{step.decided.note ? <><br />{R.note}: {step.decided.note}</> : null}</p>);
  if (step.skipped) lines.push(<p key="skipped">{R.skipped(step.skipped.by?.name ?? null, step.skipped.reason ?? null)}, {whenText(step.skipped.at)}</p>);
  if (step.undo) lines.push(<p key="undo" className="pr-muted">{fill(CODE.undo[step.undo.state] ?? step.undo.state, { title: step.undo.title ?? '', why: step.undo.why ? `: ${step.undo.why}` : '', text: step.undo.text ?? '', at: step.undo.at ? whenText(step.undo.at) : '' })}</p>);
  if (child && FLOW) lines.push(<p key="child"><Link className="lab-relation" to={`${PAGES[`${FLOW}.run`]?.path ?? '/run'}/${encodeURIComponent(child.id)}`}>{R.child(child.number)}</Link></p>);
  if (step.input?.length) lines.push(<Fragment key="in"><h4 className="pr-step__h">{R.given}</h4><Facts shows={step.input} /></Fragment>);
  if (step.output?.length) lines.push(<Fragment key="out"><h4 className="pr-step__h">{R.gave}</h4><Facts shows={step.output} /></Fragment>);
  return lines.length ? <div className="pr-step__detail">{lines}</div> : null;
}

function Line({ step, open, onPick, child }: Readonly<{ step: RunStep; open: boolean; onPick?: (id: string) => void; child?: { id: string; number: number } }>) {
  const said = stepSentence(step);
  const at = step.endedAt ?? step.startedAt;
  const detail = <StepDetail step={step} child={child} />;
  const head = (
    <>
      <StepMark state={step.state} undo={step.undo?.state} />
      <span className="pr-step__title">{step.title}</span>
      {at && <time className="pr-step__at" dateTime={at}>{whenText(at)}</time>}
      {said && said !== step.title && <span className="pr-step__said">{said}</span>}
    </>
  );
  return (
    <li className={`pr-step pr-step--${step.state}`} data-step={step.step} data-type={step.type}>
      <details open={open} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) onPick?.(step.step); }}>
        <summary className="pr-step__head">{head}</summary>
        {detail ?? <p className="pr-muted pr-step__detail">{CODE.state[step.state]}</p>}
      </details>
    </li>
  );
}

export function Timeline({ run, picked, onPick }: Readonly<{ run: Run; picked?: string; onPick?: (id: string) => void }>) {
  const ways = useMemo(() => waysOf(run), [run]);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (picked) box.current?.querySelector(`[data-step="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [picked]);
  if (!run.steps.length) return <p className="pr-empty">{R.nothingYet}</p>;

  // the processes another flow began, in the order its steps did
  const children = new Map<string, { id: string; number: number }[]>();
  for (const c of run.children ?? []) children.set(c.flow.id, [...(children.get(c.flow.id) ?? []), c]);
  const childOf = (step: RunStep) => {
    const flow = run.document?.steps.find((s) => s.id === step.step)?.flow as string | undefined;
    return flow ? children.get(flow)?.shift() : undefined;
  };

  const main = run.steps.filter((s) => s.row === null || s.row === undefined || s.type === 'each');
  const rowsOf = (each: RunStep) => run.steps.filter((s) => s.row !== null && s.row !== undefined && reached(run, each.step, s.step));
  const shown = all || main.length <= MOST ? main : [...main.slice(0, EDGE), null, ...main.slice(-EDGE)];

  const line = (s: RunStep, i: number) => <Line key={`${s.step}-${s.visit ?? 1}-${s.row ?? 0}-${i}`} step={s} open={picked === s.step} onPick={onPick} child={childOf(s)} />;
  const out: ReactNode[] = [];
  const done = new Set<RunStep>();
  shown.forEach((s, i) => {
    if (s === null) { out.push(<li key="fold" className="pr-step pr-step--fold"><button type="button" className="dt-link" onClick={() => setAll(true)}>{R.folded(main.length - 2 * EDGE)}</button></li>); return; }
    if (done.has(s)) return;
    const way = ways.get(s.step);
    if (!way) {
      out.push(line(s, i));
      if (s.type === 'each') {
        const rows = rowsOf(s);
        rows.forEach((r) => done.add(r));
        if (rows.length) {
          out.push(
            <li key={`rows-${s.step}-${i}`} className="pr-step pr-step--rows">
              <details>
                <summary>{R.rows(s.title, s.rows?.done ?? rows.filter((r) => r.state === 'done').length, s.rows?.total ?? rows.length)}</summary>
                <ol className="pr-steps">{rows.map((r, j) => <Fragment key={j}><li className="pr-step__row">{R.rowOf(r.row!)}</li>{line(r, j)}</Fragment>)}</ol>
              </details>
            </li>,
          );
        }
      }
      return;
    }
    // the ways of a step that split, each under its own title
    const of = main.filter((x) => ways.get(x.step)?.split === way.split);
    of.forEach((x) => done.add(x));
    const titles = [...new Map(of.map((x) => [ways.get(x.step)!.way, ways.get(x.step)!.title])).entries()].sort(([a], [b]) => a - b);
    out.push(
      <li key={`ways-${way.split}-${i}`} className="pr-step pr-step--ways">
        {titles.map(([n, title]) => (
          <section key={n} className="pr-way" aria-label={title}>
            <h4 className="pr-way__title">{title}</h4>
            <ol className="pr-steps">{of.filter((x) => ways.get(x.step)!.way === n).map((x, j) => line(x, j))}</ol>
          </section>
        ))}
      </li>,
    );
  });
  return <ol ref={box} className="pr-steps">{out}</ol>;
}

/** Whether a step is done for each line of a list step: it can be reached from what that step does. */
function reached(run: Run, each: string, step: string): boolean {
  const steps = new Map((run.document?.steps ?? []).map((s) => [s.id, s]));
  const start = steps.get(each)?.do as string | undefined;
  const join = steps.get(each)?.join as string | undefined;
  const seen = new Set<string>();
  const walk = (id: string | undefined): boolean => {
    if (!id || seen.has(id) || id === join) return false;
    if (id === step) return true;
    seen.add(id);
    const s = steps.get(id);
    return !!s && [s.next, ...((s.branches as { next?: string }[]) ?? []).map((b) => b.next), (s.otherwise as { next?: string })?.next, ...((s.outcomes as { next?: string }[]) ?? []).map((o) => o.next)].some((n) => walk(n as string | undefined));
  };
  return walk(start);
}
