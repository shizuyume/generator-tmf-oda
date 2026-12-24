#!/usr/bin/env node
/**
 * neudela upgrade gate (static, no install): `fe-gen emit` into an app that is there already.
 *
 *   node fe-neudela/tools/neudela-upgrade-check.mjs
 *
 * An app an earlier generator wrote gets the new runtime; what its developers wrote or changed is
 * never lost without a word. And what a spec says cannot break out of the files it is written to.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import { CLI, FE_NEUDELA, GENERATORS } from '../../shared/paths.mjs';
import { emitApp } from '../src/emitApp.mjs';
import { loadSpecFile } from '../src/loadSpec.mjs';
import { MANIFEST_FILE, emitNeudela, readFile, scaffoldNeudela, writeFile } from '../src/scaffold.mjs';
import { validateSpec } from '../src/validate.mjs';

const SPEC = path.join(FE_NEUDELA, 'golden', 'spec', 'neudela-tmf736.yaml');
const spec = loadSpecFile(SPEC);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neudela-upgrade-'));
let failures = 0;
const check = (label, ok, info = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : `\n        ${typeof info === 'string' ? info : JSON.stringify(info)}`}`);
};
const hash = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
let n = 0;
const app = (options) => {
  const dir = path.join(tmp, `app${n += 1}`);
  scaffoldNeudela(spec, dir, options);
  const at = (rel) => path.join(dir, rel);
  return {
    dir,
    at,
    read: (rel) => readFile(at(rel)),
    write: (rel, text) => writeFile(at(rel), text),
    /** As if an earlier generator had written this. */
    older(rel, text) {
      writeFile(at(rel), text);
      const m = JSON.parse(readFile(at(MANIFEST_FILE)));
      m.files[rel] = hash(text);
      writeFile(at(MANIFEST_FILE), JSON.stringify(m));
    },
    emit: (options_) => emitNeudela(spec, dir, options_),
  };
};

