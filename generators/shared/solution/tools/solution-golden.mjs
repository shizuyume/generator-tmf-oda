#!/usr/bin/env node
/**
 * What `tmfgen solution generate` writes: the same twice in a row, and the same backend/ in every topology, because
 * a service is the one program run with some of its components (D5). Only solution.lock.json tells them apart. A
 * generated file that was changed by hand stops everything, and --force writes over it; so does what the components
 * can do when it breaks what they could do before (code 8), and --accept-breaking writes it.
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
async function plan(mode, { force = false, acceptBreaking = false, bff = null, folder = mode, edit = (text) => text } = {}) {
  const dir = path.join(ROOT, folder, 'small');
  const results = path.join(ROOT, folder, 'results');
  fs.mkdirSync(dir, { recursive: true });
  let text = edit(right.replace('mode: single', `mode: ${mode}`));
  if (bff) {
    fs.writeFileSync(path.join(dir, 'door.bff.yaml'), bff);
    text += '\nbff: [door.bff.yaml]\n';
  }
  fs.writeFileSync(path.join(dir, 'solution.yaml'), text);
  const found = await checkSolution(path.join(dir, 'solution.yaml'), { results });
  if (!found.model) throw new Error(`the fixture in ${mode} is wrong:\n${written(found)}`);
  const out = await planned(found.model, { results, force, acceptBreaking });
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

// ── what the front door carries out (bff) ──
const door = (out) => JSON.parse(fs.readFileSync(path.join(out, 'backend', 'internal', 'app', 'bff.json'), 'utf8'));
const none = door(single.out);
check('without bff the door has nothing of its own to do, and can read that', Array.isArray(none.views) && Array.isArray(none.actions) && !none.views.length,
  JSON.stringify(none).slice(0, 200));
const view = (resource) => `apiVersion: bff/v1\nkind: Bff\nviews:\n  - name: person\n    title: Orang\n    ask:\n      person: { type: reference, to: ${resource}, required: true }\n    read:\n      person: { get: ${resource}, id: { from: ask.person }, required: true }\n`;
const withView = await plan('single', { bff: view('party.individual'), folder: 'bff' });
check('a bff file is checked with what the components can do', !withView.problems.length, JSON.stringify(withView.problems));
if (!withView.problems.length) await generated(withView);
const carried = !withView.problems.length && door(withView.out);
check('and the door carries out what it says', carried && carried.views.length === 1 && carried.views[0].name === 'person' && carried.views[0].title === 'Orang',
  JSON.stringify(carried).slice(0, 300));
const wrongView = await plan('single', { bff: view('party.individu'), folder: 'bff-wrong' });
check('a bff file that names what is not there stops generate, with its line',
  wrongView.problems.some((p) => p.file === 'door.bff.yaml' && p.line > 1 && /party\.individu tidak ada/.test(p.what)), JSON.stringify(wrongView.problems));

// ── what the components can do, compared with what they could do the last time ──
await generated(await plan('single', { folder: 'breaking' }));
const withoutCheck = (text) => text.replace(/\n  - \{ id: check, domain: [^\n]+/, '').replace('[party, catalog, check]', '[party, catalog]');
const stopped = await plan('single', { folder: 'breaking', edit: withoutCheck }).then(() => null, (err) => err);
check('a component taken out takes what it could do with it: generate stops with code 8 and says so',
  stopped?.code === 8 && /\n  check: gone\n/.test(stopped.what) && /--accept-breaking/.test(stopped.what), stopped?.stack ?? 'it did not stop');
const accepted = await plan('single', { folder: 'breaking', edit: withoutCheck, acceptBreaking: true });
check('with --accept-breaking it goes on, and says what breaks', !accepted.problems.length && accepted.given.results.backend.warnings.includes('check: breaks: gone'),
  JSON.stringify(accepted.given.results.backend.warnings));

for (const f of failures) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} of ${passed + failures.length} checks failed` : `PASS  ${passed} checks of what generate writes (${first.size} files)`);
process.exit(failures.length ? 1 : 0);
