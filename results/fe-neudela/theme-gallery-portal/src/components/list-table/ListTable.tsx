import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { FileSpreadsheet, SearchX } from 'lucide-react';
import { NeuronAlert, NeuronButton, NeuronTable } from 'neudela';
import type { NeuronTableColumn } from 'neudela';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import type { Problem } from '../../service/problem';
import { TEXT } from '../../text';
import ListTableToolbar from './ListTableToolbar';
import ListTableBoard from './ListTableBoard';
import ListTableCards from './ListTableCards';
import ListTablePagination from './ListTablePagination';
import ListTableMobileList from './ListTableMobileList';
import ListTableFilterPanel from './ListTableFilterPanel';
import ListTableFilterChips from './ListTableFilterChips';
import ListTableRowMenu from './ListTableRowMenu';
import { formatNumber } from './format';
import type {
  FilterCondition,
  ListTableBoardColumns,
  ListTableBulkAction,
  ListTableCard,
  ListTableFilterField,
  ListTableMobileCard,
  ListTableOption,
  ListTablePrimaryAction,
  ListTableRowAction,
  NameFilter,
  SortModel,
} from './types';
import './ListTable.css';

export interface ListTableProps<T extends Record<string, any>> {
  // ── card header ──
  title: string;
  description?: string;
  /** e.g. ['algorithm', 'algorithms'] — used in the count chip and empty-state copy. */
  noun: [singular: string, plural: string];

  // ── data (one server page) ──
  /** Give every column a `width` except one flexible text column (fixed table layout). */
  columns: NeuronTableColumn<T>[];
  /** Below this the table scrolls horizontally (sticky Actions stays). Default 960. */
  minTableWidth?: number;
  rows: T[];
  rowKey: Extract<keyof T, string>;
  total: number;
  loading: boolean;
  /** Why the last read failed; the rows are those of the one before. */
  problem: Problem | null;
  onRetry: () => void;
  /** Shows a Refresh button in the toolbar, next to Filter and Sort By. */
  onRefresh?: () => void;
  /** On a phone the tools take little room, and the title is that of the page. */
  compact?: boolean;
  onRowClick?: (row: T) => void;
  /** The address of the record of a row, if it has one. */
  rowHref?: (row: T) => string | undefined;
  /** The same for every row, or what can be done with each. */
  rowActions?: ListTableRowAction<T>[] | ((row: T) => ListTableRowAction<T>[]);
  /**
   * How row actions render in the table: 'inline' = every action as an icon button (default),
   * 'menu' = one "⋯" button opening the actions as a menu. Mobile cards always show buttons.
   */
  buttonActionVariant?: 'inline' | 'menu';
  /** Names the row for the "⋯" trigger ("Actions for <label>"). Defaults to the row key. */
  rowLabel?: (row: T) => string;
  renderMobileCard: (row: T) => ListTableMobileCard;
  /** Cards instead of the table on a wide screen too; a phone has a card list either way. */
  renderCard?: (row: T) => ListTableCard;
  /** The cards in columns, one per status. */
  board?: ListTableBoardColumns<T>;
  /** The card list of a phone on a wide screen too: big rows, one under the other. */
  feed?: boolean;

  // ── toolbar (values are immediate; the page debounces what it sends to the API) ──
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  sortOptions: ListTableOption[];
  sort: SortModel | null;
  onSortChange: (sort: SortModel | null) => void;
  /** Filterable columns. Applied conditions show as chips; edits apply on "Apply filters". */
  filterFields?: ListTableFilterField[];
  filters: FilterCondition[];
  onFiltersChange: (filters: FilterCondition[]) => void;
  nameFilter: NameFilter;
  /** Empties the search and the filters in one go. */
  onClear: () => void;
  primaryAction?: ListTablePrimaryAction;

  // ── row numbers / selection ──
  /** Leading "No" column (1., 2., … continuing across pages). Default true. */
  showRowNumbers?: boolean;
  /** Selection (checkbox column + bulk toolbar) only renders when a bulkAction is given. */
  selectedKeys?: string[];
  onSelectedKeysChange?: (keys: string[]) => void;
  bulkAction?: ListTableBulkAction;

  // ── paging (0-based page) ──
  page: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;

  // ── empty state ──
  emptyTitle: string;
  emptyBody: string;
}

// The list card of the Neudela Logistics Dashboard ("Work queue") rebuilt on neudela:
// header with a count chip, toolbar, advanced filter panel + applied-filter chips, NeuronTable (selection,
// sortable headers, sticky actions, skeleton), footer pagination, empty / error states,
// and a card list below 768px. Data stays the page's — this component only lays it out.
/** How many rows a page can have. */
export const PAGE_SIZES = [5, 10, 25, 50];
const SORTABLE = '.neuron-table__th--sortable';
const NO_KEYS: string[] = [];
const noop = () => {};

