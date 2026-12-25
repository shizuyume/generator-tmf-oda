#!/usr/bin/env node
/**
 * The mock API of a portal made from a domain definition (mock/mockApi.ts + mock/domain.ts of the
 * reference app) against the contract, generators/be-go/docs/app-contract.md: signing in, rights and
 * how far they reach, steps, files, forms that are filled in, access reviews. The portal is tested with
 * it, so it has to answer as the Go service does (generators/be-go/scenarios/inspection has the same
 * cases for that one). No install, no browser.
 *
 *   node generators/fe-neudela/tools/neudela-mock-check.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import url from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';
import { GENERATORS, NEUDELA_LAB } from '../../shared/paths.mjs';

const mock = (file) => import(url.pathToFileURL(path.join(NEUDELA_LAB, 'mock', file)).href);
const { mockApi } = await mock('mockApi.ts');
const { PASSWORD } = await mock('domain.ts');
const definition = yaml.load(fs.readFileSync(path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', 'inspection.domain.yaml'), 'utf8'));

// ── the mock, served as the dev server does it ──

const BASE = `/${definition.basePath}`;
const collection = (r) => r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1);
const resources = definition.resources.map((r) => {
  const own = [...r.fields, ...(r.references ?? []), ...(r.collections ?? [])].map((x) => x.name);
  return {
    path: `/${collection(r)}`, label: r.name, patch: true, timestamps: false, rules: [], create: ['id', ...own], update: own,
    lists: (r.collections ?? []).map((c) => c.name),
    references: (r.references ?? []).map((x) => ({ field: x.name, path: `/${collection(definition.resources.find((y) => y.name === x.resource))}`, required: x.required })),
    items: (r.examples ?? []).map((e, i) => ({ id: `${collection(r)}-${i + 1}`, ...e })),
  };
});
const domain = { ...definition, resources: definition.resources.map(({ examples: _examples, ...r }) => r) };

let answer;
/** A service with the examples of the domain and nothing else. */
const beginAnew = (tidyEvery) => mockApi({ name: 'mock', backend: 'go', apiBase: BASE, latencyMs: 0, lookups: {}, resources: structuredClone(resources), domain, tidyEvery })
  .configureServer({ config: { logger: { info() {} } }, middlewares: { use: (f) => { answer = f; } } });
beginAnew();
const server = http.createServer((req, res) => answer(req, res, () => { res.statusCode = 404; res.end(); }));
await new Promise((resolve) => { server.listen(0, resolve); });
const origin = `http://localhost:${server.address().port}${BASE}`;

const cookies = {};
/** A request of somebody who has signed in, or not; a Buffer goes as a file. */
async function call(who, method, address, body, headers = {}) {
  const file = Buffer.isBuffer(body);
  const res = await fetch(origin + address, {
    method,
    headers: { ...(cookies[who] ? { cookie: cookies[who] } : {}), 'content-type': file ? 'image/jpeg' : 'application/json', ...headers },
    body: body === undefined || file ? body : JSON.stringify(body),
  });
  const cookie = res.headers.get('set-cookie');
  if (cookie) [cookies[who]] = cookie.split(';');
  const text = await res.text();
  let said = text;
  try { said = JSON.parse(text); } catch { /* a file, or nothing */ }
  return { status: res.status, body: said };
}

let passed = 0;
let failures = 0;
function check(label, got, wanted) {
  if (isDeepStrictEqual(got, wanted)) {
    passed += 1;
    return;
  }
  failures += 1;
  console.log(`FAIL  ${label}\n        wanted ${JSON.stringify(wanted)}\n        got    ${JSON.stringify(got)}`);
}
/** `409 status`, or `404` when there is no reason a program could tell. */
const refusal = ({ status, body }) => (body?.problem ? `${status} ${body.problem}` : String(status));
const problems = ({ body }) => (body.errors ?? []).map((e) => `${e.path} ${e.code}`);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

// ── signing in ──

check('nobody has signed in', refusal(await call('x', 'GET', '/access')), '401 session');
for (const login of ['ana', 'nobody']) check(`${login} with a wrong password`, refusal(await call('x', 'POST', '/session', { login, password: 'nope' })), '401 credentials');
for (const who of ['ana', 'cika', 'wawan', 'oki']) check(`${who} signs in`, (await call(who, 'POST', '/session', { login: who.toUpperCase(), password: PASSWORD })).status, 200);

// ── rights, and how far they reach ──

