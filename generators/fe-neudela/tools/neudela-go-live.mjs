#!/usr/bin/env node
/**
 * The generated portal against the generated Go service and a real PostgreSQL.
 *
 *   node generators/fe-neudela/tools/neudela-go-live.mjs            test, then stop
 *   node generators/fe-neudela/tools/neudela-go-live.mjs --serve    service + portal, until Ctrl+C
 *   node generators/fe-neudela/tools/neudela-go-live.mjs --serve --lan
 *                                                              …and lets other devices in the same network open the
 *                                                              portal, for trying it on a phone
 *   node generators/fe-neudela/tools/neudela-go-live.mjs --sso      the built portal behind a stand-in for the
 *                                                              company's SSO gateway; the service checks its tokens
 *   node generators/fe-neudela/tools/neudela-go-live.mjs --checklist [--serve]
 *                                                              the checklist app instead, where people sign in
 *                                                              with a password. The test empties and fills the
 *                                                              database <name>_test, which has to exist; --serve
 *                                                              uses the one in .env as it is, and puts the examples
 *                                                              into an empty one
 *        --service <dir>   default results/be-go/product-catalog-service
 *        --app <dir>       default results/fe-neudela/product-catalog-portal
 *        --spec <yaml>     default specs/fe-neudela/tmf620.yaml
 *
 * The service does not read .env itself and this repo does not assume `make`, so this tool loads
 * <service>/.env, builds the binary (with the installed Go, no toolchain download), applies the migrations and
 * serves. The test sends what the frontend sends (neudela-be-probe.mjs) and then drives the portal
 * in a browser (neudela-{contract,rules,arrange,journey}-e2e.mjs). It only deletes records it
 * created itself.
 *
 * Values of .env are never printed: the password and the API key are masked in all output.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { RESULTS, SPECS, WORK } from '../../shared/paths.mjs';
import { AUDIENCE, ISSUER, startGateway } from './ssoGateway.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => (args.includes(name) ? path.resolve(args[args.indexOf(name) + 1]) : def);
const SERVE = args.includes('--serve');
const LAN = SERVE && args.includes('--lan');
const SSO = args.includes('--sso');
const CHECKLIST = args.includes('--checklist');
const SERVICE = opt('--service', path.join(RESULTS, 'be-go', CHECKLIST ? 'operational-checklist-service' : 'product-catalog-service'));
const APP = opt('--app', path.join(RESULTS, 'fe-neudela', CHECKLIST ? 'operational-checklist-portal' : 'product-catalog-portal'));
const SPEC = opt('--spec', path.join(SPECS, 'fe-neudela', 'tmf620.yaml'));

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

// ── .env ──

/** KEY=value lines: quotes, trailing ` # comments` and ${OTHER} references, as a shell reads them. */
function readEnv(file) {
  const env = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_]\w*)=(.*)$/.exec(line);
    if (!m) continue;
    const raw = m[2].trim();
    const quoted = /^(["'])(.*)\1\s*(?:#.*)?$/.exec(raw);
    const value = quoted ? quoted[2] : raw.replace(/(^|\s)#.*$/, '').trim();
    env[m[1]] = quoted?.[1] === "'" ? value : value.replace(/\$\{(\w+)\}/g, (_m, k) => env[k] ?? process.env[k] ?? '');
  }
  return env;
}

const envFile = path.join(SERVICE, '.env');
if (!fs.existsSync(envFile)) fail(`${envFile} does not exist — copy .env.example and fill it in`);
const env = readEnv(envFile);
const text = fs.readFileSync(envFile, 'utf8');
const needed = ['DB_USER', 'DB_PASSWORD', 'DB_NAME'].filter((k) => text.includes(`\${${k}}`));
const missing = [...needed, 'DATABASE_URL', ...((env.AUTH_MODE ?? 'apikey') === 'apikey' ? ['API_KEY'] : [])].filter((k) => !env[k]);
if (missing.length) fail(`${path.relative(process.cwd(), envFile)}: fill in ${missing.join(', ')}`);

/** What the test of the checklist app needs besides .env: a database of its own, files that are thrown away. */
const TESTING = CHECKLIST && !SERVE;
const trial = {};
if (TESTING) {
  const database = new URL(env.DATABASE_URL);
  if (!database.pathname.endsWith('_test')) database.pathname += '_test';
  Object.assign(trial, {
    DATABASE_URL: database.toString(), MIGRATE_DATABASE_URL: database.toString(), PORT: '3790', AUTH_MODE: 'password', BROKER: 'none', RATE_LIMIT_RPS: '0',
    SEED_PASSWORD: `trial-${crypto.randomBytes(9).toString('base64url')}`, SESSION_COOKIE_SECURE: 'false', LEFTOVER_INTERVAL: '1s', FILES_DIR: path.join(WORK, 'go-live', 'files'),
  });
  Object.assign(env, trial);
}

const secrets = [env.DB_PASSWORD, env.API_KEY, env.SEED_PASSWORD, /:\/\/[^:/]+:([^@]+)@/.exec(env.DATABASE_URL)?.[1]].filter((s) => s && s.length > 2);
const masked = (s) => secrets.reduce((out, secret) => out.split(secret).join('•••'), String(s));
env.HOST ??= '127.0.0.1'; // only this computer, so Windows Firewall does not ask; HOST in .env wins
const PORT = env.PORT || '3620';
const BASE = `http://localhost:${PORT}`;

// ── processes ──

const children = [];
const stopAll = () => {
  for (const c of children.splice(0)) {
    if (c.exitCode !== null) continue;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F']);
    else c.kill('SIGTERM');
  }
};
process.on('exit', stopAll);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

function run(label, command, argv, options) {
  const r = spawnSync(command, argv, { encoding: 'utf8', ...options });
  if (r.status !== 0) fail(`${label} failed\n${masked(`${r.stdout ?? ''}${r.stderr ?? r.error ?? ''}`).trim()}`);
  console.log(`ok    ${label}`);
  return r.stdout;
}

async function until(address, ms, child) {
  const end = Date.now() + ms;
  while (Date.now() < end && child.exitCode === null) {
    const up = await fetch(address).then((r) => r.ok, () => false);
    if (up) return true;
    await new Promise((r) => { setTimeout(r, 300); });
  }
  return false;
}

async function start(label, command, argv, options, address) {
  if (await fetch(address).then(() => true, () => false)) fail(`${label}: ${address} is already in use — stop that program first`);
  const child = spawn(command, argv, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  children.push(child);
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { log = `${log}${d}`.slice(-4000); });
  if (!(await until(address, 40000, child))) fail(`${label} did not start\n${masked(log).trim()}`);
  console.log(`ok    ${label}: ${new URL(address).origin}`);
  return Object.assign(() => masked(log), {
    stop: () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); }),
  });
}

