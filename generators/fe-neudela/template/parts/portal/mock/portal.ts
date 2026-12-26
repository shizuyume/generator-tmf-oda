/**
 * All components of the application behind one address, for `npm run dev:mock`: what the entry of the application
 * does (who asks, whether they may, a component that does not answer), and what the services of TMF components do
 * besides keeping records (their steps, numbers for charts). Dev-server middleware only: never part of the app.
 *
 * Records are kept as the API has them (mock/mockApi.ts answers for them). The examples are written in the names of
 * the pages and put in their places by the same rules the app reads and writes by (src/portal/shape.ts).
 * State resets on restart.
 */
import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { fill, putAt, readRecord, splitId, valueAt, writeRecord } from '../src/portal/shape.ts';
import type { Fixed, Shape, Units } from '../src/portal/shape.ts';
import { parseJsonPath } from './mockApi.ts';
import type { MockSpec } from './mockApi.ts';
import { panel } from './panel.ts';

type Rec = Record<string, any>;

/** A step of a record: its address, what it is asked, and what becomes of the status of the records it is about. */
export interface MockStep {
  name: string;
  /** `/productOrder/{record}/hold`, or the collection a request of its own makes a record in. */
  path: string;
  /** The place of the record it is about in the request; in `path` when it is `record`. */
  record?: string;
  /** It makes a record in this collection, with this status. */
  makes?: { collection: string; to?: string };
  /** The record it is about: its collection, the statuses it may have, and the one it gets. */
  changes?: { collection: string; from: string[]; to: string };
  fixed?: Fixed;
  permission: string;
}
export interface MockCollection {
  /** `order.productOrder` */
  page: string;
  path: string;
  type?: string;
  shape: Shape;
  fixed?: Fixed;
  /** Where its status is. */
  status?: string;
  /** Attributes a new record has the time of. */
  made: string[];
  /** Where its number is, when the service gives it one. */
  number?: string;
  /** What has to be there. */
  required: string[];
  items: Rec[];
}
export interface MockComponent {
  id: string;
  title: string;
  base: string;
  collections: MockCollection[];
  steps: MockStep[];
}
export interface PortalMock {
  name: string;
  units: Units;
  /** The component people sign in to, and the one with the processes. */
  people?: { id: string; base: string };
  flow?: { id: string; base: string; title: string };
  tmf: MockComponent[];
  /** For mockApi: every component but the one with the processes. */
  components: MockSpec[];
}
/** What the processes of the application take part in. */
export interface Processes { onChange?: (event: { page: string; kind: 'created' | 'changed'; record: Rec; by: { id: string; name: string } | null }) => void }

// ── what can be tried ──

export interface State {
  /** Components that do not answer. */
  down: string[];
  /** Milliseconds every answer takes longer. */
  slow: number;
}
export const state: State = { down: [], slow: 0 };

// ── answers ──

export function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (body === undefined) {
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}
export function refuse(res: ServerResponse, status: number, message: string, more: Rec = {}, headers: Record<string, string> = {}): void {
  send(res, status, { code: String(status), reason: STATUS_CODES[status], message, status: String(status), '@type': 'Error', ...more }, headers);
}
export async function bodyOf(req: IncomingMessage): Promise<Rec> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

export interface Who { id: string; name: string; roles: string[]; roleIds: string[]; components: Record<string, Record<string, string[]>>; mustChangePassword: boolean }

/** Who asks, by the cookie the browser sent; null = nobody is signed in. */
export async function whoAsks(req: IncomingMessage, people: PortalMock['people']): Promise<Who | null> {
  if (!people) return { id: 'demo', name: 'Demo', roles: [], roleIds: [], components: {}, mustChangePassword: false };
  const answer = await fetch(`http://127.0.0.1:${req.socket.localPort}${people.base}/access`, { headers: { cookie: req.headers.cookie ?? '' } });
  if (!answer.ok) return null;
  const { user, roles, roleIds, components, mustChangePassword } = await answer.json() as Rec;
  return { id: user.id, name: user.name, roles, roleIds, components, mustChangePassword };
}

// ── examples ──

/** `-3d 09:12`, `+2d`, `-40m`: a moment from now on, so that the examples never grow old. */
export function momentOf(text: string, now = new Date()): string | null {
  const [, much, unit, clock] = /^([+-]\d+)([dhm])(?: (\d\d:\d\d))?$/.exec(text) ?? [];
  if (!much) return null;
  const at = new Date(now);
  if (unit === 'd') at.setDate(at.getDate() + Number(much));
  else at.setTime(at.getTime() + Number(much) * (unit === 'h' ? 3_600_000 : 60_000));
  if (clock) at.setHours(Number(clock.slice(0, 2)), Number(clock.slice(3)), 0, 0);
  // what was done today was not done later today
  if (Number(much) <= 0 && at > now) at.setTime(now.getTime() - 60_000 * (1 + (Number(clock?.slice(3) ?? 0) % 50)));
  return at.toISOString();
}
const dated = (value: any): any => {
  if (typeof value === 'string') return momentOf(value) ?? value;
  if (Array.isArray(value)) return value.map(dated);
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dated(v)])) : value;
};

