#!/usr/bin/env node
/**
 * neudela layout gate (static, no install): spec/layout.yaml from the generator.
 *
 *   node fe-neudela/tools/neudela-layout-check.mjs            check
 *   node fe-neudela/tools/neudela-layout-check.mjs --update   regenerate specs/fe-neudela/tmf620.yaml and the portal
 *
 *   1. every TMF in the IR cache that yields a neudela spec gets a starter layout that is
 *      deterministic and passes the checker the app runs, and a schema for its own names;
 *   2. the checker rejects what would break an app (unknown, duplicate, hidden required…), and the
 *      blocks, controls and rules of tools/layoutRegistry.mjs each have what they need;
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
import Ajv2020 from 'ajv/dist/2020.js';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';
import { checkLayoutText, layoutFile, layoutNames, starterLayout } from '../src/layout.mjs';
import { loadSpecFile } from '../src/loadSpec.mjs';
import { BLOCKS, FIELDS, RULES, SETTINGS } from '../template/files/tools/layoutRegistry.mjs';
import { layoutSchema } from '../template/files/tools/layoutSchema.mjs';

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
    if (abs === path.join(base, 'src', 'custom')) continue; // the developer's
    if (e.isDirectory()) tree(abs, base, out);
    else out.set(path.relative(base, abs).split(path.sep).join('/'), lf(abs));
  }
  return out;
}

if (UPDATE) cli('fe-spec', '--component', path.join(DOCUMENTS, 'tmf620', '5.0.0'), '--ui', 'neudela', '--overrides', OVERRIDES, '--no-layout', '--out', SPEC);
const spec = loadSpecFile(SPEC);

/** What an editor says about a layout of the TMF620 app, with the schema of that app. */
const ajv = new Ajv2020({ allErrors: true, strict: false, discriminator: true });
const inEditor = ajv.compile(layoutSchema(layoutNames(spec)));
const editorSays = (layout) => (inEditor(layout) ? [] : inEditor.errors.map((e) => `in an editor: ${e.instancePath}: ${e.message}`));

// 1. starter layouts
let count = 0;
let arranged = 0;
let skipped = 0;
const bad = [];
for (const file of fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json')).sort()) {
  let generated;
  try {
    ({ spec: generated } = emitNeudelaSpec(JSON.parse(fs.readFileSync(path.join(IR_CACHE, file), 'utf8'))));
  } catch {
    skipped += 1;
    continue; // no page to generate for this API: not a layout matter
  }
  const text = starterLayout(generated);
  count += 1;
  const { home, ...pages } = yaml.load(text).pages;
  if (Object.keys(pages).length) arranged += 1;
  if (!home) bad.push(`${file}: no Overview`);
  if (text !== starterLayout(generated)) bad.push(`${file}: two runs differ`);
  for (const p of checkLayoutText(text, generated)) bad.push(`${file}: ${p}`);
  if (!ajv.validateSchema(layoutSchema(layoutNames(generated)))) bad.push(`${file}: its schema: ${ajv.errorsText(ajv.errors)}`);
}
if (count === 0) bad.push('no spec was generated');
check(`starter layout valid and deterministic for ${count} specs (each with an Overview, ${arranged} arrange another page; ${skipped} APIs without a page)`, bad);

