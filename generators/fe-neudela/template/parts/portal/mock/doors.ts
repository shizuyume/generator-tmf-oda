/**
 * The simple actions of the front door (docs: bff-api.md, 3), in memory for `npm run dev:mock`: what is asked is
 * checked, read, and calculated here, and the one thing an action writes is written with the rights of whoever asks.
 * With `?try=1` it stops before that. Dev-server middleware only.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { fill, readRecord, splitId, writeRecord } from '../src/portal/shape.ts';
import type { Request } from '../src/portal/shape.ts';
import { bodyOf, refuse, send, state, whoAsks } from './portal.ts';
import type { MockCollection, PortalMock, Who } from './portal.ts';
import { clean, holds, isEmpty, numberIn, read, taken, unitIn, valueOf } from './values.ts';

type Rec = Record<string, any>;
interface Question { name: string; type: string; title?: string; required?: boolean; min?: number; max?: number; maxRows?: number; maxLength?: number; to?: string[]; of?: Question[] }
interface Reading { name: string; get?: string[]; id?: any; each?: string; required?: boolean; after?: string[] }
export interface DoorSeed {
  name: string;
  ask: Question[];
  read: Reading[];
  need: { when: Rec; else: string; at?: string }[];
  compute: { name: string; how: any }[];
  write: {
    input: Rec;
    /** The page of what it makes, and the request that makes it, with the whole address. */
    page: string;
    request: Pick<Request, 'path' | 'shape' | 'fixed'>;
  };
}

class Refused extends Error {
  status: number;
  more: Rec;
  constructor(status: number, message: string, more: Rec = {}) {
    super(message);
    this.status = status;
    this.more = more;
  }
}
/** Amounts keep their unit; two currencies are never added. */
interface Amount { n: number; unit?: string }
const unclear = (name: string) => new Refused(422, `${name} cannot be calculated`, { problem: 'unclear' });

