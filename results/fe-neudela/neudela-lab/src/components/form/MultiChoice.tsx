import { useCallback, useId, useRef } from 'react';
import type { MouseEvent } from 'react';
import { X } from 'lucide-react';
import { TEXT } from '../../text';
import { ChoiceFrame } from './ChoiceGroup';
import type { ChoiceOption } from './ChoiceGroup';
import LookupPicker from './LookupPicker';
import './Form.css';

interface Props {
  label: string;
  /** Accessible name where the label alone does not tell which one it is. */
  ariaLabel?: string;
  /** What can be chosen; with `search`, the first of it. */
  options: ChoiceOption[];
  /** What is chosen. */
  value: string[];
  onChange: (value: string[]) => void;
  onBlur?: () => void;
  /** Checkboxes, or a field that searches; by itself checkboxes when there are few options. */
  look?: 'checkboxes' | 'picker';
  /** There is more than `options`: finds it. */
  search?: (query: string, signal?: AbortSignal) => Promise<ChoiceOption[]>;
  loading?: boolean;
  /** Why there are no options. */
  problem?: string | null;
  /** Most that can be chosen. */
  max?: number;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  helperText?: string;
}

/** As many as can be taken in at a glance. */
const FEW = 8;
const picked = ({ value, label, description = '' }: ChoiceOption) => ({ id: value, name: label, detail: description });

/** The button is gone with what it takes away: on to the one beside it, or to the field. */
function focusBeside({ currentTarget }: MouseEvent<HTMLElement>) {
  const item = currentTarget.closest('li')!;
  const group = item.closest('[role="group"]')!;
  const beside = (item.nextElementSibling ?? item.previousElementSibling)?.querySelector('button');
  requestAnimationFrame(() => (beside ?? group.querySelector('input'))?.focus());
}

/** Any number of values out of a list. What was chosen and is no option (any more) is still there to be seen. */
export default function MultiChoice({
  label,
  ariaLabel,
  options,
  value,
  onChange,
  onBlur,
  search,
  look = !search && options.length <= FEW ? 'checkboxes' : 'picker',
  loading = false,
  problem = null,
  max = Infinity,
  placeholder = TEXT.form.chooseSome,
  required,
  disabled,
  error,
  helperText,
}: Readonly<Props>) {
  const id = useId();
  const all: ChoiceOption[] = [...options, ...value.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: v }))];
  const chosen = new Set(value);
  const full = value.length >= max;
  const help = full ? TEXT.form.full(max) : helperText;

  const now = useRef(options);
  now.current = options;
  const find = useCallback(async (query: string, signal?: AbortSignal) => {
    const found = search ? await search(query, signal) : now.current.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()));
    return found.map(picked);
  }, [search]);

  if (look === 'checkboxes') {
    const nothing = loading ? TEXT.lookup.loading : TEXT.lookup.none;
    const under = error ?? problem ?? (all.length === 0 ? nothing : help);
    const name = ariaLabel ?? label;
    return (
      <ChoiceFrame
        id={id}
        label={label}
        ariaLabel={ariaLabel}
        required={required}
        onClear={!required && !disabled && value.length > 1 ? () => onChange([]) : undefined}
        error={error}
        helperText={under}
      >
        <div
          role="group"
          aria-label={required ? TEXT.form.mandatoryLabel(name) : name}
          aria-describedby={under ? `${id}-help` : undefined}
          className={`fm-choice__options fm-choice__options--checkboxes${error ? ' is-invalid' : ''}`}
        >
          {all.map((o) => (
            <label key={o.value} className="fm-choice__option">
              <input
                type="checkbox"
                checked={chosen.has(o.value)}
                // in the order of the options, whatever was ticked first
                onChange={(e) => onChange(all.map((x) => x.value).filter((v) => (v === o.value ? e.target.checked : chosen.has(v))))}
                onBlur={onBlur}
                disabled={disabled || (full && !chosen.has(o.value))}
              />
              <span className="fm-choice__text">
                {o.label}
                {o.description && <span className="fm-choice__desc">{o.description}</span>}
              </span>
            </label>
          ))}
        </div>
      </ChoiceFrame>
    );
  }

  return (
    <LookupPicker
      label={label}
      placeholder={placeholder}
      required={required}
      disabled={disabled || full}
      value={{ id: '', name: '' }}
      onChange={(added) => onChange([...value, added.id])}
      onBlur={onBlur}
      search={find}
      initial={{ options: options.map(picked), loading, error: problem }}
      unavailable={chosen}
      {...(search ? {} : { pageSize: Infinity, debounceMs: 0 })}
      error={error}
      helperText={help}
      chosen={value.length === 0 ? null : (
        <ul className="fm-chosen" aria-label={TEXT.form.chosen(ariaLabel ?? label)}>
          {value.map((v) => {
            const { label: text } = all.find((o) => o.value === v)!;
            return (
              <li key={v} className="fm-chosen__item">
                <span className="fm-chosen__text">{text}</span>
                {!disabled && (
                  <button type="button" className="fm-chosen__remove" aria-label={TEXT.form.removeChosen(text)} onClick={(e) => { focusBeside(e); onChange(value.filter((x) => x !== v)); }}>
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    />
  );
}
