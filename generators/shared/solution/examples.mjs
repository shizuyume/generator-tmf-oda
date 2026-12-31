import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import yaml from 'js-yaml';
import { combined } from './bff.mjs';
import { Refusal } from './refusal.mjs';

/**
 * What `tmfgen solution run --seed` puts into the application besides its people: the records of examples.yaml beside
 * solution.yaml, which `npm run dev:mock` of the portal shows as well. They go in where everything goes in, through the
 * front door, with the rights of somebody who signs in, so every rule of the application holds: numbers, statuses and
 * times it gives itself, what an order comes to is worked out, and processes begin.
 *
 *   seed:
 *     as: dewi                          who does it: a login of the examples of the component people sign in to
 *     steps:
 *       - records: party.organization   every example of this page, or of several: [ …, … ]
 *       - do: place-order               a simple action of the front door (bff/v1), once for every one of `each`
 *         each: [{ customer: { id: party.organization/org-1 }, items: [ … ] }]
 *
 * Doing it again doubles nothing. A record is there when its id is, or, where the API gives ids itself, when one of that
 * name about the same things is; and the actions are only done while there is no record yet of the kind they make.
 */

const TRIES = 6;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const file = (model) => path.join(path.dirname(model.file), 'examples.yaml');
const count = (n) => new Intl.NumberFormat('id-ID').format(n);

/** examples.yaml, when it says what to put into the application; null otherwise. */
export function examplesOf(model) {
  if (!fs.existsSync(file(model))) return null;
  const all = yaml.load(fs.readFileSync(file(model), 'utf8').replace(/\r\n/g, '\n'), { schema: yaml.CORE_SCHEMA }) ?? {};
  const { seed, ...records } = all;
  return seed ? { seed, records } : null;
}

/** Everything the steps name is there, before the first of them is done. */
export async function plannedExamples(model, out) {
  const found = examplesOf(model);
  if (!found) return null;
  const wrong = (what, fix) => { throw new Refusal(`examples.yaml, seed: ${what}`, fix); };
  const { as, steps } = found.seed;
  if (typeof as !== 'string' || !Array.isArray(steps) || !steps.length) wrong('isinya as (nama login) dan steps (daftar langkah)');
  const P = await import('../../fe-neudela/src/portal/index.mjs');
  const capabilities = Object.fromEntries(model.components.map((c) => [c.id, path.join(out, 'backend', 'api', c.id, 'capabilities.json')]).filter(([, f]) => fs.existsSync(f)).map(([id, f]) => [id, JSON.parse(fs.readFileSync(f, 'utf8'))]));
  const doors = combined(model, capabilities).definitions ?? { views: [], actions: [] };
  const { components } = P.portalSpec(model, capabilities, doors).spec.app;
  const pages = Object.fromEntries(model.components.flatMap((c) => Object.entries(components[c.id]?.pages ?? {}).map(([name, page]) => [`${c.id}.${name}`, {
    title: page.config.list.title,
    path: `${components[c.id].api.basePath}${components[c.id].services.find((s) => s.name === page.service).path}`,
    own: components[c.id].records?.[name],
    makes: !!c.ir?.resources.find((r) => r.pathSegment === name)?.operations.create,
    sendsId: !c.ir?.resources.find((r) => r.pathSegment === name)?.createShape || !!c.ir.resources.find((r) => r.pathSegment === name).createShape.properties?.includes('id'),
    named: [capabilities[c.id]?.resources[name]?.nameField ?? []].flat(),
    // a domain brings examples of its own, which are there before any step
    brings: c.kind === 'domain' ? c.ir?.resources.find((r) => r.pathSegment === name)?.seedExamples?.length ?? 0 : 0,
  }])));
  const planned = steps.flatMap((step) => {
    if (step?.records) {
      return [step.records].flat().map((key) => {
        const page = pages[key];
        if (!page) wrong(`tidak ada halaman ${key}`, `yang ada: ${Object.keys(pages).join(', ')}`);
        if (!page.makes) wrong(`${key} tidak bisa dibuat lewat API-nya`, 'record seperti itu dibuat oleh aksi atau proses; hapus dari steps');
        if (!found.records[key]?.length) wrong(`tidak ada contoh ${key}`, `tulis di examples.yaml, atau hapus dari steps`);
        return { records: key, page, examples: found.records[key] };
      });
    }
    const door = doors.actions.find((a) => a.name === step?.do);
    if (!door) wrong(step?.do ? `tidak ada aksi ${step.do} di bff` : 'langkah berisi records, atau do dan each', doors.actions.length ? `yang ada: ${doors.actions.map((a) => a.name).join(', ')}` : undefined);
    if (!Array.isArray(step.each) || !step.each.length) wrong(`${step.do} tanpa each`, 'tulis satu isian untuk setiap kali aksi itu dikerjakan');
    const [component] = door.write.action.split('.');
    const made = [capabilities[component].actions[door.write.action].output?.record?.to].flat()[0];
    return [{ door, page: pages[made], shape: P.shapeOf(P.askedBy(door.ask), P.classOf), examples: step.each }];
  });
  return { as, planned, people: components[model.identity.login]?.api.basePath, units: { currency: model.currency ?? 'IDR', unit: 'pcs' } };
}

