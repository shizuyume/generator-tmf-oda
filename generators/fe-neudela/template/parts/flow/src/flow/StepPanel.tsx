import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowUp, ChevronsDownUp, ChevronsUpDown, Copy, CopyPlus, Ellipsis, MoveRight, Plus, Trash2, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { MOST_WAYS, addWay, dropWay, moveWay, straighten, waysIn, withStart } from './change';
import { fixesOf } from './check';
import type { Fix } from './check';
import { knownAt } from './graph';
import { exitsOf, joinOf, known } from './kinds';
import { holds, resolve } from './rules.mjs';
import { aboutOf, actionOf, calledAt, componentOf, eventOf, fieldAt, listOf, listsFor, queryOf, resourceOf, resultOf, sourcesFor } from './sources';
import type { Here } from './sources';
import { at, exitWords, isObject, lookedAt, problemWords, shown, spanWords, startWords, titleOf } from './say';
import type { Ctx } from './say';
import { START, UNDO } from './types';
import type { Ask, Field, FieldType, Problem, Shown, Start, Step, Value, When } from './types';
import Panel from './Panel';
import { Box, Section, Tile, TileOf, Tool } from './parts/bits';
import { FillingProvider, GoTo, Labelled, Pop, useFilling } from './parts/filling';
import type { Filling } from './parts/filling';
import { Select, SpanInput, TextInput } from './parts/inputs';
import Rule from './parts/Rule';
import { SourceList } from './parts/SourceList';
import { SourceButton, ValueField, useOpenAt } from './parts/Value';
import WhoField from './parts/Who';
import { WORDS, high, low } from './text';
import { SCREEN } from './words';
import { TIME_ZONE } from '../portal/components';

// What is set for one step, or for what starts the flow. Every kind of step has the same order: what it does, the
// data for that, what happens when it does not work out, and what comes after it.

const S = SCREEN.step;
const K = WORDS.kinds;

export interface StepPanelProps extends Omit<Filling, 'set' | 'ctx'> {
  ctx: Ctx;
  set: Filling['set'];
  sheet: boolean;
  /** It covers the whole page: then a button at the bottom closes it. */
  narrow: boolean;
  /** Opened at this input, as often as `token` changes. */
  field?: string;
  token: unknown;
  onClose: () => void;
  onFix: (p: Problem, fix: Fix) => void;
  onRemove: () => void;
  onCopy: (whole: boolean) => void;
  onMove: () => void;
  onFold: (closed: boolean) => void;
  /** Somebody chooses another action for the step. */
  onOther: () => void;
}

export default function StepPanel(props: Readonly<StepPanelProps>) {
  const { ctx, id, fixed, problems, sheet, narrow, field, token, onClose, onFix } = props;
  const step = ctx.graph.steps.get(id);
  const body = useRef<HTMLDivElement>(null);
  useOpenAt(field, body, token);
  const own = problems.filter((p) => p.step === (id === START ? null : id));
  // an empty input says so itself
  const told = own.filter((p) => !['input-required', 'next-missing', 'title-missing', 'who-missing', 'event-missing', 'find-missing', 'flow-missing'].includes(p.code));
  const filling: Filling = { ...props, problems: own };
  const start = startWords(ctx);
  const title = step ? titleOf(step) : start.title;
  const kind = step ? step.type === 'action' ? [componentOf(ctx.catalog, step.action)?.title, K.action.title].filter(Boolean).join(', ') : known(step.type) ? K[step.type].title : ctx.kinds.get(step.type)?.title ?? K.other.title : S.starts;
  return (
    <FillingProvider value={filling}>
      <Panel
        title={title}
        sub={kind}
        sheet={sheet}
        focusKey={id}
        sign={step ? <Tile ctx={ctx} step={step} /> : <TileOf type="start" icon="Zap" />}
        onClose={onClose}
        foot={fixed ? undefined : narrow ? <NeuronButton className="is-wide" variant="primary" onClick={onClose}>{SCREEN.done}</NeuronButton> : step && <StepMenu {...props} step={step} />}
      >
        <div ref={body}>
          {told.map((p, i) => (
            <Box key={i} tone={p.level === 'error' ? 'warn' : 'info'}>
              {problemWords(ctx, p)}
              {!fixed && <span className="fw-box__acts">{fixesOf(ctx, p).map((f) => <button key={f.label} type="button" className="fw-link" onClick={() => onFix(p, f)}>{f.label}</button>)}</span>}
            </Box>
          ))}
          {step ? <Fields step={step} onOther={props.onOther} /> : <StartFields />}
          {step && !fixed && narrow && <div className="fw-part"><StepMenu {...props} step={step} /></div>}
        </div>
      </Panel>
    </FillingProvider>
  );
}

/** What can be done with the step as a whole. */
function StepMenu({ ctx, step, onRemove, onCopy, onMove, onFold }: Readonly<StepPanelProps & { step: Step }>) {
  const [open, setOpen] = useState(false);
  const folded = !!ctx.graph.document.view?.folded?.includes(step.id);
  const ways = exitsOf(step, undefined, ctx.kinds).length > 1 || joinOf(step) !== undefined;
  const item = (Icon: LucideIcon, words: string, act: () => void, danger = false) => <button type="button" className={danger ? 'is-danger' : undefined} onClick={() => { setOpen(false); act(); }}><Icon size={16} aria-hidden="true" />{words}</button>;
  return (
    <div className="fw-acts" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button type="button" title={`${S.copy} (Ctrl+C)`} onClick={() => onCopy(false)}><Copy size={15} aria-hidden="true" />{S.copy}</button>
      <button type="button" onClick={onMove}><MoveRight size={15} aria-hidden="true" />{S.moveTo}</button>
      <button type="button" title={`${S.remove} (Delete)`} aria-label={S.remove} onClick={onRemove}><Trash2 size={15} aria-hidden="true" />{S.unset}</button>
      {ways && (
        <span className="fw-menu">
          <Tool icon={Ellipsis} size={16} label={S.actions} aria-expanded={open} onClick={() => setOpen(!open)} />
          {open && <div className="fw-menu__list fw-menu__list--up">{item(CopyPlus, S.copyWhole, () => onCopy(true))}{item(folded ? ChevronsUpDown : ChevronsDownUp, folded ? S.foldOut : S.foldIn, () => onFold(!folded))}</div>}
        </span>
      )}
    </div>
  );
}

const useStep = () => { const f = useFilling(); return { ...f, here: at(f.ctx, f.id) as Here }; };

