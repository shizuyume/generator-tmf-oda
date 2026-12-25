// How much there is to fill in decides what a form is shown in. The app (src/layout/container.ts) and the
// first layout the generator writes go by this one rule.

const LONG = new Set(['textarea', 'json']);
const isLong = (field) => LONG.has(field.kind) || !!field.fields?.some(isLong);

/** A list of entries, each with inputs of its own. One that is chosen from (`control`) is an input like any other. */
const isList = (field) => ['repeatable', 'list'].includes(field.kind) && !field.control;

/** The inputs of an object count one by one, those of a list do not: nobody knows yet how many there will be. */
function inputsOf(field) {
  if (isList(field)) return 0;
  return field.fields?.reduce((n, f) => n + inputsOf(f), 0) ?? (field.kind === 'datetime' ? 2 : 1); // a day and an hour
}

/** What `fields` fit in: a small, medium or large dialog, or a page of their own. */
export function containerFor(fields) {
  const inputs = fields.reduce((n, f) => n + inputsOf(f), 0);
  const lists = fields.filter(isList);
  if (inputs > 14 || lists.length >= 3 || lists.some((l) => l.item.fields.some(isList))) return 'page';
  if (inputs > 8 || lists.length > 0) return 'lg';
  return inputs > 4 || fields.some(isLong) ? 'md' : 'sm';
}
