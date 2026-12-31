#!/usr/bin/env node
/**
 * Two applications that were there before solutions, with their data, as components of one (01-yaml-aplikasi.md, T10):
 * the product catalog (TMF620, callers with an API key) and the operational checklist (people with a password).
 *
 * The services themselves make the database: their own programs, compiled from results/be-go, migrate it and put their
 * examples in. A copy of the catalog has a hooks.go somebody wrote, and a file of their own. Then a solution adopts
 * both. No migration is new for either of them, every table has the rows it had, the hook still works, and the old
 * portals go on, unchanged, against the new program: requests of both, and with --browser both in a browser too.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node generators/shared/solution/tools/solution-adopt-test.mjs [--browser] [--keep]
 *
 * Needs Go, documents/ (TMF620) and psql. The database has to be disposable and its name has to end with _test:
 * everything in it is removed first. Everything listens on 127.0.0.1, at ports 4841 to 4843. The browser needs the
 * packages of neudela-lab, and Chromium for Playwright.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CLI, DOCUMENTS, GENERATORS, NEUDELA_LAB, RESULTS, SPECS, WORK } from '../../paths.mjs';

const DB = process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
if (!DB) {
  console.log('SKIP  no SOLUTION_TEST_DATABASE_URL: this needs a database');
  process.exit(0);
}
if (!new URL(DB).pathname.endsWith('_test')) {
  console.log('FAIL  the name of the database has to end with _test: this test empties it');
  process.exit(2);
}
if (!fs.existsSync(path.join(DOCUMENTS, 'tmf620'))) {
  console.log('SKIP  no documents/tmf620');
  process.exit(0);
}
const BROWSER = process.argv.includes('--browser');
const PORT = 4841;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(WORK, 'solution-adopt');
const OUT = path.join(ROOT, 'results', 'lama');
const YAML = path.join(ROOT, 'apps', 'lama', 'solution.yaml');
const slash = (p) => p.split(path.sep).join('/');

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n${String(detail).replace(/^/gm, '        ')}`}`);
  if (ok) passed += 1;
  else failed += 1;
  return ok;
};
const KEY = `adopt-key-${crypto.randomBytes(9).toString('hex')}`;
const SEED = `adopt-${crypto.randomBytes(9).toString('hex')}`;
const password = decodeURIComponent(new URL(DB).password);
const masked = (text) => [password, KEY, SEED].filter((s) => s.length > 2).reduce((out, s) => out.split(s).join('•••'), String(text ?? ''));
const stop = (why) => {
  console.log(masked(why));
  process.exit(1);
};

const children = new Set();
const end = (child) => {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
};
process.on('exit', () => {
  children.forEach(end);
  fs.rmSync(path.join(OUT, '.env'), { force: true }); // it has the address of the database
});

function once(label, command, args, options = {}) {
  const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (r.status !== 0) stop(`FAIL  ${label}\n${r.stdout ?? ''}${r.stderr ?? r.error ?? ''}`);
  return r.stdout;
}
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function until(what, ms) {
  for (const last = Date.now() + ms; Date.now() < last; await sleep(250)) {
    const v = await what();
    if (v) return v;
  }
  return null;
}
const answers = (url) => fetch(url).then((r) => r.ok, () => false);

/** A question to the database, one row a line. */
function sql(text) {
  const u = new URL(DB);
  return once(`psql: ${text.slice(0, 60)}`, 'psql', ['-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', u.pathname.slice(1), '-v', 'ON_ERROR_STOP=1', '-Atc', text],
    { env: { ...process.env, PGPASSWORD: password } }).trim();
}
/** How many rows every table has. */
const counted = () => Object.fromEntries(sql(`SELECT table_name || ' ' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I', table_name), false, true, '')))[1]::text
  FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`).split(/\r?\n/).filter(Boolean).map((l) => l.trim().split(' ')));

// ── the services as they were ──

