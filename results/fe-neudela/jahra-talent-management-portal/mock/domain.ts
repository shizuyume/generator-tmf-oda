/**
 * What a service made from a domain definition does besides keeping records, for `npm run dev:mock`:
 * signing in, the access matrix and how far a grant reaches, steps of a record, files, forms made from
 * records, and access reviews. The contract is generators/be-go/docs/app-contract.md; `def` is the
 * definition itself, as MOCK.domain has it. Everybody in the examples signs in with PASSWORD.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { checkAnswers, checkDefinition, evaluate, isEmpty, progressOf, takesFiles } from '../src/fill/engine.ts';
import type { Answers, Definition, FileCounts, FormProblem } from '../src/fill/engine.ts';

export const PASSWORD = 'trial-password';
const IDLE_SECONDS = 1800;
const MAX_FAILURES = 5;

type Row = Record<string, any>;
interface AttributeProblem { path: string; message: string; code?: string; params?: Record<string, string> }

/** A request the service would refuse. */
export class Refusal extends Error {
  status: number;
  problem?: string;
  errors?: AttributeProblem[];
  headers: Record<string, string>;

  constructor(status: number, message: string, problem?: string, more: { errors?: AttributeProblem[]; headers?: Record<string, string> } = {}) {
    super(message);
    this.status = status;
    this.problem = problem;
    this.errors = more.errors;
    this.headers = more.headers ?? {};
  }
}

export interface Request {
  method: string;
  /** Below the base path: `/person/per-ana`. */
  path: string;
  params: URLSearchParams;
  header: (name: string) => string | undefined;
  /** The body as it came. */
  body: Buffer;
}
export interface Reply { status: number; body?: unknown; headers?: Record<string, string> }

/** The records, kept by the mock API. */
export interface World {
  base: string;
  rows: (collection: string) => Row[];
  /** A record as the API answers it. */
  show: (collection: string, row: Row) => Row;
  etag: (row: Row) => string;
  /** The record with other values (null = none any more); it counts as changed once more. */
  change: (collection: string, id: string, values: Row) => Row;
}

const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const norm = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const words = (name: string) => name.replace(/([A-Z])/g, ' $1').toLowerCase();
const clean = (row: Row) => Object.fromEntries(Object.entries(row).filter(([k, v]) => v !== null && v !== undefined && !k.startsWith('__')));
const mandatory = (path: string): AttributeProblem => ({ path, code: 'required', message: 'is required' });
const badRequest = (errors: AttributeProblem[], problem?: string) => new Refusal(400, errors.map((e) => `${e.path} ${e.message}`).join('; '), problem, { errors });

/** Steps of a form; their If-Match is the revision of the last round. */
const FILLING = ['start', 'fill', 'submit', 'approve', 'revise'];

const SIGNATURES: [string, number[]][] = [['image/jpeg', [0xff, 0xd8, 0xff]], ['image/png', [0x89, 0x50, 0x4e, 0x47]], ['application/pdf', [0x25, 0x50, 0x44, 0x46]]];
const typeOf = (bytes: Buffer) => SIGNATURES.find(([, start]) => start.every((b, i) => bytes[i] === b))?.[0] ?? 'application/octet-stream';

