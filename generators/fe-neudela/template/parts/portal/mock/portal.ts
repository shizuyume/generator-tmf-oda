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
  /** The status a new record gets when its service says nothing else. */
  first?: string;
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
  /** Rows of the matrix that are odd without another: what for, and which others would do. */
  needs: Record<string, { for: string; any: string[] }[]>;
  tmf: MockComponent[];
  /** For mockApi: every component but the one with the processes. */
  components: MockSpec[];
}
/** What the processes of the application take part in (mock/runs.ts). */
export interface Processes {
  /** A record was made or changed: an event of its component. `cookie` = of whoever did it. */
  onChange?: (event: { page: string; kind: 'created' | 'changed'; record: Rec; by: { id: string; name: string } | null; cookie?: string }) => void;
  /** What tests and the panel set up: /__mock/runs. */
  control?: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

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
/** The first day of the period a moment is in; weeks begin on Monday. */
function periodOf(text: string, per: string): string {
  const date = new Date(text);
  if (per === 'month') return dayOf(new Date(date.getFullYear(), date.getMonth(), 1));
  return dayOf(per === 'week' ? new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)) : date);
}

/** `2026-12-27` and so many periods from there. */
function stepped(from: string, per: string, steps: number): string {
  const [y, m, d] = from.split('-').map(Number);
  return dayOf(per === 'month' ? new Date(y, m - 1 + steps, 1) : new Date(y, m - 1, d + steps * (per === 'week' ? 7 : 1)));
}

const LAST: Record<string, number> = { day: 14, week: 12, month: 12 };

/** GET /<collection>/stats as the services answer it (kontrak/bff-api.md, 4). */
export function statsOf(records: Rec[], params: URLSearchParams, { currency, unit }: Units): Rec {
  const [by, per, date, sum, until] = ['by', 'per', 'date', 'sum', 'until'].map((k) => params.get(k) ?? undefined);
  const limit = Math.min(100, Number(params.get('limit') ?? 10) || 10);
  /** `items.product` is about the rows of a list. */
  const inside = (path?: string) => (path?.includes('.') ? path.split('.') : undefined);
  const numbersOf = (r: Rec): { value: number; unit?: string }[] => {
    if (!sum) return [];
    const inner = inside(sum);
    if (inner) return (r[inner[0]] ?? []).map((row: Rec) => ({ value: Number(row[inner[1]]) || 0, unit: row[`${inner[1]}Unit`] }));
    return r[sum] === undefined ? [] : [{ value: Number(r[sum]) || 0, unit: r[`${sum}Unit`] }];
  };
  const units = records.flatMap(numbersOf).map((n) => n.unit).filter(Boolean) as string[];
  const wanted = params.get('unit') ?? (units.includes(currency) ? currency : units[0]);
  const add = (list: { value: number; unit?: string }[]) => Math.round(list.filter((n) => !n.unit || n.unit === wanted).reduce((s, n) => s + n.value, 0) * 100) / 100;
  const told = (list: Rec[]) => ({ count: list.length, ...(sum ? { sum: add(list.flatMap(numbersOf)) } : {}) });
  const head = (list: Rec[]) => ({ ...told(list), ...(sum ? { ...(wanted ?? units.length ? { unit: wanted ?? unit } : {}), otherUnits: list.filter((r) => numbersOf(r).some((n) => n.unit && n.unit !== wanted)).length } : {}) });

  if (per && date) {
    const last = Number(params.get('last') ?? LAST[per]);
    const dated = records.filter((r) => r[date]);
    const now = new Date();
    const end = until === 'latest' && dated.length ? dated.map((r) => String(r[date])).sort().at(-1)! : until && /^\d/.test(until) ? `${until}T12:00` : now.toISOString();
    const first = stepped(periodOf(end, per), per, 1 - last);
    const periods = Array.from({ length: last }, (_, i) => stepped(first, per, i)).map((from) => {
      const own = dated.filter((r) => periodOf(r[date], per) === from);
      return { from, until: stepped(stepped(from, per, 1), 'day', -1), ...told(own) };
    });
    const start = new Date(`${first}T00:00`).getTime();
    const stop = until && until !== 'today' ? new Date(`${stepped(stepped(first, per, last), 'day', 0)}T00:00`).getTime() : now.getTime();
    const between = (a: number, b: number) => dated.filter((r) => { const t = Date.parse(r[date]); return t >= a && t < b; });
    // as long before, up to the same moment: a month that is not over does not look like a bad one
    const back = new Date(`${stepped(first, per, -last)}T00:00`).getTime();
    return { ...head(between(start, stop)), periods, before: { from: dayOf(new Date(back)), until: dayOf(new Date(back + stop - start - 1)), ...told(between(back, back + stop - start)) } };
  }
  if (!by) return head(records);
  const inner = inside(by);
  const groups = new Map<string, Rec & { rows: { value: number; unit?: string }[] }>();
  const empty: Rec[] = [];
  for (const record of records) {
    const rows: Rec[] = inner ? record[inner[0]] ?? [] : [record];
    const seen = new Set<string>();
    for (const row of rows) {
      const own = row[inner ? inner[1] : by];
      if (own === undefined || own === null || own === '') { empty.push(record); continue; }
      const reference = typeof own === 'object';
      const { page, id } = reference ? splitId(String(own.id)) : { page: undefined, id: String(own) };
      const group = groups.get(id) ?? groups.set(id, { value: id, ...(reference ? { name: own.name, ...(page ? { type: page.split('.')[1].replace(/^./, (c: string) => c.toUpperCase()) } : {}) } : {}), count: 0, rows: [] }).get(id)!;
      if (!seen.has(id)) group.count += 1;
      seen.add(id);
      const [, own_] = inside(sum) ?? [];
      if (sum) group.rows.push(...(inner && own_ && inside(sum)![0] === inner[0] ? [{ value: Number(row[own_]) || 0, unit: row[`${own_}Unit`] }] : numbersOf(record)));
    }
  }
  const all = [...groups.values()].map(({ rows, ...g }) => ({ ...g, ...(sum ? { sum: add(rows) } : {}) }) as Rec).sort((a, b) => (sum ? b.sum - a.sum : b.count - a.count) || String(a.value).localeCompare(String(b.value)));
  const kept = all.slice(0, limit);
  const over = all.slice(limit);
  const total = (list: Rec[]) => ({ count: list.reduce((n, g) => n + g.count, 0), ...(sum ? { sum: list.reduce((n, g) => n + g.sum, 0) } : {}) });
  return { ...head(records), groups: kept, rest: total(over), empty: told(empty) };
}
// ── the entry ──

