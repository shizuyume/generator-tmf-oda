import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import { oldService } from './adopt.mjs';
import { databaseURL, OWN, solutionEnv } from './env.mjs';
import { plannedExamples, putExamples } from './examples.mjs';
import { ordered } from './generate.mjs';
import { lockOf, readLock } from './lock.mjs';
import { describe, keepingFiles, localFiles, processesOf, settingsOf } from './processes.mjs';
import { Refusal } from './refusal.mjs';
import { STEPS } from './steps/index.mjs';

/**
 * `tmfgen solution run` and `stop` (01-yaml-aplikasi.md, 3.8 and 3.12): the application on this computer, every
 * process of processes.mjs, until Ctrl+C or `stop`. Before anything is started it looks at what can be seen
 * beforehand: .env, the ports, the memory, the database. Nothing outlives it: every process stops by itself when the
 * end of its standard input that run holds closes (RUN_WITH_PARENT), however run ended.
 *
 * What run keeps is in results/solutions/<name>/.run/: the program, the logs of the processes, and state.json, which
 * says who runs and is touched every two seconds. `stop` asks run to stop by writing .run/stop, so it never stops a
 * process by its number, which another program may have by then.
 */

const RUN = '.run';
const BEAT = 2000; // state.json is touched this often while run is there
const GONE = 10000; // older than this: run ended without cleaning up
const PER_PROCESS = 90; // MB of memory for each process, and what has to be left besides (3.12)
const SPARE = 250;
const READY_WITHIN = 60000;

const rel = (p) => (path.relative(process.cwd(), p) || '.').split(path.sep).join('/');
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);

/** Whether there is a process with this number; it says nothing about which program that is. */
function exists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** What state.json says, and whether run is still there; null when nothing runs. */
function stateOf(dir) {
  const file = path.join(dir, 'state.json');
  try {
    const at = fs.statSync(file).mtimeMs;
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { state, fresh: Date.now() - at < GONE && exists(state.pid) };
  } catch {
    return null;
  }
}

/** The address at which a process on this computer is asked. */
const nearOf = (listen) => (['', '0.0.0.0', '::'].includes(listen) ? '127.0.0.1' : listen);

/** Whether something answers HTTP at an address, without keeping a connection. */
const answers = (url) => new Promise((resolve) => {
  const req = http.get(url, { agent: false, timeout: 1000 }, (res) => {
    res.resume();
    resolve(res.statusCode === 200);
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => resolve(false));
});

/** Why nothing can listen at a port, or null. */
async function taken(port, listen) {
  const near = await new Promise((resolve) => {
    const socket = net.connect({ port, host: nearOf(listen) }, () => { socket.destroy(); resolve(true); });
    socket.setTimeout(500, () => { socket.destroy(); resolve(false); });
    socket.on('error', () => resolve(false));
  });
  if (near) return 'sudah dipakai program lain';
  const code = await new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (err) => resolve(err.code));
    server.listen({ port, host: listen || '0.0.0.0' }, () => server.close(() => resolve(null)));
  });
  if (!code) return null;
  return code === 'EACCES' ? 'tidak boleh dipakai di komputer ini (Windows memakainya sendiri)' : 'sudah dipakai program lain';
}

/** The last lines of a text. */
const tail = (text, lines = 20) => String(text).trimEnd().split(/\r?\n/).slice(-lines).join('\n');
const indent = (text) => text.replace(/^/gm, '    ');

/** The setting names of the program itself: what is read only from here, never from the shell run was started in. */
function settingNames(backend) {
  const dir = path.join(backend, 'internal', 'platform', 'config');
  const out = new Set();
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!f.endsWith('.go') || f.endsWith('_test.go')) continue;
    for (const [, name] of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\br\.\w+\("([A-Z][A-Z0-9_]*)"/g)) out.add(name);
  }
  return out;
}

