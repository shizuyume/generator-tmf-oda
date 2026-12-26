export interface LayoutNames {
  /** The tokens of neudela, which `theme.tokens` can give another value. */
  tokens: string[];
  /** Menu pages in navigation order: page key → route. */
  menu: Record<string, string>;
  pages: Record<string, {
    /** Attributes with one text or one choice each. */
    attributes: string[];
    dates: string[];
    columns: string[];
    filters: string[];
    /** What the list can be sorted by. */
    sorts: string[];
    /** The page has a button to create a record. */
    create: boolean;
    /** Form field → required; absent when the resource has no create form. */
    fields?: Record<string, boolean>;
    /** Every field of the form by path, those inside objects and lists too (`price.value`) → its kind. */
    inputs?: Record<string, string>;
    /** Text field → the most characters the API stores. */
    limits?: Record<string, number>;
    /** Number field → whether it takes whole numbers only, and the limits of the API. */
    numbers?: Record<string, { whole?: boolean; min?: number; max?: number }>;
    /** Attribute or field with a fixed list of values → those values. */
    options?: Record<string, string[]>;
    stats: string[];
    details: string[];
    /** Collection → the columns its table can have. */
    collections: Record<string, string[]>;
    /** Page whose records refer to this one → by which references. */
    related?: Record<string, string[]>;
  }>;
  /** The components of src/custom; unknown outside an app. */
  custom?: string[];
}

export function checkLayout(layout: unknown, names: LayoutNames): string[];

/** The layout as it is with one of its `themes`. */
export function withTheme<L extends object>(layout: L, theme: object): L;
/** The theme has a menu, defaults or pages of its own. */
export function arranges(theme: object): boolean;
