import type { DetailConfig, KeyValueItemConfig, OverviewBlockConfig, RelatedConfig } from '../resource/types';
import { TEXT } from '../text';
import { arrangedRows, fullWidth, itemsOf, templateRow } from './arrange';
import { valueLabels, withValueLabels } from './controls';
import { arrangeCollection, byKeys } from './list';
import type { ArrangedBlock, ArrangedDetail, ArrangedRow, DetailTemplate, PageLayout, RecordBlock } from './types';

/** The attributes the page can show, wherever its config has them. */
const attributesOf = ({ overview: { main, aside } }: DetailConfig): KeyValueItemConfig[] => [...main, ...aside].flatMap((b) => (b.block === 'key-value' ? b.items : []));

/** A block of the YAML with what the config says about it; `wide` = it has room for values next to each other. */
function blockOf(detail: DetailConfig, b: RecordBlock, wide: boolean): ArrangedBlock[] {
  const { overview, collections } = detail;
  const when = b.showWhen ? { showWhen: b.showWhen } : {};
  switch (b.block) {
    case 'stats':
      return [{ block: 'stats', title: overview.stats.label, items: b.items ? byKeys(overview.stats.items, b.items) : overview.stats.items, ...when }];
    case 'timeline':
      return [...overview.main, ...overview.aside].filter((x) => x.block === 'timeline').map((x) => ({ ...x, ...when }));
    case 'key-value': {
      const attributes = attributesOf(detail);
      return [{ block: 'key-value', title: b.title, wide: b.display ? b.display === 'grid' : wide, items: b.items.flatMap((p) => attributes.find((a) => a.path === p) ?? []), ...when }];
    }
    case 'entity-rows': {
      const c = collections.find((x) => x.tab === b.source)!;
      return [{
        block: 'entity-rows',
        title: c.title,
        source: c.source,
        viewAll: { label: TEXT.record.viewAllOf(c.count.many), goTo: c.tab },
        emptyText: TEXT.record.none(c.count.many),
        icon: { ...c.card.icon, size: 16 },
        itemTitle: c.card.title,
        subtitle: c.card.subtitle,
        meta: 'id',
        ...(c.card.to ? { to: c.card.to } : {}),
        ...(b.limit ? { limit: b.limit } : {}),
        ...when,
      }];
    }
    default:
      return [b]; // it has all it needs
  }
}

/** The page of the template: the figures, then two columns. */
export const templateRows = ({ overview: { stats, main, aside } }: DetailConfig, template: DetailTemplate = 'main-aside'): ArrangedRow<OverviewBlockConfig>[] => [
  fullWidth([{ block: 'stats', title: stats.label, items: stats.items }]),
  templateRow(template, main, aside),
];

function rowsOf(detail: DetailConfig, page: PageLayout, template: DetailTemplate): ArrangedRow<ArrangedBlock>[] {
  const { rows, areas } = page.detail ?? {};
  const blocks = (list: RecordBlock[] = [], wide = true) => list.flatMap((b) => blockOf(detail, b, wide));
  // more than half the page is wide
  if (rows) return arrangedRows(rows, (column, spans) => blocks(column.blocks, spans.lg > 6));
  if (areas) return [fullWidth(blocks(areas.top)), templateRow(template, blocks(areas.main), blocks(areas.aside, false))];
  return templateRows(detail, template);
}

/** The attributes with the names the layout gives their values. */
function withLabels(config: DetailConfig, page: PageLayout): DetailConfig {
  const labels = valueLabels(page.form?.controls);
  const named = (blocks: OverviewBlockConfig[]) => blocks.map((b) => (b.block === 'key-value' ? { ...b, items: b.items.map((i) => withValueLabels(i, i.path, labels)) } : b));
  return { ...config, overview: { ...config.overview, main: named(config.overview.main), aside: named(config.overview.aside) } };
}

/** The pages that become a tab of the record page, in the order of the layout. */
export const arrangeRelated = (related: RelatedConfig[], { detail }: PageLayout): RelatedConfig[] => (detail?.related ?? []).flatMap(({ page, by, label, columns, first }) => related
  .filter((r) => r.page === page && (!by || r.by === by))
  .map((r) => ({ ...r, ...(label ? { label } : {}), ...(columns ? { columns } : {}), ...(first ? { first } : {}) })));

/** The record page as arranged: its blocks in rows, and which collections share a tab. */
export function arrangeDetail(config: DetailConfig, page: PageLayout, template: DetailTemplate): { detail: DetailConfig; layout: ArrangedDetail } {
  const { tabs, collections = {} } = page.detail ?? {};
  const detail = withLabels(config, page);
  const rows = rowsOf(detail, page, template);
  const arranged = { ...detail, collections: detail.collections.map((c) => arrangeCollection(c, collections[c.tab])) };
  const inTabs = tabs?.flatMap((t) => t.show) ?? [];
  // a collection that is on the page as a whole needs no tab
  const inPlace = itemsOf(rows).flatMap((b) => (b.block === 'collection' && !inTabs.includes(b.source) ? [b.source] : []));
  const tabOf = Object.fromEntries([...inPlace.map((c) => [c, 'overview']), ...(tabs ?? []).flatMap((t) => t.show.map((c) => [c, t.key]))]);
  const iconOf = (tab: string) => detail.tabs.find((t) => t.key === tab)!.icon;
  const allTabs = [
    ...detail.tabs.filter((t) => t.key === 'overview'),
    ...(tabs ?? []).map((t) => ({ key: t.key, label: t.label, icon: iconOf(t.show[0]) })),
    // the others (and nested resources) keep their own
    ...detail.tabs.filter((t) => t.key !== 'overview' && !tabOf[t.key]),
  ];
  return {
    layout: {
      rows,
      tabOf,
      ...(tabs ? { groups: Object.fromEntries(tabs.map((t) => [t.key, t.show])) } : {}),
      ...(page.detail?.rows && allTabs.length === 1 ? { onePage: true } : {}),
    },
    detail: { ...arranged, tabs: allTabs },
  };
}
