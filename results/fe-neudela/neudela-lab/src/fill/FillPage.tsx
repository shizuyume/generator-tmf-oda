import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { FileSearch } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import type { ToastSeverity } from '../components/Toast';
import { LinksContext, usePlace } from '../resource/place';
import { refusalOf } from '../resource/refusal';
import type { ResourceConfig } from '../resource/types';
import { ApiError, isAborted } from '../service';
import { useAccess } from '../service/access';
import { problemOf } from '../service/problem';
import { REFUSED } from '../service/text';
import { TEXT } from '../text';
import Checking from './Checking';
import { evaluate } from './engine';
import Filling from './Filling';
import { phaseOf } from './Head';
import Result, { Banner } from './Result';
import { fillService } from './service';
import type { Mark } from './service';
import Start from './Start';
import type { FillDocument } from './types';
import { WORDS } from './text';
import { END, START, useWay } from './way';
import { nextToCheck } from './work';
import './fill.css';

export interface FillPageProps {
  config: ResourceConfig;
  id: string;
  onClose: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
}

/** Where to begin: at what has to be corrected, else with the first section that asks something. */
function firstOf({ form, answers, decision }: FillDocument): string {
  const { shown } = evaluate(form, answers);
  const marked = decision?.what === 'revise' ? decision.fields.map((f) => f.code) : [];
  const asked = form.sections.flatMap((s) => form.fields.filter((f) => f.sectionCode === s.code && shown.has(f.code)));
  return (asked.find((f) => marked.includes(f.code)) ?? asked[0])?.sectionCode ?? END;
}

