#!/usr/bin/env node
/**
 * One story told to a whole application, in two shapes (01-yaml-aplikasi.md, T11): everything in one process, and with
 * some components in processes of their own behind the front door, both from the same generated code. What the
 * application answers, what is in every table afterwards, and the events in the outbox have to be the same in both,
 * once ids and times are masked.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node generators/shared/solution/tools/solution-live.mjs penjualan
 *   … solution-live.mjs pengadaan                      another application, with the story it has
 *   … solution-live.mjs penjualan --only one|split     one shape: its story, and nothing to compare
 *   … solution-live.mjs penjualan --keep               leaves the logs, the answers and the tables of both shapes
 *
 * The story of an application is tools/live/<name>.mjs. The application is specs/solutions/<name>, generated and run
 * with `tmfgen solution` as a person does, in generators/.work/solution-live; without its portal, which has a story of
 * its own (fe-neudela/tools/portal-live.mjs). The database has to be disposable and its
 * name has to end with _test: everything in it is removed before each shape. Needs Go, documents/, and psql.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import yaml from 'js-yaml';
import { CLI, DOCUMENTS, GENERATORS, SPECS, WORK } from '../../paths.mjs';
import { maskOf, secretsOf } from '../env.mjs';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const keep = args.includes('--keep');
const app = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'penjualan';
if (only && !['one', 'split'].includes(only)) {
  console.log('FAIL  --only is one or split');
  process.exit(2);
}

const DB = process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
if (!DB) {
  console.log('SKIP  no SOLUTION_TEST_DATABASE_URL: the story needs a database');
  process.exit(0);
}
if (!decodeURIComponent(new URL(DB).pathname).endsWith('_test')) {
  console.log('FAIL  the name of the database has to end with _test: this test empties it');
  process.exit(2);
}
for (const [there, what] of [[fs.existsSync(DOCUMENTS), `no ${DOCUMENTS}`], [!spawnSync('go', ['version']).error, 'Go is not installed'], [!spawnSync('psql', ['--version']).error, 'psql is not on the PATH']]) {
  if (there) continue;
  console.log(`SKIP  ${what}`);
  process.exit(0);
}

// races: the beginnings of numbers that go to whoever comes first, when things happen side by side
const { story, split, rights, races = [] } = await import(`./live/${app}.mjs`);
const { port } = yaml.load(fs.readFileSync(path.join(SPECS, 'solutions', app, 'solution.yaml'), 'utf8'));
const ROOT = path.join(WORK, 'solution-live');
const RESULTS = path.join(ROOT, 'results');
const OUT = path.join(RESULTS, app);
const STATE = path.join(OUT, '.run', 'state.json');
const ENV = { ...process.env, TMFGEN_SOLUTION_RESULTS: RESULTS };

const KEY = `live-key-${crypto.randomBytes(12).toString('hex')}`;
const PASSWORD = `live-${crypto.randomBytes(12).toString('hex')}`;
const mask = maskOf(secretsOf({ DATABASE_URL: DB, API_KEY: KEY, SEED_PASSWORD: PASSWORD }));

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failures.push(`${name}${detail ? `\n${mask(typeof detail === 'string' ? detail : JSON.stringify(detail, null, 1)).slice(0, 4000).replace(/^/gm, '        ')}` : ''}`);
  return ok;
};
/** The story cannot go on: what comes later needs this. */
class Broken extends Error {}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const read = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

// ── the database, as psql sees it ──

function psql(script) {
  const u = new URL(DB);
  const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-f', '-'], {
    input: script, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)), PGCLIENTENCODING: 'UTF8' },
  });
  if (r.status !== 0) throw new Error(mask(`psql: ${r.error?.message ?? r.stderr}`));
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

/** Every table with its rows. */
function tables() {
  const names = psql(`select tablename from pg_tables where schemaname = 'public' order by 1;`);
  const out = new Map(names.map((name) => [name, []]));
  for (const line of psql(names.map((name) => `select '${name}' || chr(9) || to_jsonb(t)::text from "${name}" t;`).join('\n'))) {
    const at = line.indexOf('\t');
    out.get(line.slice(0, at)).push(JSON.parse(line.slice(at + 1)));
  }
  return out;
}

// ── tmfgen, as a person uses it ──

