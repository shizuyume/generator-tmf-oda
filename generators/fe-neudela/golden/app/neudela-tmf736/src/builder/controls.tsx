import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { ChevronDown, GripVertical } from 'lucide-react';
import { NeuronInput, NeuronTextArea } from 'neudela';
import { LANG } from '../app/env';
import DateInput from '../components/form/DateInput';
import DateTimeInput from '../components/form/DateTimeInput';
import TimeInput from '../components/form/TimeInput';
import type { Definition, FormField } from '../fill/engine';
import { choicesOf } from './sentences';
import { WORDS } from './text';

// What the settings are made of. Every change counts at once.

interface LineProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The cursor has left the field. */
  onDone?: () => void;
  help?: string;
  error?: string;
  placeholder?: string;
  maxLength?: number;
  /** How the screen finds it: to put the cursor there. */
  setting?: string;
}

function Labelled({ id, label, help, error, children }: Readonly<Pick<LineProps, 'label' | 'help' | 'error'> & { id: string; children: ReactNode }>) {
  return (
    <div className={`neuron-form-group${error ? ' neuron-form-group--error' : ''}`}>
      <label className="neuron-label" id={`${id}-label`} htmlFor={id}>{label}</label>
      {children}
      {(error ?? help) && <span id={`${id}-help`} className="neuron-helper-text">{error ?? help}</span>}
    </div>
  );
}

const described = (id: string, { help, error, setting }: Pick<LineProps, 'help' | 'error' | 'setting'>) => ({
  id,
  'data-setting': setting,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ?? help ? `${id}-help` : undefined,
});

/** One line of text. */
export function Line({ label, value, onChange, onDone, help, error, placeholder, maxLength, setting, inputMode }: Readonly<LineProps & { inputMode?: 'numeric' | 'decimal' }>) {
  const id = useId();
  return (
    <Labelled id={id} label={label} help={help} error={error}>
      <NeuronInput
        {...described(id, { help, error, setting })}
        autoComplete="off"
        inputMode={inputMode}
        placeholder={placeholder}
        maxLength={maxLength}
        state={error ? 'error' : 'default'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onDone}
      />
    </Labelled>
  );
}

/** Text that may need more than one line. */
export function Lines({ label, value, onChange, onDone, help, error, placeholder, maxLength, setting, rows = 2 }: Readonly<LineProps & { rows?: number }>) {
  const id = useId();
  return (
    <Labelled id={id} label={label} help={help} error={error}>
      <NeuronTextArea
        {...described(id, { help, error, setting })}
        // it grows by itself (builder.css): neudela would measure the whole page again at every letter
        resize="none"
        rows={rows}
        style={{ '--bd-rows': rows } as CSSProperties}
        placeholder={placeholder}
        // not as an attribute of neudela, which would only colour it
        ref={(box) => { if (box && maxLength) box.maxLength = maxLength; }}
        state={error ? 'error' : 'default'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onDone}
      />
    </Labelled>
  );
}

// ── numbers ──

const [COMMA, POINT] = LANG === 'id' ? [',', '.'] : ['.', ','];
const shown = (value: string) => value.replace('.', COMMA);
/** `12,5` → `12.5`; `1.000` → `1000`. What is no number stays as it is, and is told to be none. */
function meant(typed: string): string {
  const text = typed.trim();
  const grouped = new RegExp(`^-?\\d{1,3}(\\${POINT}\\d{3})+(\\${COMMA}\\d*)?$`).test(text);
  return (grouped ? text.replaceAll(POINT, '') : text).replace(',', '.').replace(/^(-?)\./, '$10.');
}
const NUMBER = { whole: /^-?\d+$/, decimal: /^-?\d+(\.\d+)?$/ };

/** A number as it is written in the user's language; '' = none. */
export function NumberLine({ value, onChange, whole, error, ...line }: Readonly<LineProps & { whole?: boolean }>) {
  const [typed, setTyped] = useState<string | null>(null);
  const wrong = value !== '' && !NUMBER[whole ? 'whole' : 'decimal'].test(value);
  return (
    <Line
      {...line}
      inputMode={whole ? 'numeric' : 'decimal'}
      // undone, or changed elsewhere, while it is being typed
      value={typed !== null && meant(typed) === value ? typed : shown(value)}
      onChange={(text) => { setTyped(text); onChange(meant(text)); }}
      onDone={() => {
        setTyped(null);
        if (value.endsWith('.')) onChange(value.slice(0, -1));
        line.onDone?.();
      }}
      error={typed === null && wrong ? (whole ? WORDS.settings.number : WORDS.settings.decimal) : error}
    />
  );
}

// ── a choice ──

export interface Option { value: string; label: string; note?: string }

const GAP = 4;
const HIGHEST = 320;

/**
 * One of a list of options. NEUDELA GAPS: the list of NeuronDropdown is cut off by a panel that scrolls, does not
 * say its label, and a screen reader hears nothing of the option the arrow keys are on.
 */
