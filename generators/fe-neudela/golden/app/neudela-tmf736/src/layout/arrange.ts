import type { ArrangedColumn, ArrangedRow, DetailTemplate, Size, Span, Spans } from './types';

// Rows and columns of spec/layout.yaml, ready to be drawn (Rows.tsx). The template's own page is a
// row as well, so everything a page shows goes the same way.

/**
 * A width for every size. A size that is not given takes the one below it; `from` = where a single
 * number starts to count, below it takes the whole width: a column needs a wide page, a field does not.
 */
export function spansOf(span: Span | undefined, from: Exclude<Size, 'base'>): Spans {
  const given: Partial<Spans> = typeof span === 'number' ? { [from]: span } : span ?? {};
  const base = given.base ?? 12;
  const md = given.md ?? base;
  return { base, md, lg: given.lg ?? md };
}

export const FULL: Spans = { base: 12, md: 12, lg: 12 };

/** One column across the page. */
export const fullWidth = <T>(items: T[]): ArrangedRow<T> => ({ columns: [{ spans: FULL, items }] });

/** The rows of the YAML, with the items of each column as `arrange` makes them. */
export const arrangedRows = <C extends { span?: Span; sticky?: boolean }, T>(rows: C[][], arrange: (column: C, spans: Spans) => T[]): ArrangedRow<T>[] => rows.map((columns) => ({
  columns: columns.map((c): ArrangedColumn<T> => {
    const spans = spansOf(c.span, 'lg');
    return { spans, ...(c.sticky ? { sticky: true } : {}), items: arrange(c, spans) };
  }),
}));

/** The two columns of the template. */
export const templateRow = <T>(template: DetailTemplate, main: T[], aside: T[]): ArrangedRow<T> => ({ template, columns: [{ area: 'main', items: main }, { area: 'aside', items: aside }] });

/**
 * The rows with only the items `keep` lets through; what is left empty is gone. The others keep their
 * keys, so that nothing in them starts anew (a field that has the focus does not lose it).
 */
export const only = <T>(rows: ArrangedRow<T>[], keep: (item: T) => boolean): ArrangedRow<T>[] => rows
  .map((row, i) => ({ ...row, key: row.key ?? i, columns: row.columns.map((c, j) => ({ ...c, key: c.key ?? j, items: c.items.filter(keep) })).filter((c) => c.items.length > 0) }))
  .filter((row) => row.columns.length > 0);

/** Everything in the rows, in reading order. */
export const itemsOf = <T>(rows: ArrangedRow<T>[]): T[] => rows.flatMap((row) => row.columns.flatMap((c) => c.items));