// 2. negatives, on the real layout
const base = lf(LAYOUT);
check('specs/fe-neudela/tmf620.layout.yaml is valid', checkLayoutText(base, spec));
check('…also in an editor, which knows the names of the app', editorSays(yaml.load(base, { schema: yaml.CORE_SCHEMA })));
check('the registry: every kind of field names settings and rules there are', Object.entries(FIELDS).flatMap(([kind, f]) => [
  ...f.settings.filter((s) => !(s in SETTINGS)).map((s) => `${kind}: setting ${s}`),
  ...f.rules.filter((r) => !(r in RULES)).map((r) => `${kind}: rule ${r}`),
  ...f.controls.filter((c) => !SETTINGS.control.schema.enum.includes(c)).map((c) => `${kind}: control ${c}`),
]));
check('the registry: every block names the properties it needs', Object.entries(BLOCKS).flatMap(([name, b]) => (b.required ?? []).filter((p) => !(p in b.props)).map((p) => `${name}: ${p}`)));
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
rejects('another place to go after a create', 'must be equal to one of the allowed values (record, list)', (p) => { p.form.afterCreate = 'home'; });
rejects('a page about the API that is neither there nor not', 'must be boolean', (_p, l) => { l.shell.aboutApi = 'no'; });
rejects('a way to sign out that is no address', 'must match pattern', (_p, l) => { l.shell.account = { signOut: 'javascript:alert(1)' }; });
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

// rows, conditions, controls, the Overview
const OFFER = 'productOffering';
rejects('rows next to areas', 'rows and areas say the same thing', (p) => { p.detail.areas = { top: [{ block: 'stats' }] }; });
rejects('rows next to sections', 'rows and sections say the same thing', (p) => { p.form.rows = [[{ sections: [{ key: 'x', title: 'X', fields: ['description'] }] }]]; });
rejects('columns behind tabs', 'tabs show one section at a time', (p) => { p.form.rows = [[{ sections: p.form.sections }]]; delete p.form.sections; });
rejects('a column without a width', 'must have required property', (p) => { p.detail.rows = [[{ span: 6 }]]; });
rejects('a size nobody knows', 'must NOT have additional properties (xl)', (p) => { p.detail.rows[1][0].span = { xl: 6 }; });
rejects('a block nobody knows', 'value of tag "block" must be in oneOf (chart)', (p) => { p.detail.rows[0][0].blocks.push({ block: 'chart' }); });
rejects('a block without what it needs', "must have required property 'source'", (p) => { p.detail.rows[0][0].blocks.push({ block: 'collection' }); });
rejects('a block of the Overview on a record', 'value of tag "block" must be in oneOf (metric)', (p) => { p.detail.rows[0][0].blocks.push({ block: 'metric', page: OFFER }); });
rejects('a list that is not there', '"harga" does not exist', (p) => { p.detail.rows[0][0].blocks.push({ block: 'collection', source: 'harga' }); });
rejects('one list in two places', '"productOfferingPrice" is placed more than once', (p) => { p.detail.rows[0][0].blocks.push({ block: 'collection', source: 'productOfferingPrice' }); });
rejects('a column a list does not have', '"harga" does not exist', (p) => { p.detail.collections.productOfferingPrice.columns = ['harga']; });
rejects('an order by nothing', '"nama" does not exist', (p) => { p.list.sort = '-nama'; });
rejects('a page of 7 rows', 'must be equal to one of the allowed values (5, 10, 25, 50)', (p) => { p.list.pageSize = 7; });

const rejectsCondition = (label, expected, showWhen, of = 'policyItems') => rejects(`showWhen: ${label}`, expected, (p) => {
  for (const s of p.form.sections) s.fields = s.fields.map((f) => ((f.field ?? f) === of ? { field: of, showWhen } : f));
});
rejectsCondition('about a field that is not there', '"nama" does not exist', { field: 'nama', filled: true });
rejectsCondition('without a test', 'one test is needed: equals, not, filled', { field: 'isBundle' });
rejectsCondition('with two tests', 'one test is needed: equals, not, filled', { field: 'isBundle', equals: true, filled: true });
rejectsCondition('a text for a box', 'equals: true or false is needed', { field: 'isBundle', equals: 'ya' });
rejectsCondition('a value the choice does not have', '"Aktif" is not one of its options', { field: 'lifecycleStatus', equals: 'Aktif' });
rejectsCondition('a number for a text', 'a text is needed: put "1" in quotes', { field: 'statusReason', equals: 1 });
rejectsCondition('the value of a relation', 'equals cannot be asked of a ref field, only filled', { field: 'productSpecification', equals: 'x' });
rejectsCondition('on a field the API requires', '"name" is required by the API', { field: 'isBundle', equals: true }, 'name');
rejectsCondition('on itself', 'showWhen goes in a circle: policyItems → policyItems', { field: 'policyItems', filled: true });
rejects('showWhen: in a circle', 'showWhen goes in a circle', (p) => {
  p.form.sections[0].fields = p.form.sections[0].fields.map((f) => ({ description: { field: 'description', showWhen: { field: 'validFor', filled: true } }, validFor: { field: 'validFor', showWhen: { field: 'description', filled: true } } })[f] ?? f);
});
rejects('showWhen: on a section with a field the API requires', '"name" is required by the API', (p) => { p.form.sections[0].showWhen = { field: 'isBundle', equals: true }; });
rejects('showWhen: of a block, about nothing', '"nama" does not exist', (p) => { p.detail.rows[1][0].blocks[1].showWhen = { field: 'nama', filled: true }; });