const names = { tmf620: 'product-catalog-service', checklist: 'operational-checklist-service' };
fs.rmSync(ROOT, { recursive: true, force: true });
const old = {};
for (const [id, name] of Object.entries(names)) {
  old[id] = path.join(ROOT, 'old', name);
  fs.cpSync(path.join(RESULTS, 'be-go', name), old[id], { recursive: true, filter: (p) => !/[\\/](\.env|bin|data)$/.test(p) });
}
// what somebody wrote in the catalog: a hook, with a package of their own beside it
const hooks = path.join(old.tmf620, 'internal', 'tmf620', 'category', 'hooks.go');
const module_ = /^module\s+(\S+)/m.exec(fs.readFileSync(path.join(old.tmf620, 'go.mod'), 'utf8'))[1];
fs.mkdirSync(path.join(old.tmf620, 'internal', 'tmf620', 'house'), { recursive: true });
fs.writeFileSync(path.join(old.tmf620, 'internal', 'tmf620', 'house', 'house.go'), '// Package house has the words of the house.\npackage house\n\n// Motto is written on categories without a description.\nconst Motto = "from the house"\n');
const hooked = fs.readFileSync(hooks, 'utf8');
if (!/type customHooks struct|newHooks/.test(hooked)) stop(`FAIL  ${hooks} is not what this test expects`);
fs.writeFileSync(hooks, `package category

import (
	"context"

	"${module_}/internal/platform/jsonx"
	"${module_}/internal/tmf620/house"
)

// newHooks of somebody who wants every category described.
func newHooks() Hooks { return described{} }

type described struct{ BaseHooks }

func (described) BeforeCreate(_ context.Context, body jsonx.Obj) (jsonx.Obj, error) {
	if len(body["description"]) == 0 {
		body["description"] = []byte(\`"\` + house.Motto + \`"\`)
	}
	return body, nil
}
`);

const goEnv = { ...process.env, GOTOOLCHAIN: 'local', GOFLAGS: process.env.GOFLAGS || '-p=2', HOST: '127.0.0.1' };
const program = (id) => path.join(ROOT, 'old', `${id}${process.platform === 'win32' ? '.exe' : ''}`);
for (const [id, name] of Object.entries(names)) once(`compile ${name}`, 'go', ['build', '-buildvcs=false', '-o', program(id), `./cmd/${name}`], { cwd: old[id], env: goEnv });
const FILES = path.join(ROOT, 'files');
const oldEnv = { ...goEnv, DATABASE_URL: DB, MIGRATE_DATABASE_URL: DB, BROKER: 'none', AUTH_MODE: 'apikey', API_KEY: KEY, SEED_PASSWORD: SEED, FILES_DIR: FILES };

