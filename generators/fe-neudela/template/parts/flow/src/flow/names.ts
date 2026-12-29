import { read } from './rules.mjs';
import type { Resource } from './types';

/** What a record is called, by the fields its resource names. */
export function nameOf(record: Record<string, any>, resource: Resource): string {
  const all = [resource.nameField].flat().filter((f): f is string => !!f);
  const words = all.map((f) => { const v = read(record, resource.fields[f]?.at ?? f); return typeof v === 'object' && v ? v.name ?? v.id : v; }).filter(Boolean);
  return words.length ? words.join(', ') : String(record.name ?? record.id);
}