/** Files below a folder, without those the program is not made of. */
function sources(dir, skip = new Set(['bin', 'data', 'ctk', 'test', '_parked', 'node_modules', '.git'])) {
  const out = [];
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const p = path.join(at, e.name);
      if (e.isDirectory()) {
        if (!(at === dir && skip.has(e.name))) walk(p);
      } else if (!e.name.endsWith('_test.go')) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

/** The application is generated, and from this solution.yaml as it is now. */
function generatedFor(model, out, app) {
  if (!fs.existsSync(path.join(out, 'backend', 'cmd', model.name, 'main.go'))) {
    throw new Refusal(`${model.name} belum dihasilkan`, `jalankan dulu: tmfgen solution generate ${app}`);
  }
  const lock = readLock(path.dirname(out), model.name);
  const now = lockOf(model);
  if (!lock || ['components', 'entry', 'services'].some((k) => JSON.stringify(lock[k]) !== JSON.stringify(now[k]))) {
    throw new Refusal('solution.yaml berubah sejak generate terakhir', `jalankan dulu: tmfgen solution generate ${app}`);
  }
}

/** Steps of a migration that somebody has to write: run waits for them (3.10). */
function manualSteps(out) {
  const dir = path.join(out, 'backend', 'migrations');
  const found = [];
  for (const f of fs.existsSync(dir) ? sources(dir, new Set()) : []) {
    if (!f.endsWith('.up.sql')) continue;
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (/^\s*--\s*MANUAL:/.test(line)) found.push(`${path.relative(out, f).split(path.sep).join('/')}:${i + 1}  ${line.trim().replace(/^--\s*/, '')}`);
    });
  }
  if (found.length) {
    throw new Refusal(`migrasinya masih berisi langkah yang harus ditulis sendiri:\n${found.map((f) => `    ${f}`).join('\n')}`,
      'tulis perubahannya di file itu, lalu hapus baris -- MANUAL-nya');
  }
}

/** Enough memory for the processes; TMFGEN_FREE_MEMORY_MB says how much there is instead, for tests. */
function enoughMemory(procs) {
  const told = Number(process.env.TMFGEN_FREE_MEMORY_MB);
  const free = told > 0 ? told : Math.floor(os.freemem() / 2 ** 20);
  const need = PER_PROCESS * procs.length + SPARE;
  if (free >= need) return;
  throw new Refusal(`memori bebas ${free} MB, padahal ${procs.length} proses butuh sekitar ${need} MB (${PER_PROCESS} MB per proses, dan ${SPARE} MB untuk yang lain)`,
    procs.length > 1
      ? 'tutup program lain, atau jalankan lebih sedikit proses: topology single di solution.yaml menjalankan semuanya dalam satu proses, dan --split hanya memisahkan component yang disebut'
      : 'tutup program lain dulu');
}

/** RabbitMQ answers, or the person is told that events wait until it does (5). */
async function rabbitAnswers(url) {
  let host = '127.0.0.1';
  let port = 5672;
  try {
    const u = new URL(url);
    host = u.hostname || host;
    port = Number(u.port) || port;
  } catch { /* the program says what is wrong with it */ }
  const up = await new Promise((resolve) => {
    const socket = net.connect({ port, host }, () => { socket.destroy(); resolve(true); });
    socket.setTimeout(1500, () => { socket.destroy(); resolve(false); });
    socket.on('error', () => resolve(false));
  });
  if (!up) console.log(`  peringatan: RabbitMQ di ${host}:${port} belum menjawab. Service tetap berjalan, dan kejadian menunggu sampai ia ada (deploy/infra/)`);
}

/** An older service whose data a component goes on with, still running: both would write into it. */
async function oldOnesAnswer(model) {
  for (const c of model.components) {
    const port = c.adopt && fs.existsSync(c.adopt) ? oldService(c.adopt)?.port : 0;
    if (!port || !await answers(`http://127.0.0.1:${port}/ready`)) continue;
    console.log(`  peringatan: service lama ${path.basename(c.adopt)} masih menjawab di port ${port}, dan ${c.title} memakai datanya. Hentikan bila databasenya sama: yang diubah di sana tidak melewati hak dan alur aplikasi ini`);
  }
}

/** Ends a process at once, with whatever it started itself (on Windows nothing else does that). */
function end(child) {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else child.kill('SIGKILL');
}

/** One run: what it started, what it was asked, and how it ends. */
class Session {
  constructor(dir, mask) {
    Object.assign(this, { dir, mask, children: [], asked: null, current: null, wake: null, ended: false });
    this.stateFile = path.join(dir, 'state.json');
    this.stopFile = path.join(dir, 'stop');
    this.signals = {};
  }

