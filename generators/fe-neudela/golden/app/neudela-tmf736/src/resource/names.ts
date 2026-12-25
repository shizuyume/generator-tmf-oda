import type { Scalar } from '../layout/types';
import { capital } from '../text';
import { at, text } from './expr';
import type { ResourceConfig } from './types';

// What the page of a resource calls an attribute and its values: for a filter that came with an
// address, which only has the attribute and the value itself.

/** What a record is called: by its name, by what stands in for one, by its id where the page shows ids, else by what it is. */
export function recordName({ detail, list }: ResourceConfig, record: Record<string, any>): string {
  const { title, titleFrom, recordId } = detail?.header ?? { title: list.card.rowLabel };
  return (titleFrom && text(titleFrom, record)) || String(at(record, title) || (recordId && at(record, recordId)) || capital(list.card.noun[0]));
}

const factsOf = ({ detail }: ResourceConfig) => (detail ? [...detail.overview.main, ...detail.overview.aside] : []).flatMap((b) => (b.block === 'key-value' ? b.items : []));
const columnsOf = ({ list }: ResourceConfig) => [...list.columns, ...(list.optionalColumns ?? [])];

/** undefined = the page knows no such attribute. */
export function attributeName(config: ResourceConfig, attribute: string): string | undefined {
  return columnsOf(config).find((c) => c.key === attribute)?.label
    ?? factsOf(config).find((f) => f.path === attribute)?.label
    ?? config.list.filterFields.find((f) => (f.param ?? f.key) === attribute && !f.list)?.label;
}

export function valueNames(config: ResourceConfig, attribute: string, values: Scalar[]): string[] {
  const shown = [...columnsOf(config), ...factsOf(config)].flatMap(({ value }) => (value && 'oneOf' in value && value.oneOf === attribute ? [value.labels] : []))[0] ?? {};
  const field = config.form?.fields.find((f) => f.name === attribute);
  const options = field?.kind === 'enum' ? field.options : [];
  return values.map((v) => shown[String(v)] ?? options.find((o) => o.value === String(v))?.label ?? String(v));
}