const rejectsControl = (label, expected, controls, page = OFFER) => rejects(`a control: ${label}`, expected, (_p, l) => { l.pages[page].form.controls = controls; l.pages[page].form.rules = {}; });
rejectsControl('of an unknown field', '"nama": there is no such field', { nama: { label: 'x' } });
rejectsControl('nobody knows', 'must be equal to one of the allowed values', { name: { control: 'slider' } });
rejectsControl('for another kind of field', 'segmented is no control for a number field (input)', { percentage: { control: 'segmented' } }, 'productOfferingPrice');
rejectsControl('a choice without options', 'radio is no control for a text field (input, textarea); it needs options', { statusReason: { control: 'radio' } });
rejectsControl('options for a box', 'options is no setting for a boolean field', { isBundle: { options: ['ya'] } });
rejectsControl('an option the API refuses', 'options: "Aktif" is not a value of the API', { lifecycleStatus: { options: ['Aktif'] } });
rejectsControl('an option twice', 'options: "a" is there more than once', { statusReason: { options: ['a', 'a'] } });
rejectsControl('an option that does not fit', 'the service stores 255 characters at most', { statusReason: { options: ['x'.repeat(256)] } });
rejectsControl('a default that is no option', 'default: "Aktif" is not one of its options', { lifecycleStatus: { default: 'Aktif' } });
rejectsControl('a default for a relation', 'default is no setting for a ref field', { productSpecification: { default: 'x' } });
rejectsControl('a default for a day', 'default: a day, 2026-01-31 or today, is needed', { 'validFor.startDateTime': { default: 'besok' } });
rejectsControl('a default for an object', 'default: a value per field is needed', { validFor: { default: 'today' } });
rejectsControl('a default for an object, of a field it does not have', 'default: mulai: is not one of its fields', { validFor: { default: { mulai: 'today' } } });
rejects('a rule for the text a choice no longer is', 'maxLength is no rule for a enum field (required)', (p) => { p.form.controls = { statusReason: { options: ['a'] } }; p.form.rules = { statusReason: { maxLength: 5 } }; });

const rejectsHome = (label, expected, ...blocks) => rejects(`the Overview: ${label}`, expected, (_p, l) => { l.pages.home = { rows: [[{ blocks }]] }; });
rejectsHome('without rows', 'must NOT have fewer than 1 items');
rejectsHome('a page that is not there', '"produk" does not exist', { block: 'metric', page: 'produk' });
rejectsHome('an attribute a page does not have', '"warna" does not exist', { block: 'breakdown', page: OFFER, by: 'warna' });
rejectsHome('a value an attribute never has', '"Aktif" does not exist', { block: 'metric', page: OFFER, where: { lifecycleStatus: ['Active', 'Aktif'] } });
rejectsHome('the latest of records without a lastUpdate', '"importJob" has no lastUpdate; say what makes a record recent with by', { block: 'recent', page: 'importJob' });
rejectsHome('the latest by something that is no date', '"name" does not exist', { block: 'recent', page: OFFER, by: 'name' });
rejectsHome('a block of a record', 'value of tag "block" must be in oneOf (stats)', { block: 'stats' });
rejectsHome('a link to nowhere', 'a page or a url is needed', { block: 'links', items: [{ label: 'x' }] });
rejectsHome('an address without a name', 'a url needs a label', { block: 'links', items: [{ url: 'https://example.com' }] });
rejectsHome('an address that is none', 'must match pattern', { block: 'links', items: [{ url: 'example.com', label: 'x' }] });

