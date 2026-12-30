// scaffold.mjs — write a neudela (Vite) app from a neudela-fe/v1 spec.
//
//   scaffold: a new app: fixed files (fe-neudela/template/files, verbatim) + per-app files (emitApp)
//   emit:     the same files into an app that exists, after a change of the spec or the generator.
//             Who owns what (as in the Go generator, internal/write):
//               - generated files are rewritten. One that no longer has the content the generator
//                 gave it (.neudela-manifest.json) was edited by hand: it is reported and left alone,
//                 unless `force`. One that is no longer generated is deleted;
//               - spec/layout.yaml belongs to the developer, and is kept unless one is given;
//               - package.json is both: what was added or changed by hand stays;
//               - everything else (src/custom, README.md, .env.local) is never touched.
// Text is written with LF line endings whatever the checkout's autocrlf did to the template.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { emitApp } from './emitApp.mjs';
import { NEUDELA_TEMPLATE_DIR } from './loadSpec.mjs';

const FILES_DIR = path.join(NEUDELA_TEMPLATE_DIR, 'files');
export const LAYOUT_FILE = 'spec/layout.yaml';
export const MANIFEST_FILE = '.neudela-manifest.json';
const PACKAGE = 'package.json';
const LOCK = 'package-lock.json';
const BINARY = /\.(woff2?|png|jpe?g|gif|ico|webp)$/;
/** The parts of package.json a developer adds to. */
const SHARED = ['scripts', 'dependencies', 'devDependencies'];

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, base, out);
    else out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}

/** The fixed files, relative paths, sorted. */
export function fixedFiles() {
  return walk(FILES_DIR);
}

/** A file as a string that can be compared and written back: text with LF ends, else one character per byte. */
export function readFile(file) {
  const buf = fs.readFileSync(file);
  return BINARY.test(file) ? buf.toString('latin1') : buf.toString('utf8').replace(/\r\n/g, '\n');
}

/** A fixed file as readFile gives it. */
export const readFixed = (rel) => readFile(path.join(FILES_DIR, rel));

/** What is written for the content of a file. */
export const bytesOf = (file, content) => Buffer.from(content, BINARY.test(file) ? 'latin1' : 'utf8');

export function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytesOf(file, content));
}

const hash = (content) => crypto.createHash('sha256').update(content, 'utf8').digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Override the dev-server port (CLI --port) without touching the caller's spec. */
export function withPort(spec, port) {
  if (port == null) return spec;
  return { ...spec, app: { ...spec.app, environment: { ...spec.app.environment, port: Number(port) } } };
}

/** Every file of an app, fixed and per-app. */
function filesOf(spec, layout) {
  const files = new Map(fixedFiles().map((rel) => [rel, readFixed(rel)]));
  for (const [rel, content] of emitApp(spec, { layout })) files.set(rel, content);
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}

const shared = (pkg) => Object.fromEntries(SHARED.map((k) => [k, pkg[k] ?? {}]));

function manifestOf(hashes, pkg, port) {
  return json({
    note: 'What the generator wrote, so `fe-gen emit` can tell your edits from its files. Commit it.',
    ...(port == null ? {} : { port }),
    package: shared(pkg),
    files: Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => (a < b ? -1 : 1))),
  });
}

export function scaffoldNeudela(spec, appDir, { layout, port } = {}) {
  if (fs.existsSync(appDir) && fs.readdirSync(appDir).length) {
    const err = new Error(`refusing to scaffold: ${appDir} already exists and is non-empty`);
    err.code = 'E_EXISTS';
    throw err;
  }
  // everything is generated before the first file is written: a failure leaves no half an app behind
  const files = filesOf(withPort(spec, port), layout);
  const hashes = {};
  for (const [rel, content] of files) if (rel !== LAYOUT_FILE && rel !== PACKAGE) hashes[rel] = hash(content);
  files.set(MANIFEST_FILE, manifestOf(hashes, JSON.parse(files.get(PACKAGE)), port));
  for (const [rel, content] of files) writeFile(path.join(appDir, rel), content);
  return { appDir, written: [...files.keys()].sort(), port: port ?? spec.app.environment.port };
}