const rights = async (who) => (await call(who, 'GET', '/access')).body.permissions;
check('wawan may do his inspections', (await rights('wawan')).inspection, ['list', 'read', 'start', 'fill', 'submit']);
check('wawan has nothing to do with people', (await rights('wawan')).person, []);
check('buttons that are allowed one by one', (await rights('ana')).person, ['list', 'read', 'create', 'update', 'deactivate', 'activate', 'resetPassword']);
const seen = async (who) => (await call(who, 'GET', '/inspection?limit=50')).body.map((x) => x.id).sort();
check('ana sees everything', await seen('ana'), ['ins-1', 'ins-2', 'ins-3']);
check('cika sees the west', await seen('cika'), ['ins-1', 'ins-2']);
check('wawan sees his own', await seen('wawan'), ['ins-1']);
check('a record out of reach', refusal(await call('wawan', 'GET', '/inspection/ins-3')), '404');
check('a collection without a right', refusal(await call('wawan', 'GET', '/person')), '403');
check('a record made out of reach', refusal(await call('cika', 'POST', '/inspection', { dueAt: '2030-01-01T00:00:00Z', sheetVersion: { id: 'ver-door-1' }, site: { id: 'site-c' } })), '403 place');
const made = (await call('cika', 'POST', '/inspection', { dueAt: '2030-01-01T00:00:00Z', sheetVersion: { id: 'ver-door-1' }, site: { id: 'site-a' }, status: 'Completed' })).body;
check('what only the service writes', [made.status, /^INS-\d{8}-001$/.test(made.name)], ['Not Started', true]);

// ── filling in ──

const INS = '/inspection/ins-1';
const steps = async (who) => (await call(who, 'GET', `${INS}/actions`)).body;
check('what wawan can do with it', await steps('wawan'), ['start']);
check('what cika can do with it', await steps('cika'), ['update', 'assign', 'cancel']);
check('somebody else does not start it', refusal(await call('cika', 'POST', `${INS}/start`)), '404');
check('a file of the work itself', (await call('ana', 'PUT', `${INS}/letter`, PNG)).status, 200);
let doc = (await call('wawan', 'POST', `${INS}/start`)).body;
check('started', [doc.record.status, doc.round.number, doc.may], ['In Progress', 1, ['fill', 'submit']]);
check('…which stays as it is from then on', [refusal(await call('ana', 'PUT', `${INS}/letter`, PNG)), refusal(await call('ana', 'DELETE', `${INS}/letter`))], ['409 status', '409 status']);
const { revision } = doc.round;
check('saved', (await call('wawan', 'PUT', `${INS}/fill`, { answers: { terbuka: 'fail', jumlah: '9' } }, { 'if-match': revision })).status, 200);
check('saved on an older state', refusal(await call('wawan', 'PUT', `${INS}/fill`, { answers: { jumlah: '3' } }, { 'if-match': revision })), '412');
doc = (await call('cika', 'GET', `${INS}/fill`)).body;
check('others only see how far it is', [doc.answers, doc.files, doc.progress], [{}, {}, { done: 2, total: 5 }]);
let sent = await call('wawan', 'POST', `${INS}/submit`, { answers: {} });
check('not ready to be sent', [refusal(sent), problems(sent)], ['400 answers', ['sebab required', 'foto files-min', 'jumlah max', 'ttd required']]);
check('a program called photo.jpg', refusal(await call('wawan', 'POST', `${INS}/fill/foto/file?name=a.jpg`, Buffer.from('MZ program'))), '400 file-type');
const photo = (await call('wawan', 'POST', `${INS}/fill/foto/file?name=a.jpg`, JPEG)).body;
check('a photo', [photo.name, photo.type], ['a.jpg', 'image/jpeg']);
const open = async (who) => (await call(who, 'GET', photo.url.slice(BASE.length))).status;
check('the photo before it is sent', [await open('wawan'), await open('cika')], [200, 404]);
await call('wawan', 'POST', `${INS}/fill/ttd/file`, PNG);
for (let i = 0; i < 2; i += 1) sent = await call('wawan', 'POST', `${INS}/submit`, { answers: { sebab: 'Engsel rusak', jumlah: '3' } }, { 'idempotency-key': 'once' });
check('sent, and once more with the same key', [sent.status, sent.body.record.status, sent.body.progress], [200, 'Pending Review', { done: 5, total: 5 }]);
check('the photo after it was sent', [await open('cika'), await open('oki')], [200, 404]);

