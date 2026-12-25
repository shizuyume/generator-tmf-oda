import type { FormConfig } from '../resource/types';
import { TEXT } from '../text';
import { FULL, arrangedRows, fullWidth, itemsOf, spansOf } from './arrange';
import type { AppLayout, ArrangedForm, ArrangedSection, LayoutSection, PageLayout } from './types';

const section = ({ fields, ...s }: LayoutSection): ArrangedSection => ({
  ...s,
  fields: fields.map((f) => (typeof f === 'string' ? { field: f, spans: FULL } : { field: f.field, spans: spansOf(f.span, 'md'), ...(f.showWhen ? { showWhen: f.showWhen } : {}) })),
});

/** What the layout says about a form: what it is shown in, and its sections; fields no section names go to a last one, "Other". */
export function arrangeForm(form: FormConfig, page: PageLayout, defaults: NonNullable<AppLayout['defaults']>['form'] = {}): ArrangedForm | undefined {
  const { mode = defaults.mode ?? 'auto', navigation = defaults.navigation ?? 'scroll', sections, rows: placed, hidden = [] } = page.form ?? {};
  // `mode: dialog` alone asks for the dialog of the template, with its own field flow
  const size = page.form?.size ?? defaults.size ?? (mode === 'dialog' ? undefined : 'auto');
  const template = mode === 'dialog' && !size;
  const arranged = !!(sections || placed);
  if (template && !arranged && hidden.length === 0) return undefined;
  if (!template && !arranged) return { mode, size, navigation, hidden };

  const rows = placed ? arrangedRows(placed, (column) => column.sections.map(section)) : (sections ?? []).map((s) => fullWidth([section(s)]));
  const used = new Set([...itemsOf(rows).flatMap((s) => s.fields.map((f) => f.field)), ...hidden]);
  const rest = form.fields.filter((f) => !used.has(f.name)).map((f) => ({ field: f.name, spans: FULL }));
  if (rest.length) rows.push(fullWidth([{ key: 'other', title: rows.length ? TEXT.form.otherFields : TEXT.form.details, fields: rest }]));
  return { mode, size, navigation, rows, hidden };
}
