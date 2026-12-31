import type { ListParams } from '../service/api';
import type { Expr } from './expr';
import type { ICONS } from '../app/icons';
import type { SortModel } from '../components/list-table/types';
import type { LookupMore, LookupOption } from '../service/lookupService';
import type { ArrangedPage, ListView, Scalar } from '../layout/types';

// A resource page described as data. The runtime in src/resource renders it; the generator
// writes one config per page (src/pages/<page>/config.ts) from the neudela-fe/v1 spec.

export type IconName = keyof typeof ICONS;

export interface IconRef {
  icon: IconName;
  size: number;
}

export interface ResourceService {
  /** Where the collection is under the API, `/category`: what permissions are named after. */
  path?: string;
  list: (params: ListParams, signal?: AbortSignal) => Promise<{ data: any[]; total: number }>;
  get?: (id: string, signal?: AbortSignal) => Promise<any>;
  /** Absent when the API has no create / delete operation for the resource. */
  create?: (body: any, key?: string) => Promise<unknown>;
  /** Partial update (TMF PATCH, JSON merge): only the changed attributes are sent. */
  patch?: (id: string, body: any, seen?: object) => Promise<unknown>;
  remove?: (id: string) => Promise<unknown>;
  /** Takes a step with a record (ActionConfig), and what steps the user can take with it now. */
  act?: (id: string, action: string, body?: object, seen?: object, key?: string) => Promise<any>;
  actions?: (id: string, signal?: AbortSignal) => Promise<string[]>;
  putFile?: (id: string, attribute: string, file: Blob) => Promise<unknown>;
  removeFile?: (id: string, attribute: string) => Promise<unknown>;
}

/** An attribute that holds the address of a file. */
export interface FileConfig {
  /** Media types: `image/jpeg`. */
  accept: string[];
  maxSizeKb?: number;
  /** It came with something else (a photo in a form), and can only be looked at. */
  fixed?: boolean;
}

/** The page of this app a related record is on. */
export interface RecordPage {
  page: string;
  /** The attribute may hold the record itself instead of a reference to it: that one is on no page. */
  orValue?: boolean;
}

export type LookupFn = (query: string, signal?: AbortSignal, more?: LookupMore) => Promise<LookupOption[]>;

// ── list ──

/** Cell renderers of the list and detail tables (see render.tsx). */
export type CellRender =
  | 'id-link'
  | 'primary'
  | 'primary-plain'
  | 'ellipsis'
  | 'mono'
  | 'mono-muted'
  | 'mono-plain'
  | 'count-badge'
  | 'datetime-stack'
  | 'ref-stack'
  /** All of a long text, with its own lines. */
  | 'lines'
  | 'two-lines'
  /** A small picture, or a link to another file. */
  | 'file'
  /** Lifecycle status badge (layout `statusField`). */
  | 'status';

export interface ColumnConfig extends Partial<RecordPage> {
  key: string;
  label: string;
  /** Every column but one flexible text column has a width (fixed table layout). */
  width?: number;
  sortable?: boolean;
  render: CellRender;
  /** Value shown (and used as title) instead of row[key]. */
  value?: Expr;
  /** Shown when the value is empty: em dash, or a muted placeholder text. */
  empty?: 'em-dash' | { text: string };
  /** count-badge: icon + noun. */
  badge?: { icon: IconName; one: string; many: string };
  file?: FileConfig;
}

export interface FilterFieldConfig {
  key: string;
  label: string;
  type: 'text' | 'date' | 'options';
  options?: { value: string; label: string }[];
  /** date: the attribute is a day, not a moment. */
  dayOnly?: boolean;
  param?: string;
  /** Embedded list the attribute belongs to (JSONPath `list[?( … )]`). */
  list?: string;
  placeholder?: string;
}

export interface RowActionConfig {
  key: string;
  label: string;
  /** "{field}" placeholders are filled from the row, e.g. "Delete {name}". */
  ariaLabel: string;
  icon: IconRef;
  tone: 'brand' | 'neutral' | 'danger';
  action: 'open-detail' | 'open-edit' | 'confirm-delete';
}

