#!/usr/bin/env node
/**
 * The step `portal` of `tmfgen solution generate` (04-portal-induk.md, T3), without Go or documents/: the application
 * Penjualan as golden/portal keeps it. A dry run writes nothing, a second time there is nothing to write, a file changed
 * by hand is a conflict, taking the portal out removes what was made and keeps what is the developer's, and a mistake in
 * the layout file is told at its line with what to do. What `run` asks before it builds is tried as well; building it
 * is for solution-run-test.mjs.
 *
 *   node shared/solution/tools/portal-step-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { SPECS, WORK } from '../../paths.mjs';
import { inputOf } from '../../../fe-neudela/tools/portalKit.mjs';
import * as portal from '../steps/portal.mjs';

let passed = 0, failures = 0;
const check = (label, ok, detail = '') => {
  if (ok) { passed += 1; return; }
  failures += 1;
  console.log(`FAIL  ${label}${detail === '' ? '' : `\n        ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500)}`}`);
};

const ROOT = path.join(WORK, 'portal-step');
fs.rmSync(ROOT, { recursive: true, force: true });
const APP = path.join(ROOT, 'app');
fs.cpSync(path.join(SPECS, 'solutions', 'penjualan'), APP, { recursive: true });
const LAYOUT = path.join(APP, 'portal.layout.yaml');
const right = fs.readFileSync(LAYOUT, 'utf8').replace(/\r\n/g, '\n');
const { model: kept, capabilities } = inputOf('penjualan');
const flows = fs.readdirSync(path.join(APP, 'flows')).map((f) => ({ path: `flows/${f}`, file: path.join(APP, 'flows', f) }));
/** The model as generate gives it. */
const model = { ...kept, file: path.join(APP, 'solution.yaml'), flows, portal: { layout: { path: 'portal.layout.yaml', file: LAYOUT } } };
const none = { ...model, portal: { layout: null } };

const out = path.join(ROOT, 'results', 'penjualan');
const given = (more = {}) => ({ out, known: {}, force: false, capabilities, results: {}, ...more });
const files = () => (fs.existsSync(out) ? fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()) : []);

// ── an application without a portal ──
const nothing = await portal.dryRun(none, given());
check('without a portal there is nothing to do', !nothing.written.length && !nothing.unchanged && !nothing.removed.length && !nothing.problems.length && !nothing.notes.length, nothing);
check('and nothing to remember', await portal.write(none, given()) === null && files().length === 0);

// ── written, and written again ──
const first = await portal.dryRun(model, given());
check('a dry run says what it would write, and writes nothing', first.written.length > 300 && !first.problems.length && !first.conflicts.length && files().length === 0, { ...first, written: first.written.length });
let known = await portal.write(model, given());
check('all of it is written', files().length === first.written.length && Object.keys(known).length === first.written.length);
const at = (file) => path.join(out, 'portal', file);
check('fonts too are what they are', fs.readFileSync(at('public/fonts/inter-v21-latin.woff2')).subarray(0, 4).toString('latin1') === 'wOF2', fs.readdirSync(at('public/fonts')).join(', '));
check('with the layout of the application, and what the image is built from', fs.readFileSync(at('spec/layout.yaml'), 'utf8').endsWith(right) && ['package.json', 'package-lock.json', 'index.html', 'vite.config.ts'].every((f) => fs.existsSync(at(f))));
const second = await portal.dryRun(model, given({ known }));
check('a second time there is nothing to write', !second.written.length && !second.removed.length && second.unchanged === first.written.length, { ...second });
fs.writeFileSync(LAYOUT, right.replaceAll('\n', '\r\n'));
const crlf = await portal.dryRun(model, given({ known }));
check('nor with CRLF lines in the layout', !crlf.written.length && !crlf.problems.length, crlf);
fs.writeFileSync(LAYOUT, right);

// ── changed by hand ──
fs.appendFileSync(at('src/app/shell.tsx'), '\n// mine\n');
fs.mkdirSync(at('src/custom'), { recursive: true });
fs.writeFileSync(at('src/custom/Weather.tsx'), 'export default () => null;\n');
const edited = await portal.dryRun(model, given({ known }));
check('a file changed by hand is a conflict, one of the developer is none', JSON.stringify(edited.conflicts) === '["src/app/shell.tsx"]' && !edited.removed.length, edited);
const forced = await portal.dryRun(model, given({ known, force: true }));
check('--force writes over it', !forced.conflicts.length && JSON.stringify(forced.written) === '["src/app/shell.tsx"]', forced);
known = await portal.write(model, given({ known, force: true }));

// ── mistakes in the layout file ──
const lineOf = (text, part) => text.split('\n').findIndex((l) => l.includes(part)) + 1;
async function wrong(label, change, { what, fix, on }) {
  const text = change(right);
  if (text === right) { check(`${label}: the fixture is as the layout has it`, false); return; }
  fs.writeFileSync(LAYOUT, text);
  const { problems, written, conflicts } = await portal.dryRun(model, given({ known }));
  const found = problems.find((p) => p.what.includes(what));
  check(label, found && found.file === 'portal.layout.yaml' && found.fix.includes(fix) && found.line === lineOf(text, on) && !written.length && !conflicts.length, { wanted: [lineOf(text, on), what, fix], problems });
}
await wrong('a column there is not', (t) => t.replace('columns: [number, state, customer, total, creationDate], sort: -creationDate }\n    detail:', 'columns: [number, state, custmer, total, creationDate], sort: -creationDate }\n    detail:'),
  { what: 'tidak ada "custmer"', fix: 'mungkin maksudnya customer', on: 'custmer' });