  /** run is here from now on; a run that ended without cleaning up left nothing that counts. */
  claim(state) {
    fs.mkdirSync(path.join(this.dir, 'logs'), { recursive: true });
    const was = stateOf(this.dir);
    if (was && !was.fresh) fs.rmSync(this.stateFile, { force: true });
    fs.rmSync(this.stopFile, { force: true });
    this.state = state;
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify(state, null, 2), { flag: 'wx' });
    } catch (err) {
      if (err.code === 'EEXIST') throw new Refusal(`${state.app} sudah berjalan`, `hentikan dulu: tmfgen solution stop ${state.asked}`);
      throw err;
    }
    let ticks = 0;
    this.timer = setInterval(() => {
      if (fs.existsSync(this.stopFile)) this.ask('stop');
      ticks += 1;
      if (ticks % (BEAT / 500) === 0) fs.utimes(this.stateFile, new Date(), new Date(), () => {});
    }, 500);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
      this.signals[signal] = () => {
        if (this.asked) this.force(); // a second Ctrl+C does not wait
        this.ask('Ctrl+C');
      };
      process.on(signal, this.signals[signal]);
    }
  }

  ask(why) {
    if (this.asked) return;
    this.asked = why;
    if (this.current) end(this.current);
    this.wake?.();
  }

  save() {
    this.state.processes = this.children.map(({ p, child, log }) => ({ name: p.name, role: p.role, pid: child.pid, port: p.port, components: p.components, log }));
    fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2));
  }

  /** A command that ends by itself; what it said, masked. */
  once(command, args, options) {
    return new Promise((resolve) => {
      let output = '';
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...options });
      this.current = child;
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { output += d; });
      child.on('error', (err) => { output += err.message; });
      child.on('close', (code) => {
        this.current = null;
        resolve({ code: code ?? 1, output: this.mask(output) });
      });
    });
  }

  /** Starts a process and waits until it is ready; false when it is not. */
  async start(p, program, env, at) {
    const log = path.join(this.dir, 'logs', `${p.name}.log`);
    const fd = fs.openSync(log, 'w');
    let child;
    try {
      child = spawn(program, p.args, { cwd: path.dirname(this.dir), env, stdio: ['pipe', fd, fd], windowsHide: true });
    } finally {
      fs.closeSync(fd);
    }
    child.stdin.on('error', () => {}); // it may be gone already when its input is closed
    const entry = { p, child, log, exited: null };
    this.children.push(entry);
    child.on('exit', (code) => {
      entry.exited = code ?? 1;
      if (this.asked || this.ended || !entry.ready) return;
      console.log(`\n  ${p.name} berhenti sendiri (kode ${entry.exited}); yang lain tetap berjalan. Lognya di ${rel(log)}:`);
      console.log(indent(this.mask(tail(fs.readFileSync(log, 'utf8'), 15))));
      if (this.children.every((c) => c.exited !== null)) this.ask('all gone');
    });
    child.on('error', (err) => { entry.exited = 1; entry.error = err.message; });
    this.save();
    for (const deadline = Date.now() + READY_WITHIN; Date.now() < deadline;) {
      if (entry.exited !== null || this.asked) break;
      if (await answers(`${at}/ready`)) {
        entry.ready = true;
        return true;
      }
      await sleep(250);
    }
    if (!this.asked) {
      const why = entry.exited !== null ? `berhenti dengan kode ${entry.exited}` : `belum siap sesudah ${READY_WITHIN / 1000} detik`;
      this.failure = `${p.name} ${why}. Lognya di ${rel(log)}:\n${indent(this.mask(tail(entry.error ?? fs.readFileSync(log, 'utf8'))))}`;
    }
    return false;
  }

  /** Until run is asked to stop, or every process has stopped by itself. */
  until() {
    if (this.asked) return Promise.resolve();
    return new Promise((resolve) => { this.wake = resolve; });
  }

  /** Every process stops: its input is closed, so it ends as it does when run is gone; what does not is ended. */
  async stopAll() {
    this.ended = true;
    const alive = () => this.children.filter((c) => c.exited === null && c.child.exitCode === null);
    for (const { child } of [...alive()].reverse()) child.stdin.destroy();
    for (const deadline = Date.now() + 25000; alive().length && Date.now() < deadline;) await sleep(100);
    this.force();
    for (const deadline = Date.now() + 5000; alive().length && Date.now() < deadline;) await sleep(100);
  }

  /** Ends what is left. */
  force() {
    for (const { child } of this.children) end(child);
  }

  release() {
    clearInterval(this.timer);
    for (const [signal, handler] of Object.entries(this.signals)) process.off(signal, handler);
    fs.rmSync(this.stateFile, { force: true });
    fs.rmSync(this.stopFile, { force: true });
  }
}

