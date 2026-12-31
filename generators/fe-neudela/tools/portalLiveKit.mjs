// portalLiveKit.mjs — an application over the services that really run on PostgreSQL, for the browser tests of its portal
// (portal-live.mjs) and of the place where its flows are put together (flow-live.mjs): generated and started with
// `tmfgen solution` as a person does, at the one address people open. The people are those of its examples.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import yaml from 'js-yaml';
import { CLI, DOCUMENTS, NEUDELA_LAB, SPECS, WORK } from '../../shared/paths.mjs';
import { maskOf, secretsOf } from '../../shared/solution/env.mjs';

const DB = process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;

/** Ends the test when something it needs is not on this computer, or when the database is not one to be emptied. */
export function needsAll() {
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
}

export const secret = (name) => `${name}-${crypto.randomBytes(18).toString('hex')}`;
export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export const forcibly = (pid, tree = true) => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(pid), ...(tree ? ['/T'] : []), '/F'], { stdio: 'ignore' }) : process.kill(pid, 'SIGKILL'));
const answers = (port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: '127.0.0.1' }, () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
});

/**
 * The application `name`, kept in .work/<folder>; `split` = the components in `apart` in processes of their own. `port` =
 * at another address than its own, beside something else that uses that: a copy of its YAML says so.
 */
