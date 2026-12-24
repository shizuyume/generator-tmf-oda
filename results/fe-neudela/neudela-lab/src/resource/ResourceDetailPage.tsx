import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import type { BreadcrumbItem } from 'neudela';
import DetailHeader from '../components/detail/DetailHeader';
import { DetailTabPanel, DetailTabs } from '../components/detail/DetailTabs';
import type { DetailTab } from '../components/detail/DetailTabs';
import type { ViewMode } from '../components/detail/ViewToggle';
import type { ToastSeverity } from '../components/Toast';
import StatusBadge from '../components/StatusBadge';
import { only } from '../layout/arrange';
import { holds } from '../layout/conditions';
import { templateRows } from '../layout/detail';
import { Rows } from '../layout/Rows';
import type { ArrangedBlock, ArrangedDetail } from '../layout/types';
import { FormSkeleton } from '../layout/FormPage';
import { problemOf } from '../service/problem';
import { TEXT, capital } from '../text';
import CollectionCard from './CollectionCard';
import MemoryPlace from './MemoryPlace';
import RecordBlock from './RecordBlock';
import ResourceFormDialog from './ResourceFormDialog';
import ResourcePage from './ResourcePage';
import { at, countOf } from './expr';
import { usePlace, useStillHere } from './place';
import { icon } from './render';
import type { NestedConfig, ResourceConfig } from './types';
import { useRecord } from './useRecord';

// Record page in the layout of the Neudela Logistics Dashboard shipment detail: header with
// the copyable id, underlined tabs with counts, an Overview of preview cards + key dates,
// and one tab per embedded list — all from the resource's detail config. Edit (when the API
// has an update operation) opens the form dialog prefilled with the record.

type Rec = Record<string, any>;

interface Props {
  config: ResourceConfig;
  id: string;
  /** Tells the user what happened to the record. */
  onMessage: (message: string, severity?: ToastSeverity) => void;
  /** A nested record: the parent list, then the parent record, in front of it in the breadcrumb. */
  crumbs?: BreadcrumbItem[];
  onBack?: () => void;
}

/** A nested resource's page config, bound to the open parent record. */
const bindNested = (n: NestedConfig, parentId: string): ResourceConfig => ({
  service: n.service(parentId),
  lookups: n.lookups,
  list: n.list,
  ...(n.form ? { form: n.form } : {}),
  ...(n.detail ? { detail: n.detail } : {}),
});

const keyOf = (b: ArrangedBlock, i: number) => `${b.block}-${i}`;