const ACTIONS: Record<string, string> = { POST: 'create', PATCH: 'update', DELETE: 'delete' };

/** `ORD-202612-00041` → the one after it. */
const next = (last: string) => last.replace(/(\d+)$/, (n) => String(Number(n) + 1).padStart(n.length, '0'));

/** A new record of a collection, as its service makes it: the next number, the time, its first status. */
export function madeRecord(component: MockComponent, c: MockCollection, body: Rec, to: string | undefined): Rec {
  const now = new Date().toISOString();
  const last = c.number && c.items.map((x) => String(valueAt(x, c.number!) ?? '')).filter((n) => /\d$/.test(n)).sort().at(-1);
  const number = last && next(last);
  const id = c.number === 'id' && number ? number : randomUUID();
  const record: Rec = { id, href: `${component.base}${c.path}/${id}`, ...body, ...(c.type ? { '@type': c.type } : {}) };
  if (c.number && c.number !== 'id' && number) putAt(record, c.number, number);
  for (const attribute of c.made) if (valueAt(record, attribute) === undefined) putAt(record, attribute, now);
  if (c.status && (to || (c.first && valueAt(record, c.status) === undefined))) putAt(record, c.status, to || c.first);
  fill(record, c.fixed);
  c.items.unshift(record);
  return record;
}

