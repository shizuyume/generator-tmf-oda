import { arrangeList } from '../layout/list';
import { isOneOf } from '../service/jsonpath';
import type { ListParams } from '../service/api';
import { WORDS } from './text';
import type { RelatedConfig, ResourceConfig } from './types';

// The list of another page as a tab of a record: only the records that refer to it, and a new one does so too.

export interface Parent {
  id: string;
  name: string;
}

/** The query for the records that refer to `id`, besides whatever else is asked. */
export const referringTo = (by: string, id: string, params: ListParams = {}): ListParams => ({
  ...params,
  filter: [...[(params.filter as string | string[] | undefined) ?? []].flat(), `$[?(${isOneOf(`${by}.id`, [id])})]`],
});

/** `config` = the page of the other records, as its layout arranges it. */
export function boundTo(parent: Parent, { by, columns, label }: RelatedConfig, config: ResourceConfig): ResourceConfig {
  const { service, list, form, layout } = config;
  // the column with this record would say the same in every row
  const others = list.columns.filter((c) => c.key !== by);
  const arranged = arrangeList(list, { list: { columns: columns ?? others.map((c) => c.key) } });
  const [first] = others.filter((c) => c.render !== 'file');
  const says = (path?: string) => path !== undefined && path.split('.')[0] !== by;
  const { mobileCard, card } = list;
  const searched = says(card.searchParam) ? {} : {
    searchParam: list.filterFields.find((f) => f.key === first.key)?.param ?? first.key,
    searchPlaceholder: WORDS.searchBy(card.noun[1], first.label),
  };
  const field = form?.fields.find((f) => f.name === by);
  return {
    ...config,
    service: {
      ...service,
      list: (params, signal) => service.list(referringTo(by, parent.id, params), signal),
      ...(service.create ? { create: (body, key) => service.create!({ ...body, [by]: { id: parent.id } }, key) } : {}),
    },
    list: {
      ...arranged,
      card: { ...arranged.card, title: label, description: undefined, ...searched },
      filterFields: arranged.filterFields.filter((f) => f.key !== by),
      mobileCard: {
        ...mobileCard,
        id: says(mobileCard.id) ? mobileCard.id : undefined,
        title: says(mobileCard.title) ? mobileCard.title : first.key,
        subtitle: mobileCard.subtitle && 'path' in mobileCard.subtitle && !says(mobileCard.subtitle.path) ? undefined : mobileCard.subtitle,
      },
    },
    ...(form && field ? {
      form: {
        ...form,
        // filled in and fixed: the user reads it, and it is sent along
        description: `${'label' in field ? field.label : by}: ${parent.name}. ${form.description}`,
        fields: form.fields.filter((f) => f !== field),
        guard: form.guard.filter((g) => !('required' in g) || says(g.required)),
      },
    } : {}),
    // a form that is a page stays over the record here (one in steps needs the page)
    ...(layout?.form && layout.form.navigation !== 'steps' ? { layout: { ...layout, form: { ...layout.form, mode: 'dialog' } } } : {}),
  };
}
