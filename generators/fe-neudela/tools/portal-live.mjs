#!/usr/bin/env node
/**
 * The portal of the application Penjualan in a browser, over the services that really run on PostgreSQL: generated and
 * started with `tmfgen solution` as a person does, at the one address people open. What portal-e2e.mjs tries on data in
 * memory is not tried again; this is about what only the services can show. The parts, in portal-live/, each stand by
 * themselves, and what one leaves behind is in no other's way:
 *
 *   contoh      a fresh application with its examples (run --seed), and doing that again
 *   masuk       the front door, signing in, a temporary password, rights, signing out
 *   jual        a price, a product, a customer and an order by hand; figures, lists, and the search
 *   putuskan    tasks: deciding, two at once, one's own order, a substitute, a deadline that passes
 *   batal       an order cancelled while it runs, one rejected, too little stock, a flow started from a record
 *   tangani     a process that needs somebody: retry, skip, call off, hand over, and taking back that fails
 *   sesi        a session that ended, a right taken away, a record somebody else changed, a component that stops
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node fe-neudela/tools/portal-live.mjs    everything in one process
 *   … portal-live.mjs --split          party, stock and flow in processes of their own behind the front door
 *   … --part batal,tangani             only these
 *   … --port 4860                      beside something else that uses 4800: the same application at another address
 *   … --shots <folder>                 keeps screenshots to look at
 *
 * Nothing secret may reach the browser, no request may be refused that the portal could have known about, and the
 * console stays clean, in every part. The people are those of the examples, with the rights identity.grants gives them.
 *
 * The database has to be disposable and its name has to end with _test: everything in it is removed. Needs Go,
 * documents/, psql, and the packages of neudela-lab, which are lent to the portal.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { CLI, DOCUMENTS, NEUDELA_LAB, SPECS, WORK } from '../../shared/paths.mjs';
import { maskOf, secretsOf } from '../../shared/solution/env.mjs';

const PARTS = ['contoh', 'masuk', 'jual', 'putuskan', 'batal', 'tangani', 'sesi'];
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const split = args.includes('--split');
const wanted = option('--part')?.split(',') ?? PARTS;
const unknown = wanted.filter((p) => !PARTS.includes(p));
if (unknown.length) {
  console.log(`FAIL  no part ${unknown.join(', ')}; there are ${PARTS.join(', ')}`);
  process.exit(2);
}
const DB = process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
for (const [there, what] of [
  [DB, 'no SOLUTION_TEST_DATABASE_URL: the services need a database'], [fs.existsSync(DOCUMENTS), `no ${DOCUMENTS}`], [!spawnSync('go', ['version']).error, 'Go is not installed'],
  [!spawnSync('psql', ['--version']).error, 'psql is not on the PATH'], [fs.existsSync(path.join(NEUDELA_LAB, 'node_modules', 'vite')), 'neudela-lab has no node_modules (npm ci in results/fe-neudela/neudela-lab)'],
]) {
  if (there) continue;
  console.log(`SKIP  ${what}`);
  process.exit(0);
}
if (!decodeURIComponent(new URL(DB).pathname).endsWith('_test')) {
  console.log('FAIL  the name of the database has to end with _test: this test empties it');
  process.exit(2);
}
const { startBrowser } = await import('./portalE2eKit.mjs');
const { tools } = await import('./portal-live/kit.mjs');

const port = Number(option('--port') ?? 4800);
const base = `http://127.0.0.1:${port}`;
const ROOT = path.join(WORK, 'portal-live');
const OUT = path.join(ROOT, 'results', 'penjualan');
let app = 'penjualan';
if (port !== 4800) {
  app = path.join(ROOT, 'spec');
  fs.rmSync(app, { recursive: true, force: true });
  fs.cpSync(path.join(SPECS, 'solutions', 'penjualan'), app, { recursive: true });
  const file = path.join(app, 'solution.yaml');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^port: 4800\b/m, `port: ${port}`));
}
const link = path.join(OUT, 'portal', 'node_modules');
const ENV = { ...process.env, TMFGEN_SOLUTION_RESULTS: path.join(ROOT, 'results') };
const secret = (name) => `${name}-${crypto.randomBytes(18).toString('hex')}`;
const values = { DATABASE_URL: DB, API_KEY: secret('key'), SEED_PASSWORD: secret('word'), ENTRY_SECRET: secret('entry') };
const mask = maskOf(secretsOf(values));

const results = { passed: 0, failed: 0 };
const say = (kind, label, info = '') => console.log(mask(`${kind}  ${label}${info === '' ? '' : ` — ${String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 900)}`}`));
const check = (label, ok, info = '') => { results[ok ? 'passed' : 'failed'] += 1; say(ok ? 'PASS' : 'FAIL', label, ok ? '' : info); return !!ok; };

// ── the application, as a person runs it ──

function psql(script) {
  const u = new URL(DB);
  const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', script], {
    encoding: 'utf8', env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) },
  });
  if (r.status !== 0) throw new Error(mask(`psql: ${r.error?.message ?? r.stderr}`));
  return r.stdout.trim();
}
const tmfgen = (...given) => { const r = spawnSync(process.execPath, [CLI, 'solution', ...given], { env: ENV, encoding: 'utf8', timeout: 600_000 }); return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }; };
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const forcibly = (pid, tree = true) => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(pid), ...(tree ? ['/T'] : []), '/F'], { stdio: 'ignore' }) : process.kill(pid, 'SIGKILL'));
const state = () => { try { return JSON.parse(fs.readFileSync(path.join(OUT, '.run', 'state.json'), 'utf8')); } catch { return null; } };

let running = null;
async function start(...more) {
  const child = spawn(process.execPath, [CLI, 'solution', 'run', app, '--broker', 'none', ...(split ? ['--split', 'party,stock,flow'] : []), ...more], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  running = { child, out: '' };
  const mine = running;
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { mine.out += d; });
  while (child.exitCode === null && !/Ctrl\+C menghentikan/.test(mine.out)) await sleep(200);
  if (child.exitCode !== null) throw new Error(`run stopped:\n${mine.out}`);
  return mine.out;
}
async function stop() {
  const { child, out } = running;
  const ended = new Promise((resolve) => { child.once('exit', resolve); });
  const r = tmfgen('stop', app);
  const code = await Promise.race([ended, sleep(40_000)]);
  running = null;
  if (r.code !== 0 || code !== 0 || mask(out) !== out) check('stop ends it, and nothing of what run says is secret', false, `${r.out} ${code}`);
}
const empty = () => psql('drop schema public cascade; create schema public;');
process.on('exit', () => {
  if (running) forcibly(running.child.pid);
  if (fs.existsSync(link)) fs.unlinkSync(link); // whoever clears the folder later must not follow it
  fs.rmSync(path.join(OUT, '.env'), { force: true }); // it has the address of the database
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

// ── generated from nothing ──

if (fs.existsSync(link)) fs.unlinkSync(link); // the link, never what it leads to
for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) if (f !== '.run') fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
empty();
const made = tmfgen('generate', app);
if (!check('the application is generated, with its portal', made.code === 0 && /portal\/\s+ditulis [1-9]/.test(made.out), made.out)) process.exit(1);
fs.writeFileSync(path.join(OUT, 'outside.yaml'), 'roles:\n  api-key: ["party:*:*", "catalog:*:*", "order:*:*", "stock:*:*", "bill:*:*", "flow:*:*"]\n');
fs.writeFileSync(path.join(OUT, '.env'), `${Object.entries(values).map(([k, v]) => `${k}='${v}'`).join('\n')}\nRBAC_FILE=outside.yaml\nRATE_LIMIT_RPS=0\n`);
if (wanted.includes('masuk')) {
  const without = tmfgen('run', app, '--broker', 'none');
  check('without its packages run says which command installs them, and downloads nothing', without.code !== 0 && /npm ci --prefix /.test(without.out) && !fs.existsSync(link), without.out);
}
fs.symlinkSync(path.join(NEUDELA_LAB, 'node_modules'), link, 'junction');

const browser = await startBrowser({ shots: option('--shots') });
const kit = tools({ base, values, check, browser, sleep, psql, split });
const logs = () => {
  const dir = path.join(OUT, '.run', 'logs');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) console.log(mask(`── ${f}\n${fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => /level=(WARN|ERROR)/.test(l)).slice(-10).join('\n')}`));
};
/** The component stops at once, as if its computer had gone; `back` starts everything again. */
const down = (component) => forcibly(state().processes.find((p) => p.components.includes(component)).pid, false);
const again = async () => { await stop(); await start(); };

