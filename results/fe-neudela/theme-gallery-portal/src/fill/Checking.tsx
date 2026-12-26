import { useId, useRef, useState } from 'react';
import { Check, ThumbsUp, TriangleAlert, Undo2 } from 'lucide-react';
import { NeuronButton, NeuronTextArea } from 'neudela';
import type { ResourceConfig } from '../resource/types';
import { useUnsaved } from '../resource/useUnsaved';
import Ask from './Ask';
import type { FormField } from './engine';
import Result from './Result';
import type { FillService, Mark } from './service';
import type { FillDocument } from './types';
import { WORDS } from './text';
import './fill.css';

const T = WORDS.check;

interface Props {
  doc: FillDocument;
  config: ResourceConfig;
  service: FillService;
  /** Why the last decision was not taken. */
  problem: string | null;
  onBack: () => void;
  /** Resolves when it has been tried; what was marked is still there if it did not work. */
  onDecide: (what: 'approve' | 'revise', note: string, marks: Mark[]) => Promise<void>;
}

/** The result, for somebody who decides about it: it is fine, or these questions have to be corrected. */
export default function Checking({ doc, config, service, problem, onBack, onDecide }: Readonly<Props>) {
  const id = useId();
  const { record } = doc;
  const work = record.title || record.name;
  const by = doc.round?.by ?? record.who;
  /** Question → what is wrong with it; null = it is only looked at. */
  const [marks, setMarks] = useState<ReadonlyMap<string, string> | null>(null);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<'approve' | 'revise' | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  useUnsaved(!!marks?.size || note !== '');

  const decide = async () => {
    if (running.current || !asking) return;
    if (asking === 'revise' && !note.trim()) {
      setTried(true);
      document.getElementById(`${id}-note`)?.focus();
      return;
    }
    running.current = true;
    setBusy(true);
    await onDecide(asking, note.trim(), [...marks ?? []].map(([code, text]) => ({ code, ...(text.trim() ? { note: text.trim() } : {}) })));
    running.current = false;
    setBusy(false);
    setAsking(null);
  };
  const set = (code: string, text: string | null) => setMarks((all) => {
    const next = new Map(all);
    if (text === null) next.delete(code);
    else next.set(code, text);
    return next;
  });

  const mark = ({ code, label }: FormField) => (
    <label className="fi-mark">
      <input type="checkbox" aria-label={T.markOne(label)} checked={marks!.has(code)} onChange={(e) => set(code, e.target.checked ? '' : null)} />
      <span className="fi-mark__box" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
      <span aria-hidden="true">{T.marked}</span>
    </label>
  );
  const about = ({ code, label }: FormField) => marks!.has(code) && (
    <div className="fi-mark__note fi-form"><NeuronTextArea size="lg" autoResize rows={1} minRows={1} maxRows={5} aria-label={T.noteFor(label)} placeholder={T.noteHint} value={marks!.get(code)} onChange={(e) => set(code, e.target.value)} /></div>
  );
  const missing = tried && !note.trim();
  return (
    <Result doc={doc} config={config} service={service} onBack={onBack} {...(marks ? { hint: T.mark, beside: mark, under: about } : {})}>
      <div className="fl-bar fi-bar">
        {problem && <p className="fi-bar__problem" role="alert"><TriangleAlert size={20} aria-hidden="true" />{problem}</p>}
        {marks ? (
          <>
            <NeuronButton type="button" variant="secondary" size="xl" onClick={() => { setMarks(null); setNote(''); setTried(false); }}>{T.leave}</NeuronButton>
            <NeuronButton type="button" variant="primary" size="xl" onClick={() => setAsking('revise')}>{T.next(marks.size)}</NeuronButton>
          </>
        ) : (
          <>
            <NeuronButton type="button" variant="secondary" size="xl" leadingIcon={<Undo2 size={18} />} onClick={() => { setMarks(new Map()); window.scrollTo(0, 0); }}>{T.revise}</NeuronButton>
            <NeuronButton type="button" variant="primary" size="xl" leadingIcon={<ThumbsUp size={18} />} onClick={() => setAsking('approve')}>{T.approve}</NeuronButton>
          </>
        )}
      </div>
      <Ask open={asking === 'approve'} title={T.ask} body={T.askBody(work, by?.name ?? '')} go={T.approve} busy={busy} onGo={() => void decide()} onClose={() => setAsking(null)} />
      <Ask open={asking === 'revise'} title={T.whole(by?.name ?? '')} go={T.revise} stay={T.leave} busy={busy} onGo={() => void decide()} onClose={() => setAsking(null)}>
        <div className="fi-form">
          <div className="neuron-form-group">
            <NeuronTextArea id={`${id}-note`} size="lg" autoResize minRows={3} maxRows={8} aria-label={T.whole(by?.name ?? '')} aria-required aria-invalid={missing || undefined} aria-describedby={missing ? `${id}-help` : undefined} state={missing ? 'error' : 'default'} value={note} onChange={(e) => setNote(e.target.value)} />
            {missing && <span id={`${id}-help`} role="alert" className="neuron-helper-text neuron-helper-text--error">{T.wholeNeeded}</span>}
          </div>
        </div>
      </Ask>
    </Result>
  );
}
