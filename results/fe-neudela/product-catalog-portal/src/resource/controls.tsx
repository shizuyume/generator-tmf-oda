import { useContext, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { useController, useWatch } from 'react-hook-form';
import type { Control } from 'react-hook-form';
import { TriangleAlert } from 'lucide-react';
import { NeuronCheckbox, NeuronDropdown, NeuronInput, NeuronTextArea } from 'neudela';
import ChoiceGroup from '../components/form/ChoiceGroup';
import DateInput from '../components/form/DateInput';
import DateTimeInput from '../components/form/DateTimeInput';
import { OptionalMark } from '../components/form/FormDialog';
import LookupPicker from '../components/form/LookupPicker';
import type { PickedRef } from '../components/form/LookupPicker';
import Rating from '../components/form/Rating';
import TimeInput from '../components/form/TimeInput';
import { dayOf, fromDay, fromMoment, isHour } from '../components/form/moments';
import { placePopover } from '../components/popover';
import { TEXT } from '../text';
import { at } from './expr';
import { FormScope } from './formScope';
import { leftAlone, lengthOf, lowerFirst, plain, problemWith, tooLong } from './rules';
import type { ItemFieldConfig, LookupFn, NotBefore, ScalarFieldConfig } from './types';
import { useChoice } from './useChoice';
import type { LookupState } from './useLookups';
import { optionsIn, toIsoDay } from './values';
import type { Values } from './values';

// One control per kind of value, on neudela's inputs. Values live in react-hook-form; what a value
// has to be is in rules.ts.

export type FormControl = Control<Values>;

type Kind<K extends ItemFieldConfig['kind']> = Extract<ItemFieldConfig, { kind: K }>;
type ControlProps<K extends ItemFieldConfig['kind']> = Readonly<{
  control: FormControl;
  field: Kind<K>;
  /** Path of the value in the form: `name`, `validFor.startDateTime`, `taxItems.0.taxRate`. */
  name: string;
  /** Accessible name where the label alone does not tell which one it is ("Value 2"). */
  ariaLabel?: string;
}>;

const parentOf = (name: string) => name.split('.').slice(0, -1).join('.');
/** The path of the field a rule compares this one with. */
const comparedWith = (name: string, notBefore?: NotBefore) => (notBefore ? [parentOf(name), notBefore.field].filter(Boolean).join('.') : name);

/**
 * A field of the form with its rules; `beside` = the values next to it, `values` = those of the whole form.
 * One that an edit leaves as it was is not checked, unless what it is `compared` with has changed.
 */
function useField(control: FormControl, name: string, check: (value: unknown, beside: Values, values: Values) => string | null, compared = name) {
  const { opened } = useContext(FormScope);
  return useController({
    control,
    name,
    rules: {
      validate: (value: unknown, values: Values) => {
        const parent = parentOf(name);
        return leftAlone(opened, values, name, compared) || (check(value, (parent ? at(values, parent) : values) as Values, values) ?? true);
      },
    },
  });
}

/** Runs `then` when the field this one is compared with gets another value. */
function useCompared(control: FormControl, name: string, notBefore: NotBefore | undefined, then: () => void) {
  const other = useWatch({ control, name: comparedWith(name, notBefore), disabled: !notBefore });
  const known = useRef(other);
  useEffect(() => {
    if (!notBefore || known.current === other) return;
    known.current = other;
    then();
    // only when the other field changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [other]);
}

/** Is the value taken by another record? Asked once the user pauses typing, never for the value a record already had. */
function useTwin(field: Kind<'text' | 'url'>, value: unknown): string | null {
  const { opened, noun, twinOf } = useContext(FormScope);
  const [taken, setTaken] = useState(false);
  const text = plain(value);
  const wanted = !!field.unique && text !== '' && text !== plain(opened?.[field.name]);
  useEffect(() => {
    setTaken(false);
    if (!wanted) return undefined;
    const request = new AbortController();
    const timer = setTimeout(() => {
      void twinOf(field.name, text, request.signal).then((twin) => { if (!request.signal.aborted) setTaken(!!twin); });
    }, 400);
    return () => { clearTimeout(timer); request.abort(); };
  }, [wanted, text, field.name, twinOf]);
  return taken ? TEXT.twin.taken(noun, lowerFirst(field.label)) : null;
}

/** The last characters before the limit are counted down. */
function charactersLeft(maxLength: number | undefined, value: unknown): string | undefined {
  if (maxLength === undefined) return undefined;
  const left = maxLength - lengthOf(value);
  return left >= 0 && left <= Math.min(20, maxLength / 5) ? TEXT.form.charactersLeft(left) : undefined;
}

/** Something to know that does not keep the form from being saved. */
function Notice({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
  return (
    <p id={id} className="fm-notice" role="status">
      {children && <TriangleAlert size={14} aria-hidden="true" />}
      {children}
    </p>
  );
}

function TextControl({ control, field, name, ariaLabel }: ControlProps<'text' | 'url' | 'value'>) {
  const noticeId = useId();
  const { field: f, fieldState } = useField(control, name, (v, beside) => problemWith(field, v, beside));
  const unique = field.kind === 'value' ? undefined : field.unique;
  const taken = useTwin(field as Kind<'text' | 'url'>, f.value);
  const error = (fieldState.isDirty ? tooLong(field, f.value) : null) ?? fieldState.error?.message ?? (unique === 'error' ? taken : null);
  const helperText = 'helperText' in field ? field.helperText : undefined;
  const input = (
    <NeuronInput
      label={field.kind === 'value' ? field.label ?? TEXT.form.value : field.label}
      aria-label={ariaLabel ?? field.ariaLabel}
      aria-describedby={unique === 'warning' ? noticeId : undefined}
      required={!!field.required}
      aria-required={!!field.required}
      aria-invalid={!!error}
      type={field.kind === 'url' ? 'url' : undefined}
      placeholder={field.placeholder}
      value={String(f.value ?? '')}
      onChange={f.onChange}
      onBlur={f.onBlur}
      state={error ? 'error' : 'default'}
      helperText={error ?? charactersLeft(field.maxLength, f.value) ?? helperText}
      autoComplete={field.manualId && field.kind !== 'value' ? 'off' : undefined}
      spellCheck={field.manualId && field.kind !== 'value' ? false : undefined}
    />
  );
  if (unique !== 'warning') return input;
  return <div>{input}<Notice id={noticeId}>{taken}</Notice></div>;
}

function TextAreaControl({ control, field, name }: ControlProps<'textarea'>) {
  const { field: f, fieldState } = useField(control, name, (v, beside) => problemWith(field, v, beside));
  const error = (fieldState.isDirty ? tooLong(field, f.value) : null) ?? fieldState.error?.message;
  return (
    <NeuronTextArea
      label={field.label}
      labelAction={field.required ? undefined : <OptionalMark />}
      required={!!field.required}
      aria-invalid={error ? true : undefined}
      placeholder={field.placeholder}
      value={f.value}
      onChange={f.onChange}
      onBlur={f.onBlur}
      autoResize={field.autoResize}
      minRows={field.minRows}
      maxRows={field.maxRows}
      state={error ? 'error' : 'default'}
      helperText={error ?? charactersLeft(field.maxLength, f.value) ?? field.helperText}
    />
  );
}

const YES_NO = [{ value: 'true', label: TEXT.form.yes }, { value: 'false', label: TEXT.form.no }];

function BooleanControl({ control, field, name, ariaLabel }: ControlProps<'boolean'>) {
  const { field: f, fieldState } = useField(control, name, (v) => problemWith(field, v));
  if (field.control === 'yes-no') {
    return (
      <ChoiceGroup
        look="radio"
        label={field.label}
        ariaLabel={ariaLabel}
        required={!!field.required}
        options={YES_NO}
        value={String(f.value ?? '')}
        onChange={(v) => f.onChange(v === '' ? '' : v === 'true')}
        onBlur={f.onBlur}
        error={fieldState.error?.message}
        helperText={field.description}
      />
    );
  }
  return (
    <NeuronCheckbox
      label={field.label}
      description={field.description}
      checked={!!f.value}
      onChange={(checked) => f.onChange(checked)}
    />
  );
}

/** The user's day of an ISO 8601 moment; what is a day already (`dayOnly`) stays that day. */
function dayIn(value: string): string {
  if (!value || fromDay(value)) return value;
  const moment = new Date(value);
  return Number.isNaN(moment.getTime()) ? '' : dayOf(moment);
}

/** What days and hours have in common: limits, checked as soon as there is a whole one, and again when the field it is compared with changes. */
function useClock(control: FormControl, field: Kind<'date' | 'datetime' | 'time'>, name: string) {
  const { recheck } = useContext(FormScope);
  const { field: f, fieldState } = useField(control, name, (v, beside) => problemWith(field, v, beside), comparedWith(name, field.notBefore));
  useCompared(control, name, field.notBefore, () => { if (f.value) recheck(name); });
  return {
    value: String(f.value ?? ''),
    change: (value: string, whole = true) => {
      f.onChange(value);
      if (whole && (field.min || field.max || field.notBefore)) recheck(name);
    },
    shared: { onBlur: f.onBlur, placeholder: field.placeholder, required: !!field.required, error: fieldState.error?.message, helperText: field.helperText },
  };
}

function DateControl({ control, field, name, ariaLabel }: ControlProps<'date'>) {
  const { value, change, shared } = useClock(control, field, name);
  return <DateInput {...shared} label={field.label} ariaLabel={ariaLabel} value={dayIn(value)} onChange={(day) => change(field.dayOnly ? day : toIsoDay(fromDay(day)))} />;
}

function DateTimeControl({ control, field, name, ariaLabel }: ControlProps<'datetime'>) {
  const { value, change, shared } = useClock(control, field, name);
  return <DateTimeInput {...shared} label={field.label} ariaLabel={ariaLabel} value={value} onChange={(v) => change(v, !!fromMoment(v))} />;
}

function TimeControl({ control, field, name, ariaLabel }: ControlProps<'time'>) {
  const { value, change, shared } = useClock(control, field, name);
  const limit = (hour?: string) => (hour === 'now' ? undefined : hour);
  return <TimeInput {...shared} label={field.label} ariaLabel={ariaLabel} min={limit(field.min)} max={limit(field.max)} value={value} onChange={(v) => change(v, isHour(v))} />;
}

// NEUDELA GAPS: the list of NeuronDropdown always opens downwards, and the Escape that closes it reaches
// the dialog around it as well.
const dropdownKeys = {
  onClick: ({ currentTarget: box }: MouseEvent<HTMLElement>) => { requestAnimationFrame(() => placeList(box)); },
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
    const box = e.currentTarget;
    if (e.key === 'Escape' && box.querySelector('[role="listbox"]')) e.preventDefault();
    else requestAnimationFrame(() => placeList(box));
  },
};
function placeList(box: HTMLElement) {
  const list = box.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) delete box.dataset.popover;
  // the dialog of the template (`mode: dialog` without a size) scrolls to it as it always did
  else if (!box.dataset.popover && !box.closest('.fm-dialog:not(.fm-dialog--fit)')) placePopover(box, list.parentElement!, list);
}

function EnumControl({ control, field, name, ariaLabel }: ControlProps<'enum'>) {
  const { opened } = useContext(FormScope);
  const { optionsFrom: from } = field;
  /** The entry it was chosen from has gone. */
  const gone = (value: unknown, entries: unknown) => (from && value && !optionsIn(entries, from).some((o) => o.value === value) ? TEXT.form.entryGone : null);
  const { field: f, fieldState } = useField(control, name, (v, beside, values) => problemWith(field, v, beside) ?? gone(v, from && at(values, from.list)), from?.list);
  const entries = useWatch({ control, name: from?.list ?? name, disabled: !from });
  const known = from ? optionsIn(entries, from) : field.options;
  // what the record has stays a choice, also when it is none of the options
  const others = [...new Set([from ? '' : at(opened, name), f.value].map((v) => String(v ?? '')))].filter((v) => v && !known.some((o) => o.value === v));
  const options = [...known, ...others.map((v) => ({ value: v, label: v }))];
  const error = fieldState.error?.message ?? gone(f.value, entries) ?? undefined;
  if (field.control) {
    return (
      <ChoiceGroup
        look={field.control}
        label={field.label}
        ariaLabel={ariaLabel}
        required={!!field.required}
        options={options}
        value={String(f.value ?? '')}
        onChange={f.onChange}
        onBlur={f.onBlur}
        error={error}
        helperText={field.helperText}
      />
    );
  }
  return (
    <div role="group" aria-label={field.required ? TEXT.form.mandatoryLabel(ariaLabel ?? field.label) : ariaLabel ?? field.label} {...dropdownKeys}>
      <NeuronDropdown
        label={field.label}
        placeholder={field.placeholder}
        required={!!field.required}
        options={options}
        value={f.value || undefined}
        state={error ? 'error' : 'default'}
        helperText={error ?? field.helperText}
        onChange={(selected) => f.onChange(Array.isArray(selected) ? selected[0] ?? '' : selected)}
      />
    </div>
  );
}

function JsonControl({ control, field, name, ariaLabel }: ControlProps<'json'>) {
  const { field: f, fieldState } = useField(control, name, (v, beside) => problemWith(field, v, beside));
  return (
    <div className="fm-json">
      <NeuronTextArea
        label={field.label}
        labelAction={field.required ? undefined : <OptionalMark />}
        aria-label={ariaLabel ?? field.label}
        aria-invalid={!!fieldState.error}
        required={!!field.required}
        placeholder={field.placeholder}
        value={f.value}
        onChange={f.onChange}
        onBlur={f.onBlur}
        autoResize
        minRows={3}
        maxRows={10}
        spellCheck={false}
        state={fieldState.error ? 'error' : 'default'}
        helperText={fieldState.error?.message ?? field.helperText}
      />
    </div>
  );
}

function NumberControl({ control, field, name, ariaLabel }: ControlProps<'number'>) {
  const { recheck } = useContext(FormScope);
  const { field: f, fieldState } = useField(control, name, (v, beside) => problemWith(field, v, beside), comparedWith(name, field.notBefore));
  useCompared(control, name, field.notBefore, () => { if (fieldState.error) recheck(name); });
  if (field.control === 'rating') {
    return (
      <Rating
        min={field.min ?? 1}
        max={field.max ?? 5}
        label={field.label}
        ariaLabel={ariaLabel}
        required={!!field.required}
        value={String(f.value ?? '')}
        onChange={f.onChange}
        onBlur={f.onBlur}
        error={fieldState.error?.message}
        helperText={field.helperText}
      />
    );
  }
  return (
    <NeuronInput
      label={field.label}
      aria-label={ariaLabel ?? field.label}
      required={!!field.required}
      aria-required={!!field.required}
      aria-invalid={!!fieldState.error}
      type="text"
      inputMode={field.integer ? 'numeric' : 'decimal'}
      placeholder={field.placeholder}
      value={String(f.value ?? '')}
      onChange={f.onChange}
      onBlur={f.onBlur}
      state={fieldState.error ? 'error' : 'default'}
      helperText={fieldState.error?.message ?? field.helperText}
      autoComplete="off"
    />
  );
}

/** The control of any one-value field. */
export function ValueControl({ field, ...props }: ControlProps<ScalarFieldConfig['kind'] | 'value'>) {
  switch (field.kind) {
    case 'boolean': return <BooleanControl field={field} {...props} />;
    case 'date': return <DateControl field={field} {...props} />;
    case 'enum': return <EnumControl field={field} {...props} />;
    case 'textarea': return <TextAreaControl field={field} {...props} />;
    case 'json': return <JsonControl field={field} {...props} />;
    case 'number': return <NumberControl field={field} {...props} />;
    case 'datetime': return <DateTimeControl field={field} {...props} />;
    case 'time': return <TimeControl field={field} {...props} />;
    default: return <TextControl field={field} {...props} />;
  }
}

/**
 * A relation, picked from its lookup (LOV): id + name are filled in together. The picker searches
 * the owning API as the user types; its first page is shared by every picker of the form (useLookups), unless
 * what can be chosen depends on the rest of the form (useChoice).
 */
export function RelationControl({
  control,
  field,
  name,
  lookup,
  search,
  unavailable,
  listRule,
}: Readonly<{
  control: FormControl;
  field: Kind<'ref'>;
  /** Path of the { id, name } pair. */
  name: string;
  lookup: LookupState;
  search: LookupFn;
  /** Records other entries of the list hold already. */
  unavailable?: ReadonlySet<string>;
  /** "Select at least one" is a rule of the list, shown here: on its first entry. */
  listRule?: { error?: string };
}>) {
  const { field: id, fieldState } = useField(control, `${name}.id`, (_id, picked) => (
    !field.required || listRule || picked.id || picked.name ? null : field.required.message
  ));
  const { field: label } = useController({ control, name: `${name}.name` });
  const pick = (picked: PickedRef) => {
    id.onChange(picked.id);
    label.onChange(picked.name);
  };
  const choice = useChoice({ control, field, search, picked: String(id.value ?? ''), clear: () => pick({ id: '', name: '' }) });
  return (
    <LookupPicker
      label={field.label}
      placeholder={field.placeholder}
      required={!!field.required || !!listRule}
      value={{ id: String(id.value ?? ''), name: String(label.value ?? '') }}
      onChange={pick}
      onBlur={id.onBlur}
      search={choice?.search ?? search}
      initial={choice?.lookup ?? lookup}
      waitsFor={choice?.waitsFor}
      none={choice?.none}
      unavailable={unavailable}
      error={fieldState.error?.message ?? listRule?.error}
      helperText={choice?.note ?? field.helperText}
    />
  );
}
