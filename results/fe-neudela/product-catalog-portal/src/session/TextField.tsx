import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { NeuronInput } from 'neudela';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  label: string;
  name: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  /** Over the end of the input. */
  children?: ReactNode;
}

// NEUDELA GAP: the label of a NeuronInput is not tied to its input, nor is the text below it. Here somebody
// types without having seen the app before, and a password manager looks for the names of the fields.
/** An input of the sign-in pages. */
export default function TextField({ label, value, onChange, error, hint, children, ...input }: Readonly<Props>) {
  const id = useId();
  const below = error ?? hint;
  return (
    <div className={`neuron-form-group ${error ? 'neuron-form-group--error' : ''}`}>
      <label className="neuron-label" htmlFor={id}>{label}</label>
      <div className="ss-field">
        <NeuronInput
          {...input}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-required="true"
          aria-invalid={!!error}
          aria-describedby={below ? `${id}-below` : undefined}
          state={error ? 'error' : 'default'}
        />
        {children}
      </div>
      {below && <p id={`${id}-below`} className={`neuron-helper-text ${error ? 'neuron-helper-text--error' : ''}`}>{below}</p>}
    </div>
  );
}
