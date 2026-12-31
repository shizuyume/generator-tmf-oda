import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, RESULTS, SPECS } from '../paths.mjs';
import { checkSolution } from './check.mjs';
import { generated, planned } from './generate.mjs';
import { moveComponent } from './move.mjs';
import { Refusal } from './refusal.mjs';
import { written } from './report.mjs';
import { runSolution, stopSolution } from './run.mjs';

const HOME = path.join(SPECS, 'solutions');
/** Where solutions are generated: TMFGEN_SOLUTION_RESULTS, or targets.solution of tmfgen.config.json. */
const results = () => (process.env.TMFGEN_SOLUTION_RESULTS ? path.resolve(process.env.TMFGEN_SOLUTION_RESULTS) : loadConfig().targets.solution ?? path.join(RESULTS, 'solutions'));
const posix = (p) => (path.relative(process.cwd(), p) || '.').split(path.sep).join('/');

/** A bare name is a folder in specs/solutions; anything else is the folder or the file itself. */
function locate(app) {
  const candidates = [path.join(HOME, app), path.resolve(app)];
  const at = candidates.find((p) => fs.existsSync(p));
  if (!at) {
    const known = fs.existsSync(HOME) ? fs.readdirSync(HOME).filter((d) => fs.existsSync(path.join(HOME, d, 'solution.yaml'))) : [];
    throw Object.assign(new Refusal(`tidak ada aplikasi "${app}"`, known.length ? `yang ada: ${known.join(', ')}` : `buat ${posix(path.join(HOME, app, 'solution.yaml'))}`), { code: 2 });
  }
  return fs.statSync(at).isDirectory() ? path.join(at, 'solution.yaml') : at;
}

/** The model of an application, or an end with everything that is wrong with its solution.yaml. */
export async function modelFor(app, { complete = false } = {}) {
  const found = await checkSolution(locate(app), { results: results() });
  const text = written(found);
  if (!found.model) {
    console.error(text);
    console.error(`\n${found.problems.length} hal harus diperbaiki.`);
    process.exit(found.code);
  }
  if (text) console.error(`${text}\n`);
  const missing = complete ? found.warnings.filter((w) => /belum (ada|bisa)/.test(w.what)) : [];
  if (missing.length) throw Object.assign(new Refusal(missing.map((w) => w.what).join('; ')), { code: 9 });
  return found.model;
}

const count = (n) => new Intl.NumberFormat('id-ID').format(n);

/** The plan as people read it. */
function show({ model, given, decisions }, { done = false } = {}) {
  const { backend, ...others } = given.results;
  const wide = Math.max(...model.components.map((c) => c.id.length), ...model.services.map((s) => s.name.length)) + 2;
  console.log(`${model.title} (${model.name}): ${model.components.length} component, ${model.services.length === 1 ? 'satu service' : `${model.services.length} service`}\n`);
  for (const c of backend.components) {
    const news = c.new ? 'baru' : c.adopted ? 'memakai data service lama' : c.migration ? `tabelnya berubah: backend/${c.migration}` : '';
    console.log(`  ${c.id.padEnd(wide)}${c.title.padEnd(20)} ${count(c.tables).padStart(5)} tabel  ${news}`.trimEnd());
    for (const step of c.manual ?? []) console.log(`  ${''.padEnd(wide)}harus ditulis sendiri: ${step}`);
  }
  for (const id of backend.gone) console.log(`  ${id.padEnd(wide)}dilepas; tabel dan datanya tetap ada`);
  console.log('');
  if (!model.entry.inside) console.log(`  ${'pintu masuk'.padEnd(wide)}port ${model.entry.port}`);
  for (const s of model.services) console.log(`  ${s.name.padEnd(wide)}port ${s.port}  database ${s.database}  ${s.components.join(', ')}`);
  console.log('');
  for (const [name, r] of Object.entries({ backend, ...others })) {
    if (!r.unchanged && ![r.written, r.removed, r.conflicts].some((l) => l.length)) continue; // the application has none of it
    const parked = r.parked?.length ? `, disimpan di _parked ${r.parked.length}` : '';
    const restored = r.restored?.length ? `, dikembalikan ${r.restored.length}` : '';
    console.log(`  ${`${name}/`.padEnd(wide)}${done ? 'ditulis' : 'akan ditulis'} ${count(r.written.length)}, tidak berubah ${count(r.unchanged)}, dihapus ${count(r.removed.length)}${parked}${restored}`);
    for (const note of r.notes ?? []) console.log(`  ${''.padEnd(wide)}${note}`);
  }
  for (const d of decisions) {
    console.log(`\n  ${d.id} pindah dari database ${d.from} ke ${d.to}, dan datanya tidak ikut sendiri. Hentikan aplikasinya, salin dengan`);
    console.log(`  tmfgen solution move <app> ${d.id}, lalu tambahkan --moved ${d.id}.`);
  }
}

