import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, CircleDot, CircleX, Info, Minus, Play, RotateCcw, Search, Undo2 } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { ApiError, getErrorMessage, isAborted } from '../service/api';
import { arrange, CARD_HEIGHT, SAYS_HEIGHT } from './arrange';
import type { Line } from './arrange';
import { Shown } from './Bar';
import { exampleFrom, fieldsRead, ownExample } from './example';
import type { Example, Examples } from './example';
import Listing from './Listing';
import Panel from './Panel';
import Picture from './Picture';
import type { Mark, Went } from './Picture';
import { Box, Section, Tile, TileOf } from './parts/bits';
import { NumberInput, Select, TextInput } from './parts/inputs';
import { ShownRows, becauseWords } from './parts/shows';
import { fixesOf } from './check';
import { at, lengthWords, problemWords, shown as shownWords, startWords, titleOf, whoWords } from './say';
import type { Ctx } from './say';
import { flows } from './service';
import { actionOf } from './sources';
import { START } from './types';
import type { Answer, FlowInfo, Money, Problem, Step, Tried } from './types';
import { WORDS, low } from './text';
import { SCREEN } from './words';
import type { View } from './useView';

// A flow is gone through with an example, and nothing is changed by it. The service answers with the whole way at
// once; going forth and back is only looking.

const T = SCREEN.trial;
type One = Tried['steps'][number];

/** Where a process would wait for somebody (flow-api.md, 8), and what of that the flow itself has to put right. */
const LACKS: Record<string, string> = { input: 'input-required', gone: 'action-gone' };
const WAITS = new Set(['no-answer', 'refused', 'not-allowed', 'chosen', 'nobody', 'undo-failed', 'too-long', 'internal']);
const lackWords = (ctx: Ctx, p: Problem) => (p.code === 'unclear' ? T.unclear(String(p.params?.title ?? '')) : problemWords(ctx, { ...p, code: LACKS[p.code] ?? p.code }));