check('cika decides', (await call('cika', 'GET', `${INS}/fill`)).body.may, ['approve', 'revise']);
check('sending back needs a note', problems(await call('cika', 'POST', `${INS}/revise`, {})), ['note required']);
doc = (await call('cika', 'POST', `${INS}/revise`, { note: 'Foto kabur', fields: [{ code: 'foto', note: 'Ulangi' }] })).body;
check('sent back', [doc.record.status, doc.decision.what], ['Changes Needed', 'revise']);
doc = (await call('wawan', 'POST', `${INS}/start`)).body;
check('the second round has the answers and photos, not the signature', [doc.round.number, doc.answers.jumlah, Object.keys(doc.files), doc.decision.fields], [2, '3', ['foto'], [{ code: 'foto', note: 'Ulangi' }]]);
await call('wawan', 'POST', `${INS}/fill/ttd/file`, PNG);
check('nothing changed', refusal(await call('wawan', 'POST', `${INS}/submit`, { answers: {} })), '409 unchanged');
check('nothing changed, but said why', (await call('wawan', 'POST', `${INS}/submit`, { answers: {}, note: 'Sudah benar' })).status, 200);
doc = (await call('cika', 'POST', `${INS}/approve`)).body;
check('approved', [doc.record.status, doc.rounds.map((r) => r.decision)], ['Completed', ['revise', 'approve']]);
check('the history', (await call('cika', 'GET', '/inspectionHistory?limit=50&inspection.id=ins-1')).body.map((h) => h.toStatus).reverse(), ['In Progress', 'Pending Review', 'Changes Needed', 'In Progress', 'Pending Review', 'Completed']);

// ── the matrix, people ──

check('nobody changes their own rights', refusal(await call('ana', 'PUT', '/role/role-admin/matrix', { rows: [{ feature: 'ftr-people', rights: { update: false } }] })), '403 own-access');
const matrix = await call('ana', 'PUT', '/role/role-work/matrix', { rows: [{ feature: 'ftr-work', rights: { update: false } }] });
check('a right is taken', matrix.body.rows.find((r) => r.feature === 'ftr-work').rights, { read: true, update: false });
check('at once', refusal(await call('oki', 'POST', '/inspection/ins-3/start')), '403');
const { password } = (await call('ana', 'POST', '/person/per-work/resetPassword')).body;
check('the session ends with a reset', refusal(await call('wawan', 'GET', '/access')), '401 session');
check('a temporary password', (await call('wawan', 'POST', '/session', { login: 'wawan', password })).body.mustChangePassword, true);
check('nothing else before it is changed', refusal(await call('wawan', 'GET', '/inspection')), '403 password-change');
check('changed', (await call('wawan', 'PUT', '/session/password', { current: password, password: 'a-better-one' })).status, 204);
check('and on', (await call('wawan', 'GET', '/inspection')).status, 200);
check('deactivated', (await call('ana', 'POST', '/person/per-other/deactivate', { statusReason: 'Pindah' })).body.status, 'inactive');
check('signed out by that', refusal(await call('oki', 'GET', '/access')), '401 session');
check('and not in again', refusal(await call('oki', 'POST', '/session', { login: 'oki', password: PASSWORD })), '403 inactive');
check('not oneself', refusal(await call('ana', 'POST', '/person/per-admin/deactivate', { statusReason: 'x' })), '403 own-access');
check('the log', (await call('ana', 'GET', '/auditEntry?limit=5&objectType=person')).body.map((a) => a.action), ['deactivate', 'resetPassword']);
const has = async (id, who = 'ana') => { const r = await call(who, 'GET', `/person/${id}/password`); return r.status === 200 ? r.body.set : r.status; };
const fresh = (await call('ana', 'POST', '/person', { name: 'Baru', login: 'baru' })).body.id;
const without = await has(fresh);
await call('ana', 'POST', `/person/${fresh}/resetPassword`);
check('who has a password, told to whoever may give one', [without, await has(fresh), await has('per-work'), await has('nobody'), await has('per-work', 'cika')], [false, true, true, 404, 403]);

// ── putting a form in force, access reviews ──

