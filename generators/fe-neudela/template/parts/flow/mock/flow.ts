/**
 * The part of the orchestrator's API in which flows are put together, tried and published, in memory for
 * `npm run dev:mock` (docs: flow-api.md, 2, 3, 6 and 7). A Vite plugin of its own: it answers what begins with
 * `flow` or `catalog` below the orchestrator's base path, and passes everything else on, so the processes and tasks
 * of the same component can be answered by another one. Who asks, and what they may do, it asks the app itself
 * (`GET /access`, with the same cookie). State resets on restart.
 */
import { createHash } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import yaml from 'js-yaml';
import type { Plugin } from 'vite';
import { blank, idFor } from '../src/flow/change.ts';
import { equal } from '../src/flow/compare.ts';
import { actionOf, aboutOf, eventOf } from '../src/flow/sources.ts';
import type { Action, Catalog, FlowDocument, FlowInfo, Person, Problem, RunCounts, Version } from '../src/flow/types.ts';
import { checkFlow } from './flowCheck.ts';
import { nextOf } from './schedule.ts';
import { tryFlow } from './flowTry.ts';

/** Marks the mock's own question for what the app says of the person, which it answers as it is. */
const THROUGH = 'x-flow-mock-through';

/** A flow the app begins with. */
export interface FlowSeed {
  document: FlowDocument;
  /** Earlier versions, the oldest first; the last one is in force. Without any, `document` is version 1. */
  versions?: { document: FlowDocument; note?: string; publishedAt?: string; publishedBy?: Person; source?: string }[];
  origin?: 'yaml' | 'canvas';
  /** Never published: only a draft. */
  unpublished?: boolean;
  paused?: boolean;
  /** A newer version from the YAML, not taken over because the flow was changed here. */
  offered?: FlowDocument;
  runs?: Partial<RunCounts>;
}

interface Draft { document: FlowDocument; basedOn: number | null; changedAt: string; changedBy: Person }
interface Kept { id: string; origin: 'yaml' | 'canvas'; versions: (Version & { document: FlowDocument })[]; draft: Draft | null; revision: number; view?: FlowDocument['view']; paused: boolean; offered?: FlowDocument; runs: RunCounts }
interface Caller { person: Person; may: (action: string) => boolean; components?: Record<string, Record<string, string[]>> }

class Refusal extends Error {
  status: number;
  problem?: string;
  errors?: unknown[];
  constructor(status: number, message: string, problem?: string, errors?: unknown[]) {
    super(message);
    this.status = status;
    this.problem = problem;
    this.errors = errors;
  }
}
interface Reply { status: number; body?: unknown; headers?: Record<string, string>; text?: string }

const now = () => new Date().toISOString();
const NONE: RunCounts = { held: 0, running: 0, waiting: 0, attention: 0, undoing: 0 };
const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const TYPES = ['action', 'find', 'decision', 'approval', 'wait', 'waitEvent', 'parallel', 'each', 'flow', 'undo', 'end'];
/** Two versions are the same when they only look different. */
const plain = ({ view: _view, ...rest }: FlowDocument) => rest;
const same = (a: FlowDocument, b: FlowDocument) => equal(plain(a), plain(b));

/** What the schema would refuse, as far as a canvas could send it. */
function shapeOf(d: any): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if (!d || typeof d !== 'object') return [{ path: 'document', message: 'is required' }];
  if (d.apiVersion !== 'flow/v1' || d.kind !== 'Flow') out.push({ path: 'apiVersion', message: 'must be flow/v1' });
  if (!ID.test(d.name ?? '')) out.push({ path: 'name', message: 'is not a name' });
  if (!Array.isArray(d.steps)) return [...out, { path: 'steps', message: 'must be a list' }];
  if (d.steps.length > 100) out.push({ path: 'steps', message: 'must NOT have more than 100 items' });
  d.steps.forEach((s: any, i: number) => {
    if (!ID.test(s?.id ?? '') || ['undo', 'attention'].includes(s.id)) out.push({ path: `steps[${i}].id`, message: 'is not a name' });
    if (!TYPES.includes(s?.type)) out.push({ path: `steps[${i}].type`, message: 'is not a type of step' });
  });
  return out;
}

