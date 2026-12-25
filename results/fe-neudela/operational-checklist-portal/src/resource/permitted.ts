import type { Action } from '../service/access';
import type { ResourceConfig } from './types';

type Card = ResourceConfig['list']['card'];

/** A list without its create button, and without the words that point to it. */
export const withoutCreate = (card: Card): Card => (card.primaryAction ? { ...card, primaryAction: undefined, emptyBody: '' } : card);

/** The page without what the user may not do. */
export function permitted(config: ResourceConfig, may: (service: ResourceConfig['service'], action: Action) => boolean): ResourceConfig {
  const can = (action: Action) => may(config.service, action);
  const [read, create, update, remove] = [can('read'), can('create'), can('update'), can('delete')];
  const steps = config.actions?.filter((a) => can(a.name));
  if (read && create && update && remove && steps?.length === config.actions?.length) return config;
  const { list, form, detail, ...rest } = config;
  const actions = { 'open-detail': read, 'open-edit': read && update, 'confirm-delete': remove };
  return {
    ...rest,
    ...(steps ? { actions: steps } : {}),
    list: {
      ...list,
      subtitle: '', // it speaks of everything one can do there
      card: create ? list.card : withoutCreate(list.card),
      rowActions: list.rowActions.filter((a) => actions[a.action]),
      delete: remove ? list.delete : undefined,
    },
    ...(form && (create || update) ? { form: { ...form, edit: update ? form.edit : undefined } } : {}),
    ...(detail && read ? { detail } : {}),
  };
}
