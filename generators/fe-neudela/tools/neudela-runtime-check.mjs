#!/usr/bin/env node
/**
 * What a generated app sends and how it reads the answers: the app's own functions, no browser.
 *
 *   node fe-neudela/tools/neudela-runtime-check.mjs
 *
 *   1. The TMF620 product offering form: the request of a create and of an edit, attribute by attribute.
 *   2. Every example record in the corpus, through every edit form: saving without a change sends
 *      nothing, and taking one element out of a list sends the others exactly as the service had them.
 *   3. What the service refuses lands on the right field: Go and NestJS wording, elements of lists.
 *   4. Values in words.
 */
import fs from 'node:fs';
import path from 'node:path';
import { IR_CACHE, SPECS } from '../../shared/paths.mjs';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';
import { loadSpecFile } from '../src/loadSpec.mjs';
import { runtime } from './runtime.mjs';

const { buildPatch, buildPayload, changedMeanwhile, fieldPaths, notKept, valuesFromRecord } = await runtime('resource/payload.ts');
const { emptyGroups, emptyItem } = await runtime('resource/values.ts');
const { fieldFor, serverProblems } = await runtime('resource/serverErrors.ts');
const { summarize } = await runtime('resource/summarize.ts');
const { ApiError } = await runtime('service/index.ts');
const { searchLookup } = await runtime('service/lookupService.ts');
const { leftAlone, lengthOf, listProblem, problemWith, repeats, tooFew } = await runtime('resource/rules.ts');
const { findTwin } = await runtime('resource/twins.ts');
const { withRules } = await runtime('layout/rules.ts');

let passed = 0;
const failed = [];
const ordered = (v) => {
  if (Array.isArray(v)) return v.map(ordered);
  return v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v;
};
const text = (v) => JSON.stringify(ordered(v));
function is(label, actual, expected) {
  if (text(actual) === text(expected)) passed += 1;
  else failed.push(`${label}\n          got      ${text(actual)?.slice(0, 400)}\n          expected ${text(expected)?.slice(0, 400)}`);
}
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

// ── 1. the product offering form ──

const app = loadSpecFile(path.join(SPECS, 'fe-neudela', 'tmf620.yaml')).app;
const form = app.pages.productOffering.config.form;
const untouched = emptyItem(form.fields);
const item = (list, values) => ({ ...emptyItem(form.fields.find((f) => f.name === list).item.fields), ...values });
const create = (values) => buildPayload(form, { ...untouched, ...values });

const minimal = create({ name: ' Fiber ', lifecycleStatus: 'Active' });
is('create: only what was filled in, plus the time', without(minimal, 'lastUpdate'), { '@type': 'ProductOffering', name: 'Fiber', lifecycleStatus: 'Active' });
is('create: lastUpdate is now', Math.abs(Date.now() - Date.parse(minimal.lastUpdate)) < 5000, true);
is('create: a ticked box is true, an unticked one false, an untouched one not sent',
  (({ isBundle, isSellable }) => ({ isBundle, isSellable }))(create({ isBundle: false })), { isBundle: false });
is('create: an object is sent with what it has', create({ validFor: { startDateTime: '2026-01-01T00:00:00.000Z', endDateTime: '' } }).validFor, { startDateTime: '2026-01-01T00:00:00.000Z' });
is('create: an empty object is not sent', 'validFor' in create({}), false);
is('create: a relation to this API', create({ productSpecification: { id: 'spec-1', name: 'Fiber' } }).productSpecification,
  { id: 'spec-1', name: 'Fiber', '@type': 'ProductSpecificationRef', '@referredType': 'ProductSpecification' });
is('create: a relation with attributes of its own',
  create({ productOfferingRelationshipItems: [item('productOfferingRelationshipItems', { productOfferingRelationship: { id: 'o-1', name: 'Base' }, relationshipType: 'requires' })] }).productOfferingRelationship,
  [{ id: 'o-1', name: 'Base', '@type': 'ProductOfferingRelationship', '@referredType': 'ProductOffering', relationshipType: 'requires' }]);
