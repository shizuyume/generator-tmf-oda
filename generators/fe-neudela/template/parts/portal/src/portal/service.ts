import { ApiError, apiGet, apiPost, apiSend } from '../service/api';
import type { ListParams, ListResponse } from '../service/api';
import { resourceService } from '../service/resource';
import { REFUSED } from '../service/text';
import { COMPONENTS, CURRENCY, REFUSALS, UNIT } from './components';
import { downMessage, heardFrom, isSilent, notHeardFrom } from './availability';
import { fieldsFor, fill, filtersFor, nameAt, putAt, readRecord, sortFor, splitId, valueAt, writeRecord } from './shape';
import type { Collection, Request, Shape } from './shape';

// The collections of every component, in the one form the pages know (service/resource.ts). A page need not know
// where the API keeps an attribute (shape.ts), that a step such as "cancel" is a request of its own, or that a
// component can be out of reach while the others are not.

/** How many, or what a number comes to, over all records; per value or per period (kontrak/bff-api.md, 4). */
export interface StatsQuery {
  sum?: string;
  by?: string;
  limit?: number;
  per?: 'day' | 'week' | 'month';
  date?: string;
  last?: number;
  /** `today`, `latest`, or a day. */
  until?: string;
  filter?: string | string[];
}
export interface StatsGroup {
  value: string | null;
  /** Of a reference: what it is called, and the class the API knows it by. */
  name?: string;
  type?: string;
  count: number;
  sum?: number;
}
export interface Stats {
  count: number;
  sum?: number;
  unit?: string;
  /** Records in another unit, which are not in the sum. */
  otherUnits?: number;
  groups?: StatsGroup[];
  rest?: { count: number; sum?: number };
  empty?: { count: number; sum?: number };
  /** From the oldest, those without anything as well. */
  periods?: { from: string; until: string; count: number; sum?: number }[];
  /** The same length just before, up to the same moment. */
  before?: { from: string; until: string; count: number; sum?: number };
}

type Rec = Record<string, any>;
const UNITS = { currency: CURRENCY, unit: UNIT };

for (const [code, sentence] of Object.entries(REFUSALS)) REFUSED[code] ??= sentence;

/** Where a component answers: `/api/flow/v1`. */
export const apiAt = (component: string): string => COMPONENTS[component].basePath;

/** The record as the API gave it, by the one the page has: what a change is based on. */
const RAW = new WeakMap<object, Rec>();
const read = (shape: Shape, raw: Rec): Rec => {
  const record = readRecord(shape, raw);
  RAW.set(record, raw);
  return record;
};

/** What a component could not do, told with the name of the one that did not answer. */
function told(component: string, shape: Shape | undefined, err: unknown): unknown {
  if (!(err instanceof ApiError)) return err;
  if (isSilent(err)) {
    // a component can answer that another one does not
    const other = err.problem === 'component-down' ? /^([a-z][a-z0-9]*) does not answer/.exec(err.detail)?.[1] : undefined;
    const silent = other && other in COMPONENTS ? other : component;
    notHeardFrom(silent);
    return new ApiError(err.kind, downMessage(silent), { status: err.status, detail: err.detail, problem: err.problem });
  }
  heardFrom(component);
  if (!shape || !err.problems) return err;
  const { kind, message, status, detail, problem, retryAfterMs } = err;
  return new ApiError(kind, message, { status, detail, problem, retryAfterMs, problems: err.problems.map((p) => ({ ...p, path: nameAt(shape, p.path) })) });
}

/** The body and the address of a request that is made of what was filled in. */
function made({ path, record, shape, fixed }: Request, values: Rec, about?: { id: string; name?: string }) {
  const all = record && about ? { ...values, [record]: { id: about.id, ...(about.name ? { name: about.name } : {}) } } : values;
  const { [record && path.includes(`{${record}}`) ? record : '']: _inPath, ...sent } = all;
  const body = writeRecord(shape, sent, UNITS);
  fill(body, fixed);
  return { address: path.replace(/\{\w+\}/, encodeURIComponent(about?.id ?? '')), body };
}

