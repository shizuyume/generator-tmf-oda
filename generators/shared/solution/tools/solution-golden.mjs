#!/usr/bin/env node
/**
 * What `tmfgen solution generate` writes: the same twice in a row, and the same backend/ in every topology, because
 * a service is the one program run with some of its components (D5). Only solution.lock.json tells them apart. A
 * generated file that was changed by hand stops everything, and --force writes over it.
 *
 *   node shared/solution/tools/solution-golden.mjs
 *
 * Needs Go (the generator is compiled once for each state of its source) and documents/; without them it says so.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DOCUMENTS, GENERATORS, WORK } from '../../paths.mjs';
import { checkSolution } from '../check.mjs';
import { generated, planned } from '../generate.mjs';
import { LOCK } from '../lock.mjs';
import { written } from '../report.mjs';

if (!fs.existsSync(DOCUMENTS)) {
  console.log(`SKIP  no ${DOCUMENTS}`);
  process.exit(0);
}
if (spawnSync('go', ['version']).error) {
  console.log('SKIP  Go is not installed');
  process.exit(0);
}

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failures.push(`${name}${detail ? `\n${String(detail).replace(/^/gm, '        ')}` : ''}`);
};

const HERE = path.join(GENERATORS, 'shared', 'solution');
const ROOT = path.join(WORK, 'solution-golden');
fs.rmSync(ROOT, { recursive: true, force: true });
const right = fs.readFileSync(path.join(HERE, 'fixtures', 'small', 'solution.yaml'), 'utf8');

/** Every file below a folder, with the sha256 of what is in it. */
const tree = (dir) => new Map(fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => path.join(f.parentPath, f.name))
  .sort()
  .map((f) => [path.relative(dir, f).split(path.sep).join('/'), crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')]));
const differences = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));

/**
 * The fixture in one topology, generated into a folder of its own. Its copy is as deep below generators/ as the
 * fixture itself, because it refers to a file of the Go generator.
 */
async function plan(mode, { force = false } = {}) {
  const dir = path.join(ROOT, mode, 'small');
  const results = path.join(ROOT, mode, 'results');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'solution.yaml'), right.replace('mode: single', `mode: ${mode}`));
  const found = await checkSolution(path.join(dir, 'solution.yaml'), { results });
  if (!found.model) throw new Error(`the fixture in ${mode} is wrong:\n${written(found)}`);
  const out = await planned(found.model, { results, force });
  return { ...out, out: path.join(results, 'small') };
}

const single = await plan('single');
check('a first plan writes everything and stops at nothing', single.given.results.backend.written.length > 0 && !single.problems.length && !single.conflicts.length && !single.decisions.length,
  JSON.stringify({ problems: single.problems, conflicts: single.conflicts, decisions: single.decisions }));
await generated(single);
const first = tree(path.join(single.out, 'backend'));
check('the lock is written', fs.existsSync(path.join(single.out, LOCK)));

const again = await plan('single');
check('a second plan has nothing to write', !again.given.results.backend.written.length && !again.given.results.backend.removed.length,
  again.given.results.backend.written.slice(0, 10).join('\n'));
await generated(again);
check('generating again changes nothing', !differences(first, tree(path.join(single.out, 'backend'))).length);

const locks = { single: fs.readFileSync(path.join(single.out, LOCK), 'utf8') };
for (const mode of ['per-component', 'custom']) {
  const other = await plan(mode);
  await generated(other);
  const changed = differences(first, tree(path.join(other.out, 'backend')));
  check(`backend/ in ${mode} is the same as in single`, !changed.length, changed.slice(0, 10).join('\n'));
  locks[mode] = fs.readFileSync(path.join(other.out, LOCK), 'utf8');
  check(`the lock of ${mode} says which services there are`, locks[mode] !== locks.single && Object.keys(JSON.parse(locks[mode]).services).length > 1);
}

// a file the generator owns, changed by hand: nothing is written until somebody decides
const owned = [...first.keys()].find((f) => /^internal\/.*\.go$/.test(f) && !/(^|\/)(hooks|seed_local)\.go$/.test(f));
const file = path.join(single.out, 'backend', owned);
fs.appendFileSync(file, '\n// changed by hand\n');
const edited = await plan('single');
check('a generated file changed by hand is a conflict', edited.conflicts.length === 1 && edited.conflicts[0] === `backend/${owned}`, edited.conflicts.join('\n'));
const forced = await plan('single', { force: true });
check('--force writes over it', !forced.conflicts.length && forced.given.results.backend.written.includes(owned), forced.given.results.backend.written.slice(0, 5).join('\n'));
await generated(forced);
check('and then the backend is as it was', !differences(first, tree(path.join(single.out, 'backend'))).length);

for (const f of failures) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} of ${passed + failures.length} checks failed` : `PASS  ${passed} checks of what generate writes (${first.size} files)`);
process.exit(failures.length ? 1 : 0);