is('create: numbers and an object inside a list element',
  create({ productOfferingTermItems: [item('productOfferingTermItems', { name: '24 months', duration: { amount: '24', units: 'month' } })] }).productOfferingTerm,
  [{ '@type': 'ProductOfferingTerm', name: '24 months', duration: { amount: 24, units: 'month' } }]);
is('create: a list element left empty is not sent', 'productOfferingTerm' in create({ productOfferingTermItems: [item('productOfferingTermItems', {})] }), false);

const offers = app.mock.resources.find((r) => r.path === '/productOffering').items;
const bundle = offers.find((o) => o.name === 'Family Bundle');
const opened = (f, record) => ({ ...emptyItem(f.fields), ...valuesFromRecord(f, record) });
const edit = (record, change) => {
  const before = opened(form, record);
  return buildPatch(form, record, before, { ...before, ...change });
};
is('edit: true to false', edit({ ...bundle, isBundle: true }, { isBundle: false }), { isBundle: false });
is('edit: a cleared text is null', edit(bundle, { statusReason: '' }), { statusReason: null });
is('edit: a cleared relation is null', edit(offers[0], { productSpecification: { id: '', name: '' } }), { productSpecification: null });
is('edit: an emptied list is []', edit(bundle, { categoryItems: [] }), { category: [] });
const values = opened(form, bundle);
const swapped = values.bundledProductOfferingItems.map((x, i) => (i === 0 ? { ...x, bundledProductOffering: { id: 'o-9', name: 'Other' } } : x));
is('edit: another record takes nothing over from the old one, the relation keeps its attributes', edit(bundle, { bundledProductOfferingItems: swapped }).bundledProductOffering[0],
  { id: 'o-9', name: 'Other', '@type': 'BundledProductOffering', '@referredType': 'ProductOffering', bundledProductOfferingOption: bundle.bundledProductOffering[0].bundledProductOfferingOption });

is('edit: an object the form shows nothing of stays', edit({ ...bundle, validFor: { note: 'x' } }, { name: 'New' }), { name: 'New' });
is('edit: a cleared object is null', edit(bundle, { validFor: { startDateTime: '', endDateTime: '' } }), { validFor: null });
is('edit: one end of a period cleared, the whole object is sent', edit(bundle, { validFor: { startDateTime: bundle.validFor.startDateTime, endDateTime: '' } }).validFor, without(bundle.validFor, 'endDateTime'));

// a price can be written into an offering instead of referred to
const inline = { ...bundle, productOfferingPrice: [{ name: 'Setup', price: { unit: 'IDR', value: 5 }, '@type': 'ProductOfferingPrice' }, { price: { unit: 'IDR', value: 7 } }] };
is('edit: a value without an id is shown by its name, or by what it says', opened(form, inline).productOfferingPriceItems.map((x) => x.productOfferingPrice.name.replace(/\s/g, ' ')), ['Setup', 'Price: IDR 7']);
is('edit: …and left alone', edit(inline, { statusReason: 'x', productOfferingPriceItems: [...opened(form, inline).productOfferingPriceItems, item('productOfferingPriceItems', { productOfferingPrice: { id: 'p-1', name: 'New' } })] }).productOfferingPrice.slice(0, 2), inline.productOfferingPrice);

is('conflict: only what both changed', changedMeanwhile(form, { name: 'Mine', description: 'Mine' }, bundle, { ...bundle, description: 'Theirs', statusReason: 'Theirs' }), ['description']);
is('conflict: the order of keys is no change', changedMeanwhile(form, { validFor: null }, { validFor: { a: 1, b: 2 } }, { validFor: { b: 2, a: 1 } }), []);
is('saved: a relation the service dropped, and a value it replaced', notKept(form,
  { name: 'A', statusReason: 'x', isBundle: false, productSpecification: { id: '1' }, category: [{ id: '1' }, { id: '2' }], lastUpdate: 'now', '@type': 'P' },
  { name: 'A', statusReason: 'y', category: [{ id: '1' }] }), ['statusReason', 'productSpecification', 'category']);
is('saved: another record than the one picked', notKept(form, { productSpecification: { id: '2' } }, { productSpecification: { id: '1', name: 'Old' } }), ['productSpecification']);
is('saved: the same moment written differently is kept', notKept(app.pages.exportJob.config.form, { completionDate: '2026-12-01T03:00:00.000Z' }, { completionDate: '2026-12-01T10:00:00+07:00' }), []);

