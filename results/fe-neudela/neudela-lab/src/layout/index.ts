import { PAGES } from '../app/pages';
import type { FormConfig, OwnerConfig, ResourceConfig } from '../resource/types';
import { LAYOUT as raw } from './chosen';
import { valueLabels, withControls } from './controls';
import { arrangeDetail, arrangeRelated } from './detail';
import { arrangeForm } from './form';
import { arrangeList } from './list';
import { withRules } from './rules';
import type { ArrangedForm } from './types';

// Applies spec/layout.yaml to the generated page configs. The names in it were checked by
// tools/checkLayout.mjs, so lookups by name succeed here.

export const SHELL = raw.shell;

/** The Overview, if the layout has one. */
export const HOME = raw.pages?.home;

/** The attribute that shows as a status badge on a page, and what the layout calls the values of the attributes there. */
export const statusFieldOf = (page: string) => raw.pages?.[page]?.statusField;
export const valueLabelsOf = (page: string) => valueLabels(raw.pages?.[page]?.form?.controls);

/** The form of a nested resource: always a dialog, over the record it belongs to. */
export function nestedForm(form: FormConfig): ArrangedForm | undefined {
  const arranged = arrangeForm(form, {}, raw.defaults?.form);
  return arranged && { ...arranged, mode: 'dialog', size: arranged.size ?? 'auto' };
}

/** Where the records of a page belong, if nothing in the menu leads to their list: to those that have a tab with them. */
const ownersOf = (key: string, within: OwnerConfig[] = []) => (PAGES[key] && SHELL.hidden.includes(PAGES[key].path)
  ? within.filter((w) => raw.pages?.[w.page]?.detail?.related?.some((r) => r.page === key && (!r.by || r.by === w.by)))
  : []);

/** The columns of a board: the values of the status, called what the layout calls them. */
const boardOf = (key: string, attribute: string) => (PAGES[key]?.options[attribute] ?? []).map((o) => ({ value: o.value, label: valueLabelsOf(key)[attribute]?.[o.value] ?? o.label }));

export function withLayout(key: string, config: ResourceConfig): ResourceConfig {
  const page = raw.pages?.[key] ?? {};
  const form = config.form && withRules(withControls(config.form, page.form?.controls), page.form?.rules);
  const arranged = config.detail && arrangeDetail(config.detail, page, page.detail?.template ?? raw.defaults?.detail?.template ?? 'main-aside');
  return {
    ...config,
    list: {
      ...arrangeList(config.list, page),
      ...(page.list?.view === 'board' ? { board: { attribute: page.statusField!, values: boardOf(key, page.statusField!) } } : {}),
    },
    ...(form ? { form } : {}),
    ...(arranged ? { detail: arranged.detail } : {}),
    ...(config.related ? { related: arrangeRelated(config.related, page) } : {}),
    layout: {
      statusField: page.statusField,
      statusLabels: page.statusField ? valueLabels(page.form?.controls)[page.statusField] : undefined,
      afterCreate: page.form?.afterCreate ?? raw.defaults?.form?.afterCreate ?? 'record',
      form: form && arrangeForm(form, page, raw.defaults?.form),
      detail: arranged?.layout ?? { rows: [], tabOf: {} },
      result: page.result?.template ?? raw.defaults?.result?.template ?? 'main-aside',
      within: ownersOf(key, config.within),
    },
  };
}
