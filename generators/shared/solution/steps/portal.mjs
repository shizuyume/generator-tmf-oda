import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { combined } from '../bff.mjs';
import { Files } from '../files.mjs';
import { LOCAL_PORTAL } from '../processes.mjs';
import { layoutProblems } from '../layoutProblems.mjs';
import { Refusal } from '../refusal.mjs';

/**
 * portal/: the one app over all components of the application, when solution.yaml has `portal` (04-portal-induk.md, T3).
 * What is in it comes from the model and from what the components can do (fe-neudela/src/portal); here it is written,
 * by the rule of every generated file (files.mjs). src/custom/ and .env.local in it belong to the developer, and so
 * does the layout file: the first portal writes one beside solution.yaml when there is none yet, and never again.
 *
 * `run` builds portal/dist when what it is made of has changed (start); the front door shows it (PORTAL_DIR).
 */
export const name = 'portal';
export const after = ['backend'];

const rel = (p) => (path.relative(process.cwd(), p) || '.').split(path.sep).join('/');
const text = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const load = (file, all = false) => (all ? yaml.loadAll : yaml.load)(text(file), ...(all ? [null] : []), { schema: yaml.CORE_SCHEMA });
const folder = (given) => path.join(given.out, 'portal');

/** What the developer added to the app: a block `custom` of the layout names one of these. */
const customIn = (dir) => { const at = path.join(dir, 'src', 'custom'); return fs.existsSync(at) ? fs.readdirSync(at).filter((f) => f.endsWith('.tsx')).map((f) => f.slice(0, -4)) : []; };

/** The whole app as [path, bytes], with what is wrong with its layout file, and that file when it is a new one. */
async function made(model, given) {
  if (!model.portal.layout) return { files: new Map(), problems: [], layout: null };
  // only here: the other commands of tmfgen need nothing of the frontend generator
  const P = await import('../../../fe-neudela/src/portal/index.mjs');
  const { bytesOf } = await import('../../../fe-neudela/src/scaffold.mjs');
  const doors = combined(model, given.capabilities).definitions ?? {}; // what is wrong with those was said by the backend step
  const { spec: written, warnings } = P.portalSpec(model, given.capabilities, doors);
  const spec = P.completed(written);
  const { errors } = P.validatePortal(spec);
  if (errors.length) throw new Refusal(`portal tidak bisa dibuat dari component-component ini:\n${errors.slice(0, 10).map((e) => `    ${e.path}: ${e.message}`).join('\n')}`);

  const { file } = model.portal.layout;
  const fresh = !fs.existsSync(file);
  const layout = fresh ? P.starterPortalLayout(spec) : text(file);
  const names = { ...P.portalNames(spec, P.mergedApp(spec)), custom: customIn(folder(given)) };
  const problems = layoutProblems(layout, P.checkPortalLayout(layout, names)).map((p) => ({ file: path.basename(file), ...p }));
  // records to try the portal with (npm run dev:mock), and the flows its processes follow
  const examples = path.join(path.dirname(model.file), 'examples.yaml');
  const documents = model.flows.flatMap((f) => load(f.file, true)).filter(Boolean);
  const files = problems.length ? new Map() : P.portalFiles(spec, { layout, examples: fs.existsSync(examples) ? load(examples) ?? {} : {}, doors, flows: { capabilities: given.capabilities, documents } });
  return { files: new Map([...files].map(([at, content]) => [at, bytesOf(at, content)])), problems, warnings, layout: fresh ? { file, text: layout } : null };
}

export async function dryRun(model, given) {
  const { files, problems, warnings = [], layout } = await made(model, given);
  // with a mistake in the layout nothing is made, and nothing of what is there is in the way either
  const plan = problems.length ? { written: [], unchanged: 0, removed: [], conflicts: [] } : new Files(folder(given), files, given.known, { force: given.force });
  const notes = [];
  if (layout) notes.push(`${rel(layout.file)} belum ada: susunan awal ditulis ke sana, dan sesudah itu milik Anda`);
  if (!model.portal.layout && plan.removed.length && fs.existsSync(path.join(folder(given), 'node_modules'))) notes.push('portal/node_modules dibiarkan; hapus sendiri bila tidak dibutuhkan lagi');
  return { written: plan.written, unchanged: plan.unchanged, removed: plan.removed, conflicts: plan.conflicts, problems, warnings, notes };
}