// ── 2. every example record, through its edit form ──

let records = 0;
let lists = 0;
for (const file of fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json')).sort()) {
  const spec = file.startsWith('tmf620') ? { app } : emitNeudelaSpec(JSON.parse(fs.readFileSync(path.join(IR_CACHE, file), 'utf8'))).spec;
  for (const [key, page] of Object.entries(spec.app.pages)) {
    const f = page.config?.form;
    if (!f?.edit) continue;
    const service = spec.app.services.find((s) => s.name === page.service);
    for (const record of spec.app.mock.resources.find((r) => r.path === service.path)?.items ?? []) {
      const where = `${file.slice(0, 6)} ${key} ${record.name ?? record.id}`;
      const start = opened(f, record);
      records += 1;
      is(`${where}: saving without a change sends nothing`, buildPatch(f, record, start, structuredClone(start)), {});
      for (const [attribute, node] of Object.entries(f.payload)) {
        if (!('array' in node) || !f.edit.payload.includes(attribute) || !Array.isArray(record[attribute]) || record[attribute].length === 0) continue;
        lists += 1;
        // a new element at the end: the ones the service had go back as they were
        const added = buildPatch(f, record, start, { ...start, [node.array]: [...start[node.array], start[node.array][0]] })[attribute] ?? [];
        record[attribute].forEach((had, i) => is(`${where}: ${attribute}[${i}] goes back as it was`, added[i], had));
      }
    }
  }
}

// ── 3. refusals ──

const refused = (status, message) => new ApiError(status === 422 ? 'missing-reference' : 'validation', '', { status, detail: message });
const paths = fieldPaths(form, {
  ...untouched,
  name: 'x',
  categoryItems: [{ category: { id: '', name: '' } }, { category: { id: 'c-1', name: 'One' } }, { category: { id: 'c-2', name: 'Two' } }],
  productOfferingTermItems: [item('productOfferingTermItems', { name: 'a', duration: { amount: '1', units: '' } })],
});
const placed = (status, message) => serverProblems(refused(status, message)).map((p) => [fieldFor(p.attribute, paths) ?? null, p.message]);
is('refused: every problem of one message on its own field', placed(400, 'name is required; lifecycleStatus must be one of: a, b'),
  [['name', 'This field is required.'], ['lifecycleStatus', 'Choose one of: a, b.']]);
is('refused: an element of a list, counting only what was sent', placed(400, 'category[1].id must be a string'), [['categoryItems.2.category.id', 'Must be a string.']]);
is('refused: an object inside an element', placed(400, 'productOfferingTerm[0].duration.amount must be an integer'), [['productOfferingTermItems.0.duration.amount', 'Must be an integer.']]);
is('refused: a list as a whole', placed(400, 'category must contain at least 1 item(s)'), [['categoryItems.root', 'Add at least 1.']]);
is('refused: an attribute without a field of its own goes to what holds it', placed(400, 'category[0].@type is required'), [['categoryItems.1.category.id', 'This field is required.']]);
is('refused: relations that are gone (422)', placed(422, '[productSpecification references s 1, which does not exist serviceCandidate references c-1, which does not exist]'),
  [['productSpecification.id', 'This record no longer exists. Pick another one.'], ['serviceCandidate.id', 'This record no longer exists. Pick another one.']]);
is('refused: NestJS wording', placed(400, 'name should not be empty; category.0.id must be a string'), [['name', 'This field is required.'], ['categoryItems.1.category.id', 'Must be a string.']]);
is('refused: a message about no attribute', placed(400, 'request body has trailing data'), [[null, 'Has trailing data.']].map(([f]) => [f, serverProblems(refused(400, 'request body has trailing data'))[0].message]));
is('refused: anything else is not about fields', serverProblems(new ApiError('exists', '', { status: 409, detail: 'x already exists' })), []);

const definition = emitNeudelaSpec(JSON.parse(fs.readFileSync(path.join(IR_CACHE, 'tmf704-4.0.0.ir.json'), 'utf8'))).spec.app.pages.testCase.config.form;
is('a required object left empty is reported on its first field', emptyGroups(definition.fields, emptyItem(definition.fields)).map((p) => p.path.split('.')[0]), ['testCaseDefinition']);