export default function ListTable<T extends Record<string, any>>({
  title,
  description,
  noun,
  columns,
  minTableWidth = 960,
  rows,
  rowKey,
  total,
  loading,
  problem,
  onRetry,
  onRefresh,
  compact = false,
  onRowClick,
  rowHref,
  rowActions = [],
  buttonActionVariant = 'inline',
  rowLabel,
  renderMobileCard,
  renderCard,
  board,
  feed = false,
  search,
  onSearchChange,
  searchPlaceholder,
  sortOptions,
  sort,
  onSortChange,
  filterFields,
  filters,
  onFiltersChange,
  nameFilter,
  onClear,
  primaryAction,
  showRowNumbers = true,
  selectedKeys = NO_KEYS,
  onSelectedKeysChange = noop,
  bulkAction,
  page,
  pageSize,
  pageSizeOptions = PAGE_SIZES,
  onPageChange,
  onPageSizeChange,
  emptyTitle,
  emptyBody,
}: Readonly<ListTableProps<T>>) {
  const headingId = useId();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const filterActive = filters.length > 0;
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  const hasRows = rows.length > 0;
  const searching = search.trim() !== '';
  const narrowed = searching || filterActive;
  const getKey = (row: T) => String(row[rowKey]);
  const labelOf = rowLabel ?? getKey;

  const rowNumberOffset = page * pageSize;
  const actionsOf = useMemo(() => (typeof rowActions === 'function' ? rowActions : () => rowActions), [rowActions]);
  const noActions = typeof rowActions !== 'function' && rowActions.length === 0;
  const mostActions = typeof rowActions === 'function' ? Math.max(0, ...rows.map((row) => rowActions(row).length)) : rowActions.length;

  const tableColumns = useMemo<NeuronTableColumn<T>[]>(() => {
    const numberColumn: NeuronTableColumn<T>[] = showRowNumbers
      ? [{
          key: '__no',
          label: TEXT.list.number,
          width: 64,
          // NeuronTable passes the index within the current page
          render: (_value, _row: T, index: number) => <span className="lt-cell-no">{rowNumberOffset + index + 1}.</span>,
        }]
      : [];
    if (noActions) return [...numberColumn, ...columns];
    return [
      ...numberColumn,
      ...columns,
      {
        key: '__actions',
        label: TEXT.list.actions,
        align: 'right',
        sticky: 'right',
        // 32px buttons + 4px gap + cell padding
        width: buttonActionVariant === 'menu' ? 80 : 40 + mostActions * 36,
        render: (_value, row: T) => (buttonActionVariant === 'menu' ? (
          <div className="lt-actions">
            <ListTableRowMenu
              row={row}
              actions={actionsOf(row)}
              label={TEXT.list.actionsFor(rowLabel ? rowLabel(row) : String(row[rowKey]))}
            />
          </div>
        ) : (
          <div className="lt-actions">
            {actionsOf(row).map((a) => (
              <NeuronButton
                key={a.key}
                type="button"
                variant="text"
                size="sm"
                iconOnly
                aria-label={a.ariaLabel(row)}
                title={a.label}
                className={`lt-action lt-action--${a.tone ?? 'neutral'}`}
                onClick={(e) => {
                  e.stopPropagation(); // the row itself opens the detail
                  a.onClick(row);
                }}
              >
                {a.icon}
              </NeuronButton>
            ))}
          </div>
        )),
      },
    ];
  }, [columns, actionsOf, noActions, mostActions, showRowNumbers, rowNumberOffset, buttonActionVariant, rowLabel, rowKey]);

  // NEUDELA GAP: the header of a column sorts on a click only
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => table.current?.querySelectorAll<HTMLElement>(SORTABLE).forEach((th) => { th.tabIndex = 0; }));
  const sortByKey = (e: KeyboardEvent) => {
    const header = e.target as HTMLElement;
    if (!header.matches(SORTABLE) || !['Enter', ' '].includes(e.key)) return;
    e.preventDefault();
    header.click();
  };

  const pickSort = (key: string) => {
    onSortChange({
      columnKey: key,
      direction: sort?.columnKey === key && sort.direction === 'asc' ? 'desc' : 'asc',
    });
    setSortMenuOpen(false);
  };

  const pagination = (
    <ListTablePagination
      page={page}
      pageSize={pageSize}
      pageSizeOptions={pageSizeOptions}
      total={total}
      compact={isMobile}
      onPageChange={onPageChange}
      onPageSizeChange={onPageSizeChange}
    />
  );

  const retry = problem?.canRetry ? [{ label: TEXT.problems.retry, onClick: onRetry }] : undefined;
  let body: ReactNode;
  if (problem && !hasRows) {
    body = (
      <div className="lt-state">
        <NeuronAlert variant="danger" title={TEXT.problems.notLoaded(noun[1])} description={problem.message} actions={retry} />
      </div>
    );
  } else if (!loading && !hasRows) {
    let emptyHeading = emptyTitle;
    let emptyText = emptyBody;
    if (searching) {
      emptyHeading = TEXT.list.noMatch(noun[1], `“${search.trim()}”`);
      emptyText = TEXT.list.otherWords;
    } else if (filterActive) {
      emptyHeading = TEXT.list.noMatch(noun[1], filters.length === 1 ? TEXT.list.thisFilter : TEXT.list.theseFilters);
      emptyText = TEXT.list.fewerFilters;
    }
    body = (
      <div className="lt-empty">
        <span className="lt-empty__icon" aria-hidden="true">
          {narrowed ? <SearchX size={26} /> : <FileSpreadsheet size={26} />}
        </span>
        <p className="lt-empty__title">{emptyHeading}</p>
        {emptyText && <p className="lt-empty__body">{emptyText}</p>}
        {narrowed && (
          <NeuronButton type="button" variant="secondary" onClick={onClear}>
            {TEXT.list.clearSearchAndFilters}
          </NeuronButton>
        )}
      </div>
    );
  } else {
    body = (
      <>
        {problem && (
          <div className="lt-state lt-state--inline">
            <NeuronAlert variant="danger" size="sm" title={TEXT.problems.notRefreshed} description={problem.message} actions={retry} />
          </div>
        )}
        {isMobile || feed ? (
          <div className={[!isMobile && 'lt-feed', loading && 'is-refreshing'].filter(Boolean).join(' ')} aria-busy={loading}>
            <ListTableMobileList
              rows={rows}
              getKey={getKey}
              renderCard={renderMobileCard}
              actionsOf={actionsOf}
              selectable={!!bulkAction}
              rowNumberOffset={showRowNumbers ? rowNumberOffset : undefined}
              selectedKeys={selectedKeys}
              onToggle={(key, checked) => onSelectedKeysChange(
                checked ? [...selectedKeys, key] : selectedKeys.filter((k) => k !== key),
              )}
              onRowClick={onRowClick}
              rowHref={rowHref}
              ariaLabel={title}
            />
          </div>
        ) : renderCard && !hasRows ? (
          <div className="lt-tiles" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="lt-tile lt-tile--loading" />)}</div>
        ) : renderCard ? (
          <div className={loading ? 'is-refreshing' : undefined} aria-busy={loading}>
            {board
              ? <ListTableBoard board={board} {...{ rows, getKey, renderCard, actionsOf, rowLabel: labelOf, onRowClick, rowHref }} />
              : <ListTableCards {...{ rows, getKey, renderCard, actionsOf, rowLabel: labelOf, onRowClick, rowHref, ariaLabel: title }} />}
          </div>
        ) : (
          <div
            ref={table}
            onKeyDown={sortByKey}
            className={`lt-table${loading && hasRows ? ' is-refreshing' : ''}`}
            style={{ '--lt-min-width': `${minTableWidth}px` } as CSSProperties}
            aria-busy={loading}
          >
            <NeuronTable<T>
              columns={tableColumns}
              data={rows}
              rowKey={rowKey}
              // skeleton only on the first load; a refresh keeps the rows (dimmed)
              loading={loading && !hasRows}
              selectable={!!bulkAction}
              selectedRowKeys={selectedKeys}
              onSelectChange={(keys) => onSelectedKeysChange(keys.map(String))}
              onRowClick={onRowClick ? (row) => onRowClick(row) : undefined}
              sortColumn={sort?.columnKey}
              sortDirection={sort?.direction ?? null}
              onSort={(columnKey, direction) => onSortChange(direction ? { columnKey, direction } : null)}
            />
          </div>
        )}
        {pagination}
      </>
    );
  }

  return (
    <section className={compact ? 'lt lt--compact' : 'lt'} aria-labelledby={headingId}>
      <header className="lt-head">
        <div className="lt-head__title-row">
          <h2 id={headingId} className="lt-head__title">{title}</h2>
          {!(problem && !hasRows) && <span className="lt-chip">{formatNumber(total)} {total === 1 ? noun[0] : noun[1]}</span>}
        </div>
        {description && <p className="lt-head__desc">{description}</p>}
      </header>

      <ListTableToolbar
        selectedCount={selectedKeys.length}
        bulkAction={bulkAction}
        onBulk={() => bulkAction?.onRun(selectedKeys)}
        onClearSelection={() => onSelectedKeysChange([])}
        showFilter={!!filterFields?.length}
        filterCount={filters.length}
        filterOpen={filterOpen}
        onToggleFilter={() => setFilterOpen((o) => !o)}
        sortOptions={sortOptions}
        sort={sort}
        sortMenuOpen={sortMenuOpen}
        onSortMenuOpenChange={setSortMenuOpen}
        onSortPick={pickSort}
        onRefresh={onRefresh}
        refreshing={loading}
        search={search}
        onSearchChange={onSearchChange}
        searchPlaceholder={searchPlaceholder}
        primaryAction={primaryAction}
      />

      {filterOpen && filterFields && filterFields.length > 0 && (
        <ListTableFilterPanel
          fields={filterFields}
          applied={filters}
          onApply={(next) => {
            onFiltersChange(next);
            setFilterOpen(false);
          }}
          onCancel={() => setFilterOpen(false)}
        />
      )}

      {filterFields && (
        <ListTableFilterChips
          fields={filterFields}
          filters={filters}
          nameFilter={nameFilter}
          onRemove={(field) => onFiltersChange(filters.filter((f) => f.field !== field))}
          onClearAll={() => onFiltersChange([])}
        />
      )}

      {body}
    </section>
  );
}
