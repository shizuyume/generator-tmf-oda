import type { DialogSize } from '../components/form/FormDialog';
import type { OverviewBlockConfig, OwnerConfig } from '../resource/types';
import type { FieldSettings } from './controls';
import type { FieldRules } from './rules';

// spec/layout.yaml as the app reads it (tools/layoutRegistry.mjs says what may be in it), and what
// withLayout makes of it for a page.

export type FormNavigation = 'scroll' | 'tabs' | 'steps';
/** auto = a dialog, or a page of its own where that is too small (container.ts). */
export type FormMode = 'auto' | 'dialog' | 'page';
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

export type Period = 'day' | 'week' | 'month';

export type HomeBlock =
  | { block: 'metric'; page: string; title?: string; where?: Record<string, Scalar | Scalar[]>; note?: string; sum?: string; unit?: string; look?: 'plain' | 'filled' | 'accent' | 'ring' }
  | { block: 'trend'; page: string; by: string; title?: string; per?: Period; last?: number; until?: 'today' | 'latest'; sum?: string; unit?: string; chart?: 'columns' | 'line' | 'area' }
  | { block: 'ranking'; page: string; by: string; label?: string; title?: string; unit?: string; limit?: number }
  | { block: 'breakdown'; page: string; by: string; title?: string; values?: Scalar[]; chart?: 'bars' | 'columns' | 'donut' | 'stacked' }
  | { block: 'recent'; page: string; by?: string; title?: string; limit?: number; look?: 'list' | 'timeline' | 'tiles' }
  | { block: 'links'; title?: string; items: HomeLink[]; look?: 'list' | 'tiles' | 'buttons' }
  /** What there is to do for the user, on a page of work that is filled in (src/fill). */
  | { block: 'work'; page: string }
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

/** How a list shows its records on a wide screen: a column per status on a board, big rows in a feed. */
export type ListView = 'table' | 'cards' | 'board' | 'feed';

/** Where a record that was just created leads. */
export type AfterCreate = 'record' | 'list';

export interface PageLayout {
  statusField?: string;
  list?: {
    columns?: string[];
    filters?: string[];
    view?: ListView;
    pageSize?: number;
    /** A column, or `-column` for the largest or latest first. */
    sort?: string;
  };
  form?: {
    mode?: FormMode;
    /** Of a dialog. */
    size?: 'auto' | DialogSize;
    navigation?: FormNavigation;
    afterCreate?: AfterCreate;
    hidden?: string[];
    /** Neither sections nor rows: the form arranges itself, by what it is shown in. */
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
    /** Records of other pages that refer to this one, a tab each; `by` = the reference, when there is a choice; `first` = the tab that opens. */
    related?: { page: string; by?: string; label?: string; columns?: string[]; first?: boolean }[];
  };
  /** What was sent, on a page of work that is filled in (src/fill). */
  result?: { template?: DetailTemplate };
}

/** The Overview; without it the app shows what its API offers. */
export interface HomeLayout {
  look?: 'plain' | 'banner' | 'center';
  title?: string;
  description?: string;
  rows: Column<{ blocks: HomeBlock[] }>[][];
}

export interface AppLayout {
  shell: { navigation: 'left' | 'right' | 'top' | 'rail' | 'dock'; width: 'full' | 'centered'; menu: { group?: string; paths: string[] }[]; aboutApi: boolean; account?: { signOut: string }; /** Addresses of pages without a place in the menu. */ hidden: string[] };
  defaults?: {
    form?: { mode?: FormMode; size?: 'auto' | DialogSize; navigation?: FormNavigation; afterCreate?: AfterCreate };
    detail?: { template?: DetailTemplate };
    result?: { template?: DetailTemplate };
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

export interface ArrangedSection extends Omit<LayoutSection, 'fields' | 'title'> {
  /** Absent for the only one of a dialog, which has a title itself. */
  title?: string;
  /** Its only field is an object or a list, which says the title. */
  own?: boolean;
  fields: { field: string; spans: Spans; showWhen?: Condition }[];
}

export interface ArrangedForm {
  mode: FormMode;
  /** Absent: the dialog is as wide as the config says, and stays so. */
  size?: 'auto' | DialogSize;
  navigation: FormNavigation;
  /** Absent: the form arranges itself, by what it is shown in (container.ts). */
  rows?: ArrangedRow<ArrangedSection>[];
  /** Fields the layout leaves out. */
  hidden: string[];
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
  /** Absent: the dialog of the template, which nobody arranged. */
  form?: ArrangedForm;
  detail: ArrangedDetail;
  /** Where the answers of finished work are, next to what is known about it. */
  result: DetailTemplate;
  /** Records whose list is in no menu: the ones they are a tab of. */
  within?: OwnerConfig[];
}
