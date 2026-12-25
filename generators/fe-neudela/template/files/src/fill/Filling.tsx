import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, CloudCheck, CloudOff, CloudUpload, Send, Undo2 } from 'lucide-react';
import { NeuronButton } from 'neudela';
import { CONTROL } from '../components/form/focusProblem';
import { formatTime } from '../components/list-table/format';
import { useCentered } from '../hooks/useCentered';
import { usePlace } from '../resource/place';
import type { ResourceConfig } from '../resource/types';
import { useUnsaved } from '../resource/useUnsaved';
import { ApiError } from '../service';
import { useAccess } from '../service/access';
import { AroundForm, useAround } from './around';
import type { SendFile } from './around';
import { checkAnswers, evaluate, isEmpty, progressOf, takesAnswer, takesFiles } from './engine';
import type { Answer, FormField, FormProblem, FormSection } from './engine';
import { FormView } from './FormView';
import { Keeper } from './keeper';
import type { Sheet } from './keeper';
import { isMissing, problemSaid, startingAnswers } from './said';
import Sending from './Sending';
import type { FillService } from './service';
import Start from './Start';
import type { FillDocument, FillFile, StartedDocument } from './types';
import { WORDS } from './text';
import { END, START } from './way';
import type { Way } from './way';
import './fill.css';

const T = WORDS.work;

type StepState = keyof typeof T.is;

/** A key nobody else uses. (`crypto.randomUUID` is only there on https and localhost.) */
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** What became of the answers, told all the time; read out only when something is wrong, and when it is right again. */
function KeptSign({ sheet: { state, at }, drafts }: Readonly<{ sheet: Sheet; drafts: boolean }>) {
  if (!drafts) return <span className="fi-kept">{T.onlyHere}</span>;
  if (state === 'stuck') return <span className="fi-kept is-stuck"><CloudOff size={16} aria-hidden="true" /></span>;
  if (state === 'keeping') return <span className="fi-kept"><CloudUpload size={16} aria-hidden="true" />{T.keeping}</span>;
  return at && <span className="fi-kept"><CloudCheck size={16} aria-hidden="true" />{T.kept(formatTime(new Date(at)))}</span>;
}

function StuckNote({ sheet: { state, offline } }: Readonly<{ sheet: Sheet }>) {
  const was = useRef(false);
  const stuck = state === 'stuck';
  const recovered = was.current && state === 'kept';
  useEffect(() => { if (stuck) was.current = true; }, [stuck]);
  return (
    <>
      {stuck && <p className="fi-stuck"><CloudOff size={18} aria-hidden="true" />{offline ? T.offline : T.stuck}</p>}
      <p className="dt-sr-only" role="status">{stuck ? (offline ? T.offline : T.stuck) : recovered ? T.keptAgain : ''}</p>
    </>
  );
}

const SIGNS = { done: Check, marked: Undo2 };
function StepSign({ state, number, last }: Readonly<{ state: StepState; number: number; last?: boolean }>) {
  const Icon = last ? Send : SIGNS[state as keyof typeof SIGNS];
  return <span className={`fi-step__sign is-${last ? 'last' : state}`} aria-hidden="true">{Icon ? <Icon size={14} strokeWidth={2.75} /> : state === 'wrong' ? '!' : number}</span>;
}

/** Every section with how it stands, and the last look; any of them is one tap away. */
function Steps({ steps, at, stateOf, onOpen }: Readonly<{ steps: FormSection[]; at: string; stateOf: (section: string) => StepState; onOpen: (step: string) => void }>) {
  const list = useRef<HTMLOListElement>(null);
  useCentered(list, '[aria-current]', at);
  const step = (code: string, sign: ReactNode, label: string, state?: StepState) => (
    <li key={code}>
      <button type="button" className="fi-step" aria-current={code === at ? 'step' : undefined} onClick={() => onOpen(code)}>
        {sign}
        <span className="fi-step__name">{label}</span>
        {state && <span className="dt-sr-only">{`, ${T.is[state]}`}</span>}
      </button>
    </li>
  );
  return (
    <nav aria-label={T.sections}>
      <ol ref={list} className="fi-steps">
        {steps.map((s, i) => step(s.code, <StepSign state={stateOf(s.code)} number={i + 1} />, s.name, stateOf(s.code)))}
        {step(END, <StepSign state="open" number={0} last />, T.last)}
      </ol>
    </nav>
  );
}