/**
 * Puts a new program where the old one was. Windows does not write over a program that still runs, nor for a while
 * over one that something else holds, such as a virus scanner; but it lets it go aside, so the old one is removed as
 * soon as nobody has it any more.
 */
export function inPlace(fresh, program) {
  const dir = path.dirname(program);
  const aside = `${path.basename(program)}.old-`;
  if (fs.existsSync(program)) fs.renameSync(program, path.join(dir, `${aside}${Date.now()}`));
  fs.renameSync(fresh, program);
  for (const f of fs.readdirSync(dir)) {
    if (!f.startsWith(aside)) continue;
    try {
      fs.rmSync(path.join(dir, f), { force: true });
    } catch { /* the next time */ }
  }
}

/** The program, compiled when its source changed since the last time. */
async function compiled(model, out, session) {
  const backend = path.join(out, 'backend');
  const program = path.join(session.dir, exe(model.name));
  const go = spawnSync('go', ['env', 'GOVERSION'], { encoding: 'utf8', windowsHide: true });
  if (go.error) throw new Refusal('Go tidak terpasang, padahal backend harus dikompilasi', 'pasang Go 1.26 atau yang lebih baru dari https://go.dev/dl');
  const hash = crypto.createHash('sha256').update(go.stdout.trim());
  for (const f of sources(backend)) hash.update(path.relative(backend, f)).update('\0').update(fs.readFileSync(f));
  const sum = hash.digest('hex');
  const record = path.join(session.dir, 'build.json');
  const was = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')) : null;
  if (fs.existsSync(program) && was?.source === sum) return program;
  console.log('  mengompilasi backend: sekali, dan sesudah itu hanya bila kodenya berubah');
  const fresh = path.join(session.dir, exe(`${model.name}.new`));
  const built = await session.once('go', ['build', '-trimpath', '-buildvcs=false', '-o', fresh, `./cmd/${model.name}`], {
    cwd: backend, env: { ...process.env, GOTOOLCHAIN: 'local', GOFLAGS: process.env.GOFLAGS || '-p=2', GOMEMLIMIT: '700MiB' },
  });
  if (session.asked) return null;
  if (built.code !== 0) throw new Refusal(`backend gagal dikompilasi:\n${indent(tail(built.output, 40))}`);
  inPlace(fresh, program);
  fs.writeFileSync(record, `${JSON.stringify({ source: sum, at: new Date().toISOString() }, null, 2)}\n`);
  return program;
}

/** The migrations of one database; it is made first when it is not there and that is asked for. */
async function migrated(session, program, env, { app, create }) {
  const name = decodeURIComponent(new URL(env.DATABASE_URL).pathname.slice(1));
  const r = await session.once(program, ['migrate', 'up'], { env, cwd: path.dirname(session.dir) });
  if (session.asked) return;
  if (r.code === 0) {
    console.log(`  database ${name}:`);
    console.log(indent(r.output.trim()));
    return;
  }
  if (!/SQLSTATE 3D000/.test(r.output)) throw new Refusal(`migrasi database ${name} gagal:\n${indent(tail(r.output))}`);
  if (!create) throw new Refusal(`database ${name} belum ada`, `buat dengan: tmfgen solution run ${app} --create-database   (atau di psql: CREATE DATABASE "${name}";)`);
  const made = await session.once(program, ['database', 'create'], { env, cwd: path.dirname(session.dir) });
  if (made.code !== 0) throw new Refusal(`database ${name} tidak bisa dibuat:\n${indent(tail(made.output))}`);
  console.log(`  database ${name} dibuat`);
  await migrated(session, program, env, { app, create: false });
}

/**
 * Runs an application until Ctrl+C or `stop`.
 *
 * @param {object} model
 * @param {{ results: string, app: string, split?: string[], broker?: string, seed?: boolean | 'people', createDatabase?: boolean, portal?: boolean }} options
 *   seed: the examples, or of those only the people who can sign in;
 *   app: what the person called it, for the commands run suggests; portal: false = without it, though there is one
 * @returns {Promise<number>} the exit code: 0 when it was asked to stop, 1 when every process stopped by itself
 */
