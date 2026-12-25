import { useId } from 'react';
import type { ComponentProps } from 'react';
import { TEXT } from '../../text';
import DateInput from './DateInput';
import TimeInput from './TimeInput';
import './Form.css';

/** Value: `2026-01-31T06:00`; '' = none, `2026-01-31T` = the hour is still missing, `T06:00` = the day is. */
type Props = Omit<ComponentProps<typeof DateInput>, 'invalid'>;

/** A point in time by the user's own clock: a day of the calendar, and an hour. */
export default function DateTimeInput({ label, ariaLabel = label, value, onChange, onBlur, placeholder, required, disabled, error, helperText }: Readonly<Props>) {
  const id = useId();
  const [day = '', hour = ''] = value.split('T');
  const shared = { onBlur, disabled, invalid: !!error };
  const helper = error ?? helperText;
  return (
    <div className="neuron-form-group" role="group" aria-label={required ? TEXT.form.mandatoryLabel(ariaLabel) : ariaLabel} aria-describedby={helper ? id : undefined}>
      <div className="fm-moment">
        <DateInput
          {...shared}
          label={label}
          ariaLabel={TEXT.form.dayOf(ariaLabel)}
          placeholder={placeholder}
          required={required}
          value={day}
          // an hour of no day is nothing
          onChange={(d) => onChange(d ? `${d}T${hour}` : '')}
        />
        <TimeInput {...shared} label={TEXT.form.hour} ariaLabel={TEXT.form.hourOf(ariaLabel)} value={hour} onChange={(h) => onChange(day || h ? `${day}T${h}` : '')} />
      </div>
      {helper && <span id={id} className={`neuron-helper-text${error ? ' neuron-helper-text--error' : ''}`}>{helper}</span>}
    </div>
  );
}
