import { at } from '../resource/expr';
import { hasContent } from '../resource/values';
import type { ArrangedSection, Condition, Scalar } from './types';

// `showWhen` of spec/layout.yaml: what is on screen, for the values there are.

/** A box nobody ticked says no; everything else is compared as it is written. */
const same = (value: unknown, wanted: Scalar) => (typeof wanted === 'boolean' ? (value === true) === wanted : String(value ?? '').trim() === String(wanted));

export function holds({ equals, not, filled }: Condition, value: unknown): boolean {
  if (filled !== undefined) return hasContent(value) === filled;
  return equals !== undefined ? [equals].flat().some((w) => same(value, w)) : ![not!].flat().some((w) => same(value, w));
}

/** The fields that decide about others. */
export const askedAbout = (sections: ArrangedSection[]): string[] => [...new Set(sections.flatMap((s) => [s.showWhen, ...s.fields.map((f) => f.showWhen)].flatMap((c) => (c ? [c.field] : []))))];

/** The fields that are not on screen for these values. One that is hidden counts as empty for the others. */
export function hiddenFields(sections: ArrangedSection[], values: Record<string, unknown>): Set<string> {
  const conditions = new Map(sections.flatMap((s) => s.fields.map((f) => [f.field, [s.showWhen, f.showWhen].filter((c) => c !== undefined)] as const)));
  // never in a circle: tools/checkLayout.mjs
  const isHidden = (field: string): boolean => (conditions.get(field) ?? []).some((c) => !holds(c, isHidden(c.field) ? undefined : at(values, c.field)));
  return new Set([...conditions.keys()].filter(isHidden));
}