export function domainApi(def: any, world: World) {
  const resources: any[] = def.resources;
  const collectionOf = (resource: any) => resource.path ?? lower(resource.name);
  const named = (name: string) => resources.find((r) => r.name === name);
  const at = (name: string) => collectionOf(named(name));
  const about = (collection: string) => resources.find((r) => collectionOf(r) === collection);
  const refsOf = (collection: string): any[] => about(collection)?.references ?? [];
  const statusOf = (collection: string) => about(collection)?.fields.find((f: any) => ['status', 'state', 'lifecycleStatus'].includes(f.name))?.name;
  const find = (collection: string, id: unknown) => world.rows(collection).find((r) => r.id === id);
  const now = () => new Date().toISOString();
  const { access, audit, forms = [] } = def;

  /** The record a path of references leads to, or the attribute at its end. */
  function follow(collection: string, row: Row | undefined, path: string): any {
    let here: { collection: string; row: Row | undefined } = { collection, row };
    for (const step of path.split('.')) {
      const ref = refsOf(here.collection).find((r) => r.name === step);
      if (!ref) return here.row?.[step];
      const to = at(ref.resource);
      here = { collection: to, row: find(to, here.row?.[step]?.id) };
    }
    return here.row;
  }
  const ref = (collection: string, row: Row) => ({ id: row.id, href: `${world.base}/${collection}/${row.id}`, ...(row.name ? { name: row.name } : {}) });

  // ── who asks, and what they may do ──

  interface Session { person: string; seen: number }
  const sessions = new Map<string, Session>();
  const secrets = new Map<string, { password: string; temporary?: boolean }>();
  const failures = new Map<string, { count: number; until: number }>();
  const people = access ? at(access.login.resource) : '';
  const meets = (row: Row | undefined, condition: Row) => !!row && Object.entries(condition).every(([k, v]) => same(row[k], v));
  /** Whoever was there from the start has PASSWORD; anybody made later has none until they are given one. */
  const present = new Set(people ? world.rows(people).map((p) => p.id) : []);
  const secretOf = (person: Row) => secrets.get(person.id) ?? { password: present.has(person.id) ? PASSWORD : randomUUID() };

  const tokenOf = (req: Request) => /(?:^|;\s*)session=([\w-]+)/.exec(req.header('cookie') ?? '')?.[1];
  function signedIn(req: Request): Row {
    const session = sessions.get(tokenOf(req) ?? '');
    const person = session && find(people, session.person);
    if (!session || !person || !meets(person, access.login.active) || Date.now() - session.seen > IDLE_SECONDS * 1000) {
      throw new Refusal(401, 'Invalid or missing credentials', 'session');
    }
    session.seen = Date.now();
    if (secretOf(person).temporary && !['/access', '/session', '/session/password'].includes(req.path)) {
      throw new Refusal(403, 'The temporary password has to be changed first', 'password-change');
    }
    return person;
  }

  interface Held { grant: Row; role: Row; rows: Row[] }
  /** The roles a person has at this moment, with their rows of the matrix. */
  function held(person: Row): Held[] {
    const { grant, role, matrix } = access;
    return world.rows(at(grant.resource)).flatMap((g) => {
      const from = grant.from && g[grant.from];
      const until = grant.until && g[grant.until];
      const has = find(at(role.resource), g[grant.role]?.id);
      if (g[grant.user]?.id !== person.id || (from && from > now()) || (until && until <= now()) || !meets(has, role.active ?? {})) return [];
      return [{ grant: g, role: has!, rows: world.rows(at(matrix.resource)).filter((r) => r[matrix.role]?.id === has!.id) }];
    });
  }

  const COLUMNS: Record<string, string[]> = { create: ['create'], read: ['list', 'read'], update: ['update'], delete: ['delete'] };
  /** What a column of a feature gives: `[collection, action]`. */
  const rightsIn = (feature: any, column: string): [string, string][] => [
    ...(COLUMNS[column] && feature.all ? feature.all.map((c: string) => c) : []), ...(feature[column] ?? []),
  ].flatMap((entry: string) => {
    const [collection, action] = entry.split('.');
    return (action ? [action] : COLUMNS[column] ?? []).map((a): [string, string] => [collection, a]);
  });
  const allows = (rows: Row[], collection: string, action: string) => rows.some((row) => {
    const { matrix, features } = access;
    const feature = features[row[matrix.feature]?.id];
    if (!feature) return false;
    if ((row[matrix.buttons?.list] ?? []).some((b: Row) => b[matrix.buttons.action] === `${collection}.${action}` && feature.buttons?.includes(b[matrix.buttons.action]))) return true;
    return Object.entries(matrix.columns).some(([column, attribute]) => row[attribute as string] && rightsIn(feature, column).some(([c, a]) => c === collection && a === action));
  });
  const giving = (person: Row, collection: string, action: string) => held(person).filter((h) => allows(h.rows, collection, action));

  /** `open` = what of it does not count: own, place, kind. */
  function covers({ grant, role }: Held, person: Row, collection: string, row: Row, open: string[] = []): boolean {
    const visible = about(collection)?.visible;
    const reach = access.role.reach ? role[access.role.reach] : 'scoped';
    if (!visible || reach === 'all') return true;
    const own = !!visible.own && (open.includes('own') || follow(collection, row, visible.own)?.id === person.id);
    if (!visible.place || !access.place) return own;
    const anywhere = open.includes('place');
    if (reach === 'own' && (!own || (!anywhere && !follow(collection, row, visible.place)))) return own;
    const { narrow } = access;
    const inReach = anywhere || isFor(grant, follow(collection, row, visible.place));
    if (!inReach || !narrow || !visible.kind || open.includes('kind')) return inReach;
    const only = world.rows(at(narrow.resource)).filter((n) => n[narrow.grant]?.id === grant.id);
    const kind = follow(collection, row, visible.kind);
    return only.length === 0 || only.some((n) => n[narrow.to]?.id === kind?.id);
  }
  /** Is a grant for this place, whatever its role may do there? */
  function isFor(grant: Row, spot: Row | undefined): boolean {
    const { place } = access;
    const form = place.forms[grant[place.when]];
    return form === 'all' || (!!spot && (form?.is ? grant[form.is]?.id === spot.id
      : !!form?.where && Object.entries(form.where).every(([p, g]) => !!grant[g as string] && spot[p]?.id === grant[g as string].id)));
  }
  function reaches(by: Held[], person: Row, collection: string, row: Row | undefined): boolean {
    const as = about(collection)?.visible?.as;
    if (!row) return false;
    if (as) return reaches(by, person, at(refsOf(collection).find((r) => r.name === as).resource), follow(collection, row, as));
    return by.some((h) => covers(h, person, collection, row));
  }

  /** The references that decide who reaches a record: the place first, or the one it is as visible as. */
  function partsOf(collection: string): { attribute: string; says: string }[] {
    const visible = about(collection)?.visible ?? {};
    return ['as', 'place', 'kind', 'own'].flatMap((says) => (visible[says] ? [{ attribute: visible[says].split('.')[0], says }] : []));
  }
  /** A record that would be where the caller does not reach it, with the attribute that would have to be another. */
  function outside(person: Row, collection: string, action: string, row: Row): Refusal {
    const parts = partsOf(collection);
    const { attribute } = parts.find(({ says }) => giving(person, collection, action).some((h) => covers(h, person, collection, row, [says]))) ?? parts[0];
    return new Refusal(403, 'The record would be out of your reach', 'place', { errors: [{ path: attribute, code: 'place', message: `is outside of what you may ${action}` }] });
  }

  const OPERATIONS: Record<string, string> = { list: 'list', retrieve: 'read', create: 'create', update: 'update', delete: 'delete' };
  const formOf = (collection: string) => forms.find((f: any) => at(f.record) === collection);
  const definitionOf = (collection: string) => forms.find((f: any) => at(f.definition.resource) === collection);
  function everything(collection: string): string[] {
    const form = formOf(collection);
    return [
      ...Object.keys(OPERATIONS).filter((o) => (about(collection).operations ?? Object.keys(OPERATIONS)).includes(o)).map((o) => OPERATIONS[o]),
      ...(about(collection).actions ?? []).map((a: any) => a.name),
      ...(form ? ['start', 'fill', 'submit', ...(form.decision ? ['approve', 'revise'] : [])] : []),
      ...(definitionOf(collection) ? ['publish'] : []),
      ...(collection === people ? ['resetPassword'] : []),
    ];
  }
  /** Who asks, if they may do this at all; and whether they reach a record. */
  function caller(req: Request, collection: string, action: string) {
    if (!access) return { person: undefined, sees: () => true };
    const person = signedIn(req);
    const by = giving(person, collection, action);
    if (!by.length) throw new Refusal(403, 'Forbidden');
    return { person, sees: (row: Row) => reaches(by, person, collection, row) };
  }
  function reached(req: Request, collection: string, id: string, action: string) {
    const { person, sees } = caller(req, collection, action);
    const row = find(collection, id);
    if (!row || !sees(row)) throw new Refusal(404, `${about(collection).name} ${id} not found`);
    const seen = req.header('if-match');
    if (seen && seen !== world.etag(row) && !FILLING.includes(action)) throw new Refusal(412, `${about(collection).name} ${id} has been changed in the meantime`);
    return { person, row };
  }

  // ── what is written down along the way ──

  function record(collection: string, values: Row): Row {
    const id = randomUUID();
    const row = clean({ id, href: `${world.base}/${collection}/${id}`, ...values });
    world.rows(collection).unshift(row);
    return row;
  }
  const isButton = (name: string) => Object.values<any>(access?.features ?? {}).some((f) => f.buttons?.includes(name));
  /** What an attribute and a value of it are called: the audit log is read by people. */
  function called(fields: any[], name: string, v: unknown): string | undefined {
    if (isEmpty(v)) return undefined;
    const about = fields.find((f) => f.name === name) ?? {};
    if (Array.isArray(v)) return v.map((entry) => attributesOf(about.fields ?? [], entry)).join('\n');
    if (typeof v === 'object') return (v as Row).name ?? (about.resource && find(at(about.resource), (v as Row).id)?.name) ?? (v as Row).id ?? JSON.stringify(v);
    return about.labels?.[String(v)] ?? (isButton(String(v)) ? buttonName(String(v)) : String(v));
  }
  const attributesOf = (fields: any[], entry: Row) => Object.entries(entry).filter(([k]) => !/^(id|href)$/.test(k)).map(([k, v]) => `${fields.find((f) => f.name === k)?.label ?? k}: ${called(fields, k, v)}`).join(', ');

  function noted(collection: string, action: string, person: Row | undefined, before: Row | undefined, after: Row | undefined, reason?: string) {
    const row = after ?? before!;
    const { history } = about(collection);
    const status = statusOf(collection);
    const copied = Object.keys(history?.copy ?? {});
    if (history && after && (!before || !same(before[status], after[status]) || copied.some((to) => !same(before[history.copy[to]]?.id, after[history.copy[to]]?.id)))) {
      record(at(history.resource), {
        [history.of]: ref(collection, after), ...(history.from ? { [history.from]: before?.[status] } : {}), [history.to]: after[status], [history.at]: now(),
        ...(history.by && person ? { [history.by]: ref(people, person) } : {}), ...(history.reason ? { [history.reason]: reason } : {}),
        ...Object.fromEntries(copied.map((to) => [to, after[history.copy[to]]])),
      });
    }
    if (!audit || about(collection).audit === false || at(audit.resource) === collection) return;
    const { fields, references = [], collections = [] } = about(collection);
    const attributes = [...fields, ...references, ...collections];
    /** Of a list, only what the other one does not have. */
    const text = (k: string, from?: Row, to?: Row) => called(attributes, k, Array.isArray(from?.[k]) ? from[k].filter((x: Row) => !(to?.[k] ?? []).some((y: Row) => same(x, y))) : from?.[k]);
    const names = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter((k) => !/^(id|href|@.*|__.*)$/.test(k) && !same(before?.[k], after?.[k]));
    record(at(audit.resource), {
      [audit.at]: now(), [audit.action]: action, [audit.type]: collection, [audit.key]: row.id, ...(audit.name ? { [audit.name]: row.name } : {}),
      ...(audit.reason ? { [audit.reason]: reason } : {}), ...(audit.by && person ? { [audit.by]: ref(people, person) } : {}),
      ...(audit.changes ? { [audit.changes.list]: names.map((k) => clean({
        [audit.changes.attribute]: attributes.find((x) => x.name === k)?.label ?? k, [audit.changes.old]: text(k, before, after), [audit.changes.new]: text(k, after, before),
      })) } : {}),
    });
  }

  /** Nobody changes what they may do themselves, and somebody can always change what others may. */
  function rightsKept(collection: string, person: Row | undefined, before: Row | undefined, after: Row | undefined) {
    if (!access || !person) return;
    const { login, role, grant, matrix, narrow, place, keep = [] } = access;
    const mine = held(person);
    const own = [before, after].some((row) => row && (
      (collection === at(login.resource) && row.id === person.id && meets(before, login.active) !== meets(after, login.active))
      || (collection === at(role.resource) && mine.some((h) => h.role.id === row.id))
      || (collection === at(grant.resource) && row[grant.user]?.id === person.id)
      || (collection === at(matrix.resource) && mine.some((h) => h.role.id === row[matrix.role]?.id))
      || (place && collection === at(place.resource) && before && after && mine.some((h) => h.role[role.reach] !== 'all' && isFor(h.grant, before) !== isFor(h.grant, after)))
      || (narrow && collection === at(narrow.resource) && find(at(grant.resource), row[narrow.grant]?.id)?.[grant.user]?.id === person.id)));
    if (own) throw new Refusal(403, 'Nobody changes what they may do themselves', 'own-access');
    const canAll = (p: Row) => keep.every((id: string) => held(p).some((h) => !(grant.until && h.grant[grant.until]) && h.rows.some((r) => r[matrix.feature]?.id === id && r[matrix.columns.update])));
    if (keep.length && !world.rows(people).some((p) => meets(p, login.active) && canAll(p))) throw new Refusal(409, 'Nobody would be left who can manage access', 'last-admin');
  }
  /** Whoever has the password or the login of somebody can sign in as them, with all they may do. */
  function isAbove(row: Row, person: Row | undefined): boolean {
    const { matrix, keep = [] } = access;
    const may = (p: Row): string[] => held(p).flatMap((h) => h.rows).filter((r) => keep.includes(r[matrix.feature]?.id)).flatMap((r) => [
      ...Object.keys(matrix.columns).filter((c) => !['read', 'export'].includes(c) && r[matrix.columns[c]]).map((c) => `${r[matrix.feature].id} ${c}`),
      ...(r[matrix.buttons?.list] ?? []).map((b: Row) => b[matrix.buttons.action]),
    ]);
    return !!person && person.id !== row.id && may(row).some((x) => !may(person).includes(x));
  }
  const tooHigh = () => new Refusal(403, 'This person can change what others may do', 'rights');
  /** Does it, checks the rights that are left, and takes it back if they are not. */
  function keepingRights<T>(collection: string, person: Row | undefined, before: Row | undefined, act: () => { row?: Row; result: T }): T {
    const all = world.rows(collection);
    const copy = [...all];
    const { row, result } = act();
    try {
      rightsKept(collection, person, before, row);
    } catch (err) {
      all.splice(0, all.length, ...copy);
      throw err;
    }
    // whoever stops being active is out, and stays out when they come back
    if (access && collection === people && before && !meets(row, access.login.active)) for (const [token, s] of sessions) if (s.person === before.id) sessions.delete(token);
    return result;
  }

  // ── what can be chosen ──

  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: def.timeZone ?? 'UTC' }).format(new Date());
  /** Is a record about this moment, by the attributes that say from when and until when? A day counts as a whole. */
  const counts = (row: Row, { from, until }: { from?: string; until?: string }) => {
    const [since, end] = [from && row[from], until && row[until]];
    const moment = (at: string) => (at.length === 10 ? today() : now());
    return !(since && since > moment(since)) && !(end && (end.length === 10 ? end < today() : end <= now()));
  };
  const comparisons = (where: Row = {}) => Object.entries(where).filter(([, v]) => v?.same) as [string, { same: string }][];
  const fixed = (where: Row = {}) => Object.entries(where).filter(([, v]) => !v?.same);
  const isLike = (collection: string, row: Row, where?: Row) => fixed(where).every(([path, wanted]) => { const is = follow(collection, row, path); return same(is?.id ?? is, wanted); });
  /** Does it have in common what it should with the record `by`? What that one does not refer to says nothing. */
  const goesWith = (collection: string, row: Row, where: Row | undefined, of: string, by: Row) => comparisons(where).every(([path, { same: other }]) => {
    if (!by[other.split('.')[0]]?.id) return true;
    const [mine, theirs] = [follow(collection, row, path)?.id, follow(of, by, other)?.id];
    return mine !== undefined && mine === theirs;
  });
  const others = (r: any): string[] => [...comparisons(r.where), ...comparisons(r.has?.where)].map(([, { same: path }]) => path.split('.')[0]);
  const isReferredTo = (r: any, row: Row, of: string, by: Row) => {
    const collection = at(r.has.resource);
    return world.rows(collection).some((x) => x[r.has.by]?.id === row.id && counts(x, r.has) && isLike(collection, x, r.has.where) && goesWith(collection, x, r.has.where, of, by));
  };
  /** Can `row` be chosen for a reference of the record `by`: what it is like itself, and what it has to go with. */
  function canBe(r: any, row: Row, of: string, by: Row, chosen = true): boolean {
    const asksOthers = comparisons(r.has?.where).length > 0;
    return (!chosen || (isLike(at(r.resource), row, r.where) && counts(row, r))) && goesWith(at(r.resource), row, r.where, of, by)
      && (!r.has || (!chosen && !asksOthers) || isReferredTo(r, row, of, by));
  }
  /** Refuses what cannot be chosen. What was chosen before stays, unless it no longer goes with something else that has changed. */
  function choosable(collection: string, before: Row | undefined, after: Row) {
    const changed = (name: string) => !same(before?.[name]?.id, after[name]?.id);
    const wrong = refsOf(collection).filter((r) => {
      const row = after[r.name] && find(at(r.resource), after[r.name].id);
      return row && (changed(r.name) || others(r).some(changed)) && !canBe(r, row, collection, after, changed(r.name));
    });
    if (wrong.length) throw new Refusal(422, wrong.map((r) => `${r.name} references a record that cannot be chosen`).join('; '), undefined, { errors: wrong.map((r) => ({ path: r.name, code: 'choice', message: 'references a record that cannot be chosen' })) });
  }
  /** What a list is limited to when it is asked for what can be chosen (choiceFor, choiceWith.…). */
  function offered(req: Request, collection: string): (row: Row) => boolean {
    const text = req.params.get('choiceFor');
    if (!text) return () => true;
    const [of, action, attribute, ...more] = text.split('.');
    const r = refsOf(of).find((x) => x.name === attribute && at(x.resource) === collection);
    if (!r || more.length) throw new Refusal(400, `choiceFor: no ${collection} is chosen there`);
    const given: Row = {};
    for (const [key, id] of req.params) if (key.startsWith('choiceWith.') && id) given[key.slice('choiceWith.'.length)] = { id };
    const person = access && signedIn(req);
    if (person && !giving(person, of, action).length) throw new Refusal(403, 'Forbidden');
    if (person && action === 'create') for (const x of refsOf(of)) if (x.initial === 'me' && x.name !== attribute) given[x.name] ??= { id: person.id };
    const open = partsOf(of).filter((p) => p.attribute !== attribute && !given[p.attribute]).map((p) => p.says);
    const placed = !!person && partsOf(of).some((p) => p.attribute === attribute && p.says !== 'own');
    const form = person && formOf(of);
    const doer = form?.who === attribute;
    return (row) => {
      const by = { ...given, [attribute]: { id: row.id } };
      const reachedBy = (who: Row, step: string) => (about(of)?.visible?.as ? reaches(giving(who, of, step), who, of, by) : giving(who, of, step).some((h) => covers(h, who, of, by, open)));
      return canBe(r, row, of, given) && (!placed || reachedBy(person!, action)) && (!doer || (meets(row, access.login.active) && reachedBy(row, 'fill') && !gone(form, row, of, given)));
    };
  }

  // ── work nobody can do any more, or could check (docs/app-contract.md, 1.6) ──

  const undone = (form: any) => [form.status.open, form.status.filling, form.status.revise];
  /** Where somebody works or is going to, and where they did: is it this place? */
  function worked(person: Row, there: Row | undefined, over: boolean): boolean {
    const { work } = access.review;
    const today = now().slice(0, 10);
    return world.rows(at(work.resource)).some((w) => w[work.user]?.id === person.id && w[work.place]?.id === there?.id && (over || !w[work.until] || w[work.until] >= today));
  }
  /** Did they work where this piece of work is, and no longer do? */
  function gone(form: any, person: Row, collection: string, row: Row): boolean {
    const there = form.release?.moved && follow(collection, row, about(collection).visible.place);
    return !!there && worked(person, there, true) && !worked(person, there, false);
  }
  /** Could this person do this piece of work now? */
  function able(form: any, id: string | undefined, row: Row): boolean {
    const collection = at(form.record);
    const person = find(people, id);
    return !!person && meets(person, access.login.active) && reaches(giving(person, collection, 'fill'), person, collection, row) && !gone(form, person, collection, row);
  }
  /** Work goes back to nobody when whoever has it can no longer do it; `left` = it was at a place where they no longer work. */
  function release(by: Row | undefined, who: (string | undefined)[], left?: string) {
    const form = forms.find((f: any) => f.release);
    if (!form) return;
    const collection = at(form.record);
    for (const row of [...world.rows(collection)]) {
      const person = row[form.who]?.id;
      if (!who.includes(person) || !undone(form).includes(row[statusOf(collection)])) continue;
      const there = left && follow(collection, row, about(collection).visible.place);
      const gone = there ? there.id === left && !worked(find(people, person)!, there, false) : !left && !able(form, person, row);
      if (gone) noted(collection, 'release', by, row, world.change(collection, row.id, { [form.who]: null }), form.release.reason);
    }
  }
  /** What the time brings about: work that was never sent is closed when its time is over, and people lose work as their grants end. */
  function tidy() {
    const form = forms.find((f: any) => f.expires || f.release);
    if (!form || !access) return;
    const collection = at(form.record);
    const status = statusOf(collection)!;
    const all = [...world.rows(collection)];
    for (const row of form.expires ? all : []) {
      if (![form.status.open, form.status.filling].includes(row[status]) || whyNot(form, row) !== 'closed') continue;
      noted(collection, 'expire', undefined, row, world.change(collection, row.id, { [status]: form.expires.to }), form.expires.reason);
    }
    if (form.release) release(undefined, [...new Set(all.flatMap((row) => row[form.who]?.id ?? []))]);
  }
  /** What a change of a record means for the work somebody has. */
  function freed(collection: string, by: Row | undefined, before: Row | undefined, after: Row | undefined) {
    const form = forms.find((f: any) => f.release);
    if (!form || !access) return;
    const { login, grant, narrow, review } = access;
    const both = [before, after].filter(Boolean) as Row[];
    if (collection === people && before && !meets(after, login.active)) release(by, [before.id]);
    if (collection === at(grant.resource) && before) release(by, both.map((g) => g[grant.user]?.id));
    if (narrow && collection === at(narrow.resource)) release(by, both.map((n) => find(at(grant.resource), n[narrow.grant]?.id)?.[grant.user]?.id));
    if (form.release.moved && collection === at(review.work.resource)) for (const w of both) release(by, [w[review.work.user]?.id], w[review.work.place]?.id);
  }
  /** Could somebody else than `who` check what is done here, of this kind? */
  function checkable(form: any, there: Row | undefined, kind: Row | undefined, who?: string): boolean {
    const { role, place, narrow } = access;
    return world.rows(people).some((p) => p.id !== who && meets(p, access.login.active) && giving(p, at(form.record), 'approve').some((h) => {
      const reach = role.reach ? h.role[role.reach] : 'scoped';
      if (reach !== 'scoped') return reach === 'all';
      const only = narrow ? world.rows(at(narrow.resource)).filter((n) => n[narrow.grant]?.id === h.grant.id) : [];
      return (!place || isFor(h.grant, there)) && (!only.length || only.some((n) => n[narrow.to]?.id === kind?.id));
    }));
  }
  /** The definition a plan stands for: the one in force. */
  const inForce = (form: any, plan: Row) => world.rows(at(form.definition.resource)).find((v) => v[statusOf(at(form.definition.resource))] === form.definition.publish.to && v[form.definition.publish.replaces.by]?.id === plan[form.checkers.plan.of]?.id);
  const kindOf = (form: any, version: Row | undefined) => about(at(form.record)).visible?.kind && follow(at(form.definition.resource), version, about(at(form.record)).visible.kind.split('.').slice(1).join('.'));
  /** Is this plan for something that has to be checked where nobody could? */
  function unchecked(form: any, plan: Row): boolean {
    const p = form.checkers.plan;
    const version = inForce(form, plan);
    if ((p.until && plan[p.until] && plan[p.until] < now().slice(0, 10)) || !version || !meets(version, form.definition.review ?? {})) return false;
    return !checkable(form, find(at(access.place.resource), plan[p.place]?.id), kindOf(form, version));
  }
  /** Work that has to be checked is only planned where somebody else can do that. */
  function checked(collection: string, before: Row | undefined, after: Row) {
    const form = forms.find((f: any) => f.checkers);
    if (!form || !access) return;
    const nobody = (path: string) => new Refusal(422, 'Nobody else could check it there', undefined, { errors: [{ path, code: 'checker', message: 'leaves nobody else who could check the work' }] });
    const kept = (names: string[]) => !!before && names.every((n) => same(before[n]?.id, after[n]?.id));
    const p = form.checkers.plan;
    if (p && collection === at(p.resource) && !kept([p.of, p.place]) && unchecked(form, after)) throw nobody(p.place);
    if (collection !== at(form.record)) return;
    const { visible } = about(collection);
    const where = visible.place.split('.')[0];
    const here = kept([where, form.definition.by]);
    if (here && (!after[form.who] || kept([form.who]))) return;
    const version = follow(collection, after, form.definition.by);
    if (meets(version, form.definition.review ?? {}) && !checkable(form, follow(collection, after, visible.place), kindOf(form, version), after[form.who]?.id)) throw nobody(here ? form.who : where);
  }

  // ── plain records ──

  const counters = new Map<string, number>();
  function numbered(pattern: string): string {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: def.timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((p) => [p.type, p.value]));
    const dated = pattern.replace('{yyyy}', parts.year).replace('{yy}', parts.year.slice(2)).replace('{MM}', parts.month).replace('{dd}', parts.day);
    const next = (counters.get(dated) ?? 0) + 1;
    counters.set(dated, next);
    return dated.replace(/\{(0+)\}/, (_m, zeros: string) => String(next).padStart(zeros.length, '0'));
  }

  /** What the service makes of the attributes of a request, or refuses them. */
  function prepared(collection: string, values: Row, before?: Row, person?: Row): Row {
    const { fields, unique = [], actions = [], collections = [], name } = about(collection);
    const refs = refsOf(collection);
    const asked = actions.flatMap((a: any) => (a.kind === 'copy' ? [] : (a.ask ?? []).map((q: any) => q.name ?? q)));
    const closed = (f: any) => f.managed || f.autoNumber || f.type === 'file' || (before && asked.includes(f.name));
    const out = Object.fromEntries(Object.entries(values).filter(([k]) => ![...fields, ...refs].some((f: any) => f.name === k && closed(f))));
    if (!before) {
      for (const f of fields) if (f.initial !== undefined) out[f.name] ??= f.initial;
      for (const r of refs) if (r.initial === 'me' && person && isEmpty(out[r.name]?.id)) out[r.name] = ref(people, person);
    }
    const all = { ...before, ...out };
    choosable(collection, before, all);
    const value = (row: Row, attribute: string) => (refs.some((r) => r.name === attribute) ? row[attribute]?.id : norm(row[attribute]));
    for (const set of [...fields.filter((f: any) => f.unique).map((f: any) => [f.name]), ...unique]) {
      const twin = world.rows(collection).find((r) => r.id !== before?.id && set.every((a: string) => value(all, a) && value(r, a) === value(all, a)));
      if (twin) throw new Refusal(409, `${set.join(', ')} is already used by another ${name}`, undefined, { errors: set.map((a: string) => ({ path: a, message: `is already used by another ${name}` })) });
    }
    // an entry of a list has all it needs, and an id of its own at every save
    const lists = collections.filter((c: any) => out[c.name]);
    const blank = lists.flatMap((c: any) => out[c.name].flatMap((entry: Row, i: number) => c.fields.filter((f: any) => f.required && isEmpty(entry[f.name])).map((f: any) => mandatory(`${c.name}[${i}].${f.name}`))));
    if (blank.length) throw badRequest(blank);
    for (const c of lists) out[c.name] = out[c.name].map((entry: Row) => ({ id: randomUUID(), ...entry }));
    return out;
  }

  /** What a record has to be besides its attributes: whoever is asked can do the work, a grant says where it applies, and there is one draft. */
  function sound(collection: string, before: Row | undefined, after: Row) {
    const form = formOf(collection);
    const who = form && access && after[form.who]?.id;
    if (who && !(before && refsOf(collection).every((r) => same(before[r.name]?.id, after[r.name]?.id)))) {
      if (!able(form, who, after)) {
        throw new Refusal(422, 'Whoever is asked has to be able to do it', undefined, { errors: [{ path: form.who, code: 'able', message: 'cannot do it yet' }] });
      }
    }
    checked(collection, before, after);
    if (access?.place && collection === at(access.grant.resource)) {
      const { grant, place } = access;
      const where = place.forms[after[place.when]];
      const needed = where === 'all' ? [grant.reason].filter(Boolean) : where?.is ? [where.is] : Object.values(where?.where ?? {}) as string[];
      const missing = needed.filter((name) => isEmpty(after[name]?.id ?? after[name]));
      if (missing.length) throw badRequest(missing.map(mandatory));
    }
    for (const { once } of about(collection).actions ?? []) {
      const status = statusOf(collection);
      if (once && after[status] === once.status && world.rows(collection).some((r) => r.id !== before?.id && r[status] === once.status && r[once.by]?.id === after[once.by]?.id)) {
        throw new Refusal(409, `There is one with the status ${once.status} already`, 'exists');
      }
    }
  }

  /** A record that is filled in, or a form that is in force, does not change under anybody's hands. */
  function changeable(collection: string, row: Row, values?: Row) {
    const [form, made] = [formOf(collection), definitionOf(collection)];
    const status = row[statusOf(collection)];
    const names = values ? Object.keys(values).filter((k) => !same(values[k]?.id ?? values[k], row[k]?.id ?? row[k])) : ['record'];
    const free = form && [form.status.filling, form.status.revise].includes(status) ? [form.opens, form.due, form.closes] : [];
    const wrong = (form && status !== form.status.open) || (made && status !== made.definition.publish.from) ? names.filter((k) => !free.includes(k)) : [];
    if (wrong.length) throw new Refusal(409, `${wrong.join(', ')} cannot be changed while the status is ${status}`, 'status');
  }

  // ── files ──

  interface Stored { bytes: Buffer; type: string; name: string; collection: string; record: string; open?: boolean; round?: string }
  const files = new Map<string, Stored>();
  const address = (id: string) => `${world.base}/file/${id}`;
  function stored(req: Request, rule: { accept?: string[]; maxSizeKb?: number }, owner: Pick<Stored, 'collection' | 'record' | 'open' | 'round'>): string {
    const type = typeOf(req.body);
    if (rule.accept && !rule.accept.includes(type)) throw new Refusal(400, `A file of this kind is not accepted: ${rule.accept.join(', ')}`, 'file-type');
    if (rule.maxSizeKb && req.body.length > rule.maxSizeKb * 1024) throw new Refusal(413, `The file is larger than ${rule.maxSizeKb} KB`, 'file-size');
    const id = randomUUID();
    files.set(id, { bytes: req.body, type, name: req.params.get('name') ?? 'file', ...owner });
    return id;
  }
  function opened(req: Request, id: string): Reply {
    const file = files.get(id);
    const missing = new Refusal(404, `file ${id} not found`);
    if (access) {
      const person = signedIn(req);
      const row = file && find(file.collection, file.record);
      if (!row || (!file.open && !reaches(giving(person, file.collection, 'read'), person, file.collection, row))) throw missing;
      const form = formOf(file.collection);
      const round = form && file.round ? find(at(form.round.resource), file.round) : undefined;
      if (form && round && !round[form.round.submitted] && row[form.who]?.id !== person.id) throw missing;
      if (form && ![form.photo, form.signature].some((k: any) => k && world.rows(at(k.resource)).some((f) => f[k.url] === address(id) && !f[k.removed]))) throw missing;
    }
    if (!file) throw missing;
    return { status: 200, body: file.bytes, headers: { 'Content-Type': file.type, 'Cache-Control': 'private, no-cache' } };
  }
  function attached(req: Request, collection: string, id: string, field: any, own = false): Row {
    const { person, row } = own ? { person: signedIn(req), row: find(collection, id)! } : reached(req, collection, id, 'update');
    changeable(collection, row);
    const value = req.method === 'DELETE' ? null : address(stored(req, field, { collection, record: id, open: field.public }));
    const after = world.change(collection, id, { [field.name]: value });
    noted(collection, 'update', person, row, after);
    return after;
  }

  // ── steps ──

  function possible(req: Request, collection: string, id: string): string[] {
    const { person, row } = reached(req, collection, id, 'read');
    const status = row[statusOf(collection)];
    const [form, made] = [formOf(collection), definitionOf(collection)];
    const FORM: Record<string, string[]> = form ? {
      start: [form.status.open, form.status.revise], fill: [form.status.filling], submit: [form.status.filling], approve: [form.status.review], revise: [form.status.review],
    } : made ? { publish: [made.definition.publish.from] } : {};
    return everything(collection).filter((a) => !['list', 'read', 'create'].includes(a)).filter((a) => {
      if (person && !reaches(giving(person, collection, a), person, collection, row)) return false;
      if (a === 'resetPassword') return meets(row, access.login.active) && !isAbove(row, person);
      if (a === 'update' || a === 'delete') {
        if (made) return status === made.definition.publish.from;
        return !form || status === form.status.open || (a === 'update' && FORM.start.concat(FORM.fill).includes(status));
      }
      if (access?.review && collection === at(access.review.item.resource)) {
        const { period: p, item: i } = access.review;
        const decides = asksFor(about(collection).actions.find((x: any) => x.name === a), i.decision);
        if (personOf(row) === person?.id) return false;
        if (row[i.reviewer]?.id !== person?.id) return !decides && left(row);
        return !decides || find(at(p.resource), row[i.period]?.id)?.[statusOf(at(p.resource))] === p.open;
      }
      if (FORM[a]) return FORM[a].includes(status) && (['approve', 'revise', 'publish'].includes(a) || row[form.who]?.id === person?.id);
      const own = about(collection).actions?.find((x: any) => x.name === a);
      if (own && closes(collection, own) && undecidedIn(row).length > 0) return false;
      return !own?.from || own.from.includes(status);
    });
  }

  function filled(set: Row, person: Row | undefined, collection: string): Row {
    const value = (k: string, v: unknown) => {
      if (v === 'now') return now();
      if (v === 'me') return person && (refsOf(collection).some((r) => r.name === k) ? ref(people, person) : person.name);
      return v;
    };
    return Object.fromEntries(Object.entries(set).map(([k, v]) => [k, value(k, v)]));
  }

  /** A step does not take a record to where the caller does not reach it. */
  function within(person: Row | undefined, collection: string, action: string, before: Row, after: Row) {
    const moved = partsOf(collection).some(({ attribute, says }) => says !== 'own' && !same(before[attribute]?.id, after[attribute]?.id));
    if (person && moved && !reaches(giving(person, collection, action), person, collection, after)) throw outside(person, collection, action, after);
  }

  function step(req: Request, collection: string, id: string, action: any, body: Row): Reply {
    const { person, row } = reached(req, collection, id, action.name);
    const status = statusOf(collection);
    if (action.from && !action.from.includes(row[status])) throw new Refusal(409, `${words(action.name)} is not possible while the status is ${row[status]}`, 'status');
    const asks: { name: string; optional?: boolean }[] = (action.ask ?? []).map((q: any) => (typeof q === 'string' ? { name: q } : q));
    const reason = action.reason ? String(body.reason ?? '').trim() : '';
    const missing = [
      ...asks.filter((q) => !q.optional && isEmpty(body[q.name]?.id ?? body[q.name])).map((q) => q.name),
      ...(action.reason && !action.reason.optional && !reason ? ['reason'] : []),
    ];
    if (missing.length) throw badRequest(missing.map(mandatory));
    const given = Object.fromEntries(asks.filter((q) => q.name in body).map((q) => [q.name, body[q.name]]));
    const values = { ...given, ...filled(action.set ?? {}, person, collection), ...(action.to ? { [status]: action.to } : {}) };

    if (action.kind === 'copy') {
      const twin = action.once && world.rows(collection).find((r) => r[status] === action.once.status && r[action.once.by]?.id === row[action.once.by]?.id);
      if (twin) throw new Refusal(409, `There is one with the status ${action.once.status} already`, 'exists');
      const next = Object.fromEntries(Object.entries(action.next ?? {}).map(([k, by]) => [k, 1 + Math.max(...world.rows(collection).filter((r) => r[by as string]?.id === row[by as string]?.id).map((r) => Number(r[k]) || 0))]));
      choosable(collection, row, { ...row, ...values });
      within(person, collection, action.name, row, { ...row, ...values });
      const { id: _id, href: _href, ...rest } = structuredClone(row);
      const made = record(collection, { ...rest, ...values, ...next });
      noted(collection, action.name, person, undefined, made);
      freed(collection, person, undefined, made);
      return { status: 201, body: world.show(collection, made), headers: { ETag: world.etag(made) } };
    }
    if (access?.review) reviewed(collection, action, row, values, person);
    choosable(collection, row, { ...row, ...values });
    within(person, collection, action.name, row, { ...row, ...values });
    if (hands(collection, action)) reviewable(collection, { ...row, ...values }, row);
    sound(collection, row, { ...row, ...values });
    const after = keepingRights(collection, person, row, () => { const changed = world.change(collection, id, values); return { row: changed, result: changed }; });
    noted(collection, action.name, person, row, after, reason || undefined);
    freed(collection, person, row, after);
    if (hands(collection, action)) handedOver(after, action, person, reason);
    return { status: 200, body: world.show(collection, after), headers: { ETag: world.etag(after) } };
  }

  // ── access reviews ──

  const asksFor = (action: any, name: string) => (action.ask ?? []).some((q: any) => (q.name ?? q) === name);
  /** Is this the step that gives a review to somebody else? */
  const hands = (collection: string, action: any) => !!access?.review && collection === at(access.review.period.resource) && action.kind !== 'copy' && asksFor(action, access.review.period.reviewer);
  const personOf = (item: Row) => find(at(access.grant.resource), item[access.review.item.grant]?.id)?.[access.grant.user]?.id;
  /** What nobody has decided about goes to whoever reviews from now on. */
  function handedOver(period: Row, action: any, person: Row | undefined, reason: string) {
    const { period: p, item: i } = access.review;
    for (const x of undecidedIn(period)) {
      const to = (personOf(x) === period[p.reviewer].id && period[p.second]) || period[p.reviewer];
      if (to.id !== x[i.reviewer]?.id) noted(at(i.resource), action.name, person, x, world.change(at(i.resource), x.id, { [i.reviewer]: ref(people, find(people, to.id)!) }), reason);
    }
  }
  /** Can whoever has been asked about an item no longer decide? Then others may say what became of it. */
  function left(item: Row): boolean {
    const { period: p, item: i } = access.review;
    const reviewer = find(people, item[i.reviewer]?.id);
    const decide = named(i.resource).actions.find((a: any) => asksFor(a, i.decision)).name;
    return named(p.resource).actions.some((a: any) => hands(at(p.resource), a)) && !(reviewer && meets(reviewer, access.login.active) && giving(reviewer, at(i.resource), decide).length);
  }

  /** Whoever is asked to review has to be able to; `before` = the review there is already, whose open items they get. */
  function reviewable(collection: string, period: Row, before?: Row) {
    const { period: p, item: i } = access.review;
    if (collection !== at(p.resource)) return;
    const step = named(i.resource).actions.find((a: any) => (a.ask ?? []).some((q: any) => (q.name ?? q) === i.decision)).name;
    const unable = [p.reviewer, p.second].filter((name) => name && period[name] && !(meets(find(people, period[name].id), access.login.active) && giving(find(people, period[name].id)!, at(i.resource), step).length));
    if (unable.length) throw new Refusal(422, 'Whoever reviews has to be allowed to', undefined, { errors: unable.map((path) => ({ path, code: 'choice', message: 'may not decide about access' })) });
    const [first, second] = [period[p.reviewer]?.id, p.second && period[p.second]?.id];
    const theirs = before ? undecidedIn(before).map(personOf) : grantsIn(period).map((g) => g[access.grant.user].id);
    if ((!second || second === first) && theirs.includes(first)) {
      throw new Refusal(409, 'Somebody else has to decide about the reviewer\'s own access', 'own-access', p.second ? { errors: [{ path: p.second, code: second ? 'choice' : 'required', message: 'has to be somebody else' }] } : {});
    }
  }
  /** The grants in force a period is about. */
  function grantsIn(period: Row): Row[] {
    const { grant, role, login, place } = access;
    const { period: p } = access.review;
    const wanted = (p.narrow ?? []).filter((n: string) => period[n]);
    const isPlace = (n: string) => !!place && (refsOf(at(p.resource)).find((r) => r.name === n).resource === place.resource || refsOf(at(place.resource)).some((r) => r.name === n));
    const covered = (g: Row, there: Row) => { const form = place.forms[g[place.when]]; return form === 'all' || (form?.is ? g[form.is]?.id === there.id : !!form && Object.entries(form.where).every(([k, by]) => !!g[by as string] && there[k]?.id === g[by as string].id)); };
    return world.rows(at(grant.resource)).filter((g) => {
      if (!meets(find(people, g[grant.user]?.id), login.active) || !find(at(role.resource), g[grant.role]?.id)) return false;
      if ((grant.from && g[grant.from] > now()) || (grant.until && g[grant.until] && g[grant.until] <= now())) return false;
      if (wanted.some((n: string) => !isPlace(n) && period[n].id !== g[n]?.id)) return false;
      const where = wanted.filter(isPlace);
      return !where.length || world.rows(at(place.resource)).some((there) => covered(g, there) && where.every((n: string) => (n in there ? there[n].id : there.id) === period[n].id));
    });
  }
  /** What the matrix gives a role, in words: a feature in each line. */
  function rightsOf(role: Row): string {
    const { matrix, features } = access;
    const rows = world.rows(at(matrix.resource)).filter((r) => r[matrix.role]?.id === role.id);
    return world.rows(at(named(matrix.resource).references.find((x: any) => x.name === matrix.feature).resource)).flatMap(({ id, name }) => {
      const r = rows.find((x) => x[matrix.feature]?.id === id);
      if (!r) return [];
      const feature = features[id] ?? {};
      const buttons = (r[matrix.buttons?.list] ?? []).map((b: Row) => b[matrix.buttons.action]).filter((b: string) => feature.buttons?.includes(b));
      const given = [...Object.keys(matrix.columns).filter((c) => r[matrix.columns[c]] && rightsIn(feature, c).length).map((c) => WORDS[c]), ...buttons.map(buttonName)];
      return given.length ? [`${name}: ${given.join(', ')}`] : [];
    }).join('\n');
  }
  /** The places where somebody works now. */
  function worksAt(person: Row): Row[] {
    const { work } = access.review;
    if (!work) return [];
    const today = now().slice(0, 10);
    const there = world.rows(at(work.resource)).filter((w) => w[work.user]?.id === person.id && !(work.from && w[work.from] > today) && !(work.until && w[work.until] && w[work.until] < today));
    return world.rows(at(access.place.resource)).filter((p) => there.some((w) => w[work.place]?.id === p.id));
  }
  /** Reasons to look at a grant twice. */
  function noticed(grant: Row, person: Row, role: Row): string[] {
    const { place, matrix, review, role: roles } = access;
    const rows = world.rows(at(matrix.resource)).filter((r) => r[matrix.role]?.id === role.id);
    const form = forms.find((f: any) => f.decision);
    const may = (step: string) => !!form && held(person).some((h) => allows(h.rows, at(form.record), step));
    const known = named(review.item.resource).collections.find((c: any) => c.name === review.item.indicators.list).fields.find((f: any) => f.name === review.item.indicators.code).enum;
    const own = roles.reach && role[roles.reach] === 'own';
    return Object.entries({
      no_active_assignment: !!review.work && own && !worksAt(person).some((p) => { const f = place.forms[grant[place.when]]; return f === 'all' || (f?.is ? grant[f.is]?.id === p.id : !!f && Object.entries(f.where).every(([k, by]) => p[k]?.id === grant[by as string]?.id)); }),
      all_data_scope: place?.forms[grant[place.when]] === 'all' && !own,
      executor_and_verifier: may('fill') && may('approve'),
      role_not_relevant: rows.every((r) => !Object.values(matrix.columns).some((c) => r[c as string])),
    }).filter(([code, is]) => is && (!known || known.includes(code))).map(([code]) => code);
  }
  function openedReview(collection: string, period: Row) {
    const { period: p, item: i } = access.review;
    if (collection !== at(p.resource)) return;
    const { grant, role, place } = access;
    const none = def.language === 'id' ? 'Tidak ada' : 'None';
    for (const g of grantsIn(period)) {
      const who = find(people, g[grant.user].id)!;
      const has = find(at(role.resource), g[grant.role].id)!;
      const own = who.id === period[p.reviewer]?.id;
      record(at(i.resource), {
        [i.period]: ref(collection, period), [i.grant]: ref(at(grant.resource), g), [i.reviewer]: (own && period[p.second]) || period[p.reviewer], [i.decision]: i.undecided,
        ...(i.person ? { [i.person]: who.name } : {}), ...(i.role ? { [i.role]: has.name } : {}), ...(i.rights ? { [i.rights]: rightsOf(has) || none } : {}),
        ...(i.place && place ? { [i.place]: placeOf(g) || none } : {}), ...(i.work ? { [i.work]: worksAt(who).map((there) => there.name).join('\n') || none } : {}),
        ...(i.indicators ? { [i.indicators.list]: noticed(g, who, has).map((code) => ({ [i.indicators.code]: code })) } : {}),
      });
    }
  }
  /** Is this the step that ends a review? It is not possible while something is undecided. */
  const closes = (collection: string, action: any) => !!access?.review && collection === at(access.review.period.resource) && action.to === access.review.period.closed;
  function undecidedIn(period: Row): Row[] {
    const { item: i } = access.review;
    return world.rows(at(i.resource)).filter((x) => x[i.period]?.id === period.id && x[i.decision] === i.undecided);
  }
  function reviewed(collection: string, action: any, row: Row, values: Row, person: Row | undefined) {
    const { period: p, item: i } = access.review;
    if (closes(collection, action)) {
      const open = undecidedIn(row).length;
      if (open) throw new Refusal(409, `${open} items are undecided`, 'open-items');
    }
    if (collection !== at(i.resource)) return;
    const grant = find(at(access.grant.resource), row[i.grant]?.id);
    if (grant?.[access.grant.user]?.id === person?.id) throw new Refusal(403, 'Nobody reviews their own access', 'own-access');
    if (row[i.reviewer]?.id !== person?.id && ((i.decision in values) || !left(row))) throw new Refusal(403, 'Somebody else reviews this one', 'not-yours');
    if (!(i.decision in values)) return;
    if (find(at(p.resource), row[i.period]?.id)?.[statusOf(at(p.resource))] !== p.open) throw new Refusal(409, 'The review is closed', 'status');
    if (values[i.decision] === i.undecided) throw badRequest([{ path: i.decision, code: 'option', message: 'has to be a decision' }]);
    if (values[i.decision] !== i.fine && isEmpty(values[i.note])) throw badRequest([mandatory(i.note)]);
    values[i.note] ??= null; // the note belongs to the decision it came with
    if (!i.followUp) return;
    if (values[i.decision] === i.fine) Object.assign(values, { [i.followUp]: null, ...(i.followUpNote ? { [i.followUpNote]: null } : {}) });
    else if (!row[i.followUp]) values[i.followUp] ??= about(collection).fields.find((f: any) => f.name === i.followUp).enum?.[0];
  }

  // ── the access matrix ──

  const WORDS: Record<string, string> = def.language === 'id'
    ? { create: 'Buat', read: 'Lihat', update: 'Ubah', delete: 'Hapus', approve: 'Setujui', export: 'Ekspor', resetPassword: 'Buat kata sandi sementara', publish: 'Publikasikan' }
    : { create: 'Create', read: 'View', update: 'Edit', delete: 'Delete', approve: 'Approve', export: 'Export', resetPassword: 'Create a temporary password', publish: 'Publish' };
  function buttonName(name: string): string {
    const [collection, action] = name.split('.');
    return about(collection).actions?.find((a: any) => a.name === action)?.label ?? WORDS[action] ?? words(action);
  }

  /** Where a grant applies, in words. */
  function placeOf(grant: Row): string {
    const { place } = access;
    const form = place.forms[grant[place.when]];
    if (!form || form === 'all') return def.language === 'id' ? 'Semua tempat' : 'Everywhere';
    return (form.is ? [form.is] : Object.values(form.where) as string[]).map((name) => follow(at(access.grant.resource), grant, name)?.name).filter(Boolean).join(', ');
  }

  function matrixOf(req: Request, id: string): Reply {
    const { role, matrix, features, grant } = access;
    const roles = at(role.resource);
    const person = caller(req, at(matrix.resource), req.method === 'PUT' ? 'update' : 'read').person!;
    const has = find(roles, id);
    if (!has) throw new Refusal(404, `${role.resource} ${id} not found`);
    const featureOf = named(matrix.resource).references.find((r: any) => r.name === matrix.feature).resource;
    const groupNames = named(featureOf).fields.find((f: any) => f.name === matrix.group)?.labels ?? {};
    const rowOf = (feature: string) => world.rows(at(matrix.resource)).find((r) => r[matrix.role]?.id === id && r[matrix.feature]?.id === feature);
    const offered = (feature: any) => Object.keys(matrix.columns).filter((c) => rightsIn(feature, c).length > 0);
    if (req.method === 'PUT') {
      const { rows = [] } = json(req);
      if (held(person).some((h) => h.role.id === id)) throw new Refusal(403, 'Nobody changes what they may do themselves', 'own-access');
      for (const { feature, rights = {}, buttons = {} } of rows) {
        if (!features[feature]) throw badRequest([{ path: 'feature', message: `${feature} is not a feature` }]);
        if (Array.isArray(buttons)) throw badRequest([{ path: 'buttons', message: 'must be an object' }]);
        const before = rowOf(feature);
        const pressed = new Set<string>((before?.[matrix.buttons?.list] ?? []).map((b: Row) => b[matrix.buttons.action]));
        for (const [name, on] of Object.entries(buttons)) pressed[on ? 'add' : 'delete'](name);
        const values = { ...Object.fromEntries(Object.entries(rights).map(([c, on]) => [matrix.columns[c], on])), ...(Object.keys(buttons).length ? { [matrix.buttons.list]: [...pressed].map((b) => ({ [matrix.buttons.action]: b })) } : {}) };
        keepingRights(at(matrix.resource), person, before, () => {
          const row = before ? world.change(at(matrix.resource), before.id, values)
            : record(at(matrix.resource), { [matrix.role]: ref(roles, has), [matrix.feature]: { id: feature }, ...values });
          noted(at(matrix.resource), before ? 'update' : 'create', person, before, row);
          return { row, result: row };
        });
      }
    }
    return { status: 200, body: {
      role: { id, name: has.name },
      users: new Set(world.rows(at(grant.resource)).filter((g) => g[grant.role]?.id === id && !(grant.until && g[grant.until] && g[grant.until] <= now())).map((g) => g[grant.user]?.id)).size,
      own: held(person).some((h) => h.role.id === id),
      rows: world.rows(at(featureOf)).filter((f) => features[f.id]).map((f) => {
        const row = rowOf(f.id);
        const allowed = (row?.[matrix.buttons?.list] ?? []).map((b: Row) => b[matrix.buttons.action]);
        return {
          feature: f.id, name: f.name, ...(matrix.group ? { group: groupNames[f[matrix.group]] ?? f[matrix.group] } : {}), offered: offered(features[f.id]),
          rights: Object.fromEntries(offered(features[f.id]).map((c) => [c, !!row?.[matrix.columns[c]]])),
          buttons: (features[f.id].buttons ?? []).map((name: string) => ({ action: name, label: buttonName(name), allowed: allowed.includes(name) })),
        };
      }),
    } };
  }

  // ── forms that are filled in ──

  const sheet = (form: any, collection: string, row: Row): Definition & { version?: Row } => {
    const version = collection === at(form.record) ? follow(collection, row, form.definition.by) : row;
    const { lists } = form.definition;
    const list = (name: string) => (version?.[lists[name]] ?? []).map(({ id: _id, ...entry }: Row) => entry);
    return { version, sections: list('sections'), fields: list('fields'), options: list('options'), files: list('files'), rules: list('rules'), conditions: list('conditions') };
  };
  const roundsOf = (form: any, row: Row) => world.rows(at(form.round.resource)).filter((r) => r[form.round.of]?.id === row.id).sort((a, b) => a[form.round.number] - b[form.round.number]);
  const answersIn = (form: any, round: Row) => world.rows(at(form.answer.resource)).filter((a) => a[form.answer.of]?.id === round.id);
  const valuesIn = (form: any, round: Row): Answers => Object.fromEntries(answersIn(form, round).flatMap((a) => {
    const many = a[form.answer.many.list] as Row[] | undefined;
    const value = many?.length ? many.map((m) => m[form.answer.many.value]) : a[form.answer.value];
    return isEmpty(value) ? [] : [[a[form.answer.field], value]];
  }));
  const signaturesIn = (form: any, round: Row) => (form.signature ? world.rows(at(form.signature.resource)).filter((f) => !f[form.signature.removed] && answersIn(form, round).some((a) => a.id === f[form.signature.of]?.id)) : []);
  function filesIn(form: any, round: Row): Record<string, Row[]> {
    const kinds = [form.photo, form.signature].filter(Boolean);
    return Object.fromEntries(answersIn(form, round).map((a) => [a[form.answer.field], kinds.flatMap((k: any) => world.rows(at(k.resource)).filter((f) => f[k.of]?.id === a.id && !f[k.removed]).map((f) => {
      const file = files.get(String(f[k.url]).split('/').pop()!);
      return { id: f.id, name: f[k.name] ?? 'signature.png', type: file?.type, size: file?.bytes.length, url: f[k.url], at: f[k.at], by: f[k.by]?.name };
    })).reverse()]).filter(([, list]) => list.length));
  }
  const counted = (list: Record<string, Row[]>): FileCounts => Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.length]));

  function answer(form: any, round: Row, code: string, person: Row): Row {
    return answersIn(form, round).find((a) => a[form.answer.field] === code)
      ?? record(at(form.answer.resource), { [form.answer.of]: ref(at(form.round.resource), round), [form.answer.field]: code, [form.answer.at]: now(), [form.answer.by]: ref(people, person) });
  }
  function save(form: any, round: Row, answers: Answers, person: Row): Row {
    const { fields } = sheet(form, at(form.record), find(at(form.record), round[form.round.of].id)!);
    for (const [code, value] of Object.entries(answers)) {
      const field = fields.find((f) => f.code === code);
      if (!field || takesFiles(field.type)) continue;
      const many = Array.isArray(value);
      world.change(at(form.answer.resource), answer(form, round, code, person).id, {
        [form.answer.value]: many ? null : value, [form.answer.many.list]: many ? value.map((v) => ({ [form.answer.many.value]: v })) : null, [form.answer.at]: now(), [form.answer.by]: ref(people, person),
      });
    }
    return world.change(at(form.round.resource), round.id, { [form.round.saved]: now() });
  }

  function given(answers: any = {}, { fields }: Definition): Answers {
    if (answers === null || typeof answers !== 'object' || Array.isArray(answers)) throw badRequest([{ path: 'answers', message: 'must be an object' }]);
    const isText = (v: unknown) => typeof v === 'string';
    const wrong = fields.filter((f) => f.code in answers && !(answers[f.code] === null || isText(answers[f.code]) || (Array.isArray(answers[f.code]) && answers[f.code].every(isText))));
    if (wrong.length) throw badRequest(wrong.map((f) => inWords({ path: f.code, code: 'type', params: { type: f.type } })), 'answers');
    return answers;
  }

  function whyNot(form: any, row: Row): string | null {
    const status = row[statusOf(at(form.record))];
    if (![form.status.open, form.status.filling, form.status.revise].includes(status)) return 'status';
    if (form.opens && row[form.opens] && row[form.opens] > now()) return 'not-yet';
    // the end is for sending it at all: what is sent back can be repaired after it
    const sent = roundsOf(form, row)[0]?.[form.round.submitted];
    return form.closes && row[form.closes] && row[form.closes] <= now() && !sent ? 'closed' : null;
  }

  function document(form: any, person: Row, row: Row, number?: number): Reply {
    const collection = at(form.record);
    const { version, ...definition } = sheet(form, collection, row);
    const rounds = roundsOf(form, row);
    const round = number ? rounds.find((r) => r[form.round.number] === number) : rounds.at(-1);
    if (number && !round) throw new Refusal(404, `round ${number} not found`);
    const mine = row[form.who]?.id === person.id;
    const sent = !!round?.[form.round.submitted];
    const answers = round ? valuesIn(form, round) : {};
    const list = round ? filesIn(form, round) : {};
    // until it is sent, only a signature of whoever has the work now counts
    if (round && !sent) for (const f of signaturesIn(form, round)) if (f[form.signature.by]?.id !== row[form.who]?.id) delete list[answersIn(form, round).find((a) => a.id === f[form.signature.of].id)![form.answer.field]];
    const { shown } = evaluate(definition, answers);
    const d = form.decision;
    const decisions = d ? world.rows(at(d.resource)).map((x) => ({ ...x, round: find(at(form.round.resource), x[d.of]?.id) })) : [];
    const said = (r: Row) => decisions.find((x) => x.round?.id === r.id);
    const last = (number ? said(round!) : [...rounds].reverse().map(said).find(Boolean)) as Row | undefined;
    const status = row[statusOf(collection)];
    const why = whyNot(form, row);
    const allowed = (action: string) => reaches(giving(person, collection, action), person, collection, row);
    const may = [
      ...(mine && !why ? (status === form.status.filling ? ['fill', 'submit'] : ['start']) : []),
      ...(d && status === form.status.review && !own(form, row, person) ? ['approve', 'revise'] : []),
    ].filter(allowed);
    const what = (x: Row) => (x[d.what] === d.approve ? 'approve' : 'revise');
    return { status: 200, headers: round ? { ETag: world.etag(round) } : {}, body: {
      record: {
        id: row.id, name: row.name, title: version?.name, status, place: (form.place ?? []).map((p: string) => follow(collection, row, p)?.name).filter(Boolean),
        opensAt: row[form.opens] ?? null, dueAt: row[form.due] ?? null, closesAt: row[form.closes] ?? null,
        late: !!row[form.due] && (rounds[0]?.[form.round.submitted] ?? now()) > row[form.due], who: row[form.who] ? { id: row[form.who].id, name: follow(collection, row, form.who)?.name } : null,
      },
      form: { instruction: version?.[form.definition.instruction] ?? '', drafts: !form.definition.drafts || !!version?.[form.definition.drafts], review: !!d && meets(version, form.definition.review ?? {}), ...definition },
      round: round ? {
        number: round[form.round.number], startedAt: round[form.round.started] ?? null, savedAt: round[form.round.saved] ?? null, submittedAt: round[form.round.submitted] ?? null,
        note: round[form.round.note] ?? null, by: round[form.round.by] && { id: round[form.round.by].id, name: round[form.round.by].name }, revision: world.etag(round),
      } : null,
      ...(round && (mine || sent) ? { answers, files: list, notApplicable: definition.fields.filter((f) => !shown.has(f.code)).map((f) => f.code) } : { answers: {}, files: {}, notApplicable: [] }),
      progress: progressOf(definition, answers, counted(list)),
      decision: last ? { round: last.round[form.round.number], what: what(last), note: last[d.note] ?? null, fields: (last[d.fields?.list] ?? []).map((f: Row) => ({ code: f[d.fields.code], note: f[d.fields.note] })), by: last[d.by]?.name, at: last[d.at] } : null,
      rounds: rounds.map((r) => ({ number: r[form.round.number], submittedAt: r[form.round.submitted] ?? null, decision: said(r) ? what(said(r)!) : null })),
      may, why: mine && !may.length ? why : null,
    } };
  }

  function asSeen(req: Request, form: any, row: Row) {
    const seen = req.header('if-match');
    const last = roundsOf(form, row).at(-1);
    if (seen && (!last || seen !== world.etag(last))) throw new Refusal(412, 'The answers have been changed elsewhere in the meantime');
  }
  /** Has somebody done any of the work that was sent? */
  const own = (form: any, row: Row, person: Row) => {
    const round = roundsOf(form, row).at(-1);
    const by = [row[form.who], round?.[form.round.by], ...(round ? answersIn(form, round).filter((a) => !isEmpty(a[form.answer.value]) || !isEmpty(a[form.answer.many.list])).map((a) => a[form.answer.by]) : [])];
    return by.some((p) => p?.id === person.id) || (!!round && [form.photo, form.signature].some((k: any) => k && world.rows(at(k.resource)).some((f) => !f[k.removed] && f[k.by]?.id === person.id && answersIn(form, round).some((a) => a.id === f[k.of]?.id))));
  };
  /** The round somebody is working on, if it is theirs to work on; signatures of whoever had it before do not count any more. */
  function working(form: any, row: Row, person: Row): Row {
    if (!row[form.who]) throw new Refusal(409, 'Nobody has been asked to do this yet', 'no-one');
    if (row[form.who].id !== person.id) throw new Refusal(403, 'Somebody else does this', 'not-yours');
    const why = whyNot(form, row);
    if (why) throw new Refusal(409, `It cannot be filled in now: ${why}`, why);
    const round = roundsOf(form, row).at(-1)!;
    if (!round || round[form.round.submitted] || round[form.round.by]?.id === person.id) return round;
    for (const f of signaturesIn(form, round)) if (f[form.signature.by]?.id !== person.id) world.change(at(form.signature.resource), f.id, { [form.signature.removed]: now() });
    return world.change(at(form.round.resource), round.id, { [form.round.by]: ref(people, person) });
  }
  const sentWith = new Map<string, { text: string }>();
  function noteOf(req: Request): string {
    const { note } = json(req);
    if (note !== undefined && note !== null && typeof note !== 'string') throw badRequest([{ path: 'note', code: 'type', message: 'must be a string' }]);
    return (note ?? '').trim();
  }

  function filling(req: Request, form: any, id: string, action: string, rest: string[]): Reply | undefined {
    const collection = at(form.record);
    const [r, a, d] = [form.round, form.answer, form.decision];
    const reading = action === 'fill' && req.method === 'GET';
    const { person, row } = reached(req, collection, id, reading ? 'read' : action);
    const status = statusOf(collection);
    const move = (to: string, reason?: string) => {
      const before = find(collection, id)!;
      const after = world.change(collection, id, { [status]: to });
      noted(collection, action, person, before, after, reason);
      return after;
    };
    if (reading) return document(form, person!, row, Number(req.params.get('round')) || undefined);

    if (action === 'start') {
      const last = working(form, row, person!);
      if (row[status] !== form.status.filling) {
        const next = record(at(r.resource), {
          [r.of]: ref(collection, row), [r.number]: (last?.[r.number] ?? 0) + 1, ...(r.code ? { [r.code]: `${row.name}-${(last?.[r.number] ?? 0) + 1}` } : {}),
          [r.started]: now(), [r.by]: ref(people, person!),
        });
        if (last) {
          save(form, next, valuesIn(form, last), person!);
          world.change(at(r.resource), next.id, { [r.saved]: null }); // nothing of its own yet
          for (const [code, list] of Object.entries(filesIn(form, last))) {
            const field = sheet(form, collection, row).fields.find((f) => f.code === code);
            if (!field || field.type === 'digital_signature') continue;
            for (const f of list) photo(form, next, code, f.name, String(f.url).split('/').pop()!, person!);
          }
        }
        move(form.status.filling);
      }
      return document(form, person!, find(collection, id)!);
    }

    if (action === 'fill') {
      const round = working(form, row, person!);
      if (row[status] !== form.status.filling) throw new Refusal(409, 'It has not been started', 'status');
      if (rest[0]) return fileOf(req, form, row, round, person!, rest[0], rest[2]);
      const { version } = sheet(form, collection, row);
      if (form.definition.drafts && !version?.[form.definition.drafts]) throw new Refusal(409, 'What is filled in here is not kept before it is sent', 'drafts');
      const seen = req.header('if-match');
      if (seen && seen !== world.etag(round)) throw new Refusal(412, 'The answers have been changed elsewhere in the meantime');
      const saved = save(form, round, given(json(req).answers, sheet(form, collection, row)), person!);
      return { status: 200, body: { savedAt: saved[r.saved], revision: world.etag(saved) } };
    }

    if (action === 'submit') {
      const key = req.header('idempotency-key');
      const text = req.body.toString('utf8');
      if (key && sentWith.has(key)) {
        if (sentWith.get(key)!.text !== text) throw new Refusal(422, 'Idempotency-Key was already used for a different request');
        return document(form, person!, row);
      }
      asSeen(req, form, row);
      const { version, ...definition } = sheet(form, collection, row);
      let round = working(form, row, person!);
      if (row[status] !== form.status.filling) throw new Refusal(409, 'It has not been started', 'status');
      const answers = given(json(req).answers, definition);
      const note = noteOf(req);
      const list = filesIn(form, round);
      const values: Answers = { ...valuesIn(form, round), ...Object.fromEntries(Object.entries(answers).filter(([code]) => definition.fields.some((f) => f.code === code && !takesFiles(f.type)))) };
      const wrong = checkAnswers(definition, values, counted(list));
      if (wrong.length) throw badRequest(wrong.map(inWords), 'answers');
      round = save(form, round, answers, person!);
      const before = roundsOf(form, row).at(-2);
      const content = (x: Row) => {
        const [said, sent] = [valuesIn(form, x), filesIn(form, x)];
        const all = definition.fields.filter((f) => f.type !== 'digital_signature').map((f) => [f.code, said[f.code] ?? null, (sent[f.code] ?? []).map((file) => file.url)]);
        return createHash('sha256').update(JSON.stringify(all)).digest('hex');
      };
      if (before && content(before) === content(round) && isEmpty(note)) throw new Refusal(409, 'Nothing has been changed since it was sent back', 'unchanged');
      const { shown } = evaluate(definition, values);
      for (const f of definition.fields.filter((x) => !shown.has(x.code))) {
        const known = answersIn(form, round).find((x) => x[a.field] === f.code);
        if (known) world.change(at(a.resource), known.id, { [a.value]: null, [a.many.list]: null, [a.hidden]: true });
      }
      const copies = Object.fromEntries(Object.entries(r.copy ?? {}).map(([to, path]) => [to, follow(collection, row, path as string)]));
      world.change(at(r.resource), round.id, { [r.submitted]: now(), [r.note]: note || null, ...(r.hash ? { [r.hash]: content(round) } : {}), ...copies });
      move(d && meets(version, form.definition.review ?? {}) ? form.status.review : form.status.done);
      if (key) sentWith.set(key, { text });
      return document(form, person!, find(collection, id)!);
    }

    // approve, revise
    asSeen(req, form, row);
    if (row[status] !== form.status.review) throw new Refusal(409, 'It does not wait for a decision', 'status');
    if (own(form, row, person!)) throw new Refusal(403, 'Nobody checks their own work', 'own-work');
    const { fields = [] } = json(req);
    const note = noteOf(req);
    if (action === 'revise' && !note) throw badRequest([mandatory('note')]);
    if (!Array.isArray(fields)) throw badRequest([{ path: 'fields', message: 'must be an array' }]);
    const strange = fields.flatMap((f: Row, i: number) => (sheet(form, collection, row).fields.some((x) => x.code === f?.code) ? [] : [{ path: `fields[${i}].code`, code: 'option', message: 'is not a field of the form' }]));
    if (action === 'revise' && strange.length) throw badRequest(strange);
    record(at(d.resource), {
      [d.of]: ref(at(r.resource), roundsOf(form, row).at(-1)!), [d.what]: action === 'approve' ? d.approve : d.revise, [d.note]: note || undefined, [d.at]: now(), [d.by]: ref(people, person!),
      ...(d.level ? { [d.level]: 1 } : {}), ...(d.fields ? { [d.fields.list]: fields.map((f: Row) => clean({ [d.fields.code]: f.code, [d.fields.note]: f.note })) } : {}),
    });
    move(action === 'approve' ? form.status.done : form.status.revise, note);
    return document(form, person!, find(collection, id)!);
  }

  function photo(form: any, round: Row, code: string, name: string, fileId: string, person: Row): Row {
    const field = sheet(form, at(form.record), find(at(form.record), round[form.round.of].id)!).fields.find((f) => f.code === code);
    const kind = field?.type === 'digital_signature' ? form.signature : form.photo;
    const file = files.get(fileId)!;
    return record(at(kind.resource), {
      [kind.of]: ref(at(form.answer.resource), answer(form, round, code, person)), [kind.url]: address(fileId), [kind.at]: now(), [kind.by]: ref(people, person),
      ...(kind.name ? { [kind.name]: name } : {}), ...(kind.type ? { [kind.type]: file.type } : {}), ...(kind.size ? { [kind.size]: file.bytes.length } : {}),
    });
  }
  function fileOf(req: Request, form: any, row: Row, round: Row, person: Row, code: string, fileId?: string): Reply {
    const definition = sheet(form, at(form.record), row);
    const field = definition.fields.find((f) => f.code === code);
    if (!field || !takesFiles(field.type)) throw new Refusal(404, `${code} takes no file`);
    const signature = field.type === 'digital_signature';
    const kind = signature ? form.signature : form.photo;
    const now_ = filesIn(form, round)[code] ?? [];
    const remove = (f: Row) => world.change(at(kind.resource), f.id, { [kind.removed]: now() });
    if (req.method === 'DELETE') {
      const known = now_.find((f) => f.id === fileId);
      if (!known) throw new Refusal(404, `file ${fileId} not found`);
      remove(known);
      return { status: 204 };
    }
    const same = now_.find((f) => files.get(String(f.url).split('/').pop()!)?.bytes.equals(req.body));
    if (same) return { status: 201, body: same }; // sent once more, because the answer got lost
    const accept = signature ? ['image/png'] : definition.files.filter((f) => f.fieldCode === code).map((f) => f.mimeType);
    if (!signature && field.maxFiles && now_.length >= field.maxFiles) throw new Refusal(409, `There are ${now_.length} files already`, 'file-count');
    const id = stored(req, { accept, maxSizeKb: field.maxFileSizeKb ?? 5120 }, { collection: at(form.record), record: row.id, round: round.id });
    if (signature) now_.forEach(remove);
    photo(form, round, code, req.params.get('name') ?? 'file', id, person);
    return { status: 201, body: filesIn(form, round)[code].at(-1) };
  }

  /** The words of the service for a problem; the portal has its own for every code. */
  const inWords = ({ path, code, params }: FormProblem): AttributeProblem => ({ path, code, params, message: `is not accepted (${code}${params ? ` ${Object.values(params).join(', ')}` : ''})` });

  function published(req: Request, form: any, collection: string, id: string): Reply {
    const { person, row } = reached(req, collection, id, 'publish');
    const { publish } = form.definition;
    const status = statusOf(collection);
    if (row[status] !== publish.from) throw new Refusal(409, `It cannot be published while the status is ${row[status]}`, 'status');
    const body = json(req);
    const { version: _version, ...definition } = sheet(form, collection, row);
    const wrong = checkDefinition(definition, Object.fromEntries((publish.needs ?? []).map((n: string) => [n, row[n]?.id ?? row[n]])));
    if (wrong.length) throw badRequest(wrong.map(inWords), 'definition');
    const asks: string[] = (publish.ask ?? []).map((q: any) => q.name ?? q);
    const missing = asks.filter((n) => isEmpty(body[n]));
    if (missing.length) throw badRequest(missing.map(mandatory));
    if (form.checkers?.plan) {
      const { plan } = form.checkers;
      const { place } = access;
      const will = { ...row, [status]: publish.to };
      const where = world.rows(at(plan.resource)).filter((x) => x[plan.of]?.id === row[publish.replaces.by]?.id && !(plan.until && x[plan.until] && x[plan.until] < now().slice(0, 10))
        && meets(will, form.definition.review ?? {}) && !checkable(form, find(at(place.resource), x[plan.place]?.id), kindOf(form, will)));
      if (where.length) throw new Refusal(409, `Nobody could check what is planned with it at ${where.map((x) => find(at(place.resource), x[plan.place]?.id)?.name).join(', ')}`, 'no-checker');
    }
    if (publish.replaces) {
      const { by, to } = publish.replaces;
      for (const r of world.rows(collection).filter((x) => x.id !== id && x[status] === publish.to && x[by]?.id === row[by]?.id)) noted(collection, 'supersede', person, r, world.change(collection, r.id, { [status]: to }));
    }
    if (publish.activates && row[publish.activates.ref]) {
      const target = at(refsOf(collection).find((x) => x.name === publish.activates.ref).resource);
      world.change(target, row[publish.activates.ref].id, filled(publish.activates.set, person, target));
    }
    const after = world.change(collection, id, { ...Object.fromEntries(asks.map((n) => [n, body[n]])), ...filled(publish.set ?? {}, person, collection), [status]: publish.to });
    noted(collection, 'publish', person, row, after);
    return { status: 200, body: world.show(collection, after), headers: { ETag: world.etag(after) } };
  }

  // ── the session, and oneself ──

  function json(req: Request): any {
    if (!req.body.length) return {};
    try {
      return JSON.parse(req.body.toString('utf8'));
    } catch {
      throw new Refusal(400, 'Invalid JSON body');
    }
  }
  function whoAmI(person: Row): Reply {
    const { login } = access;
    return { status: 200, body: {
      subject: person.id, name: person[login.display ?? 'name'], signIn: 'password',
      user: { id: person.id, name: person[login.display ?? 'name'], login: person[login.name], ...(login.photo && person[login.photo] ? { photo: person[login.photo] } : {}) },
      roles: [...new Set(held(person).map((h) => h.role.name))], mustChangePassword: !!secretOf(person).temporary, expiresIn: IDLE_SECONDS,
      permissions: Object.fromEntries(resources.map((r) => [collectionOf(r), everything(collectionOf(r)).filter((a) => giving(person, collectionOf(r), a).length > 0)])),
    } };
  }
  function session(req: Request): Reply | undefined {
    const { login } = access;
    const cookie = (token: string, age: number) => ({ 'Set-Cookie': `session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}` });
    if (req.path === '/access' && req.method === 'GET') return whoAmI(signedIn(req));
    if (req.path === '/session' && req.method === 'DELETE') {
      sessions.delete(tokenOf(req) ?? '');
      return { status: 204, headers: cookie('', 0) };
    }
    if (req.path === '/session' && req.method === 'POST') {
      const body = json(req);
      const name = norm(body.login);
      const tried = failures.get(name);
      if (tried && tried.count >= MAX_FAILURES && tried.until > Date.now()) {
        throw new Refusal(429, 'Too many attempts', 'locked', { headers: { 'Retry-After': String(Math.ceil((tried.until - Date.now()) / 1000)) } });
      }
      const person = world.rows(people).find((p) => norm(p[login.name]) === name);
      if (!person || secretOf(person).password !== body.password) {
        failures.set(name, { count: (tried?.count ?? 0) + 1, until: Date.now() + 900_000 });
        throw new Refusal(401, 'The login or the password is wrong', 'credentials');
      }
      failures.delete(name);
      if (!meets(person, login.active)) throw new Refusal(403, 'The account is not active', 'inactive');
      const token = randomBytes(24).toString('base64url');
      sessions.set(token, { person: person.id, seen: Date.now() });
      return { ...whoAmI(person), headers: cookie(token, 43_200) };
    }
    if (req.path === '/session/password' && req.method === 'PUT') {
      const person = signedIn(req);
      const { current, password = '' } = json(req);
      if (secretOf(person).password !== current) throw new Refusal(401, 'The current password is wrong', 'credentials');
      if ([...password].length < 10 || password === current || norm(password) === norm(person[login.name])) throw new Refusal(400, 'The password needs 10 characters or more, and must be a new one', 'password-weak');
      secrets.set(person.id, { password });
      for (const [token, s] of sessions) if (s.person === person.id && token !== tokenOf(req)) sessions.delete(token);
      return { status: 204 };
    }
    if (req.path === '/me' && req.method === 'GET') {
      const person = signedIn(req);
      const { grant, place } = access;
      return { status: 200, body: { user: world.show(people, person), grants: held(person).map(({ grant: g, role }) => clean({
        role: role.name, place: place && placeOf(g), from: g[grant.from], until: g[grant.until],
      })) } };
    }
    if (req.path === '/me/photo' && login.photo) {
      const person = signedIn(req);
      const after = attached(req, people, person.id, about(people).fields.find((f: any) => f.name === login.photo), true);
      return req.method === 'DELETE' ? { status: 204 } : { status: 200, body: { photo: after[login.photo] } };
    }
    return undefined;
  }

  return {
    /** What the service does by itself now and then. */
    tidy,
    /** Answers what is more than keeping records; undefined = plain records, or nothing the service knows. */
    async answer(req: Request): Promise<Reply | undefined> {
      const [, collection, id, action, ...rest] = req.path.split('/').map(decodeURIComponent);
      if (access) {
        const reply = session(req);
        if (reply) return reply;
        if (collection === at(access.role.resource) && action === 'matrix') return matrixOf(req, id);
        if (collection === people && action === 'password' && req.method === 'GET') {
          reached(req, people, id, 'resetPassword');
          return { status: 200, body: { set: secrets.has(id) || present.has(id) } };
        }
        if (collection === people && action === 'resetPassword' && req.method === 'POST') {
          const { person, row } = reached(req, people, id, 'resetPassword');
          if (isAbove(row, person)) throw tooHigh();
          if (!meets(row, access.login.active)) throw new Refusal(409, 'The account is not active', 'status');
          const password = randomBytes(9).toString('base64url');
          secrets.set(id, { password, temporary: true });
          failures.delete(norm(row[access.login.name]));
          for (const [token, s] of sessions) if (s.person === id) sessions.delete(token);
          noted(people, 'resetPassword', person, row, row);
          return { status: 200, body: { password, expiresAt: new Date(Date.now() + 86_400_000).toISOString() } };
        }
      }
      if (collection === 'file' && id && req.method === 'GET') return opened(req, id);
      const resource = about(collection);
      if (!resource || !id || !action) return undefined;
      if (action === 'actions' && req.method === 'GET') return { status: 200, body: possible(req, collection, id) };
      const file = resource.fields.find((f: any) => f.name === action && f.type === 'file');
      if (file && ['PUT', 'DELETE'].includes(req.method)) return { status: 200, body: world.show(collection, attached(req, collection, id, file)) };
      const form = formOf(collection);
      if (form && (action === 'fill' || (req.method === 'POST' && ['start', 'submit', 'approve', 'revise'].includes(action)))) return filling(req, form, id, action, rest);
      if (action === 'publish' && req.method === 'POST' && definitionOf(collection)) return published(req, definitionOf(collection), collection, id);
      const own = resource.actions?.find((a: any) => a.name === action);
      return own && req.method === 'POST' ? step(req, collection, id, own, json(req)) : undefined;
    },

    /** For plain records: who asks, which records they reach, and what the service does along the way. */
    gate(req: Request, collection: string, action: string) {
      const { person, sees } = caller(req, collection, action);
      const canBeChosen = action === 'list' ? offered(req, collection) : () => true;
      return {
        sees: (row: Row) => sees(row) && canBeChosen(row),
        /** The values to store for those of the request. */
        values(given: Row, before?: Row): Row {
          if (before) changeable(collection, before, given);
          const out = prepared(collection, given, before, person);
          if (!before && access?.review) reviewable(collection, out);
          if (before && collection === people && !same(out[access.login.name] ?? before[access.login.name], before[access.login.name]) && isAbove(before, person)) throw tooHigh();
          if (!sees({ ...before, ...out })) throw outside(person!, collection, action, { ...before, ...out });
          sound(collection, before, { ...before, ...out });
          // last: a record that is refused uses up no number
          if (!before) for (const f of about(collection).fields) if (f.autoNumber) out[f.name] = numbered(f.autoNumber);
          return out;
        },
        /** `act` stores the change and gives the record; it is taken back if it may not be. */
        store(before: Row | undefined, act: () => Row): Row {
          const after = keepingRights(collection, person, before, () => { const row = act(); return { row, result: row }; });
          noted(collection, before ? 'update' : 'create', person, before, after);
          freed(collection, person, before, after);
          if (!before && access?.review) openedReview(collection, after);
          return after;
        },
        remove(before: Row, act: () => void) {
          if (formOf(collection) || definitionOf(collection)) changeable(collection, before);
          keepingRights(collection, person, before, () => { act(); return { result: undefined }; });
          noted(collection, 'delete', person, before, undefined);
          freed(collection, person, before, undefined);
        },
      };
    },
  };
}
