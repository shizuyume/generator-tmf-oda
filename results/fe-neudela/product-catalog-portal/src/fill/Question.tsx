import { useCallback, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Info, Star, ThumbsDown, ThumbsUp, Undo2, X } from 'lucide-react';
import { NeuronInput, NeuronTextArea } from 'neudela';
import ChoiceGroup, { ChoiceFrame } from '../components/form/ChoiceGroup';
import DateInput from '../components/form/DateInput';
import DateTimeInput from '../components/form/DateTimeInput';
import LookupPicker from '../components/form/LookupPicker';
import MultiChoice from '../components/form/MultiChoice';
import Rating from '../components/form/Rating';
import TimeInput from '../components/form/TimeInput';
import { lengthOf } from '../resource/rules';
import { TEXT } from '../text';
import Files from './Files';
import Signature from './Signature';
import type { Around } from './around';
import type { Answer, Definition, FormField } from './engine';
import { TWO, acceptedBy, limitsSaid, numberDone, numberMeant, numberSaid, optionsOf, scaleOf } from './said';
import type { FillFile } from './types';
import { WORDS } from './text';
import './fill.css';

// One question, with the control that fits its kind and is large enough for a thumb.

/** As many options as can be taken in at a glance; more are searched. */
const FEW = 6;
/** Steps of a scale that fit under a thumb; a longer one is typed. */
const STEPS = 11;

interface ControlProps {
  field: FormField;
  value: string;
  required: boolean;
  /** What is wrong, in words. */
  error?: string;
  /** What helps to answer it. */
  help?: string;
  onChange: (value: string | null) => void;
}

/** What is around a control that has no label of its own. */
function Labelled({ id, field, required, error, help, children }: Readonly<Omit<ControlProps, 'value' | 'onChange'> & { id: string; children: ReactNode }>) {
  return (
    <div className="neuron-form-group">
      <label className="neuron-label" htmlFor={id}>{field.label}{required && <span className="neuron-label__required"> *</span>}</label>
      {children}
      {(error || help) && <span id={`${id}-help`} className={`neuron-helper-text${error ? ' neuron-helper-text--error' : ''}`}>{error ?? help}</span>}
    </div>
  );
}

const described = (id: string, { required, error, help }: Pick<ControlProps, 'required' | 'error' | 'help'>) => ({
  id,
  'aria-required': required || undefined,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error || help ? `${id}-help` : undefined,
});

/** The last characters before the limit are counted down. */
function charactersLeft({ maxValue }: FormField, value: string): string | undefined {
  if (!maxValue) return undefined;
  const left = Number(maxValue) - lengthOf(value);
  return left >= 0 && left <= Math.min(20, Number(maxValue) / 5) ? TEXT.form.charactersLeft(left) : undefined;
}

function TextControl({ onChange, ...own }: Readonly<ControlProps>) {
  const id = useId();
  const { field, value } = own;
  const help = charactersLeft(field, value) ?? own.help;
  const shared = { ...described(id, { ...own, help }), value, placeholder: field.placeholder };
  return (
    <Labelled {...own} help={help} id={id}>
      {field.type === 'long_text'
        ? <NeuronTextArea {...shared} size="lg" autoResize minRows={3} maxRows={12} state={own.error ? 'error' : 'default'} onChange={(e) => onChange(e.target.value)} />
        : <NeuronInput {...shared} autoComplete="off" state={own.error ? 'error' : 'default'} onChange={(e) => onChange(e.target.value)} />}
    </Labelled>
  );
}

/** A number as it is typed; the answer is what it means (`12,5` → `12.5`). */
function NumberControl({ onChange, ...own }: Readonly<ControlProps>) {
  const id = useId();
  const { field, value } = own;
  const whole = field.type !== 'decimal';
  const [typed, setTyped] = useState(() => numberSaid(value));
  // it was changed elsewhere
  const text = numberMeant(typed, whole) === value ? typed : numberSaid(value);
  const say = (next: string) => { setTyped(next); onChange(numberMeant(next, whole)); };
  const signs = !field.minValue || Number(field.minValue) < 0;
  return (
    <Labelled {...own} id={id}>
      <div className="fi-number">
        {/* the number keys of many phones have no minus */}
        {signs && <button type="button" className="fi-number__sign" aria-label={`${WORDS.form.plusMinus}: ${field.label}`} onClick={() => say(text.startsWith('-') ? text.slice(1) : `-${text}`)}>+/−</button>}
        <NeuronInput
          {...described(id, own)}
          autoComplete="off"
          inputMode={whole ? 'numeric' : 'decimal'}
          placeholder={field.placeholder}
          trailingText={field.unit}
          state={own.error ? 'error' : 'default'}
          value={text}
          onChange={(e) => say(e.target.value)}
          onBlur={() => {
            const done = numberDone(value);
            setTyped(numberSaid(done));
            if (done !== value) onChange(done);
          }}
        />
      </div>
    </Labelled>
  );
}

