import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useController, useFieldArray, useFormState, useWatch } from 'react-hook-form';
import { AddItemButton, FormGrid, FormSection, RepeatableItem } from '../components/form/FormDialog';
import MultiChoice from '../components/form/MultiChoice';
import { TEXT } from '../text';
import { RelationControl, ValueControl } from './controls';
import type { FormControl } from './controls';
import { at, fill } from './expr';
import { FormScope } from './formScope';
import { leftAlone, listProblem, repeats, tooFew } from './rules';
import type { useLookups } from './useLookups';
import type { FieldConfig, GroupFieldConfig, ItemFieldConfig, ListLimits, LookupFn, MinItems } from './types';
import { chosenIn, hasContent, newItem, withChosen } from './values';
import type { Values } from './values';

// The fields of a form, from its config: single values and relations (controls.tsx), objects with
// their attributes, and lists of entries, or of choices.

export type Lookups = { state: ReturnType<typeof useLookups>; fns: Record<string, LookupFn> };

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
            <ValueControl control={control} field={f} name={`${path}.${f.name}`} ariaLabel={`${name} ${f.label.toLowerCase()}`} />
          </div>
        ))}
      </FormGrid>
    </div>
  );
  if (!field.collapsed) return <FormSection title={field.label} required={!!field.required} hint={field.hint} note={field.helperText}>{fields}</FormSection>;
  return (
    <details className="fm-details" open={open || !!at(errors, path)} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="fm-section__title">{field.label}</span>
        <span className="fm-hint">{field.hint}</span>
      </summary>
      {field.helperText && <p className="fm-note">{field.helperText}</p>}
      {fields}
    </details>
  );
}

// ── lists ──

type NestedList = Extract<ItemFieldConfig, { kind: 'list' }>;
type ListOf = NestedList | Extract<FieldConfig, { kind: 'repeatable' }>;
type FlatItemField = Exclude<ItemFieldConfig, { kind: 'list' | 'group' }>;

/** The relation that alone tells the entries of a list apart, if there is one. */
const distinctRelation = (uniqueBy: string[] | undefined) => (uniqueBy?.length === 1 && uniqueBy[0].endsWith('.id') ? uniqueBy[0] : null);

/**
 * The entries of a list at `name`: what react-hook-form knows of them, the list's own rules, and
 * which of them say the same as an earlier one.
 */
function useEntries(control: FormControl, name: string, limits: ListLimits & { minItems?: MinItems }) {
  const { opened, settled } = useContext(FormScope);
  const { fields: entries, append, remove } = useFieldArray({
    control,
    name,
    rules: {
      validate: {
        tooFew: (list: unknown[], values: Values) => leftAlone(opened, values, name) || (tooFew(limits.minItems, list) ?? true),
        list: (list: unknown[], values: Values) => leftAlone(opened, values, name) || (listProblem(limits, list) ?? true),
      },
    },
  });
  const { uniqueBy, minItems, maxItems } = limits;
  const values = (useWatch({ control, name, disabled: !(uniqueBy || minItems || maxItems) }) ?? []) as unknown[];
  const twice = repeats(values, uniqueBy);

  // The list's own rules run on submit / append / remove, not when an entry changes. An error found
  // there is told as it is now, and is gone once the list is in order. (Checking the list again
  // would check its entries as well, and a new one is still empty.)
  const { errors } = useFormState({ control, name });
  const found = !!(at(errors, name) as { root?: unknown } | undefined)?.root;
  const few = tooFew(minItems, values);
  const problem = few ?? listProblem(limits, values);
  useEffect(() => { if (found && !problem) settled(`${name}.root`); }, [found, name, problem, settled]);
  const error = found && problem ? { tooFew: !!few, message: problem } : undefined;

  const relation = distinctRelation(uniqueBy);
  return {
    entries,
    append,
    remove,
    error,
    full: maxItems !== undefined && entries.length >= maxItems,
    /** What is wrong with the entry at `index`, next to the others. */
    problemOf: (index: number) => (twice.has(index) ? TEXT.form.sameAs(twice.get(index)! + 1) : undefined),
    /** The records the other entries hold, where the list takes each only once. */
    heldByOthers: (index: number) => (relation
      ? new Set(values.filter((_, i) => i !== index).map((v) => String(at(v, relation) ?? '')).filter(Boolean))
      : undefined),
  };
}
type Entries = ReturnType<typeof useEntries>;

