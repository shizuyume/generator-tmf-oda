import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, Layers, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { NeuronAlert, NeuronButton } from 'neudela';
import type { BreadcrumbItem } from 'neudela';
import { PAGES } from '../app/pages';
import DetailHeader from '../components/detail/DetailHeader';
import { DetailTabPanel, DetailTabs } from '../components/detail/DetailTabs';
import type { DetailTab } from '../components/detail/DetailTabs';
import type { ViewMode } from '../components/detail/ViewToggle';
import type { ToastSeverity } from '../components/Toast';
import StatusBadge from '../components/StatusBadge';
import { loadAgain } from '../fresh';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { only } from '../layout/arrange';
import { holds } from '../layout/conditions';
import { templateRows } from '../layout/detail';
import { Rows } from '../layout/Rows';
import type { ArrangedBlock, ArrangedDetail } from '../layout/types';
import { FormSkeleton } from '../layout/FormPage';
import { useAccess } from '../service/access';
import { problemOf } from '../service/problem';
import { TEXT, capital } from '../text';
import CollectionCard from './CollectionCard';
import DeleteQuestion from './DeleteQuestion';
import MemoryPlace from './MemoryPlace';
import RecordActions, { screenIcon } from './RecordActions';
import type { Choice } from './RecordActions';
import RecordBlock from './RecordBlock';
import RelatedRecords, { useRelated } from './RelatedRecords';
import ResourceFormDialog from './ResourceFormDialog';
import ResourcePage from './ResourcePage';
import { at, countOf } from './expr';
import { recordName, valueNames } from './names';
import { LinksContext, usePlace, useStillHere } from './place';
import { refusalOf } from './refusal';
import { icon } from './render';
import { allows, inOrder, offered, screenOf } from './steps';
import { WORDS } from './text';
import type { ActionConfig, NestedConfig, ResourceConfig } from './types';
import { useRecord } from './useRecord';
import { useAnswer, useSteps } from './useSteps';

// Record page in the layout of the Neudela Logistics Dashboard shipment detail: header with
// the copyable id, underlined tabs with counts, an Overview of preview cards + key dates,
// and one tab per embedded list — all from the resource's detail config. Edit (when the API
// has an update operation) opens the form dialog prefilled with the record. Where records take steps,
// the service says which are possible now; records of other pages that refer to this one have tabs too.

/** The table of a role; only services with rights of their own have roles. */
const MatrixPanel = lazy(() => import('../access/MatrixPanel').catch(loadAgain));
/** What somebody who signs in still needs; only services that sign people in have them. */
const Newcomer = lazy(() => import('../access/Newcomer').catch(loadAgain));

type Rec = Record<string, any>;

