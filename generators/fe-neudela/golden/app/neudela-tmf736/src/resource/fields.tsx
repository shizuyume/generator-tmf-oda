import { useState } from 'react';
import type { ReactNode } from 'react';
import { Controller, useFieldArray, useFormState, useWatch } from 'react-hook-form';
import type { Control } from 'react-hook-form';
import { NeuronCheckbox, NeuronDatePicker, NeuronDropdown, NeuronInput, NeuronTextArea } from 'neudela';
import { AddItemButton, FormGrid, FormSection, OptionalMark, RepeatableItem } from '../components/form/FormDialog';
import LookupPicker from '../components/form/LookupPicker';
import { at, fill } from './expr';
import type { useLookups, LookupState } from './useLookups';
import type { FieldConfig, GroupFieldConfig, ItemFieldConfig, LookupFn, RefFieldConfig, ScalarFieldConfig } from './types';
import { emptyItem, hasContent, isFilled } from './values';
import type { Values } from './values';

// The fields of a form, one component per kind in its config: a text, a date, a relation, an
// object with its attributes, a list of entries. Values live in react-hook-form.

export type FormControl = Control<Values>;
export type Lookups = { state: ReturnType<typeof useLookups>; fns: Record<string, LookupFn> };

// ─── Relation picker (LOV) — select a reference, id + name filled together ────
// LookupPicker searches the owning API as the user types (NeuronDropdown only filters the
// options it was given); the first page is shared by every picker of the form (useLookups).

function RefPickerField({
  control,
  path,
  label,
  placeholder,
  requiredMessage,
  lookup,
  search,
  onPicked,
  extraError,
  markRequired,
}: Readonly<{
  control: FormControl;
  /** Form path of the {id, name} pair. */
  path: string;
  label: string;
  placeholder: string;
  /** Present = required, with this message. */
  requiredMessage?: string;
  lookup: LookupState;
  search: LookupFn;
  onPicked?: () => void;
  /** An error owned by the parent (e.g. the group-level "select at least one"). */
  extraError?: string;
  /** Show as required while the rule lives elsewhere (the group-level rule). */
  markRequired?: boolean;
}>) {
  const required = !!requiredMessage || !!markRequired;
  return (
    <Controller
      control={control}
      name={`${path}.id`}
      rules={requiredMessage ? { validate: (_id, values) => isFilled(values, `${path}.id`) || requiredMessage } : undefined}
      render={({ field: idField, fieldState }) => (
        <Controller
          control={control}
          name={`${path}.name`}
          render={({ field: nameField }) => (
            <LookupPicker
              label={label}
              placeholder={placeholder}
              required={required}
              value={{ id: String(idField.value ?? ''), name: String(nameField.value ?? '') }}
              onChange={(picked) => {
                idField.onChange(picked.id);
                nameField.onChange(picked.name);
                onPicked?.();
              }}
              onBlur={idField.onBlur}
              search={search}
              initial={lookup}
              error={fieldState.error?.message ?? extraError}
            />
          )}
        />
      )}
    />
  );
}

/** A ref field anywhere in the form (top level, group-free) at `path`. */
function RefField({ control, field, path, lookups }: Readonly<{ control: FormControl; field: RefFieldConfig; path: string; lookups: Lookups }>) {
  return (
    <RefPickerField
      control={control}
      path={path}
      label={field.label}
      placeholder={field.placeholder}
      requiredMessage={field.required?.message}
      lookup={lookups.state.get(field.lookup)}
      search={lookups.fns[field.lookup]}
    />
  );
}

