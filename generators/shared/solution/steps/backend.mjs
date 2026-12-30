import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GENERATORS, WORK } from '../../paths.mjs';
import { asJSON } from '../model.mjs';
import { Refusal } from '../refusal.mjs';

export const name = 'backend';
export const after = [];

const HOME = path.join(GENERATORS, 'be-go');
const CACHE = path.join(GENERATORS, '.cache', 'tmfoda');

/** The Go generator as a program, compiled once for each state of its source. */
export function tmfoda() {
  const hash = crypto.createHash('sha256');
  for (const p of ['cmd', 'internal', 'templates', 'go.mod', 'go.sum']) {
    const at = path.join(HOME, p);
    const files = fs.statSync(at).isDirectory()
      ? fs.readdirSync(at, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.endsWith('_test.go')).map((f) => path.join(f.parentPath, f.name)).sort()
      : [at];
    for (const f of files) hash.update(path.relative(HOME, f)).update(fs.readFileSync(f));
  }
  const dir = path.join(CACHE, hash.digest('hex').slice(0, 16));
  const program = path.join(dir, process.platform === 'win32' ? 'tmfoda.exe' : 'tmfoda');
  if (fs.existsSync(program)) return program;
  for (const old of fs.existsSync(CACHE) ? fs.readdirSync(CACHE) : []) fs.rmSync(path.join(CACHE, old), { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    execFileSync('go', ['build', '-buildvcs=false', '-o', program, './cmd/tmfoda'], {
      cwd: HOME, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GOTOOLCHAIN: 'local', GOFLAGS: process.env.GOFLAGS || '-p=2' },
    });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Refusal('Go tidak terpasang, padahal dibutuhkan untuk menghasilkan backend', 'pasang Go 1.26 atau yang lebih baru dari https://go.dev/dl');
    throw new Refusal(`generator Go gagal dikompilasi:\n${err.stderr}`);
  }
  return program;
}

/** Runs the Go generator on a model. @returns its report; with an error of its own, a Refusal */
function generate(model, given, more) {
  const file = path.join(WORK, 'solution', `${model.name}.model.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, asJSON(model));
  const flags = [...(given.force ? ['--force'] : []), ...(given.acceptBreaking ? ['--accept-breaking'] : [])];
  const run = spawnSync(tmfoda(), ['solution', '--model', file, '--out', path.join(given.out, 'backend'), '--json', ...flags, ...more], {
    cwd: HOME, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  if (run.status !== 0 && run.status !== 7) {
    throw Object.assign(new Refusal(run.stderr.trim().replace(/^error: /, '') || `tmfoda berakhir dengan kode ${run.status}`), { code: run.status ?? 1 });
  }
  return JSON.parse(run.stdout);
}

export function dryRun(model, given) {
  const report = generate(model, given, ['--dry-run']);
  given.capabilities = report.capabilities ?? {};
  return report;
}

export function write(model, given) {
  generate(model, given, []);
  return null; // the module has a manifest of its own
}