export default function ResourceDetailPage({ config, id, onMessage, crumbs, onBack }: Readonly<Props>) {
  const detail = config.detail!;
  const { place, go, up, unsaved, name, hrefOf, listHref } = usePlace();
  const stillHere = useStillHere();
  // a nested record has no page of its own in the layout
  const layout = useMemo<ArrangedDetail>(() => config.layout?.detail ?? { rows: templateRows(detail), tabOf: {} }, [config.layout, detail]);
  const { record: data, error, reload, retry } = useRecord(config.service, id);
  const [views, setViews] = useState<Record<string, ViewMode>>(
    () => Object.fromEntries(detail.collections.map((c) => [c.tab, c.defaultView])),
  );
  const [queries, setQueries] = useState<Record<string, string>>({});
  const canEdit = !!(config.form?.edit && config.service.patch);
  const editing = place.form === 'edit' && canEdit;
  const asPage = config.layout?.form?.mode === 'page';
  const nestedConfigs = useMemo(
    () => Object.fromEntries((detail.nested ?? []).map((n) => [n.tab, bindNested(n, id)])),
    [detail.nested, id],
  );
  // from a nested record, one up is this record
  const leave = onBack ?? (place.item ? () => go({}) : up);
  // an address may name a tab the layout no longer has
  const activeTab = detail.tabs.find((t) => t.key === place.tab)?.key ?? 'overview';
  const setActiveTab = (tab: string) => go({ id, tab: tab === 'overview' ? undefined : tab }, { replace: true, still: true });

  // the record first, then the form closes: it never opens again on what was there before the save
  const handleSaved = useCallback(async (message: string, severity?: ToastSeverity) => {
    await reload();
    onMessage(message, severity);
    if (!stillHere()) return;
    unsaved.current = false;
    up();
  }, [reload, onMessage, stillHere, unsaved, up]);

  const recordTitle = data ? String(at(data, detail.header.title) || at(data, detail.header.recordId) || '') : undefined;
  useEffect(() => {
    if (crumbs) return undefined; // the record around it names the page
    name?.(recordTitle);
    return () => name?.(undefined);
  }, [crumbs, name, recordTitle]);

  const lists = useMemo(
    () => Object.fromEntries(detail.collections.map((c) => [c.tab, ((data?.[c.source] as Rec[] | undefined) ?? [])])),
    [data, detail.collections],
  );

  const breadcrumbRoot = { label: detail.breadcrumbRoot, href: listHref, onClick: leave };
  const ancestors = crumbs ?? [breadcrumbRoot];
  const backButton = (
    <NeuronButton type="button" variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={leave}>
      {crumbs ? TEXT.record.backTo(String(crumbs[crumbs.length - 1].label)) : TEXT.record.backToList}
    </NeuronButton>
  );

  if (!data && !error) {
    if (editing && asPage) return <FormSkeleton label={detail.loadingText} />;
    return (
      <div className="lab-page dt-page" aria-busy="true">
        <span className="dt-sr-only" role="status">{detail.loadingText}</span>
        <div className="dt-header">
          <div className="dt-skel dt-skel--crumb" />
          <div className="dt-skel dt-skel--title" />
          <div className="dt-skel dt-skel--text" />
        </div>
        <div className="dt-skel dt-skel--tabs" />
        <div className="dt-overview">
          <div className="dt-overview__main"><div className="dt-skel dt-skel--card" /></div>
          <div className="dt-overview__aside"><div className="dt-skel dt-skel--card" /></div>
        </div>
      </div>
    );
  }

  if (!data) {
    const [noun] = config.list.card.noun;
    const { gone, message, canRetry } = problemOf(error, `this ${noun}`);
    return (
      <div className="lab-page dt-page">
        <DetailHeader breadcrumbs={[...ancestors, { label: id }]} title={gone ? detail.notFound.title : capital(noun)} actions={backButton} />
        <NeuronAlert
          variant="danger"
          title={gone ? detail.notFound.alertTitle.replace('{id}', id) : TEXT.problems.notLoaded(`this ${noun}`)}
          description={gone ? detail.notFound.alertDescription.replace('{id}', id) : message}
          actions={canRetry ? [{ label: TEXT.problems.retry, onClick: retry }] : undefined}
        />
      </div>
    );
  }

  const { statusField, statusLabels } = config.layout ?? {};
  const status = statusField ? String(at(data, statusField) ?? '') : '';

  // a nested record replaces this page; its breadcrumb runs through this record
  const nestedRecord = place.item && nestedConfigs[activeTab]?.detail ? nestedConfigs[activeTab] : null;
  if (nestedRecord) {
    return (
      <MemoryPlace key={`${activeTab}:${place.item}`}>
        <ResourceDetailPage
          config={nestedRecord}
          id={place.item!}
          onMessage={onMessage}
          onBack={up}
          crumbs={[...ancestors, { label: recordTitle!, href: hrefOf?.(id), onClick: up }]}
        />
      </MemoryPlace>
    );
  }

  const form = editing && (
    <ResourceFormDialog config={config} open record={data} onClose={up} onSaved={handleSaved} onError={(message) => onMessage(message, 'error')} />
  );
  // form.mode: page — editing takes the place of the record
  if (form && asPage) return form;

  const anchorOf = (tab: string) => `${detail.idPrefix}-col-${tab}`;

  /** Opens a tab; a collection that is somewhere on another one is scrolled into view. */
  const goTo = (tab: string) => () => {
    const target = layout.tabOf[tab] ?? tab;
    setActiveTab(target);
    if (target !== tab) {
      requestAnimationFrame(() => document.getElementById(anchorOf(tab))?.scrollIntoView({ block: 'nearest' }));
    }
  };

  /** An embedded list in full, where links to it lead. */
  const collection = (tab: string, asBlock = false) => (
    <div key={tab} id={anchorOf(tab)} className="fl-anchor">
      <CollectionCard
        collection={detail.collections.find((c) => c.tab === tab)!}
        items={lists[tab]}
        query={queries[tab] ?? ''}
        onQueryChange={(q) => setQueries((s) => ({ ...s, [tab]: q }))}
        view={views[tab]}
        onViewChange={(v) => setViews((s) => ({ ...s, [tab]: v }))}
        asBlock={asBlock}
      />
    </div>
  );

  const shownRows = only(layout.rows, (b) => !b.showWhen || holds(b.showWhen, at(data, b.showWhen.field)));
  const overview = (
    <Rows
      rows={shownRows}
      render={(b, i) => <RecordBlock key={keyOf(b, i)} block={b} record={data} goTo={goTo} renderCollection={(tab) => collection(tab, true)} />}
    />
  );

  /** Several collections in one tab: those with data stacked, the empty ones named in one line. */
  const groupTab = (keys: string[]) => {
    const empty = detail.collections.filter((c) => keys.includes(c.tab) && lists[c.tab].length === 0);
    return (
      <div className="dt-overview-stack">
        {keys.filter((k) => lists[k].length > 0).map((k) => collection(k))}
        {empty.length > 0 && (
          <p className="fl-empty-line"><span>{TEXT.record.nothingFor}</span> {empty.map((c) => c.title.toLowerCase()).join(', ')}.</p>
        )}
      </div>
    );
  };

  const tabContent = (key: string): ReactNode => {
    if (layout.groups?.[key]) return groupTab(layout.groups[key]);
    const nested = nestedConfigs[key];
    if (nested) {
      // the nested collection, live from its own API path (list, search, filters, create / delete)
      return <ResourcePage config={nested} embedded onOpen={nested.detail ? (item) => go({ id, tab: key, item }) : undefined} />;
    }
    return key === 'overview' ? overview : collection(key);
  };

  const tabs: (DetailTab & { content: ReactNode })[] = detail.tabs.map((t) => ({
    key: t.key,
    label: t.label,
    icon: icon(t.icon),
    ...(layout.groups?.[t.key]
      ? { count: layout.groups[t.key].reduce((n, k) => n + (lists[k]?.length ?? 0), 0) }
      : t.count ? { count: countOf(data, t.count) } : {}),
    content: tabContent(t.key),
  }));

  const actions = canEdit ? (
    <>
      {backButton}
      <NeuronButton type="button" variant="primary" leadingIcon={<Pencil size={16} />} onClick={() => go({ id, form: 'edit', tab: place.tab }, { still: !asPage })}>
        {TEXT.record.edit}
      </NeuronButton>
    </>
  ) : backButton;

  return (
    <div className="lab-page dt-page">
      <DetailHeader
        breadcrumbs={[...ancestors, { label: recordTitle! }]}
        title={recordTitle!}
        badges={status ? <StatusBadge status={status} label={statusLabels?.[status]} /> : undefined}
        recordId={at(data, detail.header.recordId) as string | undefined}
        description={detail.header.description ? (at(data, detail.header.description) as string | undefined) : undefined}
        actions={actions}
      />

      {error !== null && (
        <NeuronAlert variant="danger" size="sm" title={TEXT.problems.notRefreshed} description={problemOf(error).message} actions={[{ label: TEXT.problems.retry, onClick: () => void reload() }]} />
      )}

      {layout.onePage ? overview : (
        <>
          <DetailTabs
            idPrefix={detail.idPrefix}
            ariaLabel={detail.tabsAriaLabel}
            tabs={tabs}
            value={activeTab}
            onChange={setActiveTab}
          />

          <DetailTabPanel idPrefix={detail.idPrefix} tabKey={activeTab}>
            {tabs.find((t) => t.key === activeTab)?.content}
          </DetailTabPanel>
        </>
      )}

      {form}
    </div>
  );
}
