#!/usr/bin/env node
/**
 * What a generated app sends and how it reads the answers: the app's own functions, no browser.
 *
 *   node fe-neudela/tools/neudela-runtime-check.mjs
 *
 *   1. The TMF620 product offering form: the request of a create and of an edit, attribute by attribute.
 *   2. Every example record in the corpus, through every edit form: saving without a change sends
 *      nothing, and taking one element out of a list sends the others exactly as the service had them.
 *   3. What the service refuses lands on the right field: codes, Go and NestJS wording, elements of lists.
 *   4. Values in words.
 *   5. Picking from another service, what a field accepts, records of the same name.
 *   6. What spec/layout.yaml makes of a page: what a form is shown in, rows, conditions, controls and
 *      starting values; the counts of the Overview.
 *   7. The theme: text made from any main colour can be read, in light and dark.
 *   8. Addresses: every place in the app comes back from its address as it was.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { IR_CACHE, NEUDELA_LAB, SPECS } from '../../shared/paths.mjs';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';
import { builtinTemplate, loadSpecFile } from '../src/loadSpec.mjs';
import { runtime } from './runtime.mjs';

const { buildPatch, buildPayload, changedMeanwhile, fieldPaths, notKept, valuesFromRecord } = await runtime('resource/payload.ts');
const { chosenIn, emptyGroups, emptyItem, newItem, optionsIn, withChosen, withoutUnused } = await runtime('resource/values.ts');
const { fieldFor, problemText, serverProblems } = await runtime('resource/serverErrors.ts');
const { loggedText, summarize } = await runtime('resource/summarize.ts');
const { ApiError } = await runtime('service/index.ts');
const { searchLookup } = await runtime('service/lookupService.ts');
const { leftAlone, lengthOf, listProblem, problemWith, repeats, tooFew } = await runtime('resource/rules.ts');
const { findTwin } = await runtime('resource/twins.ts');
const { withRules } = await runtime('layout/rules.ts');
const { valueLabels, withControls } = await runtime('layout/controls.ts');
const { itemsOf, only, spansOf } = await runtime('layout/arrange.ts');
const { hiddenFields, holds } = await runtime('layout/conditions.ts');
const { arrangeDetail } = await runtime('layout/detail.ts');
const { arrangeForm } = await runtime('layout/form.ts');
const { containerOf, selfArranged } = await runtime('layout/container.ts');
const { arrangeList } = await runtime('layout/list.ts');
const { countPerValue, countRecords } = await runtime('pages/overview/records.ts');
const { fromAddress, fromQuery, isUnder, isWebAddress, toAddress, toQuery } = await runtime('resource/address.ts');

/** A module of tools/, which the app shares with the generator. */
const tool = (file) => import(url.pathToFileURL(path.join(NEUDELA_LAB, 'tools', file)).href);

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
// days, hours and points in time: what the user reads by the clock on the wall, and what is sent
const moment = (...parts) => new Date(...parts).toISOString();
const clockForm = {
  fields: [
    { kind: 'datetime', name: 'starts' }, { kind: 'date', dayOnly: true, name: 'day' }, { kind: 'time', name: 'opens' },
    { kind: 'group', name: 'shift', fields: [{ kind: 'datetime', name: 'from' }, { kind: 'time', name: 'until' }] },
    { kind: 'repeatable', name: 'breakItems', item: { fields: [{ kind: 'time', name: 'at' }, { kind: 'date', dayOnly: true, name: 'on' }] } },
  ],
  payload: {
    starts: { from: 'starts', omitEmpty: true }, day: { from: 'day', omitEmpty: true }, opens: { from: 'opens', omitEmpty: true },
    shift: { object: 'shift', item: { from: { from: 'from', omitEmpty: true }, until: { from: 'until', omitEmpty: true } } },
    breaks: { array: 'breakItems', keepWhen: ['at', 'on'], item: { at: { from: 'at', omitEmpty: true }, on: { from: 'on', omitEmpty: true } } },
  },
  edit: { payload: ['starts', 'day', 'opens', 'shift', 'breaks'] },
};
const roster = { starts: '2026-01-31T06:00', day: '2026-01-31', opens: '06:00', shift: { from: '2026-01-31T22:30', until: '05:00' }, breakItems: [{ at: '12:00', on: '2026-02-01' }] };
is('hours: a point in time goes with its zone, a day and an hour as they are', buildPayload(clockForm, roster),
  { starts: moment(2026, 0, 31, 6), day: '2026-01-31', opens: '06:00', shift: { from: moment(2026, 0, 31, 22, 30), until: '05:00' }, breaks: [{ at: '12:00', on: '2026-02-01' }] });