export interface ListConfig {
  breadcrumb: string[];
  title: string;
  subtitle: string;
  card: {
    title: string;
    description?: string;
    noun: [string, string];
    minTableWidth: number;
    buttonActionVariant: 'inline' | 'menu';
    rowLabel: string;
    searchPlaceholder: string;
    /** The attribute the search box looks in; of several, any may have the text. */
    searchParam: string | string[];
    emptyTitle: string;
    emptyBody: string;
    /** The create button; absent for a read-only resource. */
    primaryAction?: { label: string; icon: IconRef };
    refresh: boolean;
    /** On a phone the tools of the list are small, so that it begins on the first screen. */
    compact?: boolean;
    rowClick: 'open-detail' | 'none';
  };
  /** Row field → value read from the API item (raw values; formatting happens in the cell). */
  rowFrom: Record<string, Expr>;
  columns: ColumnConfig[];
  /** Columns a layout may pick besides `columns`; `from` reads the row value from the API item. */
  optionalColumns?: (ColumnConfig & { from: Expr })[];
  sortOptions: { key: string; label: string }[];
  filterFields: FilterFieldConfig[];
  rowActions: RowActionConfig[];
  /** How it opens (layout `list.view`, `pageSize`, `sort`); absent = a table of 10 in the order of the service. */
  view?: ListView;
  /** view board: the values of the status, a column each, in this order. */
  board?: { attribute: string; values: { value: string; label: string }[] };
  pageSize?: number;
  sort?: SortModel;
  mobileCard: {
    /** What stands above the title. */
    id?: string;
    title: string;
    /** Column key whose cell is shown as the card badge. */
    badge?: string;
    subtitle?: Expr;
    meta?: Expr;
  };
  /** The delete confirmation; absent when the resource cannot be deleted. */
  delete?: {
    title: string;
    /** "<strong>{field}</strong> rest" — the bold part is the row field. */
    strong: string;
    strongClassName?: string;
    text: string;
    confirmLabel: string;
    toast: string;
  };
}

// ── form ──

export interface Rule {
  message: string;
}

/** How many characters a text may have; a broken limit is told in the app's own words (src/text.ts). */
interface TextLimits {
  minLength?: number;
  maxLength?: number;
}

/** Another record with the same value: told while typing and asked about on save, or not accepted at all. */
export type Unique = 'warning' | 'error';

/** Not earlier (a number: not lower) than the field of this name next to it. */
export interface NotBefore extends Rule {
  field: string;
}

/** All options in sight, for a choice of a few. */
export type ChoiceLook = 'radio' | 'radio-cards' | 'segmented';

/** One of a fixed list of values. */
export interface Choice {
  value: string;
  label: string;
  description?: string;
}

/** The entries of another list of the same form are the options: the attribute each is known by, and the one with its name. */
export interface OptionsFrom {
  list: string;
  value: string;
  label?: string;
}

/** What can be chosen depends on the rest of the record, and the service says what that is (useChoice.ts). */
export interface ChoiceConfig {
  /** The collection the record is in: `checklist`. */
  of: string;
  /** The other relations of the record it depends on. */
  with: string[];
  /** Those of them that have to be chosen before this one, by what they are called in a sentence. */
  first?: { name: string; label: string }[];
  /** Those of them that no form asks for, as the service fills them in: of a record that is there, they are what they were. */
  kept?: string[];
  /** Set by the app: the step the form is for (absent: to create or to change a record), … */
  step?: string;
  /** … and what the record refers to that is not in the form, or not filled in: ids by relation. */
  given?: Record<string, string>;
}

/** A relation picked from its lookup (LOV): id + name, never typed. */
export interface RefFieldConfig {
  kind: 'ref';
  name: string;
  lookup: string;
  label: string;
  placeholder: string;
  required?: Rule;
  helperText?: string;
  /** The first item carries the group's "select at least one" error instead of its own rule. */
  groupRuleOnFirst?: boolean;
  /** Only for a relation of the record itself, not in a list. */
  choice?: ChoiceConfig;
}