export function liveApp({ app: name = 'penjualan', sites = [], folder, split = false, apart = 'party,stock', port: wanted }) {
  // sites: what else the pages of the portal may load something from
  const written = yaml.load(fs.readFileSync(path.join(SPECS, 'solutions', name, 'solution.yaml'), 'utf8'));
  const PORT = wanted ?? written.port;
  /** Outside systems may do everything but what is about the people: what the parts of a story put there first. */
  const outside = written.components.map((c) => c.id).filter((id) => id !== written.identity.provider).map((id) => `${id}:*:*`);
  const base = `http://127.0.0.1:${PORT}`;
  const ROOT = path.join(WORK, folder);
  const OUT = path.join(ROOT, 'results', name);
  let app = name;
  if (PORT !== written.port) {
    app = path.join(ROOT, 'spec');
    fs.rmSync(app, { recursive: true, force: true });
    fs.cpSync(path.join(SPECS, 'solutions', name), app, { recursive: true });
    const file = path.join(app, 'solution.yaml');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^port: \d+/m, `port: ${PORT}`));
  }
  const link = path.join(OUT, 'portal', 'node_modules');
  const ENV = { ...process.env, TMFGEN_SOLUTION_RESULTS: path.join(ROOT, 'results') };
  const values = { DATABASE_URL: DB, API_KEY: secret('key'), SEED_PASSWORD: secret('word'), ENTRY_SECRET: secret('entry') };
  const mask = maskOf(secretsOf(values));

  const results = { passed: 0, failed: 0 };
  let onFailure;
  const say = (kind, label, info = '') => console.log(mask(`${kind}  ${label}${info === '' ? '' : ` — ${String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 900)}`}`));
  const check = (label, ok, info = '') => { results[ok ? 'passed' : 'failed'] += 1; say(ok ? 'PASS' : 'FAIL', label, ok ? '' : info); return !!ok; };
  /** What goes wrong in a part of a story is one failure; the next part goes on. */
  const part = async (name, run) => {
    try { await run(); } catch (e) { await onFailure?.(name); check(name, false, e.message.split('\n').slice(0, 5).join(' ')); }
  };

  function psql(script) {
    const u = new URL(DB);
    const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', script], {
      encoding: 'utf8', env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) },
    });
    if (r.status !== 0) throw new Error(mask(`psql: ${r.error?.message ?? r.stderr}`));
    return r.stdout.trim();
  }
  const tmfgen = (...given) => { const r = spawnSync(process.execPath, [CLI, 'solution', ...given], { env: ENV, encoding: 'utf8', timeout: 600_000 }); return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }; };
  const state = () => { try { return JSON.parse(fs.readFileSync(path.join(OUT, '.run', 'state.json'), 'utf8')); } catch { return null; } };

  let running = null;
  async function start(...more) {
    // another test on this computer may be using the port: it is waited for, never stopped
    for (let i = 0; await answers(PORT); i += 1) {
      if (i === 0) console.log(`      waiting: something else listens at port ${PORT}`);
      if (i > 450) throw new Error(`port ${PORT} is still taken`);
      await sleep(2000);
    }
    const child = spawn(process.execPath, [CLI, 'solution', 'run', app, '--broker', 'none', ...(split ? ['--split', apart] : []), ...more], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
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
    check('stop ends it, and nothing of what run says is secret', r.code === 0 && code === 0 && mask(out) === out, `${r.out} ${code}`);
  }
  process.on('exit', () => {
    if (running) forcibly(running.child.pid);
    if (fs.existsSync(link)) fs.unlinkSync(link); // whoever clears the folder later must not follow it
    fs.rmSync(path.join(OUT, '.env'), { force: true }); // it has the address of the database
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

  const empty = () => psql('drop schema public cascade; create schema public;');
  /** From nothing, on an empty database. */
  function generate() {
    if (fs.existsSync(link)) fs.unlinkSync(link); // the link, never what it leads to
    for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) if (f !== '.run') fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
    empty();
    const made = tmfgen('generate', app);
    if (!check('the application is generated, with its portal', made.code === 0 && /portal\/\s+ditulis [1-9]/.test(made.out), made.out)) process.exit(1);
    fs.writeFileSync(path.join(OUT, 'outside.yaml'), `roles:\n  api-key: ${JSON.stringify(outside)}\n`);
    fs.writeFileSync(path.join(OUT, '.env'), `${Object.entries(values).map(([k, v]) => `${k}='${v}'`).join('\n')}\nRBAC_FILE=outside.yaml\nRATE_LIMIT_RPS=0\n`);
  }
  /** The packages its portal is built with. */
  const lend = () => fs.symlinkSync(path.join(NEUDELA_LAB, 'node_modules'), link, 'junction');

  /** What an outside system does, with a key of its own. */
  async function api(method, at, body, key) {
    const res = await fetch(base + at, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': values.API_KEY, ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${at}: ${res.status} ${JSON.stringify(answer)}`);
    return answer;
  }

  /** What the services complained of. */
  function complaints() {
    const logs = path.join(OUT, '.run', 'logs');
    for (const f of fs.existsSync(logs) ? fs.readdirSync(logs) : []) console.log(mask(`── ${f}\n${fs.readFileSync(path.join(logs, f), 'utf8').split('\n').filter((l) => /level=(WARN|ERROR)/.test(l)).slice(-10).join('\n')}`));
  }
  /** The story failed: that, and nothing keeps running. */
  function failed(err) {
    check('the story', false, err.stack);
    complaints();
    if (running) tmfgen('stop', app);
  }

  /** People at the portal, each in a browser of their own. */
  function people({ visit, failing }) {
    onFailure = failing;
    const received = []; // what the browser got, to look for secrets in it
    const refused = []; // requests that were answered with an error nobody expected
    /** At the page where one signs in; `expected` = errors that belong to what is tried, by how their address begins, or `409 POST /address`. */
    async function open(route = '/', { expected = [], ...options } = {}) {
      const page = await visit(base, options);
      const context = page.context();
      context.on('response', async (res) => {
        const url = res.url().slice(base.length);
        if (sites.some((s) => res.url().startsWith(`${s}/`))) return;
        if (!res.url().startsWith(base)) { refused.push(`another site: ${res.url()}`); return; }
        // before anybody has signed in the portal has to ask who they are
        const said = `${res.status()} ${res.request().method()} ${decodeURIComponent(url)}`;
        if (res.status() >= 400 && !(res.status() === 401 && /^\/(api|tmf-api)\/[^?]*\/access$/.test(url)) && !expected.some((x) => url.startsWith(x) || said.startsWith(x))) refused.push(said);
        const body = await res.text().catch(() => '');
        received.push([url, `${body}\n${JSON.stringify(res.headers())}`]);
      });
      await page.goto(base + route);
      await page.getByLabel('Nama login').waitFor();
      return page;
    }
    async function signIn(page, login, password = values.SEED_PASSWORD) {
      await page.getByLabel('Nama login').fill(login);
      await page.getByLabel('Kata sandi', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Masuk', exact: true }).click();
    }
    const enter = async (login, route = '/', given = {}) => { const page = await open(route, given); await signIn(page, login); await page.locator('.lab-shell').waitFor(); return page; };
    return { received, refused, open, signIn, enter };
  }

  return { app, base, split, OUT, link, values, mask, results, check, part, psql, tmfgen, state, start, stop, empty, generate, lend, api, complaints, failed, people };
}
