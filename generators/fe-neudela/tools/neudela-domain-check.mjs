#!/usr/bin/env node
/**
 * The portal of a domain definition agrees with its service (static, no install).
 *
 *   node fe-neudela/tools/neudela-domain-check.mjs
 *
 * One YAML makes the Go service and the portal, and each generator reads it by itself. What the Go one makes of
 * the test domain is recorded in be-go/internal/domain/testdata/inspection.api.json (TestWhatPortalsRelyOn).
 *
 *   1. The spec made from inspection.domain.yaml against that file: what the forms offer is what the service takes,
 *      with the same limits; the record page shows all it answers; the steps are the ones it has. The lists a form
 *      is made of are the exception: they belong to the builder. A change on either side is noticed.
 *   2. What the pages say: the labels, in the language of the definition, without ids and without TMF.
 *   3. What a definition gets wrong is refused, with its place.
 *   4. Every specs/be/*.domain.yaml makes a valid spec, layout and app, twice the same.
 *   5. The app itself: which steps a record offers, what a refusal says, what a lookup and a related list ask for.
 */
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { GENERATORS, SPECS } from '../../shared/paths.mjs';
import { DomainError, buildDomainIR, loadDomain } from '../../shared/ir/domain.mjs';
import { emitApp } from '../src/emitApp.mjs';
import { emitNeudelaSpec } from '../src/emitSpec.mjs';
import { checkLayoutText, starterLayout } from '../src/layout.mjs';
import { loadSpecText } from '../src/loadSpec.mjs';
import { validateSpec } from '../src/validate.mjs';
import { WORDS } from '../src/words.mjs';
import { runtime } from './runtime.mjs';

const TESTDATA = path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata');
const DOMAIN = path.join(TESTDATA, 'inspection.domain.yaml');
const text = fs.readFileSync(DOMAIN, 'utf8').replace(/\r\n/g, '\n');
const api = JSON.parse(fs.readFileSync(path.join(TESTDATA, 'inspection.api.json'), 'utf8'));
const specOf = (yamlText) => emitNeudelaSpec(buildDomainIR(yaml.load(yamlText, { schema: yaml.CORE_SCHEMA }), DOMAIN)).spec;

let failures = 0;
const check = (label, problems) => {
  if (problems.length === 0) return console.log(`PASS  ${label}`);
  failures += 1;
  return console.log(`FAIL  ${label}\n        ${problems.slice(0, 15).join('\n        ')}${problems.length > 15 ? `\n        … ${problems.length - 15} more` : ''}`);
};
const is = (label, got, wanted) => check(label, JSON.stringify(got) === JSON.stringify(wanted) ? [] : [`got      ${JSON.stringify(got)}`, `expected ${JSON.stringify(wanted)}`]);

// ── 1. the service and the portal ──

const difference = (what, got, wanted) => [
  ...[...wanted].filter((x) => !got.has(x)).map((x) => `${what}: ${x} is missing`),
  ...[...got].filter((x) => !wanted.has(x)).map((x) => `${what}: ${x} is not known to the service`),
];

/** The control an attribute of the service needs, in the words of the spec. */
function controlProblems(at, a, field) {
  if (!field) return [`${at}: no form control`];
  const kinds = { string: ['text', 'textarea', 'value'], 'time.Time': ['datetime'], date: ['date'], time: ['time'], bool: ['boolean'], int64: ['number'], float64: ['number'], 'tmf.Decimal': ['number'] };
  const wanted = a.values ? ['enum'] : kinds[a.type] ?? [];
  const out = [];
  if (!wanted.includes(field.kind)) out.push(`${at}: a ${field.kind} field for ${a.values ? 'one of its values' : a.type}`);
  if (a.type === 'date' && !field.dayOnly) out.push(`${at}: a day is sent as a moment`);
  if (a.type === 'int64' && !field.integer) out.push(`${at}: takes more than whole numbers`);
  if (a.values && field.options?.map((o) => o.value).join() !== a.values.join()) out.push(`${at}: offers ${field.options?.map((o) => o.value).join()}, the service takes ${a.values.join()}`);
  if (a.type === 'string' && !a.values && (field.maxLength ?? 0) !== (a.maxLength ?? 0)) out.push(`${at}: maxLength ${field.maxLength}, the service stores ${a.maxLength}`);
  if (!!a.required !== !!field.required) out.push(`${at}: ${a.required ? 'the service requires it' : 'the service does not require it'}`);
  return out;
}

