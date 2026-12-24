import { useEffect } from 'react';
import { useWatch } from 'react-hook-form';
import type { Control, UseFormClearErrors } from 'react-hook-form';
import type { FieldConfig } from '../resource/types';
import type { Values } from '../resource/values';
import { itemsOf, only } from './arrange';
import { askedAbout, hiddenFields } from './conditions';
import type { ArrangedRow, ArrangedSection } from './types';

const NONE: ArrangedRow<ArrangedSection>[] = [];

/** The sections that still hold one of these fields, with only those. */
const holding = (rows: ArrangedRow<ArrangedSection>[], names: string[]) => only(
  rows.map((row) => ({ ...row, columns: row.columns.map((c) => ({ ...c, items: c.items.map((s) => ({ ...s, fields: s.fields.filter((f) => names.includes(f.field)) })) })) })),
  (s) => s.fields.length > 0,
);

/**
 * What of a form is on screen, for what is filled in right now. A field that goes keeps its value in
 * the form, for when it comes back; it is neither checked nor sent (useRecordForm.ts).
 */
export function useShown(control: Control<Values>, clearErrors: UseFormClearErrors<Values>, fields: FieldConfig[], rows = NONE) {
  const sections = itemsOf(rows);
  const asked = askedAbout(sections);
  const answers = useWatch({ control, name: asked }) as unknown[];
  const hidden = [...hiddenFields(sections, Object.fromEntries(asked.map((name, i) => [name, answers[i]])))];
  const gone = hidden.join();
  useEffect(() => { if (gone) clearErrors(gone.split(',')); }, [gone, clearErrors]);

  const shown = fields.filter((f) => !hidden.includes(f.name));
  return { fields: shown, rows: holding(rows, shown.map((f) => f.name)) };
}
