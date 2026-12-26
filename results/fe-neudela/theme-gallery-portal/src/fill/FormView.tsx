import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import AnswerList from './Answers';
import Ask from './Ask';
import { AroundForm, useAround } from './around';
import { evaluate, fieldProblem, inOrder, isEmpty, takesAnswer, takesFiles } from './engine';
import type { Answer, Answers, Definition, FormField, FormProblem } from './engine';
import Question, { Statement } from './Question';
import { isMissing, problemSaid } from './said';
import type { FillFile } from './types';
import { WORDS } from './text';
import './fill.css';

export interface FormViewProps {
  definition: Definition;
  answers: Answers;
  files: Record<string, FillFile[]>;
  /** The section that is on screen; absent = all of them, one below the other. */
  section?: string;
  /** What is wrong, said at the questions. */
  problems?: FormProblem[];
  /** The answers to be read, without anything to fill in. */
  readOnly?: boolean;
  onAnswer: (code: string, value: Answer | null) => void;
  /** Rejects with what to tell the user (an ApiError, or any Error) when the file is not taken. */
  onAddFile: (code: string, file: Blob, name: string) => Promise<void>;
  onRemoveFile: (code: string, id: string) => Promise<void>;
}

const NONE: FormProblem[] = [];
/** "Sebabnya", "Foto pintu" */
const namesOf = (fields: FormField[]) => fields.map((f) => `“${f.label}”`).join(', ');

/** What is in a question that takes files: "its 2 photos". */
const contentOf = ({ type }: FormField, n: number) => (type === 'digital_signature' ? WORDS.form.hide.signature : (type === 'photo_upload' ? WORDS.form.hide.photos : WORDS.form.hide.files)(n));

/**
 * The questions of a form as somebody sees them who answers. It keeps nothing itself: the screen around it saves,
 * or does not. What is wrong with an answer is said once the question is left; that one is missing only when the
 * screen says so (`problems`).
 */
export function FormView({ definition, answers, files, section, problems = NONE, readOnly = false, onAnswer, onAddFile, onRemoveFile }: Readonly<FormViewProps>) {
  const id = useId();
  const own = useAround(onAddFile);
  const around = useContext(AroundForm) ?? own;
  const { shown, required, sections } = useMemo(() => evaluate(definition, answers), [definition, answers]);
  /** The questions that were answered and left (what is there already was left some other time), and the last one of them. */
  const [left, setLeft] = useState<{ codes: ReadonlySet<string>; last?: FormField }>(() => ({ codes: new Set(Object.keys(answers).filter((code) => !isEmpty(answers[code]))) }));
  const [asked, setAsked] = useState<{ code: string; value: Answer | null; lost: FormField[] } | null>(null);

  // questions that come and go because of an answer: they are told, and seen to come
  const before = useRef(shown);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [news, setNews] = useState('');
  useEffect(() => {
    const was = before.current;
    before.current = shown;
    const fields = inOrder(definition).filter((f) => takesAnswer(f.type));
    const [come, gone] = [fields.filter((f) => shown.has(f.code) && !was.has(f.code)), fields.filter((f) => !shown.has(f.code) && was.has(f.code))];
    if (come.length + gone.length === 0) return;
    setFresh(new Set(come.map((f) => f.code)));
    setNews([come.length > 0 && WORDS.form.appeared(namesOf(come)), gone.length > 0 && WORDS.form.gone(namesOf(gone))].filter(Boolean).join(' '));
  }, [definition, shown]);

  const wrongWith = (field: FormField) => {
    const found = fieldProblem(definition, field, answers[field.code], files[field.code]?.length ?? 0, required.has(field.code));
    return found && !isMissing(found) ? found : null;
  };
  useEffect(() => {
    const found = left.last && wrongWith(left.last);
    if (found) setNews(WORDS.form.wrong(left.last!.label, problemSaid(left.last!, found)));
    // only as it is left
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  if (readOnly) return <AnswerList definition={definition} answers={answers} files={files} section={section} />;

  const problemOf = (field: FormField): string | undefined => {
    const told = problems.find((p) => p.path === field.code);
    if (told) return problemSaid(field, told);
    const found = wrongWith(field);
    // too long is known while one types
    return found && (left.codes.has(field.code) || found.code === 'max-length') ? problemSaid(field, found) : undefined;
  };
  /** Photos and signatures are work: an answer that would take them off the screen is asked about first. */
  const answer = (code: string, value: Answer | null) => {
    const after = evaluate(definition, { ...answers, [code]: value });
    const lost = definition.fields.filter((f) => takesFiles(f.type) && shown.has(f.code) && !after.shown.has(f.code) && files[f.code]?.length > 0);
    if (lost.length > 0) setAsked({ code, value, lost });
    else onAnswer(code, value);
  };

  const { title, body, go, stay } = WORDS.form.hide;
  return (
    <div className="fi-form">
      {definition.sections.filter((s) => sections.has(s.code) && (section === undefined || s.code === section)).map((s) => (
        <section key={s.code} className="fi-section" aria-labelledby={`${id}-${s.code}`}>
          <header className="fi-section__head">
            <h2 id={`${id}-${s.code}`} tabIndex={-1} className="fi-section__title">{s.name}</h2>
            {s.description && <p>{s.description}</p>}
          </header>
          {definition.fields.filter((f) => f.sectionCode === s.code && shown.has(f.code)).map((f) => (takesAnswer(f.type) ? (
            <Question
              key={f.code}
              definition={definition}
              field={f}
              value={answers[f.code]}
              files={files[f.code] ?? []}
              required={required.has(f.code)}
              error={problemOf(f)}
              isNew={fresh.has(f.code)}
              around={around}
              onAnswer={(value) => answer(f.code, value)}
              onLeave={() => { if (!isEmpty(answers[f.code])) setLeft(({ codes }) => ({ codes: new Set(codes).add(f.code), last: f })); }}
              onAddFile={(file, name) => onAddFile(f.code, file, name)}
              onRemoveFile={(file) => onRemoveFile(f.code, file)}
            />
          ) : <Statement key={f.code} field={f} />))}
        </section>
      ))}
      <p className="dt-sr-only" role="status">{news}</p>
      <Ask
        open={!!asked}
        title={title}
        body={asked?.lost.map((f) => body(f.label, contentOf(f, files[f.code].length))).join(' ')}
        go={go}
        stay={stay}
        onGo={() => { onAnswer(asked!.code, asked!.value); setAsked(null); }}
        onClose={() => setAsked(null)}
      />
    </div>
  );
}
