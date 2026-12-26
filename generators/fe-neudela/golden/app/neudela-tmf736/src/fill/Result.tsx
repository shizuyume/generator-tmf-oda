import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarCheck, CircleCheck, History, Info, MapPin, Printer, Send, Undo2, UserRound } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { ResourceConfig } from '../resource/types';
import { problemOf } from '../service/problem';
import { TEXT } from '../text';
import AnswerList from './Answers';
import type { AnswerListProps } from './Answers';
import { evaluate, takesAnswer } from './engine';
import { Decision, Fact, Head } from './Head';
import Moment from './Moment';
import type { FillService } from './service';
import type { FillDocument } from './types';
import { WORDS } from './text';
import './fill.css';

const T = WORDS.result;

/** Good news on top of the page. It takes the focus from the title: the page has just changed under somebody's hands, and this is why. */
export function Banner({ title, body, action }: Readonly<{ title: string; body: string; action: { label: string; onClick: () => void } }>) {
  const id = useId();
  const here = useRef<HTMLElement>(null);
  useEffect(() => here.current!.focus({ preventScroll: true }), []);
  return (
    <section ref={here} tabIndex={-1} className="fi-banner" aria-labelledby={id} aria-describedby={`${id}-body`}>
      <CircleCheck size={28} aria-hidden="true" />
      <div>
        <h2 id={id}>{title}</h2>
        <p id={`${id}-body`}>{body}</p>
      </div>
      <NeuronButton type="button" variant="primary" size="xl" onClick={action.onClick}>{action.label}</NeuronButton>
    </section>
  );
}