/** An example in the names of the pages, as the API would have it. */
export function recordOf(collection: MockCollection, base: string, example: Rec, units: Units): Rec {
  const { id: given, ...values } = dated(example);
  const body = writeRecord(collection.shape, values, units);
  const id = given ?? body.id ?? randomUUID();
  fill(body, collection.fixed);
  return { id, href: `${base}${collection.path}/${id}`, ...body, ...(collection.type ? { '@type': collection.type } : {}) };
}

// ── numbers for charts ──

const dayOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function periodOf(text: string, per: string): string {
  const date = new Date(text);
  if (per === 'month') return dayOf(new Date(date.getFullYear(), date.getMonth(), 1));
  return dayOf(per === 'week' ? new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)) : date);
}

/** `by`, `per` with `date`, and `sum`, as the services count them (GET /<collection>/stats). */
export function statsOf(records: Rec[], params: URLSearchParams): Rec[] {
  const [by, per, date, sum] = ['by', 'per', 'date', 'sum'].map((k) => params.get(k) ?? undefined);
  const limit = Number(params.get('limit') ?? 0) || Infinity;
  /** `items.product` is about the rows of a list; a record counts once for each of them. */
  const list = [by, sum].map((p) => p?.split('.')[0]).find((name) => name && records.some((r) => Array.isArray(r[name])));
  const inRow = (path: string | undefined) => !!list && !!path?.startsWith(`${list}.`);
  const groups = new Map<string, Rec>();
  for (const record of records) {
    const at = date && record[date];
    if (per && date && !at) continue;
    const from = per && at ? periodOf(at, per) : undefined;
    const rows: Rec[] = inRow(by) || inRow(sum) ? record[list!] ?? [] : [record];
    for (const row of rows) {
      const own = (path?: string) => (path === undefined ? undefined : inRow(path) ? row[path.slice(list!.length + 1)] : record[path]);
      const value = own(by);
      const key = value && typeof value === 'object' ? String(value.id) : value === undefined ? '' : String(value);
      const id = `${from ?? ''} ${key}`;
      const group = groups.get(id) ?? groups.set(id, {
        ...(by ? { value: key === '' ? null : key, ...(value?.name ? { name: value.name } : {}) } : {}), ...(from ? { from } : {}), count: 0, ...(sum ? { sum: 0 } : {}),
      }).get(id)!;
      group.count += 1;
      if (sum) group.sum += Number(own(sum)) || 0;
    }
  }
  const out = [...groups.values()];
  if (per) out.sort((a, b) => a.from.localeCompare(b.from));
  else out.sort((a, b) => (sum ? b.sum - a.sum : b.count - a.count));
  return out.slice(0, limit);
}

// ── the entry ──

const ACTIONS: Record<string, string> = { POST: 'create', PATCH: 'update', DELETE: 'delete' };

/** `ORD-202612-00041` → the one after it. */
const next = (last: string) => last.replace(/(\d+)$/, (n) => String(Number(n) + 1).padStart(n.length, '0'));