export function portalService<T = any, TCreate = any, TUpdate = any>({ component, path, shape, fixed, now = [], create, steps = {} }: Collection) {
  const plain = resourceService<any, any, any>(path);
  const base = apiAt(component);
  const own = path.slice(base.length);
  const heard = async <A>(asked: Promise<A>, about = shape): Promise<A> => {
    try {
      const answer = await asked;
      heardFrom(component);
      return answer;
    } catch (err) {
      throw told(component, about, err);
    }
  };
  const asRecord = (raw: any) => (shape && raw && typeof raw === 'object' ? read(shape, raw) : raw) as T;

  /** The question of a page in the words of the API. */
  const inApi = (params: ListParams = {}): ListParams => {
    if (!shape) return params;
    const { filter, sort, fields, ...others } = params;
    const filters = filtersFor(shape, filter as string | string[] | undefined);
    const sorted = sortFor(shape, sort as string | undefined);
    return { ...others, ...(filters.length ? { filter: filters } : {}), ...(sorted ? { sort: sorted } : {}), ...(fields ? { fields: fieldsFor(shape, fields) } : {}) };
  };
  const stamped = (body: Rec) => {
    for (const attribute of now) putAt(body, attribute, new Date().toISOString());
    return body;
  };

  return {
    path,
    component,
    async list(params?: ListParams, signal?: AbortSignal): Promise<ListResponse<T>> {
      const { data, ...answer } = await heard(plain.list(inApi(params), signal));
      return { ...answer, data: data.map(asRecord) };
    },
    get: async (id: string, signal?: AbortSignal): Promise<T> => asRecord(await heard(plain.get(splitId(id).id, signal))),
    async create(values: TCreate, key?: string): Promise<T> {
      if (!create) {
        if (!shape) return heard(plain.create(values, key));
        const body = writeRecord(shape, values as Rec, UNITS);
        fill(body, fixed);
        return asRecord(await heard(plain.create(stamped(body), key)));
      }
      if (create.door) {
        const { record } = await heard(apiPost<{ record: { id: string; name?: string } }>(create.path, writeRecord(create.shape, values as Rec, UNITS), key), create.shape);
        // it says which record came of it; whoever may make one but not read it goes on with that
        const kept = await plain.get(record.id).then(asRecord, () => record as T);
        return Object.assign(kept as Rec, { ...(values as Rec), ...(kept as Rec) }) as T;
      }
      const { address, body } = made(create, values as Rec);
      fill(body, fixed);
      const raw = await heard(apiPost<any>(`${base}${address}`, body, key), create.shape);
      // the form asks in words of its own (`items`), and looks in the answer for what was kept of them
      return Object.assign(asRecord(raw) as Rec, { ...readRecord(create.shape, raw), ...asRecord(raw) }) as T;
    },
    /** What the front door works out of a record before it is made, and that without making it. */
    told: create?.told,
    reckon: async (values: Rec, signal?: AbortSignal): Promise<Rec> => (await heard(apiSend<{ computed?: Rec }>('POST', create!.path, writeRecord(create!.shape, values, UNITS), { params: { try: '1' }, signal }), create!.shape)).computed ?? {},
    async patch(id: string, values: TUpdate, seen?: object): Promise<T> {
      if (!shape) return heard(plain.patch(id, values, seen));
      const raw = (seen && RAW.get(seen)) ?? await heard(plain.get(id));
      const body = writeRecord(shape, values as Rec, UNITS, raw);
      fill(body, Object.fromEntries(Object.entries(fixed ?? {}).filter(([at]) => at !== '@type')));
      return asRecord(await heard(plain.patch(id, Object.keys(body).length ? stamped(body) : body, raw)));
    },
    remove: (id: string) => heard(plain.remove(id)),
    /** Takes a step with a record; one that has a request of its own answers with the record as it is after that. */
    async act(id: string, action: string, values: Rec = {}, seen?: object, key?: string): Promise<T> {
      const step = steps[action];
      if (!step) return asRecord(await heard(plain.act(id, action, values, seen && (RAW.get(seen) ?? seen), key)));
      const name = seen && shape ? String(valueAt(seen, 'number') ?? valueAt(seen, 'name') ?? '') : undefined;
      const { address, body } = made(step, values, { id, name });
      const itself = address.startsWith(`${own}/`);
      const answer = await heard(apiSend<any>('POST', `${base}${address}`, body, { key, ...(itself ? { seen: seen && (RAW.get(seen) ?? seen) } : {}) }), step.shape);
      return itself && !step.answers ? asRecord(answer) : asRecord(await heard(plain.get(id)));
    },
    /** What can be done with a record now. Undefined to the pages when a service does not say: then its status decides. */
    actions: (id: string, signal?: AbortSignal) => heard(plain.actions(id, signal)),
    putFile: (id: string, attribute: string, file: Blob) => heard(plain.putFile(id, attribute, file)),
    removeFile: (id: string, attribute: string) => heard(plain.removeFile(id, attribute)),
    /** Numbers for the overview, over all records there are. */
    stats({ filter, ...query }: StatsQuery, signal?: AbortSignal): Promise<Stats> {
      const filters = shape ? filtersFor(shape, filter) : [filter ?? []].flat();
      const asked = Object.fromEntries(Object.entries({ ...query, filter: filters }).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v]));
      return heard(apiGet<Stats>(`${path}/stats`, asked as Record<string, string>, signal));
    },
  };
}
export type PortalService = ReturnType<typeof portalService>;