function tmfgen(...given) {
  const r = spawnSync(process.execPath, [CLI, 'solution', ...given], { env: ENV, encoding: 'utf8', timeout: 600000 });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const runs = new Set();
/** Ends a process at once; with tree, also what it started. */
const forcibly = (pid, tree = true) => (process.platform === 'win32'
  ? spawnSync('taskkill', ['/pid', String(pid), ...(tree ? ['/T'] : []), '/F'], { stdio: 'ignore' })
  : process.kill(pid, 'SIGKILL'));
process.on('exit', () => {
  for (const r of runs) forcibly(r.pid);
  fs.rmSync(path.join(OUT, '.env'), { force: true }); // it has the address of the database
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

function request(method, address, { body, headers = {} } = {}) {
  return new Promise((resolve) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(address, { method, agent: false, timeout: 40000, headers: { ...(text === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) }), ...headers } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => {
        const said = Buffer.concat(parts).toString('utf8');
        let json;
        try { json = JSON.parse(said); } catch { json = said; }
        resolve({ status: res.statusCode, headers: res.headers, body: json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', (err) => resolve({ status: 0, headers: {}, body: err.message }));
    req.end(text);
  });
}

// ── what differs between two runs of the same story, and says nothing about the application ──

const TIME = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)?/g;
/** The same as people read it: 30 Des 2026 21.20. */
const SPOKEN = /\b\d{1,2} (Jan|Feb|Mar|Apr|Mei|May|Jun|Jul|Agu|Aug|Sep|Okt|Oct|Nov|Des|Dec) \d{4}( \d{2}[.:]\d{2})?/g;
/** Ids that the story knows by a name keep it, so that what refers to what is still compared. */
const masked = (names) => (text) => {
  let out = text;
  for (const [id, name] of names) out = out.split(id).join(`<${name}>`);
  return out.replace(TIME, '<time>').replace(SPOKEN, '<time>').replace(/\$argon2id\$[^"\\]+/g, '<password>').replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<id>')
    .replace(/"expiresIn":\d+/g, '"expiresIn":"<seconds>"').replace(/\b([0-9a-f]{64}|[0-9a-f]{32})\b/g, '<hash>').replace(/\b([A-Z]{2,5})-\d{6}-(\d+)/g, (_, kind, number) => `${kind}-<month>-${races.includes(kind) ? '<number>' : number}`).replace(/\b\d{4}-\d{2}-\d{2}\b/g, '<day>');
};

/**
 * A row without what depends on which of two things was first: numbers that the database gives out, and how often the
 * orchestrator had to ask a component that was still starting. null: the whole row is about that.
 */
function comparable(table, row, given) {
  const out = { ...row };
  for (const column of given.get(table) ?? []) out[column] = '<number>';
  if (table === 'flow_log' && row.code === 'retry') return null;
  if (table === 'flow_step') Object.assign(out, { turn: '<times>', call: row.call && { ...row.call, Attempts: '<times>' } });
  return out;
}

/** The application in one shape while its story is told. */
class Told {
  constructor(shape) {
    Object.assign(this, { shape, apart: shape.args.length > 0, names: new Map(), answers: [], cookies: new Map(), run: null, url: `http://127.0.0.1:${port}` });
  }

  check(name, ok, detail) { return check(`${this.shape.name}: ${name}`, ok, detail); }

  need(name, ok, detail) {
    if (!this.check(name, ok, detail)) throw new Broken(name);
  }

  /** From here on an id is called by this name in what is compared. */
  called(id, name) {
    this.names.set(id, name);
    return id;
  }

  /** What is there, without writing it down: for waiting. who: a login, or nobody for the outside system. */
  ask(method, at, { body, key, who, headers = {} } = {}) {
    const said = who ? { Cookie: this.cookies.get(who) ?? '' } : { 'X-API-Key': KEY };
    return request(method, this.url + at, { body, headers: { ...said, ...(key ? { 'Idempotency-Key': key } : {}), ...headers } });
  }

  /**
   * One step of the story: a request with the status it has to get. The answer is compared with that of the other
   * shape, unless it can only be seen in this one (alone).
   */
  async step(name, status, method, at, given = {}) {
    const res = await this.ask(method, at, given);
    if (!given.alone) this.answers.push({ step: name, status: res.status, retry: res.headers['retry-after'] !== undefined, body: res.body });
    this.need(`${name}: ${status}`, res.status === status, { status: res.status, body: res.body });
    if (given.is) this.check(`${name}: what it says`, given.is(res.body, res.headers), res.body);
    return res.body;
  }

  async signIn(login, at) {
    const res = await this.ask('POST', at, { body: { login, password: PASSWORD } });
    this.answers.push({ step: `${login} signs in`, status: res.status, body: res.body });
    this.need(`${login} signs in`, res.status === 200, { status: res.status, body: res.body });
    this.cookies.set(login, (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; '));
    return res.body;
  }

  async until(name, what, ms = 60000) {
    let last;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
      last = await what();
      if (last?.ok) return last.value;
    }
    this.need(`${name} within ${ms / 1000} seconds`, false, last);
    return null;
  }

  async start(...more) {
    const child = spawn(process.execPath, [CLI, 'solution', 'run', app, '--broker', 'none', '--no-portal', ...this.shape.args, ...more], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    const run = { pid: child.pid, out: '', code: null };
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { run.out += d; });
    run.ended = new Promise((resolve) => child.on('exit', (code) => { run.code = code; runs.delete(run); resolve(code); }));
    runs.add(run);
    this.run = run;
    for (const end = Date.now() + 600000; Date.now() < end && run.code === null && !/Ctrl\+C menghentikan/.test(run.out);) await sleep(200);
    this.need('run says that everything is ready', /Ctrl\+C menghentikan/.test(run.out), run.out);
    return run.out;
  }

  processes() { return read(STATE)?.processes ?? []; }

  /** Ends the process of a component at once, as when its computer stops; the others go on. */
  async down(component) {
    const p = this.processes().find((x) => x.components.includes(component));
    this.need(`${component} has a process of its own`, p?.components.length === 1, this.processes());
    forcibly(p.pid, false);
    await this.until(`run says that ${component} has stopped`, async () => ({ ok: this.run.out.includes(`${p.name} berhenti sendiri`), value: true }));
  }

  /** Everything stops, as with Ctrl+C. */
  async stop() {
    const said = tmfgen('stop', app);
    const code = await Promise.race([this.run.ended, sleep(40000).then(() => 'still running')]);
    this.need('stop ends the run', said.code === 0 && code === 0, `${said.out}\n${code}\n${this.run.out.slice(-2000)}`);
    this.check('what run and stop say has no secret in it', mask(said.out + this.run.out) === said.out + this.run.out);
  }

  generate() { return tmfgen('generate', app); }

  /** Every event was handed on, and no process has something to do, so that nothing changes by itself any more. */
  settled() {
    const flows = psql(`select to_regclass('flow_event') is not null;`)[0] === 't';
    return this.until('nothing is left to do', async () => {
      const left = psql([`select 'events ' || count(*) from outbox where status <> 'sent' or fanned_out_at is null;`,
        ...(flows ? [`select 'heard ' || count(*) from flow_event where state = 'waiting';`, `select 'processes ' || count(*) from flow_run where status in ('running', 'undoing');`] : [])].join('\n'));
      return { ok: left.every((l) => l.endsWith(' 0')), value: true, left };
    });
  }

  /** The time a step of a flow waits for has come, for every process that is there now. */
  comes(step) {
    const moved = psql(`update flow_step set due_at = now(), wait = jsonb_set(wait, '{until}', to_jsonb(now())) where step = '${step}' and ended_at is null and wait ->> 'until' is not null returning 1;`);
    if (!String(moved).trim()) throw new Broken(`nothing waits at ${step}`);
  }

  tables() { return tables(); }

  /** Checks that every table is as it was. */
  unchanged(name, before) {
    const lines = (all) => [...all].flatMap(([table, rows]) => rows.map((r) => `${table} ${JSON.stringify(r)}`));
    const [was, is] = [lines(before), lines(tables())];
    const changed = [...without(was, is).map((l) => `- ${l}`), ...without(is, was).map((l) => `+ ${l}`)];
    this.check(name, !changed.length, changed.map((l) => l.slice(0, 600)).join('\n'));
  }

  /** What is compared with the other shape, as lines. */
  lines() {
    const hide = masked(this.names);
    const out = new Map([['answers', this.answers.map((a) => hide(JSON.stringify(a)))]]);
    const given = new Map(); // table → its columns that count up by themselves
    for (const line of psql(`select table_name || ' ' || column_name from information_schema.columns where table_schema = 'public' and is_identity = 'YES';`)) {
      const [table, column] = line.split(' ');
      given.set(table, [...(given.get(table) ?? []), column]);
    }
    const all = tables();
    for (const [name, rows] of all) out.set(`table ${name}`, rows.map((r) => comparable(name, r, given)).filter(Boolean).map((r) => hide(JSON.stringify(r))).sort());
    // what happened to one record happened in this order, whatever happened to others meanwhile
    const events = new Map();
    for (const e of all.get('outbox').sort((a, b) => a.seq - b.seq)) {
      const record = `${e.component} ${e.resource_id}`;
      events.set(record, [...(events.get(record) ?? []), e.event_type]);
    }
    out.set('events of each record, in order', [...events].map(([record, types]) => hide(`${record}: ${types.join(', ')}`)).sort());
    return out;
  }
}

/** The application generated from nothing, in an empty database; only the compiled program may be there already. */
function fresh() {
  psql('drop schema public cascade; create schema public;');
  for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) if (f !== '.run') fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
  const r = tmfgen('generate', app);
  if (!check('the application is generated', r.code === 0, r.out)) throw new Broken('generate');
  fs.writeFileSync(path.join(OUT, 'outside.yaml'), `# What the outside system of the story may do.\nroles:\n  api-key: ${JSON.stringify(rights)}\n`);
  fs.writeFileSync(path.join(OUT, '.env'), `DATABASE_URL='${DB}'\nAPI_KEY=${KEY}\nRBAC_FILE=outside.yaml\nSEED_PASSWORD=${PASSWORD}\nRATE_LIMIT_RPS=0\n`);
}

const SHAPES = [{ id: 'one', name: 'one process', args: [] }, { id: 'split', name: `${split.join(' and ')} apart`, args: ['--split', split.join(',')] }].filter((s) => !only || s.id === only);
const told = [];
for (const shape of SHAPES) {
  const t = new Told(shape);
  const begin = Date.now();
  try {
    fresh();
    await story(t);
    await t.settled();
    await t.stop();
    told.push(t.lines());
    if (keep) fs.writeFileSync(path.join(ROOT, `${shape.id}.json`), JSON.stringify(Object.fromEntries(told.at(-1)), null, 1));
    console.log(`  ${shape.name}: the story of ${t.answers.length} answers, in ${Math.round((Date.now() - begin) / 1000)} s`);
  } catch (err) {
    if (!(err instanceof Broken)) check(`${shape.name}: the story`, false, err.stack);
    if (t.run && t.run.code === null) {
      const logs = path.join(OUT, '.run', 'logs');
      for (const f of fs.existsSync(logs) ? fs.readdirSync(logs) : []) console.log(mask(`── ${f}\n${fs.readFileSync(path.join(logs, f), 'utf8').split('\n').filter((l) => /level=(WARN|ERROR)/.test(l)).slice(-15).join('\n')}`));
      tmfgen('stop', app);
    }
    break;
  }
}

if (told.length === 2) {
  const [one, other] = told;
  const names = [...new Set([...one.keys(), ...other.keys()])];
  for (const name of names) {
    const a = one.get(name) ?? [], b = other.get(name) ?? [];
    const differs = name === 'answers' ? a.flatMap((x, i) => (x === b[i] ? [] : [`- ${x}`, `+ ${b[i]}`])) : [...without(a, b).map((x) => `- ${x}`), ...without(b, a).map((x) => `+ ${x}`)];
    check(`${name}: the same in both shapes (${a.length} and ${b.length})`, a.length === b.length && !differs.length, differs.slice(0, 6).map((l) => l.slice(0, 900)).join('\n'));
  }
  const rows = names.reduce((n, k) => n + (k.startsWith('table ') ? one.get(k)?.length ?? 0 : 0), 0);
  console.log(`  compared: ${one.get('answers').length} answers, ${names.filter((k) => k.startsWith('table ')).length} tables with ${rows} rows, ${one.get('table outbox').length} events`);
}

/** The lines of a that b does not have, each as often as it is there too much. */
function without(a, b) {
  const left = new Map();
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1);
  return a.filter((x) => {
    const n = left.get(x) ?? 0;
    left.set(x, n - 1);
    return n <= 0;
  });
}

for (const f of failures) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} of ${passed + failures.length} checks failed (${path.relative(GENERATORS, ROOT)})` : `PASS  ${passed} checks of ${app}, in ${SHAPES.map((s) => s.name).join(', and with ')}`);
process.exit(failures.length ? 1 : 0);
