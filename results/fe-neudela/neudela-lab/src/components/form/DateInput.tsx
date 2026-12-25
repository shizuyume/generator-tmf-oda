import { useRef } from 'react';
import { NeuronDatePicker } from 'neudela';
import { LANG } from '../../app/env';
import { TEXT } from '../../text';
import { calendarKeys } from '../calendarKeys';
import { dayOf, fromDay } from './moments';
import './Form.css';

interface Props {
  label: string;
  /** Accessible name where the label alone does not tell which one it is. */
  ariaLabel?: string;
  /** `2026-01-31`; '' = none. */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  /** Marked as wrong, but what is wrong is told elsewhere. */
  invalid?: boolean;
  helperText?: string;
}

// NEUDELA GAPS: NeuronDatePicker
// - has no required / aria props: the group names the field;
// - with minDate / maxDate only ignores a click on another day, without a word: any day can be
//   picked here, and the message under the field says what is wrong with it;
// - keeps its calendar open over that message: a picked day closes it, as a click elsewhere does.
export default function DateInput({ label, ariaLabel = label, value, onChange, onBlur, placeholder, required, disabled, error, invalid = !!error, helperText }: Readonly<Props>) {
  const box = useRef<HTMLDivElement>(null);
  const closeCalendar = () => {
    document.dispatchEvent(new MouseEvent('mousedown'));
    box.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.focus();
  };
  return (
    <div
      ref={box}
      role="group"
      aria-label={required ? TEXT.form.mandatoryLabel(ariaLabel) : ariaLabel}
      className={required ? 'fm-date fm-date--required' : 'fm-date'}
      {...calendarKeys}
    >
      <NeuronDatePicker
        mode="single"
        trigger="popover"
        size="md"
        placement="auto"
        locale={LANG}
        showTodayButton
        showActions={false}
        label={label}
        placeholder={placeholder}
        value={fromDay(value)}
        onChange={(d) => {
          onChange(d ? dayOf(d) : '');
          onBlur?.();
          closeCalendar();
        }}
        disabled={disabled}
        error={invalid}
        errorMessage={error}
        helperText={helperText}
      />
    </div>
  );
}