interface Props {
  /** The work as it was when it was opened: from then on what is on screen counts. */
  doc: StartedDocument;
  config: ResourceConfig;
  service: FillService;
  way: Way;
  onBack: () => void;
  /** It has arrived, as it is now. */
  onSent: (doc: FillDocument) => void;
  /** It cannot go on: the reason, or the work as it is now. */
  onStop: (reason: unknown) => void;
  onMessage: (message: string, severity?: 'success' | 'warning' | 'error') => void;
}

/** The form, one section at a time; whatever is filled in is kept along the way. */
export default function Filling({ doc, config, service, way: { at, open, back }, onBack, onSent, onStop, onMessage }: Readonly<Props>) {
  const { form, record: { title, name: code }, round, decision } = doc;
  const { name } = usePlace();
  const { ended } = useAccess();
  const told = useRef({ onStop, onMessage, at });
  told.current = { onStop, onMessage, at };
  const [keeper] = useState(() => new Keeper(service, doc, {
    onNewer: () => told.current.onMessage(T.newer, 'warning'),
    // it is said at the question; somebody who has gone on does not see that
    onRefused: (codes) => { if (codes.some((x) => sectionOf(x) !== told.current.at)) told.current.onMessage(WORDS.send.wrong, 'error'); },
    onStop: (reason) => told.current.onStop(reason),
  }));
  const sheet = useSyncExternalStore(keeper.subscribe, () => keeper.sheet);
  const { answers, files, refused } = sheet;
  const sectionOf = (field: string) => form.fields.find((f) => f.code === field)?.sectionCode;

  useEffect(() => {
    keeper.resume();
    // what the author of the form filled in already; once something has been kept, it is the user's own
    if (!round.savedAt && round.number === 1) {
      for (const [field, value] of Object.entries(startingAnswers(form))) if (isEmpty(keeper.sheet.answers[field])) keeper.change(field, value!);
    }
    // a phone that is locked, or an app that is changed, may never come back
    const look = () => { if (document.visibilityState === 'hidden') keeper.leave(); else void keeper.refresh(); };
    const leave = () => keeper.leave();
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pagehide', leave);
    window.addEventListener('online', keeper.again);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('online', keeper.again);
      keeper.leave();
      keeper.stop();
    };
  }, [keeper, form, round]);
  useEffect(() => { if (!ended) keeper.again(); }, [ended, keeper]);
  useEffect(() => {
    name?.(title || code);
    return () => name?.(undefined);
  }, [name, title, code]);

  // ── answers and files ──

  /** What somebody who checked it marked, and what has been touched since. */
  const remarks = useMemo(() => (decision?.what === 'revise' && decision.round === round.number - 1 ? Object.fromEntries(decision.fields.map((f) => [f.code, f.note ?? ''])) : undefined), [decision, round]);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = useCallback((field: string) => setTouched((all) => (all.has(field) ? all : new Set(all).add(field))), []);
  const answer = (field: string, value: Answer | null) => { touch(field); keeper.change(field, value); };

  const pictures = useRef<string[]>([]);
  useEffect(() => { const made = pictures.current; return () => made.forEach((url) => URL.revokeObjectURL(url)); }, []);
  const addFile = useCallback<SendFile>(async (field, file, fileName, tell) => {
    let entry: FillFile;
    try {
      // sent again because the answer got lost, it is still there once: the service sees that it is the same
      entry = await service.addFile(field, file, fileName, tell);
    } catch (err) {
      // it is about the work, not about this file
      if (err instanceof ApiError && err.problem && !err.problem.startsWith('file-')) void keeper.refresh();
      throw err;
    }
    // it need not be fetched to be looked at: it is here
    const url = URL.createObjectURL(file);
    pictures.current.push(url);
    const added = { ...entry, url };
    const single = form.fields.find((f) => f.code === field)?.type === 'digital_signature';
    keeper.setFiles(field, (all) => (single ? [added] : [...all.filter((f) => f.id !== added.id), added]));
    touch(field);
  }, [form, keeper, service, touch]);
  const removeFile = async (field: string, file: string) => {
    await service.removeFile(field, file).catch((err: unknown) => {
      if (!(err instanceof ApiError && err.kind === 'not-found')) throw err; // it is gone already
    });
    keeper.setFiles(field, (all) => all.filter((f) => f.id !== file));
    touch(field);
  };
  const around = useAround(addFile, remarks);
  const { list: uploads } = around.uploads;
  // what is on its way goes along with the page; what cannot be sent now would be lost
  useUnsaved(uploads.length > 0 || (sheet.unsaved && sheet.state !== 'keeping'));

  // ── the sections, and what is still wrong with them ──

  const counts = useMemo(() => Object.fromEntries(Object.entries(files).map(([field, list]) => [field, list.length])), [files]);
  const { shown, sections } = useMemo(() => evaluate(form, answers), [form, answers]);
  const steps = useMemo(() => form.sections.filter((s) => sections.has(s.code) && form.fields.some((f) => f.sectionCode === s.code && shown.has(f.code))), [form, sections, shown]);
  const problems = useMemo(() => {
    const own = checkAnswers(form, answers, counts);
    return [...refused, ...own.filter((p) => !refused.some((r) => r.path === p.path))];
  }, [form, answers, counts, refused]);
  const progress = progressOf(form, answers, counts);
  /** The last look has been taken: from then on it is said what is missing. */
  const [checked, setChecked] = useState(false);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (at === END) setChecked(true);
    setSeen((all) => new Set(all).add(at));
  }, [at]);
  const filled = (f: FormField) => (takesFiles(f.type) ? counts[f.code] > 0 : !isEmpty(answers[f.code]));
  /** Somebody has been through a section: just now, or before they came back, when something after it is filled in or all of it was sent once. */
  const passed = (section: string) => {
    const place = (code: string) => steps.findIndex((s) => s.code === code);
    return seen.has(section) || round.number > 1 || form.fields.some((f) => shown.has(f.code) && filled(f) && place(f.sectionCode) > place(section));
  };
  const stateOf = (section: string): StepState => {
    const own = problems.filter((p) => sectionOf(p.path) === section);
    // where somebody is filling in just now, it is said at the question
    if (own.some((p) => checked || refused.includes(p) || (section !== at && !isMissing(p)))) return 'wrong';
    if (Object.keys(remarks ?? {}).some((field) => sectionOf(field) === section && !touched.has(field))) return 'marked';
    if (own.length > 0) return 'open';
    const asked = form.fields.filter((f) => f.sectionCode === section && shown.has(f.code) && takesAnswer(f.type));
    return (asked.length > 0 && asked.every(filled)) || (passed(section) && section !== at) ? 'done' : 'open';
  };

  // ── moving through it ──

  const index = steps.findIndex((s) => s.code === at);
  const lost = at !== START && at !== END && index < 0;
  useEffect(() => { if (lost) open(START, true); }, [lost, open]); // an address of a section that is not there

  const page = useRef<HTMLDivElement>(null);
  /** The question a link leads to. */
  const wanted = useRef<string>(undefined);
  const land = useCallback(() => {
    const question = wanted.current && page.current?.querySelector(`[data-question="${CSS.escape(wanted.current)}"]`);
    wanted.current = undefined;
    if (!question) {
      page.current?.querySelector<HTMLElement>('.fi-section__title')?.focus({ preventScroll: true });
      return;
    }
    [...question.querySelectorAll<HTMLElement>(CONTROL)].find((x) => x.checkVisibility())?.focus({ preventScroll: true });
    question.scrollIntoView({ block: 'center' });
  }, []);
  useEffect(() => { if (at !== START) land(); }, [at, land]);
  const goTo = (section: string) => {
    void keeper.keep(); // whatever is left behind
    if (section === at) land();
    else open(section);
  };
  const openQuestion = (field: string) => {
    wanted.current = field;
    goTo(sectionOf(field) ?? END);
  };

  // ── sending ──

  const attempt = useRef<{ text: string; key: string }>(undefined);
  const send = async (note: string) => {
    // everything that is on screen: that is what has been looked at
    const all = form.fields.filter((f) => takesAnswer(f.type) && !takesFiles(f.type)).map((f) => [f.code, answers[f.code] ?? null] as const);
    const body = { answers: Object.fromEntries(all), ...(note ? { note } : {}) };
    const text = JSON.stringify(body);
    if (attempt.current?.text !== text) attempt.current = { text, key: newKey() };
    keeper.stop();
    try {
      onSent(await service.submit(body, attempt.current.key));
    } catch (err) {
      keeper.resume();
      throw err;
    }
  };
  const refuse = (found: FormProblem[]) => {
    keeper.refuse(found);
    onMessage(WORDS.send.wrong, 'error');
    openQuestion(found[0].path);
  };

  const bar = <span className="fi-progress" aria-hidden="true"><span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} /></span>;
  if (at === START || lost) {
    const next = steps.find((s) => stateOf(s.code) === 'marked') ?? steps.find((s) => stateOf(s.code) !== 'done');
    return (
      <Start
        doc={{ ...doc, answers, progress }}
        config={config}
        onBack={onBack}
        action={{ label: progress.done > 0 ? WORDS.start.goOn : WORDS.start.start, onClick: () => goTo(next?.code ?? END) }}
        progress={progress.done > 0 && (
          <div className="fi-far">
            <p>{T.count(progress.done, progress.total)}</p>
            {bar}
            <KeptSign sheet={sheet} drafts={form.drafts} />
            <StuckNote sheet={sheet} />
          </div>
        )}
      />
    );
  }
  const last = at === END;
  /** What the service did not take, for whoever does not see it come up at the questions. */
  const heard = refused.flatMap((p) => form.fields.filter((f) => f.code === p.path).map((f) => WORDS.form.wrong(f.label, problemSaid(f, p)))).join(' ');
  return (
    <AroundForm.Provider value={around}>
      <div ref={page} className="lab-page fl-page fi-page fi-work">
        <header className="fi-side">
          <div className="fi-side__head">
            <button type="button" className="fi-round" aria-label={T.toStart} onClick={() => { void keeper.keep(); back(START); }}><ArrowLeft size={22} aria-hidden="true" /></button>
            <div className="fi-side__said">
              <h1>{title || code}</h1>
              <p>{T.count(progress.done, progress.total)}</p>
            </div>
            <KeptSign sheet={sheet} drafts={form.drafts} />
          </div>
          {bar}
          <Steps steps={steps} at={at} stateOf={stateOf} onOpen={goTo} />
          <StuckNote sheet={sheet} />
        </header>
        <p className="dt-sr-only" role="status">{heard}</p>
        <div className="fi-main" onBlur={() => { void keeper.keep(); }}>
          {last ? (
            <Sending
              form={form}
              answers={answers}
              files={files}
              problems={problems}
              uploads={uploads}
              correcting={round.number > 1}
              onLook={() => void keeper.refresh()}
              onOpen={openQuestion}
              onBack={() => back(steps.at(-1)!.code)}
              onSend={send}
              onRefused={refuse}
              onStop={onStop}
            />
          ) : (
            <>
              <FormView definition={form} answers={answers} files={files} section={at} problems={checked ? problems : refused} onAnswer={answer} onAddFile={(field, file, fileName) => addFile(field, file, fileName, () => {})} onRemoveFile={removeFile} />
              <div className="fl-bar fi-bar">
                <NeuronButton type="button" variant="secondary" size="xl" onClick={() => { void keeper.keep(); back(steps[index - 1]?.code ?? START); }}>{T.back}</NeuronButton>
                <NeuronButton type="button" variant="primary" size="xl" trailingIcon={<ArrowRight size={18} />} onClick={() => goTo(steps[index + 1]?.code ?? END)}>{steps[index + 1] ? T.next : T.last}</NeuronButton>
              </div>
            </>
          )}
        </div>
      </div>
    </AroundForm.Provider>
  );
}