/** One-value controls: usable at the top of a form, inside a group and inside a list item. `default` = what a new one starts with. */
export type ScalarFieldConfig =
  | (TextLimits & {
      kind: 'text' | 'url';
      name: string;
      label: string;
      ariaLabel: string;
      placeholder: string;
      required?: Rule;
      /** url: a full http(s) URL; text: the regular expression it has to match. */
      pattern?: Rule & { regex?: string };
      /** Top level only: compared with the other records of the resource. */
      unique?: Unique;
      default?: string;
      /** Muted line under the field (replaced by the error message when invalid). */
      helperText?: string;
      /**
       * An identifier of another system that has no lookup (no *Ref schema), typed by hand —
       * allowed by the generator's field policy. Relations never are: they come from a LOV.
       */
      manualId?: boolean;
    })
  | (TextLimits & {
      kind: 'textarea';
      name: string;
      label: string;
      placeholder: string;
      required?: Rule;
      pattern?: Rule & { regex: string };
      autoResize?: boolean;
      minRows: number;
      maxRows?: number;
      default?: string;
      helperText?: string;
    })
  | {
      /** A yes/no attribute: one checkbox (never a toggle — a toggle acts at once, a form submits). */
      kind: 'boolean';
      name: string;
      label: string;
      /** yes-no: two answers to choose from, so that "no" and "not answered" look different. */
      control?: 'yes-no';
      /** The API wants an answer: unticked is sent as false (an optional one nobody touched is not sent). */
      required?: boolean | Rule;
      default?: boolean;
      /** Muted line under the label. */
      description?: string;
    }
  | {
      /** A date (date-time attribute): popover date picker; the value is sent as ISO 8601 (start of the local day). */
      kind: 'date';
      name: string;
      /** The attribute is a day, not a point in time: it is sent as `2026-01-31`. */
      dayOnly?: boolean;
      label: string;
      placeholder: string;
      required?: Rule;
      /** First and last day accepted: `2026-01-31`, or `today`. */
      min?: string;
      max?: string;
      notBefore?: NotBefore;
      /** `2026-01-31`, or `today`. */
      default?: string;
      helperText?: string;
    }
  | {
      /** A point in time: a day and an hour, `2026-01-31T06:00` in the form; sent as ISO 8601. */
      kind: 'datetime';
      name: string;
      label: string;
      placeholder: string;
      required?: Rule;
      /** First and last point in time accepted: `now`, `2026-01-31T06:00`, or a whole day (`today`, `2026-01-31`). */
      min?: string;
      max?: string;
      notBefore?: NotBefore;
      /** `now`, `2026-01-31T06:00`, or the start of a day (`today`, `2026-01-31`). */
      default?: string;
      helperText?: string;
    }
  | {
      /** An hour of the day, `06:00`; sent as it is. */
      kind: 'time';
      name: string;
      label: string;
      placeholder: string;
      required?: Rule;
      /** First and last hour accepted: `06:00`, or `now`. */
      min?: string;
      max?: string;
      notBefore?: NotBefore;
      /** `06:00`, or `now`. */
      default?: string;
      helperText?: string;
    }
  | {
      /** A value from a fixed list (OAS enum, or `options` of the layout): a dropdown, unless `control` says otherwise. */
      kind: 'enum';
      name: string;
      label: string;
      placeholder: string;
      control?: ChoiceLook;
      options: Choice[];
      /** Then these are the options, as they are while the form is filled in. */
      optionsFrom?: OptionsFrom;
      required?: Rule;
      default?: string;
      helperText?: string;
    }
  | {
      /** A number attribute: numeric input; sent as a JSON number (payload `as: number`). */
      kind: 'number';
      name: string;
      label: string;
      placeholder: string;
      /** OAS type integer: whole numbers only. */
      integer?: boolean;
      /** Every number from `min` to `max` in sight, to pick one. */
      control?: 'rating';
      required?: Rule;
      min?: number;
      max?: number;
      notBefore?: NotBefore;
      default?: number;
      helperText?: string;
    }
  | {
      /** A free-form object / array attribute: JSON text, checked on entry, sent parsed (payload `as: json`). */
      kind: 'json';
      name: string;
      label: string;
      placeholder: string;
      /** What the text must parse to. */
      jsonType: 'object' | 'array';
      required?: Rule;
      helperText?: string;
    };

/** One object (TimePeriod, Money, TestCaseDefinition…): its attributes under one heading. */
export interface GroupFieldConfig {
  kind: 'group';
  name: string;
  label: string;
  hint: string;
  /** At least one of its fields has to be filled in. */
  required?: Rule;
  /** A large optional object starts closed. */
  collapsed?: boolean;
  /** A line under the heading. */
  helperText?: string;
  /** The object a new record starts with. The `default` of a field inside only counts once something else in the object is filled in. */
  default?: Record<string, Scalar>;
  fields: ScalarFieldConfig[];
}