/** Every attribute a record page shows, with the item that shows it. */
function factsOf({ header, overview, collections }) {
  const items = [...overview.main, ...overview.aside].flatMap((b) => b.items ?? []);
  const inHeader = [header.title, header.description, ...(header.titleFrom?.parts.map((p) => p.expr.path) ?? [])].filter(Boolean);
  return new Map([...inHeader.map((p) => [p.split('.')[0], {}]), ...items.map((i) => [i.path, i]), ...collections.map((c) => [c.source, c])]);
}

/** Where the spec and the API of the service differ. */
function disagreements({ app }, { basePath, collections }) {
  const out = app.api.basePath === `/${basePath}` ? [] : [`basePath: ${app.api.basePath}, the service has /${basePath}`];
  const pages = Object.entries(app.pages).filter(([, p]) => p.kind === 'resource');
  out.push(...difference('pages', new Set(pages.map(([k]) => k)), new Set(Object.keys(collections))));
  for (const [key, page] of pages.filter(([k]) => collections[k])) {
    const { actions, attributes, references = {}, lists = {}, choices = {}, ...sent } = collections[key];
    const { list, form, detail, actions: steps = [], builder } = page.config;
    const service = app.services.find((s) => s.name === page.service);
    const store = app.mock.resources.find((r) => r.path === `/${key}`);
    if (service.path !== `/${key}`) out.push(`${key}: asks for ${service.path}`);

    const every = [...attributes.filter((a) => a.type !== 'file').map((a) => a.name), ...Object.keys(references), ...Object.keys(lists)];
    // put together in the builder, neither in a form nor in a table
    const built = Object.values(builder?.lists ?? {});
    const taken = (names) => (names?.[0] === '*' ? every : names ?? []);
    const offered = (names) => new Set(taken(names).filter((n) => n !== 'id' && !built.includes(n)));
    const can = (action) => actions.includes(action);
    out.push(...difference(`${key} create`, new Set(can('create') ? Object.keys(form?.payload ?? {}) : []), offered(sent.create)));
    out.push(...difference(`${key} update`, new Set(form?.edit?.payload ?? []), offered(sent.update)));
    out.push(...difference(`${key} mock create`, new Set(store.create), new Set(taken(sent.create))));
    out.push(...difference(`${key} mock update`, new Set(store.update), new Set(taken(sent.update).filter((n) => n !== 'id'))));
    if (can('create') !== !!list.card.primaryAction) out.push(`${key}: the create button is ${can('create') ? 'missing' : 'not for this service'}`);
    if (can('delete') !== list.rowActions.some((a) => a.action === 'confirm-delete')) out.push(`${key}: deleting is ${can('delete') ? 'missing' : 'not for this service'}`);
    out.push(...difference(`${key} steps`, new Set(steps.map((a) => a.name)), new Set(actions.filter((a) => !['list', 'read', 'create', 'update', 'delete'].includes(a)))));

    // an attribute is entered in the form, or in the step that asks for it
    const fields = [...(form?.fields ?? []), ...steps.flatMap((a) => a.form?.fields ?? [])];
    const facts = factsOf(detail);
    // the audit log has the id of the record for programs; people see its name
    const { audit } = app.mock.domain;
    const ids = ['id', ...(service.type === audit?.resource ? [audit.key] : [])];
    if (ids.some((id) => facts.has(id))) out.push(`${key}: shows an id`);
    for (const a of attributes.filter((x) => !ids.includes(x.name))) {
      const at = `${key}.${a.name}`;
      if (offered(sent.create).has(a.name)) out.push(...controlProblems(at, a, fields.find((f) => f.name === a.name)));
      const fact = facts.get(a.name);
      if (!fact) out.push(`${at}: not on the record page`);
      else if ((a.type === 'file') !== !!(fact.file && !fact.file.fixed)) out.push(`${at}: ${a.type === 'file' ? 'a file shown as a text' : 'shown as a file that can be changed'}`);
    }
    for (const [name, target] of Object.entries(references)) {
      const at = `${key}.${name}`;
      const [to, required] = [target.replace('!', ''), target.endsWith('!')];
      const field = fields.find((f) => f.name === name);
      if (offered(sent.create).has(name)) {
        if (field?.kind !== 'ref') out.push(`${at}: not picked from a lookup`);
        else if (app.lookups.items[field.lookup].path !== `/${to}`) out.push(`${at}: picked from ${app.lookups.items[field.lookup].path}, not /${to}`);
        const [asks, needs] = [field?.choice?.with, choices[name]].map((x) => (x ? `depends on ${x.join(', ') || 'nothing'}` : 'no question'));
        if (asks !== needs) out.push(`${at}: what can be chosen is ${asks}, for the service ${needs}`);
        if (!!field?.required !== required) out.push(`${at}: ${required ? 'the service requires it' : 'the service does not require it'}`);
      }
      if (!facts.has(name)) out.push(`${at}: not on the record page`);
      else if ((facts.get(name).page ?? to) !== to) out.push(`${at}: leads to ${facts.get(name).page}, not to ${to}`);
    }
    for (const [name, entry] of Object.entries(lists)) {
      if (built.includes(name)) {
        if (fields.some((f) => f.name === `${name}Items`) || facts.has(name)) out.push(`${key}.${name}: belongs to the builder only`);
        continue;
      }
      const shown = facts.get(name);
      const columns = new Set([...(shown?.columns ?? []), ...(shown?.optionalColumns ?? [])].map((c) => c.key));
      out.push(...difference(`${key}.${name} on the record page`, columns, new Set(entry.map((a) => a.name))));
      if (!offered(sent.create).has(name)) continue;
      const items = fields.find((f) => f.name === `${name}Items`)?.item.fields ?? [];
      out.push(...difference(`${key}.${name} in the form`, new Set(items.map((f) => f.name)), new Set(entry.map((a) => a.name))));
      for (const a of entry) out.push(...controlProblems(`${key}.${name}.${a.name}`, a, items.find((f) => f.name === a.name)));
    }
  }
  return out;
}

