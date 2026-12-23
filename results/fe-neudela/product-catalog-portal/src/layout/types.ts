import type { OverviewBlockConfig } from '../resource/types';
import type { FieldRules } from './rules';

// spec/layout.yaml as the app reads it (schema: spec/layout.schema.json).

export type FormNavigation = 'scroll' | 'tabs' | 'steps';
export type DetailTemplate = 'main-aside' | 'aside-main' | 'stacked';

export type LayoutBlock =
  | { block: 'stats'; items?: string[] }
  | { block: 'key-value'; title: string; items: string[] }
  | { block: 'entity-rows'; source: string }
  | { block: 'timeline' };

export interface LayoutSection {
  key: string;
  title: string;
  description?: string;
  collapsed?: boolean;
  fields: (string | { field: string; span: number })[];
}

export interface PageLayout {
  statusField?: string;
  list?: { columns?: string[]; filters?: string[] };
  form?: {
    mode?: 'dialog' | 'page';
    navigation?: FormNavigation;
    hidden?: string[];
    /** Absent: the fields flow as the template lays them out. */
    sections?: LayoutSection[];
    /** What the fields accept, by the path of each field. */
    rules?: Record<string, FieldRules>;
  };
  detail?: {
    template?: DetailTemplate;
    areas?: { top?: LayoutBlock[]; main?: LayoutBlock[]; aside?: LayoutBlock[] };
    tabs?: { key: string; label: string; show: string[] }[];
  };
}

export interface AppLayout {
  shell: { navigation: 'left' | 'top'; menu: { group?: string; paths: string[] }[] };
  defaults?: {
    form?: { mode?: 'dialog' | 'page'; navigation?: FormNavigation };
    detail?: { template?: DetailTemplate };
  };
  pages?: Record<string, PageLayout>;
}

// ── resolved against a page's config (withLayout) ──

export interface ResolvedSection extends Omit<LayoutSection, 'fields'> {
  fields: { field: string; span: number }[];
}

export interface ResolvedLayout {
  statusField?: string;
  form?: { mode: 'dialog' | 'page'; navigation: FormNavigation; sections: ResolvedSection[] };
  detail: {
    template: DetailTemplate;
    /** Blocks above the two areas; absent = the page's own stat strip. */
    top?: OverviewBlockConfig[];
    /** Tab → the collections it stacks. */
    groups?: Record<string, string[]>;
    /** Collection → the tab that shows it. */
    tabOf: Record<string, string>;
  };
}
