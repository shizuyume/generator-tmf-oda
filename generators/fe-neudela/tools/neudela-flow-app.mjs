#!/usr/bin/env node
/**
 * An app to look at the flow part in (template/parts/flow): the portal of the application Penjualan as it is generated,
 * on its mock API, with the flows of the contract instead of its own, and one more entry in its menu for processes on
 * their pictures. The app is made in generators/.work and removed again.
 *
 *   node generators/fe-neudela/tools/neudela-flow-app.mjs --serve [--port 4930] [--lang en]   look at it: sign in as dewi, with any password.
 *                                                                                      What is changed in the part is there at once.
 *   node generators/fe-neudela/tools/neudela-flow-app.mjs --typecheck                          does it compile?
 *   node generators/fe-neudela/tools/neudela-flow-app.mjs --build                              …and how large is the part?
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import url from 'node:url';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { NEUDELA_LAB as LAB } from '../../shared/paths.mjs';
import { PART } from './neudela-flow-runtime.mjs';
import { CATALOG, RUNS, SEEDS } from './neudela-flow-samples.mjs';
import { portalOf, workDir, writePortal } from './portalKit.mjs';

const WINDOWS = process.platform === 'win32';
/** The largest the part may be, sent compressed: whoever never opens it never loads it. */
export const MOST_KB = 70;

export function run(command, argv, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, argv, { windowsHide: true, ...options });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => resolve({ status: 1, out: `${out}${e.message}` }));
    child.on('close', (status) => resolve({ status, out }));
  });
}
const node = (argv, options) => run(process.execPath, argv, options);

/** Who may do everything there. */
export const LOGIN = 'dewi';

/** The app in a folder of its own. → { dir, remove } */
export async function makeApp({ lang = 'id', seeds = SEEDS } = {}) {
  if (!fs.existsSync(path.join(LAB, 'node_modules'))) throw new Error('npm ci in results/fe-neudela/neudela-lab first');
  const files = new Map(portalOf('penjualan').files);
  const change = (file, pairs) => {
    let text = files.get(file);
    for (const [from, to] of pairs) {
      if (text.split(from).length !== 2) throw new Error(`${file} no longer says once: ${from.trim().split('\n')[0]}`);
      text = text.replace(from, () => to);
    }
    files.set(file, text);
  };
  // the flows of the contract have parts this application does not have
  change('src/portal/components.ts', [["export const COMPONENTS: Record<string, Component> = {\n", "export const COMPONENTS: Record<string, Component> = {\n  procurement: { title: 'Pengadaan', basePath: '/api/procurement/v1', probe: '/' },\n  inspection: { title: 'Pemeriksaan', basePath: '/api/inspection/v1', probe: '/' },\n"]]);
  files.set('mock/flows.ts', `import type { FlowSeed } from './flow.ts';\nimport type { Catalog } from '../src/flow/types.ts';\n\nexport const FLOWS = {\n  basePath: '/api/flow/v1',\n  component: 'flow',\n  access: '/api/people/v1/access',\n  catalog: ${JSON.stringify(CATALOG)} as unknown as Catalog,\n  flows: ${JSON.stringify(seeds)} as unknown as FlowSeed[],\n};\n`);
  // before whoever answers for the people: a test may take rights on flows away with a cookie, and the page has to be told
  change('vite.config.ts', [[', flowMock({ ...FLOWS, runs: runs?.count })', ''], ['portalGuard(MOCK, runs!)', 'flowMock(FLOWS), portalGuard(MOCK, runs!)']]);

  files.set('src/samples/runs.json', JSON.stringify(RUNS));
  files.set('src/samples/RunSamples.tsx', RUN_PAGE);
  change('src/app/shell.tsx', [
    ["export const NAV_ITEMS: NavItem[] = [\n", "const RunSamples = createProtectedPage(() => import('../samples/RunSamples'), { pageName: 'RunSamples' });\n\nexport const NAV_ITEMS: NavItem[] = [\n"],
    ["  { path: '/flow',", "  { path: '/run-picture', label: 'Gambar proses', icon: <Activity size={18} />, page: RunSamples },\n  { path: '/flow',"],
  ]);
  if (lang === 'en') change('src/app/env.ts', [["export const LANG: 'en' | 'id' = 'id';", "export const LANG: 'en' | 'id' = 'en';"]]);

  const dir = writePortal(files, workDir(`flow-app-${process.pid}`));
  /** The link goes first: a recursive delete must never walk into the lab's packages. */
  const remove = () => {
    fs.unlinkSync(path.join(dir, 'node_modules'));
    // the server that was stopped may hold its folder a moment longer
    for (let i = 0; fs.existsSync(dir); i += 1) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {
        if (i === 50) { console.log(`WARN  left ${dir} in place: ${e.code}`); return; }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      }
    }
  };
  return { dir, remove };
}