// ── 4. values in words ──

const says = (label, value, expected) => is(`in words: ${label}`, summarize(value).replace(/[\u00a0\u2009\u202f]/g, ' '), expected);
says('money', { unit: 'USD', value: 12.5, '@type': 'Money' }, '$12.50');
says('money in something that is no currency', { unit: 'points', value: 12 }, '12 points');
says('a period', { startDateTime: '2026-01-01T00:00:00Z', endDateTime: '2026-12-31T00:00:00Z' }, 'Jan 1 – Dec 31, 2026');
says('an open period', { startDateTime: '2026-01-01T00:00:00Z' }, 'From Jan 1, 2026');
says('a quantity', { amount: 24, units: 'month' }, '24 month');
says('a reference', { id: '7', href: '/x/7', name: 'Gold', '@referredType': 'SLA' }, 'Gold');
says('a list, one per line', [{ value: 100, unitOfMeasure: 'Mbps', isDefault: true }, { value: 300, unitOfMeasure: 'Mbps', isDefault: false }], '100 Mbps (default)\n300 Mbps');
says('a named thing with more', { name: 'Color', regex: '.*', extensible: true }, 'Color (regex: .*, extensible)');
says('an entry that only has an id to go by', { id: '110', relationshipType: 'bundles', '@type': 'X' }, '110 (relationship type: bundles)');
says('a long list', [1, 2, 3, 4, 5, 6, 7], '1\n2\n3\n4\n5\n+2 more');
says('nothing', [{}, null, ''], '');

// ── 5. picking from another service ──

const policies = { noun: 'policies', service: 'Policy Management', baseUrl: 'http://policy.test', basePath: '/tmf-api/policyManagement/v5', path: '/policy', queryParam: 'name', labelField: 'name', valueField: 'id', limit: 20 };
/** What a lookup makes of a service that answers like this; the time limit is over after `limit` ms. */
async function lookedUp(answer, { config = policies, query = '', limit = 1000, giveUp } = {}) {
  const real = { fetch: globalThis.fetch, timeout: AbortSignal.timeout };
  AbortSignal.timeout = () => {
    const over = new AbortController();
    setTimeout(() => over.abort(new DOMException('', 'TimeoutError')), limit); // Node does not wait for the real one
    return over.signal;
  };
  globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
    if (answer) resolve(answer(url, init));
  });
  try {
    const request = new AbortController();
    if (giveUp) setTimeout(() => request.abort(), giveUp);
    return await searchLookup(config, query, request.signal);
  } catch (err) {
    return err.reason ?? err.name;
  } finally {
    globalThis.fetch = real.fetch;
    AbortSignal.timeout = real.timeout;
  }
}
const asked = [];
is('lookup: options of another service', await lookedUp((url, init) => { asked.push([url, Object.keys(init)]); return Response.json([{ id: 7, name: 'Roaming' }]); }, { query: ' roam ' }), [{ id: '7', name: 'Roaming' }]);
is('lookup: …asked by name, and without the key of this app', asked, [['http://policy.test/tmf-api/policyManagement/v5/policy?limit=20&name=roam', ['signal']]]);
is('lookup: a service that never answers is unavailable', await lookedUp(null, { limit: 20 }), 'unavailable');
is('lookup: a search the user typed past is no error', await lookedUp(null, { giveUp: 20 }), 'AbortError');
is('lookup: a refusal is unavailable', await lookedUp(() => new Response('', { status: 503 })), 'unavailable');
is('lookup: a service nobody set up', await lookedUp(null, { config: { ...policies, baseUrl: undefined } }), 'unconfigured');

// ── 6. what a field accepts ──