function NameField({ step }: Readonly<{ step: Step }>) {
  const { set, fixed } = useStep();
  const [noted, setNoted] = useState(false);
  return (
    <>
      <Labelled label={S.name} field="title">{() => <TextInput label={S.name} value={step.title} disabled={fixed} empty={step.type !== 'end'} onChange={(v) => set(['title'], v || undefined, 'title')} />}</Labelled>
      {step.note !== undefined || noted
        ? <Labelled label={S.note} field="note" eg={S.noteHint}>{() => <TextInput label={S.note} rows={2} value={step.note} disabled={fixed} onChange={(v) => set(['note'], v || undefined, 'note')} />}</Labelled>
        : !fixed && <button type="button" className="fw-add" style={{ marginTop: 4 }} onClick={() => setNoted(true)}><Plus size={16} aria-hidden="true" />{S.addNote}</button>}
    </>
  );
}

/** What comes after a step that goes on in one way only. */
function Next({ step }: Readonly<{ step: Step }>) {
  return <Section title={S.then}><GoTo at={['next']} to={step.next} label={S.goTo} /></Section>;
}

function Fields({ step, onOther }: Readonly<{ step: Step; onOther: () => void }>) {
  switch (step.type) {
    case 'action': return <ActionFields step={step} onOther={onOther} />;
    case 'find': return <FindFields step={step} />;
    case 'decision': return <DecisionFields step={step} />;
    case 'approval': return <ApprovalFields step={step} />;
    case 'wait': return <WaitFields step={step} />;
    case 'waitEvent': return <EventFields step={step} />;
    case 'parallel': return <ParallelFields step={step} />;
    case 'each': return <EachFields step={step} />;
    case 'flow': return <FlowFields step={step} />;
    case 'undo': return <UndoFields step={step} />;
    case 'end': return <EndFields step={step} />;
    default: return <OtherFields step={step} />;
  }
}

/** The inputs of an action, of another flow, or what is looked for. */
function Inputs({ step, part, fields }: Readonly<{ step: Step; part: 'input' | 'where'; fields: Record<string, Field> }>) {
  const { set, here } = useStep();
  const given = (step[part] ?? {}) as Record<string, Value>;
  return Object.entries(fields).filter(([, f]) => !f.hidden).map(([name, f]) => (
    <ValueField key={name} here={here} field={f} value={given[name]} at={`${part}.${name}`} onChange={(v, as) => set([part, name], v, as)} />
  ));
}

function ActionFields({ step, onOther }: Readonly<{ step: Step; onOther: () => void }>) {
  const { ctx, set, fixed } = useStep();
  const action = actionOf(ctx.catalog, step.action);
  const retry = step.retry?.for ?? ctx.graph.document.defaults?.retry?.for ?? '1h';
  const defaults = ctx.graph.document.defaults ?? {};
  const toUsual = (to: string) => S.usual(to === UNDO ? WORDS.out.undo : to === 'attention' ? WORDS.out.attention : titleOf(ctx.graph.steps.get(to)));
  if (!action) return <><NameField step={step} />{!fixed && <button type="button" className="fw-add" onClick={onOther}><Plus size={16} aria-hidden="true" />{S.otherAction}</button>}<Next step={step} /></>;
  const undo = step.undo;
  const undoIs = undo === undefined ? 'usual' : undo === 'none' ? 'none' : 'by' in (undo as object) ? 'by' : 'action';
  const usual = 'never' in action.undo ? action.undo.never : S.undoes(action.undo.title ?? actionOf(ctx.catalog, action.undo.action)?.title ?? WORDS.out.undo);
  const inputs = Object.values(action.input).filter((f) => !f.hidden);
  return (
    <>
      {(action.description || action.does?.length) && <p className="fw-muted">{[action.description, ...(action.does ?? []).map((d) => `${d}.`)].filter(Boolean).join(' ')}</p>}
      {action.retired && <Box tone="info">{S.retired}</Box>}
      <Section title={S.data}>{inputs.length ? <Inputs step={step} part="input" fields={action.input} /> : <p className="fw-muted">{S.noData}</p>}</Section>
      <Section title={S.fails}>
        <ul className="fw-rows">
          {action.refusals.map((r) => <li key={r.code} data-field="refused"><span>{r.title}</span><GoTo at={['refused', r.code]} to={step.refused?.[r.code]} label={r.title} usual={toUsual(step.refused?.other ?? defaults.refused ?? UNDO)} /></li>)}
          {step.refused?.other !== undefined && <li><span>{S.otherwise}</span><GoTo at={['refused', 'other']} to={step.refused.other} label={S.otherwise} usual={toUsual(defaults.refused ?? UNDO)} /></li>}
          <li data-field="retry"><span>{S.silent}</span>{step.retry && !fixed ? <SpanInput label={S.silent} value={retry} onChange={(v) => set(['retry', 'for'], v, 'retry')} /> : <span className="fw-muted">{S.again(spanWords(retry))}</span>}</li>
          <li><span>{high(S.then)}</span><GoTo at={['failed']} to={step.failed} label={WORDS.out.failed} usual={toUsual(defaults.failed ?? 'attention')} /></li>
        </ul>
      </Section>
      <Section title={S.calledOff}>
        <div data-field="undo">
          <Select
            label={S.calledOff}
            disabled={fixed}
            value={undoIs}
            options={[{ value: 'usual', title: 'never' in action.undo ? S.undoLeave : high(usual) }, ...(undoIs === 'none' || !('never' in action.undo) ? [{ value: 'none', title: S.undoLeave }] : []), { value: 'by', title: S.undoOwn }, ...(undoIs === 'action' ? [{ value: 'action', title: actionOf(ctx.catalog, (undo as { action: string }).action)?.title ?? '…' }] : [])]}
            onChange={(v) => set(['undo'], v === 'usual' ? undefined : v === 'none' ? 'none' : v === 'by' ? { by: ctx.graph.document.owner ?? { role: '' }, text: '' } : undo)}
          />
          {'never' in action.undo && undoIs !== 'by' && <small className="fw-eg">{action.undo.never}</small>}
          {undoIs === 'by' && isObject(undo) && 'by' in undo && (
            <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
              <WhoField here={ctx} value={undo.by} at="undo.by" label={S.undoOwn} onChange={(by) => set(['undo'], { ...undo, by: by ?? { role: '' } })} />
              <TextInput label={S.undoText} placeholder={S.undoText} rows={2} empty value={undo.text} disabled={fixed} onChange={(text) => set(['undo'], { ...undo, text }, 'undo')} />
            </div>
          )}
        </div>
      </Section>
      <Next step={step} />
      <Section title={S.aboutStep}>
        <NameField step={step} />
        {!fixed && <button type="button" className="fw-add" onClick={onOther}><Plus size={16} aria-hidden="true" />{S.otherAction}</button>}
      </Section>
    </>
  );
}

