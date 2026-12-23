#!/usr/bin/env node
/**
 * neudela layout gate (static, no install): spec/layout.yaml from the generator.
 *
 *   node fe-neudela/tools/neudela-layout-check.mjs            check
 *   node fe-neudela/tools/neudela-layout-check.mjs --update   regenerate specs/fe-neudela/tmf620.yaml and the portal
 *
 *   1. every TMF in the IR cache that yields a neudela spec gets a starter layout that is
 *      deterministic and passes the checker the app runs;
 *   2. the checker rejects what would break an app (unknown, duplicate, hidden required…);
 *   3. fe-spec never overwrites a layout, fe-gen emit never overwrites the app's;
 *   4. results/fe-neudela/product-catalog-portal == fe-spec (+ overrides) + fe-gen scaffold of
 *      specs/fe-neudela/tmf620.*.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import yaml from 'js-yaml';
import { CLI, DOCUMENTS, GENERATORS, IR_CACHE, RESULTS, SPECS } from '../../shared/paths.mjs';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';
import { checkLayoutText, starterLayout } from '../src/layout.mjs';
import { loadSpecFile } from '../src/loadSpec.mjs';

const UPDATE = process.argv.includes('--update');
const SPEC = path.join(SPECS, 'fe-neudela', 'tmf620.yaml');
const OVERRIDES = path.join(SPECS, 'fe-neudela', 'tmf620.overrides.yaml');
const LAYOUT = path.join(SPECS, 'fe-neudela', 'tmf620.layout.yaml');
const PORTAL = path.join(RESULTS, 'fe-neudela', 'product-catalog-portal');
const KEEP = new Set(['node_modules', 'dist', 'package-lock.json', 'README.md', '.env.local']);

let failures = 0;
const check = (label, problems) => {
  if (problems.length === 0) return console.log(`PASS  ${label}`);
  failures += 1;
  return console.log(`FAIL  ${label}\n        ${problems.slice(0, 12).join('\n        ')}`);
};
const cli = (...args) => execFileSync(process.execPath, [CLI, ...args], { cwd: GENERATORS, encoding: 'utf8' });
const lf = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function tree(dir, base = dir, out = new Map()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (dir === base && KEEP.has(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) tree(abs, base, out);
    else out.set(path.relative(base, abs).split(path.sep).join('/'), lf(abs));
  }
  return out;
}

// 1. starter layouts
let count = 0;
let arranged = 0;
let skipped = 0;
const bad = [];
for (const file of fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json')).sort()) {
  let spec;
  try {
    ({ spec } = emitNeudelaSpec(JSON.parse(fs.readFileSync(path.join(IR_CACHE, file), 'utf8'))));
  } catch {
    skipped += 1;
    continue; // no page to generate for this API: not a layout matter
  }
  const text = starterLayout(spec);
  count += 1;
  if (yaml.load(text).pages) arranged += 1;
  if (text !== starterLayout(spec)) bad.push(`${file}: two runs differ`);
  for (const p of checkLayoutText(text, spec)) bad.push(`${file}: ${p}`);
}
if (count === 0) bad.push('no spec was generated');
check(`starter layout valid and deterministic for ${count} specs (${arranged} arrange at least one page; ${skipped} without a page)`, bad);

// 2. negatives, on the real layout
const spec = loadSpecFile(SPEC);
const base = lf(LAYOUT);
check('specs/fe-neudela/tmf620.layout.yaml is valid', checkLayoutText(base, spec));
const rejects = (label, expected, change) => {
  const layout = yaml.load(base);
  change(layout.pages.productOffering, layout);
  const problems = checkLayoutText(yaml.dump(layout), spec);
  check(`rejects ${label}`, problems.some((p) => p.includes(expected)) ? [] : [`expected "${expected}", got: ${problems.join(' | ') || 'no problem'}`]);
};
rejects('an unknown field', '"nama" does not exist', (p) => p.form.sections[0].fields.push('nama'));
rejects('a field placed twice', '"name" is placed more than once', (p) => p.form.sections[1].fields.push('name'));
rejects('a hidden required field', '"name" is required', (p) => { p.form.sections[0].fields.shift(); p.form.hidden = ['name']; });
rejects('a span over 12', 'must be <= 12', (p) => { p.form.sections[0].fields[0].span = 13; });
rejects('a column used twice', 'must NOT have duplicate items', (p) => { p.list.columns.push('name'); });
rejects('unplaced fields under unplaced: error', 'not placed: ', (p) => { p.form.unplaced = 'error'; });
rejects('a tab key of a collection that keeps its own tab', '"policy" is placed more than once', (p) => { p.detail.tabs = [{ key: 'policy', label: 'X', show: ['agreement'] }]; });
rejects('an unknown page', '"produk" is not a resource page', (_p, l) => { l.pages.produk = {}; });
rejects('an unknown menu page', '"produk" does not exist', (_p, l) => { l.shell.menu[0].pages.push('produk'); });

// form.rules: every rule on a field it cannot mean anything for, and every limit that contradicts
// itself or the API
const rejectsRule = (label, expected, rules, page = 'productOffering') => rejects(`a rule: ${label}`, expected, (_p, l) => { l.pages[page].form.rules = rules; });
rejectsRule('of an unknown field', '"nama": there is no such field', { nama: { required: true } });
rejectsRule('of an unknown field in a list', '"categoryItems.nama": there is no such field', { 'categoryItems.nama': { required: true } });
rejectsRule('nobody knows', 'must NOT have additional properties', { name: { panjang: 5 } });
rejectsRule('without a limit', 'must NOT have fewer than 1 properties', { name: {} });
rejectsRule('maxLength on a relation', 'maxLength is no rule for a ref field', { productSpecification: { maxLength: 5 } });
rejectsRule('min on a text', 'min is no rule for a text field', { name: { min: 1 } });
rejectsRule('any on a checkbox', 'required is no rule for a boolean field (it has none)', { isBundle: { required: true } });
rejectsRule('uniqueBy on an object', 'uniqueBy is no rule for a group field', { validFor: { uniqueBy: ['startDateTime'] } });
rejectsRule('unique inside a list', 'unique only works for a field of the record itself', { 'productOfferingTermItems.name': { unique: 'error' } });
rejectsRule('unique: true', 'must be equal to one of the allowed values', { name: { unique: true } });
rejectsRule('more characters than the service stores', 'maxLength 300: the service stores 255 characters at most', { name: { maxLength: 300 } });
rejectsRule('minLength over maxLength', 'minLength is more than what fits', { name: { minLength: 9, maxLength: 5 } });
rejectsRule('a pattern without a message', 'must have property message when property pattern is present', { statusReason: { pattern: '^x' } });
rejectsRule('a pattern that is no regular expression', 'pattern: Invalid regular expression', { statusReason: { pattern: '(', message: 'x' } });
rejectsRule('min over max', 'min is more than max', { percentage: { min: 9, max: 1 } }, 'productOfferingPrice');
rejectsRule('a day for a number', 'min: a number is needed', { percentage: { min: 'today' } }, 'productOfferingPrice');
rejectsRule('a number for a day', 'min: a day, 2026-01-31 or today is needed', { 'validFor.startDateTime': { min: 5 } });
rejectsRule('a list of half an entry', 'max: a list has 1 entry or more', { categoryItems: { max: 0.5 } });
rejectsRule('notBefore something elsewhere', 'notBefore: "name" is not next to it', { 'validFor.endDateTime': { notBefore: 'name' } });
rejectsRule('notBefore itself', 'notBefore: "endDateTime" is not another date field', { 'validFor.endDateTime': { notBefore: 'endDateTime' } });
rejectsRule('an order of unknown fields', 'order: "end" is not one of its fields', { validFor: { order: ['startDateTime', 'end'] } });
rejectsRule('an order of texts', 'order: only dates, or only numbers, can be compared', { price: { order: ['unit', 'value'] } }, 'productOfferingPrice');
rejectsRule('uniqueBy a relation itself', 'uniqueBy: a relation is told apart by its id: "category.id"', { categoryItems: { uniqueBy: ['category'] } });
rejectsRule('uniqueBy an unknown field', 'uniqueBy: "nama" is not a field of its entries', { categoryItems: { uniqueBy: ['nama'] } });
rejects('a hidden field a rule requires', 'form.hidden: "description" is required', (p) => {
  p.form.sections[0].fields = p.form.sections[0].fields.filter((f) => f !== 'description');
  p.form.hidden = ['description'];
  p.form.rules = { description: { required: true } };
});
const accepts = (label, rules, page = 'productOffering') => {
  const layout = yaml.load(base);
  layout.pages[page].form.rules = rules;
  check(`accepts a rule: ${label}`, checkLayoutText(yaml.dump(layout), spec));
};
accepts('a day as YAML writes it, and today', { 'validFor.startDateTime': { min: 'today', max: '2030-12-31' } });
accepts('in a list, in an object of a list', { 'productOfferingTermItems.duration.amount': { min: 1 }, productOfferingTermItems: { max: 5, uniqueBy: ['name'] } });
accepts('generated rules taken away', { validFor: { order: false }, categoryItems: { uniqueBy: false } });
check('accepts form.rules on a page nobody arranged', checkLayoutText(base.replace(/^pages:$/m, 'pages:\n  importJob: { form: { rules: { path: { maxLength: 10 } } } }').replace(/^  importJob: \{ statusField.*$/m, ''), spec));
check('a day in the YAML stays a text', checkLayoutText(base.replace('        name: { maxLength: 100, unique: warning }', '        validFor.startDateTime: { min: 2026-01-31 }'), spec));

// 3 + 4. through the CLI
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neudela-layout-'));
try {
  const specFile = path.join(tmp, 'tmf620.yaml');
  const mine = `${base}# mine\n`;
  fs.writeFileSync(path.join(tmp, 'tmf620.layout.yaml'), mine);
  cli('fe-spec', '--component', path.join(DOCUMENTS, 'tmf620', '5.0.0'), '--ui', 'neudela', '--overrides', OVERRIDES, '--out', specFile);
  check('fe-spec keeps an existing layout', lf(path.join(tmp, 'tmf620.layout.yaml')) === mine ? [] : ['the file changed']);
  if (UPDATE) fs.copyFileSync(specFile, SPEC);
  check('fe-spec == specs/fe-neudela/tmf620.yaml', lf(specFile) === lf(SPEC) ? [] : ['differs — run with --update after reviewing']);

  cli('fe-gen', 'scaffold', '--spec', SPEC, '--out', path.join(tmp, 'out'));
  const app = path.join(tmp, 'out', path.basename(PORTAL));
  const generated = tree(app);
  fs.appendFileSync(path.join(app, 'spec', 'layout.yaml'), '# mine\n');
  cli('fe-gen', 'emit', '--spec', SPEC, '--out', app);
  check('fe-gen emit keeps the layout of the app', lf(path.join(app, 'spec', 'layout.yaml')).endsWith('# mine\n') ? [] : ['the file changed']);

  if (UPDATE) {
    const before = fs.existsSync(PORTAL) ? tree(PORTAL) : new Map();
    for (const rel of before.keys()) if (!generated.has(rel)) fs.rmSync(path.join(PORTAL, rel));
    // only what differs: a dev server running there restarts on a new vite.config.ts
    const changed = [...generated].filter(([rel, content]) => before.get(rel) !== content);
    for (const [rel, content] of changed) {
      fs.mkdirSync(path.dirname(path.join(PORTAL, rel)), { recursive: true });
      fs.writeFileSync(path.join(PORTAL, rel), content);
    }
    console.log(`      wrote ${path.basename(PORTAL)} (${changed.length} of ${generated.size} files changed)`);
  }
  if (fs.existsSync(PORTAL)) {
    const current = tree(PORTAL);
    const names = new Set([...generated.keys(), ...current.keys()]);
    check(`fe-gen scaffold == results/fe-neudela/${path.basename(PORTAL)} (${generated.size} files)`, [...names].filter((f) => generated.get(f) !== current.get(f)).sort().map((f) => `differs: ${f}`));
  } else {
    console.log('SKIP  results/fe-neudela/product-catalog-portal not present');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `${failures} failure(s)` : 'all neudela layout checks passed');
process.exit(failures ? 1 : 0);