/** One request to the front door; what is busy or not there yet is asked again. */
async function ask(base, method, address, { cookie, body, key } = {}) {
  for (let i = 1; ; i += 1) {
    const res = await new Promise((resolve, reject) => {
      const text = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(base + address, { method, agent: false, timeout: 30_000, headers: { ...(text ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(key ? { 'Idempotency-Key': key } : {}) } }, (answer) => {
        const chunks = [];
        answer.on('data', (d) => chunks.push(d));
        answer.on('end', () => {
          let said = null;
          try { said = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* it has no body */ }
          resolve({ status: answer.statusCode, headers: answer.headers, body: said });
        });
      });
      req.on('timeout', () => req.destroy(new Error('tidak menjawab dalam 30 detik')));
      req.on('error', reject);
      req.end(text);
    }).catch((err) => ({ status: 0, headers: {}, body: { message: err.message } }));
    // a request that may have arrived is only sent again when that makes no second record
    const again = res.status === 429 || res.status === 503 || (res.status === 0 && (method === 'GET' || !!key));
    if (!again || i === TRIES) return res;
    await sleep(Math.min(10, Number(res.headers['retry-after']) || i) * 1000);
  }
}
const why = (res) => String(res.body?.message ?? `dijawab ${res.status || 'tanpa jawaban'}`).slice(0, 300);

/**
 * @param {string} base the address of the application
 * @param {object} plan what plannedExamples gave
 * @param {string} password that of the people of the examples (SEED_PASSWORD)
 * @returns {Promise<string[]>} what to tell whoever started it
 */
export async function putExamples(base, plan, password, { asked = () => false } = {}) {
  const [{ fill, writeRecord }, { dated }] = await Promise.all([import('../../fe-neudela/template/parts/portal/src/portal/shape.ts'), import('../../fe-neudela/template/parts/portal/mock/values.ts')]);
  const session = `${plan.people}/session`;
  const signedIn = await ask(base, 'POST', session, { body: { login: plan.as, password } });
  if (signedIn.status !== 200) {
    return [`  peringatan: contoh data tidak dimasukkan, karena ${plan.as} tidak bisa masuk dengan SEED_PASSWORD (${why(signedIn)})`];
  }
  const cookie = [signedIn.headers['set-cookie'] ?? []].flat().map((c) => c.split(';')[0]).join('; ');
  const lines = [], troubles = [];
  /** Where an example went whose id the API gave itself: `stock.productStock/stk-1` → that id. */
  const ids = new Map();
  const moved = (shape, values) => Object.fromEntries(Object.entries(values).map(([name, value]) => {
    const { kind, of, to = {} } = shape[name] ?? {};
    if (kind === 'list' && Array.isArray(value)) return [name, value.map((row) => moved(of, row))];
    if (kind !== 'reference' || !value?.id) return [name, value];
    const [page] = [value.id, ...Object.keys(to).map((p) => `${p}/${value.id}`)].filter((x) => ids.has(x));
    return [name, page ? { ...value, id: Object.keys(to).length > 1 ? `${page.slice(0, page.indexOf('/'))}/${ids.get(page)}` : ids.get(page) } : value];
  }));
  /** Every record of a page of which these say the same: its name, and what it is about. */
  const alike = async (page, body) => {
    const places = Object.values(page.own?.shape ?? {}).filter((a) => a.kind === 'reference' && !/\[/.test(a.at)).map((a) => [`${a.at}.id`, a.at.split('.').reduce((v, k) => v?.[k], body)?.id]);
    const names = page.named.map((n) => [page.own?.shape[n]?.at ?? n, body[page.own?.shape[n]?.at ?? n]]);
    const tests = [...names, ...places].filter(([, v]) => typeof v === 'string' && v !== '');
    if (!tests.length) return null;
    const filter = `$[?(${tests.map(([at, v]) => `@.${at}=='${v.replace(/[\\']/g, '\\$&')}'`).join(' && ')})]`;
    const res = await ask(base, 'GET', `${page.path}?limit=1&fields=id&filter=${encodeURIComponent(filter)}`, { cookie });
    return res.status === 200 ? res.body[0] ?? null : null;
  };
  const record = async ({ records, page }, example) => {
    const { id: given, ...values } = dated(example);
    const body = page.own ? writeRecord(page.own.shape, moved(page.own.shape, values), plan.units) : values;
    const id = given ?? body.id;
    if (page.own) fill(body, page.own.fixed);
    for (const at of page.own?.now ?? []) body[at] ??= new Date().toISOString();
    if (!page.sendsId) {
      const there = await alike(page, body);
      if (there) { ids.set(`${records}/${id}`, there.id); return 'there'; }
    }
    const res = await ask(base, 'POST', page.path, { cookie, body: page.sendsId && id ? { id, ...body } : body, key: `contoh-${crypto.randomUUID()}` });
    if (res.status === 201) { if (res.body?.id !== id) ids.set(`${records}/${id}`, res.body?.id); return 'made'; }
    if (res.status === 409 && id && (await ask(base, 'GET', `${page.path}/${encodeURIComponent(id)}?fields=id`, { cookie })).status === 200) return 'there';
    return `${records} ${example.name ?? id}: ${why(res)}`;
  };
  /** What is asked for as a day is sent as one: `+14d` is a moment otherwise. */
  const inDays = (ask, values) => Object.fromEntries(Object.entries(values).map(([name, v]) => {
    const { type, of } = ask.find((q) => q.name === name) ?? {};
    if (type === 'list' && Array.isArray(v)) return [name, v.map((row) => inDays(of, row))];
    if (type !== 'date' || typeof v !== 'string' || !v.includes('T')) return [name, v];
    const d = new Date(v);
    return [name, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`];
  }));
  const act = async ({ door, shape }, values) => {
    const body = writeRecord(shape, moved(shape, inDays(door.ask, dated(values))), plan.units);
    const key = `contoh-${crypto.createHash('sha256').update(JSON.stringify([door.name, values])).digest('hex').slice(0, 40)}`;
    const res = await ask(base, 'POST', `/bff/do/${door.name}`, { cookie, body, key });
    return res.status < 300 && res.status > 0 ? 'made' : `${door.title}: ${why(res)}`;
  };
  try {
    for (const step of plan.planned) {
      if (asked()) break;
      const { title } = step.page;
      if (step.door) {
        const before = await ask(base, 'GET', `${step.page.path}?limit=${step.page.brings + 1}&fields=id`, { cookie });
        if (before.status !== 200) { troubles.push(`${title}: ${why(before)}`); continue; }
        if (before.body.length > step.page.brings) { lines.push(`  contoh ${title}: sudah ada isinya, tidak ditambah`); continue; }
      }
      const said = { made: 0, there: 0 };
      for (const example of step.examples) {
        if (asked()) break;
        const what = await (step.door ? act : record)(step, example);
        if (what in said) said[what] += 1;
        else troubles.push(what);
      }
      lines.push(`  contoh ${title}: ${count(said.made)} dibuat${said.there ? `, ${count(said.there)} sudah ada` : ''}`);
    }
  } finally {
    await ask(base, 'DELETE', session, { cookie });
  }
  if (troubles.length) lines.push(`  peringatan: ${count(troubles.length)} contoh ditolak:`, ...troubles.slice(0, 8).map((t) => `    ${t}`), ...(troubles.length > 8 ? ['    …'] : []));
  return lines;
}