/** What a list accepts, and says. Entries whose first `uniqueBy` path is empty are still being filled in. */
export interface ListLimits {
  /** Its entries are one choice each: they are picked together, not added one by one. */
  control?: 'checkboxes' | 'multi-select';
  /** A line under the heading. */
  helperText?: string;
  /** Paths within an entry; two entries with the same values there are one entry twice. */
  uniqueBy?: string[];
  /** Most entries. */
  maxItems?: number;
}

export type ItemFieldConfig =
  | RefFieldConfig
  | GroupFieldConfig
  | (TextLimits & {
      kind: 'value';
      name: string;
      /** Visible label (default "Value"). */
      label?: string;
      /** An identifier with no lookup, typed by hand (field policy) — see the text field's manualId. */
      manualId?: boolean;
      /** "{n}" = item number. */
      ariaLabel: string;
      placeholder: string;
      required: Rule;
      pattern?: Rule & { regex: string };
      default?: string;
      helperText?: string;
    })
  | ScalarFieldConfig
  | (ListLimits & {
      /** A list inside each item (an entry's own embedded list): one level deep. */
      kind: 'list';
      name: string;
      title: string;
      emptyText: string;
      addLabel: string;
      minItems?: MinItems;
      item: { title: string; removeLabel: string; grid?: 2 | 3; fields: Exclude<ItemFieldConfig, { kind: 'list' }>[] };
    });

/** At least `count` (default one) entries with `path`, any of them, filled in. */
export interface MinItems extends Rule {
  path: string | string[];
  count?: number;
}

export type FieldConfig =
  | ScalarFieldConfig
  /** A single relation (top-level *Ref / RefOrValue): one LOV picker. */
  | RefFieldConfig
  | GroupFieldConfig
  | (ListLimits & {
      kind: 'repeatable';
      name: string;
      section: { title: string; required?: boolean; hint: string };
      initialItems: number;
      minItems?: MinItems;
      emptyText?: string;
      item: {
        title: string;
        removeLabel: string;
        canRemove: 'more-than-one' | 'always';
        grid?: 2 | 3;
        fields: ItemFieldConfig[];
      };
      addLabel: string;
    });

/** datetime → ISO 8601; day and hour → `2026-01-31` and `06:00`, whatever else the service has with them. */
export type SentAs = 'number' | 'json' | 'datetime' | 'day' | 'hour';

/** Request body, key order = emit order. */
export type PayloadNode =
  | { const: string }
  /** `as`: number → a JSON number, json → the parsed JSON text. The others follow from the field (payload.ts); a config need not say them. */
  | { from: string; omitEmpty?: boolean; as?: SentAs }
  /** Items kept when any `keepWhen` path is filled; each becomes `item` (an object) or `each` (one value). */
  | { array: string; keepWhen: string[]; omitEmpty?: boolean; item: Record<string, PayloadNode> }
  | { array: string; keepWhen: string[]; omitEmpty?: boolean; each: PayloadNode }
  /**
   * A relation picked from a LOV. `with` = attributes of the relation itself (role, relationshipType),
   * read from the same form scope; `idOnly` = the related records have no name to send along.
   */
  | { lovRef: string; type: string; referredType: string; omitEmpty?: boolean; idOnly?: boolean; with?: Record<string, PayloadNode> }
  /** The time of saving, filled in by the app. */
  | { now: true }
  /** A value object built from the values under `object` (dropped when it comes out empty). */
  | { object: string; omitEmpty?: boolean; item: Record<string, PayloadNode> };

export interface FormConfig {
  formId: string;
  width: 'wide' | 'narrow';
  title: string;
  description: string;
  submitLabel: string;
  /** react-hook-form mode: submit (default) or touched (validate a field once it is left). */
  validateOn: 'submit' | 'touched';
  fields: FieldConfig[];
  /** Last check before the request (shown as an error toast). */
  guard: ({ required: string; message: string } | { anyItem: string; path: string; message: string })[];
  payload: Record<string, PayloadNode>;
  toast: string;
  /** The same dialog in edit mode (PATCH); absent when the API has no update operation. */
  edit?: EditFormConfig;
  /** The form of a new record, where making one asks for something else than what can be changed about it later. */
  making?: Omit<FormConfig, 'edit' | 'making'>;
}