/** The new package.json, with what the developer added to or changed in the old one. */
function mergedPackage(now, next, last) {
  const out = { ...now, ...next };
  const changed = [];
  for (const part of SHARED) {
    out[part] = { ...next[part] };
    for (const [k, v] of Object.entries(now[part] ?? {})) {
      const given = last?.[part]?.[k];
      if (k in next[part] ? given !== undefined && v !== given && v !== next[part][k] : given === undefined || v !== given) {
        out[part][k] = v;
        changed.push(`${part}.${k}`);
      }
    }
    for (const [k, given] of Object.entries(last?.[part] ?? {})) {
      if (given === next[part][k] && !(k in (now[part] ?? {}))) { // taken out by hand
        delete out[part][k];
        changed.push(`${part}.${k}`);
      }
    }
    if (part !== 'scripts') out[part] = Object.fromEntries(Object.entries(out[part]).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  return { pkg: out, changed };
}

/**
 * @returns written, unchanged, removed; kept: the developer's; conflicts: generated files edited by
 * hand, left alone; known: whether the app says what the generator wrote (it does since 2026-12-25)
 */
export function emitNeudela(spec, appDir, { layout, force = false } = {}) {
  const at = (rel) => path.join(appDir, rel);
  if (!fs.existsSync(at(PACKAGE))) {
    const err = new Error(`${appDir} is not a scaffolded app (no package.json)`);
    err.code = 'E_NOT_APP';
    throw err;
  }
  const known = fs.existsSync(at(MANIFEST_FILE));
  const last = known ? JSON.parse(fs.readFileSync(at(MANIFEST_FILE), 'utf8')) : { files: {} };
  const files = filesOf(withPort(spec, last.port), layout);
  const result = { appDir, known, written: [], unchanged: [], removed: [], kept: [], conflicts: [] };
  const put = (rel, content) => {
    if (fs.existsSync(at(rel)) && readFile(at(rel)) === content) result.unchanged.push(rel);
    else {
      writeFile(at(rel), content);
      result.written.push(rel);
    }
  };

  const next = JSON.parse(files.get(PACKAGE));
  const { pkg, changed } = mergedPackage(JSON.parse(fs.readFileSync(at(PACKAGE), 'utf8')), next, last.package);
  put(PACKAGE, json(pkg));
  if (changed.length) result.kept.push(`${PACKAGE} (${changed.join(', ')})`);
  files.delete(PACKAGE);
  // the lock file goes with the packages: with others, npm install writes it
  if (changed.some((c) => !c.startsWith('scripts.')) && fs.existsSync(at(LOCK))) {
    result.kept.push(LOCK);
    result.install = true;
    files.delete(LOCK);
  }
  if (!layout && fs.existsSync(at(LAYOUT_FILE))) result.kept.push(LAYOUT_FILE);
  else put(LAYOUT_FILE, files.get(LAYOUT_FILE));
  files.delete(LAYOUT_FILE);

  const hashes = {};
  for (const [rel, content] of files) {
    const now = fs.existsSync(at(rel)) ? readFile(at(rel)) : null;
    if (now !== null && now !== content && !force && last.files[rel] !== hash(now)) {
      result.conflicts.push(rel);
      if (last.files[rel]) hashes[rel] = last.files[rel];
      continue;
    }
    hashes[rel] = hash(content);
    put(rel, content);
  }
  for (const [rel, was] of Object.entries(last.files)) {
    if (files.has(rel) || rel === LOCK || !fs.existsSync(at(rel))) continue;
    if (!force && hash(readFile(at(rel))) !== was) {
      result.conflicts.push(rel);
      hashes[rel] = was;
    } else {
      fs.rmSync(at(rel));
      result.removed.push(rel);
      for (let dir = path.dirname(at(rel)); dir !== appDir && fs.readdirSync(dir).length === 0; dir = path.dirname(dir)) fs.rmdirSync(dir);
    }
  }
  writeFile(at(MANIFEST_FILE), manifestOf(hashes, next, last.port));
  return result;
}
