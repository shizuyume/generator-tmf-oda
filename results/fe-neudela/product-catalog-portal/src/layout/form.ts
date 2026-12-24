import type { FormConfig } from '../resource/types';
import { TEXT } from '../text';
import { FULL, arrangedRows, fullWidth, itemsOf, spansOf } from './arrange';
import type { ArrangedPage, ArrangedSection, FormNavigation, LayoutSection, PageLayout } from './types';

const section = ({ fields, ...s }: LayoutSection): ArrangedSection => ({
  ...s,
  fields: fields.map((f) => (typeof f === 'string' ? { field: f, spans: FULL } : { field: f.field, spans: spansOf(f.span, 'md'), ...(f.showWhen ? { showWhen: f.showWhen } : {}) })),
});

/** The form in sections; fields no section names go to a last one, "Other". */
export function arrangeForm(form: FormConfig, page: PageLayout, defaults: { mode?: 'dialog' | 'page'; navigation?: FormNavigation } = {}): ArrangedPage['form'] {
  const { mode = defaults.mode ?? 'dialog', navigation = defaults.navigation ?? 'scroll', sections, rows: placed, hidden } = page.form ?? {};
  // a dialog nobody arranged keeps the template's own field flow
  if (!sections && !placed && !hidden && mode === 'dialog') return undefined;

  const rows = placed ? arrangedRows(placed, (column) => column.sections.map(section)) : (sections ?? []).map((s) => fullWidth([section(s)]));
  const used = new Set([...itemsOf(rows).flatMap((s) => s.fields.map((f) => f.field)), ...(hidden ?? [])]);
  const rest = form.fields.filter((f) => !used.has(f.name)).map((f) => ({ field: f.name, spans: FULL }));
  if (rest.length) rows.push(fullWidth([{ key: 'other', title: rows.length ? TEXT.form.otherFields : TEXT.form.details, fields: rest }]));
  return { mode, navigation, rows };
}