const text255 = { kind: 'text', maxLength: 5, minLength: 2, required: { message: 'Name it.' } };
const verdicts = (field, ...values) => values.map((v) => problemWith(field, v));
is('rules: a text, at its limits', verdicts(text255, 'ab', 'abcde', ' abcde ', 'a', 'abcdef', ' '), [null, null, null, 'Use at least 2 characters.', 'Use 5 characters or fewer (1 too many).', 'Name it.']);
is('rules: an emoji is one character, as in the database', [lengthOf('👍🏽'), lengthOf('é'), lengthOf('👍')], [2, 1, 1]);
is('rules: an optional field may be empty', verdicts({ kind: 'text', minLength: 2, pattern: { regex: '^x', message: 'x' } }, '', '  '), [null, null]);
is('rules: a pattern, with its message', verdicts({ kind: 'text', pattern: { regex: '^[A-Z0-9-]+$', message: 'Capitals only.' } }, 'FA-100', 'fa-100', 'FA 100'), [null, 'Capitals only.', 'Capitals only.']);
is('rules: a URL', verdicts({ kind: 'url' }, 'https://a.test/x', 'ftp://a.test', 'a.test').map((x) => !!x), [false, true, true]);
const percent = { kind: 'number', min: 0, max: 100 };
is('rules: a number within limits', verdicts(percent, '0', '100', '-0.5', '100.1', '1e1', '1,5'), [null, null, 'Enter a number from 0 to 100.', 'Enter a number from 0 to 100.', null, 'Enter a number.']);
is('rules: a number with one limit', [problemWith({ kind: 'number', min: 1 }, '0'), problemWith({ kind: 'number', max: 9 }, '10')], ['Enter 1 or more.', 'Enter 9 or less.']);
is('rules: a whole number', verdicts({ kind: 'number', integer: true }, '3', '3.0', '3.5'), [null, null, 'Enter a whole number.']);
is('rules: not below the number next to it', [['5', '5'], ['4', '5'], ['4', '']].map(([v, low]) => problemWith({ kind: 'number', notBefore: { field: 'low', message: 'Too low.' } }, v, { low })), [null, 'Too low.', null]);
const day = (d, t = '00:00:00') => new Date(`${d}T${t}`).toISOString();
const end = { kind: 'date', notBefore: { field: 'start', message: 'Before the start.' } };
is('rules: an end on the day of the start, whatever the hour', problemWith(end, day('2026-01-05'), { start: day('2026-01-05', '10:00:00') }), null);
is('rules: an end before the start', problemWith(end, day('2026-01-04'), { start: day('2026-01-05') }), 'Before the start.');
is('rules: an end without a start', [problemWith(end, day('2026-01-04'), { start: '' }), problemWith(end, day('2026-01-04'))], [null, null]);
is('rules: days within limits', verdicts({ kind: 'date', min: '2026-01-10', max: '2026-01-20' }, day('2026-01-10'), day('2026-01-20'), day('2026-01-09'), day('2026-01-21')), [null, null, 'Choose Jan 10, 2026 or later.', 'Choose Jan 20, 2026 or earlier.']);
const now = new Date();
const daysAway = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n).toISOString();
is('rules: from today on', verdicts({ kind: 'date', min: 'today' }, daysAway(0), daysAway(1), daysAway(-1)), [null, null, 'Choose today or later.']);
is('rules: JSON of the right shape', [['object', '{}'], ['object', '[]'], ['array', '[1]'], ['array', '{'], ['object', 'null']].map(([jsonType, v]) => !problemWith({ kind: 'json', jsonType }, v)), [true, false, true, false, false]);
is('rules: a required choice, a box that needs no answer', [problemWith({ kind: 'enum', required: { message: 'Pick one.' } }, ''), problemWith({ kind: 'boolean' }, false)], ['Pick one.', null]);