const version = (await call('ana', 'POST', '/sheetVersion/ver-door-1/newVersion')).body;
check('a new version', [version.number, version.status], [2, 'Draft']);
check('one draft at a time', refusal(await call('ana', 'POST', '/sheetVersion/ver-door-1/newVersion')), '409 exists');
check('what is in force stays as it is', [refusal(await call('ana', 'PATCH', '/sheetVersion/ver-door-1', { name: 'x' })), refusal(await call('ana', 'PUT', '/sheetVersion/ver-door-1/cover', PNG))], ['409 status', '409 status']);
await call('ana', 'PATCH', `/sheetVersion/${version.id}`, { section: [] });
const refused = await call('ana', 'POST', `/sheetVersion/${version.id}/publish`, { changeNote: 'x' });
check('not without sections', [refusal(refused), refused.body.errors[0].code], ['400 definition', 'VP-02']);
const opened = () => call('ana', 'POST', '/accessReview', { name: 'Q1', dueDate: '2030-01-01T00:00:00Z', reviewer: { id: 'per-admin' }, secondReviewer: { id: 'per-check' } });
check('nobody reviews who may not decide', [(await opened()).body.errors[0].path, (await opened()).body.errors[0].code], ['secondReviewer', 'choice']);
await call('ana', 'PUT', '/role/role-check/matrix', { rows: [{ feature: 'ftr-review', rights: { read: true, update: true } }] });
const review = (await opened()).body;
const items = (await call('ana', 'GET', `/accessReviewItem?limit=50&accessReview.id=${review.id}`)).body;
check('one item per grant of who is active, their own for somebody else', [items.length, items.filter((i) => i.reviewer.id === 'per-check').length], [4, 1]);
const about = (person, role) => items.find((i) => i.personSnapshot === person && i.roleSnapshot === role);
check('in words, as it is at that moment', [about('Cika Pemeriksa', 'Pemeriksa'), about('Wawan Petugas', 'Petugas')].map((i) => i && [i.rightsSnapshot.split('\n').at(-1), i.workSnapshot, i.indicator.map((x) => x.code)]), [
  ['Pemeriksaan hasil: Lihat, Setujui', 'Tidak ada', []], ['Pengerjaan sendiri: Lihat', 'Gedung A', []],
]);
const decide = async (item, body, who = 'ana') => { const r = await call(who, 'POST', `/accessReviewItem/${item.id}/decide`, body); return r.status === 200 ? r.body : [refusal(r), ...(r.body.errors ?? []).map((e) => `${e.path} ${e.code}`)].join(' '); };
const wawan = about('Wawan Petugas', 'Petugas');
check('a change needs a reason, and is followed up', [await decide(wawan, { decision: 'needs_change' }), await decide(wawan, { decision: 'not_reviewed' }), (await decide(wawan, { decision: 'needs_change', note: 'x' })).followUpStatus], ['400 note required', '400 decision option', 'pending']);
check('what fits after all has neither', (({ note, followUpStatus }) => [note, followUpStatus])(await decide(wawan, { decision: 'appropriate' })), [undefined, undefined]);
check('only by who was asked', await decide(wawan, { decision: 'appropriate' }, 'cika'), '403 not-yours');
check('closed too early', [refusal(await call('ana', 'POST', `/accessReview/${review.id}/close`)), (await call('ana', 'GET', `/accessReview/${review.id}/actions`)).body.includes('close')], ['409 open-items', false]);
const alone = await call('ana', 'POST', '/accessReview', { name: 'Q2', dueDate: '2030-01-01T00:00:00Z', reviewer: { id: 'per-admin' } });
check('one\'s own needs somebody else', [refusal(alone), alone.body.errors[0].path, alone.body.errors[0].code], ['409 own-access', 'secondReviewer', 'required']);

await call('ana', 'PUT', '/role/role-work/matrix', { rows: [{ feature: 'ftr-people', rights: { read: true }, buttons: { 'person.resetPassword': true } }] });
check('who does not manage access does not get the password of who does', [refusal(await call('wawan', 'POST', '/person/per-admin/resetPassword')), (await call('wawan', 'GET', '/person/per-admin/actions')).body], ['403 rights', []]);
await call('ana', 'POST', '/placement/plc-work/repeat', { startDate: '2026-12-01', reason: 'x' });
check('the log says it in words', (await call('ana', 'GET', '/auditEntry?limit=1&objectType=placement')).body[0].change.map((c) => `${c.attribute}: ${c.newValue}`), ['Mulai: 2026-12-01', 'person: Wawan Petugas', 'site: Gedung A']);

// ── who can be asked to do what, and where ──

const matrixOf = (rows) => call('ana', 'PUT', '/role/role-work/matrix', { rows });
await matrixOf([{ feature: 'ftr-work', rights: { update: true } }]);
const asked = (site, who) => call('ana', 'POST', '/inspection', { dueAt: '2030-01-01T00:00:00Z', sheetVersion: { id: 'ver-door-1' }, site: { id: site }, ...(who ? { inspector: { id: who } } : {}) });
const elsewhere = await asked('site-b', 'per-work');
check('work only goes to who can do it there', [elsewhere.status, problems(elsewhere)], [422, ['inspector able']]);
check('…also when it is given away later', problems(await call('ana', 'POST', '/inspection/ins-2/assign', { inspector: { id: 'per-work' } })), ['inspector able']);
const work = (await asked('site-a', 'per-work')).body;
check('…or moved', problems(await call('ana', 'PATCH', `/inspection/${work.id}`, { site: { id: 'site-b' } })), ['inspector able']);