export default function Trial({ ctx, info, head, root, narrow, covering, shown, onShown, sample, onBack, onFix }: Readonly<{
  ctx: Ctx; info: FlowInfo; head: ReactNode; root: RefObject<HTMLDivElement | null>; narrow: boolean; covering: boolean; shown: 'picture' | 'list'; onShown: (to: 'picture' | 'list') => void;
  sample: Examples;
  onBack: () => void;
  /** To the step where it cannot go on. */
  onFix: (step: string | null, field?: string) => void;
}>) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [example, setExample] = useState<Example | null>(null);
  const [picking, setPicking] = useState(false);
  const [state, setState] = useState<{ tried: Tried | null; loading: boolean; error?: string }>({ tried: null, loading: true });
  const [now, setNow] = useState(0);
  const began = sample.record ?? null;
  const needsNone = !ctx.graph.document.start?.event;
  const used = example ?? began ?? (sample.state !== 'loading' || needsNone ? exampleFrom(ctx, ownExample(ctx)) : null);
  const document = ctx.graph.document;
  const usedKey = used && JSON.stringify(used.raw);

  useEffect(() => {
    if (!usedKey) return undefined;
    const request = new AbortController();
    setState((s) => ({ ...s, loading: true, error: undefined }));
    flows.try(info.id, { document, start: JSON.parse(usedKey), answers }, request.signal)
      .then((tried) => setState({ tried, loading: false }))
      .catch((err: unknown) => { if (!isAborted(err)) setState({ tried: null, loading: false, error: err instanceof ApiError ? err.message : getErrorMessage(err) }); });
    return () => request.abort();
  }, [info.id, document, usedKey, answers]);

  const { tried } = state;
  /** What it goes past: the start, every step, and the end. */
  const way = useMemo(() => [START, ...(tried?.steps ?? []).map((s) => s.step), ...(tried?.end?.step ? [tried.end.step] : tried && !tried.end && tried.problems[0]?.step && tried.problems[0].step !== tried.steps.at(-1)?.step ? [tried.problems[0].step] : [])], [tried]);
  const last = way.length - 1;
  const here = Math.min(now, last);
  const id = way[here];
  const one = tried?.steps[here - 1];
  const step = ctx.graph.steps.get(id);
  const stuck = !!tried && !tried.end && here === last && !state.loading;

  const view = useRef<View | null>(null);
  const goTo = useCallback((i: number) => setNow(Math.max(0, i)), []);
  useEffect(() => { const c = way[here]; if (c) view.current?.show(c, false); }, [here, way]);

  // ── how things are, up to here ──
  const passed = useMemo(() => new Map(way.slice(0, here + 1).map((s, i) => [s, i])), [way, here]);
  const ahead = useMemo(() => new Set(way.slice(here + 1)), [way, here]);
  const said = useCallback((i: number): string => {
    if (i === 0) return used?.name ?? '';
    const s = tried?.steps[i - 1];
    if (!s) return '';
    if (s.kind === 'undo') return T.undone;
    if (s.refused) return `${WORDS.out.refused}: ${low(s.refused.title)}`;
    if (s.chose) return s.chose.title ?? WORDS.out.otherwise;
    if (s.outcome) return T.supposed(s.outcome.title);
    if (s.result === 'overdue') return T.supposed(T.overdue);
    if (s.result === 'failed') return T.supposed(T.failed);
    if (s.result === 'none') return T.none2;
    if (s.result === 'stopped') return T.stopped;
    if (s.result === 'stuck') return T.failed;
    return ctx.graph.steps.get(s.step)?.type === 'action' ? T.works : WORDS.run.doneOnly;
  }, [tried, used, ctx]);
  const mark = useCallback((x: string): Mark => {
    const i = passed.get(x);
    if (x === id) return stuck ? { is: 'wrong', icon: Info, words: SCREEN.trial.here } : { is: 'here', icon: Play, words: T.here };
    if (i !== undefined && tried?.steps[i - 1]?.kind === 'undo') return { is: 'undone', icon: Undo2, words: said(i) };
    if (i !== undefined) return tried?.steps[i - 1]?.refused ? { is: 'refused', icon: CircleX, words: said(i) } : { is: 'done', icon: Check, words: said(i) };
    return ahead.has(x) ? { is: 'ahead', icon: CircleDot, words: WORDS.run.ahead } : { is: 'off', icon: Minus, words: WORDS.run.off };
  }, [passed, id, ahead, said, stuck, tried]);
  const p = useMemo(() => arrange(ctx.graph, { heightOf: () => CARD_HEIGHT + SAYS_HEIGHT }), [ctx.graph]);
  /** Where on the way it is at a step of the flow: taking one back is none. */
  const along = useMemo(() => way.map((_, i) => i).filter((i) => tried?.steps[i - 1]?.kind !== 'undo'), [way, tried]);
  const went = useCallback((line: Line): Went => {
    for (let k = 1; k < along.length; k += 1) {
      const [from, to] = [along[k - 1], along[k]];
      if (way[from] === line.from && way[to] === line.target && exitTaken(line, tried?.steps[from - 1])) return to <= here ? 'on' : undefined;
    }
    // the last step leads to what every flow has: everything undone, or somebody
    const leads = tried?.end?.as === 'undone' ? 'undo' : tried && !tried.end ? 'attention' : undefined;
    if (leads && line.from === way[along.at(-1)!] && line.target === leads && here === last && exitTaken(line, tried?.steps[along.at(-1)! - 1])) return 'on';
    return 'off';
  }, [way, along, last, here, tried]);

  const steps = way.slice(0, here + 1);
  const shared = { ctx, p, label: SCREEN.steps, onPick: (x: string) => { const i = way.lastIndexOf(x); if (i >= 0) goTo(i); }, mark };
  const answer = (value: Answer) => { setAnswers((a) => ({ ...a, [id]: value })); };

  const body = picking
    ? <Picking ctx={ctx} sample={sample} onUse={(e) => { setExample(e); if (!e.own) sample.pick(e); setPicking(false); setNow(0); }} />
    : (
      <>
        {here === 0 ? <ShownRows rows={fieldsRead(ctx).filter(([k]) => used?.data.start[k] !== undefined).map(([k, f]) => ({ title: f.title, type: f.type, value: used!.data.start[k] }))} fields={Object.fromEntries(fieldsRead(ctx).map(([, f]) => [f.title, f]))} /> : step && <Inside ctx={ctx} step={step} one={one} answer={answers[id]} onAnswer={answer} end={here === last ? tried?.end ?? null : undefined} />}
        {stuck && tried.problems.some((x) => WAITS.has(x.code)) && <Box tone="info">{T.ends.attention}</Box>}
        {stuck && tried.problems.filter((x) => !WAITS.has(x.code)).slice(0, 3).map((problem, i) => (
          <Box key={i} tone="warn">{T.stuck(titleOf(ctx.graph.steps.get(problem.step ?? '')), lackWords(ctx, problem))}<span className="fw-box__acts">{fixesOf(ctx, problem).slice(0, 1).map((f) => <button key={f.label} type="button" className="fw-link" onClick={() => onFix(problem.step, f.field)}>{T.fix}</button>)}</span></Box>
        ))}
        {here === last && tried?.end && !tried.end.step && <Box tone="info">{T.ends.undone}</Box>}
        <Section title={T.example}>
          <div className="fw-pickone">
            {[used, ...sample.all].filter((e, i, all): e is Example => !!e && all.findIndex((x) => x?.raw.id === e.raw.id && x?.own === e.own) === i).slice(0, 3).map((e) => <button key={`${String(e.own)}${e.raw.id}`} type="button" aria-pressed={e.raw.id === used?.raw.id && e.own === used?.own} onClick={() => { setExample(e); if (!e.own) sample.pick(e); }}>{[e.name, ...fieldsRead(ctx).filter(([k, f]) => f.type === 'money' && e.data.start[k] && !e.own).slice(0, 1).map(([k, f]) => shownWords(e.data.start[k], f))].join(', ')}</button>)}
            <button type="button" onClick={() => setPicking(true)}>{T.other}</button>
          </div>
        </Section>
        <Section title={T.passed}>
          <ol className="fw-steps">
            {steps.map((x, i) => {
              const s = ctx.graph.steps.get(x);
              const { row, kind, title } = tried?.steps[i - 1] ?? {};
              return <li key={i} className={i === here ? 'is-now' : tried?.steps[i - 1]?.refused ? 'is-bad' : 'is-good'}><span>{i + 1}</span><div><button type="button" className="fw-link" onClick={() => goTo(i)}>{kind === 'undo' ? title : s ? titleOf(s) : startWords(ctx).title}</button>{row ? ` (${T.row(row)})` : ''}<small>{i === here ? T.here : s?.type === 'end' ? '' : said(i)}{later(tried?.steps, i)}</small></div></li>;
            })}
          </ol>
        </Section>
      </>
    );

  return (
    <div ref={root} className="lab-page fw fw--desk fw--trying">
      {head}
      <div className="fw-bar">
        <NeuronButton variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={onBack}>{T.back}</NeuronButton>
        <span className="fw-sign fw-hide"><Info size={16} aria-hidden="true" />{T.safe}</span>
        <div className="fw-bar__end">
          <Shown shown={shown} onChange={onShown} />
          <NeuronButton className="fw-hide" variant="secondary" leadingIcon={<RotateCcw size={16} />} disabled={here === 0} onClick={() => goTo(0)}>{T.first}</NeuronButton>
          <NeuronButton className="fw-hide" variant="secondary" disabled={here === last} onClick={() => goTo(last)}>{T.last}</NeuronButton>
        </div>
      </div>
      <div className="fw-desk">
        {shown === 'picture' ? <Picture {...shared} went={went} covered={covering && !narrow ? 388 : 0} viewRef={(v) => { view.current = v; }} /> : <Listing {...shared} picked={id} />}
        <Panel
          half={narrow}
          title={picking ? T.pick : one?.kind === 'undo' ? one.title : step ? titleOf(step) : id === START ? startWords(ctx).title : ''}
          sub={picking ? T.pickSub(sample.of || T.example) : tried ? T.step(here + 1, way.length) : undefined}
          sign={picking ? undefined : step ? <Tile ctx={ctx} step={step} /> : <TileOf type="start" icon="Zap" />}
          onClose={picking ? () => setPicking(false) : undefined}
          focusKey={picking ? 'pick' : undefined}
          foot={picking ? undefined : (
            <>
              <NeuronButton variant="secondary" leadingIcon={<ChevronLeft size={18} />} disabled={here === 0} onClick={() => goTo(here - 1)}>{T.previous}</NeuronButton>
              <NeuronButton className="is-wide" variant="primary" trailingIcon={<ChevronRight size={18} />} loading={state.loading && !tried} disabled={here === last || (state.loading && !tried)} onClick={() => goTo(here + 1)}>{T.next}</NeuronButton>
            </>
          )}
        >
          {state.error ? <Box tone="bad">{T.failedWhole} {state.error} <button type="button" className="fw-link" onClick={() => setAnswers({ ...answers })}>{SCREEN.retry}</button></Box> : body}
        </Panel>
      </div>
      <p className="dt-sr-only" role="status">{step ? `${T.step(here + 1, way.length)}: ${titleOf(step)}` : ''}</p>
    </div>
  );
}

