import { useRef } from 'react';
import { containerFor } from '../../tools/formSize.mjs';
import type { DialogSize } from '../components/form/FormDialog';
import type { FieldConfig } from '../resource/types';
import { TEXT } from '../text';
import { FULL, fullWidth } from './arrange';
import type { ArrangedForm, ArrangedRow, ArrangedSection, Spans } from './types';

// What a form is shown in, by how much there is to fill in: a dialog of the size that fits it, or a page of
// its own (tools/formSize.mjs). And how a form that nobody arranged arranges itself in there.

export type Container = DialogSize | 'page';

const SIZES: DialogSize[] = ['sm', 'md', 'lg'];

/** `before` = what an open form is shown in: a page stays one, a dialog only becomes larger. */
export function containerOf({ mode, size, navigation }: ArrangedForm, fields: FieldConfig[], before?: Container): Container | undefined {
  if (mode === 'page' || before === 'page') return 'page';
  const fitting = containerFor(fields);
  // steps need the bar of a page, with Back and Next
  if (mode === 'auto' && !before && (fitting === 'page' || navigation === 'steps')) return 'page';
  if (size !== 'auto') return size;
  const needed = fitting === 'page' ? 'lg' : fitting;
  return before && SIZES.indexOf(before) > SIZES.indexOf(needed) ? before : needed;
}

/** What the form is shown in while it is open; undefined = the dialog of the template. `fields` = those on screen now. */
export function useContainer(form: ArrangedForm | undefined, fields: FieldConfig[], open: boolean): Container | undefined {
  const shown = useRef<Container>(undefined);
  shown.current = form && open ? containerOf(form, fields, shown.current) : undefined;
  return shown.current;
}

// ── a form that arranges itself ──

const SHORT = new Set<FieldConfig['kind']>(['text', 'url', 'enum', 'date', 'datetime', 'time', 'number', 'ref', 'boolean']);
/** One column in a small dialog, two in a medium one, three where there is room for them. */
const SHARED: Spans = { base: 12, md: 6, lg: 4 };

/** Short inputs share a row; options with a line of their own, long texts, objects and lists take a whole one. */
const isShort = (f: FieldConfig) => SHORT.has(f.kind) && !(f.kind === 'enum' && f.control === 'radio-cards');

function flow(fields: FieldConfig[], columns: Spans = SHARED): ArrangedSection['fields'] {
  // a short one with nothing short beside it has the row to itself
  const alone = (i: number) => ![fields[i - 1], fields[i + 1]].some((f) => f && isShort(f));
  return fields.map((f, i) => ({ field: f.name, spans: isShort(f) && !alone(i) ? columns : FULL }));
}

const nameOf = (f: FieldConfig) => (f.kind === 'repeatable' ? f.section.title : f.label);
/** An object of a few inputs, or a list of one relation: two of them fit next to each other. */
const isSmall = (f: FieldConfig) => (f.kind === 'group' ? f.fields.length <= 2 : f.kind === 'repeatable' && f.item.fields.length === 1);
const HALF: Spans = { base: 12, md: 12, lg: 6 };

/** Sections of a page: what is general first, then every object and every list on its own. */
function pageRows(fields: FieldConfig[]): ArrangedRow<ArrangedSection>[] {
  const hasOwn = (f: FieldConfig) => f.kind === 'group' || (f.kind === 'repeatable' && !f.control);
  const general = fields.filter((f) => !hasOwn(f));
  const rows: ArrangedRow<ArrangedSection>[] = general.length ? [fullWidth([{ key: 'general', title: TEXT.form.general, fields: flow(general) }])] : [];
  const own = fields.filter(hasOwn);
  const section = (f: FieldConfig): ArrangedSection => ({ key: f.name, title: nameOf(f), own: true, fields: [{ field: f.name, spans: FULL }] });
  for (let i = 0; i < own.length; i += 1) {
    const next = own[i + 1];
    if (next && isSmall(own[i]) && isSmall(next)) {
      rows.push({ columns: [own[i], next].map((f) => ({ spans: HALF, items: [section(f)] })) });
      i += 1;
    } else rows.push(fullWidth([section(own[i])]));
  }
  return rows;
}

/** The form as it arranges itself in what it is shown in. */
export const selfArranged = (fields: FieldConfig[], container: Container): ArrangedRow<ArrangedSection>[] => (container === 'page'
  ? pageRows(fields)
  : [fullWidth([{ key: 'fields', fields: flow(fields, container === 'sm' ? FULL : SHARED) }])]);