/** Every time it was sent, and what was said about it then. */
function Rounds({ doc: { rounds }, shown, onShow }: Readonly<{ doc: FillDocument; shown: number; onShow: (round: number) => void }>) {
  return (
    <section className="fi-rounds">
      <h2>{T.rounds}</h2>
      <ol>
        {[...rounds].reverse().map(({ number, submittedAt, decision }) => (
          <li key={number}>
            <button type="button" aria-current={number === shown || undefined} disabled={!submittedAt} onClick={() => onShow(number)}>
              <strong>{T.round(number)}</strong>
              <span>{submittedAt ? <Moment at={submittedAt} said={T.sentAt} /> : T.now}</span>
              <span>{decision ? { approve: WORDS.state.done, revise: WORDS.state.revise }[decision] : submittedAt && T.waiting}</span>
              {number === shown && <em>{T.shown}</em>}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface Props extends Pick<AnswerListProps, 'beside' | 'under'> {
  doc: FillDocument;
  config: ResourceConfig;
  service: FillService;
  /** Something has just happened with it. */
  banner?: ReactNode;
  /** What one can do here, said above the answers. */
  hint?: string;
  onBack: () => void;
  children?: ReactNode;
}

/** What was sent, for everybody who may see it: the answers as they were asked, by whom and when, and every round. */
export default function Result({ doc, config, service, banner, hint, beside, under, onBack, children }: Readonly<Props>) {
  const { record, form } = doc;
  const last = doc.round?.submittedAt ? doc.round.number : doc.rounds.filter((r) => r.submittedAt).at(-1)!.number;
  const [round, setRound] = useState(last);
  useEffect(() => setRound(last), [last]);
  const [other, setOther] = useState<FillDocument | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [everything, setEverything] = useState(false);
  const isHere = doc.round?.number === round;
  useEffect(() => {
    if (isHere) return undefined;
    const request = new AbortController();
    setError(null);
    service.read(round, request.signal).then(setOther, (err) => { if (!request.signal.aborted) setError(err); });
    return () => request.abort();
  }, [isHere, round, service]);
  const view = isHere ? doc : other?.round?.number === round ? other : null;

  const hidden = useMemo(() => {
    if (!view) return 0;
    const { shown } = evaluate(view.form, view.answers);
    return view.form.fields.filter((f) => takesAnswer(f.type) && !shown.has(f.code)).length;
  }, [view]);
  const decision = view?.decision?.round === round ? view.decision : null;
  const marked = new Map(decision?.fields.map((f) => [f.code, f.note]));
  /** What had to be corrected in the round before, as long as nobody has said whether this one is right. */
  const asked = !decision && doc.decision?.what === 'revise' && doc.decision.round === round - 1 ? doc.decision : null;
  const askedOf = new Map(asked?.fields.map((f) => [f.code, f.note]));
  const by = view?.round?.by ?? record.who;
  const template = config.layout?.result ?? 'main-aside';
  /** Room for two columns, and wanted (fill.css has the same width). */
  const columns = useMediaQuery('screen and (min-width: 1200px)') && template !== 'stacked';
  const rounds = doc.rounds.length > 1 && !hint && <Rounds doc={doc} shown={round} onShow={(n) => { setRound(n); window.scrollTo(0, 0); }} />;

  return (
    <div className={`lab-page fl-page fi-page fi-result${template === 'stacked' ? '' : ` is-${template}`}`}>
      <Head config={config} record={record} onBack={onBack}>
        {view && <NeuronButton type="button" variant="secondary" leadingIcon={<Printer size={18} />} onClick={() => window.print()}>{T.print}</NeuronButton>}
      </Head>
      {banner}
      {doc.round && !doc.round.submittedAt && record.who && <p className="fi-reason"><Info size={20} aria-hidden="true" /><span>{WORDS.start.theirs(record.who.name)} {WORDS.work.count(doc.progress.done, doc.progress.total)}.</span></p>}
      <div className="fi-result__columns">
        <div className="fi-result__about">
          <ul className="fi-facts">
            {record.place.length > 0 && <Fact icon={MapPin}>{record.place.join(' · ')}</Fact>}
            {by && <Fact icon={UserRound}>{by.name}</Fact>}
            {view?.round?.submittedAt && <Fact icon={Send}><Moment at={view.round.submittedAt} said={T.sentAt} /></Fact>}
            {doc.rounds.length > 1 && <Fact icon={History}>{T.roundOf(round, doc.rounds.length)}</Fact>}
            {record.dueAt && <Fact icon={CalendarCheck} tone={record.late ? 'danger' : 'success'}>{record.late ? T.late : T.onTime}<small><Moment at={record.dueAt} said={T.due} /></small></Fact>}
          </ul>
          {decision && <Decision decision={decision} definition={form} />}
          {asked && <Decision decision={asked} definition={form} before />}
          {view?.round?.note && <section className="fi-prepare"><h2>{T.note(by?.name ?? '')}</h2><p>{view.round.note}</p></section>}
          {columns && rounds}
        </div>
        <div className="fi-result__main">
          {hint && <p className="fi-reason" role="status"><Info size={20} aria-hidden="true" />{hint}</p>}
          {error !== null && <NeuronAlert variant="danger" title={TEXT.problems.failed} description={problemOf(error).message} />}
          {view ? (
            <>
              <AnswerList
                definition={view.form}
                answers={view.answers}
                files={view.files}
                everything={everything}
                beside={beside}
                under={(f) => (
                  <>
                    {marked.has(f.code) && <p className="fi-remark"><Undo2 size={16} aria-hidden="true" />{WORDS.form.remark(marked.get(f.code))}</p>}
                    {askedOf.has(f.code) && <p className="fi-remark"><Undo2 size={16} aria-hidden="true" />{WORDS.decision.askedHere(asked!.round, askedOf.get(f.code))}</p>}
                    {under?.(f)}
                  </>
                )}
              />
              {hidden > 0 && <button type="button" className="fi-more" aria-expanded={everything} onClick={() => setEverything(!everything)}>{everything ? T.fewer : T.others(hidden)}</button>}
            </>
          ) : error === null && <div className="dt-skel dt-skel--card" aria-busy="true" />}
          {!columns && rounds}
          {(isHere || !doc.may.length) && children}
        </div>
      </div>
    </div>
  );
}