const kept = { starts: '2026-01-31T06:00:30+07:00', day: '2026-01-31', opens: '06:00:00', shift: { from: '2026-01-31T22:30:00Z', until: '05:00' }, breaks: [{ at: '12:00:00', on: '2026-02-01T00:00:00Z', note: 'x' }] };
const read = opened(clockForm, kept);
const wall = (iso) => { const d = new Date(iso); return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'); };
is('hours: read back by the clock of the user, a day never shifts', [read.starts.slice(11), read.day, read.opens, read.shift.from.slice(11), read.breakItems[0].at, read.breakItems[0].on], [wall(kept.starts), '2026-01-31', '06:00', wall(kept.shift.from), '12:00', '2026-02-01']);
is('hours: untouched, nothing is sent', buildPatch(clockForm, kept, read, structuredClone(read)), {});
is('hours: what was left alone in an object or a list goes back as the service wrote it', buildPatch(clockForm, kept, read, { ...read, shift: { ...read.shift, until: '06:00' }, breakItems: [...read.breakItems, { at: '15:00', on: '' }] }),
  { shift: { from: kept.shift.from, until: '06:00' }, breaks: [...kept.breaks, { at: '15:00' }] });
is('hours: one that was cleared', buildPatch(clockForm, kept, read, { ...read, starts: '', opens: '' }), { starts: null, opens: null });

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
is('refused: problems listed one by one, whatever is in their text', serverProblems(new ApiError('validation', '', { status: 400, detail: 'x', problems: [{ path: 'policy[1].id', message: 'must be one of: a; b' }] })), [{ attribute: 'policy[1].id', message: 'Choose one of: a; b.' }]);
// by their codes, whatever the service says in English (be-go/docs/app-contract.md, 8)
const inOurWords = (code, params) => problemText({ path: 'x', message: 'in the words of the service', code, params });
is('refused: by code', [
  ['required'], ['type'], ['type', { type: 'date' }], ['type', { type: 'time' }], ['type', { type: 'date_time' }], ['max-length', { max: '30' }], ['option'],
  ['items-min', { min: '2' }], ['items-max', { max: '5' }], ['taken'], ['reference'], ['choice'], ['status'], ['min', { min: '3' }], ['max', { max: 'today' }], ['min', { min: '06:00' }],
].map((p) => inOurWords(...p)), [
  'This field is required.', 'This value doesn’t fit here.', 'Choose a day.', 'Enter a time, e.g. 06:00.', 'Choose a day and enter a time.', 'Use 30 characters or fewer.', 'Choose one of the options.',
  'Add at least 2.', 'Keep at most 5.', 'Another record already has this value.', 'This record no longer exists. Pick another one.', 'This can’t be chosen here. Pick another one.', 'This can’t be changed any more.',
  'Enter 3 or more.', 'Choose today or earlier.', 'Choose 06:00 or later.',
]);
is('refused: a code nobody knows, and none', [inOurWords('weather'), inOurWords('toString'), problemText({ message: 'is required' })], ['In the words of the service.', 'In the words of the service.', 'This field is required.']);
is('refused: …on their fields', serverProblems(new ApiError('validation', '', { status: 400, detail: 'x', problems: [{ path: 'category[0].id', message: 'references c, which does not exist', code: 'reference' }] })), [{ attribute: 'category[0].id', message: 'This record no longer exists. Pick another one.' }]);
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

const { evaluate } = await runtime('resource/expr.ts');
is('values: a type is told in words', [{ '@referredType': 'ProductOffering' }, { '@type': 'CategoryRef' }, {}].map((r) => evaluate({ pick: ['@referredType', '@type'], empty: 'Policy' }, r)), ['Product offering', 'Category', 'Policy']);
is('values: …where it is asked for as such, it is what it is', evaluate({ path: '@type' }, { '@type': 'CategoryRef' }), 'CategoryRef');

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
const half = { kind: 'datetime', min: '2026-01-10', max: '2026-01-20T18:00', notBefore: { field: 'start', message: 'Before the start.' } };
is('rules: a point in time needs a day and an hour', verdicts(half, '2026-01-15T06:00', '2026-01-15T', 'T06:00', '2026-01-15T6'), [null, 'Enter the time as well, e.g. 06:00.', 'Choose the day as well.', 'Enter the time as well, e.g. 06:00.']);
is('rules: …within limits, of which a day is a whole one', verdicts(half, '2026-01-10T00:00', '2026-01-09T23:59', '2026-01-20T18:00').concat(verdicts({ kind: 'datetime', max: '2026-01-20' }, '2026-01-20T23:59', '2026-01-21T00:00')), [null, 'Choose Jan 10, 2026 or later.', null, null, 'Choose Jan 20, 2026 or earlier.']);
is('rules: …not before another one on the same day', ['2026-01-15T07:00', '2026-01-15T06:59', '2026-01-15T'].map((v) => problemWith(half, v, { start: '2026-01-15T07:00' })).concat(problemWith(half, '2026-01-15T07:00', { start: '2026-01-16T' })), [null, 'Before the start.', 'Enter the time as well, e.g. 06:00.', null]);
is('rules: an hour', verdicts({ kind: 'time', min: '06:00', max: '22:00' }, '06:00', '22:00', '05:59', '22:01', '6', '24:00'), [null, null, 'Choose 06:00 or later.', 'Choose 22:00 or earlier.', 'Enter a time, e.g. 06:00.', 'Enter a time, e.g. 06:00.']);
is('rules: a point in time next to a day: any hour of it is fine', [['2026-01-10T00:00', '2026-01-10'], ['2026-01-09T23:59', '2026-01-10'], ['2026-01-09T23:59', '']].map(([v, start]) => problemWith({ kind: 'datetime', notBefore: { field: 'start', message: 'Before the start.' } }, v, { start })), [null, 'Before the start.', null]);
is('in words: what a log kept', ['true', 'Active: false, Since: 2026-01-31', 'a true story, INS-2026-01-31-7'].map(loggedText), ['Yes', 'Active: No, Since: Jan 31, 2026', 'a true story, INS-2026-01-31-7']);
is('in words: a point in time in a log', loggedText('from 2026-01-31T17:00:00+07:00 on').includes('T17:00'), false);
is('rules: a day that is only a day', verdicts({ kind: 'date', dayOnly: true, min: '2026-01-10', notBefore: { field: 'start', message: 'Before the start.' } }, '2026-01-10', '2026-01-09').concat(problemWith({ kind: 'date', dayOnly: true, notBefore: { field: 'start', message: 'Before the start.' } }, '2026-01-09', { start: '2026-01-10' })), [null, 'Choose Jan 10, 2026 or later.', 'Before the start.']);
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
is('layout rules: a required list, of entries and of choices', [form, withControls(form, { categoryItems: { control: 'checkboxes' } })].map((f) => fieldOf(withRules(f, { categoryItems: { required: true } }).fields, 'categoryItems').minItems.message), ['Add at least 1.', 'Choose at least 1.']);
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

// ── 9. the controls of spec/layout.yaml ──

const looking = (controls, name) => fieldOf(withControls(form, controls).fields, name);
const pickKeys = (o, ...keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
is('controls: a text becomes a choice', pickKeys(looking({ statusReason: { options: ['a', { value: 'b', label: 'B', hint: 'Second' }], control: 'radio-cards', default: 'a' } }, 'statusReason'), 'kind', 'control', 'options', 'default'),
  { kind: 'enum', control: 'radio-cards', options: [{ value: 'a', label: 'a' }, { value: 'b', label: 'B', description: 'Second' }], default: 'a' });
is('controls: a choice keeps the names of the API, in the order that was asked for', looking({ lifecycleStatus: { options: ['Retired', 'Active'] } }, 'lifecycleStatus').options, [{ value: 'Retired', label: 'Retired' }, { value: 'Active', label: 'Active' }]);
is('controls: a dropdown says nothing, it is what a choice looks like', 'control' in looking({ lifecycleStatus: { control: 'dropdown' } }, 'lifecycleStatus'), false);
is('controls: a text as a text area keeps its limit', pickKeys(looking({ statusReason: { control: 'textarea', rows: 5, hint: 'Why?' } }, 'statusReason'), 'kind', 'minRows', 'maxLength', 'helperText'), { kind: 'textarea', minRows: 5, maxLength: 255, helperText: 'Why?' });
is('controls: a text area as a text', pickKeys(looking({ description: { control: 'input' } }, 'description'), 'kind', 'ariaLabel'), { kind: 'text', ariaLabel: 'Description' });
is('controls: a message that named the old label is neutral', looking({ name: { label: 'Offer' } }, 'name').required, { message: 'This field is required.' });
is('controls: …unless a rule has one', fieldOf(withRules(withControls(form, { name: { label: 'Offer' } }), { name: { required: 'Name your offer.' } }).fields, 'name').required, { message: 'Name your offer.' });
is('controls: a period in other words', fieldOf(looking({ 'validFor.startDateTime': { label: 'From' }, 'validFor.endDateTime': { label: 'Until' } }, 'validFor').fields, 'endDateTime').notBefore.message, 'This can’t come before “From”.');
is('controls: yes or no, false is an answer', pickKeys(looking({ isBundle: { control: 'yes-no', default: false, hint: 'x' } }, 'isBundle'), 'control', 'default', 'description'), { control: 'yes-no', default: false, description: 'x' });
is('controls: a list and an object', [looking({ categoryItems: { label: 'Shelves', hint: 'Where it is found.' } }, 'categoryItems'), looking({ validFor: { collapsed: true } }, 'validFor')].map((f) => [f.section?.title, f.helperText, f.collapsed]), [['Shelves', 'Where it is found.', undefined], [undefined, undefined, true]]);
is('controls: the names of values, for the pages around the form', valueLabels({ priceType: { options: ['recurring', { value: 'oneTime', label: 'One-time' }] }, 'price.unit': { options: [{ value: 'IDR', label: 'Rupiah' }] } }), { priceType: { oneTime: 'One-time' } });
const yesNo = { kind: 'boolean', control: 'yes-no', required: { message: 'Say it.' } };
is('controls: a question that needs an answer', [verdicts(yesNo, '', true, false), verdicts({ ...yesNo, required: true }, ''), verdicts({ kind: 'boolean', required: true }, '')], [['Say it.', null, null], ['This field is required.'], [null]]);

is('controls: a scale', pickKeys(withControls(app.pages.productOfferingPrice.config.form, { recurringChargePeriodLength: { control: 'rating' } }).fields.find((f) => f.name === 'recurringChargePeriodLength'), 'kind', 'control', 'integer'), { kind: 'number', control: 'rating', integer: true });
is('controls: a list of choices, and one of entries again', [looking({ categoryItems: { control: 'multi-select' } }, 'categoryItems').control, 'control' in looking({ categoryItems: { control: 'entries' } }, 'categoryItems')], ['multi-select', false]);
const specification = app.pages.productSpecification.config.form;
const fromList = { list: 'productSpecCharacteristicItems', value: 'name', label: 'description' };
is('controls: a text in a list as a choice out of another one', pickKeys(fieldOf(fieldOf(withControls(specification, { 'externalIdentifierItems.owner': { optionsFrom: fromList } }).fields, 'externalIdentifierItems').item.fields, 'owner'), 'kind', 'options', 'optionsFrom'), { kind: 'enum', options: [], optionsFrom: fromList });
is('controls: …which are there once each, by their names or else what they are known by', optionsIn([{ name: 'color', description: 'Its colour' }, { name: ' size ', description: '' }, { name: '', description: 'x' }, { name: 'color', description: 'Twice' }], fromList), [{ value: 'color', label: 'Its colour' }, { value: 'size', label: 'size' }]);

const relation = { kind: 'ref', name: 'category' };
const shelves = [{ category: { id: '1', name: 'One' }, __source: { version: '2' } }, { category: { id: '', name: 'Written out' }, __source: {} }, { category: { id: '2', name: 'Two' } }];
is('choices: those of a list, one in the place of a relation is none', chosenIn(shelves, relation), ['1', '2']);
is('choices: what stays keeps all it had, a new one gets its name', withChosen(shelves, relation, ['1', '3'], (id) => `No. ${id}`), [shelves[1], shelves[0], { category: { id: '3', name: 'No. 3' } }]);
is('choices: of values', withChosen([{ value: 'a' }], { kind: 'enum', name: 'value' }, ['b', 'a'], String), [{ value: 'b' }, { value: 'a' }]);

const started = (controls) => withControls(form, controls).fields;
const today = new Date();
const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).toISOString();
is('defaults: a text, a box, a day, a list left alone', pickKeys(newItem(started({ lifecycleStatus: { default: 'In design' }, isSellable: { default: true }, 'validFor.startDateTime': { default: 'today' } })), 'lifecycleStatus', 'isSellable', 'validFor', 'isBundle', 'categoryItems'),
  { lifecycleStatus: 'In design', isSellable: true, validFor: { startDateTime: midnight, endDateTime: '' }, isBundle: '', categoryItems: [] });
const sendsNew = (controls, values = {}) => {
  const f = withControls(form, controls);
  return without(buildPayload(f, withoutUnused(f.fields, { ...newItem(f.fields), ...values }, () => true)), '@type', 'lastUpdate', 'name', 'lifecycleStatus');
};
is('defaults: an object with nothing but the defaults of its fields was not used', sendsNew({ 'validFor.startDateTime': { default: 'today' } }), {});
is('defaults: …with something else in it they go along', sendsNew({ 'validFor.startDateTime': { default: 'today' } }, { validFor: { startDateTime: midnight, endDateTime: midnight } }), { validFor: { startDateTime: midnight, endDateTime: midnight } });
is('defaults: …with a default of its own it is always there', sendsNew({ validFor: { default: { startDateTime: '2026-01-31' } } }), { validFor: { startDateTime: new Date(2026, 0, 31).toISOString() } });
const withTerm = started({ 'productOfferingTermItems.duration.units': { default: 'month' } });
const term = (more) => ({ ...newItem(fieldOf(withTerm, 'productOfferingTermItems').item.fields), ...more });
is('defaults: the same in a new entry of a list, an old one stays as it is', withoutUnused(withTerm, { ...emptyItem(withTerm), productOfferingTermItems: [term({ name: 'New' }), { ...term({ name: 'Old' }), __source: {} }] }, (v) => 'duration' in v && !('__source' in v))
  .productOfferingTermItems.map((t) => t.duration.units), ['', 'month']);

const clockwork = newItem([{ kind: 'time', name: 'a', default: 'now' }, { kind: 'time', name: 'b', default: '06:00' }, { kind: 'date', dayOnly: true, name: 'c', default: 'today' }, { kind: 'datetime', name: 'd', default: 'now' }, { kind: 'datetime', name: 'e', default: '2026-01-31' }, { kind: 'datetime', name: 'f', default: '2026-01-31T06:00' }, { kind: 'datetime', name: 'g', default: 'todayT17:00' }, { kind: 'datetime', name: 'h', default: 'nextT17:00' }]);
const minutesAgo = (text) => (Date.now() - new Date(text).getTime()) / 60000;
is('defaults: now and today, for hours, days and points in time', [clockwork.d.slice(11) === clockwork.a, clockwork.d.slice(0, 10) === clockwork.c, minutesAgo(clockwork.d) >= 0 && minutesAgo(clockwork.d) < 2, clockwork.b, clockwork.e, clockwork.f, clockwork.g === `${clockwork.c}T17:00`], [true, true, true, '06:00', '2026-01-31T00:00', '2026-01-31T06:00', true]);
is('defaults: the next time it is 17:00 is still to come, within a day', [clockwork.h.slice(10), -minutesAgo(clockwork.h) > 0, -minutesAgo(clockwork.h) <= 25 * 60], ['T17:00', true, true]);

// ── 10. what a form is shown in; rows and conditions of spec/layout.yaml ──

const { containerFor } = await tool('formSize.mjs');
const short = (n) => Array.from({ length: n }, (_, i) => ({ kind: 'text', name: `t${i}`, label: `T${i}` }));
const long = { kind: 'textarea', name: 'long', label: 'Long' };
const object = (...fields) => ({ kind: 'group', name: 'object', label: 'Object', fields });
const entries = (name, fields, more = {}) => ({ kind: 'repeatable', name, section: { title: name }, item: { fields }, ...more });
is('container: by how many inputs there are', [1, 4, 5, 8, 9, 14, 15].map((n) => containerFor(short(n))), ['sm', 'sm', 'md', 'md', 'lg', 'lg', 'page']);
is('container: a day with an hour is two inputs', [2, 3].map((n) => containerFor(Array.from({ length: n }, (_, i) => ({ kind: 'datetime', name: `d${i}`, label: 'D' })))), ['sm', 'md']);
is('container: a long text needs room; the inputs of an object count one by one', [[long], [object(long)], [...short(2), object(...short(3))], [...short(12), object(...short(3))]].map(containerFor), ['md', 'md', 'md', 'page']);
is('container: flat lists; three of them, or a list within a list', [
  [entries('a', short(6))], [entries('a', short(1)), entries('b', short(1))], ['a', 'b', 'c'].map((n) => entries(n, short(1))), [entries('a', [{ kind: 'list', name: 'b', item: { fields: short(1) } }])],
].map(containerFor), ['lg', 'lg', 'page', 'page']);
is('container: a list of choices is one input', containerFor(['a', 'b', 'c'].map((n) => entries(n, short(1), { control: 'checkboxes' }))), 'sm');
const fitting = { mode: 'auto', size: 'auto', navigation: 'scroll', hidden: [] };
const shownIn = (arranged, n, before) => containerOf({ ...fitting, ...arranged }, short(n), before);
is('container: an open dialog only grows, and never becomes a page; a page stays one', [shownIn({}, 5, 'sm'), shownIn({}, 1, 'lg'), shownIn({}, 20, 'md'), shownIn({}, 1, 'page')], ['md', 'lg', 'lg', 'page']);
is('container: what the layout says goes first', [shownIn({ size: 'sm' }, 9), shownIn({ size: 'sm' }, 20), shownIn({ mode: 'dialog' }, 20), shownIn({ mode: 'page' }, 1), shownIn({ navigation: 'steps' }, 1), shownIn({ mode: 'dialog', navigation: 'steps' }, 1)], ['sm', 'page', 'lg', 'page', 'page', 'sm']);
const widths = (fields, container) => itemsOf(selfArranged(fields, container)).map((s) => [s.key, s.fields.map((f) => [f.field, f.spans.md, f.spans.lg].join(' '))]);
is('sections: a small dialog has one column; a wider one more, but not for a long text', [widths([...short(2), long], 'sm'), widths([...short(2), long, object(...short(2))], 'md')],
  [[['fields', ['t0 12 12', 't1 12 12', 'long 12 12']]], [['fields', ['t0 6 4', 't1 6 4', 'long 12 12', 'object 12 12']]]]);
is('sections: a page has what is general, then each object and each list; two small ones side by side', selfArranged([...short(2), object(...short(2)), entries('a', short(1)), entries('b', short(3)), entries('c', short(1), { control: 'checkboxes' })], 'page').map((r) => r.columns.map((c) => c.items.map((s) => `${s.title}: ${s.fields.map((f) => f.field)}`).join())),
  [['General: t0,t1,c'], ['Object: object', 'a: a'], ['b: b']]);

is('widths: a number, from where it counts', [spansOf(6, 'md'), spansOf(6, 'lg'), spansOf(undefined, 'lg')], [{ base: 12, md: 6, lg: 6 }, { base: 12, md: 12, lg: 6 }, { base: 12, md: 12, lg: 12 }]);
is('widths: a size that is not given takes the one below', [spansOf({ base: 6, lg: 3 }, 'lg'), spansOf({ md: 4 }, 'lg')], [{ base: 6, md: 6, lg: 3 }, { base: 12, md: 4, lg: 4 }]);

const met = (condition, ...values) => values.map((v) => holds({ field: 'x', ...condition }, v));
is('condition: a box, an untouched one says no', [met({ equals: true }, true, false, '', undefined), met({ equals: false }, true, false, '', undefined)], [[true, false, false, false], [false, true, true, true]]);
is('condition: a value, or any of several', [met({ equals: 'a' }, 'a', ' a ', 'A', ''), met({ equals: ['a', 'b'] }, 'b', 'c'), met({ equals: 5 }, 5, '5', '50')], [[true, true, false, false], [true, false], [true, true, false]]);
is('condition: not this one', [met({ not: 'a' }, 'a', 'b', ''), met({ not: ['a', 'b'] }, 'b', 'c')], [[false, true, true], [false, true]]);
is('condition: something in it, at any depth', met({ filled: true }, '', 'x', { id: '', name: '' }, { id: '1', name: '' }, [], [{ a: '' }], [{ a: 'x' }], false), [false, true, false, true, false, false, true, true]);
is('condition: nothing in it', met({ filled: false }, '', 'x'), [true, false]);

const isBundle = { field: 'isBundle', equals: true };
const arrangedForm = (sections, more = {}) => arrangeForm(form, { form: { sections, ...more } });
const three = arrangedForm([
  { key: 'a', title: 'A', fields: ['name', 'isBundle', { field: 'statusReason', span: 6, showWhen: { field: 'lifecycleStatus', equals: 'Retired' } }] },
  { key: 'b', title: 'B', showWhen: isBundle, fields: ['bundledProductOfferingItems', 'description'] },
  { key: 'c', title: 'C', fields: [{ field: 'policyItems', showWhen: { field: 'description', filled: true } }] },
], { hidden: ['placeItems'] });
const gone = (values) => [...hiddenFields(itemsOf(three.rows), { ...untouched, ...values })];
is('hidden: a field, a section', [gone({}), gone({ isBundle: true, lifecycleStatus: 'Retired', description: 'x' })], [['statusReason', 'bundledProductOfferingItems', 'description', 'policyItems'], []]);
is('hidden: one that is hidden itself counts as empty', gone({ description: 'x', lifecycleStatus: 'Retired' }), ['bundledProductOfferingItems', 'description', 'policyItems']);
is('form: fields nobody placed come last, hidden ones not at all', (({ key, fields }) => [key, fields.some((f) => f.field === 'placeItems'), fields.some((f) => f.field === 'channelItems')])(itemsOf(three.rows).at(-1)), ['other', false, true]);
is('form: one nobody arranged fits itself', arrangeForm(form, {}), fitting);
is('form: a dialog without a size is the one of the template', [arrangeForm(form, {}, { mode: 'dialog' }), arrangeForm(form, { form: { mode: 'dialog' } }, { mode: 'page' }), arrangeForm(form, {}, { mode: 'dialog', size: 'md' })?.size], [undefined, undefined, 'md']);
const twoColumns = arrangeForm(form, { form: { rows: [[{ span: 8, sections: [{ key: 'a', title: 'A', fields: ['name'] }] }, { span: 4, sticky: true, sections: [{ key: 'b', title: 'B', fields: ['description'] }] }]] } });
is('form: sections in columns', twoColumns.rows[0].columns.map((c) => [c.spans.lg, c.spans.md, !!c.sticky, c.items.map((s) => s.key)]), [[8, 12, false, ['a']], [4, 12, true, ['b']]]);
is('rows: what is left empty is gone, the others keep their place', only([{ columns: [{ items: [3] }] }, { columns: [{ items: [3] }, { items: [1, 2] }] }], (n) => n < 2), [{ key: 1, columns: [{ key: 1, items: [1] }] }]);

const { list: listConfig, detail: detailConfig } = app.pages.productOffering.config;
const record = (detail, template = 'main-aside', more = {}) => arrangeDetail(detailConfig, { ...more, detail }, template);
is('record: the template is two rows', record(undefined).layout.rows.map((r) => [r.template, r.columns.map((c) => [c.area, c.items.map((b) => b.block)])]),
  [[undefined, [[undefined, ['stats']]]], ['main-aside', [['main', ['key-value', 'entity-rows']], ['aside', ['timeline', 'key-value']]]]]);
is('record: areas are the same rows', record({ areas: { main: [{ block: 'entity-rows', source: 'category' }] } }, 'stacked').layout.rows.map((r) => [r.template, r.columns.map((c) => c.items.length)]), [[undefined, [0]], ['stacked', [1, 0]]]);
const inRows = record({
  rows: [[{ span: 7, blocks: [{ block: 'collection', source: 'productOfferingPrice' }, { block: 'key-value', title: 'X', items: ['version'], showWhen: isBundle }] }, { span: 5, blocks: [{ block: 'key-value', title: 'Y', items: ['id'] }, { block: 'text', text: 'Hi' }] }]],
  tabs: [{ key: 'all', label: 'All', show: ['category', 'channel'] }],
  collections: { productOfferingPrice: { view: 'table', columns: ['priceType', 'name'] } },
});
is('record: blocks in columns; a wide one shows its values next to each other', itemsOf(inRows.layout.rows).map((b) => [b.block, b.wide, b.showWhen]), [['collection', undefined, undefined], ['key-value', true, isBundle], ['key-value', false, undefined], ['text', undefined, undefined]]);
is('record: a list that is there as a whole has no tab, links to it lead to the page', [inRows.detail.tabs.some((t) => t.key === 'productOfferingPrice'), inRows.layout.tabOf.productOfferingPrice, inRows.layout.tabOf.channel], [false, 'overview', 'all']);
is('record: its table has the columns that were asked for, one of them flexible', (({ defaultView, columns }) => [defaultView, columns.map((c) => [c.key, c.width === undefined])])(inRows.detail.collections.find((c) => c.tab === 'productOfferingPrice')), ['table', [['priceType', true], ['name', false]]]);
is('record: everything on one page needs no tabs', [record({ rows: [[{ blocks: detailConfig.collections.map((c) => ({ block: 'collection', source: c.tab })) }]] }).layout.onePage, inRows.layout.onePage], [true, undefined]);
is('record: values by the names of the layout', record({ rows: [[{ blocks: [{ block: 'key-value', title: 'S', items: ['lifecycleStatus'] }] }]] }, 'main-aside', { form: { controls: { lifecycleStatus: { options: [{ value: 'Active', label: 'On sale' }] } } } }).layout.rows[0].columns[0].items[0].items[0].value, { oneOf: 'lifecycleStatus', labels: { Active: 'On sale' } });

const asList = (list) => arrangeList(listConfig, { list });
is('list: how it opens', pickKeys(asList({ view: 'cards', pageSize: 25, sort: '-lastUpdate' }), 'view', 'pageSize', 'sort'), { view: 'cards', pageSize: 25, sort: { columnKey: 'lastUpdate', direction: 'desc' } });
is('list: sorted by a column the menu did not have, it has now', [listConfig, asList({ sort: 'version' })].map((l) => l.sortOptions.some((o) => o.key === 'version')), [false, true]);
is('list: nothing asked for, nothing changed', without(asList(undefined), 'columns', 'card'), without(listConfig, 'columns', 'card'));

// ── 11. the counts of the Overview ──

const catalogue = (statuses, log = []) => async (params) => {
  log.push(params);
  const wanted = [...(params.filter ?? '').matchAll(/@\.status=='([^']*)'/g)].map((m) => m[1]);
  const found = statuses.map((status, id) => ({ id, ...(status ? { status } : {}) })).filter((r) => !wanted.length || wanted.includes(r.status));
  return { data: found.slice(0, params.limit), total: found.length };
};
const shares = async (statuses, wanted = [], log) => {
  const { total, counts, rest, restIsEmpty } = await countPerValue(catalogue(statuses, log), 'status', wanted);
  return [total, Object.fromEntries(counts), rest, restIsEmpty];
};
const log = [];
is('count: all, or those with one of these values', [await countRecords(catalogue(['a', 'b', 'a'], log)), await countRecords(catalogue(['a', 'b', 'c'], log), { status: ['a', 'b'] })], [3, 2]);
is('count: …asking for no records', log, [{ limit: 1, fields: 'id' }, { limit: 1, fields: 'id', filter: "$[?((@.status=='a' || @.status=='b'))]" }]);
is('per value: a few records are counted from one answer', [await shares(['a', 'b', 'a', ''], ['a', 'c'], log), log.length], [[4, { a: 2, c: 0, b: 1 }, 1, true], 3]);
const many = [...Array(150).fill('a'), ...Array(30).fill('b'), ...Array(5).fill('z')];
is('per value: many are counted by the service, value by value', await shares(many, ['a', 'b']), [185, { a: 150, b: 30 }, 5, false]);
const questions = [];
const [, common, uncounted] = await shares(Array.from({ length: 300 }, (_, i) => `v${i % 60}`), [], questions);
is('per value: with many values only the most common are asked about', [questions.length, Object.keys(common).length, uncounted], [13, 12, 240]);

// ── 12. the theme of spec/layout.yaml ──

const { NEUDELA, PRESETS, TONES, contrastProblems, paletteOf, recoloured, themeCss, themedPage, tokensOf } = await tool('theme.mjs');
const { contrast, fromLch } = await tool('colour.mjs');
const { palette, colors } = builtinTemplate().template.theme;
const { brand, slate, gray, emerald, amber, red, sky } = palette;
const parts = (scale) => [scale[50], scale[600], scale[500]];
is('theme: it starts from the colours neudela has', NEUDELA, { brand, slate, gray, status: { success: parts(emerald), warning: parts(amber), danger: parts(red), info: parts(sky) } });
is('theme: none, no stylesheet', [undefined, {}, { preset: 'neudela' }].map((t) => themeCss(t)), ['', '', '']);

// neudela's tokens as a stylesheet, from the spec (neudela-yaml-sync.mjs keeps the two the same)
const sheet = (selector, tokens) => `${selector} {${tokens.map(([name, value]) => `${name}: ${value};`).join('')}}`;
const neudela = [
  sheet(':root', [...Object.entries(palette).flatMap(([name, shades]) => Object.entries(shades).map(([step, hex]) => [`--${name}-${step}`, hex])), ...Object.entries(colors).map(([name, [light]]) => [name, light])]),
  sheet('.dark-theme', Object.entries(colors).map(([name, [, dark]]) => [name, dark])),
].join('\n');
const unreadable = (theme) => contrastProblems([neudela, themeCss(theme)]);
is('theme: the measure finds what neudela writes too faint', unreadable({}).filter((p) => /tertiary on --color-bg-surface has/.test(p)), ['light: --color-text-tertiary on --color-bg-surface has a contrast of 2.6, text needs 4.5', 'dark: --color-text-tertiary on --color-bg-surface has a contrast of 3.6, text needs 4.5']);
for (const preset of Object.keys(PRESETS).filter((p) => p !== 'neudela')) is(`theme: ${preset} can be read`, unreadable({ preset }), []);

const mainColours = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].flatMap((h) => [0.12, 0.3, 0.45, 0.6, 0.7, 0.8, 0.93].flatMap((l) => [0, 0.06, 0.15, 0.3].map((c) => fromLch({ l, c, h }))));
const faint = [];
for (const [i, primary] of mainColours.entries()) {
  const theme = { primary, neutral: ['slate', 'gray', 'warm', 'brand'][i % 4] };
  faint.push(...unreadable(theme).map((p) => `${primary}: ${p}`));
  if (tokensOf([neudela, themeCss(theme)]).light['--lab-fill'] !== primary) faint.push(`${primary} is not the colour of the button`);
  const whole = paletteOf(theme);
  for (const [tone, make] of Object.entries(TONES).filter(([, m]) => m)) {
    const bars = make(whole);
    if (Object.keys(bars.light).some((name) => !(name in bars.dark))) faint.push(`${tone}: something light stays in the dark`);
    for (const [mode, t] of Object.entries(bars)) {
      for (const [ink, ...grounds] of [['--color-text-primary', '--color-bg-surface', '--color-bg-surface-hover'], ['--color-text-secondary', '--color-bg-surface', '--color-bg-surface-hover'], ['--color-text-tertiary', '--color-bg-surface'], ['--color-nav-active-text', '--color-nav-active-bg'], ['--color-text-on-primary', '--lab-fill']]) {
        for (const ground of grounds) if (t[ink] && t[ground] && contrast(t[ink], t[ground]) < 4.5) faint.push(`${primary}, ${tone} ${mode}: ${ink} on ${ground}`);
      }
    }
  }
}
is(`theme: ${mainColours.length} main colours, on pages and bars`, faint, []);
is('theme: greys that differ in the dark, until somebody names them', [{ preset: 'forest' }, { preset: 'forest', neutral: 'gray' }].map((t) => { const all = tokensOf([neudela, themeCss(t)]); return all.light['--slate-900'] === all.dark['--slate-900']; }), [false, true]);
is('theme: a token of the preset, and one of your own over it', [{}, { '--color-border': '#333333' }].map((dark) => tokensOf([neudela, themeCss({ preset: 'forest', neutral: 'slate', tokens: { dark } })]).dark['--color-border']), [slate[700], '#333333']);
is('theme: a token of your own that cannot be read is told', unreadable({ primary: '#2563eb', tokens: { dark: { '--color-text-secondary': '#444444' } } }).length > 3, true);

