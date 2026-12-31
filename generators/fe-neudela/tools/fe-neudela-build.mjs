#!/usr/bin/env node
/**
 * neudela adapter runtime gate: generated apps build (tsc + vite), and the TMF736 one behaves
 * and looks exactly like results/fe-neudela/neudela-lab.
 *
 *   node fe-neudela/tools/fe-neudela-build.mjs                 build every case
 *   node fe-neudela/tools/fe-neudela-build.mjs --e2e           … and drive each in a browser
 *   node fe-neudela/tools/fe-neudela-build.mjs --only tmf736   one case (or several: tmf736,layout)
 *   node fe-neudela/tools/fe-neudela-build.mjs --no-pixels     no comparison of screenshots (another system than Windows)
 *   node fe-neudela/tools/fe-neudela-build.mjs --serial        one case at a time
 *
 * Cases: tmf736 is the golden spec, with the lab's E2E scripts and its screenshots
 * (e2e/screenshots/before); tmf673, tmf620 and tmf642 are generated from the IR without a layout
 * (the template's own look), each with the script for the controls it has; layout is TMF620 with
 * specs/fe-neudela/tmf620.layout.yaml, for the layout and the API contract; inspection is the app of
 * a domain definition, the test domain of the Go generator.
 *
 * Dependencies: the apps link the packages of results/fe-neudela/neudela-lab/node_modules (same
 * package.json, so the same tree) into a node_modules of their own, so each has its own Vite
 * cache. Without the lab's packages `npm install` runs per app. Two cases run at once when the
 * machine has the memory for it.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { CLI, DOCUMENTS, FE_NEUDELA, GENERATORS as root, NEUDELA_LAB as LAB, SPECS } from '../../shared/paths.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const E2E = args.includes('--e2e');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const WINDOWS = process.platform === 'win32';

const CASES = [
  { name: 'tmf736', spec: path.join(FE_NEUDELA, 'golden', 'spec', 'neudela-tmf736.yaml'), lab: true },
  // the first four only touch records of their own and run in pairs; the last three change the layout
  { name: 'layout', spec: path.join(SPECS, 'fe-neudela', 'tmf620.yaml'), scripts: [
    [['neudela-contract-e2e.mjs', 'requests, refusals, conflicts, data the service drops'], ['neudela-rules-e2e.mjs', 'names and entries that are there already, limits, periods']],
    [['neudela-arrange-e2e.mjs', 'the Overview, rows and columns, conditions, controls, cards'], ['neudela-journey-e2e.mjs', 'addresses, unsaved forms, what cannot be read, the keyboard, a phone']],
    ['neudela-layout-e2e.mjs', 'spec/layout.yaml: menu, columns, form page, record tabs, live change, own components'],
    ['neudela-theme-e2e.mjs', 'theme: every text can be read in every preset, corners, density, font, tokens'],
    ['neudela-forms-e2e.mjs', 'dialog or page by what is in a form, hours and days, scales, lists of choices, fingers, Indonesian'],
  ] },
  { name: 'inspection', domain: path.join(root, 'be-go', 'internal', 'domain', 'testdata', 'inspection.domain.yaml'), scripts: [
    [['neudela-actions-e2e.mjs', 'steps of a record, related records, files, on a wide screen and a phone'], ['neudela-session-e2e.mjs', 'signing in and out, passwords, the end of a session, permissions of a role, access reviews']],
    [['neudela-builder-e2e.mjs', 'a form put together, tried and published'], ['neudela-fill-e2e.mjs', 'work filled in, kept, sent and checked, with a bad connection, on a phone and a wide screen']],
  ] },
  { name: 'tmf673', ir: 'tmf673-4.0.0', backend: 'nest', scripts: [['neudela-nested-e2e.mjs', 'nested resource: tab, live list, record page, breadcrumbs']] },
  { name: 'tmf620', ir: 'tmf620-5.0.0', scripts: [['neudela-controls2-e2e.mjs', 'number / JSON / single ref / value object / nested list + edit']] },
  { name: 'tmf642', ir: 'tmf642-5.0.0', scripts: [['neudela-controls-e2e.mjs', 'date / enum / boolean']] },
].filter((c) => !only || only.includes(c.name));

// ── processes ──

function run(command, argv, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, argv, { windowsHide: true, ...options });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => resolve({ status: 1, stdout, stderr: `${stderr}${e.message}` }));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}
const node = (script, argv, options) => run(process.execPath, [script, ...argv], options);
const npm = (cwd, ...argv) => run(WINDOWS ? 'npm.cmd' : 'npm', argv, { cwd, shell: WINDOWS });
async function cli(...argv) {
  const r = await node(CLI, argv, { cwd: root });
  if (r.status !== 0) throw new Error(`tmfgen ${argv.slice(0, 2).join(' ')} failed:\n${r.stdout}${r.stderr}`);
  return r.stdout;
}

/** Can a dev server listen here? Windows reserves port ranges that move with every restart. */
const canListen = (port) => new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => resolve(false));
  server.listen(port, 'localhost', () => server.close(() => resolve(true)));
});
/** First port from 4910 with `count` usable ports in a row. */
async function freePorts(count) {
  for (let from = 4910; from < 6000; from += 1) {
    const usable = await Promise.all(Array.from({ length: count }, (_, i) => canListen(from + i)));
    if (usable.every(Boolean)) return from;
  }
  throw new Error('no usable port between 4910 and 6000');
}