/** Yes or no, pass or fail: two buttons, each as wide as a thumb can be sloppy. */
function TwoControl({ field, value, required, error, help, onChange }: Readonly<ControlProps>) {
  const id = useId();
  const icons = field.type === 'pass_fail' ? [ThumbsUp, ThumbsDown] : [Check, X];
  return (
    <ChoiceFrame id={id} label={field.label} required={required} error={error} helperText={help} onClear={!required && value ? () => onChange(null) : undefined}>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || help ? `${id}-help` : undefined}
        className={`fi-two fi-two--${field.type}`}
      >
        {TWO[field.type]!.map((o, i) => {
          const Icon = icons[i];
          return (
            <label key={o.value} className="fi-two__option">
              <input type="radio" name={id} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
              <span className="fi-two__icon" aria-hidden="true"><Icon size={18} strokeWidth={2.5} /></span>
              {o.label}
            </label>
          );
        })}
      </div>
    </ChoiceFrame>
  );
}

function StarsControl({ field, value, required, error, help, onChange, max }: Readonly<ControlProps & { max: number }>) {
  const id = useId();
  const chosen = Number(value || 0);
  return (
    <ChoiceFrame id={id} label={field.label} required={required} error={error} helperText={help} onClear={!required && value ? () => onChange(null) : undefined}>
      <div className="fi-stars">
        <div role="radiogroup" aria-labelledby={`${id}-label`} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={error || help ? `${id}-help` : undefined} className="fi-stars__row">
          {Array.from({ length: max }, (_, i) => String(i + 1)).map((n) => (
            <label key={n} className={Number(n) <= chosen ? 'fi-star is-on' : 'fi-star'}>
              <input type="radio" name={id} value={n} checked={n === value} aria-label={WORDS.form.of(n, String(max))} onChange={() => onChange(n)} />
              <Star size={32} strokeWidth={1.75} aria-hidden="true" />
            </label>
          ))}
        </div>
        {value && <span className="fi-stars__said" aria-hidden="true">{WORDS.form.of(value, String(max))}</span>}
      </div>
    </ChoiceFrame>
  );
}

function RatingControl(props: Readonly<ControlProps>) {
  const { field, value, required, error, help, onChange } = props;
  const { min, max } = scaleOf(field);
  if (max - min >= STEPS) return <NumberControl {...props} help={help || TEXT.form.between(String(min), String(max))} />;
  if (min === 1 && max <= 5) return <StarsControl {...props} max={max} />;
  return <Rating min={min} max={max} label={field.label} value={value} required={required} error={error} helperText={help} onChange={(v) => onChange(v || null)} />;
}

/** One thing to agree to, or to say that it was done. */
function TickControl({ field, value, required, error, help, onChange }: Readonly<ControlProps>) {
  const id = useId();
  return (
    <div className="fm-choice">
      <div className={`fm-choice__options fm-choice__options--checkboxes${error ? ' is-invalid' : ''}`}>
        <label className="fm-choice__option">
          <input type="checkbox" {...described(id, { required, error, help })} checked={value === 'true'} onChange={(e) => onChange(String(e.target.checked))} />
          <span className="fm-choice__text">{field.label}{required && <span className="neuron-label__required"> *</span>}</span>
        </label>
      </div>
      {(error || help) && <span id={`${id}-help`} className={`neuron-helper-text${error ? ' neuron-helper-text--error' : ''}`}>{error ?? help}</span>}
    </div>
  );
}

