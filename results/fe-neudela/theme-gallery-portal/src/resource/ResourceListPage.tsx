import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NeuronBreadcrumb } from 'neudela';
import type { NeuronTableColumn } from 'neudela';
import PageTitle from '../components/PageTitle';
import ListTable, { PAGE_SIZES } from '../components/list-table/ListTable';
import { appendFilterParams, toSortParam } from '../components/list-table/filters';
import type { FilterCondition, ListTableCard, ListTableMobileCard, ListTableRowAction, SortModel } from '../components/list-table/types';
import type { ToastSeverity } from '../components/Toast';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useAccess } from '../service/access';
import { getErrorMessage, isAborted } from '../service';
import type { ListParams } from '../service/api';
import { contains } from '../service/jsonpath';
import { problemOf } from '../service/problem';
import type { Problem } from '../service/problem';
import { TEXT } from '../text';
import DeleteQuestion from './DeleteQuestion';
import { screenIcon } from './RecordActions';
import { at, evaluate, readBy, text } from './expr';
import { attributeName, valueNames } from './names';
import { LinksContext, isList, usePlace } from './place';
import type { ListQuery, Place } from './place';
import { refusalOf } from './refusal';
import { fillRow, icon, renderCell, tableColumns } from './render';
import { allows, askedOfRecord, inOrder, offered, screenOf } from './steps';
import type { ActionConfig, ResourceConfig, ResourceService, RowActionConfig } from './types';
import { useSteps } from './useSteps';

type Row = Record<string, any>;
/** Where a row keeps the record as the service gave it: what can be done with it depends on more than what is shown. */
const RECORD = '__record';

interface Answer {
  rows: Row[];
  total: number;
}

const NOTHING: Answer = { rows: [], total: 0 };
/** What each list showed last, so that coming back to it is not a wait: the rows are there, and read again. */
const SEEN = new WeakMap<ResourceService['list'], Map<string, Answer>>();
const seen = (service: ResourceService) => SEEN.get(service.list) ?? SEEN.set(service.list, new Map()).get(service.list)!;
function remember(service: ResourceService, query: string, answer: Answer) {
  const answers = seen(service);
  answers.delete(query); // to the end: the oldest goes first
  answers.set(query, answer);
  if (answers.size > 20) answers.delete(answers.keys().next().value!);
}

/** What a list does unless the address says otherwise. */
const usual = ({ list }: ResourceConfig) => ({ pageSize: list.pageSize ?? 10, sort: list.sort ?? null });

/** What an address asks of a list, without what this list cannot do. */
function understood(q: ListQuery, config: ResourceConfig) {
  const { filterFields, sortOptions, columns } = config.list;
  const { pageSize, sort } = usual(config);
  const sortable = (key: string) => key === sort?.columnKey || sortOptions.some((o) => o.key === key) || columns.some((c) => c.sortable && c.key === key);
  return {
    page: q.page ?? 0,
    pageSize: q.pageSize && PAGE_SIZES.includes(q.pageSize) ? q.pageSize : pageSize,
    search: q.search ?? '',
    filters: (q.filters ?? []).filter((f) => {
      const field = filterFields.find((x) => x.key === f.field);
      return f.type === 'is' ? !field?.list && !!attributeName(config, f.field) : field?.type === f.type;
    }),
    sort: q.sort === undefined || (q.sort && !sortable(q.sort.columnKey)) ? sort : q.sort,
  };
}

