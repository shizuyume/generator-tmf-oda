import type { ReactNode } from 'react';
import { DetailCard, KeyValueList, ViewAllButton } from '../components/detail/DetailCard';
import { RecordLink } from '../components/OpenLink';
import { EntityRows, RuleSection, StatStrip, Timeline } from '../components/detail/OverviewBlocks';
import type { RuleItem } from '../components/detail/OverviewBlocks';
import { formatDateTime, formatRelativeTime } from '../components/list-table/format';
import { CustomCard, TextCard } from '../layout/SharedBlocks';
import type { ArrangedBlock } from '../layout/types';
import FileValue from './FileValue';
import { isWebAddress } from './address';
import { at, countOf, text } from './expr';
import { icon } from './render';
import type { RuleSideConfig } from './types';

type Rec = Record<string, any>;

/** Entries of a list on the Overview tab; the rest is behind "View all". */
const PREVIEW_ROWS = 5;

const ruleItems = (record: Rec, side: RuleSideConfig): RuleItem[] => ((record[side.source] as Rec[] | undefined) ?? [])
  .slice(0, PREVIEW_ROWS)
  .map((item, i) => ({
    key: item.id ?? String(i),
    title: text(side.title, item, i) ?? '',
    variable: text(side.variable, item, i),
    value: at(item, side.value) as string | undefined,
    ids: side.ids.map((x) => ({ label: x.label, value: at(item, x.path) as string | undefined })),
  }));

/** One block of a record page. */
export default function RecordBlock({
  block: b,
  record,
  goTo,
  renderCollection,
  onFile,
}: Readonly<{
  block: ArrangedBlock;
  record: Rec;
  /** Opens the tab of a collection. */
  goTo: (tab: string) => () => void;
  renderCollection: (tab: string) => ReactNode;
  /** Puts a file in an attribute, or takes it out (null); absent when the user may not. */
  onFile?: (attribute: string, file: Blob | null) => Promise<void>;
}>) {
  switch (b.block) {
    case 'stats':
      return (
        <StatStrip
          label={b.title}
          items={b.items.map((s) => ({
            key: s.key,
            label: s.label,
            icon: icon(s.icon),
            value: text(s.value, record) ?? '',
            hint: text(s.hint, record),
            ...(s.goTo ? { onClick: goTo(s.goTo) } : {}),
            ...(s.ariaLabel ? { ariaLabel: text(s.ariaLabel, record) } : {}),
          }))}
        />
      );
    case 'rule-flow': {
      const hidden = [b.when, b.then].reduce((n, side) => n + Math.max(0, countOf(record, side.source) - PREVIEW_ROWS), 0);
      return (
        <DetailCard
          title={b.title}
          count={text(b.count, record)}
          flush
          actions={hidden > 0 ? <ViewAllButton label={b.viewAll.label} onClick={goTo(b.viewAll.goTo)} /> : undefined}
        >
          <div className="dt-rules">
            <RuleSection kind="when" label={b.when.label} icon={icon(b.when.icon)} items={ruleItems(record, b.when)} emptyText={b.when.emptyText} />
            <RuleSection kind="then" label={b.then.label} icon={icon(b.then.icon)} items={ruleItems(record, b.then)} emptyText={b.then.emptyText} />
          </div>
        </DetailCard>
      );
    }
    case 'entity-rows': {
      const items = (record[b.source] as Rec[] | undefined) ?? [];
      return (
        <DetailCard
          title={b.title}
          count={items.length}
          flush
          actions={items.length > 0 ? <ViewAllButton label={b.viewAll.label} onClick={goTo(b.viewAll.goTo)} /> : undefined}
        >
          <EntityRows
            emptyText={b.emptyText}
            items={items.slice(0, b.limit ?? PREVIEW_ROWS).map((x, i) => ({
              key: x.id ?? String(i),
              icon: icon(b.icon),
              title: <RecordLink to={b.to} record={b.to?.at ? at(x, b.to.at) : x}>{text(b.itemTitle, x, i)}</RecordLink>,
              subtitle: text(b.subtitle, x, i) ?? '',
              meta: at(x, b.meta) as string | undefined,
            }))}
          />
        </DetailCard>
      );
    }
    case 'timeline':
      return (
        <DetailCard title={b.title} flush>
          <Timeline
            items={b.items.flatMap((t) => {
              const v = at(record, t.path) as string | undefined;
              return v ? [{ key: t.key, icon: icon(t.icon), title: t.title, time: formatDateTime(v), sub: formatRelativeTime(v) }] : [];
            })}
          />
        </DetailCard>
      );
    case 'key-value': {
      const items = b.items.flatMap((kv) => {
        if (kv.file) {
          const address = at(record, kv.path) as string | undefined;
          const change = onFile && !kv.file.fixed ? (file: Blob | null) => onFile(kv.path, file) : undefined;
          return address || change ? [{ label: kv.label, value: <FileValue address={address} label={kv.label} file={kv.file} onChange={change} /> }] : [];
        }
        const v = (kv.value ? text(kv.value, record) : at(record, kv.path)) as string | number | undefined;
        if (v === undefined || v === null || v === '') return [];
        const value = kv.link && isWebAddress(String(v))
          ? <a href={String(v)} target="_blank" rel="noreferrer">{v}</a>
          : <RecordLink to={kv} record={at(record, kv.path)}>{v}</RecordLink>;
        return [{ label: kv.label, value, mono: kv.mono }];
      });
      // a heading over nothing says nothing
      return items.length > 0 && <DetailCard title={b.title} flush><KeyValueList wide={b.wide} items={items} /></DetailCard>;
    }
    case 'collection': return renderCollection(b.source);
    case 'text': return <TextCard block={b} />;
    case 'custom': return <CustomCard block={b} record={record} />;
  }
}
