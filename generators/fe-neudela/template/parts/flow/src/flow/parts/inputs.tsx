import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { LOCALE } from '../../components/list-table/format';
import { SCREEN } from '../words';

// Plain fields: an amount, a number, how long.

const SIGNS = new Intl.NumberFormat(LOCALE).formatToParts(12345.6);
const [GROUP, POINT] = [SIGNS.find((p) => p.type === 'group')?.value ?? '.', SIGNS.find((p) => p.type === 'decimal')?.value ?? ','];
const NUMBER = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 6 });

/** `10.000.000` → 10000000; undefined for nothing. */
function read(text: string): number | undefined {
  const plain = text.split(GROUP).join('').replace(POINT, '.').replace(/[^\d.-]/g, '');
  return plain === '' || plain === '-' || Number.isNaN(Number(plain)) ? undefined : Number(plain);
}
/** With the signs between thousands, while somebody still types. */
function written(text: string): string {
  const [whole, ...rest] = text.split(POINT);
  const digits = whole.replace(/[^\d]/g, '');
  const sign = text.trim().startsWith('-') ? '-' : '';
  const part = rest.length ? `${POINT}${rest.join('').replace(/[^\d]/g, '').slice(0, 6)}` : '';
  return `${sign}${digits ? NUMBER.format(Number(digits.slice(0, 15))) : ''}${part}`;
}

/** A number, written with signs between the thousands. `before` = its currency, `after` = its unit. */
export function NumberInput({ label, value, onChange, before, after, whole, min, disabled, empty, onEnter, first }: Readonly<{ label: string; value: number | undefined; onChange: (value: number | undefined) => void; before?: string; after?: ReactNode; whole?: boolean; min?: number; disabled?: boolean; /** It has to be filled in. */ empty?: boolean; onEnter?: () => void; first?: boolean }>) {
  const [text, setText] = useState(value === undefined ? '' : NUMBER.format(value));
  const box = useRef<HTMLInputElement>(null);
  /** How many digits are after the cursor: it stays between the same ones. */
  const after0 = useRef<number | null>(null);
  useEffect(() => { setText((now) => (read(now) === value ? now : value === undefined ? '' : NUMBER.format(value))); }, [value]);
  useLayoutEffect(() => {
    if (after0.current === null || !box.current) return;
    let left = after0.current;
    let at = text.length;
    while (at > 0 && left > 0) { at -= 1; if (/\d/.test(text[at])) left -= 1; }
    box.current.setSelectionRange(at, at);
    after0.current = null;
  }, [text]);
  return (
    <span className={`fw-input${empty && value === undefined ? ' is-empty' : ''}`}>
      {before && <span>{before}</span>}
      <input
        ref={box}
        inputMode={whole ? 'numeric' : 'decimal'}
        aria-label={label}
        value={text}
        disabled={disabled}
        data-first={first || undefined}
        onChange={(e) => {
          after0.current = e.target.value.slice(e.target.selectionStart ?? 0).replace(/[^\d]/g, '').length;
          const next = written(whole ? e.target.value.split(POINT)[0] : e.target.value);
          setText(next);
          const n = read(next);
          onChange(n === undefined || min === undefined ? n : Math.max(min, n));
        }}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
      />
      {after}
    </span>
  );
}

const UNITS = ['m', 'h', 'd', 'w'] as const;
/** How long: `1d`, `4h`. */
export function SpanInput({ label, value, onChange, disabled, empty }: Readonly<{ label: string; value: string | undefined; onChange: (value: string) => void; disabled?: boolean; empty?: boolean }>) {
  const [, n = '', unit = 'd'] = /^(\d*)([mhdw])$/.exec(value ?? '') ?? [];
  return (
    <span className="fw-two">
      <NumberInput label={label} whole min={1} value={n === '' ? undefined : Number(n)} disabled={disabled} empty={empty} onChange={(next) => { if (next !== undefined) onChange(`${Math.min(next, 99999)}${unit}`); }} />
      <span className="fw-input"><select aria-label={`${label}: ${SCREEN.step.units.d}`} value={unit} disabled={disabled} onChange={(e) => onChange(`${n || 1}${e.target.value}`)}>{UNITS.map((u) => <option key={u} value={u}>{SCREEN.step.units[u]}</option>)}</select></span>
    </span>
  );
}

/** One line of text; it grows when there is more. */
export function TextInput({ label, value, onChange, placeholder, disabled, empty, rows, onEnter, first }: Readonly<{ label: string; value: string | undefined; onChange: (value: string) => void; placeholder?: string; disabled?: boolean; empty?: boolean; rows?: number; onEnter?: () => void; first?: boolean }>) {
  const shared = { 'aria-label': label, value: value ?? '', placeholder, disabled, 'data-first': first || undefined };
  return (
    <span className={`fw-input${empty && !value?.trim() ? ' is-empty' : ''}`}>
      {rows ? <textarea {...shared} rows={rows} onChange={(e) => onChange(e.target.value)} />
        : <input {...shared} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />}
    </span>
  );
}

/** One out of a list that is always the same. */
export function Select<T extends string>({ label, value, options, onChange, disabled, empty, placeholder }: Readonly<{ label: string; value: T | undefined; options: { value: T; title: string }[] | { group: string; all: { value: T; title: string }[] }[]; onChange: (value: T) => void; disabled?: boolean; empty?: boolean; /** What is said while nothing is chosen. */ placeholder?: string }>) {
  const one = (o: { value: T; title: string }) => <option key={o.value} value={o.value}>{o.title}</option>;
  return (
    <span className={`fw-input${empty && !value ? ' is-empty' : ''}`}>
      <select aria-label={label} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {!value && <option value="" disabled hidden>{placeholder ?? ''}</option>}
        {options.map((o) => ('group' in o ? <optgroup key={o.group} label={o.group}>{o.all.map(one)}</optgroup> : one(o)))}
      </select>
    </span>
  );
}