export async function runSolution(model, { results, app, split = [], broker: wanted, seed = false, createDatabase = false, portal = true }) {
  const out = path.join(results, model.name);
  const dir = path.join(out, RUN);
  if (stateOf(dir)?.fresh) throw new Refusal(`${model.name} sudah berjalan`, `hentikan dulu: tmfgen solution stop ${app}`);
  generatedFor(model, out, app);
  const databases = [...new Set(model.services.map((s) => s.database))];
  if (![true, false, 'people'].includes(seed)) throw Object.assign(new Refusal(`--seed ${seed} tidak dikenal`, 'yang ada --seed (semua contoh) dan --seed people (hanya orang yang bisa masuk)'), { code: 2 });
  if (seed === 'people' && !model.identity.login) throw Object.assign(new Refusal('--seed people: aplikasi ini tidak punya component tempat orang masuk'), { code: 2 });
  if (wanted !== undefined && wanted !== 'none') throw Object.assign(new Refusal(`--broker ${wanted} tidak dikenal`, 'yang ada hanya --broker none: kejadian diteruskan lewat database'), { code: 2 });
  if (wanted === 'none' && databases.length > 1) {
    throw Object.assign(new Refusal('--broker none hanya bisa bila semua service memakai satu database', 'tulis topology.database: shared, atau jalankan RabbitMQ (deploy/infra/)'), { code: 2 });
  }
  const broker = wanted ?? model.broker;
  const procs = processesOf(model, { split, steps: ordered(STEPS), files: keepingFiles(model, out) });
  const env = solutionEnv(out, model);
  if (env.problems.length) {
    const [first, ...more] = env.problems;
    throw new Refusal([first.what, ...more.map((p) => `${p.what}\n    Perbaikan: ${p.fix}`)].join('\n'), first.fix);
  }
  manualSteps(out);
  if (broker === 'rabbitmq' && !env.values.RABBITMQ_URL) {
    throw new Refusal(`${model.name} meneruskan kejadian lewat RabbitMQ, dan RABBITMQ_URL di .env kosong`, `isi RABBITMQ_URL (deploy/infra/), atau jalankan dengan --broker none${databases.length > 1 ? ' sesudah topology.database: shared' : ''}`);
  }
  // the application's own examples go in through its API, and take the place of those of its specs
  const examples = seed === true && model.identity.login ? await plannedExamples(model, out) : null;
  enoughMemory(procs);
  const listen = env.values.HOST ?? '127.0.0.1';
  const near = nearOf(listen);
  const metrics = Number(env.values.METRICS_PORT) > 0 && env.values.METRICS_ENABLED === 'true' ? Number(env.values.METRICS_PORT) : 0;
  const services = procs.filter((p) => p.role === 'service');
  const ports = [...procs.map((p) => [p.port, p.name]), ...(metrics ? services.map((p, i) => [metrics + i, `${p.name}, /metrics`]) : [])];
  for (const [port, name] of ports) {
    const why = await taken(port, listen);
    if (why) throw new Refusal(`port ${port} (${name}) ${why}`, 'hentikan program itu, atau ganti port di solution.yaml lalu generate lagi');
  }

  const { values } = env;
  const resolved = (file) => (file && file !== 'none' ? path.resolve(out, file) : file);
  const forDatabase = (database) => ({
    DATABASE_URL: databaseURL(values, 'DATABASE_URL', database, databases.length > 1),
    ...(values.MIGRATE_DATABASE_URL ? { MIGRATE_DATABASE_URL: databaseURL(values, 'MIGRATE_DATABASE_URL', database, databases.length > 1) } : {}),
  });
  /** What a database is called where it is: with one database, that is what DATABASE_URL names. */
  const named = (database) => decodeURIComponent(new URL(forDatabase(database).DATABASE_URL).pathname.slice(1));
  // one folder of files for each database (K10)
  const filesOf = (database) => (values.FILES_DIR ? (databases.length > 1 ? path.join(resolved(values.FILES_DIR), database) : resolved(values.FILES_DIR)) : localFiles(database));

  const several = procs.length > 1;
  console.log(`${model.title} (${model.name}): ${several ? `${procs.length} proses` : 'satu proses'}, database ${databases.map(named).join(', ')}`);
  for (const w of env.warnings) console.log(`  peringatan: ${w}`);
  if (env.made.includes('ENTRY_SECRET')) console.log('  ENTRY_SECRET kosong di .env: run membuat yang baru untuk sekali jalan ini');
  if (broker === 'rabbitmq') await rabbitAnswers(values.RABBITMQ_URL);
  await oldOnesAnswer(model);

  const session = new Session(dir, env.mask);
  session.claim({ app: model.name, asked: app, pid: process.pid, since: new Date().toISOString(), processes: [] });
  try {
    const given = {
      out, steps: ordered(STEPS), lock: readLock(results, model.name), capabilities: {}, results: {},
      work: dir, app, once: (command, args, options) => session.once(command, args, options), asked: () => session.asked,
    };
    for (const step of given.steps) {
      if (step.start && !session.asked && (portal || step.name !== 'portal')) await step.start(model, given);
    }
    const program = session.asked ? null : await compiled(model, out, session);
    // only what is here counts: a DATABASE_URL of the shell is not that of the application
    const base = { ...process.env };
    for (const name of settingNames(path.join(out, 'backend'))) delete base[name];
    for (const database of databases) {
      if (session.asked) break;
      const components = procs.filter((p) => p.database === database).flatMap((p) => p.components);
      const oneShot = {
        ...base, ...values, ...forDatabase(database), COMPONENTS: components.join(','), SERVICE_NAME: `${model.name}-run`, AUTH_MODE: 'entry',
        BROKER: broker, RUN_WITH_PARENT: 'false', LOG_FORMAT: 'text', ...(values.RBAC_FILE ? { RBAC_FILE: resolved(values.RBAC_FILE) } : {}),
      };
      for (const key of ['PEERS', 'PORT']) delete oneShot[key];
      await migrated(session, program, oneShot, { app, create: createDatabase });
      const seeded = components.filter((c) => (seed === 'people' ? c === model.identity.login : !examples || model.components.find((x) => x.id === c).kind !== 'spec'));
      if (seed && seeded.length && !session.asked) {
        const r = await session.once(program, ['seed'], { env: { ...oneShot, COMPONENTS: seeded.join(','), FILES_DIR: filesOf(database) }, cwd: out });
        if (r.code !== 0) throw new Refusal(`contoh tidak bisa dimasukkan ke database ${named(database)}:\n${indent(tail(r.output))}`);
        console.log(`  ${seed === 'people' ? 'orang contoh' : 'contoh'} dimasukkan ke database ${named(database)}`);
        if (model.identity.login && components.includes(model.identity.login) && !values.SEED_PASSWORD) {
          console.log('  peringatan: SEED_PASSWORD kosong di .env, jadi orang contoh belum bisa masuk. Isi, lalu jalankan lagi dengan --seed');
        }
      }
    }
    /**
     * What a process starts with: the settings of deploy/local/, then .env, then what only this process can have.
     * The secrets are those of .env; the database is that of the process.
     */
    const settingsFor = (p) => {
      const own = settingsOf(model, procs, p, 'local', { broker, listen });
      const pick = (mine) => Object.fromEntries(Object.entries(own).filter(([k]) => OWN.includes(k) === mine));
      const s = { ...base, ...pick(false), ...values, ...pick(true), RUN_WITH_PARENT: 'true', ...(p.database ? forDatabase(p.database) : {}) };
      if (!p.database) for (const key of ['DATABASE_URL', 'MIGRATE_DATABASE_URL']) delete s[key]; // it keeps nothing
      if (values.RBAC_FILE) s.RBAC_FILE = resolved(values.RBAC_FILE);
      if (p.files) s.FILES_DIR = filesOf(p.database);
      if (values.PORTAL_DIR) s.PORTAL_DIR = resolved(values.PORTAL_DIR);
      else if (!portal) delete s.PORTAL_DIR;
      if (metrics && p.role === 'service') s.METRICS_PORT = String(metrics + services.indexOf(p));
      return s;
    };
    const wide = Math.max(...procs.map((q) => q.name.length)) + 2;
    for (const p of procs) {
      if (session.asked) break;
      const at = `http://${near}:${p.port}`;
      if (!(await session.start(p, program, settingsFor(p), at))) {
        if (session.failure) throw new Refusal(session.failure);
        break;
      }
      const how = { password: '; orang masuk di sini', jwt: '; orang masuk lewat gateway' }[p.auth] ?? '';
      console.log(`  siap  ${p.name.padEnd(wide)}${at}  ${describe(model, p, 'id')}${how}`);
    }
    if (examples && !session.asked) {
      if (values.OIDC_ISSUER || !values.SEED_PASSWORD) console.log(`  peringatan: contoh data tidak dimasukkan. Yang memasukkannya ${examples.as}, dengan SEED_PASSWORD di .env${values.OIDC_ISSUER ? ', dan orang masuk lewat OIDC_ISSUER' : '; isi, lalu jalankan lagi dengan --seed'}`);
      else for (const line of await putExamples(`http://${near}:${model.entry.port}`, examples, values.SEED_PASSWORD, { asked: () => session.asked })) console.log(env.mask(line));
    }
    if (!session.asked) {
      console.log(`\nBuka http://${near}:${model.entry.port}. Log tiap proses: ${rel(path.join(dir, 'logs'))}/`);
      console.log(`Ctrl+C menghentikan semuanya; dari terminal lain: tmfgen solution stop ${app}`);
      await session.until();
    }
    const why = session.asked;
    await session.stopAll();
    if (why === 'all gone') {
      console.log('\nSemua proses berhenti sendiri.');
      return 1;
    }
    console.log(`\nBerhenti (${why === 'stop' ? 'diminta tmfgen solution stop' : why}).`);
    return 0;
  } catch (err) {
    await session.stopAll();
    throw err;
  } finally {
    session.release();
  }
}