const spec = specOf(text);
const { app } = spec;
check('inspection.domain.yaml: the portal and the service agree', disagreements(spec, api));

/** The definition, or the file of the Go generator, says something else: does the comparison see it? */
const noticed = (label, expected, problems) => check(`noticed: ${label}`, problems.some((p) => p.includes(expected)) ? [] : [`expected "${expected}", got: ${problems.slice(0, 5).join(' | ') || 'no difference'}`]);
const changedYaml = (label, from, to, expected) => {
  if (!text.includes(from)) return check(`noticed: ${label}`, [`the test domain no longer has "${from}"`]);
  return noticed(label, expected, disagreements(specOf(text.replace(from, to)), api));
};
const changedApi = (label, change, expected) => {
  const other = structuredClone(api);
  change(other.collections);
  noticed(label, expected, disagreements(spec, other));
};
changedYaml('a longer name in the definition', 'label: Nama, type: string, required: true, maxLength: 200', 'label: Nama, type: string, required: true, maxLength: 300', 'person.name: maxLength 300, the service stores 200');
changedYaml('a status that can be sent', 'name: status, type: string, required: true, managed: true, initial: active', 'name: status, type: string, required: true, initial: active', 'person create: status is not known to the service');
changedYaml('a step less', '      - { name: activate, label: Aktifkan', '      - { name: revive, label: Aktifkan', 'person steps: activate is missing');
changedYaml('a site that is optional', '{ name: site, resource: Site, required: true, until: closedOn }', '{ name: site, resource: Site, until: closedOn }', 'inspection.site: the service requires it');
changedYaml('a room of any site', '{ name: room, resource: Room, where: { site: { same: site } } }\n      - { name: inspector', '{ name: room, resource: Room }\n      - { name: inspector', 'inspection.room: what can be chosen is no question, for the service depends on site');
changedYaml('a day that is a moment', '{ name: since, label: Dipakai sejak, type: date }', '{ name: since, label: Dipakai sejak, type: datetime }', 'site.since: a datetime field for date');
changedYaml('one value more', 'enum: [own, scoped, all]', 'enum: [own, scoped, all, none]', 'role.reach: offers own,scoped,all,none');
changedYaml('something in a list', 'fields: [{ name: attribute, type: string, required: true, maxLength: 100 }', 'fields: [{ name: attribute, type: string, required: true, maxLength: 100 }, { name: unit, type: string }', 'auditEntry.change on the record page: unit is not known to the service');
changedApi('a new attribute of the service', (c) => { c.topic.attributes.push({ name: 'colour', type: 'string', maxLength: 20 }); }, 'topic create: colour is missing');
changedApi('…also one nobody can send', (c) => { c.person.attributes.push({ name: 'lastSeen', type: 'time.Time' }); }, 'person.lastSeen: not on the record page');
changedApi('records that can no longer be deleted', (c) => { c.region.actions = c.region.actions.filter((a) => a !== 'delete'); }, 'region: deleting is not for this service');
changedApi('another kind of record behind a reference', (c) => { c.inspection.references.site = 'region!'; }, 'inspection.site: picked from /site, not /region');
changedApi('what an edit takes', (c) => { c.inspection.update.push('inspector'); }, 'inspection update: inspector is missing');
changedApi('a new collection', (c) => { c.vehicle = { actions: ['list', 'read'], attributes: [] }; }, 'pages: vehicle is missing');