// The list page of a resource: breadcrumb, page header, the list card (ListTable) and the delete
// confirmation. How it is searched, filtered, sorted and paged is part of the place one is at. Rows
// keep raw values (ISO dates, numbers) — NeuronTable re-sorts the current page client-side even in
// server mode, so formatting lives in the cells.
export default function ResourceListPage({
  config,
  embedded = false,
  changes,
  onOpen,
  onNew,
  onEdit,
  onCreate,
  onMessage,
  onChanged,
}: Readonly<{
  config: ResourceConfig;
  /** Inside another page (a nested resource's tab): the list card only, no breadcrumb or page title. */
  embedded?: boolean;
  /** Goes up with every change made elsewhere on the page. */
  changes: number;
  /** Opens a record, or the screen made from it. */
  onOpen?: (id: string, form?: Place['form']) => void;
  /** Opens a record that has just been made. */
  onNew: (id: string) => void;
  onEdit?: (id: string) => void;
  onCreate?: () => void;
  onMessage: (message: string, severity?: ToastSeverity) => void;
  /** Tells what is around the list that a record was changed or deleted in it. */
  onChanged?: () => void;
}>) {
  const { list, service } = config;
  const { card } = list;
  const keeper = usePlace();
  const { place, go } = keeper;
  const home = useContext(LinksContext)?.home;
  const hrefOf = onOpen ? keeper.hrefOf : undefined;

  const asked = JSON.stringify(place.list);
  const query = useMemo(() => understood(JSON.parse(asked) as ListQuery, config), [asked, config]);
  /** Every step can be gone back; what is typed is one step. What the list starts with needs no saying. */
  const ask = (next: ListQuery, replace = false) => {
    const q = { ...place.list, page: undefined, ...next };
    const { pageSize, sort } = usual(config);
    if (q.pageSize === pageSize) q.pageSize = undefined;
    if (JSON.stringify(q.sort) === JSON.stringify(sort)) q.sort = undefined;
    go({ list: q }, { replace, still: true });
  };

  // The search box updates on every keystroke and is committed (debounced) into the place.
  const [searchInput, setSearchInput] = useState(query.search);
  const committed = useRef(query.search);
  const debouncedSearch = useDebouncedValue(searchInput.trim());
  useEffect(() => {
    // something else is on top, or Back has just put another search there
    if (debouncedSearch === committed.current || debouncedSearch !== searchInput.trim() || !isList(place)) return;
    committed.current = debouncedSearch;
    ask({ search: debouncedSearch || undefined }, true);
    // only when the typing pauses
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);
  useEffect(() => {
    if (query.search === committed.current) return;
    committed.current = query.search;
    setSearchInput(query.search);
  }, [query.search]);

  const wanted = JSON.stringify(query);
  /** Only what the rows show: a service need not load the rest of every record. */
  const fields = useMemo(() => {
    const read = [...Object.values(list.rowFrom).flatMap(readBy), ...askedOfRecord(config), ...(list.board ? [list.board.attribute] : [])];
    return read.includes('') ? undefined : [...new Set(['id', ...read])].join();
  }, [config, list.rowFrom, list.board]);
  const [{ rows, total }, setAnswer] = useState<Answer>(() => seen(service).get(wanted) ?? NOTHING);
  /** The query whose answer (or refusal) is on screen; for another one the answer is still to come. */
  const [answered, setAnswered] = useState<string | null>(null);
  const [asking, setAsking] = useState(true);
  const loading = asking || answered !== wanted;
  const [problem, setProblem] = useState<Problem | null>(null);
  const running = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    const { page, pageSize, search, filters, sort } = query;
    // a newer query makes the one in flight pointless
    running.current?.abort();
    const request = new AbortController();
    running.current = request;
    setAsking(true);
    const known = seen(service).get(wanted);
    if (known) setAnswer(known);
    try {
      const params: ListParams = {
        offset: page * pageSize,
        limit: pageSize,
        ...(fields ? { fields } : {}),
      };
      // the search box is one more "contains" condition, on card.searchParam: on each of them if there are several
      const [first, ...more] = [card.searchParam].flat();
      if (search && more.length > 0) params.filter = `$[?(${[first, ...more].map((attribute) => contains(attribute, search)).join(' || ')})]`;
      const searched: FilterCondition[] = search && more.length === 0 ? [{ field: first, type: 'text', value: search }] : [];
      appendFilterParams(params, [...searched, ...filters], list.filterFields);
      if (sort) {
        params['sort'] = toSortParam(sort.columnKey, sort.direction);
      }
      const result = await service.list(params, request.signal);
      const answer = {
        rows: result.data.map((item) => ({
          ...Object.fromEntries(Object.entries(list.rowFrom).map(([key, expr]) => [key, evaluate(expr, item)])),
          [RECORD]: item,
        })),
        total: result.total,
      };
      remember(service, wanted, answer);
      setAnswer(answer);
      setProblem(null);
    } catch (err) {
      if (!isAborted(err)) setProblem(problemOf(err, card.noun[1]));
    } finally {
      if (running.current === request) {
        setAsking(false);
        setAnswered(wanted);
      }
    }
  }, [query, wanted, fields, card, list.filterFields, list.rowFrom, service]);

  useEffect(() => { void loadData(); }, [loadData, changes]);
  useEffect(() => () => running.current?.abort(), []);

  // a page after the last one: the address is older than the records, or the last row was deleted
  const beyond = !loading && !problem && rows.length === 0 && total > 0 && query.page > 0;
  useEffect(() => {
    if (beyond) ask({ page: Math.ceil(total / query.pageSize) - 1 || undefined }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beyond]);

  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState(false);
  const handleDelete = async () => {
    if (!deleteTarget || !service.remove || !list.delete) return;
    setDeleting(true);
    try {
      await service.remove(deleteTarget.id);
      onMessage(list.delete.toast);
      onChanged?.();
      setDeleteTarget(null);
      if (rows.length === 1 && query.page > 0) ask({ page: query.page - 1 || undefined }, true); // emptied the last page: step back
      else await loadData();
    } catch (err) {
      onMessage(getErrorMessage(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const steps = useSteps({ config, onMessage, onChanged: async () => { await loadData(); onChanged?.(); }, onCopy: onNew });
  const { start } = steps;
  const reading = useRef(false);
  /** The list has only a part of the record, and not its revision: a step starts from the whole of it. */
  const take = useRef((_action: ActionConfig, _record: Row) => {});
  take.current = async (action, record) => {
    if (reading.current) return;
    reading.current = true;
    try {
      start(action, service.get ? await service.get(String(record.id)) : record);
    } catch (err) {
      onMessage(refusalOf(err).message, 'error');
    } finally {
      reading.current = false;
    }
  };

  const open = useMemo(() => (onOpen ? (r: Row) => onOpen(String(r.id)) : undefined), [onOpen]);
  const columns = useMemo<NeuronTableColumn<Row>[]>(() => tableColumns<Row>(list.columns, open, (r) => hrefOf?.(String(r.id))), [list.columns, open, hrefOf]);

  const { me } = useAccess();
  const rowActions = useMemo<ListTableRowAction<Row>[] | ((r: Row) => ListTableRowAction<Row>[])>(() => {
    const usualOnes = list.rowActions
      .filter((a) => a.action !== 'open-edit' || onEdit)
      .map((a) => {
        const handlers: Record<typeof a.action, (r: Row) => void> = {
          'open-detail': (r) => onOpen?.(String(r.id)),
          'open-edit': (r) => onEdit?.(String(r.id)),
          'confirm-delete': (r) => setDeleteTarget(r),
        };
        return {
          action: a.action,
          key: a.key,
          label: a.label,
          ariaLabel: (r: Row) => fillRow(a.ariaLabel, r),
          icon: icon(a.icon),
          tone: a.tone,
          onClick: handlers[a.action],
        };
      });
    if (!config.actions) return usualOnes;
    // what can be done depends on the record
    const named = (action: RowActionConfig['action']) => usualOnes.filter((a) => a.action === action);
    return (row) => {
      const record: Row = row[RECORD];
      const screen = screenOf(config, record, { me });
      const step = (a: ActionConfig): ListTableRowAction<Row> => ({
        key: `step-${a.name}`,
        label: a.label,
        ariaLabel: (r) => `${a.label}: ${String(at(r, card.rowLabel) ?? '')}`,
        icon: a.icon && icon(a.icon),
        tone: a.tone,
        onClick: (r) => take.current(a, r[RECORD]),
      });
      return [
        ...(screen && onOpen ? [{
          key: screen.form, label: screen.label, ariaLabel: (r: Row) => `${screen.label}: ${String(at(r, card.rowLabel) ?? '')}`, icon: screenIcon(screen.purpose), tone: 'brand' as const, onClick: (r: Row) => onOpen(String(r.id), screen.form),
        }] : []),
        ...named('open-detail'),
        ...inOrder({
          screen: [],
          steps: offered(config, record),
          edit: allows(config, record, 'update') ? named('open-edit') : [],
          remove: allows(config, record, 'delete') ? named('confirm-delete') : [],
          step,
        }),
      ];
    };
  }, [config, card.rowLabel, list.rowActions, me, onOpen, onEdit]);

  const badgeColumn = list.columns.find((c) => c.key === list.mobileCard.badge);
  const renderMobileCard = useCallback((r: Row): ListTableMobileCard => ({
    id: list.mobileCard.id ? String(at(r, list.mobileCard.id) ?? '') : '',
    title: String(at(r, list.mobileCard.title)),
    ...(badgeColumn ? { badge: renderCell(badgeColumn, r) } : {}),
    ...(list.mobileCard.subtitle ? { subtitle: text(list.mobileCard.subtitle, r) } : {}),
    ...(list.mobileCard.meta ? { meta: text(list.mobileCard.meta, r) } : {}),
  }), [list.mobileCard, badgeColumn]);

  /** The card view: the first text as the title, the status beside it, the other columns under it. */
  const titleColumn = list.columns.find((c) => c.render === 'primary') ?? list.columns[0];
  const statusColumn = list.columns.find((c) => c.render === 'status');
  const renderCard = useCallback((r: Row): ListTableCard => ({
    title: String(at(r, titleColumn.key) ?? at(r, 'id')),
    ...(statusColumn ? { badge: renderCell(statusColumn, r) } : {}),
    fields: list.columns.filter((c) => c !== titleColumn && c !== statusColumn).map((c) => ({ key: c.key, label: c.label, value: renderCell(c, r) })),
  }), [list.columns, titleColumn, statusColumn]);

  return (
    <div className={embedded ? 'lab-embedded-list' : 'lab-page'}>
      {!embedded && (
        <>
          {/* what is above this page is the Overview; inside another app there is none */}
          <NeuronBreadcrumb items={home ? list.breadcrumb.map((label) => ({ label, ...home })) : [{ label: list.breadcrumb.at(-1)! }]} />

          <div className="lab-page__header">
            <div>
              <PageTitle className="lab-page__title">{list.title}</PageTitle>
              {list.subtitle && <p className="lab-page__subtitle">{list.subtitle}</p>}
            </div>
          </div>
        </>
      )}

      <ListTable<Row>
        title={card.title}
        description={card.description}
        noun={card.noun}
        columns={columns}
        minTableWidth={card.minTableWidth}
        rows={rows}
        rowKey="id"
        total={total}
        loading={loading || beyond}
        problem={problem}
        onRetry={loadData}
        onRefresh={card.refresh ? loadData : undefined}
        compact={card.compact}
        onRowClick={card.rowClick === 'open-detail' ? open : undefined}
        rowHref={(r) => hrefOf?.(String(r.id))}
        rowActions={rowActions}
        buttonActionVariant={card.buttonActionVariant}
        rowLabel={(r) => String(at(r, card.rowLabel))}
        renderMobileCard={renderMobileCard}
        renderCard={list.view === 'cards' || list.board ? renderCard : undefined}
        board={list.board && { values: list.board.values, of: (r) => String(at(r[RECORD], list.board!.attribute) ?? '') }}
        feed={list.view === 'feed'}
        search={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder={card.searchPlaceholder}
        sortOptions={list.sortOptions}
        sort={query.sort}
        onSortChange={(sort: SortModel | null) => ask({ sort })}
        filterFields={list.filterFields}
        filters={query.filters}
        nameFilter={(attribute, values) => ({ label: attributeName(config, attribute) ?? attribute, text: valueNames(config, attribute, values).join(TEXT.list.or) })}
        onFiltersChange={(filters) => ask({ filters: filters.length ? filters : undefined })}
        onClear={() => { committed.current = ''; setSearchInput(''); ask({ search: undefined, filters: undefined }); }}
        primaryAction={onCreate && card.primaryAction ? { label: card.primaryAction.label, icon: icon(card.primaryAction.icon), onClick: onCreate } : undefined}
        page={query.page}
        pageSize={query.pageSize}
        onPageChange={(page) => ask({ page: page || undefined })}
        onPageSizeChange={(pageSize) => ask({ pageSize })}
        emptyTitle={card.emptyTitle}
        emptyBody={card.emptyBody}
      />

      {list.delete && (
        <DeleteQuestion
          config={list.delete}
          name={deleteTarget ? String(at(deleteTarget, list.delete.strong) ?? '') : undefined}
          open={!!deleteTarget}
          busy={deleting}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleDelete}
        />
      )}
      {steps.dialog}
    </div>
  );
}