/** One way of a decision, or one of what goes on together. */
function WayHead({ step, i, title, usual, extra }: Readonly<{ step: Step; i: number; title: string | undefined; usual: string; extra?: ReactNode }>) {
  const { ctx, id, set, change, fixed } = useStep();
  const d = ctx.graph.document;
  const name = `branches.${i}`;
  const most = step.branches?.length ?? 0;
  return (
    <div className="fw-cond__top">
      <b>{i + 1}</b>
      <input aria-label={S.name} value={title ?? ''} placeholder={usual} disabled={fixed} onChange={(e) => set(['branches', i, 'title'], e.target.value || undefined, `${name}.title`)} />
      {extra}
      {!fixed && step.type === 'decision' && most > 1 && <><Tool icon={ArrowUp} size={15} label={S.up} off={i === 0} onClick={() => change(moveWay(d, id, 'branches', i, -1))} /><Tool icon={ArrowDown} size={15} label={S.down} off={i === most - 1} onClick={() => change(moveWay(d, id, 'branches', i, 1))} /></>}
      {!fixed && <Tool icon={Trash2} size={15} label={S.removeWay(title || usual)} off={step.type === 'parallel' && most < 3} onClick={() => change(dropWay(d, id, ['branches', i], ctx.kinds).document)} />}
    </div>
  );
}

function DecisionFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, here, id, set, change, fixed, sample } = useStep();
  const d = ctx.graph.document;
  const straight = d.view?.straight?.[id] ?? 'otherwise';
  const line = (name: string) => !fixed && <Tool icon={ArrowDownToLine} size={15} label={S.straight} aria-pressed={straight === name} onClick={() => change(straighten(d, id, name))} />;
  return (
    <>
      <p className="fw-muted">{S.rules}</p>
      <div className="fw-part" data-field="branches">
        {(step.branches ?? []).map((b, i) => (
          <div key={i} className="fw-cond">
            <WayHead step={step} i={i} title={b.title} usual={WORDS.way(i + 1)} extra={line(`branches.${i}`)} />
            <Rule here={here} at={`branches.${i}.when`} value={b.when} onChange={(when, as) => set(['branches', i, 'when'], when, as)} />
            <div className="fw-goes"><span>{S.to}</span><GoTo at={['branches', i, 'next']} to={b.next} label={`${b.title || WORDS.way(i + 1)}: ${S.goTo}`} /></div>
          </div>
        ))}
        <div className="fw-cond">
          <div className="fw-cond__top"><input aria-label={S.name} style={{ marginLeft: 0 }} value={step.otherwise?.title ?? ''} placeholder={WORDS.out.otherwise} disabled={fixed} onChange={(e) => set(['otherwise', 'title'], e.target.value || undefined, 'otherwise.title')} />{line('otherwise')}</div>
          <div className="fw-goes"><span>{S.to}</span><GoTo at={['otherwise', 'next']} to={step.otherwise?.next} label={`${step.otherwise?.title || WORDS.out.otherwise}: ${S.goTo}`} /></div>
        </div>
        {!fixed && waysIn(step) < MOST_WAYS.decision && <button type="button" className="fw-add" onClick={() => change(addWay(d, id))}><Plus size={16} aria-hidden="true" />{S.addWay}</button>}
      </div>
      <Taken step={step} here={here} sample={sample?.data} />
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

/** Which way the example takes, and why. */
function Taken({ step, here, sample }: Readonly<{ step: Step; here: Here; sample?: Record<string, any> }>) {
  const taken = useMemo(() => {
    if (!sample) return null;
    const scope = { data: { ...sample, now: new Date().toISOString() }, zone: TIME_ZONE };
    try {
      for (const [i, b] of (step.branches ?? []).entries()) {
        const yes = b.when && lookedAt(here, b.when).length ? holds(b.when, scope) : false;
        if (yes === null) return null;
        if (yes) return { title: b.title || WORDS.way(i + 1), when: b.when };
      }
    } catch { return null; }
    return { title: step.otherwise?.title || WORDS.out.otherwise, when: step.branches?.[0]?.when };
  }, [sample, step, here]);
  const first = taken?.when && firstField(taken.when);
  if (!taken || !first || !first.startsWith('start.')) return null;
  const value = resolve(sample, first)[0];
  const called = calledAt(here, first);
  if (!called) return null;
  return <Box tone="good">{S.result(called.name, value === undefined ? WORDS.sign.empty : shown(value, fieldAt(here, first)?.field), taken.title)}</Box>;
}
const firstField = (when: When): string | undefined => ('all' in when ? when.all[0] && firstField(when.all[0]) : 'any' in when ? when.any[0] && firstField(when.any[0]) : 'where' in when ? undefined : when.field);

/** What somebody who decides sees: data of the flow, and for a list its columns. */
function ShowField({ step }: Readonly<{ step: Step }>) {
  const { here, set, fixed } = useStep();
  const add = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const all = step.show ?? [];
  const pathOf = (x: Shown) => (typeof x === 'string' ? x : x.field);
  const put = (next: Shown[]) => set(['show'], next.length ? next : undefined);
  // of a list, its first two columns, as in the example of the contract: what is needed at a glance, also on a phone
  const plus = (path: string, field: Field) => put([...all, field.type === 'list' ? { field: path, of: Object.entries(field.of ?? {}).filter(([, f]) => !f.hidden).slice(0, 2).map(([k]) => k) } : path]);
  return (
    <div data-field="show">
      <div className="fw-chips">
        {all.map((x, i) => {
          const path = pathOf(x);
          const found = fieldAt(here, path)?.field;
          const words = calledAt(here, path)?.name ?? '…';
          const columns = typeof x === 'string' ? '' : `: ${x.of.map((k) => low(found?.of?.[k]?.title ?? k)).join(', ')}`;
          return <span key={path} className="fw-chip">{words}{columns}{!fixed && <Tool icon={X} size={13} label={`${S.unset}: ${words}`} onClick={() => put(all.filter((_, k) => k !== i))} />}{fixed && <i style={{ width: 6 }} />}</span>;
        })}
        {!fixed && <button ref={add} type="button" className="fw-add" aria-expanded={open} onClick={() => setOpen(!open)}><Plus size={16} aria-hidden="true" />{S.addShow}</button>}
      </div>
      {open && <Pop title={S.show} opener={add} onClose={() => setOpen(false)}><SourceList groups={sourcesFor(here, 'shown').map((g) => ({ ...g, all: g.all.filter((s) => !all.some((x) => pathOf(x) === s.path)) })).filter((g) => g.all.length)} onPick={(s) => { plus(s.path, s.field); setOpen(false); }} /></Pop>}
    </div>
  );
}

/** A time limit, and what happens after it. */
function DueFields({ step, remind = false }: Readonly<{ step: Step; remind?: boolean }>) {
  const { set, change, ctx, id, fixed } = useStep();
  const d = ctx.graph.document;
  return (
    <Section title={S.due}>
      <div data-field="due">
        {step.due ? <div className="fw-line2"><div><SpanInput label={S.due} value={step.due} disabled={fixed} onChange={(due) => set(['due'], due, 'due')} /></div>{!fixed && <Tool icon={X} size={16} label={S.noDue} onClick={() => change({ ...d, steps: d.steps.map((s) => { if (s.id !== id) return s; const { due: _due, remind: _remind, overdue: _overdue, ...rest } = s; return rest as Step; }) })} />}</div>
          : <p className="fw-muted">{S.noDue}{!fixed && <> <button type="button" className="fw-link" onClick={() => set(['due'], '1d')}>{WORDS.wrong.act.limit}</button></>}</p>}
      </div>
      {remind && step.due && (
        <Labelled label={S.remind} field="remind">
          {() => <div style={{ display: 'grid', gap: 8 }}>
            {(step.remind ?? []).map((r, i) => <div key={i} className="fw-line2"><div><SpanInput label={S.remind} value={r} disabled={fixed} onChange={(v) => set(['remind', i], v, `remind.${i}`)} /></div>{!fixed && <Tool icon={X} size={16} label={S.unset} onClick={() => { const rest = step.remind!.filter((_, k) => k !== i); set(['remind'], rest.length ? rest : undefined); }} />}</div>)}
            {!fixed && (step.remind?.length ?? 0) < 5 && <button type="button" className="fw-add" onClick={() => set(['remind'], [...(step.remind ?? []), '4h'])}><Plus size={16} aria-hidden="true" />{S.addRemind}</button>}
          </div>}
        </Labelled>
      )}
      {step.due && <Labelled label={S.late} field="overdue">{() => <GoTo at={['overdue', 'next']} to={step.overdue?.next} label={S.late} usual={S.usual(WORDS.out.attention)} />}</Labelled>}
    </Section>
  );
}

function ApprovalFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, here, id, set, change, fixed } = useStep();
  const d = ctx.graph.document;
  const answers = step.outcomes ?? [];
  return (
    <>
      <Section title={S.who}>
        <WhoField here={here} value={step.who} at="who" label={S.who} onChange={(who) => set(['who'], who)} />
        <label className="fw-check"><input type="checkbox" checked={!(step.except && step.except.length === 0)} disabled={fixed} onChange={(e) => set(['except'], e.target.checked ? undefined : [])} />{S.except}</label>
        <Labelled label={S.show}>{() => <ShowField step={step} />}</Labelled>
      </Section>
      <DueFields step={step} remind />
      <Section title={S.answers}>
        <div data-field="outcomes">
          {answers.map((o, i) => (
            <div key={o.id} className="fw-cond">
              <div className="fw-cond__top">
                <input aria-label={S.name} style={{ marginLeft: 0 }} value={o.title ?? ''} placeholder={o.id} disabled={fixed} onChange={(e) => set(['outcomes', i, 'title'], e.target.value || undefined, `outcomes.${i}.title`)} />
                {!fixed && answers.length > 1 && <><Tool icon={ArrowUp} size={15} label={S.up} off={i === 0} onClick={() => change(moveWay(d, id, 'outcomes', i, -1))} /><Tool icon={ArrowDown} size={15} label={S.down} off={i === answers.length - 1} onClick={() => change(moveWay(d, id, 'outcomes', i, 1))} /></>}
                {!fixed && <Tool icon={Trash2} size={15} label={S.removeWay(o.title ?? o.id)} off={answers.length < 2} onClick={() => change(dropWay(d, id, ['outcomes', i], ctx.kinds).document)} />}
              </div>
              <label className="fw-check" style={{ marginTop: 0 }}><input type="checkbox" checked={o.note === 'required'} disabled={fixed} onChange={(e) => set(['outcomes', i, 'note'], e.target.checked ? 'required' : undefined)} />{S.reasonAsk}</label>
              <div className="fw-goes"><span>{S.to}</span><GoTo at={['outcomes', i, 'next']} to={o.next} label={`${o.title ?? o.id}: ${S.goTo}`} /></div>
            </div>
          ))}
          {!fixed && answers.length < MOST_WAYS.approval && <button type="button" className="fw-add" onClick={() => change(addWay(d, id))}><Plus size={16} aria-hidden="true" />{S.addAnswer}</button>}
        </div>
      </Section>
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function WaitFields({ step }: Readonly<{ step: Step }>) {
  const { here, change, ctx, id, set, fixed } = useStep();
  const d = ctx.graph.document;
  const kind = step.until ? 'until' : 'for';
  const swap = (to: string) => change({ ...d, steps: d.steps.map((s) => { if (s.id !== id || to === kind) return s; const { for: _for, until: _until, ...rest } = s; return (to === 'for' ? { ...rest, for: '1d' } : { ...rest, until: { from: '' } }) as Step; }) });
  return (
    <>
      <Section title={S.waits}>
        <Select label={S.waits} disabled={fixed} value={kind} options={[{ value: 'for', title: S.waitFor }, { value: 'until', title: S.waitUntil }]} onChange={swap} />
        {kind === 'for' ? <div style={{ marginTop: 8 }} data-field="for"><SpanInput label={S.waits} empty value={step.for} disabled={fixed} onChange={(v) => set(['for'], v, 'for')} /></div>
          : <ValueField here={here} at="until" title={S.waitUntil} field={{ type: 'datetime', title: S.waitUntil, required: true }} value={step.until?.from ? step.until : undefined} onChange={(v, as) => { if (isObject(v) && 'from' in v) set(['until'], v, as); }} />}
      </Section>
      <Next step={step} />
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

const groupsOf = <T,>(ctx: Ctx, read: (c: NonNullable<Ctx['catalog']>['components'][number]) => [string, T][], title: (x: T) => string) => (ctx.catalog?.components ?? []).map((c) => ({ group: c.title, all: read(c).map(([value, x]) => ({ value, title: title(x) })) })).filter((g) => g.all.length);
const eventsOf = (ctx: Ctx) => groupsOf(ctx, (c) => Object.entries(c.events), (e) => e.title);

/** How what happens is known to belong to this process: something in it is a record the process knows. */
export function matchesFor(here: Here, event: string): { key: string; field: string; path: string; title: string }[] {
  const { catalog } = here;
  const about = aboutOf(event);
  const resource = resourceOf(catalog, about);
  const inEvent: { field: string; to: string[]; name: string }[] = [{ field: 'event.id', to: [about], name: '' }, ...Object.entries(resource?.fields ?? {}).filter(([, f]) => f.type === 'reference').map(([k, f]) => ({ field: `event.${k}.id`, to: listOf(f.to), name: f.title }))];
  const known: { path: string; to: string[]; name: string }[] = [];
  const { event: started, manual } = here.graph.document.start ?? {};
  if (started) known.push({ path: 'start.id', to: [aboutOf(started)], name: calledAt(here, 'start')?.name ?? '' });
  for (const a of manual?.ask ?? []) if (a.type === 'reference') known.push({ path: `start.${a.name}.id`, to: listOf(a.to), name: a.title ?? a.name });
  if (started) for (const [k, f] of Object.entries(resourceOf(catalog, aboutOf(started))?.fields ?? {})) if (f.type === 'reference') known.push({ path: `start.${k}.id`, to: listOf(f.to), name: f.title });
  const { sure, maybe } = knownAt(here.graph, here.step);
  for (const id of [...sure, ...maybe]) {
    const step = here.graph.steps.get(id)!;
    const result = resultOf(catalog, step);
    if (!result) continue;
    if (result.type === 'record' && !result.whole) known.push({ path: `steps.${id}.id`, to: listOf(result.to), name: `${result.title} (${titleOf(step)})` });
    else if (result.of?.record) known.push({ path: `steps.${id}.record.id`, to: listOf(result.of.record.to), name: `${result.of.record.title} (${titleOf(step)})` });
  }
  return inEvent.flatMap((e) => known.filter((k) => k.to.some((t) => e.to.includes(t))).map((k) => ({ key: `${e.field}=${k.path}`, field: e.field, path: k.path, title: [e.name, k.name].filter(Boolean).join(': ') })));
}

function MatchField({ here, event, value, at: place, onChange }: Readonly<{ here: Here; event: string; value: Record<string, string> | undefined; at: string; onChange: (match: Record<string, string>) => void }>) {
  const { fixed } = useFilling();
  const all = matchesFor(here, event);
  const now = Object.entries(value ?? {})[0];
  const key = now && `${now[0]}=${now[1]}`;
  return (
    <Labelled label={S.which} need field={place} eg={S.whichHint}>
      {() => <Select label={S.which} empty disabled={fixed} placeholder={S.record} value={key} options={[...(key && !all.some((m) => m.key === key) ? [{ value: key, title: calledAt(here, now[1])?.name ?? now[1] }] : []), ...all.map((m) => ({ value: m.key, title: m.title }))]} onChange={(k) => { const m = all.find((x) => x.key === k); if (m) onChange({ [m.field]: m.path }); }} />}
    </Labelled>
  );
}

function EventFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, here, id, change, set, fixed } = useStep();
  const d = ctx.graph.document;
  const [ruled, setRuled] = useState(false);
  const choose = (event: string) => {
    const [first] = matchesFor(here, event);
    change({ ...d, steps: d.steps.map((s) => { if (s.id !== id) return s; const { when: _when, match: _match, ...rest } = s; const fresh = s.title === WORDS.fresh.waitEvent || s.title === eventOf(ctx.catalog, s.event)?.title; return { ...rest, event, ...(first ? { match: { [first.field]: first.path } } : {}), ...(fresh ? { title: eventOf(ctx.catalog, event)?.title } : {}) } as Step; }) });
  };
  const before = [...ctx.graph.reached].filter((x) => knownAt(ctx.graph, id).sure.has(x)).map((x) => ctx.graph.steps.get(x)!);
  return (
    <>
      <Section title={S.event}>
        <div data-field="event"><Select label={S.event} empty disabled={fixed} placeholder={S.record} value={step.event} options={eventsOf(ctx)} onChange={choose} /></div>
        {step.event && <MatchField here={here} event={step.event} value={step.match} at="match" onChange={(match) => set(['match'], match)} />}
      </Section>
      {step.event && (
        <Section title={S.eventOnly}>
          {step.when || ruled ? <div className="fw-cond"><Rule here={{ ...here, event: step.event }} at="when" value={step.when} onChange={(when, as) => set(['when'], when, as)} />{!fixed && <button type="button" className="fw-add" onClick={() => { set(['when'], undefined); setRuled(false); }}><X size={16} aria-hidden="true" />{S.unset}</button>}</div>
            : !fixed && <button type="button" className="fw-add" onClick={() => setRuled(true)}><Plus size={16} aria-hidden="true" />{S.addRule}</button>}
        </Section>
      )}
      <Section title={S.since}>
        <Select label={S.since} disabled={fixed} value={step.since ?? 'start'} options={[{ value: 'start', title: S.sinceStart }, ...before.map((s) => ({ value: s.id, title: S.sinceStep(titleOf(s)) }))]} onChange={(v) => set(['since'], v === 'start' ? undefined : v)} />
      </Section>
      <DueFields step={step} />
      <Next step={step} />
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function ParallelFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, id, change, fixed } = useStep();
  const d = ctx.graph.document;
  return (
    <>
      <p className="fw-muted">{S.together}</p>
      <div className="fw-part" data-field="branches">
        {(step.branches ?? []).map((b, i) => (
          <div key={i} className="fw-cond">
            <WayHead step={step} i={i} title={b.title} usual={WORDS.part(i + 1)} />
            <div className="fw-goes"><span>{S.to}</span><GoTo at={['branches', i, 'next']} to={b.next} label={`${b.title || WORDS.part(i + 1)}: ${S.goTo}`} /></div>
          </div>
        ))}
        {!fixed && waysIn(step) < MOST_WAYS.parallel && <button type="button" className="fw-add" onClick={() => change(addWay(d, id))}><Plus size={16} aria-hidden="true" />{S.addWay}</button>}
      </div>
      <Section title={high(WORDS.out.together)}><GoTo at={['join']} to={step.join} label={WORDS.out.together} plus={false} /></Section>
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function EachFields({ step }: Readonly<{ step: Step }>) {
  const { here, set, fixed } = useStep();
  const lists = listsFor(here);
  return (
    <>
      <p className="fw-muted">{S.inside}</p>
      <Section title={S.lines}>
        <div data-field="rows"><SourceButton here={here} field={{ type: 'list', title: S.lines, required: true }} title={S.lines} data="rows" value={step.rows ? { from: step.rows } : undefined} onChange={(v) => { if (isObject(v) && 'from' in v) set(['rows'], v.from); }} /></div>
        {lists.length === 0 && !step.rows && <small className="fw-eg">{S.recordNone}</small>}
        <Labelled label={S.atOnce} field="atOnce">{() => <Select label={S.atOnce} disabled={fixed} value={String(step.atOnce ?? 1)} options={Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), title: i ? WORDS.lines(i + 1) : S.oneAfter }))} onChange={(v) => set(['atOnce'], v === '1' ? undefined : Number(v))} />}</Labelled>
      </Section>
      <Section title={S.then}><GoTo at={['join']} to={step.join} label={S.then} plus={false} /></Section>
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function FindFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, here, id, set, change, fixed } = useStep();
  const d = ctx.graph.document;
  const query = queryOf(ctx.catalog, step.find);
  const resource = step.find ? resourceOf(ctx.catalog, aboutOf(step.find)) : undefined;
  const fieldOf = (name: string): Field => (name === 'id' ? { type: 'reference', title: resource?.title ?? WORDS.data.number, to: aboutOf(step.find!), required: true } : { ...(resource?.fields[name] ?? { type: 'text', title: name }), required: true });
  const by = Object.keys(step.where ?? {});
  const rest = ['id', ...(query?.filters ?? [])].filter((f) => !by.includes(f));
  const choose = (find: string) => change({ ...d, steps: d.steps.map((s) => { if (s.id !== id) return s; const q = queryOf(ctx.catalog, find); const fresh = !s.title || s.title === WORDS.fresh.find || s.title === queryOf(ctx.catalog, s.find)?.title; return { ...s, find, where: {}, ...(fresh && q ? { title: q.title } : {}) }; }) });
  return (
    <>
      <Section title={S.find}>
        <div data-field="find"><Select label={S.find} empty disabled={fixed} placeholder={S.record} value={step.find} options={groupsOf(ctx, (c) => Object.entries(c.queries), (q) => q.title)} onChange={choose} /></div>
        {step.find && <Labelled label={S.findBy} field="where">
          {() => <>
            {by.map((name) => (
              <div key={name} className="fw-line2" style={{ alignItems: 'end' }}>
                <div>{name === 'id' && isObject(step.where?.id) && 'from' in step.where.id && step.where.id.from.endsWith('.id')
                  ? <Labelled label={fieldOf(name).title} field="where.id">{() => <SourceButton here={here} field={fieldOf(name)} title={fieldOf(name).title} data="where.id" value={step.where!.id} onChange={(v) => set(['where', 'id'], v)} />}</Labelled>
                  : <ValueField here={here} field={fieldOf(name)} at={`where.${name}`} value={step.where?.[name]} onChange={(v, as) => set(['where', name], isObject(v) && 'from' in v && fieldOf(name).type === 'reference' && !v.from.endsWith('.id') && name === 'id' ? { ...v, from: `${v.from}.id` } : v ?? '', as)} />}</div>
                {!fixed && <Tool icon={X} size={16} label={S.unset} onClick={() => { const { [name]: _gone, ...others } = step.where ?? {}; set(['where'], others); }} />}
              </div>
            ))}
            {!fixed && rest.length > 0 && <div style={{ marginTop: 8 }}><Select label={S.addBy} placeholder={S.addBy} value={undefined} options={rest.map((f) => ({ value: f, title: f === 'id' ? resource?.title ?? f : resource?.fields[f]?.title ?? f }))} onChange={(f) => set(['where', f], '')} /></div>}
          </>}
        </Labelled>}
        {step.find && <Labelled label={S.take} field="take">{() => <Select label={S.take} disabled={fixed} value={step.take ?? 'one'} options={[{ value: 'one', title: S.one }, { value: 'list', title: S.many }]} onChange={(v) => set(['take'], v)} />}</Labelled>}
      </Section>
      <Section title={WORDS.out.none}><GoTo at={['none']} to={step.none} label={WORDS.out.none} usual={S.usual(WORDS.out.attention)} /></Section>
      <Next step={step} />
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function FlowFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, id, change, fixed } = useStep();
  const d = ctx.graph.document;
  const flow = ctx.catalog?.flows.find((f) => f.id === step.flow);
  const asked = Object.fromEntries((flow?.ask ?? []).map((a) => [a.name, { ...a, title: a.title ?? a.name } as Field]));
  return (
    <>
      <Section title={S.flow}>
        <div data-field="flow"><Select label={S.flow} empty disabled={fixed} placeholder={S.record} value={step.flow} options={(ctx.catalog?.flows ?? []).filter((f) => f.id !== d.name).map((f) => ({ value: f.id, title: f.title }))} onChange={(v) => change({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, flow: v, input: {}, ...(!s.title || s.title === WORDS.fresh.flow ? { title: ctx.catalog?.flows.find((f) => f.id === v)?.title } : {}) } : s)) })} /></div>
      </Section>
      {Object.keys(asked).length > 0 && <Section title={S.data}><Inputs step={step} part="input" fields={asked} /></Section>}
      <Section title={WORDS.out.stopped}><GoTo at={['stopped']} to={step.stopped} label={WORDS.out.stopped} usual={S.usual(WORDS.out.undo)} /></Section>
      <Next step={step} />
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function UndoFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, pick } = useStep();
  const { sure, maybe } = knownAt(ctx.graph, step.id);
  const done = ctx.graph.document.steps.filter((s) => s.type === 'action' && (sure.has(s.id) || maybe.has(s.id)));
  return (
    <>
      <p className="fw-muted">{K.undo.hint}</p>
      <Section title={S.undoes2}>
        {done.length === 0 ? <p className="fw-muted">{S.undoesNone}</p> : (
          <ul className="fw-rows">
            {done.map((s) => {
              const undo = actionOf(ctx.catalog, s.action)?.undo;
              const words = s.undo === 'none' || (s.undo === undefined && undo && 'never' in undo) ? S.undoKeeps : isObject(s.undo) && 'by' in s.undo ? S.undoOwn : low((undo && 'title' in undo ? undo.title : undefined) ?? WORDS.out.undo);
              return <li key={s.id}><button type="button" className="fw-link" style={{ textAlign: 'left' }} onClick={() => pick(s.id)}>{titleOf(s)}</button><span className="fw-muted">{words}</span></li>;
            })}
          </ul>
        )}
      </Section>
      <Next step={step} />
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

function EndFields({ step }: Readonly<{ step: Step }>) {
  const { set, fixed } = useStep();
  return (
    <>
      <NameField step={step} />
      <Labelled label={S.endAs} field="as">{() => <Select label={S.endAs} disabled={fixed} value={step.as ?? 'completed'} options={[{ value: 'completed', title: S.completed }, { value: 'stopped', title: S.stopped }]} onChange={(v) => set(['as'], v === 'completed' ? undefined : v)} />}</Labelled>
    </>
  );
}

/** A kind of step only the service knows: filled in by what it says about it. */
function OtherFields({ step }: Readonly<{ step: Step }>) {
  const { ctx, here, set, fixed } = useStep();
  const kind = ctx.kinds.get(step.type);
  const parts = kind?.parts ?? [];
  const exits = exitsOf(step, undefined, ctx.kinds);
  return (
    <>
      <p className="fw-muted">{kind?.hint ?? S.unknown}</p>
      {parts.length > 0 && <Section title={S.data}>{parts.map((p) => {
        const place = p.at.split('.');
        const value = place.reduce((x: any, k) => x?.[k], step);
        const labelled = (field: ReactNode) => <Labelled key={p.at} label={p.title} need={!!p.required} field={p.at}>{() => field}</Labelled>;
        switch (p.kind) {
          case 'who': return labelled(<WhoField here={here} value={value} at={p.at} label={p.title} onChange={(v) => set(place, v)} />);
          case 'span': return labelled(<SpanInput label={p.title} value={value} disabled={fixed} empty={p.required} onChange={(v) => set(place, v, p.at)} />);
          case 'when': return labelled(<div className="fw-cond"><Rule here={here} at={p.at} value={value} onChange={(v, as) => set(place, v, as)} /></div>);
          case 'event': return labelled(<Select label={p.title} disabled={fixed} empty={p.required} value={value} options={eventsOf(ctx)} onChange={(v) => set(place, v)} />);
          case 'choice': return labelled(<Select label={p.title} disabled={fixed} empty={p.required} value={value === undefined ? undefined : String(value)} options={(p.options ?? []).map((o) => ({ value: String(o.value), title: o.title }))} onChange={(v) => set(place, p.options?.find((o) => String(o.value) === v)?.value ?? v)} />);
          case 'switch': return <label key={p.at} className="fw-check" data-field={p.at}><input type="checkbox" checked={!!value} disabled={fixed} onChange={(e) => set(place, e.target.checked)} />{p.title}</label>;
          default: return <ValueField key={p.at} here={here} at={p.at} title={p.title} field={{ type: 'text', title: p.title, required: p.required }} value={value} onChange={(v, as) => set(place, v, as)} />;
        }
      })}</Section>}
      {exits.map((e) => <Section key={e.name} title={exitWords(at(ctx, step.id), step.id, e) || S.then}><GoTo at={e.at} to={e.to} label={S.goTo} /></Section>)}
      <Section title={S.aboutStep}><NameField step={step} /></Section>
    </>
  );
}

// ── what starts the flow ──

const HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

function StartFields() {
  const { ctx, set, change, fixed, here } = useStep();
  const d = ctx.graph.document;
  const { event, manual, schedule, when } = d.start ?? {};
  const [ruled, setRuled] = useState(false);
  const kind = event !== undefined ? 'event' : schedule ? 'schedule' : manual ? 'manual' : undefined;
  const begin = (to: 'event' | 'manual' | 'schedule', more?: Partial<Start>) => change(withStart(d, to === 'event' ? { event: '' } : to === 'manual' ? { manual: { ask: [] } } : { schedule: { every: 'day', at: '07:00' }, ...more }));
  const setSchedule = (s: Start['schedule']) => set(['start', 'schedule'], s);
  return (
    <>
      <Section title={S.starts}>
        <Select label={S.starts} empty disabled={fixed} placeholder={S.record} value={kind} options={[{ value: 'event', title: S.startsEvent }, { value: 'manual', title: SCREEN.begin.manual }, { value: 'schedule', title: SCREEN.begin.schedule }]} onChange={(k) => begin(k as 'event')} />
        {kind === 'event' && <div style={{ marginTop: 8 }} data-field="start.event"><Select label={S.event} empty disabled={fixed} placeholder={S.record} value={event || undefined} options={eventsOf(ctx)} onChange={(v) => change(withStart(d, { event: v }))} /></div>}
        {kind === 'schedule' && schedule && (
          <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <div className="fw-two">
              <Select label={S.when} disabled={fixed} value={schedule.every} options={(['day', 'week', 'month'] as const).map((e) => ({ value: e, title: S[e] }))} onChange={(every) => setSchedule({ every, at: schedule.at, ...(every === 'day' ? {} : { on: every === 'week' ? ['mon'] : [1] }) })} />
              <Select label={S.at} disabled={fixed} value={schedule.at} options={(HOURS.includes(schedule.at) ? HOURS : [schedule.at, ...HOURS]).map((h) => ({ value: h, title: `${S.at} ${h.replace(':', '.')}` }))} onChange={(hour) => setSchedule({ ...schedule, at: hour })} />
            </div>
            {schedule.every !== 'day' && (
              <div className="fw-pickone">{(schedule.every === 'week' ? Object.entries(WORDS.days) : Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1)] as const)).map(([value, title]) => { const on = !!schedule.on?.includes(value); return <button key={value} type="button" aria-pressed={on} disabled={fixed} style={schedule.every === 'month' ? { minWidth: 40, padding: 0 } : undefined} onClick={() => { const next = on ? schedule.on!.filter((x) => x !== value) : [...(schedule.on ?? []), value]; if (next.length) setSchedule({ ...schedule, on: next }); }}>{title}</button>; })}</div>
            )}
          </div>
        )}
      </Section>
      {kind === 'manual' && <Asks />}
      {kind !== undefined && kind !== 'schedule' && (
        <Section title={S.startsOnly}>
          {when || ruled ? <div className="fw-cond"><Rule here={here} at="start.when" value={when} onChange={(v, as) => set(['start', 'when'], v, as)} />{!fixed && <button type="button" className="fw-add" onClick={() => { set(['start', 'when'], undefined); setRuled(false); }}><X size={16} aria-hidden="true" />{S.unset}</button>}</div>
            : fixed ? <p className="fw-muted">{WORDS.sub.event}</p> : <button type="button" className="fw-add" onClick={() => setRuled(true)}><Plus size={16} aria-hidden="true" />{S.addOnlyIf}</button>}
        </Section>
      )}
      <Stops />
      <Section title={S.usually}>
        <ul className="fw-rows">
          <li><span>{S.refusedAnywhere}</span><GoTo at={['defaults', 'refused']} to={d.defaults?.refused} label={S.refusedAnywhere} plus={false} usual={WORDS.out.undo} /></li>
          <li><span>{S.silentAnywhere}</span><SpanInput label={S.silentAnywhere} disabled={fixed} value={d.defaults?.retry?.for ?? '1h'} onChange={(v) => set(['defaults', 'retry', 'for'], v, 'defaults.retry')} /></li>
          <li><span>{S.then}</span><GoTo at={['defaults', 'failed']} to={d.defaults?.failed} label={S.then} plus={false} usual={WORDS.out.attention} /></li>
        </ul>
      </Section>
      <Section title={S.more}>
        <Labelled label={S.flowName} field="title">{() => <TextInput label={S.flowName} empty value={d.title} disabled={fixed} onChange={(v) => set(['title'], v || undefined, 'title')} />}</Labelled>
        <Labelled label={S.flowAbout} field="description">{() => <TextInput label={S.flowAbout} rows={3} value={d.description} disabled={fixed} onChange={(v) => set(['description'], v || undefined, 'description')} />}</Labelled>
        <Labelled label={S.owner} field="owner">{() => <WhoField here={here} value={d.owner} at="owner" label={S.owner} onChange={(who) => set(['owner'], who)} />}</Labelled>
      </Section>
    </>
  );
}