/** One field of a list item at `base` (e.g. `items.0`): any kind but an object or a nested list. */
function ItemField({
  control,
  f,
  base,
  index,
  lookups,
  list,
}: Readonly<{ control: FormControl; f: FlatItemField; base: string; index: number; lookups: Lookups; list: Entries }>) {
  const path = `${base}.${f.name}`;
  if (f.kind === 'ref') {
    const first = !!f.groupRuleOnFirst && index === 0;
    return (
      <RelationControl
        control={control}
        field={f}
        name={path}
        lookup={lookups.state.get(f.lookup)}
        search={lookups.fns[f.lookup]}
        unavailable={list.heldByOthers(index)}
        listRule={first ? { error: list.error?.tooFew ? list.error.message : undefined } : undefined}
      />
    );
  }
  return (
    <ValueControl
      control={control}
      field={f}
      name={path}
      ariaLabel={f.kind === 'value' ? fill(f.ariaLabel, index) : `${f.label} ${index + 1}`}
    />
  );
}

const itemBody = (grid: 2 | 3 | undefined, children: ReactNode) => (grid ? <FormGrid columns={grid}>{children}</FormGrid> : children);

/** Everything in one list item: its short fields side by side, then its objects, then its own lists. */
function ItemFields({
  control,
  item,
  base,
  index,
  lookups,
  list,
}: Readonly<{
  control: FormControl;
  item: { grid?: 2 | 3; fields: ItemFieldConfig[] };
  base: string;
  index: number;
  lookups: Lookups;
  list: Entries;
}>) {
  const flat = item.fields.filter((f): f is FlatItemField => f.kind !== 'list' && f.kind !== 'group');
  const groups = item.fields.filter((f): f is GroupFieldConfig => f.kind === 'group');
  const lists = item.fields.filter((f): f is NestedList => f.kind === 'list');
  return (
    <>
      {itemBody(item.grid, flat.map((f) => (
        <ItemField key={f.name} control={control} f={f} base={base} index={index} lookups={lookups} list={list} />
      )))}
      {groups.map((g) => (
        <div key={g.name} className="fm-item__group">
          <GroupField control={control} field={g} path={`${base}.${g.name}`} name={`${g.label} ${index + 1}`} />
        </div>
      ))}
      {lists.map((l) => (l.control
        ? <div key={l.name} className="fm-item__group"><ChoiceListField control={control} field={l} path={`${base}.${l.name}`} lookups={lookups} /></div>
        : <NestedListField key={l.name} control={control} field={l} base={base} lookups={lookups} />))}
    </>
  );
}

/** The button under a list; at the most entries it takes, that instead. */
function AddEntry({ list, field }: Readonly<{ list: Entries; field: { addLabel: string; maxItems?: number; item: { fields: ItemFieldConfig[] } } }>) {
  if (list.full) return <p className="fm-empty">{TEXT.form.full(field.maxItems!)}</p>;
  return <AddItemButton label={field.addLabel} onClick={() => list.append(newItem(field.item.fields))} />;
}

/** A list inside a list item (an entry's own embedded list), e.g. a characteristic's values. */
function NestedListField({
  control,
  field,
  base,
  lookups,
}: Readonly<{ control: FormControl; field: NestedList; base: string; lookups: Lookups }>) {
  const name = `${base}.${field.name}`;
  const list = useEntries(control, name, field);
  return (
    <div className="fm-sublist" role="group" aria-label={field.title}>
      <div className="fm-sublist__head">
        <span className="fm-sublist__title">{field.title}</span>
        <span className="fm-hint">{field.minItems ? TEXT.form.leastHint(field.minItems.count ?? 1) : TEXT.form.optional}</span>
      </div>
      {field.helperText && <p className="fm-note">{field.helperText}</p>}
      {list.error && <p className="fm-error">{list.error.message}</p>}
      {list.entries.length === 0 && <p className="fm-empty">{field.emptyText}</p>}
      {list.entries.map((it, j) => (
        <RepeatableItem
          key={it.id}
          index={j}
          title={fill(field.item.title, j)}
          removeLabel={fill(field.item.removeLabel, j)}
          problem={list.problemOf(j)}
          onRemove={() => list.remove(j)}
        >
          <ItemFields control={control} item={field.item} base={`${name}.${j}`} index={j} lookups={lookups} list={list} />
        </RepeatableItem>
      ))}
      <AddEntry list={list} field={field} />
    </div>
  );
}

/** The first message there is for a field, however deep: the service may have refused one entry of a list. */
function messageIn(errors: unknown): string | undefined {
  if (!errors || typeof errors !== 'object') return undefined;
  if ('message' in errors && typeof errors.message === 'string') return errors.message;
  return Object.values(errors).map(messageIn).find(Boolean);
}

