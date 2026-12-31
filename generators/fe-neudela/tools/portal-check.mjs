#!/usr/bin/env node
/**
 * Is a portal made right? Without a browser, Go or documents/: the applications of golden/portal, whose models and
 * capabilities are kept there as the other generators gave them.
 *
 *   node fe-neudela/tools/portal-check.mjs             compare with golden/portal/<name>/{portal.yaml,files.sha256}
 *   node fe-neudela/tools/portal-check.mjs --update    write those again (look at the difference)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { loadDomain } from '../../shared/ir/domain.mjs';
import { FE_NEUDELA, GENERATORS, REPO } from '../../shared/paths.mjs';
import { attributesOf } from '../src/portal/component.mjs';
import { checkPortalLayout, completed, loadPortalText, mergedApp, portalNames, portalSpec, starterPortalLayout, validatePortal } from '../src/portal/index.mjs';
import { JOINTS, joined } from '../src/portal/joints.mjs';
import { partsOf } from '../src/portal/parts.mjs';
import { fixedFiles, readFixed } from '../src/scaffold.mjs';
import { CASES, GOLDEN, inputOf, portalOf } from './portalKit.mjs';

const update = process.argv.includes('--update');
let failures = 0;
const check = (label, ok, info = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${[info].flat().slice(0, 8).join('\n        ')}`}`);
};
const hash = (content) => crypto.createHash('sha256').update(content, 'utf8').digest('hex');

/** Compares with what is kept, or keeps it. */
function kept(label, file, now) {
  const at = path.join(GOLDEN, file);
  if (update) {
    fs.writeFileSync(at, now);
    console.log(`WRITE ${path.relative(process.cwd(), at)}`);
    return;
  }
  const was = fs.existsSync(at) ? fs.readFileSync(at, 'utf8').replaceAll('\r\n', '\n') : '';
  const [a, b] = [was.split('\n'), now.split('\n')];
  const lines = b.map((line, i) => (line === a[i] ? null : `line ${i + 1}: ${line.trim().slice(0, 160)}   (was: ${(a[i] ?? '').trim().slice(0, 160)})`)).filter(Boolean);
  check(label, was === now, was ? [`${lines.length || 'fewer'} line(s) differ; --update keeps the new ones`, ...lines.slice(0, 5)] : `there is no ${file} yet: --update writes it`);
}

// ── every application ──

/** Every text somebody reads, with where it is. */
function textsOf(spec) {
  const READ = new Set(['label', 'title', 'placeholder', 'message', 'description', 'emptyTitle', 'emptyBody', 'searchPlaceholder', 'subtitle', 'helperText', 'hint', 'toast', 'confirm', 'noun', 'breadcrumb', 'submitLabel', 'addLabel', 'emptyText', 'text', 'empty', 'one', 'many', 'noChanges', 'loadingText', 'alertTitle', 'alertDescription', 'confirmLabel', 'removeLabel', 'ariaLabel']);
  const out = [];
  const walk = (v, at, key) => {
    if (typeof v === 'string') { if (READ.has(key) && v !== 'em-dash') out.push([at, v]); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!['mock', 'records', 'schemas'].includes(k)) walk(x, `${at}.${k}`, k);
  };
  walk({ components: spec.app.components, navigation: spec.app.navigation }, 'app');
  return out;
}
const TECHNICAL = /\b(id|ids|uuid|json|href|api|endpoint|tmf\d*|null|undefined|object Object|payload|enum)\b/i;
const ENGLISH = /\b(the|search|create|delete|select|required|optional|view|edit|details|loading|there is|not found|from|until|yet|changes?)\b/i;