export function portalGuard(mock: PortalMock, processes?: Processes): Plugin {
  const { people, flow, tmf } = mock;
  const bases = [...tmf.map(({ id, base }) => ({ id, base })), ...(people ? [people] : []), ...(flow ? [flow] : [])];
  const versions = new Map<string, number>();
  const made = madeRecord;

  /** What the pages would have of a record. */
  const seen = (c: MockCollection, item: Rec) => ({ ...readRecord(c.shape, item), id: item.id });

  /** A step, or a request that makes a record. `false` = nothing of the kind. */
  function step(component: MockComponent, rel: string, body: Rec, res: ServerResponse, by: Who, cookie?: string): boolean {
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
      if (record) processes?.onChange?.({ page: about!.page, kind: 'changed', record: seen(about!, record), by, cookie });
      if (target) processes?.onChange?.({ page: target.page, kind: 'created', record: seen(target, answer), by, cookie });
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
      if (rel.endsWith('/matrix')) changed(res, (matrix) => (matrix.rows ? { ...matrix, rows: matrix.rows.map((r: Rec) => ({ ...r, ...(mock.needs[r.feature] ? { needs: mock.needs[r.feature] } : {}) })) } : matrix));
      if (req.method === 'GET' && ['/access/person', '/access/role'].includes(rel)) return directory(req, res, url, rel);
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
    const may = people ? who.components[component.id]?.[name] ?? [] : ['update', 'delete'];
    const isStep = req.method === 'POST' && component.steps.some((s) => new RegExp(`^${s.path.replace(/\{\w+\}/, '[^/]+')}/?$`).test(rel));
    const right = isStep ? component.steps.find((s) => new RegExp(`^${s.path.replace(/\{\w+\}/, '[^/]+')}/?$`).test(rel))!.permission.split(':').slice(1) : [name, req.method === 'GET' ? (id && id !== 'stats' ? 'read' : 'list') : ACTIONS[req.method ?? '']];
    // nobody signs in to an application without people: whoever is there may do everything
    if (people && !(who.components[component.id]?.[right[0]] ?? []).includes(right[1])) {
      refuse(res, 403, `Missing permission ${component.id}:${right.join(':')}`);
      return true;
    }
    // as the services: a date is no text one can look for a part in
    const asText = req.method === 'GET' && url.searchParams.getAll('filter').flatMap((f) => [...f.matchAll(/@\.([\w.]+)\s*=~/g)].map((m) => m[1])).find((at) => collection.made.includes(at));
    if (asText) {
      refuse(res, 400, `Invalid filter: ${asText}: =~ only applies to text attributes`);
      return true;
    }
    if (req.method === 'GET' && id === 'stats') {
      const tests = url.searchParams.getAll('filter').filter(Boolean).map(parseJsonPath);
      send(res, 200, statsOf(collection.items.filter((item) => tests.every((t) => t(item))).map((item) => seen(collection, item)), url.searchParams, mock.units));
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
    else if (!step(component, rel, body, res, who, req.headers.cookie)) {
      const missing = collection.required.filter((k) => body[k] === undefined && !collection.made.includes(k));
      if (id) refuse(res, 404, `Unknown resource ${rel}`);
      else if (missing.length) refuse(res, 400, missing.map((k) => `${k} is required`).join('; '), { errors: missing.map((path) => ({ path, code: 'required', message: 'is required' })) });
      else {
        const record = made(component, collection, body, undefined);
        processes?.onChange?.({ page: collection.page, kind: 'created', record: seen(collection, record), by: who, cookie: req.headers.cookie });
        send(res, 201, record, { ETag: '"0"' });
      }
    }
    return true;
  }

  /** An answer of the component people sign in to, with what the application adds to it. */
  function changed(res: ServerResponse, change: (body: Rec) => Rec): void {
    const end = res.end.bind(res) as (body?: unknown) => ServerResponse;
    res.end = ((body?: unknown) => (typeof body !== 'string' || res.statusCode !== 200 ? end(body) : end(JSON.stringify(change(JSON.parse(body)))))) as typeof res.end;
  }

  /** The rights in that answer, by component: `order:productOrder` is one of them there. */
  function everywhere(res: ServerResponse, { id }: { id: string }): void {
    changed(res, (body) => {
      const { permissions = {}, ...who } = body;
      if (!who.user) return body;
      const components: Record<string, Record<string, string[]>> = {};
      const own: Record<string, string[]> = {};
      for (const [key, actions] of Object.entries(permissions as Record<string, string[]>)) {
        const [component, collection] = key.includes(':') ? key.split(':') : [id, key];
        (components[component] ??= {})[collection] = actions;
        if (component === id) own[collection] = actions;
      }
      return { ...who, roleIds: who.roleIds ?? rolesOf(who.user.id), permissions: own, components };
    });
  }
  const definition = mock.components.find((c) => c.apiBase === people?.base)?.domain;
  /** The records of a resource of the component people sign in to. */
  const rowsOf = (name: string): Rec[] => {
    const r = definition.resources.find((x: Rec) => x.name === name);
    return mock.components.find((c) => c.apiBase === people!.base)!.resources.find((x) => x.path === `/${r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1)}`)?.items ?? [];
  };
  /** Active people by name, to choose a substitute or to hand a task over, and the roles there are (kontrak/access.example.json). */
  async function directory(req: IncomingMessage, res: ServerResponse, url: URL, rel: string): Promise<boolean> {
    const who = await whoAsks(req, people);
    if (!who) {
      refuse(res, 401, 'Invalid or missing credentials', { problem: 'session' });
      return true;
    }
    const { login, role, grant } = definition.access;
    const today = new Date().toISOString();
    const held = rowsOf(grant.resource).filter((g) => !(g[grant.until] && g[grant.until] <= today));
    const roles = rowsOf(role.resource).map((r) => ({ id: String(r.id), title: String(r.name ?? r.id) }));
    const active = Object.entries(login.active ?? {});
    const persons = rowsOf(login.resource).filter((p) => active.every(([k, v]) => p[k] === v)).map((p) => {
      const own = held.filter((g) => g[grant.user]?.id === p.id).map((g) => String(g[grant.role].id));
      return { id: String(p.id), name: String(p[login.display ?? 'name'] ?? p.id), roles: own, detail: own.map((id) => roles.find((r) => r.id === id)?.title ?? id).join(', ') || null };
    });
    if (rel === '/access/role') {
      send(res, 200, roles.map((r) => ({ ...r, people: persons.filter((p) => p.roles.includes(r.id)).length })));
      return true;
    }
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const holding = url.searchParams.get('role');
    if (!holding && q.length < 2) {
      refuse(res, 400, 'q has at least two characters', { problem: 'input', errors: [{ path: 'q', code: 'too-short', message: 'too-short' }] });
      return true;
    }
    const found = persons.filter((p) => (holding ? p.roles.includes(holding) : p.name.toLowerCase().includes(q))).slice(0, holding ? 500 : 20);
    send(res, 200, found.map(({ id, name, detail }) => ({ id, name, detail })));
    return true;
  }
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
          panel.answer(mock, req, res, url, processes).catch((err: unknown) => refuse(res, 500, String(err)));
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