export interface EditFormConfig {
  formId: string;
  /** "{field}" placeholders are filled from the record, e.g. "Edit {name}". */
  title: string;
  description: string;
  submitLabel: string;
  /** Form fields shown when editing: the update schema's (_MVO) subset of `fields`, by name. */
  fields: string[];
  /** Request attributes a PATCH may carry (the _MVO, without @type); only changed ones are sent. */
  payload: string[];
  toast: string;
  /** Toast when the form is saved unchanged (no request is made). */
  noChanges: string;
}

// ── detail ──

export interface StatItemConfig {
  key: string;
  label: string;
  icon: IconRef;
  value: Expr;
  hint: Expr;
  goTo?: string;
  ariaLabel?: Expr;
}

export interface RuleSideConfig {
  label: string;
  icon: IconRef;
  source: string;
  emptyText: string;
  title: Expr;
  variable: Expr;
  value: string;
  ids: { label: string; path: string }[];
}

export type OverviewBlockConfig =
  | { block: 'stats'; title: string; items: StatItemConfig[] }
  | {
      block: 'rule-flow';
      title: string;
      count: Expr;
      viewAll: { label: string; goTo: string };
      when: RuleSideConfig;
      then: RuleSideConfig;
    }
  | {
      block: 'entity-rows';
      title: string;
      source: string;
      viewAll: { label: string; goTo: string };
      emptyText: string;
      icon: IconRef;
      itemTitle: Expr;
      subtitle: Expr;
      meta: string;
      /** Entries shown; the rest is behind "View all". */
      limit?: number;
      to?: EntryPage;
    }
  | {
      block: 'timeline';
      title: string;
      items: { key: string; path: string; icon: IconRef; title: string }[];
    }
  | {
      block: 'key-value';
      title: string;
      /** In the main column: the value under its label, several next to each other. */
      wide?: boolean;
      items: KeyValueItemConfig[];
    };

/** One attribute; `value` (an Expr) formats it, e.g. { yesNo } for a boolean or { dateTime } for a date. */
export interface KeyValueItemConfig extends Partial<RecordPage> {
  label: string;
  path: string;
  mono?: boolean;
  link?: boolean;
  value?: Expr;
  file?: FileConfig;
}

/** Where the title of an entry leads. `at` = the reference inside it; absent: the entry is one. */
export type EntryPage = RecordPage & { at?: string };

/** One line of an entity card; `refOf` expands into every attribute of a TMF *Ref. */
export type CardFieldConfig =
  | { label: string; value: Expr; mono?: boolean }
  | { refOf: string; role: string };

export interface CollectionConfig {
  tab: string;
  source: string;
  title: string;
  count: { one: string; many: string };
  search: { label: string; placeholder: string };
  defaultView: 'card' | 'table';
  card: { icon: IconRef; title: Expr; subtitle: Expr; fields: CardFieldConfig[]; to?: EntryPage };
  columns: ColumnConfig[];
  /** Columns a layout may pick besides `columns`. */
  optionalColumns?: ColumnConfig[];
}

/**
 * A resource nested under this one (OAS `/parent/{id}/child`): one tab of the record page holds
 * its list, and its rows open its own record page (breadcrumbs through the parent).
 */
export interface NestedConfig {
  /** Tab key (in DetailConfig.tabs) that shows the nested list. */
  tab: string;
  /** The child collection, bound to the open parent record. */
  service: (parentId: string) => ResourceService;
  lookups: Record<string, LookupFn>;
  list: ListConfig;
  form?: FormConfig;
  detail?: DetailConfig;
}

export interface DetailConfig {
  idPrefix: string;
  tabsAriaLabel: string;
  breadcrumbRoot: string;
  /**
   * `title` = the attribute that names a record, `titleFrom` = what does where one attribute cannot;
   * the id stands in when it is empty. `recordId` = shown next to it, to be copied.
   */
  header: { title: string; titleFrom?: Expr; recordId?: string; description?: string };
  loadingText: string;
  notFound: { title: string; alertTitle: string; alertDescription: string };
  tabs: { key: string; label: string; icon: IconRef; count?: string }[];
  overview: {
    stats: { label: string; items: StatItemConfig[] };
    main: OverviewBlockConfig[];
    aside: OverviewBlockConfig[];
  };
  collections: CollectionConfig[];
  /** Resources nested under this one, each in its own tab. */
  nested?: NestedConfig[];
}

// ── what only some services have: steps, forms made from records, the access matrix ──
// (generators/be-go/docs/app-contract.md)