/** Work to do: the form made from the record, filled in section by section; and what was sent, for whoever looks at it or decides about it. */
export default function FillPage({ config, id, onClose, onMessage }: Readonly<FillPageProps>) {
  const service = useMemo(() => fillService(config.service.path!, id), [config.service.path, id]);
  const way = useWay(id);
  const { go, unsaved } = usePlace();
  const links = useContext(LinksContext);
  const { me } = useAccess();
  const [doc, setDoc] = useState<FillDocument | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Why something could not be done, or not go on. */
  const [problem, setProblem] = useState<string | null>(null);
  /** What has just been done, as long as nothing else happens to the work. */
  const [news, setNews] = useState<{ title: string; body: string; status: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const running = useRef(false);
  /** The person whose work it is looks at what they sent. */
  const [looking, setLooking] = useState(false);

  /** `keep`: without an answer, what is there stays on screen. */
  const load = useCallback(async (signal?: AbortSignal, keep = true): Promise<FillDocument | undefined> => {
    try {
      const newest = await service.read(undefined, signal);
      setDoc(newest);
      setError(null);
      return newest;
    } catch (err) {
      if (isAborted(err)) return undefined;
      setError(err);
      // it is somebody else's now, for example
      if (!keep || (err instanceof ApiError && ['not-found', 'forbidden'].includes(err.kind))) setDoc(null);
      return undefined;
    }
  }, [service]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const filling = !!doc?.may.includes('fill');
  useEffect(() => {
    if (filling) return undefined; // it looks for itself
    // its time may have come, or somebody else was faster
    const look = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [filling, load]);

  /** Why it was refused. Signed out: the app asks to sign in again, and there is nothing else to say. */
  const reasonOf = (err: unknown) => (err instanceof ApiError && err.kind === 'unauthorized' ? null : refusalOf(err).message);

  const begin = async () => {
    if (running.current) return; // the second tap of a double tap
    running.current = true;
    setStarting(true);
    setProblem(null);
    try {
      const started = await service.start();
      setDoc(started);
      way.open(firstOf(started));
    } catch (err) {
      setProblem(reasonOf(err));
      window.scrollTo(0, 0); // where it is told
      if (err instanceof ApiError && err.problem) void load();
    }
    running.current = false;
    setStarting(false);
  };
  /** It cannot be filled in any more: `reason` is the refusal, or the work as it is now. */
  const stop = async (reason: unknown) => {
    if (reason instanceof Error) {
      // what is out of one's reach is not there, says the service
      setProblem(reason instanceof ApiError && reason.kind === 'not-found' ? WORDS.work.taken : reasonOf(reason));
      await load(undefined, false);
    } else {
      const now = reason as FillDocument;
      setProblem(REFUSED[now.record.who?.id === me ? now.why ?? 'status' : 'not-yours']);
      setDoc(now);
    }
    way.back(START);
  };
  const sent = (now: FillDocument) => {
    setDoc(now);
    const { status } = now.record;
    setNews({ title: WORDS.send.sent, body: phaseOf(config.fill!, status) === 'review' ? WORDS.send.waits : WORDS.send.finished, status });
    way.back(START);
  };
  const decide = async (what: 'approve' | 'revise', note: string, marks: Mark[]) => {
    setProblem(null);
    const seen = doc!.round!.revision;
    let now: FillDocument;
    try {
      now = await (what === 'approve' ? service.approve(seen) : service.revise(note, marks, seen));
    } catch (err) {
      const newest = await load();
      setProblem(err instanceof ApiError && err.kind === 'modified' && newest?.may.includes(what) ? WORDS.check.changed : reasonOf(err));
      return;
    }
    const said = WORDS.check[what === 'approve' ? 'approved' : 'sentBack'](`${now.record.title} (${now.record.name})`);
    const next = await nextToCheck(config, id, me).catch(() => undefined);
    unsaved.current = false; // what was marked and written has been sent
    if (next) {
      onMessage(`${said} ${WORDS.check.another}`);
      go({ id: next.id, form: 'fill' }, { replace: true });
    } else {
      setDoc(now);
      setNews({ title: said, body: WORDS.check.last, status: now.record.status });
      window.scrollTo(0, 0);
    }
  };

  if (!doc && error === null) {
    return (
      <div className="lab-page fi-page" aria-busy="true">
        <span className="dt-sr-only" role="status">{TEXT.page.loading}</span>
        <div className="dt-skel dt-skel--crumb" />
        <div className="dt-skel dt-skel--title" />
        <div className="dt-skel dt-skel--card" />
      </div>
    );
  }
  if (!doc) {
    const { gone, message, canRetry } = problemOf(error);
    // it may only be out of reach: the page of the record has the words for that
    const absent = gone ? config.detail?.notFound : undefined;
    return (
      <div className="lab-page fi-page">
        <NeuronAlert variant="danger" title={problem ?? absent?.alertTitle.replace('{id}', id) ?? TEXT.problems.failed} description={problem ? undefined : absent?.alertDescription.replace('{id}', id) ?? message} actions={canRetry ? [{ label: TEXT.problems.retry, onClick: () => { setError(null); void load(); } }] : undefined} />
        <p><NeuronButton type="button" variant="secondary" size="xl" onClick={onClose}>{WORDS.back}</NeuronButton></p>
      </div>
    );
  }

  const { round } = doc;
  if (filling && round) return <Filling key={round.number} doc={{ ...doc, round }} config={config} service={service} way={way} onBack={onClose} onSent={sent} onStop={(reason) => void stop(reason)} onMessage={onMessage} />;

  const banner = news?.status === doc.record.status && <Banner title={news.title} body={news.body} action={{ label: WORDS.result.home, onClick: () => (links ? links.home.onClick() : onClose()) }} />;
  const wasSent = doc.rounds.some((r) => r.submittedAt);
  const theirs = doc.record.who?.id === me && ['open', 'filling', 'revise'].includes(phaseOf(config.fill!, doc.record.status) ?? '');
  if (!wasSent || (theirs && !looking)) {
    return (
      <Start
        doc={doc}
        config={config}
        problem={problem}
        action={doc.may.includes('start') ? { label: round ? WORDS.start.repair : WORDS.start.start, busy: starting, onClick: () => void begin() } : undefined}
        onBack={onClose}
      >
        {wasSent && <NeuronButton type="button" variant="secondary" size="xl" leadingIcon={<FileSearch size={18} />} onClick={() => { setLooking(true); window.scrollTo(0, 0); }}>{WORDS.start.sent}</NeuronButton>}
      </Start>
    );
  }
  const shared = { doc, config, service, onBack: looking ? () => setLooking(false) : onClose };
  const alert = problem && <NeuronAlert variant="warning" title={problem} />;
  if (doc.may.includes('approve')) return <Checking {...shared} problem={problem} onDecide={decide} />;
  return <Result {...shared} banner={banner || alert} />;
}