interface Props {
  config: ResourceConfig;
  id: string;
  /** Tells the user what happened to the record. */
  onMessage: (message: string, severity?: ToastSeverity) => void;
  /** Opens a record that was made from this one. */
  onNew?: (id: string) => void;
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

export default function ResourceDetailPage({ config, id, onMessage, onNew, crumbs, onBack }: Readonly<Props>) {
  const detail = config.detail!;
  const { place, go, up, unsaved, name, hrefOf, listHref } = usePlace();
  const stillHere = useStillHere();
  // a nested record has no page of its own in the layout
  const layout = useMemo<ArrangedDetail>(() => config.layout?.detail ?? { rows: templateRows(detail), tabOf: {} }, [config.layout, detail]);
  const { record: data, error, reload, retry } = useRecord(config.service, id);
  // on a phone the last columns of a table are out of sight
  const phone = useMediaQuery('(max-width: 767px)');
  const [views, setViews] = useState<Record<string, ViewMode>>(
    () => Object.fromEntries(detail.collections.map((c) => [c.tab, phone ? 'card' : c.defaultView])),
  );
  const [queries, setQueries] = useState<Record<string, string>>({});
  const canEdit = !!(config.form?.edit && config.service.patch);
  const editing = place.form === 'edit' && canEdit;
  const asPage = config.layout?.form?.mode === 'page';
  const nestedConfigs = useMemo(
    () => Object.fromEntries((detail.nested ?? []).map((n) => [n.tab, bindNested(n, id)])),
    [detail.nested, id],
  );
  const links = useContext(LinksContext);
  /** What it belongs to, if its own list is in no menu: that is where one came from, and goes back to. */
  const owner = !crumbs && links ? (config.layout?.within ?? []).flatMap(({ page, by, tab }) => {
    const { id: of, name: called } = data?.[by] ?? {};
    return of && links.mayOpen(page) ? [{ page, name: String(called ?? capital(PAGES[page].noun[0])), address: links.recordOf(page, String(of), tab) }] : [];
  })[0] : undefined;
  // from a nested record, one up is this record
  const leave = onBack ?? (place.item ? () => go({}) : owner ? () => links!.open(owner.address) : up);
  const answer = useAnswer(config, data);
  const { me, may } = useAccess();
  const { shown: related, counts, recount } = useRelated(config.related, data ? id : undefined);
  /** Steps taken here: they may write something down elsewhere, such as a history, and then the tab with it is read again. */
  const [taken, setTaken] = useState(0);
  /** The tab that opens with the form for a new record. */
  const [creating, setCreating] = useState<string>();
  /** What can be done with the record may depend on those that refer to it, so it is asked again. */
  const [around, setAround] = useState(0);
  const changedAround = useCallback(() => {
    recount();
    setAround((n) => n + 1);
    return reload();
  }, [recount, reload]);
  const steps = useSteps({ config, onMessage, onChanged: () => { setCreating(undefined); setTaken((n) => n + 1); return changedAround(); }, onCopy: (made) => onNew?.(made) });
  const [deleting, setDeleting] = useState<'asked' | 'busy' | null>(null);
  // an address may name a tab the layout no longer has
  const matrix = config.matrix && may({ path: config.matrix }, 'read') ? config.matrix : undefined;
  const front = related.find((r) => r.first)?.key;
  const activeTab = [...detail.tabs, ...related, ...(matrix ? [{ key: 'permissions' }] : [])].find((t) => t.key === place.tab)?.key ?? front ?? 'overview';
  const setActiveTab = (tab: string) => go({ id, tab: tab === (front ?? 'overview') ? undefined : tab }, { replace: true, still: true });

  // the record first, then the form closes: it never opens again on what was there before the save
  const handleSaved = useCallback(async (message: string, severity?: ToastSeverity) => {
    await reload();
    onMessage(message, severity);
    if (!stillHere()) return;
    unsaved.current = false;
    up();
  }, [reload, onMessage, stillHere, unsaved, up]);

  const recordTitle = data ? recordName(config, data) : undefined;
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
  const ancestors = crumbs ?? (owner ? [
    ...(links!.inMenu(owner.page) ? [{ label: PAGES[owner.page].label, href: links!.hrefTo(PAGES[owner.page].path), onClick: () => links!.open(PAGES[owner.page].path) }] : []),
    { label: owner.name, href: links!.hrefTo(owner.address), onClick: leave },
  ] : [breadcrumbRoot]);
  const backButton = (
    <NeuronButton type="button" variant="secondary" leadingIcon={<ArrowLeft size={16} />} onClick={leave}>
      {crumbs ? TEXT.record.backTo(String(crumbs[crumbs.length - 1].label)) : owner ? TEXT.record.backTo(PAGES[owner.page].noun[0]) : TEXT.record.backToList}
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
    const { gone, message, canRetry } = problemOf(error, TEXT.problems.this(noun));
    return (
      <div className="lab-page dt-page">
        <DetailHeader breadcrumbs={[...ancestors, { label: id }]} title={gone ? detail.notFound.title : capital(noun)} actions={backButton} />
        <NeuronAlert
          variant="danger"
          title={gone ? detail.notFound.alertTitle.replace('{id}', id) : TEXT.problems.notLoaded(TEXT.problems.this(noun))}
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

  /** Puts a file in the place of the one the record has, or takes it away. */
  const changeFile = async (attribute: string, file: Blob | null) => {
    if (file) await config.service.putFile!(id, attribute, file);
    else await config.service.removeFile!(id, attribute);
    await reload();
    onMessage(file ? WORDS.file.saved : WORDS.file.removed);
  };
  const canChangeFiles = !!answer?.includes('update') && !!config.service.putFile && !!config.service.removeFile;

  /** A block with nothing in it takes no place: figures without lists, dates and files the record does not have. */
  const isEmpty = (b: ArrangedBlock) => {
    if (b.block === 'stats') return b.items.length === 0;
    if (b.block === 'timeline') return b.items.every((t) => !at(data, t.path));
    return b.block === 'key-value' && b.items.every((i) => i.file && !at(data, i.path) && (i.file.fixed || !canChangeFiles));
  };
  const shownRows = only(layout.rows, (b) => !isEmpty(b) && (!b.showWhen || holds(b.showWhen, at(data, b.showWhen.field))));
  const overview = (
    <Rows
      rows={shownRows}
      render={(b, i) => <RecordBlock key={keyOf(b, i)} block={b} record={data} goTo={goTo} renderCollection={(tab) => collection(tab, true)} onFile={canChangeFiles ? changeFile : undefined} />}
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

  const tabs: (DetailTab & { content: ReactNode })[] = [
    ...detail.tabs.map((t) => ({
      key: t.key,
      label: t.label,
      icon: icon(t.icon),
      ...(layout.groups?.[t.key]
        ? { count: layout.groups[t.key].reduce((n, k) => n + (lists[k]?.length ?? 0), 0) }
        : t.count ? { count: countOf(data, t.count) } : {}),
      content: tabContent(t.key),
    })),
    ...(matrix ? [{
      key: 'permissions',
      label: WORDS.permissions,
      icon: <ShieldCheck size={16} />,
      content: (
        <Suspense fallback={<div className="dt-skel dt-skel--card" aria-busy="true" />}>
          <MatrixPanel roles={config.service.path!} kept={matrix} id={id} onMessage={onMessage} />
        </Suspense>
      ),
    }] : []),
    ...related.map((r) => ({
      key: r.key,
      label: r.label,
      icon: <Layers size={16} />,
      ...(r.key in counts ? { count: counts[r.key] } : {}),
      content: <RelatedRecords key={`${r.key} ${taken} ${creating === r.key}`} related={r} parent={{ id, name: recordTitle!, record: data }} creating={creating === r.key} onMessage={onMessage} onChange={() => void changedAround()} />,
    })),
  ].sort((a, b) => Number(b.key === front) - Number(a.key === front));

  const screen = config.actions ? screenOf(config, data, { me, answer }) : null;
  const choices = inOrder<Choice>({
    screen: screen ? [{ key: screen.form, label: screen.label, icon: screenIcon(screen.purpose), quiet: screen.purpose === 'view', onClick: () => go({ id, form: screen.form }) }] : [],
    steps: offered(config, data, answer),
    edit: canEdit && allows(config, data, 'update', answer)
      ? [{ key: 'edit', label: TEXT.record.edit, icon: <Pencil size={16} />, onClick: () => go({ id, form: 'edit', tab: place.tab }, { still: !asPage }) }]
      : [],
    remove: config.actions && config.list.delete && config.service.remove && allows(config, data, 'delete', answer)
      ? [{ key: 'delete', label: config.list.delete.confirmLabel, icon: <Trash2 size={16} />, tone: 'danger', onClick: () => setDeleting('asked') }]
      : [],
    step: (a: ActionConfig) => ({ key: `step-${a.name}`, label: a.label, icon: a.icon && icon(a.icon), tone: a.tone, step: true, onClick: () => steps.start(a, data) }),
  });
  const reset = config.login && offered(config, data, answer).find((a) => a.name === config.login!.reset);
  const grants = config.login && related.find((r) => r.page === config.login!.grants.page && r.by === config.login!.grants.by);
  const remove = async () => {
    setDeleting('busy');
    try {
      await config.service.remove!(id);
      onMessage(config.list.delete!.toast);
      leave();
    } catch (err) {
      const { message, stale } = refusalOf(err);
      setDeleting(null);
      if (stale) await reload();
      onMessage(message, 'error');
    }
  };
  const actions = <>{backButton}<RecordActions name={recordTitle!} choices={choices} /></>;

  return (
    <div className="lab-page dt-page">
      <DetailHeader
        breadcrumbs={[...ancestors, { label: recordTitle! }]}
        title={recordTitle!}
        badges={status ? <StatusBadge status={status} label={statusLabels?.[status] ?? valueNames(config, statusField!, [status])[0]} /> : undefined}
        recordId={detail.header.recordId && (at(data, detail.header.recordId) as string | undefined)}
        description={detail.header.description ? (at(data, detail.header.description) as string | undefined) : undefined}
        actions={actions}
      />

      {error !== null && (
        <NeuronAlert variant="danger" size="sm" title={TEXT.problems.notRefreshed} description={problemOf(error).message} actions={[{ label: TEXT.problems.retry, onClick: () => void reload() }]} />
      )}

      {config.login && (
        <Suspense fallback={null}>
          <Newcomer
            config={config}
            person={data}
            name={recordTitle!}
            changes={around}
            onRole={grants && (() => { setActiveTab(grants.key); setCreating(grants.key); })}
            onPassword={reset && (() => steps.start(reset, data))}
          />
        </Suspense>
      )}

      {tabs.length === 1 || (layout.onePage && related.length === 0 && !matrix) ? overview : ( // one tab is no choice
        <>
          <DetailTabs
            idPrefix={detail.idPrefix}
            ariaLabel={detail.tabsAriaLabel}
            tabs={tabs}
            value={activeTab}
            onChange={(tab) => { setCreating(undefined); setActiveTab(tab); }}
          />

          <DetailTabPanel idPrefix={detail.idPrefix} tabKey={activeTab}>
            {tabs.find((t) => t.key === activeTab)?.content}
          </DetailTabPanel>
        </>
      )}

      {form}
      {steps.dialog}
      {deleting && <DeleteQuestion config={config.list.delete!} name={recordTitle} open busy={deleting === 'busy'} onClose={() => setDeleting(null)} onConfirm={remove} />}
    </div>
  );
}
