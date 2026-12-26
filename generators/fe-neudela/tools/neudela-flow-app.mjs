#!/usr/bin/env node
/**
 * An app to look at the flow part in (template/parts/flow): the inspection app of the tests with the part copied
 * into it, one more entry in its menu, and the flows of the contract behind the mock API. Whatever a portal would
 * give the part (src/portal) is a small stand-in here. The app is made in a temporary folder and removed again.
 *
 *   node generators/fe-neudela/tools/neudela-flow-app.mjs --serve [--port 4930] [--lang en]   look at it: sign in as ana, trial-password.
 *                                                                                      What is changed in the part is there at once.
 *   node generators/fe-neudela/tools/neudela-flow-app.mjs --typecheck                          does it compile?
 *   node generators/fe-neudela/tools/neudela-flow-app.mjs --build                              …and how large is the part?
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { CLI, GENERATORS, NEUDELA_LAB as LAB } from '../../shared/paths.mjs';
import { PART } from './neudela-flow-runtime.mjs';
import { CATALOG, RECORDS, RUNS, SEEDS } from './neudela-flow-samples.mjs';

const WINDOWS = process.platform === 'win32';
const DOMAIN = path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', 'inspection.domain.yaml');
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

const change = (file, pairs) => {
  let text = fs.readFileSync(file, 'utf8');
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${path.basename(file)} no longer says once: ${from.trim().split('\n')[0]}`);
    text = text.replace(from, () => to);
  }
  fs.writeFileSync(file, text);
};
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

/** The app in a folder of its own. → { dir, remove } */
export async function makeApp({ lang = 'id', seeds = SEEDS } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-app-'));
  const spec = path.join(tmp, 'app.yaml');
  for (const argv of [['fe-spec', '--domain', DOMAIN, '--out', spec], ['fe-gen', 'scaffold', '--spec', spec, '--out', path.join(tmp, 'app'), '--port', '4930']]) {
    const r = await node([CLI, ...argv], { cwd: GENERATORS });
    if (r.status !== 0) throw new Error(`tmfgen ${argv.slice(0, 2).join(' ')} failed:\n${r.out}`);
  }
  const dir = path.join(tmp, 'app', fs.readdirSync(path.join(tmp, 'app'))[0]);
  fs.cpSync(PART, dir, { recursive: true });
  const at = (rel) => path.join(dir, ...rel.split('/'));

  // before the screens are there: something to compile
  if (!fs.existsSync(at('src/flow/index.tsx'))) write(at('src/flow/index.tsx'), 'export default function FlowPage() { return null; }\n');
  if (!fs.existsSync(at('src/flow/run.tsx'))) write(at('src/flow/run.tsx'), "import type { Run, RunStep } from './types';\n\nexport function RunPicture(_: Readonly<{ run: Run; picked?: string; onPick?: (step: string) => void; say?: (step: RunStep) => string | undefined }>) { return null; }\n");

  // what a portal would say about itself
  write(at('src/portal/components.ts'), "export const FLOW: string | null = 'flow';\nexport const CURRENCY = 'IDR';\nexport const TIME_ZONE = 'Asia/Jakarta';\n");
  write(at('src/portal/service.ts'), "/** Every address begins with that of the app itself here (src/app/env.ts). */\nexport const apiAt = (component: string): string => `/of/${component}`;\n");
  write(at('src/exposes/Flow.tsx'), "import { createProtectedPage } from '../federation/createProtectedPage';\n\nexport default createProtectedPage(() => import('../flow'), { pageName: 'Flow' });\n");
  write(at('src/exposes/RunSamples.tsx'), "import { createProtectedPage } from '../federation/createProtectedPage';\n\nexport default createProtectedPage(() => import('../samples/RunSamples'), { pageName: 'RunSamples' });\n");
  write(at('src/samples/runs.json'), JSON.stringify(RUNS));
  write(at('src/samples/RunSamples.tsx'), RUN_PAGE);
  change(at('src/app/shell.tsx'), [
    ['export const NAV_ITEMS: NavItem[] = [\n', "import { Activity, Workflow } from 'lucide-react';\nimport Flow from '../exposes/Flow';\nimport RunSamples from '../exposes/RunSamples';\n\nexport const NAV_ITEMS: NavItem[] = [\n"],
    ["  { path: '/person',", `  { path: '/flow', label: '${lang === 'en' ? 'Flows' : 'Alur'}', icon: <Workflow size={18} />, page: Flow },\n  { path: '/run-picture', label: '${lang === 'en' ? 'Processes' : 'Proses'}', icon: <Activity size={18} />, page: RunSamples },\n  { path: '/person',`],
  ]);
  if (lang === 'en') change(at('src/app/env.ts'), [["export const LANG: 'en' | 'id' = 'id';", "export const LANG: 'en' | 'id' = 'en';"]]);

  const [, base] = /TMF_BASE = '([^']+)'/.exec(fs.readFileSync(at('src/app/env.ts'), 'utf8'));
  write(at('mock/flows.ts'), `import type { FlowSeed } from './flow.ts';\nimport type { Catalog } from '../src/flow/types.ts';\n\nexport const CATALOG = ${JSON.stringify(CATALOG)} as unknown as Catalog;\nexport const FLOWS = ${JSON.stringify(seeds)} as unknown as FlowSeed[];\nexport const RECORDS: Record<string, any[]> = ${JSON.stringify(RECORDS)};\n`);
  write(at('mock/records.ts'), RECORDS_MOCK);
  change(at('vite.config.ts'), [
    ["import { mockApi } from './mock/mockApi.ts';\n", "import { flowMock } from './mock/flow.ts';\nimport { CATALOG, FLOWS, RECORDS } from './mock/flows.ts';\nimport { mockApi } from './mock/mockApi.ts';\nimport { recordsMock } from './mock/records.ts';\n"],
    ['...(useMock ? [mockApi(MOCK)] : []),', `...(useMock ? [flowMock({ basePath: '${base}/of/flow', access: '${base}/access', catalog: CATALOG, flows: FLOWS }), recordsMock('${base}/of', RECORDS), mockApi(MOCK)] : []),`],
  ]);

  const own = at('node_modules');
  fs.mkdirSync(own);
  const shared = path.join(LAB, 'node_modules');
  if (!fs.existsSync(shared)) throw new Error('npm ci in results/fe-neudela/neudela-lab first');
  for (const e of fs.readdirSync(shared, { withFileTypes: true })) {
    if (e.isDirectory() && (e.name === '.bin' || !e.name.startsWith('.'))) fs.symlinkSync(path.join(shared, e.name), path.join(own, e.name), 'junction');
  }
  /** The links go first: a recursive delete must never walk into the lab's packages. */
  const remove = () => {
    for (const e of fs.readdirSync(own, { withFileTypes: true })) if (e.isSymbolicLink()) fs.rmdirSync(path.join(own, e.name));
    if (fs.readdirSync(own, { withFileTypes: true }).some((e) => e.isSymbolicLink())) { console.log(`WARN  could not unlink all packages — left ${tmp} in place`); return; }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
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

/** Lists of records of other parts of the app: only read, as somebody would who tries a flow. */
const RECORDS_MOCK = `import type { Plugin } from 'vite';

export function recordsMock(base: string, records: Record<string, any[]>): Plugin {
  return {
    name: 'flow-app:records',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const { pathname, searchParams } = new URL(req.url ?? '/', 'http://mock.local');
        const all = pathname.startsWith(\`\${base}/\`) ? records[pathname.slice(base.length + 1).replace('/', '.')] : undefined;
        if (!all) return next();
        if (req.method !== 'GET') { res.writeHead(405, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ message: 'only read here' })); }
        const words = /'([^']*)'|\\/([^/]+)\\//.exec(searchParams.get('filter') ?? '');
        const wanted = (words?.[1] ?? words?.[2] ?? '').toLowerCase();
        const found = all.filter((r) => JSON.stringify(r).toLowerCase().includes(wanted));
        const [offset, limit] = [Number(searchParams.get('offset') ?? 0), Number(searchParams.get('limit') ?? 20)];
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Total-Count': String(found.length) });
        return res.end(JSON.stringify(found.slice(offset, offset + limit)));
      });
    },
  };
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
  const vite = spawn(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), '--mode', 'mock', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
    console.log(`${base}/flow   sign in as ana, trial-password   (${app.dir})`);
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
