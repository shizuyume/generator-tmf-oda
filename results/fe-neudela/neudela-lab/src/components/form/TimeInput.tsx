import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Clock } from 'lucide-react';
import { NeuronInput } from 'neudela';
import { TEXT } from '../../text';
import { placePopover } from '../popover';
import { hourOf, isHour } from './moments';
import './Form.css';

interface Props {
  label: string;
  /** Accessible name where the label alone does not tell which one it is. */
  ariaLabel?: string;
  /** `06:00`; '' = none. What was typed and is no hour is there as it was typed: whoever uses this says what is wrong with it. */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  /** First and last hour in the list. */
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  /** Marked as wrong, but what is wrong is told elsewhere. */
  invalid?: boolean;
  helperText?: string;
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** The number pad of a phone has no colon. */
const whileTyping = (text: string) => text.replace(/^(\d{2})(\d{2})$/, '$1:$2');

/** 6 → 06:00, 630 and 6.30 → 06:30. */
function whenDone(text: string): string {
  const [, hours, minutes = '00'] = /^(\d{1,2})(?:[.:,]?(\d{2}))?$/.exec(text.trim()) ?? [];
  const hour = `${hours?.padStart(2, '0')}:${minutes}`;
  return isHour(hour) ? hour : text.trim();
}

/** An hour of the day by the 24-hour clock, typed or picked from a list of half hours. */
export default function TimeInput({
  label,
  ariaLabel = label,
  value,
  onChange,
  onBlur,
  placeholder = TEXT.form.hourFormat,
  min = '00:00',
  max = '23:59',
  required,
  disabled,
  error,
  invalid = !!error,
  helperText,
}: Readonly<Props>) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  /** The hour the arrow keys are on. */
  const [active, setActive] = useState<string>();
  const hours = HALF_HOURS.filter((h) => h >= min && h <= max);
  const nearest = () => hours.filter((h) => h <= (isHour(value) ? value : hourOf(new Date()))).at(-1) ?? hours[0];
  const helper = error ?? helperText;

  const close = () => { setOpen(false); setActive(undefined); };
  const pick = (hour: string) => { onChange(hour); close(); };
  const optionOf = (hour: string) => list.current?.querySelector<HTMLElement>(`[data-hour="${hour}"]`);

  useEffect(() => {
    if (!open) return;
    placePopover(box.current!, list.current!.parentElement!, list.current!);
    list.current!.scrollTop = (optionOf(nearest())?.offsetTop ?? 0) - 72; // with what comes before it
    // only as it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { if (active) optionOf(active)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (hours.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : hours.length - 1;
      setActive(active ? hours[(hours.indexOf(active) + step) % hours.length] : nearest());
      setOpen(true);
    } else if (open && active && e.key === 'Enter') pick(active);
    else if (open && e.key === 'Escape') close();
    else return;
    e.preventDefault(); // neither the form nor the dialog around it hears this key
  };

  return (
    <div ref={box} className={`neuron-form-group fm-time${invalid ? ' neuron-form-group--error' : ''}`}>
      <label className="neuron-label" htmlFor={`${id}-input`}>
        {label}
        {required && <span className="neuron-label__required"> *</span>}
      </label>
      <div className="fm-time__field">
        <NeuronInput
          id={`${id}-input`}
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={active && `${id}-${active}`}
          aria-required={required || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={helper ? `${id}-help` : undefined}
          autoComplete="off"
          inputMode="numeric"
          maxLength={5}
          placeholder={placeholder}
          disabled={disabled}
          state={invalid ? 'error' : 'default'}
          value={value}
          onChange={(e) => { setActive(undefined); onChange(whileTyping(e.target.value)); }}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          onBlur={() => {
            close();
            if (whenDone(value) !== value) onChange(whenDone(value));
            onBlur?.();
          }}
          trailingIcon={<Clock size={16} aria-hidden="true" />}
        />
        {open && (
          <ul ref={list} id={`${id}-list`} role="listbox" aria-label={ariaLabel} className="neuron-dropdown__menu neuron-select__dropdown fm-time__list">
            {hours.map((h) => (
              <li
                key={h}
                id={`${id}-${h}`}
                data-hour={h}
                role="option"
                aria-selected={h === value}
                className={`neuron-select__option${h === value ? ' neuron-select__option--selected' : ''}${h === active ? ' neuron-select__option--focused' : ''}`}
                onMouseDown={(e) => e.preventDefault()} // the cursor stays in the field
                onClick={() => pick(h)}
              >
                {h}
              </li>
            ))}
          </ul>
        )}
      </div>
      {helper && <span id={`${id}-help`} className="neuron-helper-text">{helper}</span>}
    </div>
  );
}