const grant = (who, role, more) => call('ana', 'POST', '/roleGrant', { person: { id: who }, role: { id: role }, startDate: '2026-01-01T00:00:00Z', ...more });
check('a grant says for which place it is, or why for all', [problems(await grant('per-work', 'role-work', { reaches: 'one_site' })), problems(await grant('per-work', 'role-work', { reaches: 'everything' }))], [['site required'], ['reason required']]);
check('one\'s own work, as far as the grant goes', (await seen('wawan')).includes(work.id), true);
await call('ana', 'PATCH', '/roleGrant/grt-work', { endDate: '2026-02-01T00:00:00Z' });
await grant('per-work', 'role-work', { reaches: 'one_site', site: { id: 'site-b' } });
const moved = (await asked('site-b', 'per-work')).body;
check('…and no further', await seen('wawan'), [moved.id]);

check('only the buttons that are named change', [
  refusal(await matrixOf([{ feature: 'ftr-people', buttons: ['person.activate'] }])),
  (await matrixOf([{ feature: 'ftr-people', buttons: { 'person.activate': true } }])).body.rows.find((r) => r.feature === 'ftr-people').buttons.filter((b) => b.allowed).map((b) => b.action),
], ['400', ['person.resetPassword', 'person.activate']]);

await call('ana', 'POST', '/person/per-work/deactivate', { statusReason: 'Cuti' });
await call('ana', 'POST', '/person/per-work/activate');
check('a session does not come back with the person', refusal(await call('wawan', 'GET', '/access')), '401 session');

await grant('per-check', 'role-admin', { reaches: 'everything', reason: 'Pengganti', endDate: '2030-01-01T00:00:00Z' });
check('an administrator for a while is not the one who has to remain', refusal(await call('cika', 'PATCH', '/roleGrant/grt-admin', { endDate: '2029-01-01T00:00:00Z' })), '409 last-admin');
const westward = { region: { id: 'reg-west' } };
check('nobody moves a place into their own reach', [refusal(await call('cika', 'PATCH', '/site/site-c', westward)), (await call('ana', 'PATCH', '/site/site-c', westward)).status], ['403 own-access', 200]);
check('one draft, however it is made', refusal(await call('ana', 'POST', '/sheetVersion', { name: 'Draf', reviewMode: 'none', sheet: { id: 'sht-door' } })), '409 exists');

for (let i = 0; i < 5; i += 1) await call('y', 'POST', '/session', { login: 'cika', password: 'no' });
check('locked after five wrong passwords', refusal(await call('y', 'POST', '/session', { login: 'cika', password: PASSWORD })), '429 locked');

// ── what can be chosen, next to what else a record refers to (choice_test.go has the same cases) ──

beginAnew();
for (const who of ['ana', 'cika', 'wawan']) await call(who, 'POST', '/session', { login: who, password: PASSWORD });
const id = (x) => ({ id: x });
const work2 = (more) => ({ dueAt: '2030-01-01T00:00:00Z', sheetVersion: id('ver-door-1'), site: id('site-a'), ...more });
const create = (who, more) => call(who, 'POST', '/inspection', work2(more));
/** What a list has when it is asked what can be chosen. */
const offered = async (who, list, what, given = {}) => {
  const { status, body } = await call(who, 'GET', `/${list}?choiceFor=${what}${Object.entries(given).map(([k, v]) => `&choiceWith.${k}=${v}`).join('')}`);
  return status === 200 ? body.map((r) => r.id).sort().join(' ') : status;
};
check('a room of another site is refused, whichever of the two changes', await (async () => {
  const made = (await create('ana', { room: id('room-a1') })).body.id;
  const change = async (body) => { const r = await call('ana', 'PATCH', `/inspection/${made}`, body); return r.status === 200 ? 200 : problems(r); };
  return [problems(await create('ana', { room: id('room-b1') })), await change({ site: id('site-b') }), await change({ room: id('room-b1') }), await change({ site: id('site-b'), room: id('room-b1') }), await change({ site: id('site-a'), room: null })];
})(), [['room choice'], ['room choice'], ['room choice'], 200, 200]);
check('…by a step and in a copy as well', [
  (await call('ana', 'POST', '/placement/plc-work/move', { room: id('room-a1') })).status, problems(await call('ana', 'POST', '/placement/plc-work/move', { site: id('site-b') })),
  problems(await call('ana', 'POST', '/placement/plc-work/repeat', { startDate: '2026-12-01', site: id('site-b') })), (await call('ana', 'POST', '/placement/plc-work/move', { site: id('site-b'), room: id('room-b1') })).status,
  (await call('ana', 'POST', '/placement/plc-work/move', { site: id('site-a'), room: null })).status,
], [200, ['room choice'], ['room choice'], 200, 200]);
check('only the rooms there are offered', [await offered('ana', 'room', 'inspection.create.room', { site: 'site-a' }), await offered('ana', 'room', 'placement.move.room', { site: 'site-b' }), await offered('ana', 'room', 'inspection.create.room'), await offered('ana', 'room', 'inspection.create.room', { site: 'nowhere' })],
  ['room-a1 room-a2', 'room-b1', 'room-a1 room-a2 room-b1', '']);