// ── 2. what the pages say ──

const { inspection, person, sheetVersion, roleGrant, site } = app.pages;
const labels = (page) => Object.fromEntries(page.config.list.columns.map((c) => [c.key, c.label]));
is('labels: of the definition, of what a reference refers to, else the name in words', labels(inspection), { name: 'Nomor', status: 'Status', sheetVersion: 'Versi lembar periksa', site: 'Lokasi', inspector: 'Inspector', dueAt: 'Due at' });
is('words: a page in Indonesian', [
  inspection.config.list.card.primaryAction.label, inspection.config.form.title, inspection.config.form.edit.title, site.config.list.delete.title, site.config.list.card.emptyTitle, app.navigation[0].label,
], ['Buat pemeriksaan', 'Buat pemeriksaan', 'Ubah {name}', 'Hapus lokasi?', 'Belum ada lokasi', 'Beranda']);
is('values: by their labels', person.config.list.columns.find((c) => c.key === 'status').value.labels, { active: 'Aktif', inactive: 'Nonaktif' });
is('lookups: only what may be picked, and what tells records of one name apart', ['sheetVersionStatusPublished', 'site', 'person', 'region'].map((k) => [app.lookups.items[k].where ?? null, app.lookups.items[k].detail]),
  [[{ status: 'Published' }, 'sheet.name'], [null, 'region.name'], [null, 'login'], [null, '']]);
is('a record without a name goes by what it belongs to', [roleGrant.config.detail.header.titleFrom.parts.map((p) => p.expr.path), roleGrant.config.form.edit.title], [['person.name', 'role.name'], 'Ubah {person.name} · {role.name}']);
is('unique, first values and limits', [person.config.form.fields.find((f) => f.name === 'login').unique, app.pages.role.config.form.fields.find((f) => f.name === 'status').default], ['error', 'active']);
is('related: who did something is no reason for a tab', person.config.related.map((r) => r.key), ['roleGrant', 'inspection-inspector', 'inspection-contact', 'placement', 'accessReview-reviewer', 'accessReview-secondReviewer', 'accessReviewItem']);
is('screens: the work, the form, the people and the roles', [inspection.config.fill.who, sheetVersion.config.builder.draft, person.config.login, app.pages.role.config.matrix],
  ['inspector', { field: 'status', value: 'Draft' }, { name: 'login', photo: 'photo', reset: 'resetPassword', active: { status: 'active' }, grants: { page: 'roleGrant', by: 'person', until: 'endDate' } }, 'roleRight']);
is('reviews: from an item to the grant it is about', app.pages.accessReviewItem.config.review.grant, { field: 'roleGrant', page: 'roleGrant' });
is('…and to the review it is of', app.pages.accessReviewItem.config.review.period, { page: 'accessReview', by: 'accessReview', due: 'dueDate' });
const searched = (page) => [app.pages[page].config.list.card.searchParam, app.pages[page].config.list.card.searchPlaceholder];
is('search: a name is enough', searched('site'), ['name', 'Cari lokasi menurut name']);
is('search: a number is not, it is what the record is about', searched('inspection')[0], ['name', 'sheetVersion.name', 'site.name', 'room.name', 'inspector.name', 'contact.name']);
is('search: what the service wrote, by who and why', [searched('inspectionHistory'), searched('auditEntry')], [[['actor.name', 'reason'], 'Cari nama orang atau alasan'], [['objectName', 'actor.name', 'reason'], 'Cari nama data, orang, atau alasan']]);
is('the log: its values are put into words, on a card as well', (({ columns, card }) => [...columns, ...card.fields].flatMap((x) => (x.value?.logged ? [x.value.logged] : [])))(app.pages.auditEntry.config.detail.collections[0]), ['oldValue', 'newValue', 'oldValue', 'newValue']);
is('steps: what they ask, and why', (({ from, tone, form, confirm, toast }) => ({ from, tone, asks: form.fields.map((f) => [f.name, !!f.required]), confirm, toast }))(inspection.config.actions.find((a) => a.name === 'cancel')),
  { from: ['Not Started', 'In Progress', 'Changes Needed'], tone: 'danger', asks: [['cancelReason', true]], confirm: 'Tidak bisa dikerjakan lagi.', toast: 'Dibatalkan.' });