try {
  const API = 'src/service/api.ts';
  const FONT = 'public/fonts/inter-v21-latin.woff2';
  {
    const a = app();
    const r = a.emit();
    check('nothing changed: nothing written', r.written.length === 0 && r.removed.length === 0 && r.conflicts.length === 0, r);
  }
  {
    const a = app();
    const now = a.read(API);
    a.older(API, '// the runtime of last year\n');
    a.older('src/old/Gone.tsx', '// no longer generated\n');
    a.older(FONT, 'x');
    a.write('src/custom/Mine.tsx', '// mine\n');
    a.write('README.md', '# mine\n');
    a.write('.env.local', 'API_KEY=mine\n');
    fs.appendFileSync(a.at('spec/layout.yaml'), '# mine\n');
    const r = a.emit();
    check('the runtime of an older app is brought up to date', a.read(API) === now && r.written.includes(API), r.written);
    check('…a font too, byte for byte', fs.readFileSync(a.at(FONT)).equals(fs.readFileSync(path.join(FE_NEUDELA, 'template', 'files', FONT))));
    check('what is no longer generated goes, with its empty folder', !fs.existsSync(a.at('src/old')) && r.removed.join() === 'src/old/Gone.tsx', r.removed);
    check('layout, src/custom, README and .env.local stay', a.read('src/custom/Mine.tsx') === '// mine\n' && a.read('README.md') === '# mine\n'
      && a.read('.env.local') === 'API_KEY=mine\n' && a.read('spec/layout.yaml').endsWith('# mine\n') && r.conflicts.length === 0, r.conflicts);
    check('a second time there is nothing left to do', a.emit().written.length === 0);
  }
  {
    const a = app();
    const now = a.read(API);
    const mine = `${now}// my edit\n`;
    a.write(API, mine);
    a.older('src/old/Gone.tsx', '// no longer generated\n');
    a.write('src/old/Gone.tsx', '// but I use it\n');
    const r = a.emit();
    check('a generated file edited by hand is left alone, and named', a.read(API) === mine && r.conflicts.includes(API), r.conflicts);
    check('…also one that is no longer generated', a.read('src/old/Gone.tsx') === '// but I use it\n' && r.conflicts.includes('src/old/Gone.tsx'), r.conflicts);
    check('…and named again the next time', a.emit().conflicts.length === 2);
    a.emit({ force: true });
    check('force takes the generated one', a.read(API) === now && !fs.existsSync(a.at('src/old')));
  }
  {
    const a = app();
    fs.writeFileSync(a.at(API), a.read(API).replaceAll('\n', '\r\n'));
    const r = a.emit();
    check('Windows line ends are no edit', r.conflicts.length === 0, r.conflicts);
  }
  {
    const a = app();
    const p = JSON.parse(a.read('package.json'));
    const m = JSON.parse(a.read(MANIFEST_FILE));
    p.dependencies.dayjs = '^1.11.0'; // added
    p.scripts.dev = 'vite --host'; // changed
    p.dependencies.neudela = '0.1.0'; // as the older generator had it
    m.package.dependencies.neudela = '0.1.0';
    p.dependencies['react-old'] = '1.0.0'; // the older generator needed it
    m.package.dependencies['react-old'] = '1.0.0';
    p.repository = 'mine';
    a.write('package.json', JSON.stringify(p));
    a.write(MANIFEST_FILE, JSON.stringify(m));
    a.write('package-lock.json', '{"mine":true}');
    const r = a.emit();
    const q = JSON.parse(a.read('package.json'));
    check('package.json: own packages, scripts and keys stay', q.dependencies.dayjs === '^1.11.0' && q.scripts.dev === 'vite --host' && q.repository === 'mine', q);
    check('…the versions of the generator are raised, and what it no longer needs goes', q.dependencies.neudela === spec.template.stack.dependencies.neudela && !('react-old' in q.dependencies), q.dependencies);
    check('…and the lock file is left to npm install', a.read('package-lock.json') === '{"mine":true}' && r.install === true && r.conflicts.length === 0, r);
    check('…again the next time', a.emit().written.length === 0);
  }
  {
    const a = app({ port: 4999 });
    const r = a.emit();
    check('the port of --port is kept', a.read('vite.config.ts').includes('port: 4999') && r.written.length === 0, r.written);
  }
  {
    const a = app();
    fs.rmSync(a.at(MANIFEST_FILE));
    a.write(API, '// edited, or just old: nobody knows\n');
    const r = spawnSync(process.execPath, [CLI, 'fe-gen', 'emit', '--spec', SPEC, '--out', a.dir], { cwd: GENERATORS, encoding: 'utf8' });
    check('an app from before the manifest: nothing is overwritten unasked, exit 7', r.status === 7 && r.stderr.includes(API) && a.read(API).startsWith('// edited'), `${r.status} ${r.stderr}`);
    const f = spawnSync(process.execPath, [CLI, 'fe-gen', 'emit', '--spec', SPEC, '--out', a.dir, '--force'], { cwd: GENERATORS, encoding: 'utf8' });
    check('…--force brings it up to date', f.status === 0 && !a.read(API).startsWith('// edited') && a.emit().conflicts.length === 0, `${f.status} ${f.stderr}`);
  }

  // what a spec says stays text
  const nasty = structuredClone(spec);
  nasty.app.meta.title = '</title><script>alert(1)</script>';
  nasty.app.meta.description = '"><script>alert(2)</script>';
  nasty.app.environment.apiProxyTargetDefault = "http://x' + process.exit(3) + '";
  if (nasty.app.tmf) nasty.app.tmf.specTitle = 'x */ alert(3) /*\nalert(4)';
  for (const p of Object.values(nasty.app.pages)) if (p.comment) p.comment = 'x\nalert(5)';
  const files = emitApp(nasty);
  const page = files.get('index.html');
  check('a title and a description are text, not HTML', !/<script>alert/.test(page) && page.includes('&#60;script&#62;'), page.slice(0, 900));
  check('an address stays inside its string', files.get('vite.config.ts').includes("\\' + process.exit(3) + \\'"));
  check('a name cannot end the comment it is in', ![...files].some(([rel, text]) => /\.tsx?$/.test(rel) && /^\s*alert\(|\*\/ alert\(3\)/m.test(text)));
  const refuses = (label, change) => {
    const bad = yaml.load(fs.readFileSync(SPEC, 'utf8'));
    change(bad.app);
    const said = JSON.stringify(validateSpec(bad));
    check(`refuses ${label}`, /pattern/.test(said), said.slice(0, 300));
  };
  const firstPage = (a) => Object.values(a.pages).find((p) => p.expose);
  refuses('a file name that leads out of the app', (a) => { firstPage(a).expose.file = '../../evil'; });
  refuses('a folder that leads out of the app', (a) => { firstPage(a).dir = '../evil'; });
  refuses('a package name that is none', (a) => { a.meta.packageName = 'My App"'; });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `${failures} failure(s)` : 'all neudela upgrade checks passed');
process.exit(failures ? 1 : 0);