export function doorsMock(mock: PortalMock, doors: DoorSeed[]): Plugin {
  const answered = new Map<string, { body: string; answer: Rec }>();
  const collectionOf = (page: string) => mock.tmf.flatMap((component) => component.collections.map((collection) => ({ component, collection }))).find(({ collection }) => collection.page === page);
  const classOf = (page: string) => page.split('.')[1].replace(/^./, (c) => c.toUpperCase());

  /** The record behind a reference, if whoever asks may read it. */
  function recordAt(pages: string[], ref: Rec, who: Who): { collection: MockCollection; page: string; record: Rec } | null {
    const { page: said, id } = splitId(String(ref.id ?? ''));
    const page = said ?? pages.find((p) => pages.length > 1 && classOf(p) === ref['@referredType']);
    for (const p of page ? [page] : pages) {
      const found = collectionOf(p);
      if (!found) continue;
      const { component, collection } = found;
      if (state.down.includes(component.id)) throw new Refused(503, `${component.id} does not answer`, { problem: 'component-down', component: component.id });
      if (mock.people && !(who.components[component.id]?.[p.split('.')[1]] ?? []).includes('read')) throw new Refused(403, 'You may not see a reference', { problem: 'rights' });
      const item = collection.items.find((x) => x.id === id);
      if (item) return { collection, page: p, record: clean({ ...readRecord(collection.shape, item), id: item.id }) };
    }
    return null;
  }

  /** What was sent, checked: nothing unknown, nothing missing, and every reference leads somewhere. */
  function asked(questions: Question[], given: Rec, who: Who, at: string, errors: Rec[], gone: Rec[]): Rec {
    const out: Rec = {};
    for (const key of Object.keys(given)) if (!questions.some((q) => q.name === key)) errors.push({ path: `${at}${key}`, code: 'unknown', message: 'is not asked for' });
    for (const q of questions) {
      const value = given[q.name];
      const path = `${at}${q.name}`;
      if (isEmpty(value)) { if (q.required) errors.push({ path, code: 'required', message: 'is required' }); continue; }
      if (q.type === 'list') out[q.name] = (value as Rec[]).map((row, i) => asked(q.of ?? [], row, who, `${path}[${i}].`, errors, gone));
      else if (q.type === 'reference') {
        const found = recordAt(q.to ?? [], value, who);
        if (!found) { gone.push({ path, code: 'reference', message: `references ${value.id}, which does not exist` }); continue; }
        const { shape, items } = found.collection;
        const title = Object.keys(shape).find((k) => k === 'name') ? found.record.name : items.find((x) => x.id === found.record.id)?.name;
        out[q.name] = { id: `${found.page}/${found.record.id}`, ...(title ?? value.name ? { name: title ?? value.name } : {}) };
      } else {
        const n = ['number', 'integer', 'money', 'quantity'].includes(q.type) ? numberIn(value) : NaN;
        if (q.min !== undefined && n < q.min) errors.push({ path, code: 'min', params: { min: String(q.min) }, message: `must be at least ${q.min}` });
        else if (q.max !== undefined && n > q.max) errors.push({ path, code: 'max', params: { max: String(q.max) }, message: `must be at most ${q.max}` });
        else out[q.name] = value;
      }
    }
    return out;
  }

  /** `times`, `plus`, `minus`, `sum`, a number, or where one is. */
  function count(name: string, how: any, scope: Rec): Amount {
    if (typeof how === 'number') return { n: how };
    if (typeof how === 'string' || 'from' in how) {
      const path = typeof how === 'string' ? how : how.from;
      const value = taken(read(scope, path), how.take);
      const n = numberIn(value ?? how.or);
      if (Number.isNaN(n)) throw unclear(name);
      const unit = [read(scope, `${path}Unit`)].flat()[0] ?? unitIn(value);
      return { n, ...(unit ? { unit } : {}) };
    }
    const added = (all: Amount[]) => {
      const units = new Set(all.map((x) => x.unit));
      if (units.size > 1) throw unclear(name);
      return { n: Math.round(all.reduce((s, x) => s + x.n, 0) * 1e6) / 1e6, ...(all[0]?.unit ? { unit: all[0].unit } : {}) };
    };
    if ('sum' in how) return added((read(scope, how.sum) ?? []).map((item: Rec) => ({ ...scope, item })).filter((own: Rec) => holds(how.when, own) === true).map((own: Rec) => count(name, how.of, own)));
    if ('plus' in how) return added(how.plus.map((x: any) => count(name, x, scope)));
    if ('minus' in how) { const [a, b] = how.minus.map((x: any) => count(name, x, scope)); return added([a, { ...b, n: -b.n }]); }
    const parts: Amount[] = how.times.map((x: any) => count(name, x, scope));
    const unit = parts.find((x) => x.unit)?.unit;
    if (parts.filter((x) => x.unit).length > 1) throw unclear(name);
    return { n: parts.reduce((p, x) => p * x.n, 1), ...(unit ? { unit } : {}) };
  }

  async function carryOut(door: DoorSeed, req: IncomingMessage, res: ServerResponse, trying: boolean): Promise<void> {
    const who = await whoAsks(req, mock.people);
    if (!who) throw new Refused(401, 'Invalid or missing credentials', { problem: 'session' });
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key && !trying) throw new Refused(400, 'Idempotency-Key is required', { problem: 'key' });
    const body = await bodyOf(req);
    const before = answered.get(`${who.id} ${key}`);
    if (key && before) {
      if (before.body !== JSON.stringify(body)) throw new Refused(422, 'Idempotency-Key was already used for another request');
      send(res, 201, before.answer);
      return;
    }
    const errors: Rec[] = [];
    const gone: Rec[] = [];
    const ask = asked(door.ask, body, who, '', errors, gone);
    if (errors.length || gone.length) throw new Refused(errors.length ? 400 : 422, 'Some answers are not right', { problem: 'input', errors: errors.length ? errors : gone });
    const scope: Rec = { ask, by: { id: who.id, name: who.name }, now: new Date().toISOString() };
    for (const r of door.read) {
      const one = (own: Rec) => { const id = valueOf(r.id, own); return id ? recordAt(r.get ?? [], typeof id === 'object' ? id : { id }, who)?.record ?? null : null; };
      if (r.each) for (const item of (read(scope, r.each) ?? []) as Rec[]) item[r.name] = one({ ...scope, item });
      else scope[r.name] = one(scope);
    }
    const unmet = door.need.filter((n) => holds(n.when, scope) !== true);
    if (unmet.length) throw new Refused(422, unmet.map((n) => n.else).join(' '), { problem: 'need', errors: unmet.map((n) => ({ path: (n.at ?? '').replace(/^ask\./, ''), code: 'need', message: n.else })) });
    const computed: Rec = {};
    for (const { name, how } of door.compute) {
      const { n, unit } = count(name, how, { ...scope, computed });
      computed[name] = unit ? { value: n, unit } : n;
    }
    if (trying) { send(res, 200, { computed }); return; }

    const { page, request, input } = door.write;
    const values = Object.fromEntries(Object.entries(input).flatMap(([name, spec]) => {
      const value = valueOf(spec, { ...scope, computed });
      return unitIn(value) ? [[name, numberIn(value)], [`${name}Unit`, unitIn(value)]] : [[name, value]];
    }));
    const made = writeRecord(request.shape, values, mock.units);
    fill(made, request.fixed);
    const { component, collection } = collectionOf(page)!;
    const answer = await fetch(`http://127.0.0.1:${req.socket.localPort}${request.path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: req.headers.cookie ?? '' }, body: JSON.stringify(made) });
    const said = await answer.json() as Rec;
    if (!answer.ok) { send(res, answer.status, said); return; }
    const seen = readRecord(collection.shape, said);
    const done = { record: { resource: `${component.id}.${page.split('.')[1]}`, id: said.id, name: seen.number ?? seen.name ?? said.id }, computed };
    answered.set(`${who.id} ${key}`, { body: JSON.stringify(body), answer: done });
    send(res, 201, done);
  }

  return {
    name: `${mock.name}:mock-doors`,
    configureServer(server) {
      server.middlewares.use((req, res, go) => {
        const url = new URL(req.url ?? '/', 'http://mock.local');
        const door = url.pathname.startsWith('/bff/do/') ? doors.find((d) => url.pathname === `/bff/do/${d.name}`) : undefined;
        if (!door || req.method !== 'POST') {
          if (url.pathname.startsWith('/bff/')) refuse(res, 404, `Unknown resource ${url.pathname}`);
          else go();
          return;
        }
        carryOut(door, req, res, !!url.searchParams.get('try')).catch((err: unknown) => {
          if (err instanceof Refused) refuse(res, err.status, err.message, err.more);
          else { server.config.logger.error(String(err instanceof Error ? err.stack : err)); refuse(res, 500, 'Mock error'); }
        });
      });
    },
  };
}
