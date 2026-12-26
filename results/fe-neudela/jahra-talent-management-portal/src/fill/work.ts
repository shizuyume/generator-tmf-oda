import { at } from '../resource/expr';
import type { FillConfig, ResourceConfig } from '../resource/types';
import { isOneOf } from '../service/jsonpath';

// Which work there is, asked of the list of the service.

export interface Task {
  id: string;
  /** Its number. */
  name: string;
  /** What it is called: the name of its form. */
  title: string;
  place: string[];
  status: string;
  due: string | null;
  opens: string | null;
  who: { id: string; name: string } | null;
}

const nameAt = (record: unknown, reference: string) => at(record, `${reference}.name`) as string | undefined;

function taskOf({ status, form, place, due, opens, who }: FillConfig, record: Record<string, any>): Task {
  const when = (attribute?: string) => (attribute ? (at(record, attribute) as string | undefined) ?? null : null);
  return {
    id: String(record.id),
    name: String(record.name ?? record.id),
    title: nameAt(record, form) ?? String(record.name ?? record.id),
    place: place.flatMap((p) => nameAt(record, p) ?? []),
    status: String(at(record, status.field) ?? ''),
    due: when(due),
    opens: when(opens),
    who: record[who] ?? null,
  };
}

/** What is asked for; all of it has to hold. */
export interface Wanted {
  status: (string | undefined)[];
  /** The id of whose it is; null = nobody's. */
  who?: string | null;
  /** Its time is not over: only then can it still be filled in. */
  open?: boolean;
}

export interface Tasks { tasks: Task[]; total: number }

/** The work that fits, what is due first at the top; `latest` turns it around. */
export async function listTasks({ service, fill }: ResourceConfig, { status, who, open }: Wanted, { limit, offset = 0, latest = false }: { limit: number; offset?: number; latest?: boolean }, signal?: AbortSignal): Promise<Tasks> {
  const { status: { field }, due, opens, closes, form, place, who: whose } = fill!;
  const tests = [
    isOneOf(field, status.filter((s) => s !== undefined)),
    ...(who === undefined ? [] : [who === null ? `@.${whose}.id==null` : isOneOf(`${whose}.id`, [who])]),
    ...(open && closes ? [`(@.${closes}==null || @.${closes}>'${new Date().toISOString()}')`] : []),
  ];
  const { data, total } = await service.list({
    offset,
    limit,
    fields: [...new Set(['id', 'name', field, due, opens, closes, form, ...place, whose])].filter(Boolean).join(','),
    filter: `$[?(${tests.join(' && ')})]`,
    ...(due ? { sort: latest ? `-${due}` : due } : {}),
  }, signal);
  return { tasks: data.map((r) => taskOf(fill!, r)), total };
}

/** The next piece of work that waits for a decision of this user, after this one. */
export async function nextToCheck(config: ResourceConfig, id: string, me: string | undefined): Promise<Task | undefined> {
  const { tasks } = await listTasks(config, { status: [config.fill!.status.review] }, { limit: 10 });
  for (const task of tasks) {
    if (task.id === id || task.who?.id === me) continue;
    // to see it is one right, to decide about it another
    if (!config.service.actions || (await config.service.actions(task.id)).includes('approve')) return task;
  }
  return undefined;
}