/** What ends a process, wherever it is. */
function Stops() {
  const { ctx, here, set, fixed } = useStep();
  const stops = ctx.graph.document.stop ?? [];
  return (
    <Section title={S.stops}>
      {stops.map((s, i) => (
        <div key={i} className="fw-cond" data-field={`stop.${i}`}>
          <div className="fw-cond__top">
            <input aria-label={S.name} style={{ marginLeft: 0 }} value={s.title ?? ''} placeholder={eventOf(ctx.catalog, s.event)?.title ?? S.event} disabled={fixed} onChange={(e) => set(['stop', i, 'title'], e.target.value || undefined, `stop.${i}.title`)} />
            {!fixed && <Tool icon={Trash2} size={15} label={S.unset} onClick={() => { const rest = stops.filter((_, k) => k !== i); set(['stop'], rest.length ? rest : undefined); }} />}
          </div>
          <Select label={S.event} empty disabled={fixed} placeholder={S.record} value={s.event || undefined} options={eventsOf(ctx)} onChange={(event) => { const [m] = matchesFor(here, event); set(['stop'], stops.map((x, k) => { if (k !== i) return x; const { when: _when, match: _match, ...rest } = x; return { ...rest, event, ...(m ? { match: { [m.field]: m.path } } : {}) }; })); }} />
          {s.event && <MatchField here={here} event={s.event} value={s.match} at={`stop.${i}.match`} onChange={(match) => set(['stop', i, 'match'], match)} />}
          {s.event && <div style={{ marginTop: 10 }}><Rule here={{ ...here, event: s.event }} at={`stop.${i}.when`} value={s.when} onChange={(when, as) => set(['stop', i, 'when'], when, as)} /></div>}
          <div className="fw-goes"><span>{S.to}</span><GoTo at={['stop', i, 'next']} to={s.next} label={S.stopThen} usual={WORDS.out.undo} plus={false} /></div>
        </div>
      ))}
      {!fixed && stops.length < 10 && <button type="button" className="fw-add" onClick={() => set(['stop'], [...stops, { event: '' }])}><Plus size={16} aria-hidden="true" />{S.addStop}</button>}
    </Section>
  );
}