try {
  for (const name of wanted) {
    const { default: run, seed = 'people' } = await import(url.pathToFileURL(path.join(import.meta.dirname, 'portal-live', `${name}.mjs`)).href);
    console.log(`\n── ${name} ──`);
    const began = Date.now();
    if (running && seed !== 'people') await stop();
    if (!running) {
      if (seed !== 'people') empty();
      const out = await start(...(seed === 'people' ? ['--seed', 'people'] : ['--seed']));
      kit.said = out;
      if (split) check('every process is there', state().processes.length === 5, state().processes);
    }
    await kit.part(name, () => run({ ...kit, said: kit.said, start, stop, again, down, out: OUT, state }));
    if (seed !== 'people') { await stop(); empty(); }
    kit.after(name);
    console.log(`      ${Math.round((Date.now() - began) / 1000)} seconds`);
  }
  if (running) await stop();
  if (wanted.includes('masuk')) {
    const second = await start();
    check('a second run builds and compiles nothing', !/membangun|mengompilasi/.test(second), second);
    await stop();
  }
} catch (err) {
  check('the story', false, err.stack);
  if (running) tmfgen('stop', app);
} finally {
  await browser.stop();
}
kit.received(path.join(OUT, 'portal', 'dist'), secretsOf(values), OUT);
if (results.failed) logs();
console.log(`\n${results.passed} passed, ${results.failed} failed (${wanted.length === PARTS.length ? 'every part' : wanted.join(', ')}; ${split ? 'party, stock and flow apart, behind the front door' : 'one process'})`);
console.log(results.failed ? 'the portal does not work as it should over these services' : 'all live portal checks passed');
process.exit(results.failed ? 1 : 0);