/**
 * Runs one check and passes on what it says, line by line. Never with spawnSync: the service writes its
 * log to this process, and answers nobody any more once that is not read.
 */
const check = (script, ...argv) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(here, script), ...argv], { env: { ...process.env, ...(SSO ? { E2E_COOKIE: 'sso=budi' } : { BE_API_KEY: env.API_KEY ?? '' }) } });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.on('data', (d) => {
      const lines = `${rest}${d}`.split('\n');
      rest = lines.pop();
      if (lines.length) console.log(masked(lines.join('\n')));
    });
    stream.on('end', () => { if (rest) console.log(masked(rest)); });
  }
  child.on('close', resolve);
});

const GATEWAY = 4691;
const goEnv = {
  ...process.env,
  ...env,
  GOTOOLCHAIN: 'local',
  GOFLAGS: '-p=2',
  ...(SSO ? { AUTH_MODE: 'jwt', JWT_JWKS_URL: `http://localhost:${GATEWAY}/jwks`, JWT_ISSUER: ISSUER, JWT_AUDIENCE: AUDIENCE, RBAC_FILE: 'configs/rbac.example.yaml' } : {}),
};
const name = path.basename(SERVICE);
const binary = path.join(WORK, 'go-live', `${name}${process.platform === 'win32' ? '.exe' : ''}`);
fs.mkdirSync(path.dirname(binary), { recursive: true });
run('go build', 'go', ['build', '-o', binary, `./cmd/${name}`], { cwd: SERVICE, env: goEnv });
const command = (...argv) => run(argv.join(' '), binary, argv, { cwd: SERVICE, env: goEnv });
/** The examples of the domain and nothing else. */
const beginAnew = () => {
  command('migrate', 'down', '--all');
  fs.rmSync(trial.FILES_DIR, { recursive: true, force: true });
  command('migrate', 'up');
  command('seed');
};
if (TESTING) beginAnew();
else {
  // a database with nothing in it gets the examples of the checklist app, with the people who can sign in
  const empty = CHECKLIST && /^platform\s+version 0 /m.test(command('migrate', 'status'));
  command('migrate', 'up');
  if (empty) command('seed');
}
const dist = path.join(WORK, 'go-live', 'dist');
if (SSO) await startGateway({ port: GATEWAY, service: BASE, dist });
const serve = () => start('service', binary, ['serve'], { cwd: SERVICE, env: goEnv }, `${BASE}/ready`);
let serviceLog = await serve();
let failed = 0;

