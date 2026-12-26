import type { Action } from '../service/access';
import { at } from './expr';
import { WORDS } from './text';
import type { ActionConfig, ResourceConfig } from './types';

// Which steps a record can take now, for this user. The rights are in the config already (permitted.ts); here
// it is the status of the record, and, where the service has been asked, its answer (GET …/actions).

type Rec = Record<string, any>;

/** The steps that the screens made from records take: to fill in a form and check it, and to publish one. */
const ON_A_SCREEN = ['start', 'fill', 'submit', 'approve', 'revise', 'publish'];

/** The steps that are buttons of a record. */
const ownSteps = ({ actions = [], fill, builder }: ResourceConfig): ActionConfig[] => (fill || builder ? actions.filter((a) => !ON_A_SCREEN.includes(a.name)) : actions);

const statusOf = ({ status }: ResourceConfig, record: Rec) => (status ? String(at(record, status) ?? '') : '');

/** `answer` = what the service says can be done with the record; without one, the status decides. */
export function offered(config: ResourceConfig, record: Rec, answer?: string[]): ActionConfig[] {
  return ownSteps(config).filter((a) => (answer ? answer.includes(a.name) : !a.from || a.from.includes(statusOf(config, record))));
}

/** May it be edited, or deleted? A form that is published stays as it is. */
export function allows(config: ResourceConfig, record: Rec, action: 'update' | 'delete', answer?: string[]): boolean {
  if (answer) return answer.includes(action);
  return action !== 'update' || !config.builder || statusOf(config, record) === config.builder.draft.value;
}

/** The screen made from a record, and what this user opens it for. */
export interface Screen {
  form: 'fill' | 'build';
  purpose: 'work' | 'check' | 'view';
  label: string;
}

/**
 * `me` = the user's own record, which says whose work it is. Undefined when the service does not tell: then its
 * answer about the record does, and before that the right to fill in forms at all.
 */
export function screenOf(config: ResourceConfig, record: Rec, { me, answer }: { me?: string; answer?: string[] } = {}): Screen | null {
  const { fill, builder, form } = config;
  const status = statusOf(config, record);
  const can = (action: Action) => !!config.actions?.some((a) => a.name === action);
  if (builder) {
    return status === builder.draft.value && form?.edit && allows(config, record, 'update', answer)
      ? { form: 'build', purpose: 'work', label: WORDS.build }
      : { form: 'build', purpose: 'view', label: WORDS.form };
  }
  if (!fill) return null;
  const { open, filling, review, revise, done } = fill.status;
  const theirs = me === undefined ? !answer || ['start', 'fill', 'submit'].some((a) => answer.includes(a)) : String(at(record, `${fill.who}.id`)) === me;
  if ([open, filling, revise].includes(status) && theirs && can('fill')) return { form: 'fill', purpose: 'work', label: WORDS.work };
  if (status === review && (answer ? answer.includes('approve') : can('approve'))) return { form: 'fill', purpose: 'check', label: WORDS.check };
  // work that was called off, or is not sent yet, may have no result to look at
  return { form: 'fill', purpose: 'view', label: [review, revise, done].includes(status) ? WORDS.result : WORDS.form };
}

/**
 * What can be done with a record, the most important first: the screen made from it, what takes it further from
 * where it is, editing it, what is always possible, and last what cannot easily be undone.
 */
export function inOrder<T>({ screen, steps, edit, remove, step }: { screen: T[]; steps: ActionConfig[]; edit: T[]; remove: T[]; step: (action: ActionConfig) => T }): T[] {
  const further = steps.filter((a) => a.from && a.tone !== 'danger');
  const danger = steps.filter((a) => a.tone === 'danger');
  const others = steps.filter((a) => !further.includes(a) && !danger.includes(a));
  return [...screen, ...further.map(step), ...edit, ...others.map(step), ...danger.map(step), ...remove];
}

/** The attributes of a record these questions are about, for a list that only reads what it shows. */
export const askedOfRecord = ({ status, actions, fill }: ResourceConfig): string[] => [
  ...(actions && status ? [status] : []),
  ...(fill ? [fill.who] : []),
];