function ValueField({
  control,
  name,
  label,
  ariaLabel,
  placeholder,
  message,
}: Readonly<{ control: FormControl; name: string; label: string; ariaLabel: string; placeholder: string; message: string }>) {
  return (
    <Controller
      control={control}
      name={name}
      rules={{ validate: (v) => String(v ?? '').trim() !== '' || message }}
      render={({ field, fieldState }) => (
        <NeuronInput
          label={label}
          aria-label={ariaLabel}
          required
          aria-required
          aria-invalid={!!fieldState.error}
          placeholder={placeholder}
          value={String(field.value ?? '')}
          onChange={field.onChange}
          onBlur={field.onBlur}
          state={fieldState.error ? 'error' : 'default'}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** ISO 8601 (start of the local day) ⇄ the picker's Date. */
const toIsoDay = (d: Date | null) => (d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString() : '');
const fromIso = (v: unknown) => {
  const d = typeof v === 'string' && v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

const requiredRule = (rule?: { message: string }) => (rule
  ? { validate: (v: unknown) => String(v ?? '').trim() !== '' || rule.message }
  : undefined);

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

function numberError(field: Extract<ScalarFieldConfig, { kind: 'number' }>, raw: unknown): string | true {
  const v = String(raw ?? '').trim();
  if (v === '') return field.required ? field.required.message : true;
  if (!NUMBER.test(v)) return 'Enter a number.';
  if (field.integer && !Number.isInteger(Number(v))) return 'Enter a whole number.';
  return true;
}

function jsonError(field: Extract<ScalarFieldConfig, { kind: 'json' }>, raw: unknown): string | true {
  const v = String(raw ?? '').trim();
  if (v === '') return field.required ? field.required.message : true;
  let parsed: unknown;
  try {
    parsed = JSON.parse(v);
  } catch {
    return field.jsonType === 'array' ? 'Enter valid JSON: a list, e.g. ["a", "b"].' : 'Enter valid JSON: an object, e.g. { "key": "value" }.';
  }
  const isArray = Array.isArray(parsed);
  if (field.jsonType === 'array' && !isArray) return 'Enter a JSON list, e.g. ["a", "b"].';
  if (field.jsonType === 'object' && (isArray || parsed === null || typeof parsed !== 'object')) return 'Enter a JSON object, e.g. { "key": "value" }.';
  return true;
}

/** A one-value control at form path `name` (top level, inside a group or inside a list item). */
function ScalarField({ control, field, name, ariaLabel }: Readonly<{ control: FormControl; field: ScalarFieldConfig; name: string; ariaLabel?: string }>) {
  if (field.kind === 'boolean') {
    return (
      <Controller
        control={control}
        name={name}
        render={({ field: f }) => (
          <NeuronCheckbox
            label={field.label}
            description={field.description}
            checked={!!f.value}
            onChange={(checked) => f.onChange(checked)}
          />
        )}
      />
    );
  }
  if (field.kind === 'date') {
    return (
      <Controller
        control={control}
        name={name}
        rules={requiredRule(field.required)}
        render={({ field: f, fieldState }) => (
          // NEUDELA GAP: NeuronDatePicker has no required / aria props — the group names the field
          <div
            role="group"
            aria-label={field.required ? `${ariaLabel ?? field.label} (required)` : ariaLabel ?? field.label}
            className={field.required ? 'fm-date fm-date--required' : 'fm-date'}
          >
            <NeuronDatePicker
              mode="single"
              trigger="popover"
              size="md"
              placement="auto"
              showTodayButton
              label={field.label}
              placeholder={field.placeholder}
              value={fromIso(f.value)}
              onChange={(d) => { f.onChange(toIsoDay(d)); f.onBlur(); }}
              error={!!fieldState.error}
              errorMessage={fieldState.error?.message}
              helperText={field.helperText}
            />
          </div>
        )}
      />
    );
  }
  if (field.kind === 'enum') {
    return (
      <Controller
        control={control}
        name={name}
        rules={requiredRule(field.required)}
        render={({ field: f, fieldState }) => (
          <div role="group" aria-label={field.required ? `${ariaLabel ?? field.label} (required)` : ariaLabel ?? field.label}>
            <NeuronDropdown
              label={field.label}
              placeholder={field.placeholder}
              required={!!field.required}
              options={field.options}
              value={f.value || undefined}
              state={fieldState.error ? 'error' : 'default'}
              helperText={fieldState.error?.message ?? field.helperText}
              onChange={(selected) => f.onChange(Array.isArray(selected) ? selected[0] ?? '' : selected)}
            />
          </div>
        )}
      />
    );
  }
  if (field.kind === 'textarea') {
    return (
      <Controller
        control={control}
        name={name}
        render={({ field: f }) => (
          <NeuronTextArea
            label={field.label}
            labelAction={<OptionalMark />}
            placeholder={field.placeholder}
            value={f.value}
            onChange={f.onChange}
            onBlur={f.onBlur}
            autoResize={field.autoResize}
            minRows={field.minRows}
            maxRows={field.maxRows}
            helperText={field.helperText}
          />
        )}
      />
    );
  }
  if (field.kind === 'json') {
    return (
      <Controller
        control={control}
        name={name}
        rules={{ validate: (v) => jsonError(field, v) }}
        render={({ field: f, fieldState }) => (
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
        )}
      />
    );
  }
  if (field.kind === 'number') {
    return (
      <Controller
        control={control}
        name={name}
        rules={{ validate: (v) => numberError(field, v) }}
        render={({ field: f, fieldState }) => (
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
        )}
      />
    );
  }
  const validate = (v: string) => {
    const value = String(v ?? '').trim();
    if (field.required && value === '') return field.required.message;
    if (field.pattern && value !== '' && !isHttpUrl(value)) return field.pattern.message;
    return true;
  };
  return (
    <Controller
      control={control}
      name={name}
      rules={{ validate }}
      render={({ field: f, fieldState }) => (
        <NeuronInput
          label={field.label}
          aria-label={ariaLabel ?? field.ariaLabel}
          required={!!field.required}
          aria-required={!!field.required}
          aria-invalid={!!fieldState.error}
          type={field.kind === 'url' ? 'url' : undefined}
          placeholder={field.placeholder}
          value={f.value}
          onChange={f.onChange}
          onBlur={f.onBlur}
          state={fieldState.error ? 'error' : 'default'}
          helperText={fieldState.error?.message ?? field.helperText}
          autoComplete={field.manualId ? 'off' : undefined}
          spellCheck={field.manualId ? false : undefined}
        />
      )}
    />
  );
}

/** One object (TimePeriod, Money, TestCaseDefinition…): its attributes under one heading. A large optional one starts closed. */
function GroupField({
  control,
  field,
  path = field.name,
  name = field.label,
}: Readonly<{
  control: FormControl;
  field: GroupFieldConfig;
  path?: string;
  /** Accessible name; within a list item it says which one ("Duration 2"). */
  name?: string;
}>) {
  const value = useWatch({ control, name: path });
  const { errors } = useFormState({ control, name: path });
  const [open, setOpen] = useState(() => hasContent(value));
  const large = field.fields.length > 6;
  const fields = (
    <div role="group" aria-label={name}>
      <FormGrid columns={large || field.fields.length < 3 ? 2 : 3}>
        {field.fields.map((f) => (
          <div key={f.name} className={f.kind === 'json' || f.kind === 'textarea' ? 'fm-wide' : undefined}>
            <ScalarField control={control} field={f} name={`${path}.${f.name}`} ariaLabel={`${name} ${f.label.toLowerCase()}`} />
          </div>
        ))}
      </FormGrid>
    </div>
  );
  if (!field.collapsed) return <FormSection title={field.label} required={!!field.required} hint={field.hint}>{fields}</FormSection>;
  return (
    <details className="fm-details" open={open || !!at(errors, path)} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="fm-section__title">{field.label}</span>
        <span className="fm-hint">{field.hint}</span>
      </summary>
      {fields}
    </details>
  );
}

type NestedList = Extract<ItemFieldConfig, { kind: 'list' }>;
type FlatItemField = Exclude<ItemFieldConfig, { kind: 'list' | 'group' }>;
/** The list-level rule shown on the first item's ref ("select at least one"). */
type FirstItemRule = { error?: string; revalidate: () => void };

/** One field of a list item at `base` (e.g. `items.0`): any kind but an object or a nested list. */
function ItemField({
  control,
  f,
  base,
  index,
  lookups,
  firstItemRule,
}: Readonly<{ control: FormControl; f: FlatItemField; base: string; index: number; lookups: Lookups; firstItemRule?: FirstItemRule }>) {
  const path = `${base}.${f.name}`;
  if (f.kind === 'value') {
    return (
      <ValueField
        control={control}
        name={path}
        label={f.label ?? 'Value'}
        ariaLabel={fill(f.ariaLabel, index)}
        placeholder={f.placeholder}
        message={f.required.message}
      />
    );
  }
  if (f.kind === 'ref') {
    const first = !!f.groupRuleOnFirst && index === 0;
    return (
      <RefPickerField
        control={control}
        path={path}
        label={f.label}
        placeholder={f.placeholder}
        requiredMessage={first ? undefined : f.required?.message}
        extraError={first ? firstItemRule?.error : undefined}
        markRequired={first}
        lookup={lookups.state.get(f.lookup)}
        search={lookups.fns[f.lookup]}
        // array-level rules only re-run on submit / append / remove, not on a nested change
        onPicked={f.groupRuleOnFirst ? () => { if (firstItemRule?.error) firstItemRule.revalidate(); } : undefined}
      />
    );
  }
  return <ScalarField control={control} field={f} name={path} ariaLabel={`${f.label} ${index + 1}`} />;
}

const itemBody = (grid: 2 | 3 | undefined, children: ReactNode) => (grid ? <FormGrid columns={grid}>{children}</FormGrid> : children);

/** Everything in one list item: its short fields side by side, then its objects, then its own lists. */
function ItemFields({
  control,
  item,
  base,
  index,
  lookups,
  firstItemRule,
}: Readonly<{
  control: FormControl;
  item: { grid?: 2 | 3; fields: ItemFieldConfig[] };
  base: string;
  index: number;
  lookups: Lookups;
  firstItemRule?: FirstItemRule;
}>) {
  const flat = item.fields.filter((f): f is FlatItemField => f.kind !== 'list' && f.kind !== 'group');
  const groups = item.fields.filter((f): f is GroupFieldConfig => f.kind === 'group');
  const lists = item.fields.filter((f): f is NestedList => f.kind === 'list');
  return (
    <>
      {itemBody(item.grid, flat.map((f) => (
        <ItemField key={f.name} control={control} f={f} base={base} index={index} lookups={lookups} firstItemRule={firstItemRule} />
      )))}
      {groups.map((g) => (
        <div key={g.name} className="fm-item__group">
          <GroupField control={control} field={g} path={`${base}.${g.name}`} name={`${g.label} ${index + 1}`} />
        </div>
      ))}
      {lists.map((l) => <NestedListField key={l.name} control={control} field={l} base={base} lookups={lookups} />)}
    </>
  );
}

/** A list inside a list item (an entry's own embedded list), e.g. a characteristic's values. */
function NestedListField({
  control,
  field,
  base,
  lookups,
}: Readonly<{ control: FormControl; field: NestedList; base: string; lookups: Lookups }>) {
  const name = `${base}.${field.name}`;
  const { fields: items, append, remove } = useFieldArray({ control, name });
  return (
    <div className="fm-sublist" role="group" aria-label={field.title}>
      <div className="fm-sublist__head">
        <span className="fm-sublist__title">{field.title}</span>
        <span className="fm-hint">Optional</span>
      </div>
      {items.length === 0 && <p className="fm-empty">{field.emptyText}</p>}
      {items.map((it, j) => (
        <RepeatableItem
          key={it.id}
          index={j}
          title={fill(field.item.title, j)}
          removeLabel={fill(field.item.removeLabel, j)}
          onRemove={() => remove(j)}
        >
          <ItemFields control={control} item={field.item} base={`${name}.${j}`} index={j} lookups={lookups} />
        </RepeatableItem>
      ))}
      <AddItemButton label={field.addLabel} onClick={() => append(emptyItem(field.item.fields))} />
    </div>
  );
}

function RepeatableField({
  control,
  field,
  lookups,
  rootError,
  revalidate,
}: Readonly<{
  control: FormControl;
  field: Extract<FieldConfig, { kind: 'repeatable' }>;
  lookups: Lookups;
  rootError?: string;
  revalidate: () => void;
}>) {
  const { minItems } = field;
  const filled = (item: unknown) => [minItems!.path].flat().some((p) => isFilled(item, p));
  const { fields: items, append, remove } = useFieldArray({
    control,
    name: field.name,
    rules: minItems ? { validate: (list: unknown[]) => list.some(filled) || minItems.message } : undefined,
  });
  const onFirstItem = items.length > 0 && field.item.fields.some((f) => f.kind === 'ref' && f.groupRuleOnFirst);

  return (
    <FormSection title={field.section.title} required={field.section.required} hint={field.section.hint}>
      {rootError && !onFirstItem && <p className="fm-error">{rootError}</p>}
      {field.emptyText && items.length === 0 && <p className="fm-empty">{field.emptyText}</p>}
      {items.map((it, i) => (
        <RepeatableItem
          key={it.id}
          index={i}
          title={fill(field.item.title, i)}
          removeLabel={fill(field.item.removeLabel, i)}
          {...(field.item.canRemove === 'more-than-one' ? { canRemove: items.length > 1 } : {})}
          onRemove={() => remove(i)}
        >
          <ItemFields
            control={control}
            item={field.item}
            base={`${field.name}.${i}`}
            index={i}
            lookups={lookups}
            firstItemRule={{ error: rootError, revalidate }}
          />
        </RepeatableItem>
      ))}
      <AddItemButton label={field.addLabel} onClick={() => append(emptyItem(field.item.fields))} />
    </FormSection>
  );
}

/** One field of a form, whatever its kind. */
export function FormField({
  control,
  field,
  lookups,
  revalidate,
}: Readonly<{ control: FormControl; field: FieldConfig; lookups: Lookups; revalidate: (name: string) => void }>) {
  const { errors } = useFormState({ control, name: field.name });
  if (field.kind === 'repeatable') {
    return (
      <RepeatableField
        control={control}
        field={field}
        lookups={lookups}
        rootError={(errors[field.name] as { root?: { message?: string } } | undefined)?.root?.message}
        revalidate={() => revalidate(field.name)}
      />
    );
  }
  if (field.kind === 'group') return <GroupField control={control} field={field} />;
  if (field.kind === 'ref') return <RefField control={control} field={field} path={field.name} lookups={lookups} />;
  return <ScalarField control={control} field={field} name={field.name} />;
}
