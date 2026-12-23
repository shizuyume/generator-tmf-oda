export interface LayoutNames {
  /** Menu pages in navigation order: page key → route. */
  menu: Record<string, string>;
  pages: Record<string, {
    attributes: string[];
    columns: string[];
    filters: string[];
    /** Form field → required; absent when the resource has no create form. */
    fields?: Record<string, boolean>;
    /** Every field of the form by path, those inside objects and lists too (`price.value`) → its kind. */
    inputs?: Record<string, string>;
    /** Text field → the most characters the API stores. */
    limits?: Record<string, number>;
    stats: string[];
    details: string[];
    collections: string[];
  }>;
}

export function checkLayout(layout: unknown, names: LayoutNames, schema: object): string[];