const longest = (spec) => spec.app.pages.inspection.config.actions.find((a) => a.name === 'assign').reason.maxLength;
is('steps: a reason is no longer than the history keeps', [longest(spec), longest(specOf(text.replace('{ name: reason, type: string, maxLength: 1000 }', '{ name: reason, type: string, maxLength: 80 }')))], [1000, 80]);
is('session, and no TMF', [app.api.session, app.meta.uiLang, 'tmf' in app], ['/session', 'id', false]);

/** Everything a page says or shows: not the addresses it asks. */
const said = [];
const walk = (value, key) => {
  if (Array.isArray(value)) value.forEach((v) => walk(v, key));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, k);
  else if (typeof value === 'string') said.push([key, value]);
};
const shownParts = Object.values(app.pages).filter((p) => p.kind === 'resource').map(({ config: { list, form, detail, actions, related } }) => [{ ...list, rowFrom: {} }, form, detail, actions, related]);
walk([shownParts, app.navigation, app.brand, app.meta.title]);
check('nothing speaks of TMF', said.filter(([k, v]) => /tmf/i.test(v) && !['type', 'referredType'].includes(k)).map(([k, v]) => `${k}: ${v}`));
check('nobody sees an id', said.filter(([k, v]) => ['path', 'pick', 'recordId', 'key', 'title', 'searchParam'].includes(k) && /(^|\.)id$/.test(v)).map(([k, v]) => `${k}: ${v}`));
// one word can be the name of an attribute without a label
const english = new Set(Object.values(WORDS.en).filter((v) => typeof v === 'string' && v.includes(' ')));
check('no English sentence in an Indonesian app', said.filter(([, v]) => english.has(v)).map(([k, v]) => `${k}: ${v}`));
is('both languages have the same words', Object.keys(WORDS.id), Object.keys(WORDS.en));

is('mock: every example with a fixed id and all it says, and the definition without them', [
  app.mock.resources.find((r) => r.path === '/roleRight').items[0].id, app.mock.resources.find((r) => r.path === '/inspection').items[0].status,
  app.mock.domain.resources.some((r) => 'examples' in r), app.mock.domain.access.login.resource,
], ['roleRight-1', 'Not Started', false, 'Person']);

// ── 3. mistakes ──

const refuses = (label, from, to, expected) => {
  let problems = ['nothing was refused'];
  if (!text.includes(from)) problems = [`the test domain no longer has "${from}"`];
  else {
    try {
      specOf(text.replace(from, to));
    } catch (err) {
      problems = err instanceof DomainError ? err.problems : [`it crashed: ${err.message}`];
    }
  }
  check(`refuses ${label}`, problems.some((p) => p.includes(expected)) ? [] : [`expected "${expected}", got: ${problems.join(' | ')}`]);
};
refuses('a site that makes records', '{ name: site, resource: Site, required: true, until: closedOn }', '{ name: site, resource: Site, required: true, initial: me }', 'resources.Inspection.references.site: initial: me needs a reference to the resource access.login names');
{
  const from = '{ name: person, resource: Person, required: true, where: { status: active } }';
  const { form, list } = specOf(text.replace(from, from.replace('required: true,', 'required: true, initial: me,'))).app.pages.placement.config;
  is('whoever makes a record is not asked who they are, but shown', [text.includes(from), form.fields.some((f) => f.name === 'person'), form.guard.some((g) => g.required === 'person.id'), 'person' in form.payload, list.columns.some((c) => c.key === 'person')], [true, false, false, false, true]);
}
refuses('a word nobody knows', 'visible: { own: inspector', 'visible: { mine: inspector', 'resources.Inspection.visible: must NOT have additional properties (mine)');
refuses('a type nobody knows', '{ name: opens, label: Jam buka, type: time }', '{ name: opens, label: Jam buka, type: hour }', 'resources.Site.fields.opens.type: must be equal to one of the allowed values');
refuses('a reference into nothing', '{ name: region, resource: Region, required: true }', '{ name: region, resource: Province, required: true }', 'resources.Site.references.region: there is no resource Province');
refuses('a step that asks for what is not there', 'ask: [cancelReason], confirm: Tidak', 'ask: [why], confirm: Tidak', 'resources.Inspection.actions.cancel.ask: Inspection has no attribute why');
refuses('a login that is not there', 'login: { resource: Person, name: login,', 'login: { resource: Person, name: account,', 'access.login.name: Person has no attribute account');
refuses('a form without its list', 'lists: { sections: section,', 'lists: { sections: part,', 'forms.fill.definition.lists.sections: SheetVersion has no collection part');