const contacts = () => Promise.all(['site-a', 'site-b', 'site-c'].map((site) => offered('ana', 'person', 'inspection.create.contact', { site })));
check('who has a placement in the region', [await contacts(), problems(await create('ana', { contact: id('per-other') }))], [['per-work', 'per-work', ''], ['contact choice']]);
await call('ana', 'PATCH', '/placement/plc-work', { endDate: '2026-01-02' });
check('…now', await contacts(), ['', '', '']);
const toDo = (site) => offered('ana', 'person', 'inspection.create.inspector', { site });
check('whoever no longer works somewhere is not offered there', [await toDo('site-a'), await toDo('site-c')], ['per-check', '']);
for (const x of ['plc-work', 'plc-other']) await call('ana', 'PATCH', `/placement/${x}`, { endDate: null });
const reach = async (given, list = 'site') => offered('cika', list, `inspection.create.${list}`, given);
check('only the places somebody reaches', [await reach(), await reach({ sheetVersion: 'ver-door-1' }), await reach({}, 'sheetVersion'), await reach({ site: 'site-c' }, 'sheetVersion'), await offered('ana', 'site', 'inspection.create.site')],
  ['site-a site-b', 'site-a site-b', 'ver-door-1', '', 'site-a site-b site-c']);
const far = await create('cika', { site: id('site-c') });
check('a refusal says what is out of reach', [refusal(far), problems(far), problems(await call('cika', 'PATCH', '/inspection/ins-1', { site: id('site-c') })), problems(await call('cika', 'POST', '/placement/plc-work/move', { site: id('site-c') }))], ['403 place', ['site place'], ['site place'], ['site place']]);
const topic = { site: 'site-a', sheetVersion: (await call('ana', 'POST', '/sheetVersion', { name: 'Kebersihan', reviewMode: 'none', sheet: id((await call('ana', 'POST', '/sheet', { name: 'Kebersihan' })).body.id), topic: id('top-clean') })).body.id };
check('a kind of work is out of reach as well', [await reach({ sheetVersion: topic.sheetVersion }), await offered('ana', 'person', 'inspection.create.inspector', topic)], ['', 'per-check per-work']);
const able = [];
for (const site of ['site-a', 'site-b', 'site-c']) {
  const can = [];
  for (const who of ['per-admin', 'per-check', 'per-other', 'per-work']) {
    const made = await create('ana', { site: id(site), inspector: id(who) });
    if (made.status === 201 || problems(made).every((p) => p.endsWith(' checker'))) can.push(who); // that nobody else could check it is another matter
  }
  able.push([await offered('ana', 'person', 'inspection.create.inspector', { site, sheetVersion: 'ver-door-1' }), can.join(' ')]);
}
check('whoever is offered can do it there, and nobody else', able, [['per-check per-work', 'per-check per-work'], ['', ''], ['per-other', 'per-other']]);
check('…as far as it is known', await offered('ana', 'person', 'inspection.assign.inspector'), 'per-check per-other per-work');
await call('ana', 'PATCH', '/site/site-b', { closedOn: '2026-01-02' });
check('a site that is closed', [await offered('ana', 'site', 'inspection.create.site'), problems(await create('ana', { site: id('site-b') })), (await call('ana', 'PATCH', '/inspection/ins-2', { dueAt: '2031-01-01T00:00:00Z', site: id('site-b') })).status], ['site-a site-c', ['site choice'], 200]);
check('who may not do what it is for is told nothing', [await offered('wawan', 'room', 'inspection.create.room'), await offered('ana', 'room', 'inspection.fly.room'), await offered('ana', 'room', 'inspection.create.site'), await offered('ana', 'person', 'roleGrant.create.nobody')], [403, 403, 400, 400]);

// ── work nobody can do any more, or could check ──

