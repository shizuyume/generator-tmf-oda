import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ClipboardCheck, RotateCcw } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import PageTitle from '../components/PageTitle';
import ChoiceGroup from '../components/form/ChoiceGroup';
import { FormView } from '../fill/FormView';
import { checkAnswers } from '../fill/engine';
import type { Answers, Definition } from '../fill/engine';
import type { FillFile } from '../fill/types';
import { firstAnswers } from './definition';
import { WORDS } from './text';

const T = WORDS.try;

/** What has no words yet can still be tried. */
const readable = (d: Definition): Definition => ({
  ...d,
  sections: d.sections.map((s) => ({ ...s, name: s.name.trim() || WORDS.noSection })),
  fields: d.fields.map((f) => ({ ...f, label: f.label.trim() || WORDS.noQuestion })),
  options: d.options.map((o) => ({ ...o, label: o.label.trim() || WORDS.settings.option(1 + d.options.filter((x) => x.fieldCode === o.fieldCode).indexOf(o)) })),
});

/** The form as somebody fills it in, with answers that are nowhere but here. */
export default function TryForm({ name, definition, onBack }: Readonly<{ name: string; definition: Definition; onBack: () => void }>) {
  const form = useMemo(() => readable(definition), [definition]);
  const [answers, setAnswers] = useState<Answers>(() => firstAnswers(form.fields));
  const [files, setFiles] = useState<Record<string, FillFile[]>>({});
  /** How often the answers were checked; from the first time on, what is wrong is said while one goes on. */
  const [checks, setChecks] = useState(0);
  const [look, setLook] = useState('phone');
  /** Counts the times it was started again: nothing of the last time stays. */
  const [round, setRound] = useState(0);
  const result = useRef<HTMLDivElement>(null);
  const urls = useRef<string[]>([]);

  const problems = checks ? checkAnswers(form, answers, Object.fromEntries(Object.entries(files).map(([code, list]) => [code, list.length]))) : undefined;
  useEffect(() => { if (checks) result.current!.focus(); }, [checks]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const addFile = async (code: string, file: Blob, called: string) => {
    const url = URL.createObjectURL(file);
    urls.current.push(url);
    const added = { id: url, name: called, type: file.type, size: file.size, url, at: new Date().toISOString() };
    const one = form.fields.find((f) => f.code === code)?.type === 'digital_signature';
    setFiles((all) => ({ ...all, [code]: [...(one ? [] : all[code] ?? []), added] }));
  };
  const again = () => {
    setAnswers(firstAnswers(form.fields));
    setFiles({});
    setChecks(0);
    setRound((n) => n + 1);
  };

  return (
    <div className="lab-page bd-try">
      <header className="lab-page__header">
        <div>
          <PageTitle className="lab-page__title">{T.title}: {name}</PageTitle>
          <p className="lab-page__subtitle">{T.body}</p>
        </div>
        <NeuronButton variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={onBack}>{T.back}</NeuronButton>
      </header>
      <div className="bd-bar bd-try__bar">
        <ChoiceGroup look="segmented" label={T.width} options={[{ value: 'phone', label: T.phone }, { value: 'full', label: T.full }]} value={look} required onChange={setLook} />
        <div className="bd-bar__part bd-bar__part--end">
          <NeuronButton variant="secondary" leadingIcon={<RotateCcw size={16} />} onClick={again}>{T.again}</NeuronButton>
          <NeuronButton variant="primary" leadingIcon={<ClipboardCheck size={16} />} onClick={() => setChecks((n) => n + 1)}>{T.check}</NeuronButton>
        </div>
      </div>
      {problems && (
        <div ref={result} tabIndex={-1} className="bd-try__result">
          {problems.length > 0
            ? <NeuronAlert variant="danger" title={T.wrong(problems.length)} description={T.wrongHelp} />
            : <NeuronAlert variant="success" title={T.fine} />}
        </div>
      )}
      <div className={`bd-try__form bd-try__form--${look}`}>
        <FormView
          key={round}
          definition={form}
          answers={answers}
          files={files}
          problems={problems}
          onAnswer={(code, value) => setAnswers((all) => ({ ...all, [code]: value }))}
          onAddFile={addFile}
          onRemoveFile={async (code, id) => setFiles((all) => ({ ...all, [code]: all[code].filter((f) => f.id !== id) }))}
        />
      </div>
    </div>
  );
}