/** Of several ways to the same place, the one that was taken. */
const exitTaken = (line: Line, one: One | undefined) => {
  if (!one || line.exits.length === 0) return true;
  const names = line.exits.map((e) => e.name);
  if (one.refused) return names.includes(`refused.${one.refused.code}`) || names.includes('refused.other');
  if (one.result === 'stuck') return names.some((n) => n === 'failed' || n.startsWith('refused.'));
  if (one.chose) return names.includes(one.chose.branch === null ? 'otherwise' : `branches.${one.chose.branch}`);
  if (one.result === 'overdue' || one.result === 'failed' || one.result === 'none' || one.result === 'stopped') return names.includes(one.result);
  return !names.some((n) => ['overdue', 'failed', 'none', 'stopped'].includes(n)) || names.length > 1;
};
/** How much time has gone by since the step before. */
const later = (steps: One[] | undefined, i: number) => {
  const [a, b] = [steps?.[i - 2]?.after, steps?.[i - 1]?.after];
  return b && a !== b && lengthWords(b) ? `${' · '}${T.later(lengthWords(b))}` : '';
};

/** What went into a step and came out, and what if it had gone another way. */
function Inside({ ctx, step, one, answer, onAnswer, end }: Readonly<{ ctx: Ctx; step: Step; one?: One; answer?: Answer; onAnswer: (value: Answer) => void; end?: Tried['end'] }>) {
  const here = at(ctx, step.id);
  const suppose = (all: [string, string, Answer][], now: string) => (
    <Section title={T.suppose}><div className="fw-pickone">{all.map(([key, title, value]) => <button key={key} type="button" aria-pressed={key === now} onClick={() => onAnswer(value)}>{title}</button>)}</div></Section>
  );
  const rows = (
    <>
      {!!one?.input?.length && <><h3 className="fw-h3">{T.given}</h3><ShownRows rows={one.input} /></>}
      {!!one?.output?.length && <Section title={T.made}><ShownRows rows={one.output} /></Section>}
    </>
  );
  if (one?.kind === 'undo') return rows;
  switch (step.type) {
    case 'action': {
      const refusals = actionOf(ctx.catalog, step.action)?.refusals ?? [];
      return <>{rows}{suppose([['ok', T.ok, {}], ...refusals.map((r): [string, string, Answer] => [r.code, r.title, { refused: r.code }]), ['failed', T.failed, { failed: true }]], answer?.refused ?? (answer?.failed ? 'failed' : 'ok'))}</>;
    }
    case 'decision': return one?.chose ? <><p>{WORDS.story.then.goOn(one.chose.title ?? WORDS.out.otherwise)}.</p>{!!one.chose.because?.length && <Section title={T.because}><ul className="fw-rows">{one.chose.because.map((b, i) => <li key={i}><span>{becauseWords(b)}</span><span className="fw-muted">{b.holds ? T.holds : T.not}</span></li>)}</ul></Section>}</> : null;
    case 'approval': return (
      <>
        <p>{T.waits(whoWords(here, step.who))}</p>
        {suppose([...(step.outcomes ?? []).map((o): [string, string, Answer] => [o.id, o.title ?? o.id, { outcome: o.id }]), ...(step.due ? [['overdue', T.overdue, { overdue: true }] as [string, string, Answer]] : [])], answer?.overdue ? 'overdue' : answer?.outcome ?? step.outcomes?.[0]?.id ?? '')}
      </>
    );
    case 'waitEvent': return <>{rows}{suppose([['ok', T.happens, {}], ...(step.due ? [['overdue', T.overdue, { overdue: true }] as [string, string, Answer]] : [])], answer?.overdue ? 'overdue' : 'ok')}</>;
    case 'find': return <>{rows}{suppose([['ok', T.ok, {}], ['none', T.none2, { none: true }]], answer?.none ? 'none' : 'ok')}</>;
    case 'flow': return <>{rows}{suppose([['ok', T.ok, {}], ['stopped', T.stopped, { stopped: true }]], answer?.stopped ? 'stopped' : 'ok')}</>;
    case 'end': return <p>{T.ends[end?.as ?? step.as ?? 'completed']}</p>;
    case 'undo': return <p>{WORDS.kinds.undo.hint}</p>;
    case 'wait': return <p>{step.for ? T.later(lengthWords(isoOf(step.for))) : WORDS.kinds.wait.hint}</p>;
    default: return rows;
  }
}
const isoOf = (span: string) => { const [, n, u] = /^(\d+)([mhdw])$/.exec(span) ?? []; return u === 'm' ? `PT${n}M` : u === 'h' ? `PT${n}H` : `P${Number(n) * (u === 'w' ? 7 : 1)}D`; };