for (const name of CASES) {
  console.log(`\n${name}`);
  const { model, capabilities, layout, doors } = inputOf(name);
  const made = portalSpec(model, capabilities, doors);
  const spec = completed(made.spec);
  check('the same model gives the same spec', portalSpec(model, capabilities, doors).text === made.text);
  check('its text reads back as what it is', JSON.stringify(loadPortalText(made.text, name).app) === JSON.stringify(spec.app));
  const { errors } = validatePortal(spec);
  check('the spec is right', errors.length === 0, errors.map((e) => `${e.path}: ${e.message}`));
  kept('portal.yaml is as it was', `${name}/portal.yaml`, made.text);

  const first = portalOf(name).files;
  const again = portalOf(name).files;
  check('the same spec gives the same files', first.size === again.size && [...first].every(([rel, content]) => again.get(rel) === content));
  // what depends on the application; the files that are the same in every portal are looked at as source
  const shared = new Set([...fixedFiles(), ...partsOf(spec).keys()]);
  kept('files.sha256 is as it was', `${name}/files.sha256`, `${[...first].filter(([rel]) => !shared.has(rel)).map(([rel, content]) => `${hash(content)}  ${rel}`).join('\n')}\n`);

  // a relation with a page is picked, never typed; and nobody reads what is meant for a program
  const lost = [];
  const pageAt = (key) => { const [id, page] = key.split('.'); return spec.app.components[id]?.pages?.[page]; };
  for (const [id, caps] of Object.entries(capabilities)) {
    for (const [action, a] of Object.entries(caps.actions)) {
      for (const x of attributesOf(a.input).flatMap((f) => [f, ...(f.of ?? [])]).filter((f) => f.type === 'reference' && f.targets.some(pageAt))) {
        const forms = JSON.stringify(Object.values(spec.app.components[id].pages ?? {}).map(({ config }) => [config.form?.fields, config.actions?.map((s) => s.form?.fields)]));
        const { records = {} } = spec.app.components[id];
        // a page of a domain definition takes its steps at the address of the record itself
        const isRecord = Object.values(records).some((r) => Object.values(r.steps ?? {}).some((s) => s.record === x.name)) || (x.name === 'record' && !Object.values(records).some((r) => r.shape));
        if (!isRecord && !forms.includes(`"kind":"ref","name":"${x.name}"`)) lost.push(`${action}: ${x.name}`);
      }
    }
  }
  check('every relation of an action is picked', lost.length === 0, lost);
  const texts = textsOf(spec);
  const technical = texts.filter(([, t]) => TECHNICAL.test(t.replace(/\{[^}]*\}/g, '')));
  check(`${texts.length} texts, none for a program`, technical.length === 0, technical.map(([at, t]) => `${at}: ${t}`));
  if (spec.app.meta.uiLang === 'id') {
    const foreign = texts.filter(([, t]) => ENGLISH.test(t.replace(/\{[^}]*\}/g, '')));
    check('all of them in the language of the app', foreign.length === 0, foreign.map(([at, t]) => `${at}: ${t}`));
  }

  const names = portalNames(spec, mergedApp(spec));
  for (const [kind, text] of [['the first layout', starterPortalLayout(spec)], ...(layout ? [['the layout of the application', layout]] : [])]) {
    const problems = checkPortalLayout(text, names);
    check(`${kind} only names what there is`, problems.length === 0, problems);
  }
  check('nothing of the shared template is left out by a joint', Object.keys(JOINTS).every((file) => first.has(file)));
}

// ── a domain definition nobody made for a portal ──

