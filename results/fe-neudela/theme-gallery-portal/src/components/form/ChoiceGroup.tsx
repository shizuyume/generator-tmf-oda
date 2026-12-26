import { useId } from 'react';
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { TEXT } from '../../text';
import './Form.css';

export interface ChoiceOption {
  value: string;
  label: string;
  description?: string;
}

interface FrameProps {
  label: string;
  /** Accessible name where the label alone does not tell which one it is. */
  ariaLabel?: string;
  required?: boolean;
  /** Takes everything back; absent when there is nothing to take back. */
  onClear?: () => void;
  error?: string;
  helperText?: string;
}

/** What is around options that are all in sight: the label, a way to take the choice back, and a line under them. */
export function ChoiceFrame({ id, label, ariaLabel, required, onClear, error, helperText, children }: Readonly<FrameProps & { id: string; children: ReactNode }>) {
  const helper = error ?? helperText;
  return (
    <div className="fm-choice">
      <div className="fm-choice__head">
        <span className="neuron-label" id={`${id}-label`}>
          {label}
          {required && <span className="neuron-label__required"> *</span>}
        </span>
        {onClear && (
          <button type="button" className="fm-choice__clear" aria-label={`${TEXT.form.clear} ${ariaLabel ?? label}`} onClick={onClear}>{TEXT.form.clear}</button>
        )}
      </div>
      {children}
      {helper && <span id={`${id}-help`} className={`neuron-helper-text${error ? ' neuron-helper-text--error' : ''}`}>{helper}</span>}
    </div>
  );
}

interface Props extends Omit<FrameProps, 'onClear'> {
  look: 'radio' | 'radio-cards' | 'segmented' | 'rating';
  options: ChoiceOption[];
  /** '' = nothing chosen. */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
}

// One value out of a few, all in sight. NEUDELA GAPS: NeuronRadio is a button that drops the focus once
// it is chosen, every option is a tab stop and arrow keys do nothing; NeuronButtonGroup has no name for
// its label either. These are native radio buttons in the look of both: one tab stop, arrow keys, and
// the group says what it is about.
export default function ChoiceGroup({ look, label, ariaLabel, required, options, value, onChange, onBlur, disabled, error, helperText }: Readonly<Props>) {
  const id = useId();
  return (
    <ChoiceFrame
      id={id}
      label={label}
      ariaLabel={ariaLabel}
      required={required}
      onClear={!required && !disabled && value !== '' ? () => onChange('') : undefined}
      error={error}
      helperText={helperText}
    >
      <div
        role="radiogroup"
        {...(ariaLabel ? { 'aria-label': ariaLabel } : { 'aria-labelledby': `${id}-label` })}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-disabled={disabled || undefined}
        aria-describedby={error ?? helperText ? `${id}-help` : undefined}
        className={`fm-choice__options fm-choice__options--${look}${error ? ' is-invalid' : ''}`}
      >
        {options.map((o) => (
          <label key={o.value} className="fm-choice__option">
            <input type="radio" name={id} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} onBlur={onBlur} disabled={disabled} />
            <span className="fm-choice__text">
              {o.label}
              {o.description && look !== 'segmented' && <span className="fm-choice__desc">{o.description}</span>}
            </span>
            {look === 'rating' && o.value === value && <Check className="fm-choice__check" size={14} strokeWidth={3} aria-hidden="true" />}
          </label>
        ))}
      </div>
    </ChoiceFrame>
  );
}