/** A list whose entries are one choice each: a value of a fixed list, or a relation. Its options are picked together. */
function ChoiceListField({
  control,
  field,
  path = field.name,
  lookups,
}: Readonly<{ control: FormControl; field: ListOf; path?: string; lookups: Lookups }>) {
  const { opened, settled } = useContext(FormScope);
  const [choice] = field.item.fields;
  const relation = choice.kind === 'ref' ? choice : undefined;
  const { field: f } = useController({
    control,
    name: path,
    rules: {
      validate: (list: unknown[], values: Values) => leftAlone(opened, values, path) || (tooFew(field.minItems, list) ?? listProblem(field, list) ?? true),
    },
  });
  const { errors } = useFormState({ control, name: path });
  const entries = (f.value ?? []) as Values[];
  const chosen = chosenIn(entries, choice);

  // what a relation is called is known from wherever it was seen: the record, the first page, a search
  const names = useRef(new Map<string, string>());
  const seen = useCallback(({ id, name }: { id: string; name?: string }) => {
    if (name) names.current.set(id, name);
    return { value: id, label: names.current.get(id) ?? id };
  }, []);
  const first = relation && lookups.state.get(relation.lookup);
  const named = [...(first?.options ?? []), ...(relation ? entries.map((e) => e[choice.name] as { id: string; name: string }) : [])].map(seen);
  const lookup = relation && lookups.fns[relation.lookup];
  const search = useCallback(async (query: string, signal?: AbortSignal) => (await lookup!(query, signal)).map(seen), [lookup, seen]);

  const options = relation
    ? named.filter((o, i) => o.value && named.findIndex((x) => x.value === o.value) === i)
    : choice.kind === 'enum' ? choice.options : [];
  // a page full of records: there may be more than fit in sight
  const look = field.control === 'checkboxes' && options.length < 20 ? 'checkboxes' : 'picker';
  return (
    <MultiChoice
      label={field.kind === 'repeatable' ? field.section.title : field.title}
      look={look}
      options={options}
      value={chosen}
      onChange={(values) => {
        settled(path);
        f.onChange(withChosen(entries, choice, values, (id) => seen({ id }).label));
      }}
      onBlur={f.onBlur}
      search={relation && look === 'picker' ? search : undefined}
      loading={first?.loading}
      problem={first?.error}
      max={field.maxItems}
      placeholder={'placeholder' in choice ? choice.placeholder : undefined}
      required={!!field.minItems}
      error={messageIn(at(errors, path))}
      helperText={field.helperText}
    />
  );
}

function RepeatableField({
  control,
  field,
  lookups,
}: Readonly<{ control: FormControl; field: Extract<FieldConfig, { kind: 'repeatable' }>; lookups: Lookups }>) {
  const list = useEntries(control, field.name, field);
  const { entries, error } = list;
  // "select at least one" is shown on the first entry's picker, if there is one
  const onFirst = error?.tooFew && entries.length > 0 && field.item.fields.some((f) => f.kind === 'ref' && f.groupRuleOnFirst);

  return (
    <FormSection title={field.section.title} required={field.section.required} hint={field.section.hint} note={field.helperText}>
      {error && !onFirst && <p className="fm-error">{error.message}</p>}
      {field.emptyText && entries.length === 0 && <p className="fm-empty">{field.emptyText}</p>}
      {entries.map((it, i) => (
        <RepeatableItem
          key={it.id}
          index={i}
          title={fill(field.item.title, i)}
          removeLabel={fill(field.item.removeLabel, i)}
          {...(field.item.canRemove === 'more-than-one' ? { canRemove: entries.length > 1 } : {})}
          problem={list.problemOf(i)}
          onRemove={() => list.remove(i)}
        >
          <ItemFields control={control} item={field.item} base={`${field.name}.${i}`} index={i} lookups={lookups} list={list} />
        </RepeatableItem>
      ))}
      <AddEntry list={list} field={field} />
    </FormSection>
  );
}

/** One field of a form, whatever its kind. */
export function FormField({ control, field, lookups }: Readonly<{ control: FormControl; field: FieldConfig; lookups: Lookups }>) {
  if (field.kind === 'repeatable') {
    return field.control
      ? <ChoiceListField control={control} field={field} lookups={lookups} />
      : <RepeatableField control={control} field={field} lookups={lookups} />;
  }
  if (field.kind === 'group') return <GroupField control={control} field={field} />;
  if (field.kind === 'ref') {
    return <RelationControl control={control} field={field} name={field.name} lookup={lookups.state.get(field.lookup)} search={lookups.fns[field.lookup]} />;
  }
  return <ValueControl control={control} field={field} name={field.name} />;
}