refuses('a choice that goes with nothing', 'room, resource: Room, where: { site: { same: site } } }', 'room, resource: Room, where: { site: { same: place } } }', 'resources.Inspection.references.room.where.site.same: Inspection has no attribute place');
refuses('a choice that goes with something else', 'room, resource: Room, where: { site: { same: site } } }', 'room, resource: Room, where: { site: { same: sheetVersion } } }', 'resources.Inspection.references.room.where.site: site and sheetVersion do not lead to records of the same resource');
refuses('a choice that goes with itself', 'room, resource: Room, where: { site: { same: site } } }', 'room, resource: Room, where: { site: { same: room.site } } }', 'resources.Inspection.references.room.where.site: room cannot be compared with itself');
refuses('somebody nobody refers to', 'has: { resource: Placement, by: person,', 'has: { resource: Placement, by: site,', 'resources.Inspection.references.contact.has.by: Placement.site does not refer to Person');

// ── 4. the domains of this repo ──

for (const file of fs.readdirSync(path.join(SPECS, 'be')).filter((f) => f.endsWith('.domain.yaml')).sort()) {
  const make = () => emitNeudelaSpec(loadDomain(path.join(SPECS, 'be', file)));
  const { text: first, spec: made } = make();
  const loaded = loadSpecText(first, file);
  const { ok, errors } = validateSpec(loaded);
  const layout = starterLayout(loaded);
  const problems = ok ? checkLayoutText(layout, loaded).map((p) => `layout: ${p}`) : errors.map((e) => `${e.path}: ${e.message}`);
  if (first !== make().text || layout !== starterLayout(loaded)) problems.push('two runs differ');
  if (/\ban (us[aeiou]|unit)/i.test(first)) problems.push(`says "${/\ban (us[aeiou]|unit)\w*/i.exec(first)[0]}"`);
  if (!problems.length && !emitApp(loaded, { layout }).get('mock/seed.ts').includes('domain: {')) problems.push('mock/seed.ts has no definition');
  check(`specs/be/${file}: ${Object.keys(made.app.pages).length - 1} pages, valid and the same twice`, problems);
}
check('inspection.domain.yaml: its starter layout is valid', checkLayoutText(starterLayout(spec), spec));
{
  const layout = yaml.load(starterLayout(spec));
  layout.pages.inspection = { ...layout.pages.inspection, result: { template: 'aside-main' } };
  check('…and may say how the result of the work is arranged', checkLayoutText(yaml.dump(layout), spec));
}
const withTabs = (...related) => {
  const layout = yaml.load(starterLayout(spec));
  layout.pages.person = { ...layout.pages.person, detail: { related } };
  return checkLayoutText(yaml.dump(layout), spec);
};
is('related: one of them can be the tab that opens', [withTabs({ page: 'roleGrant' }, { page: 'placement', first: true }), withTabs({ page: 'roleGrant', first: true }, { page: 'placement', first: true })],
  [[], ['person.detail.related[1]: only one of them can be first']]);

// ── 5. the app ──

const { allows, inOrder, offered, screenOf } = await runtime('resource/steps.ts');
const { refusalOf } = await runtime('resource/refusal.ts');
const { boundTo } = await runtime('resource/related.ts');
const { buildPatch, valuesFromRecord } = await runtime('resource/payload.ts');
const { resourceService } = await runtime('service/resource.ts');
const { evaluate, readBy } = await runtime('resource/expr.ts');
const { recordName } = await runtime('resource/names.ts');
const { searchLookup } = await runtime('service/lookupService.ts');
const { ApiError } = await runtime('service/index.ts');

const work = (status, more = {}) => ({ id: 'ins-1', status, inspector: { id: 'per-work' }, ...more });
const names = (list) => list.map((a) => a.name);
is('steps: by the status, until the service has answered', [names(offered(inspection.config, work('Not Started'))), names(offered(inspection.config, work('Completed'))), names(offered(inspection.config, work('Not Started'), ['cancel', 'fill']))],
  [['assign', 'cancel'], [], ['cancel']]);
