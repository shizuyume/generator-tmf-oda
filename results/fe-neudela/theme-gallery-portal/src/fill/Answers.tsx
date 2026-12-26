import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CircleCheck, CircleX, FileText, Star } from 'lucide-react';
import { evaluate, inOrder, takesAnswer, takesFiles } from './engine';
import type { Answers, Definition, FormField } from './engine';
import { Statement } from './Question';
import { answerSaid, isPicture, scaleOf, sizeSaid } from './said';
import { Signed } from './Signature';
import type { FillFile } from './types';
import Viewer, { Picture, sourceOf } from './Viewer';
import { WORDS } from './text';
import './fill.css';

/** Whether something is right is seen at a glance, and not by its colour alone. */
function Said({ definition, field, value }: Readonly<{ definition: Definition; field: FormField; value: Answers[string] }>) {
  const text = answerSaid(definition, field, value);
  if (!text) return <span className="fi-answer__none">{WORDS.answers.none}</span>;
  if (field.type === 'pass_fail') {
    const Icon = value === 'pass' ? CircleCheck : CircleX;
    return <span className={`fi-answer__mark is-${value as string}`}><Icon size={18} aria-hidden="true" />{text}</span>;
  }
  const { min, max } = scaleOf(field);
  if (field.type === 'rating' && min === 1 && max <= 5) {
    return <span className="fi-answer__stars"><span aria-hidden="true">{Array.from({ length: max }, (_, i) => <Star key={i} size={18} className={i < Number(value) ? 'is-on' : ''} />)}</span>{text}</span>;
  }
  return <span className="fi-answer__text">{text}</span>;
}

export interface AnswerListProps {
  definition: Definition;
  answers: Answers;
  files: Record<string, FillFile[]>;
  /** Only this section; absent = all of them. */
  section?: string;
  /** Questions that did not apply are there as well, and say so. */
  everything?: boolean;
  /** Something beside the answer to a question, or under it. */
  beside?: (field: FormField) => ReactNode;
  under?: (field: FormField) => ReactNode;
}

/** The questions as they were asked, each with its answer. */
export default function AnswerList({ definition, answers, files, section, everything = false, beside, under }: Readonly<AnswerListProps>) {
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const { shown } = useMemo(() => evaluate(definition, answers), [definition, answers]);
  const listed = useMemo(() => inOrder(definition).filter((f) => shown.has(f.code) || (everything && takesAnswer(f.type))), [definition, shown, everything]);
  const shots = useMemo(() => listed.flatMap((f) => (f.type === 'digital_signature' ? [] : files[f.code] ?? []).filter((x) => isPicture(x.type)).map((x) => ({ ...x, label: f.label }))), [listed, files]);

  const answer = (field: FormField) => {
    if (!shown.has(field.code)) return <span className="fi-answer__none">{WORDS.answers.notAsked}</span>;
    if (!takesFiles(field.type)) return <Said definition={definition} field={field} value={answers[field.code]} />;
    const own = files[field.code] ?? [];
    if (own.length === 0) return <span className="fi-answer__none">{WORDS.answers.none}</span>;
    if (field.type === 'digital_signature') return <Signed file={own.at(-1)!} />;
    const pictures = own.filter((f) => isPicture(f.type));
    return (
      <>
        {pictures.length > 0 && (
          <ul className="fi-thumbs">
            {pictures.map((f, i) => <li key={f.id} className="fi-thumb"><button type="button" className="fi-thumb__open" aria-label={WORDS.files.open(f.name, i + 1, pictures.length)} onClick={() => setOpen(f.id)}><Picture url={f.url} alt="" /></button></li>)}
          </ul>
        )}
        {pictures.length < own.length && (
          <ul className="fi-docs">
            {own.filter((f) => !isPicture(f.type)).map((f) => <li key={f.id}><a href={sourceOf(f.url)} target="_blank" rel="noreferrer"><FileText size={20} aria-hidden="true" /><span>{f.name}</span><small>{sizeSaid(f.size)}</small></a></li>)}
          </ul>
        )}
      </>
    );
  };

  return (
    <div className="fi-answers">
      {definition.sections.filter((s) => (section === undefined || s.code === section) && listed.some((f) => f.sectionCode === s.code)).map((s) => (
        <section key={s.code} className="fi-answers__section" aria-labelledby={`${id}-${s.code}`}>
          <h2 id={`${id}-${s.code}`}>{s.name}</h2>
          <ul>
            {listed.filter((f) => f.sectionCode === s.code).map((f) => (takesAnswer(f.type) ? (
              <li key={f.code} className="fi-answer" data-question={f.code}>
                <div className="fi-answer__main">
                  <p className="fi-answer__label">{f.label}</p>
                  <div className="fi-answer__said">{answer(f)}</div>
                </div>
                {beside?.(f)}
                {under?.(f)}
              </li>
            ) : <li key={f.code} className="fi-answer fi-answer--read"><Statement field={f} /></li>))}
          </ul>
        </section>
      ))}
      <Viewer shots={shots} open={open} onClose={() => setOpen(null)} />
    </div>
  );
}
