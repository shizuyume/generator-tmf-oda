import raw from '../../spec/layout.yaml';
import type { DetailConfig, FormConfig, ListConfig, OverviewBlockConfig, ResourceConfig } from '../resource/types';
import { withRules } from './rules';
import type { LayoutBlock, PageLayout, ResolvedLayout, ResolvedSection } from './types';

// Applies spec/layout.yaml to the generated page configs. The names in it were
// checked by tools/checkLayout.mjs, so lookups by name succeed here.

export const SHELL = raw.shell;

const byKeys = <T extends { key: string }>(items: T[], keys: string[]) => keys.flatMap((k) => items.find((i) => i.key === k) ?? []);

function arrangeList(list: ListConfig, page: PageLayout): ListConfig {
  const optional = list.optionalColumns ?? [];
  const picked = page.list?.columns ? byKeys([...list.columns, ...optional], page.list.columns) : list.columns;
  // the table needs one column that takes the width the others leave: a text, if all have a width
  const flexible = picked.find((c) => c.width === undefined) ?? picked.find((c) => ['primary', 'ellipsis'].includes(c.render)) ?? picked[0];
  const columns = picked.map((c) => (c === flexible ? { ...c, width: undefined } : c));
  // room for the flexible column (240px) next to the fixed ones, "No" and the row menu (140px)
  const needed = columns.reduce((sum, c) => sum + (c.width ?? 240), 140);
  return {
    ...list,
    card: { ...list.card, minTableWidth: page.list?.columns ? needed : list.card.minTableWidth },
    rowFrom: { ...list.rowFrom, ...Object.fromEntries(columns.flatMap((c) => optional.filter((o) => o.key === c.key).map((o) => [o.key, o.from]))) },
    columns: columns.map((c) => (c.key === page.statusField ? { ...c, render: 'status' as const } : c)),
    filterFields: page.list?.filters ? byKeys(list.filterFields, page.list.filters) : list.filterFields,
  };
}

/** Sections of the form; fields no section names go to a last section "Other". */
function resolveForm(form: FormConfig, page: PageLayout): ResolvedLayout['form'] {
  const mode = page.form?.mode ?? raw.defaults?.form?.mode ?? 'dialog';
  const navigation = page.form?.navigation ?? raw.defaults?.form?.navigation ?? 'scroll';
  // a dialog nobody arranged keeps the template's own field flow
  const { sections: placed, hidden } = page.form ?? {};
  if (!placed && !hidden && mode === 'dialog') return undefined;

  const sections: ResolvedSection[] = (placed ?? []).map((s) => ({
    ...s,
    fields: s.fields.map((f) => (typeof f === 'string' ? { field: f, span: 12 } : f)),
  }));
  const used = new Set([...sections.flatMap((s) => s.fields.map((f) => f.field)), ...(hidden ?? [])]);
  const rest = form.fields.filter((f) => !used.has(f.name)).map((f) => ({ field: f.name, span: 12 }));
  if (rest.length) sections.push({ key: 'other', title: sections.length ? 'Other' : 'Details', fields: rest });
  return { mode, navigation, sections };
}

function resolveBlock(detail: DetailConfig, b: LayoutBlock, wide: boolean): OverviewBlockConfig[] {
  const { stats, main, aside } = detail.overview;
  const own = [...main, ...aside];
  if (b.block === 'stats') return [{ block: 'stats', title: stats.label, items: b.items ? byKeys(stats.items, b.items) : stats.items }];
  if (b.block === 'timeline') return own.filter((x) => x.block === 'timeline');
  if (b.block === 'key-value') {
    const attributes = own.flatMap((x) => (x.block === 'key-value' ? x.items : []));
    return [{ block: 'key-value', title: b.title, wide, items: b.items.flatMap((p) => attributes.find((a) => a.path === p) ?? []) }];
  }
  const c = detail.collections.find((x) => x.tab === b.source);
  return c ? [{
    block: 'entity-rows',
    title: c.title,
    source: c.source,
    viewAll: { label: `View all ${c.count.many}`, goTo: c.tab },
    emptyText: `No ${c.count.many}.`,
    icon: { ...c.card.icon, size: 16 },
    itemTitle: c.card.title,
    subtitle: c.card.subtitle,
    meta: 'id',
  }] : [];
}

function arrangeDetail(detail: DetailConfig, page: PageLayout): { detail: DetailConfig; layout: ResolvedLayout['detail'] } {
  const { areas, tabs } = page.detail ?? {};
  const blocks = (list?: LayoutBlock[], wide = true) => list?.flatMap((b) => resolveBlock(detail, b, wide));
  const overview = areas
    ? { ...detail.overview, main: blocks(areas.main) ?? [], aside: blocks(areas.aside, false) ?? [] }
    : detail.overview;
  const layout: ResolvedLayout['detail'] = {
    template: page.detail?.template ?? raw.defaults?.detail?.template ?? 'main-aside',
    tabOf: {},
    ...(areas ? { top: blocks(areas.top) ?? [] } : {}),
  };
  if (!tabs) return { detail: { ...detail, overview }, layout };

  layout.groups = Object.fromEntries(tabs.map((t) => [t.key, t.show]));
  layout.tabOf = Object.fromEntries(tabs.flatMap((t) => t.show.map((c) => [c, t.key])));
  const iconOf = (tab: string) => detail.tabs.find((t) => t.key === tab)!.icon;
  return {
    layout,
    detail: {
      ...detail,
      overview,
      tabs: [
        ...detail.tabs.filter((t) => t.key === 'overview'),
        ...tabs.map((t) => ({ key: t.key, label: t.label, icon: iconOf(t.show[0]) })),
        // collections (and nested resources) no tab names keep their own
        ...detail.tabs.filter((t) => t.key !== 'overview' && !layout.tabOf[t.key]),
      ],
    },
  };
}

export function withLayout(key: string, config: ResourceConfig): ResourceConfig {
  const page = raw.pages?.[key] ?? {};
  const arranged = config.detail ? arrangeDetail(config.detail, page) : undefined;
  return {
    ...config,
    list: arrangeList(config.list, page),
    ...(config.form ? { form: withRules(config.form, page.form?.rules) } : {}),
    ...(arranged ? { detail: arranged.detail } : {}),
    layout: {
      statusField: page.statusField,
      form: config.form ? resolveForm(config.form, page) : undefined,
      detail: arranged?.layout ?? { template: 'main-aside', tabOf: {} },
    },
  };
}