const screen = (record, more) => screenOf(inspection.config, record, more).purpose;
is('the work of the person who has to do it', [
  screen(work('Not Started'), { me: 'per-work' }), screen(work('Changes Needed'), { me: 'per-work' }), screen(work('Not Started'), { me: 'per-check' }), screen(work('Completed'), { me: 'per-work' }), screen(work('In Progress'), {}), screen(work('In Progress'), { answer: ['cancel'] }),
], ['work', 'work', 'view', 'view', 'work', 'view']);
is('…and of the one who checks it', [screen(work('Pending Review'), { me: 'per-check' }), screen(work('Pending Review'), { me: 'per-work', answer: ['read'] })], ['check', 'view']);
const withoutRight = { ...inspection.config, actions: inspection.config.actions.filter((a) => a.name !== 'approve') };
is('…only with the right to', screenOf(withoutRight, work('Pending Review'), { me: 'per-check' }).purpose, 'view');
is('a form is put together while it is a draft', ['Draft', 'Published'].map((status) => [screenOf(sheetVersion.config, { status }).purpose, allows(sheetVersion.config, { status }, 'update')]), [['work', true], ['view', false]]);
const order = (config, record) => inOrder({ screen: [], steps: offered(config, record), edit: ['edit'], remove: ['delete'], step: (a) => a.name });
is('the most important first: what takes it further, edit, the rest, what cannot be undone', [order(person.config, { status: 'inactive' }), order(person.config, { status: 'active' })], [['activate', 'edit', 'resetPassword', 'delete'], ['edit', 'resetPassword', 'deactivate', 'delete']]);

const told = (status, kind, problem) => refusalOf(new ApiError(kind, 'as a form says it', { status, detail: '{"raw":"json"}', problem }));
is('refusals: by their word, and what is on screen is read again when it is old', [told(409, 'exists', 'status').stale, told(403, 'forbidden', 'own-work').stale, told(412, 'modified').stale, told(409, 'exists').stale, told(404, 'not-found').stale], [true, false, true, true, true]);
check('refusals: never raw', ['status', 'exists', 'own-access', 'last-admin', 'place', 'not-yours', 'own-work', 'no-one', 'not-yet', 'closed', 'drafts', 'answers', 'unchanged', 'definition', 'open-items', 'file-type', 'file-size', 'file-count']
  .filter((p) => /raw|as a form/.test(told(409, 'exists', p).message)));