export async function write(model, given) {
  const { files, layout } = await made(model, given);
  if (layout) fs.writeFileSync(layout.file, layout.text);
  const hashes = new Files(folder(given), files, given.known, { force: given.force }).write();
  if (model.portal.layout) return hashes;
  // nothing shows it any more; what was built from it goes as well
  if (Object.keys(given.known).length) {
    fs.rmSync(path.join(folder(given), 'dist'), { recursive: true, force: true });
    if (fs.existsSync(folder(given)) && !fs.readdirSync(folder(given)).length) fs.rmdirSync(folder(given));
  }
  return null;
}

// ── run ──

/** A fingerprint of everything the build reads: the files of the app, and the versions of its packages. */
function fingerprint(dir) {
  const hash = crypto.createHash('sha256');
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(at, e.name);
      if (at === dir && ['node_modules', 'dist', 'dist.new', 'mock'].includes(e.name)) continue; // mock/ is only for dev:mock
      if (e.isDirectory()) walk(p);
      else hash.update(path.relative(dir, p).split(path.sep).join('/')).update('\0').update(fs.readFileSync(p)).update('\0');
    }
  };
  walk(dir);
  return hash.digest('hex');
}

/** What keeps the packages of the app from being used, or null: nothing is downloaded without being asked. */
function packagesProblem(dir) {
  const { dependencies = {}, devDependencies = {} } = JSON.parse(text(path.join(dir, 'package.json')));
  const { packages } = JSON.parse(text(path.join(dir, 'package-lock.json')));
  const wrong = Object.keys({ ...dependencies, ...devDependencies }).filter((p) => {
    const own = path.join(dir, 'node_modules', p, 'package.json');
    return !fs.existsSync(own) || (packages[`node_modules/${p}`] && JSON.parse(text(own)).version !== packages[`node_modules/${p}`].version);
  });
  if (!wrong.length) return null;
  return fs.existsSync(path.join(dir, 'node_modules')) ? `paket portal belum lengkap atau versinya lain (${wrong.slice(0, 3).join(', ')}${wrong.length > 3 ? ', …' : ''})` : 'paket portal belum terpasang';
}

/**
 * Builds portal/dist when its source changed since the last time. The type check of `npm run build` is left to the
 * image (deploy/Dockerfile): it takes 1 GB of memory, and the generator has checked what it writes.
 *
 * @param {{ out: string, work: string, app: string, once: (command: string, args: string[], options: object) => Promise<{ code: number, output: string }>, asked: () => unknown }} given
 *   work: where run keeps what it remembers; once: runs a command that ends by itself; asked: whether run has to stop
 */
export async function start(model, given) {
  if (!model.portal.layout) return;
  const dist = path.join(given.out, LOCAL_PORTAL);
  const dir = folder(given);
  if (!fs.existsSync(path.join(dir, 'package.json'))) throw new Refusal('portal belum dihasilkan', `jalankan dulu: tmfgen solution generate ${given.app}`);
  const record = path.join(given.work, 'portal.json');
  const source = fingerprint(dir);
  const was = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')) : null;
  if (was?.source === source && fs.existsSync(path.join(dist, 'index.html'))) return;
  const missing = packagesProblem(dir);
  if (missing) {
    throw new Refusal(`${missing}, jadi portal belum bisa dibangun`,
      `sekali saja, dengan internet: npm ci --prefix ${/\s/.test(rel(dir)) ? `"${rel(dir)}"` : rel(dir)}   (atau tambahkan --no-portal untuk menjalankan aplikasinya tanpa portal)`);
  }
  console.log('  membangun portal: sekali, dan sesudah itu hanya bila isinya berubah');
  const fresh = `${dist}.new`;
  // what the browser gets is made of the app alone: no VITE_… of this shell ends up in it, nor another address
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VITE_|BASE_PATH$|NODE_ENV$)/i.test(k)));
  const built = await given.once(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', fresh, '--emptyOutDir', '--logLevel', 'warn'], { cwd: dir, env });
  if (given.asked()) return;
  if (built.code !== 0) {
    fs.rmSync(fresh, { recursive: true, force: true });
    throw new Refusal(`portal gagal dibangun:\n${built.output.trim().split(/\r?\n/).slice(-30).map((l) => `    ${l}`).join('\n')}`);
  }
  fs.rmSync(dist, { recursive: true, force: true });
  fs.renameSync(fresh, dist); // whole, or not at all
  fs.writeFileSync(record, `${JSON.stringify({ source, at: new Date().toISOString() }, null, 2)}\n`);
}
