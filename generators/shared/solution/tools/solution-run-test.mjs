#!/usr/bin/env node
/**
 * `tmfgen solution run` and `stop` on a real database (01-yaml-aplikasi.md, T9). A small application of two
 * components, buy (nobody signs in) and check (people sign in there), in folders whose names have spaces, with a .env
 * of CRLF lines behind a byte order mark. run stops before it starts anything when .env is not filled, the memory is
 * too little, a port is taken, the database is not there, or a migration has a MANUAL step. RabbitMQ that does not
 * answer is said, and the services start all the same. One service listens at its port and nowhere else; with
 * --split and with two services the front door has the port of the application and the services the ones after it,
 * as deploy/local/ says; stop works from another terminal; and run killed by force leaves no process. No secret is in
 * what run says. The portal is built once, before anything starts, and shown at the front door in every shape; without
 * its packages run says how to install them, and --no-portal goes without.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node generators/shared/solution/tools/solution-run-test.mjs
 *
 * Needs Go. The database has to be disposable and its name has to end with _test: what the two components and the
 * platform keep there is removed first. Without SOLUTION_TEST_DATABASE_URL (or TEST_DATABASE_URL) it says SKIP.
 * Everything listens on 127.0.0.1, at ports 4881 to 4883; nothing may listen at 4889, where RabbitMQ is said to be.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { CLI, GENERATORS, NEUDELA_LAB, WORK } from '../../paths.mjs';
import { readEnv } from '../env.mjs';
import { inPlace } from '../run.mjs';

const DB = process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
if (!DB) {
  console.log('SKIP  no SOLUTION_TEST_DATABASE_URL: run and stop need a database');
  process.exit(0);
}
if (!new URL(DB).pathname.endsWith('_test')) {
  console.log('FAIL  the name of the database has to end with _test: this test empties it');
  process.exit(2);
}
if (spawnSync('go', ['version']).error) {
  console.log('SKIP  Go is not installed');
  process.exit(0);
}

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failures.push(`${name}${detail ? `\n${String(detail).replace(/^/gm, '        ')}` : ''}`);
  return ok;
};

const PORT = 4881;
const ROOT = path.join(WORK, 'solution run');
const APP = path.join(ROOT, 'apps with space', 'run test');
const RESULTS = path.join(ROOT, 'results with space');
const OUT = path.join(RESULTS, 'runtest');
const YAML = path.join(APP, 'solution.yaml');
const STATE = path.join(OUT, '.run', 'state.json');
const PROGRAM = path.join(OUT, '.run', process.platform === 'win32' ? 'runtest.exe' : 'runtest');
const domain = (name) => path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', `${name}.domain.yaml`).split(path.sep).join('/');

const KEY = `run-test-key-${crypto.randomBytes(6).toString('hex')}`;
const SEED = `seed-${crypto.randomBytes(6).toString('hex')}`;
const ENTRY = `entry-${crypto.randomBytes(24).toString('hex')}`;
const RABBIT = `rabbit-${crypto.randomBytes(6).toString('hex')}`;
const password = decodeURIComponent(new URL(DB).password);
const secrets = [password, KEY, SEED, ENTRY, RABBIT].filter((s) => s.length >= 3);
const leaked = (text) => secrets.some((s) => text.includes(s));

/** The packages of the portal are those of neudela-lab, by a link: it is taken away before anything around it is. */
const LENT = path.join(NEUDELA_LAB, 'node_modules');
const PACKAGES = path.join(OUT, 'portal', 'node_modules');
const withPortal = fs.existsSync(path.join(LENT, 'vite'));
const unlend = () => { if (fs.lstatSync(PACKAGES, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(PACKAGES); };
if (!withPortal) console.log('SKIP  the portal: neudela-lab has no node_modules (npm ci in results/fe-neudela/neudela-lab)');
unlend();
fs.rmSync(ROOT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
const solution = (mode) => fs.writeFileSync(YAML, `apiVersion: oda-solution/v1
kind: Solution
name: runtest
title: Uji run
port: ${PORT}
components:
  - { id: buy, domain: ${domain('procurement')} }
  - { id: check, domain: ${domain('inspection')} }
topology:
  mode: ${mode}
${withPortal ? 'portal: { layout: portal.layout.yaml }\n' : ''}`);
/** .env as Notepad may write it: a byte order mark, and CRLF. */
const dotenv = (lines) => fs.writeFileSync(path.join(OUT, '.env'), `\uFEFF${lines.join('\r\n')}\r\n`);
const missing = (() => {
  const u = new URL(DB);
  u.pathname = u.pathname.replace(/_test$/, `_nothere${crypto.randomBytes(3).toString('hex')}_test`);
  return u.toString();
})();

const ENV = { ...process.env, TMFGEN_SOLUTION_RESULTS: RESULTS };
const runs = new Set();

/** tmfgen, until it ends. */
function tmfgen(args, more = {}) {
  const r = spawnSync(process.execPath, [CLI, 'solution', ...args], { env: { ...ENV, ...more }, encoding: 'utf8', timeout: 600000 });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/** tmfgen solution run, in the background. */
function started(args, more = {}) {
  const child = spawn(process.execPath, [CLI, 'solution', 'run', YAML, ...args], { env: { ...ENV, ...more }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
  const ended = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  runs.add(child);
  ended.then(() => runs.delete(child));
  return { child, out: () => out, ended };
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function until(what, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    const v = await what();
    if (v) return v;
  }
  return null;
}
const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => 'still running')]);

const state = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch {
    return null;
  }
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};
const opens = (port) => new Promise((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1' }, () => { s.destroy(); resolve(true); });
  s.setTimeout(500, () => { s.destroy(); resolve(false); });
  s.on('error', () => resolve(false));
});
const get = (url, headers = {}) => new Promise((resolve) => {
  const req = http.get(url, { headers, agent: false, timeout: 5000 }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, body }));
  });
  req.on('timeout', () => req.destroy());
  req.on('error', (err) => resolve({ status: 0, body: err.message }));
});