await wrong('a page there is not, in the menu', (t) => t.replace('party.organization, party.individual] }', 'party.organisation, party.individual] }'), { what: 'tidak ada "party.organisation"', fix: 'party.organization', on: 'party.organisation' });
await wrong('settings of a page there is not', (t) => t.replace('  catalog.category: {', '  catalog.kategori: {'), { what: 'tidak ada "catalog.kategori"', fix: 'mungkin maksudnya catalog.category', on: 'catalog.kategori:' });
await wrong('a page in the menu that is hidden as well', (t) => t.replace('hidden: [', 'hidden: [bill.customerBill, '), { what: '"bill.customerBill" juga ada di shell.menu', fix: 'hapus dari hidden', on: 'hidden: [' });
await wrong('a key nobody knows', (t) => t.replace('  aboutApi: false', '  aboutApi: false\n  colour: red'), { what: 'kunci "colour" tidak dikenal', fix: 'hapus', on: 'colour: red' });
await wrong('a value nobody knows', (t) => t.replace('\nshell:\n  navigation: left', '\nshell:\n  navigation: under'), { what: 'nilainya tidak dikenal', fix: 'left', on: 'navigation: under' });
await wrong('something in one of the looks', (t) => t.replace('title: Pesanan selesai, where: { state: completed }', 'title: Pesanan selesai, where: { state: complete }'), { what: 'tidak ada "complete"', fix: 'completed', on: 'state: complete }' });
await wrong('no YAML', (t) => t.replace('shell:\n  navigation: left\n  aboutApi', 'shell:\n  navigation: [left\n  aboutApi'), { what: 'YAML tidak bisa dibaca', fix: '', on: 'aboutApi: false' });
await wrong('a layout of another kind of app', (t) => t.replace('neudela-layout/v2\nkind', 'neudela-layout/v1\nkind'), { what: 'apiVersion', fix: '', on: 'apiVersion: neudela-layout/v1' });
fs.writeFileSync(LAYOUT, right.replace('blocks: [{ block: tasks }]', 'blocks: [{ block: custom, component: Weather }]'));
const custom = await portal.dryRun(model, given({ known }));
check('a block of the developer is known by its file in src/custom', !custom.problems.length, custom.problems);

// ── the first layout ──
fs.rmSync(LAYOUT);
const bare = await portal.dryRun(model, given({ known }));
check('without a layout file the first one is made, and announced', bare.notes.length === 1 && bare.notes[0].includes('portal.layout.yaml belum ada') && !fs.existsSync(LAYOUT), bare.notes);
known = await portal.write(model, given({ known }));
const starter = fs.readFileSync(LAYOUT, 'utf8');
const after = await portal.dryRun(model, given({ known }));
check('it is written beside solution.yaml, once', /apiVersion: neudela-layout\/v2/.test(starter) && !after.notes.length && !after.written.length, after);

// ── what run asks before it builds ──
const asked = { ...given({ known }), work: path.join(ROOT, 'run'), app: 'penjualan', asked: () => null, once: async () => { throw new Error('something was started'); } };
fs.mkdirSync(asked.work, { recursive: true });
const refusal = async (m, g) => { try { await portal.start(m, g); return null; } catch (e) { return e; } };
check('an application without a portal starts at once', await refusal(none, asked) === null);
const packages = await refusal(model, asked);
check('without its packages run says so, with the command that installs them', packages?.constructor.name === 'Refusal' && /belum terpasang/.test(packages.what) && /npm ci --prefix .*portal/.test(packages.fix) && /--no-portal/.test(packages.fix), packages?.stack);
fs.mkdirSync(at('node_modules/vite'), { recursive: true });
fs.writeFileSync(at('node_modules/vite/package.json'), '{ "version": "0.0.1" }');
const older = await refusal(model, asked);
check('and so with those of another version', /belum lengkap atau versinya lain/.test(older?.what), older?.stack);
fs.rmSync(at('node_modules'), { recursive: true });

// ── the portal is taken out ──
fs.mkdirSync(at('dist'), { recursive: true });
fs.writeFileSync(at('dist/index.html'), 'built');
const gone = await portal.dryRun(none, given({ known }));
check('without the line in solution.yaml everything that was made goes', gone.removed.length === Object.keys(known).length && !gone.written.length && !gone.conflicts.length, { removed: gone.removed.length, known: Object.keys(known).length });
check('and is forgotten', await portal.write(none, given({ known })) === null);
const left = files().map((f) => path.relative(out, path.join(f.parentPath, f.name)).split(path.sep).join('/'));
check('what was built goes as well; what the developer wrote stays', JSON.stringify(left) === '["portal/src/custom/Weather.tsx"]', left);

fs.rmSync(ROOT, { recursive: true, force: true });
console.log(failures ? `${failures} of ${passed + failures} checks failed` : `PASS  ${passed} checks of the step portal (${first.written.length} files)`);
process.exit(failures ? 1 : 0);