console.log('\na domain definition');
{
  const ir = loadDomain(path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', 'procurement.domain.yaml'));
  const made = portalSpec({ name: 'buying', title: 'Buying', language: 'en', components: [{ id: 'buy', title: 'Buying', kind: 'domain', basePath: '/api/procurement/v1', ir }], identity: {} }, {});
  const spec = completed(made.spec);
  const { ok, errors } = validatePortal(spec);
  check('a portal can be made of it', ok, errors.map((e) => `${e.path}: ${e.message}`));
  const { form } = spec.app.components.buy.pages.supplier.config;
  const has = [...form.fields.map((f) => f.name), ...Object.keys(form.payload), ...form.edit.fields, ...form.edit.payload];
  check('nobody fills in its JSON, which is said', !has.includes('attributes') && made.warnings.some((w) => /^buy\.supplier: .*JSON/.test(w)), [...has, ...made.warnings]);
  check('a number people know something by is asked for', has.filter((n) => n === 'taxId').length === 4, has);
}

// ── what must be refused, and where it is said ──

console.log('\nwrong documents');
{
  const good = portalOf('penjualan').spec;
  const wrong = (label, place, change) => {
    const spec = structuredClone(good);
    change(spec.app);
    const { ok, errors } = validatePortal(spec);
    check(`${label} → ${place}`, !ok && errors.some((e) => e.path.includes(place)), errors.map((e) => `${e.path}: ${e.message}`).concat(ok ? 'it was accepted' : []));
  };
  const order = (app) => app.components.order;
  wrong('a component id with a hyphen', 'components', (a) => { a.components['my-order'] = order(a); });
  wrong('a page nobody can reach', 'navigation', (a) => { a.navigation = a.navigation.filter((n) => n.page !== 'order.productOrder'); });
  wrong('an address that is not that of its page', 'navigation[', (a) => { a.navigation.find((n) => n.page === 'order.productOrder').path = '/orders'; });
  wrong('a menu entry without a page', 'navigation[', (a) => { a.navigation.find((n) => n.page === 'order.productOrder').page = 'order.nothing'; });
  wrong('a picker over a page that is not there', 'components.order.lookups', (a) => { Object.values(order(a).lookups)[0].to = ['party.nobody']; });
  wrong('a field with JSON', 'components.stock.pages.productStock.config.form', (a) => { a.components.stock.pages.productStock.config.form.fields.push({ kind: 'json', name: 'place', label: 'Place', placeholder: '{}', jsonType: 'object' }); });
  wrong('an id that is typed', 'components.stock.pages.productStock.config.form', (a) => { a.components.stock.pages.productStock.config.form.fields.push({ kind: 'text', name: 'placeId', label: 'Place', ariaLabel: 'Place', placeholder: 'Place', manualId: true }); });
  wrong('an id that is shown', 'components.order.pages.productOrder.config.detail', (a) => { order(a).pages.productOrder.config.detail.overview.main[0].items.push({ label: 'Record', path: 'id' }); });
  wrong('a step nobody knows how to send', 'components.order.pages.productOrder.config.actions', (a) => { delete order(a).records.productOrder.steps.hold; });
  wrong('two components at one address', 'components', (a) => { order(a).api.basePath = a.components.stock.api.basePath; });
  wrong('a tab with records that do not refer to it', 'components.party.pages.organization.config.related', (a) => { a.components.party.pages.organization.config.related[0].by = 'owner'; });
  wrong('a screen of processes without any', 'navigation[', (a) => { delete a.flow; });
  wrong('an icon there is not', 'navigation', (a) => { a.navigation[1].icon = 'Nothing'; });
  wrong('nobody to sign in to', 'identity.component', (a) => { a.identity.component = 'nobody'; });
  wrong('a list column without a value', 'components.order.pages.productOrder.config.list', (a) => { order(a).pages.productOrder.config.list.columns.forEach((c) => { c.width = 100; }); });
}

// ── what it is made of ──

console.log('\nthe parts');
{
  const problems = [];
  for (const file of Object.keys(JOINTS)) {
    try {
      joined(file, readFixed(file));
    } catch (err) {
      problems.push(err.message);
    }
  }
  check(`${Object.keys(JOINTS).length} files with joints, each text there once`, problems.length === 0, problems);

  // the engine knows no application: such words belong in specs/, golden/ and docs/
  const words = /\b(penjualan|pesanan|pelanggan|tagihan|stok|barang|gudang|pengadaan)\b/i;
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const said = [path.join(FE_NEUDELA, 'src', 'portal'), path.join(FE_NEUDELA, 'template', 'parts', 'portal')].flatMap(walk)
    .flatMap((file) => fs.readFileSync(file, 'utf8').split('\n').flatMap((line, i) => (words.test(line) ? [`${path.relative(FE_NEUDELA, file)}:${i + 1} ${line.trim().slice(0, 120)}`] : [])));
  check('no word of an example application in the generator', said.length === 0, said);
}

// ── what processes are said in ──

console.log('\nthe words of processes');
{
  const { CODES } = await import(url.pathToFileURL(path.join(FE_NEUDELA, 'template', 'parts', 'portal', 'src', 'portal', 'runs', 'codes.ts')).href);
  const api = fs.readFileSync(path.join(REPO, 'docs', 'solution-engine', 'kontrak', 'flow-api.md'), 'utf8');
  const section = (n) => api.split(/^## /m).find((s) => s.startsWith(`${n}. `)) ?? '';
  const ticks = (text = '') => [...text.matchAll(/`([a-z][a-z-]*)`/g)].map((m) => m[1]);
  // the rows of a table, not its head
  const rows = (text) => { const lines = text.split('\n'); return lines.filter((l, i) => l.startsWith('| `') && !lines[i + 1]?.startsWith('|---')).flatMap((l) => ticks(l.split('|')[1])); };
  const plain = (text) => text?.replace(/\([^)]*\)/g, '');
  const four = section(4);
  const wanted = {
    status: rows(four.split('| `status` | Arti |')[1]?.split('\n\n')[0] ?? ''),
    state: ticks(/^- `state` langkah: (.*)$/m.exec(four)?.[1]),
    undo: ticks(plain(/^- `undo\.state`: (.*)$/m.exec(four)?.[1])),
    log: ticks(/^Kode riwayat: (.*)$/m.exec(four)?.[1]),
    // the six that only the flows of the canvas get are said in src/flow
    problem: rows(section(7)).filter((code) => !['shape', 'rights', 'exists', 'problems', 'unchanged', 'behind'].includes(code)),
    cause: rows(section(8)),
  };
  wanted.todo = wanted.cause;
  wanted.short = wanted.cause;
  check(`the contract names ${Object.values(wanted).flat().length} codes`, Object.values(wanted).every((list) => list.length > 3), Object.fromEntries(Object.entries(wanted).map(([k, v]) => [k, v.length])));
  for (const lang of ['id', 'en']) {
    const missing = Object.entries(wanted).flatMap(([group, codes]) => codes.filter((code) => !CODES[lang][group]?.[code]).map((code) => `${group}.${code}`));
    check(`each of them has a sentence in ${lang === 'id' ? 'Indonesian' : 'English'}`, missing.length === 0, missing);
  }
  // besides: a process that ended as stopped, and a call nobody knows the end of
  const extra = Object.entries(wanted).flatMap(([group, codes]) => Object.keys(CODES.id[group]).filter((code) => !codes.includes(code) && !(group === 'status' && code === 'stopped') && !(group === 'todo' && code === 'unsure')).map((code) => `${group}.${code}`));
  check('and no sentence is for a code the contract does not have', extra.length === 0, extra);
}

// ── the names of the pages and the places of the API ──

console.log('\nwhere things are kept');
{
  const shape = await import(url.pathToFileURL(path.join(FE_NEUDELA, 'template', 'parts', 'portal', 'src', 'portal', 'shape.ts')).href);
  const { fill, filtersFor, nameAt, readRecord, sortFor, fieldsFor, writeRecord } = shape;
  const { records } = portalOf('penjualan').spec.app.components.order;
  const { shape: order, fixed } = records.productOrder;
  const units = { currency: 'IDR', unit: 'pcs' };
  /** The same whatever the order of the keys. */
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  const same = (label, is, wanted) => check(label, JSON.stringify(sorted(is)) === JSON.stringify(sorted(wanted)), `${JSON.stringify(is)}   instead of ${JSON.stringify(wanted)}`);
  const raw = {
    id: 'ORD-1', state: 'acknowledged', '@type': 'ProductOrder', channel: [{ id: 'c-1' }],
    relatedParty: [{ role: 'Seller', partyOrPartyRole: { id: 'u-1', name: 'Rina' } }, { role: 'Customer', '@type': 'RelatedPartyRefOrPartyRoleRef', partyOrPartyRole: { id: 'org-1', name: 'PT Maju Jaya', '@type': 'PartyRef', '@referredType': 'Organization' } }],
    orderTotalPrice: [{ priceType: 'nonRecurring', price: { taxIncludedAmount: { unit: 'IDR', value: '12500000' }, taxRate: 11 } }],
    productOrderItem: [{ id: '1', action: 'add', quantity: 3, productOffering: { id: 'off-1', name: 'Modem', '@type': 'ProductOfferingRef' } }],
  };
  const record = readRecord(order, raw);
  same('a record in the names of the pages', { ...record, productOrderItem: record.productOrderItem.map(({ __raw, ...x }) => x) }, {
    id: 'ORD-1', number: 'ORD-1', customer: { id: 'party.organization/org-1', name: 'PT Maju Jaya' }, state: 'acknowledged', total: 12500000, totalUnit: 'IDR',
    productOrderItem: [{ id: '1', productOffering: { id: 'off-1', name: 'Modem' }, quantity: 3 }],
  });
  same('another customer leaves the seller alone', writeRecord(order, { customer: { id: 'party.individual/ind-2', name: 'Hendra' } }, units, raw), {
    relatedParty: [raw.relatedParty[0], { role: 'Customer', '@type': 'RelatedPartyRefOrPartyRoleRef', partyOrPartyRole: { id: 'ind-2', name: 'Hendra', '@type': 'IndividualRef', '@referredType': 'Individual' } }],
  });
  same('an amount keeps its currency and what is next to it', writeRecord(order, { total: 5 }, units, raw).orderTotalPrice[0].price, { taxIncludedAmount: { unit: 'IDR', value: 5 }, taxRate: 11 });
  same('a row keeps what no page shows', writeRecord(order, { productOrderItem: [{ ...record.productOrderItem[0], quantity: 4 }] }, units, raw).productOrderItem, [{ id: '1', action: 'add', quantity: 4, productOffering: { id: 'off-1', name: 'Modem', '@type': 'ProductOfferingRef', '@referredType': 'ProductOffering' } }]);
  same('taking away the customer', writeRecord(order, { customer: null }, units, raw), { relatedParty: [raw.relatedParty[0]] });
  same('taking away the only thing in it', writeRecord(order, { state: null }, units, raw), { state: null });
  const { create } = portalSpec(...((given) => [given.model, given.capabilities])(inputOf('penjualan'))).spec.app.components.order.records.productOrder; // as its component wants it
  const body = writeRecord(create.shape, { customer: { id: 'party.organization/org-1', name: 'PT Maju Jaya' }, items: [{ product: { id: 'off-1', name: 'Modem' }, quantity: 2 }, { product: { id: 'off-2' }, quantity: 1 }], total: 100 }, units);
  fill(body, create.fixed);
  fill(body, fixed);
  same('a request as the API wants it', body, {
    relatedParty: [{ partyOrPartyRole: { id: 'org-1', name: 'PT Maju Jaya', '@type': 'PartyRef', '@referredType': 'Organization' }, role: 'Customer', '@type': 'RelatedPartyRefOrPartyRoleRef' }],
    productOrderItem: [
      { productOffering: { id: 'off-1', name: 'Modem', '@type': 'ProductOfferingRef', '@referredType': 'ProductOffering' }, quantity: 2, id: '1', action: 'add', '@type': 'ProductOrderItem' },
      { productOffering: { id: 'off-2', '@type': 'ProductOfferingRef', '@referredType': 'ProductOffering' }, quantity: 1, id: '2', action: 'add', '@type': 'ProductOrderItem' },
    ],
    orderTotalPrice: [{ price: { taxIncludedAmount: { unit: 'IDR', value: 100 }, '@type': 'Price' }, priceType: 'nonRecurring', '@type': 'OrderPrice' }],
    '@type': 'ProductOrder',
  });
  const asked = (label, filter, wanted) => same(label, filtersFor(order, filter), wanted);
  asked('a value of the record itself', "$[?(@.state=='held')]", ["$[?(@.state=='held')]"]);
  asked('a number that is an id', '$[?(@.number=~/0001/i)]', ['$[?(@.id=~/0001/i)]']);
  asked('a customer is in a row of a list', "$[?(@.customer.id=='party.organization/org-1')]", ["relatedParty[?(@.role=='Customer' && @.partyOrPartyRole.id=='org-1')]"]);
  asked('two places are two filters', "$[?(@.state=='held' && @.customer.name=~/maju/i)]", ["$[?(@.state=='held')]", "relatedParty[?(@.role=='Customer' && @.partyOrPartyRole.name=~/maju/i)]"]);
  asked('one of several values', "$[?((@.state=='held' || @.state=='pending'))]", ["$[?((@.state=='held' || @.state=='pending'))]"]);
  asked('a name is looked for where names are', '$[?(@.number=~/maju/i || @.customer.name=~/maju/i)]', ["relatedParty[?(@.role=='Customer' && @.partyOrPartyRole.name=~/maju/i)]"]);
  asked('and a number where numbers are', '$[?(@.number=~/00012/i || @.customer.name=~/00012/i)]', ['$[?(@.id=~/00012/i)]']);
  asked('a condition about the rows of a list', "productOrderItem[?(@.productOffering.id=='off-1')]", ["productOrderItem[?(@.productOffering.id=='off-1')]"]);
  asked('quotes and signs inside a text', "$[?(@.description=~/a \\&\\& b \\/ c/i && @.priority=='it\\'s (1)')]", ["$[?(@.description=~/a \\&\\& b \\/ c/i && @.priority=='it\\'s (1)')]"]);
  same('an order the API knows', [sortFor(order, '-creationDate'), sortFor(order, 'number'), sortFor(order, '-total')], ['-creationDate', 'id', undefined]);
  same('only what the names are read from', fieldsFor(order, 'number,customer,total,totalUnit,creationDate'), 'id,relatedParty,orderTotalPrice,creationDate');
  // a list whose rows are the references themselves
  const { shape: offering } = portalOf('penjualan').spec.app.components.catalog.records.productOffering;
  const tagged = { id: 'off-1', name: 'Modem', category: [{ id: 'cat-1', name: 'Networks', version: '2.0', '@type': 'CategoryRef' }] };
  const read = readRecord(offering, tagged);
  same('a row that is a reference itself', read.category.map(({ __raw, ...x }) => x), [{ id: 'cat-1', this: { id: 'cat-1', name: 'Networks' } }]);
  same('and it is written back with what no page shows', writeRecord(offering, { category: read.category }, units, tagged).category, [{ ...tagged.category[0], '@referredType': 'Category' }]);
  same('looked for by its id', filtersFor(offering, "category[?(@.this.id=='cat-1')]"), ["category[?(@.id=='cat-1')]"]);
  same('a problem is told at the field', [nameAt(create.shape, 'relatedParty[0].partyOrPartyRole.id'), nameAt(create.shape, 'productOrderItem[1].quantity'), nameAt(create.shape, 'orderTotalPrice[0].price.taxIncludedAmount.value')], ['customer.id', 'items[1].quantity', 'total']);
}

console.log(`\n${failures ? `${failures} failure(s)` : 'all portal checks passed'}`);
process.exit(failures ? 1 : 0);