/** What the app asks a service that answers with `rows`, and what it makes of the answer. */
async function asked(run, rows = [], status = 200) {
  const real = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (address) => { urls.push(decodeURIComponent(String(address)).replaceAll('+', ' ')); return Response.json(rows, { status, headers: { 'X-Total-Count': String(rows.length) } }); };
  try {
    return [await run(), urls.map((u) => u.replace(/^[^?]*\//, ''))];
  } finally {
    globalThis.fetch = real;
  }
}
const people = resourceService('/person');
const refused = async (run, status, body) => (await asked(() => run().then(() => 'done', ({ kind, message, problems = [] }) => [kind, message, problems.length]), body, status))[0];
is('refusals: a save and a delete say why as well, and are not taken for a conflict that is tried again', [
  await refused(() => people.patch('p', {}), 409, { problem: 'last-admin' }), await refused(() => people.remove('p'), 409, { problem: 'last-admin' }),
  await refused(() => people.patch('p', {}), 409, {}).then(([kind]) => kind), await refused(() => people.create({}), 400, { problem: 'answers', errors: [{ path: 'name', message: 'is required' }] }).then(([kind, , n]) => [kind, n]),
], [...['', ''].map(() => ['forbidden', 'Somebody has to be able to manage access for good. Give that right to another person first, without an end date.', 0]), 'modified', ['validation', 1]]);
const lookup = (key) => ({ noun: 'x', service: 'x', own: true, limit: 20, ...app.lookups.items[key] });
is('lookup: narrowed, searched by both lines', await asked(() => searchLookup(lookup('sheetVersionStatusPublished'), 'pintu'), [{ id: 'v1', name: 'Pintu', sheet: { id: 's', name: 'Pintu darurat' } }]),
  [[{ id: 'v1', name: 'Pintu', detail: 'Pintu darurat' }], ["sheetVersion?offset=0&limit=20&fields=id,name,sheet&filter=$[?(@.status=='Published' && (@.name=~/pintu/i || @.sheet.name=~/pintu/i))]"]]);
const refOf = (page, name) => app.pages[page].config.form.fields.find((f) => f.name === name);
is('choices: what they depend on, and what comes first', ['room', 'contact', 'site', 'sheetVersion'].map((name) => refOf('inspection', name).choice), [
  { of: 'inspection', with: ['site'], first: [{ name: 'site', label: 'lokasi' }] }, { of: 'inspection', with: ['site'], first: [{ name: 'site', label: 'lokasi' }] },
  { of: 'inspection', with: ['sheetVersion', 'inspector'] }, { of: 'inspection', with: ['site', 'inspector'] },
]);
is('choices: values a record has itself are in the filter', [refOf('placement', 'person').choice, refOf('placement', 'person').lookup], [undefined, 'personStatusActive']);
is('lookup: what goes with the rest of the form, and whether one still does', [
  (await asked(() => searchLookup(lookup('room'), 'lo', undefined, { params: { choiceFor: 'inspection.create.room', 'choiceWith.site': 'site-a' } })))[1],
  (await asked(() => searchLookup(lookup('room'), '', undefined, { params: { choiceFor: 'inspection.create.room' }, id: 'room-b1' })))[1],
], [["room?offset=0&limit=20&fields=id,name,site&filter=$[?(@.name=~/lo/i || @.site.name=~/lo/i)]&choiceFor=inspection.create.room&choiceWith.site=site-a"], ["room?offset=0&limit=20&fields=id,name,site&filter=$[?(@.id=='room-b1')]&choiceFor=inspection.create.room"]]);
is('lookup: a record without a name, by what it belongs to', (await asked(() => searchLookup(lookup('roleGrant'), ''), [{ id: 'g1', person: { name: 'Ana' }, role: { name: 'Admin' } }]))[0], [{ id: 'g1', name: 'Ana · Admin', detail: '' }]);

const { inspectionPhoto } = app.pages;
is('a record without a name goes by what it is, not by its id', [recordName(inspectionPhoto.config, { id: 'x-1' }), evaluate(inspectionPhoto.config.list.rowFrom.fileName, { id: 'x-1' }), recordName(roleGrant.config, { id: 'x-1' }), recordName(person.config, { id: 'x-1', name: 'Ana' })],
  ['Inspection photo', 'Inspection photo', 'Pemberian peran', 'Ana']);

const sentTo = [];
const service = { list: async (params) => { sentTo.push(params.filter); return { data: [], total: 0 }; }, create: async (body) => { sentTo.push(body); } };
const bound = boundTo({ id: 'per-work', name: 'Wawan' }, { ...person.config.related[0], load: null }, { service, lookups: {}, ...roleGrant.config });
await bound.service.list({ filter: '$[?(@.reaches==1)]' });
await bound.service.create({ role: { id: 'role-work' } });
is('related: only those of this record, and a new one refers to it', sentTo, [['$[?(@.reaches==1)]', "$[?(@.person.id=='per-work')]"], { role: { id: 'role-work' }, person: { id: 'per-work' } }]);
is('related: the record itself is neither a column, a filter, a field nor a title', [
  bound.list.columns[0].key, bound.list.columns.some((c) => c.key === 'person'), bound.list.filterFields.some((f) => f.key === 'person'), bound.form.fields.some((f) => f.name === 'person'), bound.form.guard.some((g) => g.required === 'person.id'), bound.list.mobileCard.title, bound.list.card.searchParam, bound.form.description,
], ['role', false, false, false, false, 'role', ['role.name', 'site.name', 'region.name'], 'Orang: Wawan. Isian bertanda * wajib diisi.']);
is('related: …nor does a card on a phone say it, or its own title again', [roleGrant.config.list.mobileCard.subtitle, bound.list.mobileCard.subtitle].map((e) => readBy(e)), [['role', 'site'], ['site']]);
const grant = { id: 'g1', person: { id: 'per-work', name: 'Wawan' }, role: { id: 'role-work', name: 'Petugas' }, startDate: '2026-01-01' };
const filled = valuesFromRecord(bound.form, grant);
is('related: edited there, it goes on referring to the record', buildPatch(bound.form, grant, filled, { ...filled, startDate: '2026-02-01' }), { startDate: '2026-02-01' });
const asPage = (navigation) => boundTo({ id: 'x', name: 'X' }, person.config.related[0], { service, lookups: {}, ...roleGrant.config, layout: { form: { mode: 'page', navigation, rows: [] } } }).layout.form.mode;
is('related: a form that is a page is a dialog there, but for one in steps', [asPage('scroll'), asPage('steps')], ['dialog', 'page']);
is('values: a day, a related record without a name, and one that is not there', [evaluate({ day: 'since' }, { since: '2020-01-31' }), evaluate({ ref: 'grant', text: 'Open it' }, { grant: { id: 'x' } }), evaluate({ ref: 'grant', text: 'Open it' }, {}) ?? null], ['Jan 31, 2020', 'Open it', null]);

console.log(failures ? `${failures} failure(s)` : 'domain OK');
process.exit(failures ? 1 : 0);