const rejectsTheme = (label, expected, theme) => rejects(`a theme: ${label}`, expected, (_p, l) => { l.theme = theme; });
rejectsTheme('nobody knows', 'must be equal to one of the allowed values (neudela, ocean, forest, mono)', { preset: 'sunset' });
rejectsTheme('without anything', 'must NOT have fewer than 1 properties', {});
rejectsTheme('a colour by its name', 'must match pattern', { primary: 'blue' });
rejectsTheme('a button nobody sees', '#ffffff is almost white', { primary: '#ffffff' });
rejectsTheme('corners in px', 'must be equal to one of the allowed values (none, sm, md, lg, xl)', { radius: '10px' });
rejectsTheme('a card that is a circle', 'must be equal to one of the allowed values (none, sm, md, lg, xl)', { components: { card: { radius: 'full' } } });
rejectsTheme('a component nobody knows', 'must NOT have additional properties (tabs)', { components: { tabs: { radius: 'sm' } } });
rejectsTheme('a font that is not in the list', 'must be equal to one of the allowed values', { font: 'Comic Sans MS' });
rejectsTheme('a font without its stylesheet', "must have required property 'stylesheet'", { font: { name: 'Acme Sans' } });
rejectsTheme('a stylesheet over http', 'must match pattern', { font: { name: 'Acme Sans', stylesheet: 'http://example.com/a.css' } });
rejectsTheme('a token neudela does not have', 'neudela has no token "--color-canvas"', { tokens: { light: { '--color-canvas': '#fff' } } });
rejectsTheme('more than one value in a token', 'must match pattern', { tokens: { light: { '--color-bg': '#fff; } body { display: none' } } });
rejectsTheme('a token that loads something', 'must match pattern', { tokens: { light: { '--color-bg': 'url(https://example.com/a.png)' } } });

