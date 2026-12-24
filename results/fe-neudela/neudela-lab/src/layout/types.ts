import type { OverviewBlockConfig } from '../resource/types';
import type { FieldSettings } from './controls';
import type { FieldRules } from './rules';

// spec/layout.yaml as the app reads it (tools/layoutRegistry.mjs says what may be in it), and what
// withLayout makes of it for a page.

export type FormNavigation = 'scroll' | 'tabs' | 'steps';
export type DetailTemplate = 'main-aside' | 'aside-main' | 'stacked';

/** How wide the page is, not the window: from which width each counts is in layout.css. */
export type Size = 'base' | 'md' | 'lg';
/** Columns out of 12. */
export type Span = number | Partial<Record<Size, number>>;

export type Scalar = string | number | boolean;

/** One test on another field, or on an attribute of the record. */
export interface Condition {
  field: string;
  /** This value, or any of these. */
  equals?: Scalar | Scalar[];
  not?: Scalar | Scalar[];
  filled?: boolean;
}

// ── blocks ──

export interface TextBlock { block: 'text'; title?: string; text: string }
/** A component of src/custom. */
export interface CustomBlock { block: 'custom'; component: string; title?: string; props?: Record<string, unknown> }

export type RecordBlock = { showWhen?: Condition } & (
  | { block: 'stats'; items?: string[] }
  | { block: 'key-value'; title: string; items: string[]; display?: 'rows' | 'grid' }
  | { block: 'entity-rows'; source: string; limit?: number }
  | { block: 'collection'; source: string }
  | { block: 'timeline' }
  | TextBlock
  | CustomBlock
);

export interface HomeLink { page?: string; create?: boolean; url?: string; label?: string; note?: string }

export type HomeBlock =
  | { block: 'metric'; page: string; title?: string; where?: Record<string, Scalar | Scalar[]>; note?: string }
  | { block: 'breakdown'; page: string; by: string; title?: string; values?: Scalar[] }
  | { block: 'recent'; page: string; by?: string; title?: string; limit?: number }
  | { block: 'links'; title?: string; items: HomeLink[] }
  | TextBlock
  | CustomBlock;

// ── the YAML ──

type Column<Items> = { span?: Span; sticky?: boolean } & Items;

export interface LayoutSection {
  key: string;
  title: string;
  description?: string;
  collapsed?: boolean;
  showWhen?: Condition;
  fields: (string | { field: string; span?: Span; showWhen?: Condition })[];
}

/** Where a record that was just created leads. */
export type AfterCreate = 'record' | 'list';

export interface PageLayout {
  statusField?: string;
  list?: {
    columns?: string[];
    filters?: string[];
    view?: 'table' | 'cards';
    pageSize?: number;
    /** A column, or `-column` for the largest or latest first. */
    sort?: string;
  };
  form?: {
    mode?: 'dialog' | 'page';
    navigation?: FormNavigation;
    afterCreate?: AfterCreate;
    hidden?: string[];
    /** Neither sections nor rows: the fields flow as the template lays them out. */
    sections?: LayoutSection[];
    rows?: Column<{ sections: LayoutSection[] }>[][];
    /** How the fields look and what they start with, by the path of each field. */
    controls?: Record<string, FieldSettings>;
    /** What the fields accept, by the path of each field. */
    rules?: Record<string, FieldRules>;
  };
  detail?: {
    rows?: Column<{ blocks: RecordBlock[] }>[][];
    template?: DetailTemplate;
    areas?: { top?: RecordBlock[]; main?: RecordBlock[]; aside?: RecordBlock[] };
    tabs?: { key: string; label: string; show: string[] }[];
    collections?: Record<string, { view?: 'table' | 'cards'; columns?: string[] }>;
  };
}

/** The Overview; without it the app shows what its API offers. */
export interface HomeLayout {
  title?: string;
  description?: string;
  rows: Column<{ blocks: HomeBlock[] }>[][];
}

export interface AppLayout {
  shell: { navigation: 'left' | 'top'; menu: { group?: string; paths: string[] }[]; aboutApi: boolean; account?: { signOut: string } };
  defaults?: {
    form?: { mode?: 'dialog' | 'page'; navigation?: FormNavigation; afterCreate?: AfterCreate };
    detail?: { template?: DetailTemplate };
  };
  pages?: { home?: HomeLayout } & Record<string, PageLayout>;
}

// ── arranged for a page (withLayout) ──

export type Spans = Record<Size, number>;

export interface ArrangedColumn<T> {
  /** Its place in the YAML, kept when others are not on screen. */
  key?: number;
  /** Absent in the columns of the template, which share the width by what is in them. */
  spans?: Spans;
  area?: 'main' | 'aside';
  sticky?: boolean;
  items: T[];
}

export interface ArrangedRow<T> {
  key?: number;
  template?: DetailTemplate;
  columns: ArrangedColumn<T>[];
}

export interface ArrangedSection extends Omit<LayoutSection, 'fields'> {
  fields: { field: string; spans: Spans; showWhen?: Condition }[];
}

/** A block of a record page with what the config of the page says about it. */
export type ArrangedBlock = { showWhen?: Condition } & (OverviewBlockConfig | { block: 'collection'; source: string } | TextBlock | CustomBlock);

export interface ArrangedDetail {
  rows: ArrangedRow<ArrangedBlock>[];
  /** Tab → the collections it stacks. */
  groups?: Record<string, string[]>;
  /** Collection → the tab that shows it, when that is not one of its own. */
  tabOf: Record<string, string>;
  /** The rows of the YAML hold everything there is to see: no tabs. */
  onePage?: boolean;
}

export interface ArrangedPage {
  statusField?: string;
  /** What the values of the status are called, where the layout says so. */
  statusLabels?: Record<string, string>;
  afterCreate: AfterCreate;
  /** Absent: a dialog nobody arranged. */
  form?: { mode: 'dialog' | 'page'; navigation: FormNavigation; rows: ArrangedRow<ArrangedSection>[] };
  detail: ArrangedDetail;
}