export function flowMock({ basePath, access, component = 'flow', catalog, flows, runs, latencyMs = 60 }: {
  /** Of the orchestrator: `/api/flow/v1`. */
  basePath: string;
  /** Address of `GET /access` in the same app; without it everybody may do everything. */
  access?: string;
  /** The name of the orchestrator among the components: what the rights on flows are found by. */
  component?: string;
  catalog: Catalog;
  flows: FlowSeed[];
  /** How many processes a flow has, when something else in the app keeps them. */
  runs?: (flow: string) => RunCounts;
  latencyMs?: number;
}): Plugin {
  const known = new Map<string, Kept>();
  const etag = `"${createHash('sha256').update(JSON.stringify(catalog)).digest('hex').slice(0, 16)}"`;
  const replies = new Map<string, Reply>();
  const somebody: Person = { id: 'pembuat', name: 'Pembuat aplikasi' };

  for (const f of flows) {
    const versions = f.unpublished ? [] : (f.versions ?? [{ document: f.document }]).map((v, i): Kept['versions'][number] => ({
      number: i + 1, source: v.source ?? (i === 0 ? 'yaml' : 'canvas'), note: v.note ?? null, publishedAt: v.publishedAt ?? now(), publishedBy: v.publishedBy ?? somebody, document: v.document,
    }));
    const last = versions.at(-1);
    const draft = !last || !same(last.document, f.document) ? { document: f.document, basedOn: last?.number ?? null, changedAt: now(), changedBy: somebody } : null;
    known.set(f.document.name, { id: f.document.name, origin: f.origin ?? 'yaml', versions, draft, revision: draft ? 1 : 0, paused: !!f.paused, offered: f.offered, runs: { ...NONE, ...f.runs } });
  }

  const gone = (d: FlowDocument): Problem[] => checkFlow(d, catalog).filter((p) => p.code.endsWith('-gone'));

  function info(k: Kept): FlowInfo {
    const last = k.versions.at(-1);
    const d = (last ?? k.draft)!.document;
    const start = d.start ?? {};
    const problems = last ? gone(last.document) : [];
    const { document: _document, ...version } = last ?? { document: undefined };
    return {
      id: k.id, title: d.title ?? k.id, description: d.description ?? null, origin: k.origin,
      state: !last ? 'draft' : problems.length ? 'broken' : k.paused ? 'paused' : 'active',
      start: start.event ? { kind: 'event', title: eventOf(catalog, start.event)?.title ?? null, event: start.event, about: aboutOf(start.event), conditional: !!start.when, ask: null }
        : start.manual ? { kind: 'manual', title: null, event: null, about: null, conditional: false, ask: start.manual.ask ?? [] }
          : start.schedule ? { kind: 'schedule', title: null, event: null, about: null, conditional: false, ask: null, schedule: start.schedule, nextAt: last && !k.paused ? nextOf(start.schedule)?.toISOString() ?? null : null } : null,
      version: last ? version as Version : null,
      draft: k.draft && { basedOn: k.draft.basedOn, changedAt: k.draft.changedAt, changedBy: k.draft.changedBy },
      offered: k.offered ? { number: (last?.number ?? 0) + 1 } : null,
      runs: runs?.(k.id) ?? k.runs,
      problems,
    };
  }
  const draftOf = (k: Kept) => {
    const last = k.versions.at(-1);
    const own = k.draft?.document ?? last!.document;
    return { document: k.view && !k.draft ? { ...own, view: k.view } : own, basedOn: k.draft ? k.draft.basedOn : last!.number, newest: last?.number ?? null, changedAt: k.draft?.changedAt ?? null, changedBy: k.draft?.changedBy ?? null };
  };

  /** A test may take rights away without another person: `flow-may=read`. undefined = it does not. */
  const takenAway = (req: IncomingMessage): string[] | undefined => {
    const only = /(?:^|;\s*)flow-may=([\w.-]*)/.exec(req.headers.cookie ?? '')?.[1];
    return only === undefined ? undefined : only.split('.').filter(Boolean);
  };

  /** Who asks. A service without rights on flows in its answer lets everybody do everything: it does not know them. */
  async function callerOf(req: IncomingMessage): Promise<Caller> {
    if (!access) return { person: { id: 'demo', name: 'Demo' }, may: () => true };
    const answer = await fetch(`http://${req.headers.host}${access}`, { headers: { cookie: req.headers.cookie ?? '', [THROUGH]: '1' } });
    const body = await answer.json().catch(() => ({})) as any;
    if (!answer.ok) throw new Refusal(answer.status, body.message ?? 'Unauthorized', body.problem);
    const only = takenAway(req);
    const rights: string[] | undefined = only ?? body.components?.[component]?.flow;
    const person = body.user ? { id: body.user.id, name: body.user.name } : { id: body.subject ?? 'demo', name: body.name ?? 'Demo' };
    return { person, may: (action) => !rights || rights.includes(action), components: body.components };
  }

  const need = (caller: Caller, action: string) => { if (!caller.may(action)) throw new Refusal(403, `This needs flow:flow:${action}`); };
  const find = (id: string) => { const k = known.get(id); if (!k) throw new Refusal(404, `Flow ${id} not found`); return k; };
  /** 0 while there is no draft: then what comes is the version in force. */
  const revisionOf = (k: Kept) => `"${k.draft ? k.revision : 0}"`;
  const matches = (req: IncomingMessage, k: Kept) => {
    const seen = req.headers['if-match'];
    if (seen !== undefined && seen !== revisionOf(k)) throw new Refusal(412, 'The draft has been changed in the meantime', 'changed');
  };
  /** Actions of a flow the caller may not do themselves. */
  const beyond = (d: FlowDocument, { components }: Caller) => (!components ? [] : d.steps.filter((s) => s.type === 'action').flatMap((s) => {
    const permission = (actionOf(catalog, s.action) as (Action & { permission?: string }) | undefined)?.permission;
    const [component, collection, action] = permission?.split(':') ?? [];
    return !component || components[component]?.[collection] === undefined || components[component][collection].includes(action) ? [] : [{ path: s.id, code: 'rights', message: `needs ${permission}`, params: { step: s.id, title: s.title ?? s.id, permission } }];
  }));

  /** What one request is answered. */
  function answer(req: IncomingMessage, [root, id, part, sub, last]: string[], params: URLSearchParams, body: any, caller: Caller): Reply {
    const method = req.method ?? 'GET';
    const ok = (value: unknown, headers?: Record<string, string>): Reply => ({ status: 200, body: value, headers });
    const page = <T,>(all: T[]): Reply => {
      const [offset, limit] = [Number(params.get('offset') ?? 0), Number(params.get('limit') ?? 20)];
      return ok(all.slice(offset, offset + limit), { 'X-Total-Count': String(all.length), 'X-Result-Count': String(all.slice(offset, offset + limit).length) });
    };
    const route = `${method} ${part ?? ''}${sub ? '/n' : ''}${last ? `/${last}` : ''}`.trim();

    if (root === 'catalog') {
      need(caller, 'read');
      if (id === 'used') return ok({ actions: [...new Set([...known.values()].flatMap((k) => k.versions.at(-1)?.document.steps.flatMap((s) => (s.action ? [s.action] : [])) ?? []))] });
      return req.headers['if-none-match'] === etag ? { status: 304 } : ok({ ...catalog, flows: [...known.values()].filter((k) => k.versions.length).map((k) => { const d = k.versions.at(-1)!.document; return { id: k.id, title: d.title ?? k.id, ask: d.start?.manual?.ask ?? null }; }) }, { ETag: etag });
    }

    if (!id) {
      if (method === 'POST') {
        need(caller, 'update');
        const title = String(body?.title ?? '').trim();
        if (!title) throw new Refusal(400, 'title is required', 'input', [{ path: 'title', code: 'required', message: 'is required' }]);
        const from = body.from && body.from !== 'empty' ? find(body.from.flow) : null;
        const model = from && from.versions.find((v) => v.number === body.from.version)?.document;
        if (from && !model) throw new Refusal(404, 'Which version?');
        const name = idFor(blank('x', title), title).replace(/-\d+$/, (n) => (title.endsWith(n.slice(1)) ? n : ''));
        if (known.has(name) || [...known.values()].some((k) => info(k).title.toLowerCase() === title.toLowerCase())) throw new Refusal(409, `Flow ${name} exists`, 'exists', [{ path: 'title', code: 'exists', message: 'is taken' }]);
        const document: FlowDocument = model ? { ...structuredClone(model), name, title } : blank(name, title);
        const k: Kept = { id: name, origin: 'canvas', versions: [], draft: { document, basedOn: null, changedAt: now(), changedBy: caller.person }, revision: 1, paused: false, runs: { ...NONE } };
        known.set(name, k);
        return { status: 201, body: info(k) };
      }
      // whoever may only start processes gets the flows they can start, with what that needs (flow-api.md, 3)
      if (!caller.may('read') && caller.components?.[component]?.run?.includes('start')) return page([...known.values()].map(info).filter((f) => f.state === 'active').map(({ id, title, description, state, start }) => ({ id, title, description, state, start })));
      need(caller, 'read');
      const q = (params.get('q') ?? '').toLowerCase();
      return page([...known.values()].map(info).filter((f) => (!params.get('origin') || f.origin === params.get('origin')) && (!params.get('start') || f.start?.kind === params.get('start')) && (!params.get('event') || f.start?.event === params.get('event')) && `${f.title} ${f.description ?? ''}`.toLowerCase().includes(q)));
    }

    const k = find(id);
    const newest = k.versions.at(-1);
    switch (route) {
      case 'GET': need(caller, 'read'); return ok(info(k));
      case 'GET draft': need(caller, 'read'); return req.headers['if-none-match'] === revisionOf(k) ? { status: 304 } : ok(draftOf(k), { ETag: revisionOf(k) });
      case 'PUT draft': {
        need(caller, 'update');
        const wrong = shapeOf(body?.document);
        if (wrong.length) throw new Refusal(400, wrong.map((e) => `${e.path} ${e.message}`).join('; '), 'shape', wrong);
        if (req.headers['if-match'] === undefined) throw new Refusal(428, 'If-Match is required');
        matches(req, k);
        const document = { ...body.document, name: k.id } as FlowDocument;
        const differs = !newest || !same(document, newest.document);
        k.view = document.view;
        k.draft = differs ? { document, basedOn: k.draft ? k.draft.basedOn : newest?.number ?? null, changedAt: now(), changedBy: caller.person } : null;
        k.revision += 1;
        return ok({ differs, problems: checkFlow(document, catalog) }, { ETag: revisionOf(k) });
      }
      case 'DELETE draft':
        need(caller, 'update');
        matches(req, k);
        if (newest) { k.draft = null; k.revision += 1; } else known.delete(id);
        return { status: 204 };
      case 'POST draft/n': {
        need(caller, 'update');
        const document: FlowDocument = body?.document ?? draftOf(k).document;
        if (sub === 'check') { const problems = checkFlow(document, catalog); return ok({ ok: !problems.some((p) => p.level === 'error'), problems }); }
        if (sub === 'try') return ok(tryFlow(catalog, document, body?.start ?? {}, body?.answers ?? {}));
        throw new Refusal(404, 'Unknown resource');
      }
      case 'POST publish': {
        need(caller, 'publish');
        // the one from the YAML has a number of its own before it is taken over, as with the orchestrator
        const offer = k.offered && body?.version === (newest?.number ?? 0) + 1 ? { number: body.version as number, document: k.offered } : undefined;
        const old = body?.version ? k.versions.find((v) => v.number === body.version) ?? offer : null;
        if (body?.version && !old) throw new Refusal(404, `Version ${body.version} not found`);
        if (!old) matches(req, k);
        const { document, basedOn } = old ? { document: old.document, basedOn: newest!.number } : draftOf(k);
        if (newest && same(document, newest.document)) throw new Refusal(409, 'Nothing has changed', 'unchanged');
        if (newest && basedOn !== newest.number && body?.over !== newest.number) throw new Refusal(409, `Version ${newest.number} is newer`, 'behind', [{ path: 'version', code: 'behind', message: 'is newer', params: { newest: newest.number, by: newest.publishedBy, at: newest.publishedAt } }]);
        const problems = checkFlow(document, catalog);
        if (problems.some((p) => p.level === 'error')) throw new Refusal(409, 'The flow is not complete', 'problems', problems.filter((p) => p.level === 'error').map((p) => ({ ...p, path: [p.step, p.field].filter(Boolean).join('.'), message: p.code })));
        const rights = beyond(document, caller);
        if (rights.length) throw new Refusal(403, 'Some of its actions are not yours to do', 'rights', rights);
        const version = { number: (newest?.number ?? 0) + 1, source: 'canvas', note: body?.note || null, publishedAt: now(), publishedBy: caller.person, document };
        k.versions.push(version);
        if (!old) { k.draft = null; k.revision += 1; } else if (k.draft) k.draft = { ...k.draft };
        if (body?.offered) k.offered = undefined;
        const { document: _document, ...rest } = version;
        return { status: 201, body: { ...rest, runs: 0, warnings: problems } };
      }
      case 'GET version': need(caller, 'read'); return page([...k.versions].reverse().map(({ document: _document, ...v }) => ({ ...v, runs: v.number === newest?.number ? info(k).runs!.running + info(k).runs!.waiting : 0 })));
      case 'GET version/n': case 'GET version/n/export': {
        need(caller, 'read');
        // the one from the YAML is there to be looked at, before it is taken over
        const v = k.versions.find((x) => x.number === Number(sub)) ?? (k.offered && Number(sub) === (newest?.number ?? 0) + 1 ? { number: Number(sub), source: 'yaml', note: null, publishedAt: now(), publishedBy: null, document: k.offered } : undefined);
        if (!v) throw new Refusal(404, `Version ${sub} not found`);
        return last === 'export' ? { status: 200, text: yaml.dump(v.document, { lineWidth: 120 }), headers: { 'Content-Type': 'application/yaml', 'Content-Disposition': `attachment; filename="${k.id}.flow.yaml"` } } : ok(v);
      }
      case 'POST pause': need(caller, 'publish'); k.paused = true; return ok(info(k));
      case 'POST resume': {
        need(caller, 'publish');
        if (body?.held === 'drop' && !body.reason) throw new Refusal(400, 'reason is required', 'reason');
        k.paused = false;
        k.runs = { ...k.runs, held: 0, running: k.runs.running + (body?.held === 'drop' ? 0 : k.runs.held) };
        return ok(info(k));
      }
      default: throw new Refusal(405, 'Method not allowed');
    }
  }

  const read = async (req: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    return text ? JSON.parse(text) : undefined;
  };
  const send = (res: ServerResponse, { status, body, headers, text }: Reply) => {
    res.writeHead(status, { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), 'Cache-Control': 'no-cache', ...headers });
    res.end(text ?? (body === undefined ? undefined : JSON.stringify(body)));
  };

  return {
    name: 'flow:mock-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://mock.local');
        // what the page is told it may do is what this mock lets it do
        if (access && req.method === 'GET' && url.pathname === access && takenAway(req) && !req.headers[THROUGH]) {
          const answer = await fetch(`http://${req.headers.host}${access}`, { headers: { cookie: req.headers.cookie ?? '', [THROUGH]: '1' } });
          const body = await answer.json().catch(() => null) as any;
          if (!answer.ok || !body) return send(res, { status: answer.status, body });
          const rights = takenAway(req)!;
          return send(res, { status: 200, body: { ...body, permissions: { ...body.permissions, flow: rights }, components: { ...body.components, [component]: { ...body.components?.[component], flow: rights } } } });
        }
        const path = url.pathname.startsWith(`${basePath}/`) ? url.pathname.slice(basePath.length + 1).split('/').map(decodeURIComponent) : [];
        if (path[0] !== 'flow' && path[0] !== 'catalog') return next();
        await new Promise((r) => { setTimeout(r, latencyMs); });
        try {
          const body = await read(req).catch(() => { throw new Refusal(400, 'The body is not JSON', 'shape'); });
          const key = req.method === 'POST' ? req.headers['idempotency-key'] : undefined;
          const same = key && `${req.url} ${String(key)}`;
          const again = same && replies.get(same);
          const reply = again || answer(req, path, url.searchParams, body, await callerOf(req));
          if (same) replies.set(same, reply);
          return send(res, reply);
        } catch (err) {
          const refusal = err instanceof Refusal ? err : new Refusal(500, err instanceof Error ? `${err.message}` : 'Mock error');
          if (!(err instanceof Refusal)) server.config.logger.error(`flow mock: ${err instanceof Error ? err.stack : String(err)}`);
          return send(res, { status: refusal.status, body: { code: String(refusal.status), reason: STATUS_CODES[refusal.status], status: String(refusal.status), message: refusal.message, ...(refusal.problem ? { problem: refusal.problem } : {}), ...(refusal.errors ? { errors: refusal.errors } : {}) } });
        }
      });
    },
  };
}