const acceptsLayout = (label, change) => {
  const layout = yaml.load(base);
  change(layout.pages.productOffering, layout);
  check(`accepts ${label}`, [...checkLayoutText(yaml.dump(layout), spec), ...editorSays(layout)]);
};
acceptsLayout('every block a record can have', (p) => {
  p.detail.rows = [[{ span: { base: 12, md: 6, lg: 4 }, sticky: true, blocks: [
    { block: 'stats' }, { block: 'key-value', title: 'x', items: ['id'], display: 'grid' }, { block: 'entity-rows', source: 'category', limit: 3, showWhen: { field: 'productSpecification', filled: true } },
    { block: 'collection', source: 'policy' }, { block: 'timeline' }, { block: 'text', title: 'x', text: 'y' }, { block: 'custom', component: 'Anything', props: { a: [1] } },
  ] }]];
});
acceptsLayout('every block the Overview can have', (_p, l) => {
  l.pages.home = { rows: [[{ blocks: [
    { block: 'metric', page: OFFER, where: { lifecycleStatus: ['Active'], name: 'x' }, note: 'x' }, { block: 'breakdown', page: OFFER, by: 'lifecycleStatus', values: ['Active', 'Retired'] }, { block: 'recent', page: 'importJob', by: 'creationDate', limit: 3 },
    { block: 'links', items: [{ page: OFFER, create: true }, { url: 'https://example.com', label: 'x', note: 'y' }] }, { block: 'text', text: 'y' }, { block: 'custom', component: 'Anything' },
  ] }]] };
});
acceptsLayout('every part of a theme', (_p, l) => {
  l.theme = {
    preset: 'ocean', primary: '#2563EB', neutral: 'brand', radius: 'none', density: 'roomy', font: 'Plus Jakarta Sans',
    components: { button: { radius: 'full' }, field: { radius: 'sm' }, card: { radius: 'xl', shadow: 'lg', border: false }, badge: { radius: 'md' }, table: { striped: true, lines: 'none' }, topbar: { tone: 'brand' }, sidebar: { tone: 'tint' } },
    tokens: { light: { '--color-bg-canvas': '#f6f8fb', '--shadow-sm': '0 1px 3px rgba(16, 24, 40, .1)' }, dark: { '--color-border': 'var(--slate-700)' } },
  };
});
acceptsLayout('a font of your own', (_p, l) => { l.theme = { font: { name: 'Acme Sans', stylesheet: '/fonts/acme.css' } }; });
acceptsLayout('a control for every kind of field', (p, l) => {
  p.form.controls = {
    name: { label: 'x', hint: 'x', placeholder: 'x', default: 'x' }, statusReason: { control: 'segmented', options: ['a', { value: 'b', label: 'B', hint: 'x' }], default: 'b' }, lifecycleStatus: { control: 'radio-cards', options: ['Active'], default: 'Active' },
    description: { control: 'textarea', rows: 6 }, isBundle: { control: 'yes-no', default: false }, isSellable: { control: 'checkbox' }, productSpecification: { hint: 'x' }, validFor: { label: 'x', collapsed: true, default: { startDateTime: 'today' } }, categoryItems: { label: 'x', hint: 'x' },
  };
  p.form.rules = { statusReason: { required: true }, isBundle: { required: 'Say it.' } };
  l.pages.productOfferingPrice.form.controls = { percentage: { default: 5 }, 'price.unit': { options: ['IDR', 'USD'], default: 'IDR' } };
});

// 3 + 4. through the CLI
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neudela-layout-'));
try {
  const specFile = path.join(tmp, 'tmf620.yaml');
  const mine = `${base}# mine\n`;
  fs.writeFileSync(path.join(tmp, 'tmf620.layout.yaml'), mine);
  cli('fe-spec', '--component', path.join(DOCUMENTS, 'tmf620', '5.0.0'), '--ui', 'neudela', '--overrides', OVERRIDES, '--out', specFile);
  check('fe-spec keeps an existing layout', lf(path.join(tmp, 'tmf620.layout.yaml')) === mine ? [] : ['the file changed']);
  check('fe-spec == specs/fe-neudela/tmf620.yaml', lf(specFile) === lf(SPEC) ? [] : ['differs — run with --update after reviewing']);

  cli('fe-gen', 'scaffold', '--spec', SPEC, '--out', path.join(tmp, 'out'));
  const app = path.join(tmp, 'out', path.basename(PORTAL));
  const generated = tree(app);
  const own = path.join(app, 'src', 'custom', 'Mine.tsx');
  fs.appendFileSync(path.join(app, 'spec', 'layout.yaml'), '# mine\n');
  fs.mkdirSync(path.dirname(own));
  fs.writeFileSync(own, '// mine\n');
  cli('fe-gen', 'emit', '--spec', SPEC, '--out', app);
  check('fe-gen emit keeps the layout of the app', lf(path.join(app, 'spec', 'layout.yaml')).endsWith('# mine\n') ? [] : ['the file changed']);
  check('…and its own components (src/custom)', fs.existsSync(own) && lf(own) === '// mine\n' ? [] : ['the file changed']);
  // copied back from an app, by an editor that writes Windows line ends
  const back = layoutFile(mine).replaceAll('\n', '\r\n');
  check('a layout names its schema once', layoutFile(back) === back && layoutFile(mine).endsWith(mine) && layoutFile(mine) !== mine ? [] : [layoutFile(back).slice(0, 160)]);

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
