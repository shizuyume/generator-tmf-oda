import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import type { LookupOption } from '../../service/lookupService';
import { TEXT } from '../../text';
import { hangs, placePopover } from '../popover';
import './Form.css';

// A relation picker (LOV) that searches the owning API as the user types — the typed text goes
// to the lookup (TMF630 query param), so every entity is reachable, not just the first page.
// NEUDELA GAP: NeuronDropdown only filters the options it was given (no async search, no
// loading slot, label not tied to the trigger). This combobox reuses its classes, so it looks
// the same, and follows the WAI-ARIA combobox pattern (input + listbox, aria-activedescendant).

export interface PickedRef {
  id: string;
  name: string;
}

interface Props {
  label: string;
  placeholder: string;
  required?: boolean;
  value: PickedRef;
  onChange: (value: PickedRef) => void;
  onBlur?: () => void;
  /** Server search; '' = the first page. */
  search: (query: string, signal?: AbortSignal) => Promise<LookupOption[]>;
  /** The first page, loaded once for the whole form (shared with the other pickers). */
  initial: { options: LookupOption[]; loading: boolean; error: string | null };
  /** Validation message (wins over the lookup's own message). */
  error?: string;
  /** Muted line under the field, when there is nothing else to say. */
  helperText?: string;
  /** What has to be chosen elsewhere before there is anything to choose here; it is said under the field, which is closed until then. */
  waitsFor?: string;
  /** What is said when there is nothing to choose from. */
  none?: string;
  /** Ids that cannot be picked: another entry of the list has them. They stay in the list, so it is clear why. */
  unavailable?: ReadonlySet<string>;
  /** For picking several (MultiChoice): those there are, above the field, which stays open for the next. */
  chosen?: ReactNode;
  disabled?: boolean;
  /** Results per request: a full page means there may be more — the list says to type. */
  pageSize?: number;
  debounceMs?: number;
}

type Status = { options: LookupOption[]; loading: boolean; error: string | null };

/** neudela styles the dropdown under both class families (neuron-dropdown__x neuron-select__x). */
const nd = (part: string) => `neuron-dropdown__${part} neuron-select__${part}`;

