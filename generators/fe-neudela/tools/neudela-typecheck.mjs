#!/usr/bin/env node
/**
 * Does the app of every TMF spec compile? What `npm run typecheck` checks in a generated app, for
 * each IR in the cache and for the barest app a hand-written spec can ask for (read-only: no
 * create, edit or delete). In memory, nothing is written; the packages are those of neudela-lab.
 *
 *   node fe-neudela/tools/neudela-typecheck.mjs [--only tmf620] [--lanes 2]
 *   node fe-neudela/tools/neudela-typecheck.mjs --spec ../specs/fe-neudela/tmf620.yaml    one spec file
 *   node fe-neudela/tools/neudela-typecheck.mjs --portal                                  the portals of golden/portal
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import { IR_CACHE, NEUDELA_LAB } from '../../shared/paths.mjs';
import { emitApp } from '../src/emitApp.mjs';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';
import { starterLayout } from '../src/layout.mjs';
import { loadSpecFile, loadSpecText } from '../src/loadSpec.mjs';
import { fixedFiles, readFixed } from '../src/scaffold.mjs';
import { validateSpec } from '../src/validate.mjs';
import { CASES, portalOf } from './portalKit.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

if (!fs.existsSync(path.join(NEUDELA_LAB, 'node_modules', 'typescript'))) {
  console.log('SKIP  neudela-lab has no node_modules (npm install in results/fe-neudela/neudela-lab)');
  process.exit(0);
}
const ts = createRequire(path.join(NEUDELA_LAB, 'package.json'))('typescript');

/** A folder that does not exist: the app is there for the compiler only, next to the packages of the lab. */
const ROOT = `${NEUDELA_LAB.split(path.sep).join('/')}/.typecheck`;
const FIXED = fixedFiles().filter((f) => !/\.(png|svg|ico|woff2?)$/.test(f)).map((f) => [f, readFixed(f)]);

const specOf = (file, backend) => {
  const ir = JSON.parse(fs.readFileSync(path.join(IR_CACHE, file), 'utf8'));
  return loadSpecText(emitNeudelaSpec(ir, { backend }).text, file);
};
/** Nothing but lists and record pages. */
function readOnly(spec) {
  for (const page of Object.values(spec.app.pages)) {
    if (page.kind !== 'resource') continue;
    const { config } = page;
    delete config.form;
    delete config.list.delete;
    delete config.list.card.primaryAction;
    config.list.rowActions = config.list.rowActions.filter((a) => a.action === 'open-detail');
    for (const n of config.detail?.nested ?? []) {
      delete n.form;
      delete n.list.delete;
      n.list.rowActions = n.list.rowActions.filter((a) => a.action === 'open-detail');
    }
  }
  return spec;
}

const cases = args.includes('--portal')
  ? CASES.map((name) => ({ name: `portal ${name}`, files: () => portalOf(name).files }))
  : option('--spec')
  ? [{ name: path.basename(option('--spec')), spec: () => loadSpecFile(path.resolve(option('--spec'))) }]
  : fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json') && f.startsWith(option('--only') ?? '')).sort()
    .map((f) => ({ name: f.replace('.ir.json', ''), spec: () => specOf(f, 'go') }));
const first = args.includes('--portal') ? undefined : cases.find((c) => c.name.startsWith('tmf620')) ?? cases[0];
if (first) cases.push({ name: `${first.name} (read-only)`, spec: () => readOnly(first.spec()) });

const configs = ['tsconfig.json', 'tsconfig.node.json'].map((name) => ({ name, json: JSON.parse(FIXED.find(([f]) => f === name)[1]) }));
/** Parsed files, per tsconfig: a package and a fixed file are read once for all apps. */
const parsed = new Map();

function compile(files, { name, json }) {
  const { options, errors } = ts.convertCompilerOptionsFromJson(json.compilerOptions, ROOT);
  if (errors.length) throw new Error(ts.flattenDiagnosticMessageText(errors[0].messageText, ' '));
  const real = ts.createCompilerHost(options);
  const own = (f) => (f.startsWith(`${ROOT}/`) ? f.slice(ROOT.length + 1) : null);
  const folders = new Set(['']);
  for (const f of files.keys()) for (let d = path.posix.dirname(f); d !== '.'; d = path.posix.dirname(d)) folders.add(d);
  const read = (f) => (own(f) === null ? real.readFile(f) : files.get(own(f)));
  const host = {
    ...real,
    getCurrentDirectory: () => ROOT,
    fileExists: (f) => (own(f) === null ? real.fileExists(f) : files.has(own(f))),
    directoryExists: (d) => (d === ROOT || own(d) !== null ? folders.has(own(d) ?? '') : real.directoryExists(d)),
    getDirectories: (d) => (d === ROOT || own(d) !== null ? [] : real.getDirectories(d)),
    realpath: (f) => (own(f) === null ? real.realpath(f) : f),
    readFile: read,
    getSourceFile(f, language) {
      const text = own(f) === null ? null : read(f);
      const key = `${name} ${f} ${text ?? ''}`;
      if (!parsed.has(key)) {
        const content = text ?? read(f);
        parsed.set(key, content === undefined ? undefined : ts.createSourceFile(f, content, language));
      }
      return parsed.get(key);
    },
  };
  const included = (f) => json.include.some((i) => f === i || f.startsWith(`${i}/`)) && /\.m?tsx?$/.test(f);
  const program = ts.createProgram([...files.keys()].filter(included).map((f) => `${ROOT}/${f}`), options, host);
  return ts.getPreEmitDiagnostics(program).map((d) => {
    const at = d.file ? `${own(d.file.fileName) ?? d.file.fileName}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1} ` : '';
    return `${at}${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
}

function check({ name, spec: make, files: whole }) {
  if (whole) return { name, problems: configs.flatMap((c) => compile(new Map([...whole()].filter(([f]) => !/\.(png|svg|ico|woff2?)$/.test(f))), c)) };
  const spec = make();
  const { ok, errors } = validateSpec(spec);
  if (!ok) return { name, problems: errors.map((e) => `spec: ${e.path}: ${e.message}`) };
  const files = new Map([...FIXED, ...emitApp(spec, { layout: starterLayout(spec) })]);
  return { name, problems: configs.flatMap((c) => compile(files, c)) };
}

if (process.send) {
  process.on('message', (i) => process.send(check(cases[i])));
} else {
  // a compiler needs about 1 GB: as many at once as fit in the free memory
  const lanes = Math.min(cases.length, Number(option('--lanes')) || Math.max(1, Math.min(4, Math.floor(os.freemem() / 2 ** 30))));
  const queue = cases.map((_, i) => i);
  const results = [];
  await Promise.all(Array.from({ length: lanes }, () => new Promise((resolve, reject) => {
    const child = fork(url.fileURLToPath(import.meta.url), args);
    const next = () => (queue.length ? child.send(queue.shift()) : child.disconnect());
    child.on('message', (r) => { results.push(r); next(); });
    child.on('error', reject);
    child.on('exit', (code) => (code ? reject(new Error(`a compiler stopped with exit code ${code}`)) : resolve()));
    next();
  })));
  const failed = results.filter((r) => r.problems.length).sort((a, b) => a.name.localeCompare(b.name));
  for (const { name, problems } of failed) console.log(`FAIL  ${name}\n        ${problems.slice(0, 6).join('\n        ')}${problems.length > 6 ? `\n        … ${problems.length - 6} more` : ''}`);
  if (results.length !== cases.length) failed.push({});
  console.log(failed.length ? `${failed.length} failure(s)` : `all ${results.length} apps compile`);
  process.exit(failed.length ? 1 : 0);
}