export function Choose({ label, quiet, options, value, onChange, help, error, setting }: Readonly<Omit<LineProps, 'onDone' | 'placeholder' | 'maxLength'> & { options: Option[]; /** The label is only heard. */ quiet?: boolean }>) {
  const id = useId();
  const box = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });
  const chosen = options.findIndex((o) => o.value === value);

  const show = (at = chosen) => { setActive(Math.max(0, at)); setOpen(true); };
  const close = () => { setOpen(false); typed.current.at = 0; };
  const take = (at: number) => {
    close();
    if (options[at] && at !== chosen) onChange(options[at].value);
  };

  // over everything else, below the field or above it
  useLayoutEffect(() => {
    if (!open) return;
    const [menu, field] = [list.current!, box.current!.getBoundingClientRect()];
    menu.showPopover();
    const [below, above] = [window.innerHeight - field.bottom - 2 * GAP, field.top - 2 * GAP];
    const up = below < Math.min(menu.scrollHeight, HIGHEST) && above > below;
    Object.assign(menu.style, {
      left: `${field.left}px`,
      width: `${field.width}px`,
      maxHeight: `${Math.min(HIGHEST, up ? above : below)}px`,
      top: up ? '' : `${field.bottom + GAP}px`,
      bottom: up ? `${window.innerHeight - field.top + GAP}px` : '',
    });
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    // the field moves away from under it
    const moved = (e: Event) => { if (!list.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [open]);
  useEffect(() => { if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [open, active]);

  const letters = (key: string) => {
    const text = Date.now() - typed.current.at < 700 ? typed.current.text + key : key;
    typed.current = { text, at: Date.now() };
    const from = open ? active : Math.max(0, chosen);
    // the same letter again goes on to the next one that begins with it
    const again = [...text].every((l) => l === text[0]);
    const order = options.map((_, i) => (from + i + (again ? 1 : 0)) % options.length);
    const found = order.find((i) => options[i].label.toLowerCase().startsWith((again ? text[0] : text).toLowerCase()));
    if (found !== undefined) show(found);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return;
    const moves: Record<string, number> = { ArrowDown: Math.min(active + 1, options.length - 1), ArrowUp: Math.max(active - 1, 0), Home: 0, End: options.length - 1 };
    if (e.key === 'Tab') {
      if (open) take(active);
      return;
    }
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) show();
      else if (e.key.length === 1) letters(e.key);
      else return;
    } else if (e.key in moves) setActive(moves[e.key]);
    else if (e.key === 'Enter' || (e.key === ' ' && Date.now() - typed.current.at > 700)) take(active);
    else if (e.key === 'Escape') close();
    else if (e.key.length === 1) letters(e.key);
    else return;
    e.preventDefault();
    e.stopPropagation(); // neither the panel nor the form around it hears this key
  };

  const helper = error ?? help;
  return (
    <div className={`neuron-form-group bd-choose${error ? ' neuron-form-group--error' : ''}`}>
      <span className={quiet ? 'dt-sr-only' : 'neuron-label'} id={`${id}-label`} onClick={() => box.current!.focus()}>{label}</span>
      <button
        ref={box}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={helper ? `${id}-help` : undefined}
        data-setting={setting}
        className="neuron-input bd-choose__box"
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
        onBlur={close}
      >
        <span className="bd-choose__value">{options[chosen]?.label ?? WORDS.noAnswer}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul ref={list} id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`} popover="manual" className="bd-choose__list">
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === chosen}
              className={`neuron-select__option${i === chosen ? ' neuron-select__option--selected' : ''}${i === active ? ' neuron-select__option--focused' : ''}`}
              onMouseDown={(e) => e.preventDefault()} // the field keeps the focus
              onMouseMove={() => { if (i !== active) setActive(i); }}
              onClick={() => take(i)}
            >
              <span>{o.label}{o.note && <small>{o.note}</small>}</span>
            </li>
          ))}
        </ul>
      )}
      {helper && <span id={`${id}-help`} className="neuron-helper-text">{helper}</span>}
    </div>
  );
}

// ── an answer ──

/** An answer to a question, with the control that fits its kind: what it is compared with, its first or last one, or what it starts with. '' = none. */
export function AnswerInput({ definition, field, none, ...line }: Readonly<LineProps & { definition: Definition; field: FormField; /** What no answer is called, where there may be none. */ none?: string }>) {
  const { label, value, onChange, onDone, help, error, setting } = line;
  const choices = choicesOf(definition, field);
  if (choices.length > 0) return <Choose {...line} options={[...(none ? [{ value: '', label: none }] : []), ...choices]} />;
  const typed = { label, value, onChange, onBlur: onDone, helperText: help, error };
  switch (field.type) {
    case 'number': case 'decimal': case 'rating': return <NumberLine {...line} whole={field.type !== 'decimal'} />;
    case 'date': return <div data-setting={setting}><DateInput {...typed} placeholder={none} /></div>;
    case 'time': return <TimeInput {...typed} />;
    case 'date_time': return <div data-setting={setting}><DateTimeInput {...typed} placeholder={none} /></div>;
    case 'long_text': return <Lines {...line} />;
    default: return <Line {...line} />;
  }
}

// ── a grip ──

/** What something is moved by: dragged, or with the arrow keys. `stop` = the Tab key gets here. */
export function Grip({ label, stop, onDrag, onStep }: Readonly<{ label: string; stop: boolean; onDrag: (e: PointerEvent<HTMLElement>) => void; onStep: (by: 1 | -1) => void }>) {
  return (
    <button
      type="button"
      className="bd-grip"
      data-part="grip"
      aria-label={label}
      tabIndex={stop ? 0 : -1}
      onPointerDown={onDrag}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        onStep(e.key === 'ArrowUp' ? -1 : 1);
      }}
    >
      <GripVertical size={16} aria-hidden="true" />
    </button>
  );
}