const pick = (id, more = {}) => ({ category: { id, name: `Category ${id}` }, ...more });
const twice = (list, uniqueBy) => [...repeats(list, uniqueBy)];
is('doubles: each later one points at the first', twice([pick('1'), pick('2'), pick('1'), pick('1')], ['category.id']), [[2, 0], [3, 0]]);
is('doubles: ids are compared as they are, names are not', [twice([pick('a'), pick('A')], ['category.id']), twice([{ name: 'Fiber  Home' }, { name: ' fiber home ' }], ['name'])], [[], [[1, 0]]]);
is('doubles: an entry still empty is none', twice([pick(''), pick('')].map((x) => ({ ...x, category: { id: '', name: '' } })), ['category.id']), []);
is('doubles: the same relation in another role is another one', twice([pick('1', { role: 'owner' }), pick('1', { role: 'user' }), pick('1', { role: 'Owner' })], ['category.id', 'role']), [[2, 0]]);
is('doubles: objects and lists count, their origin does not', twice([{ name: 'x', per: { a: '1', b: '2' }, __source: 1 }, { name: 'x', per: { b: '2', a: '1' }, __source: 2 }, { name: 'x', per: { a: '1', b: '3' } }], ['name', 'per']), [[1, 0]]);
is('doubles: a value in place of a relation goes by its name', twice([{ category: { id: '', name: 'Setup' } }, { category: { id: '', name: 'Other' } }, { category: { id: '', name: 'Setup' } }], ['category.id']), [[2, 0]]);
is('doubles: none where nothing tells entries apart', twice([pick('1'), pick('1')], undefined), []);
is('list: at least and at most', [
  tooFew({ path: 'category.id', count: 2, message: 'Two, please.' }, [pick('1'), pick('')].map((x, i) => (i ? { category: { id: '', name: '' } } : x))),
  tooFew({ path: ['a', 'b'], message: 'One.' }, [{ a: '', b: 'x' }]),
  listProblem({ maxItems: 1 }, [1, 2]),
  listProblem({ maxItems: 2 }, [1, 2]),
], ['Two, please.', null, 'Keep at most 1.', null]);
is('edit: what was left alone is not checked', [
  leftAlone({ name: 'x', list: [{ a: 1 }] }, { name: 'y', list: [{ a: 1 }] }, 'list.0.a'),
  leftAlone({ name: 'x', list: [{ a: 1 }] }, { name: 'y', list: [{ a: 1 }] }, 'name'),
  leftAlone(null, { name: '' }, 'name'),
  leftAlone({ from: '1', to: '2' }, { from: '3', to: '2' }, 'to', 'from'),
], [true, false, false, false]);

// every sample record fits the rules derived from its API
const EXCUSED = [ // examples of the OAS itself
  /^tmf622 productOrder \S+ requestedCompletionDate/, // done before it starts
  /^tmf642 unGroupAlarm \S+ correlatedAlarmItems/, // the same alarm twice
  /^tmf921 intent \S+ characteristicItems\.\d+\.value/, // a boolean where the IR, and so the service, has boolean[]
];
const misfits = [];
for (const file of fs.readdirSync(IR_CACHE).filter((f) => f.endsWith('.ir.json')).sort()) {
  const spec = file.startsWith('tmf620') ? { app } : emitNeudelaSpec(JSON.parse(fs.readFileSync(path.join(IR_CACHE, file), 'utf8'))).spec;
  for (const [key, page] of Object.entries(spec.app.pages)) {
    const f = page.config?.form;
    const service = spec.app.services.find((s) => s.name === page.service);
    for (const record of (f && spec.app.mock.resources.find((r) => r.path === service.path)?.items) ?? []) {
      const walk = (fields, values, where) => fields.forEach((x) => {
        const v = values[x.name];
        const at = `${file.slice(0, 6)} ${key} ${record.name ?? record.id} ${where}${x.name}`;
        const note = (problem) => { if (problem) misfits.push(`${at}: ${problem}`); };
        if (x.kind === 'group') walk(x.fields, v, `${where}${x.name}.`);
        else if (x.item) {
          note(listProblem(x, v ?? []));
          (v ?? []).forEach((entry, i) => walk(x.item.fields, entry, `${where}${x.name}.${i}.`));
        } else if (x.kind !== 'ref' && String(v ?? '') !== '') note(problemWith(x, v, values));
      });
      walk(f.fields, opened(f, record), '');
    }
  }
}
is('rules: every sample record keeps them', misfits.filter((m) => !EXCUSED.some((e) => e.test(m))).slice(0, 5), []);
is('rules: …and what is excused is still needed', EXCUSED.filter((e) => !misfits.some((m) => e.test(m))).map(String), []);

// ── 7. the rules of spec/layout.yaml ──