/** An empty database, and then what the two services put into it. */
function asBefore() {
  sql('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  fs.rmSync(FILES, { recursive: true, force: true });
  for (const id of Object.keys(names)) {
    const env = { ...oldEnv, ...(id === 'checklist' ? { AUTH_MODE: 'password' } : {}) };
    for (const args of [['migrate', 'up'], ['seed']]) once(`${names[id]} ${args.join(' ')}`, program(id), args, { cwd: old[id], env });
  }
}
asBefore();
const before = counted();
const components = Object.keys(before).filter((t) => !/^(outbox|inbox|idempotency_key|schema_migrations|session|account|webhook|hub)/.test(t));
/** Every row of the two, as one short text each. */
const contents = () => new Map(components.map((t) => [t, new Set(sql(`SELECT md5(t::text) FROM "${t}" t`).split(/\r?\n/).filter(Boolean))]));
const was = contents();
const history = Object.keys(before).filter((t) => t.startsWith('schema_migrations'));
const versions = () => Object.fromEntries(history.map((t) => [t, sql(`SELECT version || ' ' || dirty FROM "${t}"`)]));
const at = versions();
check(`the services themselves made the database: ${Object.keys(before).length} tables, ${Object.values(before).reduce((n, x) => n + Number(x), 0)} rows`, before.category > 0 && before.checklist_instance > 0, JSON.stringify(before));

// ── the solution that adopts them ──

const ENV = { ...process.env, TMFGEN_SOLUTION_RESULTS: path.join(ROOT, 'results') };
const tmfgen = (...args) => {
  const r = spawnSync(process.execPath, [CLI, 'solution', ...args], { env: ENV, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};
const written = ({ id = 'tmf620', unique = ', unique: { category: [name], productSpecification: [productNumber] }', adopt = true } = {}) => {
  fs.mkdirSync(path.dirname(YAML), { recursive: true });
  const from = (name) => (adopt ? `, adopt: ../../old/${name}` : '');
  fs.writeFileSync(YAML, `apiVersion: oda-solution/v1
kind: Solution
name: lama
title: Aplikasi lama
port: ${PORT}
components:
  - { id: ${id}, title: Katalog, spec: tmf620/5.0.0${unique}${from(names.tmf620)} }
  - { id: checklist, domain: ${slash(path.join(SPECS, 'be', 'operational-checklist.domain.yaml'))}${from(names.checklist)} }
`);
};
written({ id: 'catalog' });
let r = tmfgen('check', YAML);
check('another id than the old name is refused, with the right one', r.code === 2 && /ganti id menjadi tmf620/.test(r.out), r.out);
written({ unique: '' });
r = tmfgen('check', YAML);
check('what no two records shared there has to be said, in words to copy', r.code === 2 && r.out.includes('unique: { category: [name], productSpecification: [productNumber] }'), r.out);
written();
r = tmfgen('generate', YAML);
if (!check('generate', r.code === 0, masked(r.out))) process.exit(1);
const files = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
for (const id of Object.keys(names)) {
  const [was, is] = [old[id], path.join(OUT, 'backend')].map((d) => path.join(d, 'migrations', id));
  check(`${id}: its migrations are those it had, and none is new`, JSON.stringify(files(was)) === JSON.stringify(files(is)) && files(was).every((f) => fs.readFileSync(path.join(was, f), 'utf8') === fs.readFileSync(path.join(is, f), 'utf8')), files(is).join(', '));
}
const lock = JSON.parse(fs.readFileSync(path.join(OUT, 'solution.lock.json'), 'utf8'));
check('its tables have no prefix, and its events go where they went', lock.components.tmf620.tables === '' && lock.components.tmf620.adopted.exchange === 'productCatalog.events', JSON.stringify(lock.components));
check('the code of people came along, under the new module', /example|\/lama\/internal\/tmf620\/house"/.test(fs.readFileSync(path.join(OUT, 'backend', 'internal', 'tmf620', 'category', 'hooks.go'), 'utf8')) && fs.existsSync(path.join(OUT, 'backend', 'internal', 'tmf620', 'house', 'house.go')));
r = tmfgen('generate', YAML);
check('a second time nothing changes', r.code === 0 && /ditulis 0, tidak berubah \d+, dihapus 0/.test(r.out), masked(r.out));
fs.renameSync(path.join(ROOT, 'old', names.tmf620), path.join(ROOT, 'old', 'away'));
r = tmfgen('check', YAML);
check('from then on the old folder may go', r.code === 0, masked(r.out));
fs.renameSync(path.join(ROOT, 'old', 'away'), path.join(ROOT, 'old', names.tmf620));
written({ adopt: false });
r = tmfgen('check', YAML);
check('without adopt it would begin with empty tables: refused', r.code === 2 && /baris adopt-nya hilang/.test(r.out), masked(r.out));
written();

// ── and runs on the same database ──

fs.writeFileSync(path.join(OUT, 'rbac.yaml'), 'roles:\n  api-key: ["tmf620:*:*"]\n');
fs.writeFileSync(path.join(OUT, '.env'), `${Object.entries({
  DATABASE_URL: DB, API_KEY: KEY, RBAC_FILE: 'rbac.yaml', SEED_PASSWORD: SEED, SESSION_COOKIE_SECURE: 'false', RATE_LIMIT_RPS: '0', LEFTOVER_INTERVAL: '1s', FILES_DIR: slash(FILES), PUBLIC_URL: BASE,
}).map(([k, v]) => `${k}='${v}'`).join('\n')}\n`);

async function running() {
  const child = spawn(process.execPath, [CLI, 'solution', 'run', YAML], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
  const up = await until(async () => child.exitCode !== null || await answers(`${BASE}/ready`), 300000);
  if (!up || child.exitCode !== null) stop(`FAIL  tmfgen solution run\n${out}`);
  return { child, out: () => out, stop: async () => { tmfgen('stop', YAML); await until(() => child.exitCode !== null, 30000); children.delete(child); } };
}
let run = await running();
const after = counted();
// the matrix of rights gets a page for every collection of the catalog, and the audit log says so
const grown = components.filter((t) => after[t] !== before[t]);
const matrix = ['audit_log', 'audit_log_change', 'permission', 'role_permission'];
check(`the ${components.length} tables of the two have as many rows as before, but for the matrix of rights, which has the pages of the catalog now`, grown.every((t) => matrix.includes(t)) && after.permission - before.permission === 7,
  grown.map((t) => `${t}: ${before[t]} → ${after[t]}`).join('\n'));
const now = contents();
const lost = components.filter((t) => [...was.get(t)].some((row) => !now.get(t).has(row)));
check('and not one row of before is different', !lost.length, lost.join(', '));
check('and their history of migrations says the same', JSON.stringify(versions()) === JSON.stringify(at), JSON.stringify([at, versions()]));
const added = Object.keys(after).filter((t) => !(t in before));
check(`what is new belongs to the platform of the solution: ${added.join(', ')}`, added.length > 0 && added.every((t) => /^(action|oidc|flow|schema_migrations_(action|oidc))/.test(t)), added.join(', '));

const asked = (method, at_, body) => fetch(`${BASE}/tmf-api/productCatalogManagement/v5${at_}`, { method, headers: { 'X-API-Key': KEY, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  .then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));
const list = await asked('GET', '/category?limit=100');
check('the records of before are there', list.status === 200 && list.body.length === Number(before.category), JSON.stringify(list).slice(0, 300));
const made = await asked('POST', '/category', { '@type': 'Category', name: `Uji ${Date.now()}` });
check('the hook somebody wrote works in the solution', made.status === 201 && made.body.description === 'from the house', JSON.stringify(made).slice(0, 300));
const twice = await asked('POST', '/category', { '@type': 'Category', name: made.body?.name });
check('what no two records may share is still refused', twice.status === 409, JSON.stringify(twice).slice(0, 300));
if (made.body?.id) await asked('DELETE', `/category/${made.body.id}`);
check('without the key nobody gets in', (await fetch(`${BASE}/tmf-api/productCatalogManagement/v5/category`)).status === 401);

// ── the old portals, unchanged ──

const tools = path.join(GENERATORS, 'fe-neudela', 'tools');
const does = (script, ...args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(tools, script), ...args], { env: { ...process.env, BE_API_KEY: KEY }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
  child.on('close', (code) => {
    children.delete(child);
    const lines = out.split(/\r?\n/);
    const count = lines.filter((l) => /^\s*PASS/.test(l)).length;
    resolve({ ok: code === 0, said: count ? `${count} checks` : lines.filter(Boolean).at(-1), out: lines.filter((l, i) => /FAIL/.test(l) || /FAIL/.test(lines[i - 1] ?? '')).concat(lines.slice(-6)).join('\n') });
  });
});
const story = async (label, ...args) => {
  const s = await does(...args);
  check(`${label}: ${s.said}`, s.ok, masked(s.out));
};
await story('the requests of the catalog portal, with the API key', 'neudela-be-probe.mjs', path.join(SPECS, 'fe-neudela', 'tmf620.yaml'), BASE, '--backend', 'go');
await story('the requests of the checklist portal, as three kinds of people', 'neudela-checklist-probe.mjs', BASE, SEED);

if (BROWSER) {
  await run.stop();
  asBefore(); // the stories in the browser begin with the examples
  run = await running();
  for (const [i, [name, key, stories]] of [
    ['operational-checklist-portal', '', [[ // people sign in there: with a key the server would take them for a system
      'the checklist portal in a browser', 'neudela-checklist-e2e.mjs', SEED]]],
    ['product-catalog-portal', KEY, [['the catalog portal in a browser: requests and answers', 'neudela-contract-e2e.mjs'], ['the catalog portal in a browser: what a form accepts', 'neudela-rules-e2e.mjs'],
      ['the catalog portal in a browser: addresses, unsaved forms, the keyboard', 'neudela-journey-e2e.mjs']]],
  ].entries()) {
    const app = path.join(ROOT, 'portals', name);
    fs.cpSync(path.join(RESULTS, 'fe-neudela', name), app, { recursive: true, filter: (p) => !/[\\/](node_modules|dist)$/.test(p) });
    fs.symlinkSync(path.join(NEUDELA_LAB, 'node_modules'), path.join(app, 'node_modules'), 'junction');
    const port = PORT + 1 + i;
    const vite = spawn(process.execPath, [path.join(app, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: app, env: { ...process.env, API_PROXY_TARGET: BASE, API_KEY: key }, stdio: 'ignore' });
    children.add(vite);
    if (!await until(() => answers(`http://127.0.0.1:${port}/`), 60000)) check(`${name} starts`, false);
    else for (const [label, script, ...more] of stories) await story(label, script, `http://127.0.0.1:${port}`, ...more);
    end(vite);
    children.delete(vite);
    await sleep(500);
    fs.unlinkSync(path.join(app, 'node_modules')); // the link alone: the packages are those of neudela-lab
  }
}
await run.stop();
check('no secret in what run says', ![password, KEY, SEED].some((s) => s.length > 2 && run.out().includes(s)));
if (!process.argv.includes('--keep')) sql('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
console.log(failed ? `\n${failed} of ${passed + failed} checks failed` : `\nPASS  ${passed} checks: two older services in one solution, with their data`);
process.exit(failed ? 1 : 0);