/** One of several: all in sight, or a list to search in when they are many. */
function OneControl({ definition, field, value, required, error, help, onChange }: Readonly<ControlProps & { definition: Definition }>) {
  const options = optionsOf(definition, field);
  const now = useRef(options);
  now.current = options;
  const picked = (list: typeof options) => list.map((o) => ({ id: o.value, name: o.label, detail: '' }));
  const find = useCallback(async (query: string) => picked(now.current.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()))), []);
  if (options.length <= FEW) {
    return <ChoiceGroup look="radio-cards" label={field.label} options={options} value={value} required={required} error={error} helperText={help} onChange={(v) => onChange(v || null)} />;
  }
  return (
    <LookupPicker
      label={field.label}
      placeholder={field.placeholder || TEXT.form.choose}
      required={required}
      value={{ id: value, name: options.find((o) => o.value === value)?.label ?? value }}
      onChange={({ id }) => onChange(id || null)}
      search={find}
      initial={{ options: picked(options), loading: false, error: null }}
      pageSize={Infinity}
      debounceMs={0}
      error={error}
      helperText={help}
    />
  );
}

export interface QuestionProps {
  definition: Definition;
  field: FormField;
  value: Answer | null | undefined;
  files: FillFile[];
  required: boolean;
  /** What is wrong with the answer, in words. */
  error?: string;
  /** An answer above it brought it here just now. */
  isNew: boolean;
  around: Around;
  onAnswer: (value: Answer | null) => void;
  /** One goes on to something else. */
  onLeave: () => void;
  onAddFile: (file: Blob, name: string) => Promise<void>;
  onRemoveFile: (id: string) => Promise<void>;
}

function Control({ definition, field, value, files, required, error, around, onAnswer, onAddFile, onRemoveFile }: Readonly<QuestionProps>) {
  const text = Array.isArray(value) ? '' : value ?? '';
  const help = [field.content, limitsSaid(field)].filter(Boolean).join(' ') || undefined;
  const shared = { field, value: text, required, error, help, onChange: onAnswer };
  const typed = { label: field.label, value: text, required, error, helperText: help, onChange: (v: string) => onAnswer(v || null) };
  switch (field.type) {
    case 'short_text': case 'long_text': return <TextControl {...shared} />;
    case 'number': case 'decimal': return <NumberControl {...shared} />;
    case 'date': return <DateInput {...typed} placeholder={field.placeholder || TEXT.form.dayWanted} />;
    case 'time': return <TimeInput {...typed} />;
    case 'date_time': return <DateTimeInput {...typed} placeholder={field.placeholder || TEXT.form.dayWanted} />;
    case 'yes_no': case 'pass_fail': return <TwoControl {...shared} />;
    case 'checkbox': return <TickControl {...shared} />;
    case 'rating': return <RatingControl {...shared} />;
    case 'single_select': case 'radio_button': return <OneControl {...shared} definition={definition} />;
    case 'multi_select': {
      const options = optionsOf(definition, field);
      return (
        <MultiChoice
          label={field.label}
          options={options}
          value={value ? [value].flat() : []}
          look={options.length <= FEW ? 'checkboxes' : 'picker'}
          max={field.maxValue ? Number(field.maxValue) : undefined}
          placeholder={field.placeholder || undefined}
          required={required}
          error={error}
          helperText={help}
          onChange={(v) => onAnswer(v.length > 0 ? v : null)}
        />
      );
    }
    case 'digital_signature':
      return <Signature field={field} required={required} file={files.at(-1)} drawings={around.drawings} error={error} onUse={(picture) => onAddFile(picture, 'signature.png')} />;
    default:
      return <Files field={field} required={required} accept={acceptedBy(definition, field)} files={files} uploads={around.uploads} error={error} onRemove={onRemoveFile} />;
  }
}

/** What is only read. */
export function Statement({ field: { type, label, content } }: Readonly<{ field: FormField }>) {
  if (type === 'section_header') return <div className="fi-heading"><h3>{label}</h3>{content && <p>{content}</p>}</div>;
  return (
    <div className={type === 'instruction' ? 'fi-say fi-say--instruction' : 'fi-say'}>
      {type === 'instruction' && <Info size={20} aria-hidden="true" />}
      <div>
        <p className="fi-say__title">{label}</p>
        {content && <p>{content}</p>}
      </div>
    </div>
  );
}

export default function Question(props: Readonly<QuestionProps>) {
  const { field: { code }, isNew, around, onLeave } = props;
  const remark = around.remarks?.[code];
  return (
    <div className={isNew ? 'fi-question is-new' : 'fi-question'} data-question={code} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onLeave(); }}>
      {remark !== undefined && <p className="fi-remark"><Undo2 size={16} aria-hidden="true" />{WORDS.form.remark(remark)}</p>}
      <Control {...props} />
    </div>
  );
}