/** The ports a process listens at; null where nothing can tell. */
function listening(pid) {
  if (process.platform === 'win32') {
    const r = spawnSync('netstat', ['-ano'], { encoding: 'utf8' });
    return new Set(r.stdout.split(/\r?\n/).map((l) => l.trim().split(/\s+/))
      .filter((c) => c[0] === 'TCP' && c[4] === String(pid) && (c[3] === 'LISTENING' || /^(0\.0\.0\.0|\[::\]):0$/.test(c[2])))
      .map((c) => Number(c[1].slice(c[1].lastIndexOf(':') + 1))));
  }
  const r = spawnSync('ss', ['-ltnpH'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  return new Set(r.stdout.split('\n').filter((l) => l.includes(`pid=${pid},`)).map((l) => Number(l.split(/\s+/)[3].split(':').pop())));
}
/** Ends a process at once; with tree, also what it started. */
const forcibly = (pid, tree = true) => (process.platform === 'win32'
  ? spawnSync('taskkill', ['/pid', String(pid), ...(tree ? ['/T'] : []), '/F'], { stdio: 'ignore' })
  : process.kill(pid, 'SIGKILL'));
process.on('exit', () => {
  for (const r of runs) forcibly(r.pid);
  for (const p of state()?.processes ?? []) if (alive(p.pid)) forcibly(p.pid);
});

/** Nothing was started, and nothing is left that says so. */
async function nothingStarted(label, r) {
  check(`${label}: run stops with a code`, r.code !== 0, r.out);
  check(`${label}: nothing is running, and run left no state`, !fs.existsSync(STATE) && !(await opens(PORT)));
  check(`${label}: no secret in what run says`, !leaked(r.out));
}

/** A run until all its processes are ready: their state, and what run said. */
async function ready(args, count, more = {}) {
  const run = started(args, more);
  const ok = await until(() => (/Ctrl\+C menghentikan/.test(run.out()) && state()?.processes?.length === count ? state() : null) || (run.child.exitCode !== null ? 'ended' : null), 120000);
  return { run, now: ok && ok !== 'ended' ? ok : null };
}

/** Each process listens at its own port, and at no other. */
function ownPorts(label, now, wanted) {
  for (const [name, port] of Object.entries(wanted)) {
    const p = now.processes.find((x) => x.name === name);
    const ports = p && listening(p.pid);
    if (ports === null) {
      console.log(`SKIP  ${label}: which ports ${name} listens at cannot be seen here`);
      continue;
    }
    check(`${label}: ${name} listens at ${port} and nowhere else`, ports && ports.size === 1 && ports.has(port), JSON.stringify({ name, ports: ports && [...ports], wanted: port }));
  }
}

async function stopped(label, run) {
  const stop = tmfgen(['stop', YAML]);
  check(`${label}: stop from another terminal ends with 0`, stop.code === 0 && /Berhenti/.test(stop.out), stop.out);
  const code = await within(run.ended, 30000);
  check(`${label}: and run ends with 0`, code === 0, `${code}\n${run.out().slice(-1500)}`);
  return stop;
}

// ── a program that is compiled again takes the place of one that still runs ──
{
  const dir = path.join(ROOT, 'in place');
  const [program, fresh] = ['program', 'program.new'].map((n) => path.join(dir, process.platform === 'win32' ? `${n}.exe` : n));
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(process.execPath, program);
  fs.writeFileSync(fresh, 'new');
  const old = spawn(program, ['-e', 'process.stdin.resume(); console.log("here")'], { stdio: ['pipe', 'pipe', 'ignore'] });
  await new Promise((resolve) => old.stdout.once('data', resolve));
  let err = null;
  try { inPlace(fresh, program); } catch (e) { err = e; }
  check('a new program takes the place of one that still runs', !err && fs.readFileSync(program, 'utf8') === 'new' && !fs.existsSync(fresh), err?.stack);
  old.stdin.end();
  await new Promise((resolve) => { if (old.exitCode === null) old.once('exit', resolve); else resolve(); });
  fs.writeFileSync(fresh, 'newer');
  await until(() => { if (!fs.existsSync(fresh)) fs.writeFileSync(fresh, 'newer'); inPlace(fresh, program); return fs.readdirSync(dir).length === 1; }, 10000);
  check('and the old one is removed once nobody has it any more', fs.readdirSync(dir).length === 1, fs.readdirSync(dir).join(', '));
}

// ── generated, with what stops run before anything starts ──
solution('single');
const generated = tmfgen(['generate', YAML]);
check('generate the application', generated.code === 0, generated.out);
let r = tmfgen(['run', YAML]);
await nothingStarted('without .env', r);
check('without .env: run says which file, and what to put in', /\.env belum ada/.test(r.out) && /DATABASE_URL/.test(r.out), r.out);

dotenv(['# no address yet', 'DATABASE_URL=', `API_KEY=${KEY}`]);
r = tmfgen(['run', YAML]);
await nothingStarted('.env not filled', r);
check('.env not filled: run names DATABASE_URL', /DATABASE_URL di .* belum diisi/.test(r.out), r.out);

dotenv([`DATABASE_URL=${DB}`, `API_KEY=${KEY}`, `SEED_PASSWORD=${SEED}`]);
r = tmfgen(['run', YAML], { TMFGEN_FREE_MEMORY_MB: '200' });
await nothingStarted('too little memory', r);
check('too little memory: run says how much it needs, before it compiles anything', /memori bebas 200 MB, padahal 1 proses butuh sekitar 340 MB/.test(r.out) && !fs.existsSync(PROGRAM), r.out);

const holder = net.createServer();
await new Promise((resolve) => holder.listen(PORT, '127.0.0.1', resolve));
r = tmfgen(['run', YAML]);
check('a port that is taken stops run with a code', r.code !== 0 && new RegExp(`port ${PORT} \\(runtest\\) sudah dipakai`).test(r.out), r.out);
check('a port that is taken: nothing is compiled or started', !fs.existsSync(STATE) && !fs.existsSync(PROGRAM));
await new Promise((resolve) => holder.close(resolve));

if (withPortal) {
  dotenv([`DATABASE_URL=${DB}`]);
  r = tmfgen(['run', YAML]);
  await nothingStarted('without the packages of the portal', r);
  check('without the packages of the portal: run says which command installs them, before it compiles anything', /paket portal belum terpasang/.test(r.out) && /npm ci --prefix ".*portal"/.test(r.out) && /--no-portal/.test(r.out) && !fs.existsSync(PROGRAM), r.out);
  fs.symlinkSync(LENT, PACKAGES, 'junction');
}

dotenv([`DATABASE_URL=${missing}`, `API_KEY=${KEY}`]);
r = tmfgen(['run', YAML]);
await nothingStarted('a database that is not there', r);
check('a database that is not there: run says how to make it', /database .*_test belum ada/.test(r.out) && /--create-database/.test(r.out), r.out);

// a step of a migration that somebody has to write first (3.10)
const migration = fs.readdirSync(path.join(OUT, 'backend', 'migrations', 'buy')).find((f) => f.endsWith('.up.sql'));
const written = fs.readFileSync(path.join(OUT, 'backend', 'migrations', 'buy', migration), 'utf8');
const manual = `${written.replace(/\n?$/, '\n')}-- MANUAL: buy_supplier.name changed; write the conversion by hand.\n`;
fs.writeFileSync(path.join(OUT, 'backend', 'migrations', 'buy', migration), manual);
dotenv([`DATABASE_URL=${DB}`]);
r = tmfgen(['run', YAML]);
await nothingStarted('a MANUAL step', r);
check('a MANUAL step: run names its file and line', r.out.includes(`backend/migrations/buy/${migration}:${manual.split('\n').length - 1}  MANUAL: buy_supplier.name changed`), r.out);
fs.writeFileSync(path.join(OUT, 'backend', 'migrations', 'buy', migration), written);

// what an earlier run left in the database is no business of this one
if (fs.existsSync(PROGRAM)) {
  const down = spawnSync(PROGRAM, ['migrate', 'down', '--all'], {
    env: { ...process.env, DATABASE_URL: DB, MIGRATE_DATABASE_URL: DB, COMPONENTS: 'buy,check', AUTH_MODE: 'entry', RUN_WITH_PARENT: 'false' }, encoding: 'utf8',
  });
  check('the test database is emptied first', down.status === 0, `${down.stdout}${down.stderr}`.replace(password, '•••'));
} else check('run compiled the program before it looked for the database', false);

// ── one service ──
dotenv(['# one service; API_KEY without RBAC_FILE', `DATABASE_URL=${DB}`, `API_KEY=${KEY}`, `SEED_PASSWORD=${SEED}`]);
let { run, now } = await ready(['--seed', '--create-database'], 1);
if (check('one service starts', now, run.out())) {
  check('one service: it is the application, at its port', now.processes[0].name === 'runtest' && now.processes[0].port === PORT, JSON.stringify(now.processes));
  check('one service: the examples are put in, and an existing database is not made again', /contoh dimasukkan ke database/.test(run.out()) && !/ dibuat/.test(run.out()), run.out());
  check('one service: run says that API_KEY without RBAC_FILE gets 403', /API_KEY diisi tanpa RBAC_FILE/.test(run.out()), run.out());
  ownPorts('one service', now, { runtest: PORT });
  if (withPortal) {
    const page = await get(`http://127.0.0.1:${PORT}/`);
    check('one service: the portal is at the port of the application, built when it was needed first', page.status === 200 && /<title>Uji run<\/title>/.test(page.body) && !/membangun portal/.test(run.out()), JSON.stringify(page).slice(0, 300));
  }
  check('one service: nothing at the next port', !(await opens(PORT + 1)));
  const answer = await get(`http://127.0.0.1:${PORT}/api/procurement/v1/supplier`, { 'X-API-Key': KEY });
  check('one service: and an outside system gets 403 indeed', answer.status === 403, JSON.stringify(answer));
  const pids = now.processes.map((p) => p.pid);
  const stop = await stopped('one service', run);
  check('one service: no process is left, and no state', pids.every((pid) => !alive(pid)) && !fs.existsSync(STATE) && !(await opens(PORT)));
  check('one service: no secret in what run and stop say', !leaked(run.out()) && !leaked(stop.out));
}

// ── --split: the same application in three processes, without a change of solution.yaml ──
const styles = path.join(OUT, 'portal', 'src', 'App.css');
const plain = withPortal ? fs.readFileSync(styles, 'utf8') : '';
if (withPortal) fs.writeFileSync(styles, `${plain}/* changed by hand */\n`);
fs.writeFileSync(path.join(OUT, 'outside.yaml'), 'roles:\n  api-key: ["*"]\n');
dotenv([`DATABASE_URL=${DB}`, `API_KEY=${KEY}`, 'RBAC_FILE=outside.yaml', `ENTRY_SECRET=${ENTRY}`]);
({ run, now } = await ready(['--split', 'buy'], 3));
if (check('--split buy starts three processes', now, run.out())) {
  if (withPortal) {
    const page = await get(`http://127.0.0.1:${PORT}/buy-supplier`);
    check('--split: the portal is at the front door, built again because its source changed', page.status === 200 && /<title>Uji run<\/title>/.test(page.body) && /membangun portal/.test(run.out()), `${JSON.stringify(page).slice(0, 300)}\n${run.out()}`);
    check('--split: and at no service behind it', (await get(`http://127.0.0.1:${PORT + 1}/`)).status === 404);
  }
  check('--split: the program is not compiled again', !/mengompilasi/.test(run.out()), run.out());
  check('--split: where people sign in first, the front door last', JSON.stringify(now.processes.map((p) => p.name)) === JSON.stringify(['runtest', 'runtest-buy', 'runtest-entry']), JSON.stringify(now.processes));
  ownPorts('--split', now, { 'runtest-entry': PORT, runtest: PORT + 1, 'runtest-buy': PORT + 2 });
  const answer = await get(`http://127.0.0.1:${PORT}/api/procurement/v1/supplier`, { 'X-API-Key': KEY });
  check('--split: an outside system with RBAC_FILE reads through the front door what --seed put in', answer.status === 200 && answer.body.includes('Acme Industrial'), JSON.stringify(answer).slice(0, 400));
  // run killed by force: what it started stops too
  const pids = now.processes.map((p) => p.pid);
  forcibly(now.pid, false); // run alone, as when its window is closed
  const gone = await until(() => pids.every((pid) => !alive(pid)), 15000);
  check('run killed by force: every process it started stops', gone, JSON.stringify(pids.filter(alive)));
  // Windows closes what a process listened at a moment after the process itself
  const free = await until(async () => !(await opens(PORT)) && !(await opens(PORT + 1)) && !(await opens(PORT + 2)), 5000);
  check('run killed by force: every port is free again', free);
  const after = tmfgen(['stop', YAML]);
  check('and stop says that run is not there any more', after.code === 0 && /sudah tidak berjalan/.test(after.out) && !fs.existsSync(STATE), after.out);
  check('--split: no secret in what run said', !leaked(run.out()));
}

// ── two services: the front door at the port of the application, the services at the ones after it ──
if (withPortal) fs.writeFileSync(styles, plain); // else it is a conflict
solution('per-component');
const again = tmfgen(['generate', YAML]);
check('generate the other shape', again.code === 0 && /backend\/\s+ditulis 0,/.test(again.out), again.out);
r = tmfgen(['run', YAML, '--broker', 'none'], { TMFGEN_FREE_MEMORY_MB: '400' });
check('two services and a front door need more memory than one service', r.code !== 0 && /3 proses butuh sekitar 520 MB/.test(r.out) && /topology single/.test(r.out), r.out);
({ run, now } = await ready(['--broker', 'none', '--no-portal'], 3));
if (check('two services start', now, run.out())) {
  check('two services: where people sign in first, the front door last', JSON.stringify(now.processes.map((p) => p.name)) === JSON.stringify(['runtest-check', 'runtest-buy', 'runtest']), JSON.stringify(now.processes));
  ownPorts('two services', now, { runtest: PORT, 'runtest-buy': PORT + 1, 'runtest-check': PORT + 2 });
  for (const p of now.processes) {
    const file = path.join(OUT, 'deploy', 'local', `${p.name}.env`);
    const s = fs.existsSync(file) ? readEnv(fs.readFileSync(file, 'utf8')) : {};
    check(`two services: deploy/local/${p.name}.env says what run started`, s.PORT === String(p.port) && (s.COMPONENTS ?? '') === p.components.join(','), JSON.stringify({ file: s, started: p }));
  }
  const answer = await get(`http://127.0.0.1:${PORT}/api/procurement/v1/supplier`, { 'X-API-Key': KEY });
  if (withPortal) check('two services: --no-portal goes without, and builds nothing', (await get(`http://127.0.0.1:${PORT}/`)).status === 404 && !/membangun portal/.test(run.out()), run.out());
  check('two services: the front door finds buy', answer.status === 200 && answer.body.includes('Acme Industrial'), JSON.stringify(answer).slice(0, 400));
  const pids = now.processes.map((p) => p.pid);
  const stop = await stopped('two services', run);
  check('two services: no process is left', pids.every((pid) => !alive(pid)) && !fs.existsSync(STATE));
  check('two services: no secret in what run and stop say', !leaked(run.out()) && !leaked(stop.out));
}

// ── RabbitMQ that does not answer: the services start and are ready, and events wait (5) ──
dotenv([`DATABASE_URL=${DB}`, `API_KEY=${KEY}`, 'RBAC_FILE=outside.yaml', `RABBITMQ_URL=amqp://runtest:${RABBIT}@127.0.0.1:${PORT + 8}/runtest`]);
({ run, now } = await ready([], 3));
if (check('without RabbitMQ answering, the services start', now, run.out())) {
  check('run says that RabbitMQ does not answer', new RegExp(`RabbitMQ di 127\\.0\\.0\\.1:${PORT + 8} belum menjawab`).test(run.out()), run.out());
  const answer = await get(`http://127.0.0.1:${PORT}/api/procurement/v1/supplier`, { 'X-API-Key': KEY });
  check('and the application answers meanwhile', answer.status === 200 && (await get(`http://127.0.0.1:${PORT + 1}/ready`)).status === 200, JSON.stringify(answer).slice(0, 300));
  const stop = await stopped('without RabbitMQ', run);
  check('without RabbitMQ: no secret in what run and stop say, the password of RABBITMQ_URL neither', !leaked(run.out()) && !leaked(stop.out));
}

for (const f of failures) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} of ${passed + failures.length} checks failed (${ROOT})` : `PASS  ${passed} checks of run and stop on a real database`);
unlend();
if (!failures.length) fs.rmSync(ROOT, { recursive: true, force: true });
process.exit(failures.length ? 1 : 0);
