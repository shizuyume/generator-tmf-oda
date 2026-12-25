import { arrangeList } from '../layout/list';
import { isOneOf } from '../service/jsonpath';
import type { ListParams } from '../service/api';
import { readBy } from './expr';
import type { Expr } from './expr';
import { WORDS } from './text';
import type { RelatedConfig, ResourceConfig } from './types';
import { withGiven } from './useChoice';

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

/** What an expression says apart from these attributes; undefined = nothing. */
function without(names: string[], expr?: Expr): Expr | undefined {
  const about = (e: Expr) => readBy(e).some((name) => names.includes(name));
  if (!expr || !('parts' in expr)) return expr && !about(expr) ? expr : undefined;
  const parts = expr.parts.filter((p) => !about(p.expr));
  return parts.length > 0 ? { ...expr, parts } : undefined;
}

/** `config` = the page of the other records, as its layout arranges it. */
export function boundTo(parent: Parent, { by, columns, label }: RelatedConfig, config: ResourceConfig): ResourceConfig {
  const { service, list, form, layout } = config;
  // the column with this record would say the same in every row
  const others = list.columns.filter((c) => c.key !== by);
  const arranged = arrangeList(list, { list: { columns: columns ?? others.map((c) => c.key) } });
  const [first] = others.filter((c) => c.render !== 'file');
  const says = (path?: string) => path !== undefined && path.split('.')[0] !== by;
  const { mobileCard, card } = list;
  const title = says(mobileCard.title) ? mobileCard.title : first.key;
  // nobody looks for the name of the record they are at
  const params = [card.searchParam].flat();
  const left = params.filter(says);
  const nameOf = (param: string) => list.filterFields.find((f) => (f.param ?? f.key) === param)?.label;
  const searched = left.length === params.length ? {} : left.length > 0 ? {
    searchParam: left.length > 1 ? left : left[0],
    searchPlaceholder: WORDS.searchIn(card.noun[1], left.flatMap((p) => nameOf(p) ?? []).slice(0, 3), left.length),
  } : {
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
        id: says(mobileCard.id) && mobileCard.id !== title ? mobileCard.id : undefined,
        title,
        subtitle: without([by, title], mobileCard.subtitle),
      },
    },
    ...(form && field ? {
      form: {
        ...form,
        // filled in and fixed: the user reads it, and it is sent along
        description: `${'label' in field ? field.label : by}: ${parent.name}. ${form.description}`,
        fields: withGiven(form.fields.filter((f) => f !== field), (name) => (name === by ? parent.id : undefined)),
        guard: form.guard.filter((g) => !('required' in g) || says(g.required)),
      },
    } : {}),
    // a form that is a page stays over the record here (one in steps needs the page)
    ...(layout?.form && layout.form.navigation !== 'steps' ? { layout: { ...layout, form: { ...layout.form, mode: 'dialog' } } } : {}),
  };
}