export default function LookupPicker({
  label,
  placeholder,
  required,
  value,
  onChange,
  onBlur,
  search,
  initial,
  error,
  helperText,
  waitsFor,
  none = TEXT.lookup.none,
  unavailable,
  chosen,
  disabled = !!waitsFor,
  pageSize = 20,
  debounceMs = 300,
}: Readonly<Props>) {
  const uid = useId();
  const listId = `${uid}-list`;
  const helperId = `${uid}-help`;
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** The option the keyboard is on; null = the first one that can be picked. */
  const [moved, setMoved] = useState<number | null>(null);
  const [found, setFound] = useState<Status | null>(null);

  const q = query.trim();
  // the empty query shows the shared first page; a typed query its own server results
  const status: Status = q ? (found ?? { options: [], loading: true, error: null }) : initial;
  const options = status.options;
  const free = (o?: LookupOption) => !!o && !unavailable?.has(o.id);
  const active = moved ?? Math.max(0, options.findIndex(free));

  useEffect(() => {
    if (!q) {
      setFound(null);
      return undefined;
    }
    const request = new AbortController();
    setFound((f) => ({ options: f?.options ?? [], loading: true, error: null }));
    const timer = setTimeout(() => {
      search(q, request.signal)
        .then((opts) => { if (!request.signal.aborted) setFound({ options: opts, loading: false, error: null }); })
        .catch((err: unknown) => {
          if (!request.signal.aborted) setFound({ options: [], loading: false, error: err instanceof Error ? err.message : TEXT.lookup.failed });
        });
    }, debounceMs);
    // typing on: the previous search no longer matters
    return () => { clearTimeout(timer); request.abort(); };
  }, [q, search, debounceMs]);

  useEffect(() => { setMoved(null); }, [q, open]);

  // the list opens inside the form, which may have no room left below the field: scroll as far as
  // the list needs, but never the field itself out of sight
  useEffect(() => {
    const field = rootRef.current;
    const menu = menuRef.current;
    if (!field) return;
    if (!open || !menu) {
      delete field.dataset.popover;
      return;
    }
    if (hangs(field)) {
      // above the field it stays there, however short the search makes it
      if (!field.dataset.popover) placePopover(field, menu.parentElement!, menu);
      return;
    }
    let box = field.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const area = box?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const margin = parseFloat(getComputedStyle(menu).scrollMarginBottom) || 8;
    const hidden = menu.getBoundingClientRect().bottom + margin - area.bottom;
    const room = field.getBoundingClientRect().top - 8 - area.top;
    if (Math.min(hidden, room) > 0) (box ?? window).scrollBy({ top: Math.min(hidden, room) });
  }, [open, options.length]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  // the last one that was allowed has been picked: there is nothing more to choose
  useEffect(() => { if (disabled) close(); }, [disabled, close]);

  // a click anywhere else closes the list (the popover renders inline, no portal)
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);

  const pick = (o: LookupOption) => {
    if (!free(o)) return;
    onChange({ id: o.id, name: o.name });
    if (chosen === undefined) close();
    else {
      setQuery('');
      setMoved(null); // on to the first one that is left
    }
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      // on to the next one that can be picked, round the end
      const step = e.key === 'ArrowDown' ? 1 : options.length - 1;
      for (let i = 1; i <= options.length; i += 1) {
        const next = (active + i * step) % options.length;
        if (free(options[next])) {
          setMoved(next);
          break;
        }
      }
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (options[active]) pick(options[active]);
    } else if (e.key === 'Escape' && open) {
      // closes the list only — the dialog around it must not see this Escape
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close();
    }
  };

  // a failed lookup explains itself first: it is why the field cannot be filled
  const picked = !!(value.id || value.name);
  let helper: string | undefined = initial.error ?? error ?? waitsFor;
  if (!helper && !open && !initial.loading && initial.options.length === 0 && !picked) helper = none;
  helper ??= helperText;

  const selectedLabel = value.name || value.id;
  const rootClass = [
    'neuron-dropdown neuron-select',
    'neuron-dropdown--md neuron-select--md',
    'lp',
    open && 'neuron-dropdown--open neuron-select--open neuron-dropdown--focused neuron-select--focused',
    error && 'neuron-dropdown--error neuron-select--error',
    disabled && 'neuron-dropdown--disabled neuron-select--disabled',
  ].filter(Boolean).join(' ');

  let listStatus: string | null = null;
  if (status.loading) listStatus = q ? TEXT.lookup.searching(q) : TEXT.lookup.loading;
  else if (status.error) listStatus = status.error;
  else if (options.length === 0) listStatus = q ? TEXT.lookup.noMatch(q) : none;

  return (
    <div className="neuron-dropdown-group neuron-select-group lp-group" ref={rootRef} role="group" aria-label={required ? TEXT.form.mandatoryLabel(label) : label}>
      <label className="neuron-label" htmlFor={`${uid}-input`}>
        {label}
        {required && <span className="neuron-label__required"> *</span>}
      </label>
      {chosen}
      <div className={rootClass}>
        {/* the trigger is the box; the input inside it is the combobox */}
        <div
          className={`${nd('trigger')} lp-trigger`}
          onMouseDown={(e) => {
            if (e.target !== inputRef.current) e.preventDefault();
            if (disabled) return;
            setOpen(true);
            inputRef.current?.focus();
          }}
        >
          <input
            ref={inputRef}
            id={`${uid}-input`}
            className={`${nd('search-inline')} lp-input`}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-required={required || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={helper ? helperId : undefined}
            aria-activedescendant={open && options[active] ? `${uid}-opt-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            // not in a line under the field, which would move all the others when it is gone
            placeholder={initial.loading && !open ? TEXT.lookup.loading : (open && selectedLabel) || placeholder}
            value={open ? query : selectedLabel}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => onBlur?.()}
            onKeyDown={onKeyDown}
          />
          {status.loading && open && <Loader2 className="lp-spinner" size={16} aria-hidden="true" />}
          {!required && !disabled && picked && !open && (
            <button
              type="button"
              className="lp-clear"
              aria-label={TEXT.lookup.clear(label)}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => onChange({ id: '', name: '' })}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
          <svg className={`${nd('chevron')}${open ? ' neuron-dropdown__chevron--open neuron-select__chevron--open' : ''}`} width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
          </svg>
        </div>
        {open && (
          <div ref={menuRef} className={`neuron-dropdown__menu ${nd('dropdown')} lp-menu`} role="listbox" id={listId} aria-label={label}>
            {options.map((o, i) => {
              const selected = o.id === value.id;
              const taken = !free(o);
              return (
                <div
                  key={o.id}
                  id={`${uid}-opt-${i}`}
                  role="option"
                  aria-selected={selected}
                  aria-disabled={taken || undefined}
                  className={[
                    nd('option'),
                    taken && 'lp-option--taken',
                    selected && 'neuron-dropdown__option--selected neuron-select__option--selected',
                    i === active && 'neuron-dropdown__option--focused neuron-select__option--focused',
                  ].filter(Boolean).join(' ')}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => { if (!taken) setMoved(i); }}
                  onClick={() => pick(o)}
                >
                  <div className={nd('option-text')}>
                    <div className={nd('option-header')}>
                      <span className={nd('option-label')}>{o.name || o.id}</span>
                    </div>
                    <span className={nd('option-desc')}>{taken ? TEXT.form.alreadyAdded : o.detail ?? o.id}</span>
                  </div>
                </div>
              );
            })}
            {listStatus && <div className={`${nd('empty')} lp-status${status.error ? ' lp-status--error' : ''}`} role="status">{listStatus}</div>}
            {!listStatus && options.length >= pageSize && (
              <div className="lp-more" role="status">{TEXT.lookup.more(pageSize)}</div>
            )}
          </div>
        )}
      </div>
      {helper && (
        <span id={helperId} className={`neuron-helper-text${error ? ' neuron-helper-text--error' : ''}`}>{helper}</span>
      )}
    </div>
  );
}