/** A step a record can take: a button on its page and in the menu of its row. */
export interface ActionConfig {
  /** Its address under the record, and its name in the permissions. */
  name: string;
  label: string;
  icon?: IconRef;
  tone?: 'brand' | 'neutral' | 'danger';
  /** Values of the status it is offered at; absent = any. */
  from?: string[];
  /** What the user fills in before it is done, and how that is sent. */
  form?: Pick<FormConfig, 'fields' | 'payload'>;
  /** Asks why; the answer is kept in the history of the record. */
  reason?: { label: string; required?: boolean; maxLength: number };
  /** What it does, said before it is done. */
  confirm?: string;
  toast: string;
  /** It makes a new record, which opens. */
  copy?: boolean;
}

/** Records of another page that refer to this one, as a tab of its own. */
export interface RelatedConfig {
  /** In the address and in the layout. */
  key: string;
  page: string;
  /** Their reference to this record. */
  by: string;
  label: string;
  /** The columns the layout picked for the tab; absent = those of the list of that page. */
  columns?: string[];
  /** Its tab comes before the others, and is the one that opens. */
  first?: boolean;
  /** The config of that page, read when it is needed. */
  load: () => Promise<{ config: ResourceConfig }>;
}

/** A page with records these ones belong to: `by` = their reference, `tab` = where they are there. */
export interface OwnerConfig { page: string; by: string; tab: string }

/**
 * The records are the items of an access review: what somebody could do when it began, to be decided one after
 * the other (src/access). All names are attributes of an item.
 */
export interface ReviewConfig {
  /** Texts that say whose access it is, and what it was. */
  person?: string;
  role?: string;
  rights?: string;
  place?: string;
  work?: string;
  /** What deserves a second look: a list, and the attribute of its entries that says what it is. */
  indicators?: { list: string; code: string; labels: Record<string, string> };
  /** The reference to who decides. */
  reviewer: string;
  decision: string;
  undecided: string;
  /** The one decision that needs no note. */
  fine: string;
  decisions: { value: string; label: string }[];
  note: string;
  followUp?: string;
  /** The reference to the grant, and the page it is on: where something is done about it. */
  grant?: { field: string; page: string };
  /** The steps that write down the decision, and what became of it. */
  steps: { decide: string; follow?: string };
  /** The review itself is open while its attribute has this value. */
  open: { field: string; value: string };
  /** Its page, the reference of an item to it, and until when it is to be done. */
  period: { page: string; by: string; due?: string };
}

/** The record is work to do: a form, made from another record, that somebody fills in (src/fill). */
export interface FillConfig {
  status: { field: string; open: string; filling: string; review?: string; revise?: string; done: string };
  opens?: string;
  due?: string;
  closes?: string;
  /** The reference to the form; its name is what the work is called. */
  form: string;
  /** References that say where. */
  place: string[];
  who: string;
}

/** The records are the people who sign in. */
export interface LoginConfig {
  name: string;
  photo?: string;
  /** The action that gives one a new password. */
  reset: string;
  /** Who has these values can sign in. */
  active: Record<string, Scalar>;
  /** The page with the roles people have: `by` = their reference to the person, `until` = when one ends. */
  grants: { page: string; by: string; until?: string };
}

/** The record is such a form: its lists are put together on a page of their own (src/builder). */
export interface BuilderConfig {
  lists: Record<'sections' | 'fields' | 'options' | 'files' | 'rules' | 'conditions', string>;
  /** Only then may it be changed. */
  draft: { field: string; value: string };
  /** The attributes that have to be filled in before it can be published. */
  needs: string[];
}

export interface ResourceConfig {
  service: ResourceService;
  lookups: Record<string, LookupFn>;
  list: ListConfig;
  /** Absent for a resource without a create operation. */
  form?: FormConfig;
  detail?: DetailConfig;
  /** Arrangement from spec/layout.yaml (withLayout); absent = the template's own layout. */
  layout?: ArrangedPage;
  /** The attribute that says how far a record is: what `from` of the actions is about. */
  status?: string;
  /** Absent: a record is only edited and deleted, and the service has no list of what can be done with it now. */
  actions?: ActionConfig[];
  related?: RelatedConfig[];
  within?: OwnerConfig[];
  fill?: FillConfig;
  builder?: BuilderConfig;
  /** The records are roles: the collection that keeps what each may do, which is set in a table (src/access). */
  matrix?: string;
  review?: ReviewConfig;
  login?: LoginConfig;
}
