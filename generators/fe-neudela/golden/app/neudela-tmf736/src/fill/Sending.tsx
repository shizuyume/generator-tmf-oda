import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, CloudOff, Loader2, Send } from 'lucide-react';
import { NeuronButton, NeuronTextArea } from 'neudela';
import { refusalOf } from '../resource/refusal';
import { ApiError } from '../service';
import type { ApiErrorKind } from '../service';
import AnswerList from './Answers';
import Ask from './Ask';
import type { Upload } from './around';
import type { Answers, Definition, FormField, FormProblem } from './engine';
import { problemSaid } from './said';
import type { FillFile } from './types';
import { WORDS } from './text';
import './fill.css';

const T = WORDS.send;

/** There was no answer, or none that says no: it can be sent again. */
const UNSURE: ApiErrorKind[] = ['network', 'timeout', 'unavailable', 'rate-limited', 'unexpected', 'unauthorized'];

interface Props {
  form: Definition;
  answers: Answers;
  files: Record<string, FillFile[]>;
  /** What is missing or wrong, in the order of the form. */
  problems: FormProblem[];
  uploads: Upload[];
  /** It was sent back before. */
  correcting: boolean;
  /** The page opens: is what is on it still the newest? */
  onLook: () => void;
  onOpen: (field: string) => void;
  onBack: () => void;
  /** Rejects when it did not arrive. */
  onSend: (note: string) => Promise<void>;
  onRefused: (problems: FormProblem[]) => void;
  onStop: (reason: unknown) => void;
}

/** Everything that was answered once more, what is missing, and the button that sends it. */
export default function Sending({ form, answers, files, problems, uploads, correcting, onLook, onOpen, onBack, onSend, onRefused, onStop }: Readonly<Props>) {
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [failure, setFailure] = useState<string>();
  const [note, setNote] = useState('');
  const [noteNeeded, setNoteNeeded] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const look = useRef(onLook);
  useEffect(() => { look.current(); }, []);

  const missing = useMemo(() => problems.flatMap((p) => {
    const field = form.fields.find((f) => f.code === p.path);
    return field ? [{ field, said: problemSaid(field, p) }] : [];
  }), [form, problems]);
  const failed = uploads.filter((u) => u.state === 'failed');
  const going = uploads.length - failed.length;
  const ready = missing.length === 0 && uploads.length === 0;

  /** What somebody has to see now. An effect: a dialog that closes gives the focus back first. */
  const [shown, show] = useState<{ what: string }>();
  useEffect(() => {
    const target = shown && top.current!.querySelector<HTMLElement>(shown.what);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center' });
  }, [shown]);
  const send = async () => {
    if (running.current) return; // the second tap of a double tap
    if (noteNeeded && !note.trim()) {
      setAsking(false);
      show({ what: 'textarea' });
      return;
    }
    running.current = true;
    setBusy(true);
    setFailure(undefined);
    try {
      await onSend(note.trim());
    } catch (err) {
      const problem = err instanceof ApiError ? err.problem : undefined;
      if (problem === 'unchanged') {
        setNoteNeeded(true);
        show({ what: 'textarea' });
      } else if (problem === 'answers' && err instanceof ApiError && err.problems?.length) {
        onRefused(err.problems.map(({ path, code = 'type', params }) => ({ path, code, params })));
      } else if (err instanceof ApiError && !UNSURE.includes(err.kind)) onStop(err);
      else {
        setFailure(refusalOf(err).message);
        show({ what: '.fi-unsent' });
      }
    }
    running.current = false;
    setBusy(false);
    setAsking(false);
  };
  const begin = () => {
    if (!ready) show({ what: '.fi-missing' });
    else if (failure) void send(); // it has been asked already
    else setAsking(true);
  };

  const edit = (field: FormField) => <NeuronButton type="button" variant="text" aria-label={T.changeOf(field.label)} onClick={() => onOpen(field.code)}>{T.change}</NeuronButton>;
  return (
    <div ref={top} className="fi-last">
      <h2 tabIndex={-1} className="fi-section__title">{T.title}</h2>
      {failure && (
        <section className="fi-unsent" tabIndex={-1} aria-labelledby={`${id}-unsent`}>
          <CloudOff size={22} aria-hidden="true" />
          <div role="alert">
            <h3 id={`${id}-unsent`}>{T.notSent}</h3>
            <p>{failure}</p>
            <p>{T.notSentBody}</p>
          </div>
        </section>
      )}
      {ready ? <p className="fi-complete" role="status"><CircleCheck size={22} aria-hidden="true" />{T.complete}</p> : (
        <section className="fi-missing" tabIndex={-1} aria-label={missing.length > 0 ? T.missing(missing.length) : T.title}>
          {missing.length > 0 && (
            <>
              <h3><CircleAlert size={20} aria-hidden="true" />{T.missing(missing.length)}</h3>
              <ul>
                {missing.map(({ field, said }) => (
                  <li key={field.code}>
                    <button type="button" onClick={() => onOpen(field.code)}>
                      <span><strong>{field.label}</strong>{said}</span>
                      <ChevronRight size={20} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {going > 0 && <p role="status"><Loader2 className="fi-spin" size={18} aria-hidden="true" />{T.onTheWay(going)}</p>}
          {failed.length > 0 && <button type="button" className="fi-missing__files" onClick={() => onOpen(failed[0].code)}><span><strong>{T.failed(failed.length)}</strong>{failed[0].why}</span><ChevronRight size={20} aria-hidden="true" /></button>}
        </section>
      )}
      <AnswerList definition={form} answers={answers} files={files} beside={edit} />
      {correcting && (
        <div className="fi-question fi-form">
          <div className="neuron-form-group">
            <label className="neuron-label" htmlFor={`${id}-note`}>{T.note}{noteNeeded && <span className="neuron-label__required"> *</span>}</label>
            <NeuronTextArea id={`${id}-note`} size="lg" autoResize rows={2} minRows={2} maxRows={8} value={note} state={noteNeeded && !note.trim() ? 'error' : 'default'} aria-invalid={(noteNeeded && !note.trim()) || undefined} aria-describedby={`${id}-help`} onChange={(e) => setNote(e.target.value)} />
            <span id={`${id}-help`} role={noteNeeded ? 'alert' : undefined} className={`neuron-helper-text${noteNeeded && !note.trim() ? ' neuron-helper-text--error' : ''}`}>{noteNeeded ? T.noteNeeded : T.noteHint}</span>
          </div>
        </div>
      )}
      <div className="fl-bar fi-bar">
        <NeuronButton type="button" variant="secondary" size="xl" disabled={busy} onClick={onBack}>{WORDS.work.back}</NeuronButton>
        <NeuronButton type="button" variant="primary" size="xl" loading={busy} leadingIcon={<Send size={18} />} onClick={begin}>{failure ? T.again : T.go}</NeuronButton>
      </div>
      <Ask open={asking} title={T.ask} body={T.askBody} go={T.go} busy={busy} onGo={() => void send()} onClose={() => setAsking(false)} />
    </div>
  );
}