const written = '.a{color:#df7e30;box-shadow:0 0 0 3px #df7e3033!important}.b{background:#0b111e;color:#c3571c}:root{--orange-500:#ea580c}';
is('theme: neudela keeps its orange without another colour', recoloured(written, { radius: 'lg' }), written);
is('theme: colours written out become tokens', recoloured(written, { primary: '#2563eb' }), '.a{color:var(--brand-500);box-shadow:0 0 0 3px color-mix(in srgb, var(--brand-500) 20%, transparent)!important}.b{background:#0b111e;color:var(--brand-600)}:root{--orange-500:#ea580c}');
is('theme: greys too, when they change', recoloured('.b{background:#0b111e}', { neutral: 'warm' }), '.b{background:var(--slate-950)}');
const page = '<head><link rel="icon" type="image/svg+xml" href="/favicon.svg" /><link href="/fonts/fonts.css" rel="stylesheet" /></head>';
is('theme: index.html stays as it is without one', themedPage(page, { radius: 'lg' }, '<svg fill="#df7e30"/>'), page);
is('theme: an icon somebody replaced stays', themedPage(page, { primary: '#2563eb' }, '<svg fill="#123456"/>'), page);

// ── 8. addresses ──

const list = {
  page: 2,
  pageSize: 25,
  search: 'fiber & café 50% + "x"?#/',
  sort: { columnKey: 'lastUpdate', direction: 'desc' },
  filters: [
    { field: 'name', type: 'text', value: 'a..b & c=d' },
    { field: 'lastUpdate', type: 'date', from: '2026-12-01', to: null },
    { field: 'createdDate', type: 'date', from: null, to: '2026-12-24' },
    { field: 'lifecycleStatus', type: 'is', values: ['In design', 'Active'] },
    { field: 'isBundle', type: 'is', values: [true] },
    { field: 'code', type: 'is', values: ['true', '1', 1, '"x"', ''] },
  ],
};
is('address: what may become a link', ['https://x.y/z', '/tmf-api/a/1', 'http://x', 'javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'mailto:a@b.c'].map(isWebAddress), [true, true, true, false, false, false, false]);
is('address: a list as it was left', fromQuery(toQuery(list)), list);
is('address: a list in words', toQuery({ page: 1, search: 'fiber', sort: { columnKey: 'name', direction: 'asc' }, filters: [list.filters[1], list.filters[3]] }),
  '?q=fiber&page=2&sort=name&filter.lastUpdate=2026-12-01..&is.lifecycleStatus=In+design&is.lifecycleStatus=Active');
is('address: a list nobody touched', [toQuery({}), fromQuery(''), fromQuery('?page=1&q=')], ['', {}, {}]);
is('address: in no order, and in the usual one', [fromQuery(toQuery({ sort: null })), fromQuery(toQuery({ sort: undefined }))], [{ sort: null }, {}]);
is('address: what somebody mistyped is left out', fromQuery('?page=0&size=-5&filter.name=&page=x&utm_source=mail'), {});
/** There and back, with the list behind it, as the browser keeps it. */
const there = (place) => {
  const [route, query] = toAddress(place).split('?');
  return fromAddress(route, query ? `?${query}` : '', { behind: toQuery(place.list), fromList: !!place.fromList });
};
const places = [
  { list },
  { form: 'new', list },
  ...['offer-001', 'new', 'edit', 'a/b?c#d&e', '%41', 'é è', '2026-01-01T00:00:00+07:00'].map((id) => ({ id, list })),
  { id: 'new', form: 'edit', list: {} },
  { id: 'x', form: 'edit', fromList: true, list },
  { id: 'x', tab: 'pricing', list: {} },
  { id: 'x', tab: 'sub', item: 'a/b', list: {} },
];
is('address: every place and back', places.map(there), places);
is('address: the form for a new one is no record called new', [toAddress({ form: 'new', list: {} }), toAddress({ id: 'new', list: {} })], ['/new', '/%6Eew']);
is('address: one that is broken off', fromAddress('/50%', '', {}), { id: '50%', list: {} });
is('address: what is right above what', [
  isUnder({ id: 'x', list }, { list }), isUnder({ id: 'x', form: 'edit', tab: 't', list }, { id: 'x', tab: 't', list }), isUnder({ id: 'x', tab: 't', item: 'y', list }, { id: 'x', tab: 't', list }),
  isUnder({ id: 'x', form: 'edit', fromList: true, list }, { list }), isUnder({ id: 'x', list }, { list: {} }), isUnder({ id: 'y', list }, { id: 'x', list }),
], [true, true, true, true, false, false]);

console.log(`${passed} checks passed: ${records} records through their edit form, ${lists} lists`);
for (const f of failed.slice(0, 20)) console.log(`FAIL  ${f}`);
if (failed.length > 20) console.log(`… ${failed.length - 20} more`);
console.log(failed.length ? `${failed.length} failure(s)` : 'all neudela runtime checks passed');
process.exit(failed.length ? 1 : 0);
