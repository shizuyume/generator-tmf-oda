import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AlignLeft, CircleSlash, TriangleAlert } from 'lucide-react';
import { NeuronBadge, NeuronBreadcrumb, NeuronButton } from 'neudela';
import type { BreadcrumbItem } from 'neudela';
import PageTitle from '../components/PageTitle';
import type { ToastSeverity } from '../components/Toast';
import { formatDateRangeLabel } from '../components/list-table/format';
import { CURRENCY } from '../portal/components';
import { usePlace } from '../resource/place';
import { useUnsaved } from '../resource/useUnsaved';
import { useAccess } from '../service/access';
import { arrange, CARD_HEIGHT, SAYS_HEIGHT } from './arrange';
import Bar from './Bar';
import Begin from './Begin';
import Changes from './Changes';
import Chooser from './Chooser';
import { connect, copy, insert, like, lineKey, move, onLine, outline, paste, remove, spotAt, fold, waysOn, withStart, write } from './change';
import type { Changed, Choice, Clip, Spot } from './change';
import { problemsOf, withAction } from './check';
import { merge } from './compare';
import type { Fix } from './check';
import Find from './Find';
import { graphOf } from './graph';
import type { Graph } from './graph';
import { Keeping } from './keeping';
import type { Copy, Store } from './keeping';
import { kindsOf, stepOf } from './kinds';
import type { At } from './kinds';
import Listing from './Listing';
import Picture from './Picture';
import type { Editing, Mark } from './Picture';
import Panel from './Panel';
import Publish from './Publish';
import { at, exitWords, shortWords, stopWords, titleOf, wayWords } from './say';
import type { Ctx } from './say';
import { flows, keeperOf } from './service';
import { actionOf, filled } from './sources';
import StepPanel from './StepPanel';
import Summary from './Summary';
import Trial from './Trial';
import { useExample } from './example';
import { START } from './types';
import type { Catalog, Draft, FlowDocument, FlowInfo, Problem, Step } from './types';
import { WORDS } from './text';
import { SCREEN } from './words';
import { useDesk, useRoom, useShown, useStepKeys, useWidth } from './useDesk';
import { usesOf } from './uses';
import { ConflictDialog, LeftDialog, UsedDialog, WhichDialog } from './dialogs';
import type { View } from './useView';
import Wrongs from './Wrongs';

const T = SCREEN;

export interface ComposerProps {
  info: FlowInfo;
  draft: Draft;
  catalog: Catalog | null;
  /** What a flow can be put together from could not be read. */
  failed: boolean;
  onCatalog: () => void;
  /** Reads the flow again: it was published, or changed by somebody else. */
  reload: () => Promise<void>;
  onMessage: (message: string, severity?: ToastSeverity) => void;
  rights: { update: boolean; publish: boolean };
}

/** What is copied goes into any flow, as long as this page is open. */
let clipboard: Clip | null = null;

const storeOf = (key: string): Store => ({
  get: () => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') as Copy | null; } catch { return null; } },
  set: (copy) => { try { if (copy) localStorage.setItem(key, JSON.stringify(copy)); else localStorage.removeItem(key); } catch { /* then only the service has it */ } },
});

type Open = { kind: 'none' } | { kind: 'step'; field?: string } | { kind: 'story' } | { kind: 'wrong' } | { kind: 'add'; spot: string; exits?: { from: string; at: At }[] } | { kind: 'move'; id: string } | { kind: 'other'; id: string };