let tidyEvery;
/** What happens to ins-1, wawan's work, in a world of its own: whose it is afterwards. */
async function afterwards(...changes) {
  beginAnew(tidyEvery);
  for (const who of ['ana', 'cika', 'wawan', 'oki']) await call(who, 'POST', '/session', { login: who, password: PASSWORD });
  for (const change of changes) {
    const r = await call('ana', ...change);
    if (r.status >= 400) return `${r.status} ${JSON.stringify(r.body)}`;
  }
  return (await call('ana', 'GET', INS)).body.inspector?.id ?? 'nobody';
}
const TODAY = new Date().toISOString().slice(0, 10);
const [GRANT, PLACE] = ['/roleGrant/grt-work', '/placement/plc-work'];
for (const [what, wanted, ...changes] of [
  ['a grant that has ended', 'nobody', ['PATCH', GRANT, { endDate: '2026-02-01T00:00:00Z' }]],
  ['a grant that ends later', 'per-work', ['PATCH', GRANT, { endDate: '2030-01-01T00:00:00Z' }]],
  ['a grant for another place', 'nobody', ['PATCH', GRANT, { site: { id: 'site-b' } }]],
  ['a grant for something else', 'nobody', ['POST', '/roleGrantTopic', { roleGrant: { id: 'grt-work' }, topic: { id: 'top-clean' } }]],
  ['work elsewhere', 'nobody', ['PATCH', PLACE, { endDate: '2026-02-01' }]],
  ['work here until today', 'per-work', ['PATCH', PLACE, { endDate: TODAY }]],
  ['moved to another place', 'nobody', ['POST', `${PLACE}/move`, { site: { id: 'site-b' } }]],
  ['work here by another placement', 'per-work', ['POST', '/placement', { startDate: '2026-01-01', person: { id: 'per-work' }, site: { id: 'site-a' } }], ['PATCH', PLACE, { endDate: '2026-02-01' }]],
  ['deactivated, and active again', 'nobody', ['POST', '/person/per-work/deactivate', { statusReason: 'x' }], ['POST', '/person/per-work/activate']],
]) check(`whose work it is: ${what}`, await afterwards(...changes), wanted);

await afterwards();
await call('wawan', 'POST', `${INS}/start`);
await call('wawan', 'PUT', `${INS}/fill`, { answers: { jumlah: '3' } });
await call('ana', 'POST', '/person/per-work/deactivate', { statusReason: 'Keluar' });
const freed = (await call('cika', 'GET', INS)).body;
check('what was begun waits for somebody else', [freed.status, freed.inspector], ['In Progress', undefined]);
const [released] = (await call('cika', 'GET', '/inspectionHistory?limit=1&inspection.id=ins-1')).body;
check('…and the history says why', [released.fromStatus, released.toStatus, released.inspector, released.actor.id, released.reason], ['In Progress', 'In Progress', undefined, 'per-admin', 'Petugasnya tidak bisa mengerjakannya lagi.']);
check('…and the log', (await call('ana', 'GET', '/auditEntry?limit=9&objectType=inspection')).body[0].action, 'release');
await grant('per-other', 'role-work', { reaches: 'one_site', site: { id: 'site-a' } });
await call('cika', 'POST', `${INS}/assign`, { inspector: { id: 'per-other' } });
check('somebody else goes on with the answers', (await call('oki', 'GET', `${INS}/fill`)).body.answers, { jumlah: '3' });

await afterwards(['PATCH', PLACE, { endDate: '2026-02-01' }]);
check('nobody is asked where they no longer work', problems(await call('ana', 'POST', `${INS}/assign`, { inspector: { id: 'per-work' } })), ['inspector able']);

await afterwards();
check('no work where nobody could check it', problems(await asked('site-c')), ['site checker']);
check('nor for the only one who could', [problems(await asked('site-a', 'per-check')), problems(await call('ana', 'POST', `${INS}/assign`, { inspector: { id: 'per-check' } }))], [['site checker'], ['inspector checker']]);
const plan = (site, more) => call('ana', 'POST', '/inspectionPlan', { sheet: { id: 'sht-door' }, site: { id: site }, ...more });
const west = (await plan('site-a')).body;
check('nor a plan for it', [problems(await plan('site-c')), problems(await call('ana', 'PATCH', `/inspectionPlan/${west.id}`, { site: { id: 'site-c' } })), (await plan('site-c', { endDate: '2026-01-01' })).status], [['site checker'], ['site checker'], 201]);
const next = (await call('ana', 'POST', '/sheetVersion/ver-door-1/newVersion')).body;
await call('ana', 'PATCH', '/roleGrant/grt-check', { region: { id: 'reg-east' } });
check('a plan can still be ended', (await call('ana', 'PATCH', `/inspectionPlan/${west.id}`, { endDate: '2030-01-01' })).status, 200);
const publish = () => call('ana', 'POST', `/sheetVersion/${next.id}/publish`, { changeNote: 'x' });
check('nor a form that is planned there', refusal(await publish()), '409 no-checker');
await call('ana', 'PATCH', `/sheetVersion/${next.id}`, { reviewMode: 'none' });
check('unless nobody has to check it', (await publish()).body.status, 'Published');