/** `RunPicture` alone on a page, with one process after the other: the page of a process is made elsewhere. */
const RUN_PAGE = `import { useState } from 'react';
import { RunPicture } from '../flow/run';
import type { Run } from '../flow/types';
import RUNS from './runs.json';

export default function RunSamples() {
  const all = RUNS as unknown as Record<string, Run>;
  const [name, setName] = useState(new URLSearchParams(window.location.search).get('run') ?? Object.keys(all)[0]);
  const [step, setStep] = useState<string>();
  return (
    <div className="lab-page">
      <h1 className="lab-title">Proses</h1>
      <select aria-label="Proses" value={name} onChange={(e) => { setName(e.target.value); setStep(undefined); }}>{Object.keys(all).map((n) => <option key={n}>{n}</option>)}</select>
      <output data-picked>{step ?? ''}</output>
      <RunPicture key={name} run={all[name]} picked={step} onPick={setStep} />
    </div>
  );
}
`;

const canListen = (port) => new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => resolve(false));
  server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});
export async function freePort(from = 4930) {
  for (let port = from; port < from + 400; port += 1) if (await canListen(port)) return port;
  throw new Error(`no usable port from ${from}`);
}

/** The app with its mock API, only for this computer. → { base, stop } */
export async function serve(dir, port) {
  const vite = spawn(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), '--mode', 'mock'], { cwd: dir, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let said = '';
  vite.stdout.on('data', (d) => { said += d; });
  vite.stderr.on('data', (d) => { said += d; });
  const stop = () => { if (WINDOWS) spawnSync('taskkill', ['/pid', String(vite.pid), '/T', '/F']); else vite.kill('SIGTERM'); };
  const base = `http://127.0.0.1:${port}`;
  const end = Date.now() + 60_000;
  while (Date.now() < end && vite.exitCode === null) {
    if (await fetch(`${base}/`).then((r) => r.ok, () => false)) return { base, stop, said: () => said };
    await new Promise((r) => { setTimeout(r, 250); });
  }
  stop();
  throw new Error(`the app did not start:\n${said.slice(-2000)}`);
}

export async function typecheck(dir) {
  const tsc = path.join(dir, 'node_modules', 'typescript', 'bin', 'tsc');
  const all = await Promise.all(['tsconfig.json', 'tsconfig.node.json'].map((p) => node([tsc, '-p', p], { cwd: dir })));
  return all.flatMap((r) => (r.status === 0 ? [] : r.out.split('\n').filter((l) => /error TS/.test(l))));
}

/** What the browser loads for the flow part and nothing else, compressed. */
export function sizeOf(dir) {
  const assets = path.join(dir, 'dist', 'assets');
  const files = fs.readdirSync(assets).filter((f) => /^(flow|index|run|Flow)[-.]/i.test(f) && /\.(js|css)$/.test(f));
  const own = files.filter((f) => fs.readFileSync(path.join(assets, f), 'utf8').includes('fw-'));
  return own.map((f) => [f, zlib.gzipSync(fs.readFileSync(path.join(assets, f))).length / 1024]);
}

if (process.argv[1] && url.pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  const option = (name, usual) => (args.includes(name) ? args[args.indexOf(name) + 1] : usual);
  const app = await makeApp({ lang: option('--lang', 'id') });
  let status = 0;
  if (args.includes('--serve')) {
    const { base, stop } = await serve(app.dir, Number(option('--port', await freePort())));
    console.log(`${base}/flow   sign in as ${LOGIN}, with any password   (${app.dir})`);
    fs.watch(PART, { recursive: true }, (_, name) => {
      const from = name && path.join(PART, name);
      if (from && fs.existsSync(from) && fs.statSync(from).isFile()) fs.cpSync(from, path.join(app.dir, name));
    });
    const end = () => { stop(); app.remove(); process.exit(0); };
    process.on('SIGINT', end);
    process.on('SIGTERM', end);
    await new Promise(() => {});
  }
  if (args.includes('--typecheck') || args.includes('--build')) {
    const errors = await typecheck(app.dir);
    console.log(errors.length ? errors.slice(0, 60).join('\n') : 'PASS  the flow part compiles');
    if (errors.length) status = 1;
  }
  if (args.includes('--build') && status === 0) {
    const built = await node([path.join(app.dir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: app.dir });
    const sizes = built.status === 0 ? sizeOf(app.dir) : [];
    const all = sizes.reduce((a, [, kb]) => a + kb, 0);
    status = built.status !== 0 || all > MOST_KB ? 1 : 0;
    console.log(built.status !== 0 ? `FAIL  vite build\n${built.out.slice(-3000)}` : `${all > MOST_KB ? 'FAIL' : 'PASS'}  ${all.toFixed(1)} kB of ${MOST_KB} (${sizes.map(([f, kb]) => `${f} ${kb.toFixed(1)}`).join(', ')})`);
  }
  app.remove();
  process.exit(status);
}