/** The name of a solution, without checking anything else: stop has to work while solution.yaml is being changed. */
function nameIn(file) {
  const text = fs.readFileSync(file, 'utf8');
  try {
    const { name } = yaml.load(text) ?? {};
    if (typeof name === 'string') return name;
  } catch { /* the line says it */ }
  const m = /^name:\s*([a-z][a-z0-9-]*)\s*$/m.exec(text);
  if (!m) throw Object.assign(new Refusal(`${rel(file)} tidak menyebut name`, 'tulis name: <nama aplikasi>'), { code: 2 });
  return m[1];
}

/**
 * Stops what `run` started, from another terminal: it writes .run/stop, and waits until run has stopped everything.
 *
 * @returns {Promise<number>} the exit code
 */
export async function stopSolution(file, { results, app }) {
  const name = nameIn(file);
  const dir = path.join(results, name, RUN);
  let found = stateOf(dir);
  if (!found) {
    console.log(`Tidak ada yang dijalankan run untuk ${name}.`);
    return 0;
  }
  const names = (found.state.processes ?? []).map((p) => p.name);
  if (found.fresh) fs.writeFileSync(path.join(dir, 'stop'), `${JSON.stringify({ by: process.pid, at: new Date().toISOString() })}\n`);
  for (const deadline = Date.now() + 60000; found?.fresh && Date.now() < deadline; found = stateOf(dir)) await sleep(250);
  if (!found) {
    console.log(names.length ? `Berhenti: ${names.join(', ')}.` : `run untuk ${name} berhenti.`);
    return 0;
  }
  if (found.fresh) throw new Refusal(`run untuk ${name} belum berhenti sesudah 60 detik`, `lihat terminal tempat run berjalan (tmfgen solution run ${app}), lalu tekan Ctrl+C di sana`);
  // run ended without cleaning up; its processes stopped by themselves, because they wait for it
  const still = [];
  for (const p of found.state.processes ?? []) if (await answers(`http://127.0.0.1:${p.port}/ready`)) still.push(`${p.name} (port ${p.port})`);
  fs.rmSync(path.join(dir, 'state.json'), { force: true });
  fs.rmSync(path.join(dir, 'stop'), { force: true });
  if (still.length) {
    console.log(`run untuk ${name} sudah tidak ada, tetapi ini masih menjawab: ${still.join(', ')}. Program lain memakai port itu, atau prosesnya belum selesai berhenti.`);
    return 1;
  }
  console.log(`run untuk ${name} sudah tidak berjalan (ditutup paksa?), dan prosesnya sudah berhenti sendiri.`);
  return 0;
}
