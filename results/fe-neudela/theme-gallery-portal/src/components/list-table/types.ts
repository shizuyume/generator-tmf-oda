import type { ReactNode } from 'react';
import type { Scalar } from '../../layout/types';

export type SortDirection = 'asc' | 'desc';

export interface SortModel {
  columnKey: string;
  direction: SortDirection;
}

export type FilterFieldType = 'text' | 'date' | 'options';

/** A filterable column. `text` → "contains", `date` → "is between" (date range picker), `options` → "is one of". */
export interface ListTableFilterField {
  /** Column key; also identifies the filter (one condition per field). */
  key: string;
  label: string;
  type: FilterFieldType;
  /** options: the values the attribute can have, and what they are called. */
  options?: { value: string; label: string }[];
  /** date: the attribute is a day (`2026-01-31`), not a moment. */
  dayOnly?: boolean;
  /** Attribute when it differs from `key`; relative to `list` when set (e.g. 'name'). */
  param?: string;
  /** Embedded list the attribute belongs to (e.g. 'policy'): matches when one element does. */
  list?: string;
  placeholder?: string;
}

/** One applied (or draft) condition. Dates are local calendar days, 'YYYY-MM-DD'. */
export type FilterCondition =
  | { field: string; type: 'text'; value: string }
  | { field: string; type: 'date'; from: string | null; to: string | null }
  /** Exactly one of these values: picked in the panel where the field has options, else from an address (a number of the Overview leads to one). */
  | { field: string; type: 'is'; values: Scalar[] };

/** What an attribute and some of its values are called. */
export type NameFilter = (attribute: string, values: Scalar[]) => { label: string; text: string };

export interface ListTableOption {
  key: string;
  label: string;
}

export type RowActionTone = 'brand' | 'neutral' | 'danger';

export interface ListTableRowAction<T> {
  key: string;
  /** Tooltip on desktop, button text on mobile. */
  label: string;
  /** Accessible name of the icon button, per row (e.g. "Delete Standard 70/30 Split"). */
  ariaLabel: (row: T) => string;
  icon: ReactNode;
  tone?: RowActionTone;
  onClick: (row: T) => void;
}

/** What a row shows when the table collapses into cards on narrow screens. */
export interface ListTableMobileCard {
  id: string;
  title: string;
  subtitle?: ReactNode;
  meta?: ReactNode;
  badge?: ReactNode;
}

/** What a row shows in the card view (ListTableCards). */
export interface ListTableCard {
  title: ReactNode;
  badge?: ReactNode;
  fields: { key: string; label: string; value: ReactNode }[];
}

/** The columns of the board, and which one a row is in. */
export interface ListTableBoardColumns<T> {
  values: { value: string; label: string }[];
  of: (row: T) => string;
}

export interface ListTableBulkAction {
  label: string;
  icon?: ReactNode;
  onRun: (keys: string[]) => void;
}

export interface ListTablePrimaryAction {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
}