// what the service does by itself, here all the time
tidyEvery = 10;
const soon = async (is) => { for (let i = 0; i < 100 && !await is(); i += 1) await new Promise((resolve) => { setTimeout(resolve, 10); }); };
const state = async (id) => { const { status, inspector } = (await call('ana', 'GET', `/inspection/${id}`)).body; return `${inspector?.id ?? 'nobody'} ${status}`; };
await afterwards(['PUT', '/role/role-work/matrix', { rows: [{ feature: 'ftr-work', rights: { update: false } }] }]);
await soon(async () => await state('ins-1') === 'nobody Not Started');
check('work of a role that may do it no longer', await state('ins-1'), 'nobody Not Started');
await afterwards();
await call('wawan', 'POST', `${INS}/start`);
await call('ana', 'PATCH', INS, { closesAt: '2026-01-01T00:00:00Z' });
await call('ana', 'PATCH', '/inspection/ins-2', { closesAt: '2026-01-01T00:00:00Z' });
await soon(async () => await state('ins-2') === 'nobody Expired');
check('work whose time is over is closed', [await state('ins-1'), await state('ins-2')], ['per-work Expired', 'nobody Expired']);
const [over] = (await call('cika', 'GET', '/inspectionHistory?limit=1&inspection.id=ins-1')).body;
check('…by nobody, and it says why', [over.fromStatus, over.toStatus, over.actor, over.reason], ['In Progress', 'Expired', undefined, 'Batas akhirnya lewat dan belum dikirim.']);
check('…and that is the end of it', [refusal(await call('ana', 'POST', `${INS}/assign`, { inspector: { id: 'per-work' } })), refusal(await call('wawan', 'POST', `${INS}/submit`, {})), (await call('ana', 'GET', `${INS}/actions`)).body], ['409 status', '409 status', []]);
tidyEvery = undefined;

// ── a review goes to somebody else ──

await afterwards(['PUT', '/role/role-check/matrix', { rows: [{ feature: 'ftr-review', rights: { read: true, update: true } }] }]);
const q3 = (await opened()).body;
const itemsNow = async () => Object.fromEntries((await call('ana', 'GET', `/accessReviewItem?limit=50&accessReview.id=${q3.id}`)).body.map((i) => [i.roleGrant.id, i]));
const reviewers = async () => Object.entries(await itemsNow()).map(([g, i]) => `${g.slice(4)} ${i.reviewer.id.slice(4)}`).sort().join(', ');
await decide((await itemsNow())['grt-work'], { decision: 'needs_revoke', note: 'x' });
const handOver = (reviewer, secondReviewer, reason = 'Cuti') => call('ana', 'POST', `/accessReview/${q3.id}/handOver`, { reviewer: { id: reviewer }, secondReviewer: { id: secondReviewer }, reason });
check('only to who may decide, and never about themselves', [problems(await handOver('per-work', 'per-admin')), refusal(await handOver('per-check', 'per-check'))], [['reviewer choice'], '409 own-access']);
check('handed over', (await handOver('per-check', 'per-admin')).body.reviewer.id, 'per-check');
check('what was decided stays with who did', await reviewers(), 'admin check, check admin, check-works admin, other check, work admin');
const theirsNow = (await itemsNow())['grt-other'];
await decide(theirsNow, { decision: 'needs_change', note: 'x' }, 'cika');
const canNow = async () => (await call('ana', 'GET', `/accessReviewItem/${theirsNow.id}/actions`)).body;
check('while she is there, nobody else follows it up', [await canNow(), refusal(await call('ana', 'POST', `/accessReviewItem/${theirsNow.id}/followUp`, { followUpStatus: 'done' }))], [[], '403 not-yours']);
await call('ana', 'POST', '/person/per-check/deactivate', { statusReason: 'Keluar' });
check('once she is gone, somebody does', [await canNow(), (await call('ana', 'POST', `/accessReviewItem/${theirsNow.id}/followUp`, { followUpStatus: 'done' })).body.followUpStatus], [['followUp'], 'done']);

server.close();
console.log(failures ? `${failures} of ${passed + failures} checks failed` : `PASS  the mock API of a domain app answers ${passed} cases as the contract says`);
process.exit(failures ? 1 : 0);