/** Ends the command when something has to be decided or repaired first. */
function stopFor({ problems, conflicts, decisions }) {
  if (problems.length) {
    console.error(written({ problems, warnings: [] }));
    process.exit(2);
  }
  if (conflicts.length) {
    console.error('\nBerkas hasil generate ini diubah tangan, jadi tidak ada yang ditulis:');
    for (const f of conflicts) console.error(`  ${f}`);
    console.error('Pindahkan perubahannya (hooks.go, seed_local.go, atau file layout), atau tambahkan --force untuk menimpanya.');
    process.exit(7);
  }
  if (decisions.length) process.exit(9);
}

const list = (value, all = []) => [...all, ...value.split(',').map((s) => s.trim()).filter(Boolean)];

const BREAKING = 'write what the components can do even where it breaks what they could do before (without it: code 8, and the list)';

/** What a command does, with what stops it said in words instead of a stack. */
const command = (run) => async (...args) => {
  try {
    await run(...args);
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    console.error(`${err.what}${err.fix ? `\n    Perbaikan: ${err.fix}` : ''}`);
    process.exit(err.code ?? 1);
  }
};

/** Adds `tmfgen solution …` to the program. */
export function solutionCommands(program) {
  const solution = program.command('solution').description('An application of several components, described by a solution.yaml (specs/solutions/<app>/)');
  const app = ['<app>', 'folder in specs/solutions/, or the address of a solution.yaml'];

  solution.command('check').description('Check a solution.yaml: every mistake with its line and what to do. Writes nothing, and needs no Go')
    .argument(...app)
    .action(command(async (name) => {
      const model = await modelFor(name);
      console.log(`Benar: ${model.title} (${model.name}), ${model.components.length} component, ${model.references.length} relasi, ${model.services.length} service di port ${model.port}.`);
    }));

  solution.command('plan').description('Say what generate would write, remove, and change in the database')
    .argument(...app)
    .option('--moved <ids>', 'components whose data was copied to their new database', list)
    .option('--accept-breaking', BREAKING)
    .option('--json', 'the model and the plan as JSON')
    .action(command(async (name, { json, moved, acceptBreaking }) => {
      const plan = await planned(await modelFor(name, { complete: true }), { results: results(), moved, acceptBreaking });
      if (json) console.log(JSON.stringify({ model: { ...plan.model, components: plan.model.components.map(({ ir, ...c }) => c) }, steps: plan.given.results, decisions: plan.decisions }, null, 2));
      else show(plan);
      stopFor(plan);
    }));

  solution.command('generate').description('Generate the application. Either all of it is written, or nothing')
    .argument(...app)
    .option('--moved <ids>', 'components whose data was copied to their new database', list)
    .option('-f, --force', 'overwrite generated files that were edited by hand')
    .option('--accept-breaking', BREAKING)
    .action(command(async (name, { force, moved, acceptBreaking }) => {
      const plan = await planned(await modelFor(name, { complete: true }), { results: results(), force, moved, acceptBreaking });
      if (plan.problems.length || plan.conflicts.length || plan.decisions.length) {
        show(plan);
        stopFor(plan);
      }
      await generated(plan);
      show(plan, { done: true });
      console.log(`\n  Hasilnya di ${posix(plan.given.out)}. Berikutnya: tmfgen solution run ${name}`);
    }));

  solution.command('run').description('Run the application on this computer until Ctrl+C: compiled when needed, migrated, and every process started in order')
    .argument(...app)
    .option('--split <ids>', 'run these components in processes of their own, without changing solution.yaml', list)
    .option('--broker <none>', 'none: without RabbitMQ; events go through the database, which every service then has to share')
    .option('--seed [people]', 'put the examples in: people who can sign in, and the records of examples.yaml through the API; with `people` only those who can sign in')
    .option('--create-database', 'make the database when it is not there')
    .option('--no-portal', 'without the portal: nothing of it is built or shown, and its packages are not needed')
    .action(command(async (name, { split, broker, seed, createDatabase, portal }) => {
      process.exit(await runSolution(await modelFor(name), { results: results(), app: name, split, broker, seed, createDatabase, portal }));
    }));

  solution.command('move').description('Copy the data of a component to the database solution.yaml gives it now (topology.database: per-service). Nothing is removed where it was')
    .argument(...app)
    .argument('<id>', 'the component')
    .action(command(async (name, id) => {
      console.log(await moveComponent(await modelFor(name), id, { results: results(), app: name }));
    }));

  solution.command('stop').description('Stop what `run` started, from another terminal')
    .argument(...app)
    .action(command(async (name) => {
      process.exit(await stopSolution(locate(name), { results: results(), app: name }));
    }));
}