/** Which record a flow is tried with: one of the latest, or one with values somebody writes. */
function Picking({ ctx, sample, onUse }: Readonly<{ ctx: Ctx; sample: Examples; onUse: (e: Example) => void }>) {
  const [values, setValues] = useState(() => ownExample(ctx));
  const set = (name: string, value: unknown) => setValues((v) => ({ ...v, [name]: value }));
  const fields = fieldsRead(ctx);
  return (
    <>
      {sample.of && sample.state !== 'denied' && <label className="fw-find"><Search size={16} aria-hidden="true" /><input type="search" placeholder={T.search} aria-label={T.search} onChange={(e) => sample.search(e.target.value.trim())} /></label>}
      {sample.state === 'none' && sample.of && <Box tone="info">{T.none(sample.of)}</Box>}
      {(sample.state === 'denied' || sample.state === 'failed') && <Box tone="info">{T.denied}</Box>}
      <div className="fw-opts" style={{ marginTop: 8 }}>
        {sample.all.map((e) => <button key={e.raw.id} type="button" className="fw-opt" onClick={() => onUse(e)}><span><strong>{e.name}</strong><small>{fields.filter(([, f]) => ['money', 'reference', 'choice'].includes(f.type)).map(([k, f]) => (e.data.start[k] === undefined ? '' : shownWords(e.data.start[k], f))).filter(Boolean).join(', ')}</small></span></button>)}
      </div>
      <Section title={T.own} more={T.ownHint}>
        {fields.map(([name, f]) => {
          const v = values[name];
          if (f.options) return <div key={name} className="fw-field"><span className="fw-label">{f.title}</span><Select label={f.title} value={v === undefined ? undefined : String(v)} options={f.options.map((o) => ({ value: String(o.value), title: o.title }))} onChange={(x) => set(name, f.options!.find((o) => String(o.value) === x)!.value)} /></div>;
          if (f.type === 'money') return <div key={name} className="fw-field"><span className="fw-label">{f.title}</span><NumberInput label={f.title} before={(v as Money)?.unit === 'IDR' ? 'Rp' : (v as Money)?.unit} value={(v as Money | undefined)?.value} onChange={(n) => set(name, n === undefined ? undefined : { value: n, unit: (v as Money)?.unit ?? ctx.currency })} /></div>;
          if (f.type === 'number' || f.type === 'integer') return <div key={name} className="fw-field"><span className="fw-label">{f.title}</span><NumberInput label={f.title} value={v as number} onChange={(n) => set(name, n)} /></div>;
          if (f.type === 'text') return <div key={name} className="fw-field"><span className="fw-label">{f.title}</span><TextInput label={f.title} value={String(v ?? '')} onChange={(x) => set(name, x)} /></div>;
          if (f.type === 'reference') return <div key={name} className="fw-field"><span className="fw-label">{f.title}</span><TextInput label={f.title} value={String((v as { name?: string })?.name ?? '')} onChange={(x) => set(name, { id: 'contoh', name: x })} /></div>;
          return null;
        })}
        <div style={{ marginTop: 16 }}><NeuronButton variant="secondary" onClick={() => onUse(exampleFrom(ctx, values))}>{T.use}</NeuronButton></div>
      </Section>
    </>
  );
}
