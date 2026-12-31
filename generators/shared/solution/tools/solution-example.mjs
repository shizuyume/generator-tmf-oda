#!/usr/bin/env node
/**
 * The example applications, specs/solutions/<name>, generated from nothing: every file is the one that
 * shared/solution/golden/<name>.sha256 has a fingerprint of. The result itself is not in the repository. Generating
 * a second time writes nothing, and what was checked out with CRLF lines makes the same application.
 *
 *   node shared/solution/tools/solution-example.mjs
 *   node shared/solution/tools/solution-example.mjs --update     after a change that was meant; look at the difference
 *
 * The checks of the portal work without Go on what is known of such an application (fe-neudela/golden/portal/<name>);
 * that has to be what the application gives, and --update keeps it as well.
 *
 * That they run is another matter: solution-live.mjs. Needs Go and documents/; without them it says so.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { differing, keep, recorded } from '../../../fe-neudela/tools/portalRecord.mjs';
import { DOCUMENTS, GENERATORS, REPO, SPECS, WORK } from '../../paths.mjs';
import { checkSolution } from '../check.mjs';
import { plannedExamples } from '../examples.mjs';
import { generated, planned } from '../generate.mjs';
import { written } from '../report.mjs';

if (!fs.existsSync(DOCUMENTS)) {
  console.log(`SKIP  no ${DOCUMENTS}`);
  process.exit(0);
}
if (spawnSync('go', ['version']).error) {
  console.log('SKIP  Go is not installed');
  process.exit(0);
}

const update = process.argv.includes('--update');
const GOLDEN = path.join(GENERATORS, 'shared', 'solution', 'golden');
const HOME = path.join(SPECS, 'solutions');
const ROOT = path.join(WORK, 'solution-example');
fs.rmSync(ROOT, { recursive: true, force: true });

let passed = 0, files = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failures.push(`${name}${detail ? `\n${String(detail).replace(/^/gm, '        ')}` : ''}`);
  return ok;
};

/** <sha256>  <file>, for every file below a folder. */
const fingerprints = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => path.join(f.parentPath, f.name))
  .map((f) => [path.relative(dir, f).split(path.sep).join('/'), crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')])
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([f, sum]) => `${sum}  ${f}\n`).join('');

/** What differs between two lists of fingerprints, by file. */
function differences(was, is) {
  const [a, b] = [was, is].map((t) => new Map(t.split('\n').filter(Boolean).map((l) => [l.slice(66), l.slice(0, 64)])));
  return [...new Set([...a.keys(), ...b.keys()])].filter((f) => a.get(f) !== b.get(f)).map((f) => `${f}${a.has(f) ? (b.has(f) ? '' : ' is gone') : ' is new'}`);
}

/** Generates an application into a folder of its own. */
async function generate(file, results) {
  const found = await checkSolution(file, { results });
  if (!found.model) throw new Error(written(found));
  const plan = await planned(found.model, { results });
  if (plan.problems.length || plan.conflicts.length || plan.decisions.length) throw new Error([written({ problems: plan.problems, warnings: [] }), ...plan.conflicts].join('\n'));
  await generated(plan);
  return { plan, out: path.join(results, found.model.name) };
}

const apps = fs.readdirSync(HOME).filter((d) => fs.existsSync(path.join(HOME, d, 'solution.yaml')));
for (const app of apps) {
  const file = path.join(HOME, app, 'solution.yaml');
  const golden = path.join(GOLDEN, `${app}.sha256`);
  try {
    const { out, plan: made } = await generate(file, path.join(ROOT, app));
    const now = fingerprints(out);
    files += now.split('\n').length - 1;
    if (update) {
      fs.mkdirSync(GOLDEN, { recursive: true });
      fs.writeFileSync(golden, now);
    }
    const known = recorded(made.model, made.given.capabilities);
    if (update) keep(app, known);
    const other = differing(app, known);
    check(`${app}: the portal is checked with what this application gives (--update, then fe-neudela/tools/portal-check.mjs --update)`, !other.length, other.map((f) => `fe-neudela/golden/portal/${app}/${f}`).join('\n'));
    const was = fs.existsSync(golden) ? fs.readFileSync(golden, 'utf8').replaceAll('\r\n', '\n') : '';
    const changed = differences(was, now);
    check(`${app} is as ${path.relative(REPO, golden).split(path.sep).join('/')} says (--update after an intended change)`, !changed.length,
      [...changed.slice(0, 20), ...(changed.length > 20 ? [`and ${changed.length - 20} more`] : [])].join('\n'));
    const here = [ROOT, GENERATORS, REPO, DOCUMENTS].flatMap((p) => [p, p.split(path.sep).join('/')]);
    const says = now.split('\n').filter(Boolean).map((l) => l.slice(66)).filter((f) => { const text = fs.readFileSync(path.join(out, f), 'utf8'); return here.some((p) => text.includes(p)); });
    check(`${app}: no file says where it was generated`, !says.length, says.slice(0, 10).join('\n'));

    // what run --seed puts in: every step names something there is, before anything is sent
    const examples = await plannedExamples(made.model, out).catch((err) => err);
    check(`${app}: examples.yaml says what run --seed puts in, and all of it can be`, examples === null || Array.isArray(examples.planned), examples?.what ? `${examples.what}\n${examples.fix ?? ''}` : examples?.stack);

    const { plan } = await generate(file, path.join(ROOT, app));
    check(`${app}: generating again writes nothing`, Object.values(plan.given.results).every((r) => !r.written.length && !r.removed.length) && fingerprints(out) === now);

    // the same files as a checkout with core.autocrlf writes them, as deep as they are in specs/
    const copy = path.join(ROOT, 'crlf', app);
    fs.cpSync(path.join(HOME, app), copy, { recursive: true });
    for (const f of fs.readdirSync(copy, { recursive: true, withFileTypes: true })) {
      const at = path.join(f.parentPath, f.name);
      if (f.isFile()) fs.writeFileSync(at, fs.readFileSync(at, 'utf8').replace(/\r?\n/g, '\r\n'));
    }
    const crlf = differences(now, fingerprints((await generate(path.join(copy, 'solution.yaml'), path.join(ROOT, `${app}-crlf`))).out));
    check(`${app}: CRLF lines in specs/ change nothing`, !crlf.length, crlf.slice(0, 10).join('\n'));
  } catch (err) {
    check(`${app} is generated`, false, err.message);
  }
}
check('there is an example', apps.length > 0);
for (const f of fs.existsSync(GOLDEN) ? fs.readdirSync(GOLDEN) : []) check(`golden/${f} is of an example that is there`, apps.includes(f.replace(/\.sha256$/, '')));

fs.rmSync(ROOT, { recursive: true, force: true });
for (const f of failures) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} of ${passed + failures.length} checks failed` : `PASS  ${apps.join(', ')}: ${files} files as recorded${update ? ' now' : ''}, the same a second time and with CRLF`);
process.exit(failures.length ? 1 : 0);