/** A flow is put together: its picture or its list, and beside it what is set for one step. */
export default function Composer({ info, draft, catalog, failed, onCatalog, reload, onMessage, rights }: Readonly<ComposerProps>) {
  const { place, go, name, listHref, hrefOf, question } = usePlace();
  const { me } = useAccess();
  const root = useRef<HTMLDivElement>(null);
  const deskBox = useRef<HTMLDivElement>(null);
  const width = useWidth(root);
  useRoom(root);
  const narrow = width <= 640;
  const covering = width < 1100;
  const kinds = useMemo(() => kindsOf([], catalog), [catalog]);
  const fixed = !rights.update;

  // ── the draft, and how it is kept ──
  const [store] = useState(() => storeOf(`flow:${me ?? ''}:${info.id}`));
  const [left, setLeft] = useState<Copy | null>(() => (fixed ? null : store.get()));
  const [keeping] = useState(() => new Keeping({ draft, service: keeperOf(info.id), store, kinds }));
  if (left) keeping.waiting = true;
  useSyncExternalStore(keeping.subscribe, () => keeping.state);
  const { state } = keeping;
  const desk = useDesk(draft.document, place.item);
  const { document: d, picked, pick, change, look, say } = desk;
  useEffect(() => { if (!fixed) keeping.show(d); }, [keeping, d, fixed]);
  keeping.brought = (next, took, who) => {
    change(next, { said: T.brought(who?.name ?? T.clash.somebody, took.length) });
    onMessage(T.brought(who?.name ?? T.clash.somebody, took.length));
  };
  useEffect(() => {
    const now = () => { if (keeping.dirty) void keeping.flush(); };
    const seen = () => { if (document.hidden) now(); else if (!keeping.dirty && !fixed) void keeping.refresh(); };
    window.addEventListener('online', now);
    document.addEventListener('visibilitychange', seen);
    return () => { window.removeEventListener('online', now); document.removeEventListener('visibilitychange', seen); keeping.stop(); };
  }, [keeping, fixed]);
  // a draft comes without what is wrong with it: it may have been left like that, or the app has changed since
  useEffect(() => { if (!fixed) flows.check(info.id).then(({ problems: all }) => keeping.opened(all), () => {}); }, [keeping, fixed, info.id]);
  useUnsaved(!fixed && keeping.dirty);
  // the last change may still be on its way when somebody leaves: then there is nothing to ask
  useEffect(() => { if (question && !fixed) void keeping.flush().then((kept) => { if (kept) question.leave(); }); }, [question, keeping, fixed]);
  /** What is done around the flow is about what the service has. */
  const onceKept = useCallback((then: () => void) => { void (fixed ? Promise.resolve(true) : keeping.flush()).then((kept) => { if (kept) then(); }); }, [keeping, fixed]);

  // ── the flow, looked at from every side ──
  const graph = useMemo(() => graphOf(d, kinds), [d, kinds]);
  const ctx: Ctx = useMemo(() => ({ catalog, graph, step: START, kinds, currency: CURRENCY }), [catalog, graph, kinds]);
  const problems = useMemo(() => (fixed ? [] : problemsOf(ctx, keeping.answer?.problems, keeping.about)), [ctx, fixed, keeping.answer, keeping.about]);
  const errors = problems.filter((p) => p.level === 'error');
  const marks = useMemo(() => {
    const all = new Map<string, Mark>();
    const stops = stopWords(ctx);
    if (stops) all.set(START, { is: 'stop', icon: CircleSlash, words: stops });
    // only what has to be put right is on the cards; what is good to know is in the list, and at its step
    const wrong = new Map<string, Problem[]>();
    for (const p of problems) if (p.level === 'error') wrong.set(p.step ?? START, [...(wrong.get(p.step ?? START) ?? []), p]);
    for (const [id, own] of wrong) all.set(id, { is: 'wrong', icon: TriangleAlert, words: shortWords(ctx, own) });
    return all;
  }, [ctx, problems]);
  const folded = useMemo(() => new Set(d.view?.folded ?? []), [d.view?.folded]);
  const p = useMemo(() => arrange(graph, { heightOf: (id) => CARD_HEIGHT + (marks.has(id) ? SAYS_HEIGHT : 0), folded }), [graph, marks, folded]);
  const mark = useCallback((id: string) => marks.get(id), [marks]);
  const loose = graph.document.steps.filter((s) => !graph.reached.has(s.id));

  // ── on screen ──
  const [shown, setShown] = useShown(narrow);
  const [open, setOpen] = useState<Open>({ kind: place.item && (place.item === START || stepOf(d, place.item)) ? 'step' : 'none' });
  const [token, setToken] = useState(0);
  const view = useRef<View | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const fresh = !d.start?.event && !d.start?.manual && !d.start?.schedule && d.steps.every((s) => s.type === 'end');
  const tab = place.tab === 'try' ? 'try' : place.tab === 'changes' ? 'changes' : 'edit';
  const editing = !fixed && tab === 'edit';
  useStepKeys(root, desk, editing);
  const title = d.title ?? info.title;
  useEffect(() => { name?.(`${tab === 'try' ? T.trial.title(title) : title}`); return () => name?.(undefined); }, [name, tab, title]);
  const sample = useExample(ctx, editing || tab === 'try');

  // a link to a step leads there; the address follows once everything is kept
  useEffect(() => {
    if (tab !== 'edit' || keeping.dirty || (picked ?? undefined) === (place.item ?? undefined)) return;
    go({ id: info.id, form: 'build', tab: picked ? 'edit' : undefined, item: picked }, { replace: true, still: true });
    // when something else is picked, or the last change is kept
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, state.kind]);

  const focusCard = useCallback((id: string) => {
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>(`.fw-view [data-id="${CSS.escape(id)}"] .fw-card__main, .fw-view .fw-row[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      view.current?.show(id);
    });
  }, []);
  const openStep = useCallback((id: string, field?: string) => {
    pick(id);
    setOpen({ kind: 'step', field });
    setToken((n) => n + 1);
    view.current?.show(id);
  }, [pick]);
  /** …also to one behind a way that is not shown. */
  const find = useCallback((id: string) => {
    if (!p.places.has(id)) look({ ...d, view: { ...d.view, folded: [] } });
    openStep(id);
    focusCard(id);
  }, [p, look, d, openStep, focusCard]);
  const close = useCallback(() => {
    if (picked) focusCard(picked);
    pick(undefined);
    setOpen({ kind: 'none' });
  }, [pick, picked, focusCard]);

  // ── what can be done ──

  const after = useCallback(({ document, gone: lost, id }: Changed, words: string, keepOpen = true) => {
    const others = lost.filter((s) => s.type !== 'end');
    change(document, { picked: id ?? null, said: words });
    setGone(others.length ? T.goneToo(others.map(titleOf)) : null);
    if (id && keepOpen) { setOpen({ kind: 'step' }); focusCard(id); }
  }, [change, focusCard]);

  /** Where something is put: a + of the picture, or a way named in a panel. */
  const spotFor = (o: Extract<Open, { kind: 'add' }>): Spot | undefined => (o.exits ? { ways: o.exits, joins: [], to: (o.exits[0].from === START ? d : stepOf(d, o.exits[0].from) as any) && targetAt(d, o.exits[0]) } : spotAt(p, o.spot));
  const adding = open.kind === 'add' ? spotFor(open) : undefined;
  const choose = (choice: Choice) => {
    if (!adding) return;
    const before = adding.ways[0] && titleOf(stepOf(d, adding.ways[0].from));
    const done = insert(d, adding, choice, catalog, kinds);
    after(done, T.added(titleOf(stepOf(done.document, done.id)), adding.ways[0]?.from === START ? undefined : before), choice.type !== 'end');
    if (choice.type === 'end') setOpen({ kind: 'none' });
  };
  const connectTo = (to: string) => {
    if (!adding) return;
    const from = adding.ways[0]?.from;
    after({ ...connect(d, adding, to, kinds), id: from && from !== START ? from : undefined }, `${T.goesOn} ${to}`, false);
    setOpen({ kind: 'none' });
  };
  const pasteHere = () => {
    if (!adding || !clipboard) return;
    const done = paste(d, adding, clipboard, kinds);
    after(done, T.added(titleOf(stepOf(done.document, done.id))));
  };
  const copyStep = useCallback((id: string, whole: boolean) => {
    clipboard = copy(d, id, whole, kinds);
    onMessage(`${T.copied}: ${titleOf(stepOf(d, id))}`);
  }, [d, kinds, onMessage]);

  const [asked, setAsked] = useState<{ kind: 'which' | 'used'; id: string; follow?: string } | null>(null);
  const removeNow = (id: string, follow?: string) => {
    setAsked(null);
    const step = stepOf(d, id)!;
    const beside = p.owner.get(id);
    const done = remove(d, id, follow, kinds);
    const others = done.gone.filter((s) => s.id !== id && s.type !== 'end');
    const words = others.length ? T.removedMore(titleOf(step), others.map(titleOf)) : T.removed(titleOf(step));
    change(done.document, { picked: null, said: words });
    setGone(words);
    setOpen({ kind: 'none' });
    if (beside) focusCard(beside);
  };
  const askRemove = useCallback((id: string, follow?: string) => {
    if (follow === undefined && waysOn(d, id, kinds).length > 1) { setAsked({ kind: 'which', id }); return; }
    const lost = remove(d, id, follow, kinds).gone.map((s) => s.id);
    if (usesOf(ctx, new Set(lost)).length) setAsked({ kind: 'used', id, follow });
    else removeNow(id, follow);
    // removeNow is made from the same flow
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, kinds, ctx, p]);

  const moveTo = useCallback((id: string, key: string) => {
    const spot = spotAt(p, key);
    const done = spot && move(d, id, spot, kinds);
    if (done === null) { onMessage(T.notThere, 'warning'); say(T.notThere); return; }
    if (done) after(done, T.moved(titleOf(stepOf(d, id))));
  }, [d, kinds, p, after, onMessage, say]);
  /** One place further along its way, or back. */
  const stepBy = useCallback((id: string, by: 1 | -1) => {
    const own = p.lines.find((l) => l.from === id && l.main);
    if (by === 1) {
      const next = own && p.places.get(own.to)?.kind === 'step' ? p.lines.find((l) => l.from === own.to && l.main) : undefined;
      if (next) moveTo(id, lineKey(next));
      return;
    }
    const before = p.owner.get(id);
    const line = before && before !== START ? p.lines.find((l) => l.to === before) : undefined;
    if (line) moveTo(id, lineKey(line));
  }, [p, moveTo]);

  const most = catalog?.limits.steps ?? 100;
  const full = d.steps.length >= most;
  const edit: Editing | undefined = editing ? {
    adding: open.kind === 'add' ? open.spot : undefined,
    onAdd: (spot) => { if (open.kind === 'move') { setOpen({ kind: 'none' }); moveTo(open.id, spot); return; } pick(undefined); setOpen({ kind: 'add', spot }); },
    onMove: moveTo,
    onRemove: askRemove,
    onStep: stepBy,
    full,
    onUnfold: (id) => look(fold(d, id, false)),
  } : undefined;

  const set = useCallback((place2: At, value: unknown, as?: string) => { if (picked) change(write(d, picked, place2, value), { as: as && `${picked} ${as}` }); }, [change, d, picked]);
  const fix = (problem: Problem, f: Fix) => {
    if (f.remove && problem.step) { askRemove(problem.step); return; }
    if (f.change) change(f.change(d));
    openStep(problem.step ?? START, f.change && f.field === undefined ? undefined : f.field);
  };

  // the keyboard on a card: copy and paste
  const onKey = (e: React.KeyboardEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('.fw-view [data-id]')?.dataset.id;
    if (!edit || !id || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'c' && id !== START && !window.getSelection()?.toString()) { e.preventDefault(); copyStep(id, e.shiftKey); } else if (key === 'v' && clipboard) {
      const line = p.lines.find((l) => l.from === id && l.main);
      if (!line) return;
      e.preventDefault();
      const done = paste(d, onLine(line), clipboard, kinds);
      after(done, T.added(titleOf(stepOf(done.document, done.id))));
    }
  };

  // ── publishing ──
  const [publishing, setPublishing] = useState(false);
  const publish = publishing && (
    <Publish
      ctx={ctx} info={info} seen={keeping.basis} warnings={problems.filter((x) => x.level === 'warning')} onClose={() => setPublishing(false)}
      onProblems={(all) => { setPublishing(false); keeping.found(all.map((x) => ({ ...x, step: x.step ?? null }))); setOpen({ kind: 'wrong' }); }}
      onChanged={() => { setPublishing(false); void keeping.refresh(); }}
      onChanges={() => { setPublishing(false); go({ id: info.id, form: 'build', tab: 'changes', item: undefined }, { still: true }); }}
      // the dialog stays until the new draft is on screen: what is written meanwhile would be written on the old one
      onDone={(version) => { void reload().then(() => { setPublishing(false); onMessage(T.out.done(version.number)); }); }}
    />
  );

  // ── what it looks like ──

  const crumbs: BreadcrumbItem[] = [
    { label: T.title, href: listHref, onClick: () => onceKept(() => go({})) },
    { label: title, href: hrefOf?.(info.id), onClick: () => onceKept(() => go({ id: info.id })) },
    { label: tab === 'try' ? T.try : tab === 'changes' ? T.changes.title : fixed ? T.look : T.build },
  ];
  const head = (
    <header className="fw-head">
      <NeuronBreadcrumb items={crumbs} />
      <PageTitle className="">{tab === 'try' ? T.trial.title(title) : title}</PageTitle>
      <NeuronBadge variant={info.draft || keeping.answer?.differs || !info.version ? 'info' : 'gray'} size="sm" pill>{info.draft || keeping.answer?.differs || !info.version ? T.draft : T.home.version(info.version.number)}</NeuronBadge>
      <span className="fw-head__note">{info.version ? T.inForce(info.version.number, dayOf(info.version.publishedAt)) : T.never}</span>
    </header>
  );

  // ── the picture, or the list ──
  // What is typed is seen at once in its field; the picture of a large flow is drawn again when there is time for it.
  // A step that comes, goes, moves or is folded is drawn at once. What it is given stays the same between drawings.
  const now = useMemo(() => ({ ctx, p, mark }), [ctx, p, mark]);
  const later = useDeferredValue(now);
  const drawn = later === now || shapeOf(later.ctx.graph) !== shapeOf(graph) ? now : later;
  const latest = useRef({ openStep, close, edit, pick });
  latest.current = { openStep, close, edit, pick };
  const pickHere = useCallback((id: string) => latest.current.openStep(id), []);
  const leave = useCallback(() => latest.current.close(), []);
  const addingAt = open.kind === 'add' ? open.spot : undefined;
  const editHere = useMemo<Editing | undefined>(() => (editing ? {
    adding: addingAt,
    onAdd: (spot) => latest.current.edit?.onAdd(spot),
    onMove: (id, spot) => latest.current.edit?.onMove(id, spot),
    onRemove: (id) => latest.current.edit?.onRemove(id),
    onStep: (id, by) => latest.current.edit?.onStep(id, by),
    full,
    onUnfold: (id) => latest.current.edit?.onUnfold(id),
  } : undefined), [editing, addingAt, full]);
  const viewHere = useCallback((v: View) => { view.current = v; }, []);
  const leaving = open.kind !== 'none' || !!picked;
  const covered = covering && !narrow && open.kind !== 'none' ? 388 : 0;
  const story = narrow && !fresh;
  const drawing = useMemo(() => {
    const shared = { ctx: drawn.ctx, p: drawn.p, mark: drawn.mark, label: T.steps, picked, onPick: pickHere, onLeave: leaving ? leave : undefined, edit: editHere, begin: place.item };
    return shown === 'picture'
      ? <Picture {...shared} covered={covered} viewRef={viewHere} />
      : <Listing {...shared} top={story && <button type="button" className="fw-add" onClick={() => { latest.current.pick(undefined); setOpen({ kind: 'story' }); }}><AlignLeft size={16} aria-hidden="true" />{WORDS.story.read}</button>} />;
  }, [shown, drawn, picked, pickHere, leaving, leave, editHere, place.item, covered, viewHere, story]);

  if (tab === 'try') {
    return (
      <Trial
        ctx={ctx} info={info} head={head} root={root} narrow={narrow} covering={covering} shown={shown} onShown={setShown} sample={sample}
        onBack={() => go({ id: info.id, form: 'build', tab: undefined, item: undefined }, { still: true })}
        onFix={(step, field) => { go({ id: info.id, form: 'build', tab: undefined, item: undefined }, { still: true }); openStep(step ?? START, field); }}
      />
    );
  }
  if (tab === 'changes') {
    return (
      <Changes
        ctx={ctx} info={info} head={head} root={root} narrow={narrow} covering={covering} shown={shown} onShown={setShown} rights={rights} onMessage={onMessage}
        onBack={() => go({ id: info.id, form: 'build', tab: undefined, item: undefined }, { still: true })}
        onPublish={rights.publish && errors.length === 0 ? () => onceKept(() => setPublishing(true)) : undefined}
      >{publish}</Changes>
    );
  }

  const step = picked && picked !== START ? stepOf(d, picked) : undefined;
  const sheet = open.kind !== 'none';
  const panel = open.kind === 'add' && edit
    ? <Chooser key={open.spot} ctx={ctx} p={p} clip={clipboard} failed={failed} onRetry={onCatalog} target={adding?.to} onChoose={choose} onConnect={connectTo} onPaste={pasteHere} onClose={() => { setOpen({ kind: 'none' }); }} />
    : open.kind === 'other' && step
      ? <Chooser key="other" ctx={ctx} p={p} failed={failed} onRetry={onCatalog} onChoose={(c) => { if (c.type === 'action' && 'action' in c) { change({ ...d, steps: d.steps.map((s) => (s.id === step.id ? withActionOf(ctx, s, c.name) : s)) }); setOpen({ kind: 'step' }); } }} onConnect={() => {}} onPaste={() => {}} onClose={() => setOpen({ kind: 'step' })} />
      : open.kind === 'move' ? <Panel title={T.moving.title} sub={T.moving.sub} sheet={!narrow} onClose={() => setOpen({ kind: 'step' })}><Places ctx={ctx} p={p} id={open.id} onPick={(key) => { setOpen({ kind: 'none' }); moveTo(open.id, key); }} /></Panel>
        : open.kind === 'wrong' ? <Wrongs ctx={ctx} problems={problems} onFix={fix} onClose={() => setOpen({ kind: 'none' })} />
          : fresh && edit && !picked ? <Begin catalog={catalog} own={info.id} sheet={sheet || !narrow} onStart={(by) => { change(withStart(d, by), { picked: START }); setOpen({ kind: 'step' }); }} onOutline={(kind) => { change(outline(kind, d, catalog)); setOpen({ kind: 'none' }); }} onExample={(f) => { void flows.version(f.id, f.version!.number).then((v) => { change(like(d, v.document), { picked: null }); onMessage(T.begin.loaded); setOpen({ kind: 'none' }); }, () => onMessage(T.all.failed, 'error')); }} onClose={narrow ? () => setOpen({ kind: 'none' }) : undefined} />
            : picked && (picked === START || step) ? (
              <StepPanel
                key={picked} ctx={ctx} id={picked} fixed={fixed} set={set} change={change} problems={problems} sample={sample.record} host={deskBox}
                narrow={narrow}
                lead={(at2, to) => after({ ...connect(d, { ways: [{ from: picked, at: at2 }], joins: [], to }, to, kinds), id: picked }, '', false)}
                add={(at2) => setOpen({ kind: 'add', spot: `:${picked}.${at2.join('.')}`, exits: [{ from: picked, at: at2 }] })}
                pick={openStep} sheet={sheet} field={open.kind === 'step' ? open.field : undefined} token={token} onClose={close} onFix={fix}
                onRemove={() => askRemove(picked)} onCopy={(whole) => copyStep(picked, whole)} onMove={() => setOpen({ kind: 'move', id: picked })}
                onFold={(closed) => look(fold(d, picked, closed))} onOther={() => setOpen({ kind: 'other', id: picked })}
              />
            ) : <Summary ctx={ctx} p={p} info={info} fixed={fixed} sheet={open.kind === 'story'} onPick={(id) => openStep(id)} onClose={() => setOpen({ kind: 'none' })} />;

  const near = !full && d.steps.length >= most * 0.8;
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={root} className="lab-page fw fw--desk" onKeyDown={onKey} onBlur={(e) => { if (!fixed && !e.currentTarget.contains(e.relatedTarget)) void keeping.flush(); }}>
      {head}
      <Bar
        keeping={keeping} fixed={fixed} undo={desk.undo} redo={desk.redo} shown={shown} onShown={setShown}
        find={d.steps.length > 6 && <Find ctx={ctx} p={p} onPick={find} />}
        open={fresh ? null : errors.length} notes={problems.length - errors.length} onOpen={() => { pick(undefined); setOpen({ kind: 'wrong' }); }}
        onTry={fresh ? undefined : () => { void keeping.flush(); go({ id: info.id, form: 'build', tab: 'try', item: undefined }, { still: true }); }}
        onPublish={rights.publish ? () => (errors.length ? (pick(undefined), setOpen({ kind: 'wrong' })) : onceKept(() => setPublishing(true))) : fresh ? undefined : () => onceKept(() => go({ id: info.id, form: 'build', tab: 'changes', item: undefined }, { still: true }))}
        publishLabel={rights.publish ? T.publish : T.changes.title}
        note={<>
          {state.kind === 'refused' && <p className="fw-bar__note" role="alert">{state.right ? T.rightsGone : WORDS.refused.shape} <button type="button" className="fw-link" onClick={() => { void navigator.clipboard?.writeText(JSON.stringify(d, null, 2)).then(() => onMessage(T.copied)); }}>{T.copyText}</button></p>}
          {(full || near) && !fixed && <p className="fw-bar__note">{full ? T.most(d.steps.length) : T.nearly(d.steps.length, most)}</p>}
        </>}
      />
      <div ref={deskBox} className="fw-desk">
        {drawing}
        {panel}
        {gone && desk.undo && <div className="fw-gone" role="status"><span>{gone}</span><NeuronButton size="sm" variant="secondary" onClick={() => { setGone(null); desk.undo?.(); }}>{T.takeBack}</NeuronButton></div>}
      </div>
      {loose.length > 0 && <p className="dt-sr-only">{T.loose}: {loose.map(titleOf).join(', ')}</p>}
      <p className="dt-sr-only" role="status">{desk.said.text}{desk.said.n % 2 ? '\u00a0' : ''}</p>

      {left && <LeftDialog at={left.at} onTake={() => { setLeft(null); keeping.waiting = false; change(merge(left.base, left.mine, keeping.draft.document, kinds).document); }} onDrop={() => { setLeft(null); keeping.waiting = false; store.set(null); }} />}
      {state.kind === 'clash' && <ConflictDialog key={state.theirs.changedAt ?? ''} ctx={ctx} state={state} onSettle={(whole) => { change(whole); keeping.settle(whole); }} />}
      {asked?.kind === 'which' && <WhichDialog step={stepOf(d, asked.id)!} onClose={() => setAsked(null)} onPick={(to) => { setAsked(null); askRemove(asked.id, to); }} ways={waysOn(d, asked.id, kinds).map((w) => { const exits = graph.exits.get(asked.id)!.filter((e) => e.to === w.to); return { key: w.to, title: exits.length ? wayWords(at(ctx, asked.id), asked.id, { exits, told: true }) || exitWords(at(ctx, asked.id), asked.id, exits[0]) || T.goesOn : T.goesOn, words: titleOf(stepOf(d, w.to)) }; })} />}
      {asked?.kind === 'used' && <UsedDialog step={stepOf(d, asked.id)!} uses={usesOf(ctx, new Set(remove(d, asked.id, asked.follow, kinds).gone.map((s) => s.id)))} onRemove={() => removeNow(asked.id, asked.follow)} onKeep={() => { setAsked(null); focusCard(asked.id); }} />}
      {publish}
    </div>
  );
}

/** What decides where the cards are: the steps, the ways between them, and what is folded or drawn straight. */
const shapeOf = ({ exits, document: d }: Graph) => `${[...exits].map(([id, all]) => `${id}:${all.map((e) => `${e.name}>${e.to ?? ''}`).join(',')}`).join(' ')}|${(d.view?.folded ?? []).join(' ')}|${JSON.stringify(d.view?.straight ?? {})}`;

const dayOf = (moment: string) => { const day = new Date(moment); day.setHours(0, 0, 0, 0); return formatDateRangeLabel(day, day); };
const targetAt = (d: FlowDocument, { from, at: place }: { from: string; at: At }): string | undefined => place.reduce((x: any, k) => x?.[k], from === START ? d : stepOf(d, from));

/** Another action in the same place: what still fits stays, and what is certain is filled in. */
function withActionOf(ctx: Ctx, step: Step, name: string): Step {
  const old = actionOf(ctx.catalog, step.action);
  const action = actionOf(ctx.catalog, name)!;
  const next = withAction(ctx.catalog, step, name);
  return { ...next, input: { ...filled(at(ctx, step.id), action.input), ...next.input }, title: !step.title || step.title === old?.title ? action.title : step.title };
}

/** Every place a step can go to, as a list: for whoever does not pull it there. */
function Places({ ctx, p, id, onPick }: Readonly<{ ctx: Ctx; p: ReturnType<typeof arrange>; id: string; onPick: (key: string) => void }>) {
  const { steps } = ctx.graph;
  return (
    <div className="fw-opts">
      {p.lines.filter((l) => l.from !== id && l.to !== id && !l.back).map((l) => (
        <button key={lineKey(l)} type="button" className="fw-opt" onClick={() => onPick(lineKey(l))}>
          <span><strong>{T.moving.here(l.from === START ? WORDS.data.start : titleOf(steps.get(l.from)))}</strong>{l.told && <small>{wayWords(at(ctx, l.from), l.from, l)}</small>}</span>
        </button>
      ))}
    </div>
  );
}
