export interface LayoutNames {
  /** Menu pages in navigation order: page key → route. */
  menu: Record<string, string>;
  pages: Record<string, {
    attributes: string[];
    /** Column key → has a fixed width. */
    columns: Record<string, boolean>;
    filters: string[];
    /** Form field → required; absent when the resource has no create form. */
    fields?: Record<string, boolean>;
    stats: string[];
    details: string[];
    collections: string[];
  }>;
}

export function checkLayout(layout: unknown, names: LayoutNames, schema: object): string[];