const ruled = (rules) => withRules(form, rules).fields;
const fieldOf = (fields, name) => fields.find((f) => f.name === name);
is('layout rules: on a text', (({ maxLength, unique, required }) => ({ maxLength, unique, required }))(fieldOf(ruled({ statusReason: { maxLength: 10, unique: 'error', required: 'Say why.' } }), 'statusReason')), { maxLength: 10, unique: 'error', required: { message: 'Say why.' } });
is('layout rules: the form itself stays as it was', [fieldOf(form.fields, 'name').unique, fieldOf(form.fields, 'name').maxLength], [undefined, 255]);
is('layout rules: a list needs entries, and takes no more than', (({ minItems, maxItems, section }) => ({ minItems, maxItems, required: section.required, hint: section.hint }))(fieldOf(ruled({ categoryItems: { min: 2, max: 3 } }), 'categoryItems')),
  { minItems: { path: ['category.id'], count: 2, message: 'Add at least 2.' }, maxItems: 3, required: true, hint: 'At least 2' });
is('layout rules: a required list', fieldOf(ruled({ categoryItems: { required: true } }), 'categoryItems').minItems.message, 'Add at least 1.');
is('layout rules: doubles allowed again', [fieldOf(form.fields, 'categoryItems').uniqueBy, fieldOf(ruled({ categoryItems: { uniqueBy: false } }), 'categoryItems').uniqueBy], [['category.id'], undefined]);
const period = (rules) => fieldOf(fieldOf(ruled(rules), 'validFor').fields, 'endDateTime').notBefore;
is('layout rules: the order of a period, given and taken away', [period({})?.field, period({ validFor: { order: false } }), period({ validFor: { order: ['startDateTime', 'endDateTime'] } })],
  ['startDateTime', undefined, { field: 'startDateTime', message: 'This can’t come before “Start date time”.' }]);
is('layout rules: deep in a list', fieldOf(fieldOf(fieldOf(ruled({ 'productOfferingTermItems.duration.amount': { min: 1 } }), 'productOfferingTermItems').item.fields, 'duration').fields, 'amount').min, 1);
is('layout rules: a required object opens and says so', (({ required, hint, collapsed }) => ({ required, hint, collapsed }))(fieldOf(ruled({ validFor: { required: true } }), 'validFor')), { required: { message: 'This field is required.' }, hint: 'Required', collapsed: false });

// ── 8. a record of the same name ──

/** A service with these names; it answers `filter` as the generated ones do. */
const directory = (names, asked = []) => async ({ limit, filter }) => {
  asked.push(filter);
  const exact = /==\s*'(.*)'\)\]$/.exec(filter);
  const near = /=~\/(.*)\/i\)\]$/.exec(filter);
  const wanted = (exact ?? near)[1].replace(/\\(.)/g, '$1');
  const found = names.map((name, i) => ({ id: `r-${i}`, name })).filter((r) => (exact ? r.name === wanted : r.name.toLowerCase().includes(wanted.toLowerCase())));
  return { data: found.slice(0, limit), total: found.length };
};
const crowd = Array.from({ length: 80 }, (_, i) => `Fiber ${i}`);
is('twin: whatever the letters and spaces', await findTwin(directory(['Mobile', 'Fiber Home']), 'name', ' fiber  home '), { id: 'r-1', value: 'Fiber Home' });
is('twin: a longer name is another one', await findTwin(directory(['Fiber Home 100']), 'name', 'Fiber Home'), null);
is('twin: not the record itself', await findTwin(directory(['Fiber Home']), 'name', 'Fiber Home', { exceptId: 'r-0' }), null);
is('twin: behind a full page of longer names', await findTwin(directory([...crowd, 'Fiber']), 'name', 'Fiber'), { id: 'r-80', value: 'Fiber' });
const asks = [];
is('twin: characters with a meaning of their own', [await findTwin(directory(["50% (new) it's a/b"], asks), 'name', "50% (new) it's a/b"), asks], [{ id: 'r-0', value: "50% (new) it's a/b" }, ["$[?(@.name=~/50% \\(new\\) it's a\\/b/i)]"]]);

console.log(`${passed} checks passed: ${records} records through their edit form, ${lists} lists`);
for (const f of failed.slice(0, 20)) console.log(`FAIL  ${f}`);
if (failed.length > 20) console.log(`… ${failed.length - 20} more`);
console.log(failed.length ? `${failed.length} failure(s)` : 'all neudela runtime checks passed');
process.exit(failed.length ? 1 : 0);
