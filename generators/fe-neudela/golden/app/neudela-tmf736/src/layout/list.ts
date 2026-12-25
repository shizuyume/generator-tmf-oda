import type { CollectionConfig, ColumnConfig, ListConfig } from '../resource/types';
import { valueLabels, withValueLabels } from './controls';
import type { PageLayout } from './types';

/** `items` in the order of `keys`. The names were checked by tools/checkLayout.mjs. */
export const byKeys = <T extends { key: string }>(items: T[], keys: string[]) => keys.flatMap((k) => items.find((i) => i.key === k) ?? []);

/** A table needs one column that takes the width the others leave: a text, if all have a width. */
function withFlexible<T extends ColumnConfig>(columns: T[]): T[] {
  const flexible = columns.find((c) => c.width === undefined) ?? columns.find((c) => ['primary', 'ellipsis', 'two-lines'].includes(c.render)) ?? columns[0];
  return columns.map((c) => (c === flexible ? { ...c, width: undefined } : c));
}

/** Room for a flexible column (200px, less if its text may take two lines) next to the fixed ones and `others`. */
const widthOf = (columns: ColumnConfig[], others: number) => columns.reduce((sum, c) => sum + (c.width ?? (c.render === 'two-lines' ? 160 : 200)), others);

export function arrangeList(list: ListConfig, page: PageLayout): ListConfig {
  const { columns: wanted, filters, view, pageSize, sort } = page.list ?? {};
  const optional = list.optionalColumns ?? [];
  const columns = withFlexible(wanted ? byKeys([...list.columns, ...optional], wanted) : list.columns);
  const sortKey = sort?.replace(/^-/, '');
  const sortOptions = sortKey && !list.sortOptions.some((o) => o.key === sortKey)
    ? [...list.sortOptions, ...byKeys([...list.columns, ...optional], [sortKey]).map(({ key, label }) => ({ key, label }))]
    : list.sortOptions;
  const labels = valueLabels(page.form?.controls);
  return {
    ...list,
    // "No" and the row menu take 140px
    card: { ...list.card, minTableWidth: wanted ? widthOf(columns, 140) : list.card.minTableWidth },
    rowFrom: { ...list.rowFrom, ...Object.fromEntries(columns.flatMap((c) => optional.filter((o) => o.key === c.key).map((o) => [o.key, o.from]))) },
    columns: columns.map((c) => withValueLabels(c.key === page.statusField ? { ...c, render: 'status' as const } : c, c.key, labels)),
    sortOptions,
    filterFields: filters ? byKeys(list.filterFields, filters) : list.filterFields,
    ...(view ? { view } : {}),
    ...(pageSize ? { pageSize } : {}),
    ...(sortKey ? { sort: { columnKey: sortKey, direction: sort!.startsWith('-') ? 'desc' : 'asc' } } : {}),
  };
}

/** One collection of a record page: how it opens, and the columns of its table. */
export function arrangeCollection(collection: CollectionConfig, { view, columns }: { view?: 'table' | 'cards'; columns?: string[] } = {}): CollectionConfig {
  return {
    ...collection,
    ...(view ? { defaultView: view === 'cards' ? 'card' : 'table' } : {}),
    // choosing columns is asking for the table
    ...(columns ? { defaultView: view === 'cards' ? 'card' : 'table', columns: withFlexible(byKeys([...collection.columns, ...(collection.optionalColumns ?? [])], columns)) } : {}),
  };
}