if (TESTING) {
  console.log('\n── the service, as its three kinds of user use it ──');
  if (await check('neudela-checklist-probe.mjs', BASE, env.SEED_PASSWORD) !== 0) failed += 1;
  await serviceLog.stop();
  beginAnew();
  serviceLog = await serve();
}

if (!fs.existsSync(path.join(APP, 'node_modules'))) fail(`run npm install in ${APP} first`);
const vite = path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js');

if (SSO) {
  // built with a key under both names it could be given: it must be nowhere in what the browser gets
  const canary = `canary-${process.pid}-key`;
  run('vite build', process.execPath, [vite, 'build', '--outDir', dist, '--emptyOutDir'], { cwd: APP, env: { ...process.env, API_KEY: canary, VITE_API_KEY: canary } });
  const leaks = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && fs.readFileSync(path.join(f.parentPath, f.name), 'utf8').includes(canary));
  console.log(leaks.length ? `FAIL  the key is in ${leaks.map((f) => f.name).join(', ')}` : 'PASS  no key in the built app');
  const code = await check('neudela-sso-e2e.mjs', `http://localhost:${GATEWAY}`, ...(args.includes('--shots') ? ['--shots', opt('--shots')] : []));
  if (code !== 0) console.log(`\nlast lines of the service log:\n${serviceLog().split('\n').slice(-8).join('\n')}`);
  process.exit(code || leaks.length ? 1 : 0);
}

const viteConfig = fs.readFileSync(path.join(APP, 'vite.config.ts'), 'utf8');
const appPort = SERVE ? /port: (\d+)/.exec(viteConfig)[1] : '4690';
const APP_URL = `http://localhost:${appPort}`;
await start('portal', process.execPath, [vite, '--port', appPort, '--strictPort', ...(LAN ? ['--host'] : [])], {
  cwd: APP,
  env: { ...process.env, API_PROXY_TARGET: BASE, API_KEY: env.API_KEY ?? '' },
}, `${APP_URL}/`);

if (SERVE) {
  console.log('\nThe portal now reads and writes your PostgreSQL. Ctrl+C stops both.');
  if (LAN) for (const { address, family, internal } of Object.values(os.networkInterfaces()).flat()) if (family === 'IPv4' && !internal) console.log(`On a phone in the same network: http://${address}:${appPort}/`);
  await new Promise(() => {});
}

// ── test ──

for (const [label, argv] of TESTING ? [['the portal in a browser: an officer, a supervisor and an administrator', ['neudela-checklist-e2e.mjs', APP_URL, env.SEED_PASSWORD]]] : [
  ['requests of the frontend, one by one', ['neudela-be-probe.mjs', SPEC, BASE, '--backend', 'go']],
  ['the portal in a browser: requests and answers', ['neudela-contract-e2e.mjs', APP_URL]],
  ['the portal in a browser: what a form accepts', ['neudela-rules-e2e.mjs', APP_URL]],
  ['the portal in a browser: the Overview, positions and controls', ['neudela-arrange-e2e.mjs', APP_URL]],
  ['the portal in a browser: addresses, unsaved forms, the keyboard', ['neudela-journey-e2e.mjs', APP_URL]],
]) {
  console.log(`\n── ${label} ──`);
  if (await check(...argv) !== 0) failed += 1;
}
if (failed) console.log(`\nlast lines of the service log:\n${serviceLog().split('\n').filter((l) => /level=(ERROR|WARN)/.test(l)).slice(-8).join('\n')}`);
console.log(failed ? `\n${failed} live check(s) failed` : '\nall live checks passed');
process.exit(failed ? 1 : 0);