/** What somebody is asked who starts the flow. */
function Asks() {
  const { ctx, set, fixed } = useStep();
  const asks = ctx.graph.document.start?.manual?.ask ?? [];
  const put = (next: Ask[]) => set(['start', 'manual', 'ask'], next);
  const kinds: FieldType[] = ['text', 'number', 'integer', 'boolean', 'date', 'datetime', 'reference'];
  const targets = groupsOf(ctx, (c) => Object.entries(c.resources).filter(([, r]) => r.nameField).map(([k, r]) => [`${c.component}.${k}`, r] as [string, typeof r]), (r) => r.title);
  const nameFor = () => { let n = asks.length + 1; while (asks.some((a) => a.name === `answer${n}`)) n += 1; return `answer${n}`; };
  return (
    <Section title={S.asks}>
      {asks.map((a, i) => (
        <div key={a.name} className="fw-cond">
          <div className="fw-cond__top"><input aria-label={S.question} style={{ marginLeft: 0 }} value={a.title ?? ''} placeholder={S.question} disabled={fixed} onChange={(e) => set(['start', 'manual', 'ask', i, 'title'], e.target.value || undefined, `ask.${i}`)} />{!fixed && <Tool icon={Trash2} size={15} label={S.unset} onClick={() => put(asks.filter((_, k) => k !== i))} />}</div>
          <Select label={S.askKind} disabled={fixed} value={a.type} options={kinds.map((k) => ({ value: k, title: S.types[k] }))} onChange={(type) => put(asks.map((x, k) => { if (k !== i) return x; const { to: _to, ...rest } = x; return { ...rest, type, ...(type === 'reference' ? { to: '' } : {}) }; }))} />
          {a.type === 'reference' && <div style={{ marginTop: 8 }}><Select label={S.types.reference} empty disabled={fixed} placeholder={S.record} value={[a.to].flat()[0] || undefined} options={targets} onChange={(to) => put(asks.map((x, k) => (k === i ? { ...x, to } : x)))} /></div>}
          <label className="fw-check"><input type="checkbox" checked={!!a.required} disabled={fixed} onChange={(e) => put(asks.map((x, k) => (k === i ? { ...x, required: e.target.checked } : x)))} />{S.askMust}</label>
        </div>
      ))}
      {!fixed && <button type="button" className="fw-add" onClick={() => put([...asks, { name: nameFor(), type: 'text', title: '', required: true }])}><Plus size={16} aria-hidden="true" />{S.addAsk}</button>}
    </Section>
  );
}