// ── an app to run ──

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-neudela-build-'));
const linked = [];

/** The lab's packages, linked one by one: what Vite writes next to them stays with this app. */
async function linkModules(appDir) {
  const shared = path.join(LAB, 'node_modules');
  if (!fs.existsSync(shared)) {
    const r = await npm(appDir, 'install', '--no-audit', '--no-fund');
    if (r.status !== 0) throw new Error(`npm install failed:\n${r.stdout}\n${r.stderr}`);
    return 'npm install';
  }
  const own = path.join(appDir, 'node_modules');
  fs.mkdirSync(own);
  linked.push(own);
  for (const e of fs.readdirSync(shared, { withFileTypes: true })) {
    if (e.isDirectory() && (e.name === '.bin' || !e.name.startsWith('.'))) fs.symlinkSync(path.join(shared, e.name), path.join(own, e.name), 'junction');
  }
  return 'packages of the lab';
}

/** Takes the links away first: a recursive delete must never walk into the lab's packages. */
function removeAll() {
  for (const dir of linked) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isSymbolicLink()) fs.rmdirSync(path.join(dir, e.name));
  }
  const left = linked.some((dir) => fs.readdirSync(dir, { withFileTypes: true }).some((e) => e.isSymbolicLink()));
  if (left) console.log(`WARN  could not unlink all packages — left ${tmp} in place`);
  else {
    // Windows may hold a folder for a while after the server in it has ended; what was found out counts all the same
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { console.log(`WARN  could not clear ${tmp} (${e.code})`); }
  }
}

async function serve(appDir, port, use) {
  const vite = spawn(process.execPath, [path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js'), '--mode', 'mock', '--port', String(port), '--strictPort'], {
    cwd: appDir, stdio: 'ignore', windowsHide: true, env: { ...process.env, API_KEY: 'e2e-key', VITE_API_KEY: 'e2e-key' },
  });
  try {
    const end = Date.now() + 60000;
    while (Date.now() < end && vite.exitCode === null) {
      if (await fetch(`http://localhost:${port}/`).then((r) => r.ok, () => false)) return await use(`http://localhost:${port}`);
      await new Promise((r) => { setTimeout(r, 300); });
    }
    throw new Error('vite dev:mock did not start');
  } finally {
    if (WINDOWS) spawnSync('taskkill', ['/pid', String(vite.pid), '/T', '/F']);
    else vite.kill('SIGTERM');
  }
}

// ── cases ──

const lastLine = (out) => out.trim().split('\n').pop();
const failures = (r) => `${r.stdout.split('\n').filter((l) => l.startsWith('FAIL')).join('\n')}${r.stderr.slice(-800)}`;

/** The lab's own E2E against the generated app, and its screenshots. */
async function labE2e(base, port, { pass, fail, note }) {
  const shots = path.join(tmp, 'shots');
  const env = { ...process.env, LAB_URL: base };
  const lab = async (script, what, ...argv) => {
    const r = await node(path.join(LAB, 'e2e', script), argv, { cwd: LAB, env });
    if (r.status === 0) pass(`e2e ${what} on the generated app: ${lastLine(r.stdout)}`);
    else fail(`e2e ${what} on the generated app:\n${failures(r)}`);
  };
  await lab('lab-full.mjs', 'lab-full', '--shots', shots);
  const baseline = path.join(LAB, 'e2e', 'screenshots', 'before');
  if (args.includes('--no-pixels')) {
    note('SKIP  screenshots not compared (--no-pixels): the baseline is from Windows, whose fonts are drawn differently');
  } else if (fs.existsSync(baseline)) {
    const r = await node(path.join(LAB, 'e2e', 'lab-full.mjs'), ['--compare', baseline, shots]);
    if (r.status === 0) pass(`screenshots of the generated app == lab baseline: ${lastLine(r.stdout)}`);
    else fail(`screenshots differ from the lab baseline:\n${r.stdout.split('\n').filter((l) => l.startsWith('DIFF')).join('\n')}${r.stderr}`);
  } else {
    note('SKIP  no lab screenshot baseline (results/fe-neudela/neudela-lab/e2e/screenshots/before)');
  }
  await lab('overview-lookups.mjs', 'overview-lookups');
  // a separate host app mounts every exposed page from this app's remoteEntry.js
  await lab('mfe-host.mjs', 'mfe-host (federation host mounts the exposes)', '--port', String(port + 1));
  await lab('lookup-search.mjs', 'lookup-search');
  await lab('hub-detail.mjs', 'hub-detail');
  // last: it PATCHes the seeded records, which the runs above rely on
  await lab('edit-form.mjs', 'edit-form (PATCH)', '--shots', path.join(tmp, 'shots-edit'));
}