export function portalGuard(mock: PortalMock, processes?: Processes): Plugin {
  const { people, flow, tmf } = mock;
  const bases = [...tmf.map(({ id, base }) => ({ id, base })), ...(people ? [people] : []), ...(flow ? [flow] : [])];
  const versions = new Map<string, number>();

  /** What the pages would have of a record. */
  const seen = (c: MockCollection, item: Rec) => ({ ...readRecord(c.shape, item), id: item.id });

  function made(component: MockComponent, c: MockCollection, body: Rec, to: string | undefined): Rec {
    const now = new Date().toISOString();
    const last = c.number && c.items.map((x) => String(valueAt(x, c.number!) ?? '')).filter((n) => /\d$/.test(n)).sort().at(-1);
    const number = last && next(last);
    const id = c.number === 'id' && number ? number : randomUUID();
    const record: Rec = { id, href: `${component.base}${c.path}/${id}`, ...body, ...(c.type ? { '@type': c.type } : {}) };
    if (c.number && c.number !== 'id' && number) putAt(record, c.number, number);
    for (const attribute of c.made) if (valueAt(record, attribute) === undefined) putAt(record, attribute, now);
    if (to && c.status) putAt(record, c.status, to);
    fill(record, c.fixed);
    c.items.unshift(record);
    return record;
  }

  /** A step, or a request that makes a record. `false` = nothing of the kind. */
  function step(component: MockComponent, rel: string, body: Rec, res: ServerResponse, by: Who): boolean {
    for (const s of component.steps) {
      const m = new RegExp(`^${s.path.replace(/\{\w+\}/, '([^/]+)')}/?$`).exec(rel);
      if (!m) continue;
      const about = s.changes && component.collections.find((c) => c.path === s.changes!.collection)!;
      const id = m[1] ? decodeURIComponent(m[1]) : s.record && String(valueAt(body, s.record)?.id ?? '');
      const record = about && about.items.find((x) => x.id === id);
      if (about && !record) {
        refuse(res, m[1] ? 404 : 422, `${s.record ?? 'the record'} references ${id}, which does not exist`);
        return true;
      }
      const status = about?.status && String(valueAt(record, about.status) ?? '');
      if (record && s.changes!.from.length && !s.changes!.from.includes(status!)) {
        refuse(res, 409, `not possible while the status is ${status}`, { problem: 'status' });
        return true;
      }
      if (record && about!.status) {
        putAt(record, about!.status, s.changes!.to);
        versions.set(record.id, (versions.get(record.id) ?? 0) + 1);
        if ('lastUpdate' in about!.shape) record.lastUpdate = new Date().toISOString();
      }
      const target = s.makes && component.collections.find((c) => c.path === s.makes!.collection)!;
      const missing = target && s.path === target.path ? target.required.filter((k) => body[k] === undefined && !target.made.includes(k)) : [];
      if (missing.length) {
        refuse(res, 400, missing.map((k) => `${k} is required`).join('; '), { errors: missing.map((path) => ({ path, code: 'required', message: 'is required' })) });
        return true;
      }
      if (target) fill(body, s.fixed);
      const answer = target ? made(component, target, body, s.makes!.to) : record!;
      if (record) processes?.onChange?.({ page: about!.page, kind: 'changed', record: seen(about!, record), by });
      if (target) processes?.onChange?.({ page: target.page, kind: 'created', record: seen(target, answer), by });
      send(res, target ? 201 : 200, answer, { ETag: `"${versions.get(answer.id) ?? 0}"`, 'X-Action-Id': randomUUID() });
      return true;
    }
    return false;
  }

  /** Which steps a record can take, for this person. */
  function possible(component: MockComponent, c: MockCollection, record: Rec, may: string[]): string[] {
    const status = c.status && String(valueAt(record, c.status) ?? '');
    const steps = component.steps.filter((s) => s.changes?.collection === c.path && (!s.changes.from.length || s.changes.from.includes(status!)));
    return [...['update', 'delete'].filter((a) => may.includes(a)), ...steps.map((s) => s.name)];
  }

  async function answer(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const where = bases.find(({ base }) => url.pathname === base || url.pathname.startsWith(`${base}/`));
    if (!where) return false;
    if (state.slow) await new Promise((r) => { setTimeout(r, state.slow); });
    if (state.down.includes(where.id)) {
      refuse(res, 503, `${where.id} does not answer`, { problem: 'component-down', component: where.id }, { 'Retry-After': '1' });
      return true;
    }
    const rel = url.pathname.slice(where.base.length) || '/';
    if (where.id === people?.id) {
      if (['/access', '/session'].includes(rel)) everywhere(res, people);
      return false;
    }
    const who = await whoAsks(req, people);
    if (!who) {
      refuse(res, 401, 'Invalid or missing credentials', { problem: 'session' });
      return true;
    }
    if (who.mustChangePassword) {
      refuse(res, 403, 'The temporary password has to be changed first', { problem: 'password-change' });
      return true;
    }
    const component = tmf.find((c) => c.id === where.id);
    if (!component) return false; // the processes know their own rights
    const [, name, id, more] = rel.split('/').map(decodeURIComponent);
    const collection = component.collections.find((c) => c.path === `/${name}`);
    if (!collection) return false;
    const may = who.components[component.id]?.[name] ?? [];
    const isStep = req.method === 'POST' && component.steps.some((s) => new RegExp(`^${s.path.replace(/\{\w+\}/, '[^/]+')}/?$`).test(rel));
    const right = isStep ? component.steps.find((s) => new RegExp(`^${s.path.replace(/\{\w+\}/, '[^/]+')}/?$`).test(rel))!.permission.split(':').slice(1) : [name, req.method === 'GET' ? (id && id !== 'stats' ? 'read' : 'list') : ACTIONS[req.method ?? '']];
    if (!(who.components[component.id]?.[right[0]] ?? []).includes(right[1])) {
      refuse(res, 403, `Missing permission ${component.id}:${right.join(':')}`);
      return true;
    }
    if (req.method === 'GET' && id === 'stats') {
      const tests = url.searchParams.getAll('filter').filter(Boolean).map(parseJsonPath);
      send(res, 200, statsOf(collection.items.filter((item) => tests.every((t) => t(item))).map((item) => seen(collection, item)), url.searchParams));
      return true;
    }
    if (req.method === 'GET' && more === 'actions') {
      const record = collection.items.find((x) => x.id === id);
      if (record) send(res, 200, possible(component, collection, record, may));
      else refuse(res, 404, `${name} ${id} not found`);
      return true;
    }
    if (req.method !== 'POST') return false;
    const body = await bodyOf(req).catch(() => null);
    if (!body) refuse(res, 400, 'Invalid JSON body');
    else if (!step(component, rel, body, res, who)) {
      const missing = collection.required.filter((k) => body[k] === undefined && !collection.made.includes(k));
      if (id) refuse(res, 404, `Unknown resource ${rel}`);
      else if (missing.length) refuse(res, 400, missing.map((k) => `${k} is required`).join('; '), { errors: missing.map((path) => ({ path, code: 'required', message: 'is required' })) });
      else {
        const record = made(component, collection, body, undefined);
        processes?.onChange?.({ page: collection.page, kind: 'created', record: seen(collection, record), by: who });
        send(res, 201, record, { ETag: '"0"' });
      }
    }
    return true;
  }

  /** The rights in the answer of the component people sign in to, by component: `order:productOrder` is one of them there. */
  function everywhere(res: ServerResponse, { id }: { id: string }): void {
    const end = res.end.bind(res) as (body?: unknown) => ServerResponse;
    res.end = ((body?: unknown) => {
      if (typeof body !== 'string' || res.statusCode !== 200) return end(body);
      const { permissions = {}, ...who } = JSON.parse(body) as Rec;
      if (!who.user) return end(body);
      const components: Record<string, Record<string, string[]>> = {};
      const own: Record<string, string[]> = {};
      for (const [key, actions] of Object.entries(permissions as Record<string, string[]>)) {
        const [component, collection] = key.includes(':') ? key.split(':') : [id, key];
        (components[component] ??= {})[collection] = actions;
        if (component === id) own[collection] = actions;
      }
      return end(JSON.stringify({ ...who, roleIds: who.roleIds ?? rolesOf(who.user.id), permissions: own, components }));
    }) as typeof res.end;
  }
  const definition = mock.components.find((c) => c.apiBase === people?.base)?.domain;
  function rolesOf(person: string): string[] {
    const { grant } = definition.access;
    const of = (name: string) => { const r = definition.resources.find((x: Rec) => x.name === name); return `/${r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1)}`; };
    const held = mock.components.find((c) => c.apiBase === people!.base)!.resources.find((r) => r.path === of(grant.resource))!.items;
    return [...new Set(held.filter((g) => g[grant.user]?.id === person && !(g[grant.until] && g[grant.until] <= new Date().toISOString())).map((g) => String(g[grant.role].id)))];
  }

  return {
    name: `${mock.name}:mock-entry`,
    configureServer(server) {
      server.middlewares.use((req, res, go) => {
        const url = new URL(req.url ?? '/', 'http://mock.local');
        if (url.pathname.startsWith('/__mock/')) {
          panel.answer(mock, req, res, url).catch((err: unknown) => refuse(res, 500, String(err)));
          return;
        }
        answer(req, res, url).then((done) => { if (!done) go(); }, (err: unknown) => { server.config.logger.error(String(err instanceof Error ? err.stack : err)); refuse(res, 500, 'Mock error'); });
      });
    },
    transformIndexHtml: () => panel.tags(mock),
  };
}

/** Last of all: an address of a component that nobody answered. Without it the browser would get the app itself. */
export function unknownAddress(mock: PortalMock): Plugin {
  const bases = [...mock.tmf.map((c) => c.base), ...[mock.people, mock.flow].flatMap((c) => (c ? [c.base] : []))];
  return {
    name: `${mock.name}:mock-unknown`,
    configureServer(server) {
      server.middlewares.use((req, res, go) => {
        const { pathname } = new URL(req.url ?? '/', 'http://mock.local');
        if (bases.some((base) => pathname.startsWith(`${base}/`))) refuse(res, 404, `Unknown resource ${pathname}`);
        else go();
      });
    },
  };
}
export { splitId };
