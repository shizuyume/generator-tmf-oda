import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import type { BreadcrumbItem } from 'neudela';
import DetailHeader from '../components/detail/DetailHeader';
import { DetailTabPanel, DetailTabs } from '../components/detail/DetailTabs';
import type { DetailTab } from '../components/detail/DetailTabs';
import type { ViewMode } from '../components/detail/ViewToggle';
import { Toast, useToast } from '../components/Toast';
import type { ToastSeverity } from '../components/Toast';
import StatusBadge from '../components/StatusBadge';
import { only } from '../layout/arrange';
import { holds } from '../layout/conditions';
import { templateRows } from '../layout/detail';
import { Rows } from '../layout/Rows';
import type { ArrangedBlock, ArrangedDetail } from '../layout/types';
import { getErrorMessage, isAborted } from '../service';
import CollectionCard from './CollectionCard';
import RecordBlock from './RecordBlock';
import ResourceFormDialog from './ResourceFormDialog';
import ResourceListPage from './ResourceListPage';
import { at, countOf } from './expr';
import { icon } from './render';
import type { NestedConfig, ResourceConfig } from './types';

// Record page in the layout of the Neudela Logistics Dashboard shipment detail: header with
// the copyable id, underlined tabs with counts, an Overview of preview cards + key dates,
// and one tab per embedded list — all from the resource's detail config. Edit (when the API
// has an update operation) opens the form dialog prefilled with the record.

type Rec = Record<string, any>;

interface Props {
  config: ResourceConfig;
  id: string;
  onBack: () => void;
  /** Ancestors in the breadcrumb (a nested record: the parent list, then the parent record). */
  crumbs?: BreadcrumbItem[];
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

export default function ResourceDetailPage({ config, id, onBack, crumbs }: Readonly<Props>) {
  const detail = config.detail!;
  // a nested record has no page of its own in the layout
  const layout = useMemo<ArrangedDetail>(() => config.layout?.detail ?? { rows: templateRows(detail), tabOf: {} }, [config.layout, detail]);
  const [data, setData] = useState<Rec | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const { toast, showToast, closeToast } = useToast();
  const [views, setViews] = useState<Record<string, ViewMode>>(
    () => Object.fromEntries(detail.collections.map((c) => [c.tab, c.defaultView])),
  );
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const canEdit = !!(config.form?.edit && config.service.patch);
  // the nested record open on top of this one (its tab stays selected when coming back)
  const [openNested, setOpenNested] = useState<{ tab: string; id: string } | null>(null);
  const nestedConfigs = useMemo(
    () => Object.fromEntries((detail.nested ?? []).map((n) => [n.tab, bindNested(n, id)])),
    [detail.nested, id],
  );

  const loadDetail = useCallback(async (quiet = false, signal?: AbortSignal) => {
    if (!quiet) setLoading(true);
    try {
      setData(await config.service.get!(id, signal));
    } catch (err) {
      if (isAborted(err)) return;
      showToast(getErrorMessage(err), 'error');
    }
    setLoading(false);
  }, [config.service, id, showToast]);

  useEffect(() => {
    const request = new AbortController();
    void loadDetail(false, request.signal);
    return () => request.abort();
  }, [loadDetail]);

  // the record first, then the form closes: it never opens again on what was there before the save
  const handleSaved = useCallback(async (message: string, severity?: ToastSeverity) => {
    await loadDetail(true);
    setEditing(false);
    showToast(message, severity);
  }, [loadDetail, showToast]);

  const lists = useMemo(
    () => Object.fromEntries(detail.collections.map((c) => [c.tab, ((data?.[c.source] as Rec[] | undefined) ?? [])])),
    [data, detail.collections],
  );

  const breadcrumbRoot = { label: detail.breadcrumbRoot, onClick: onBack };
  const ancestors = crumbs ?? [breadcrumbRoot];
  const backButton = (
    <NeuronButton type="button" variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={onBack}>
      {crumbs ? `Back to ${crumbs[crumbs.length - 1].label}` : 'Back to list'}
    </NeuronButton>
  );

  if (loading) {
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
    return (
      <div className="lab-page dt-page">
        <DetailHeader breadcrumbs={[...ancestors, { label: id }]} title={detail.notFound.title} actions={backButton} />
        <NeuronAlert
          variant="danger"
          title={detail.notFound.alertTitle}
          description={detail.notFound.alertDescription.replace('{id}', id)}
        />
        <Toast toast={toast} onClose={closeToast} />
      </div>
    );
  }

  const { statusField, statusLabels } = config.layout ?? {};
  const status = statusField ? String(at(data, statusField) ?? '') : '';
  const recordTitle = String(at(data, detail.header.title) || at(data, detail.header.recordId) || '');

  // a nested record replaces this page; its breadcrumb runs through this record
  if (openNested && nestedConfigs[openNested.tab]?.detail) {
    return (
      <ResourceDetailPage
        key={`${openNested.tab}:${openNested.id}`}
        config={nestedConfigs[openNested.tab]}
        id={openNested.id}
        onBack={() => setOpenNested(null)}
        crumbs={[...ancestors, { label: recordTitle, onClick: () => setOpenNested(null) }]}
      />
    );
  }

  // form.mode: page — editing takes the place of the record
  if (editing && canEdit && config.layout?.form?.mode === 'page') {
    return (
      <>
        <ResourceFormDialog
          config={config}
          open
          record={data}
          onClose={() => setEditing(false)}
          onSaved={handleSaved}
          onError={(message) => showToast(message, 'error')}
        />
        <Toast toast={toast} onClose={closeToast} />
      </>
    );
  }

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
          <p className="fl-empty-line"><span>Nothing recorded for</span> {empty.map((c) => c.title.toLowerCase()).join(', ')}.</p>
        )}
      </div>
    );
  };

  const tabContent = (key: string): ReactNode => {
    if (layout.groups?.[key]) return groupTab(layout.groups[key]);
    const nested = nestedConfigs[key];
    if (nested) {
      // the nested collection, live from its own API path (list, search, filters, create / delete)
      return (
        <ResourceListPage
          config={nested}
          embedded
          onViewDetail={nested.detail ? (childId) => setOpenNested({ tab: key, id: childId }) : undefined}
        />
      );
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
      <NeuronButton type="button" variant="primary" leadingIcon={<Pencil size={16} />} onClick={() => setEditing(true)}>
        Edit
      </NeuronButton>
    </>
  ) : backButton;

  return (
    <div className="lab-page dt-page">
      <DetailHeader
        breadcrumbs={[...ancestors, { label: recordTitle }]}
        title={recordTitle}
        badges={status ? <StatusBadge status={status} label={statusLabels?.[status]} /> : undefined}
        recordId={at(data, detail.header.recordId) as string | undefined}
        description={detail.header.description ? (at(data, detail.header.description) as string | undefined) : undefined}
        actions={actions}
      />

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

      {canEdit && (
        <ResourceFormDialog
          config={config}
          open={editing}
          record={data}
          onClose={() => setEditing(false)}
          onSaved={handleSaved}
          onError={(message) => showToast(message, 'error')}
        />
      )}

      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
