import {
  DetailCard,
  DetailSearch,
  EntityCard,
  EntityGrid,
  searchableText,
} from '../components/detail/DetailCard';
import type { EntityField } from '../components/detail/DetailCard';
import DetailTable from '../components/detail/DetailTable';
import ViewToggle from '../components/detail/ViewToggle';
import type { ViewMode } from '../components/detail/ViewToggle';
import { RecordLink } from '../components/OpenLink';
import { TEXT } from '../text';
import { at, plural, text } from './expr';
import { icon, tableColumns } from './render';
import type { CardFieldConfig, CollectionConfig } from './types';

type Rec = Record<string, any>;

/** Every attribute of a nested reference (TMF *Ref), labelled with its role. */
const refFields = (role: string, r?: Rec): EntityField[] => [
  { label: `${role} ID`, value: r?.id, mono: true },
  { label: `${role} type`, value: r?.['@referredType'] ?? r?.['@type'], mono: true },
  { label: `${role} href`, value: r?.href, mono: true },
  { label: `${role} base type`, value: r?.['@baseType'], mono: true },
  { label: `${role} schema`, value: r?.['@schemaLocation'], mono: true },
];

const cardFields = (fields: CardFieldConfig[], item: Rec): EntityField[] => fields.flatMap((f) => (
  'refOf' in f ? refFields(f.role, at(item, f.refOf) as Rec | undefined) : [{ label: f.label, value: text(f.value, item), mono: f.mono }]
));

/** An embedded list of a record in full: search, and cards or a table. */
export default function CollectionCard({
  collection: c,
  items,
  query,
  onQueryChange,
  view,
  onViewChange,
  asBlock = false,
}: Readonly<{
  collection: CollectionConfig;
  items: Rec[];
  query: string;
  onQueryChange: (query: string) => void;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  /** Among other blocks: with nothing in it there is nothing to search. */
  asBlock?: boolean;
}>) {
  const q = query.trim().toLowerCase();
  const filtered = q ? items.filter((i) => searchableText(i).includes(q)) : items;
  const empty = q ? TEXT.record.noMatch(query.trim()) : TEXT.record.none(c.title.toLowerCase());
  const nothing = asBlock && items.length === 0;
  return (
    <DetailCard
      title={c.title}
      count={plural(items.length, c.count.one, c.count.many)}
      flush={view === 'table' || nothing}
      actions={!nothing && (
        <>
          <DetailSearch label={c.search.label} placeholder={c.search.placeholder} value={query} onChange={onQueryChange} />
          <ViewToggle value={view} onChange={onViewChange} />
        </>
      )}
    >
      {view === 'card' || nothing ? (
        filtered.length === 0 ? (
          <p className="dt-empty">{empty}</p>
        ) : (
          <EntityGrid>
            {filtered.map((item, i) => (
              <EntityCard
                key={item.id ?? i}
                icon={icon(c.card.icon)}
                title={<RecordLink to={c.card.to} record={c.card.to?.at ? at(item, c.card.to.at) : item}>{text(c.card.title, item, i)}</RecordLink>}
                subtitle={text(c.card.subtitle, item, i)}
                fields={cardFields(c.card.fields, item)}
              />
            ))}
          </EntityGrid>
        )
      ) : (
        <DetailTable<Rec>
          key={q}
          columns={tableColumns<Rec>(c.columns)}
          rows={filtered}
          emptyText={empty}
        />
      )}
    </DetailCard>
  );
}