let failed = 0;
async function runCase(c, port) {
  const log = [];
  const pass = (m) => log.push(`PASS  ${m}`);
  const fail = (m) => { failed += 1; log.push(`FAIL  ${m}`); };
  const note = (m) => log.push(m);
  try {
    let { spec } = c;
    if (c.ir) {
      spec = path.join(tmp, `${c.name}.yaml`);
      const out = await cli('fe-spec', '--component', path.join(DOCUMENTS, ...c.ir.split('-')), '--ui', 'neudela', '--backend', c.backend ?? 'go', '--no-layout', '--out', spec);
      note(`      ${c.name}: spec generated (${out.split('\n').filter((l) => l.trim().startsWith('!')).length} warning(s))`);
    }
    if (c.domain) {
      spec = path.join(tmp, `${c.name}.yaml`);
      await cli('fe-spec', '--domain', c.domain, '--out', spec); // with its first layout: the home page begins with the work there is
    }
    const outDir = path.join(tmp, c.name);
    await cli('fe-gen', 'scaffold', '--spec', spec, '--out', outDir, '--port', String(port));
    const appDir = path.join(outDir, fs.readdirSync(outDir)[0]);
    const how = await linkModules(appDir);
    const build = await npm(appDir, 'run', 'build');
    if (build.status === 0 && fs.existsSync(path.join(appDir, 'dist', 'index.html'))) pass(`${c.name}: npm run build (tsc + vite) → dist/index.html  [${how}]`);
    else fail(`${c.name}: npm run build failed\n${(build.stdout + build.stderr).split('\n').filter((l) => /error/i.test(l)).slice(0, 15).join('\n')}`);

    // the build is also a Module Federation remote: remoteEntry.js + a manifest exposing every page
    const manifestFile = path.join(appDir, 'dist', 'mf-manifest.json');
    const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : null;
    const pages = fs.readdirSync(path.join(appDir, 'src', 'exposes')).length;
    // react / react-dom also share their subpaths (react/jsx-runtime, react-dom/client)
    const sharedNames = new Set((manifest?.shared ?? []).map((s) => s.name));
    const shared = ['neudela', 'react', 'react-dom'].filter((p) => sharedNames.has(p)).join(',');
    if (fs.existsSync(path.join(appDir, 'dist', 'remoteEntry.js')) && manifest?.exposes?.length === pages && shared === 'neudela,react,react-dom') {
      pass(`${c.name}: federation remote ${manifest.name} → remoteEntry.js, ${pages} exposes, shared ${shared}`);
    } else {
      fail(`${c.name}: no federation remote in dist (remoteEntry.js / mf-manifest.json: ${manifest ? `${manifest.exposes?.length} exposes of ${pages}, shared ${shared}` : 'missing'})`);
    }

    if (E2E) {
      await serve(appDir, port, async (base) => {
        if (c.lab) await labE2e(base, port, { pass, fail, note });
        for (const step of c.scripts ?? []) {
          await Promise.all((Array.isArray(step[0]) ? step : [step]).map(async ([script, what]) => {
            const r = await node(path.join(here, script), [base, appDir], { env: { ...process.env, BE_API_KEY: 'e2e-key' } });
            if (r.status === 0) pass(`${c.name}: e2e (${what}): ${lastLine(r.stdout)}`);
            else fail(`${c.name}: e2e (${what}):\n${failures(r)}`);
          }));
        }
      });
    }
  } catch (e) {
    fail(`${c.name}: ${e.message}`);
  }
  console.log(log.join('\n'));
}

// a build and a browser take about 1.5 GB per case
const lanes = !args.includes('--serial') && os.freemem() > 3 * 2 ** 30 ? 2 : 1;
const firstPort = await freePorts(lanes * 2);
const queue = [...CASES];
try {
  await Promise.all(Array.from({ length: lanes }, async (_, i) => {
    while (queue.length) await runCase(queue.shift(), firstPort + i * 2);
  }));
} finally {
  removeAll();
}

console.log(failed ? `${failed} failure(s)` : 'all neudela build checks passed');
process.exit(failed ? 1 : 0);
