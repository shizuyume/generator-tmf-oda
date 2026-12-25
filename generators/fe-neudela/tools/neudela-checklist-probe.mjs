#!/usr/bin/env node
/**
 * The checklist service (results/be-go/operational-checklist-service) the way its three kinds of user
 * use it, over HTTP and a real database: who may do what with which data, the whole life of a checklist,
 * many people at once, and everything that has to be refused. The numbers are rules of the BRD.
 *
 *   node neudela-checklist-probe.mjs <http://localhost:3720> <password of the examples>
 *
 * neudela-go-live.mjs --checklist starts the service on an empty test database and runs this. It makes
 * people, forms and checklists, so never point it at a database somebody uses.
 */
import { deflateSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';

const [ORIGIN, PASSWORD] = process.argv.slice(2);
const API = `${ORIGIN}/tmf-api/operationalChecklist/v1`;

let failures = 0;
const say = (ok, label, more = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `\n        ${more}`}`);
};
const check = (label, got, wanted) => say(isDeepStrictEqual(got, wanted), label, `wanted ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);

// ── somebody at a browser ──

class Person {
  constructor(login) { this.login = login; }

  async call(method, path, body, headers = {}) {
    const file = Buffer.isBuffer(body);
    const res = await fetch(API + path, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body === undefined ? {} : { 'content-type': file ? 'image/png' : 'application/json' }), ...headers },
      body: body === undefined || file ? body : JSON.stringify(body),
    });
    const cookie = res.headers.get('set-cookie');
    if (cookie) [this.cookie] = cookie.split(';');
    const text = await res.text();
    let said;
    try { said = JSON.parse(text); } catch { said = text; }
    return { status: res.status, body: said, headers: res.headers, text };
  }

  /** The answer, which has to be a success. */
  async do(method, path, body, headers) {
    const r = await this.call(method, path, body, headers);
    if (r.status >= 400) throw new Error(`${this.login}: ${method} ${path} → ${r.status} ${r.text.slice(0, 400)}`);
    return r.body;
  }

  async signIn(password = PASSWORD) {
    return this.call('POST', '/session', { login: this.login, password });
  }
}
/** `409 status`, or `404`. */
const refusal = ({ status, body }) => (body?.problem ? `${status} ${body.problem}` : String(status));
const problems = ({ body }) => (body?.errors ?? []).map((e) => `${e.path} ${e.code}`);
const names = (list) => list.map((r) => r.name).sort();

/** A picture of its own, as a phone would send one. */
function picture(shade, side = 24) {
  const crcTable = Array.from({ length: 256 }, (_v, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => (buf.reduce((c, b) => crcTable[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
  const chunk = (type, data) => {
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(body));
    return Buffer.concat([head, body, tail]);
  };
  const size = Buffer.alloc(13); size.writeUInt32BE(side, 0); size.writeUInt32BE(side, 4); size.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: side }, (_r, y) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: side * 3 }, (_c, x) => (x * y + shade * 7) & 255))])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', size), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const admin = new Person('admin.contoh');
const budi = new Person('budi.contoh'); // does the work in building A
const sari = new Person('sari.contoh'); // checks in building A, works in building B
const visitor = new Person('visitor');

// ── signing in (BR-009 to BR-012) ──

console.log('\n── signing in ──');
check('without a session nothing is answered', refusal(await visitor.call('GET', '/checklist')), '401 session');
const [wrongPassword, wrongLogin] = [await budi.signIn('salah-sekali-1'), await new Person('tidak.ada').signIn('salah-sekali-1')];
check('a wrong password and an unknown login are told the same way', [refusal(wrongPassword), wrongPassword.text], [refusal(wrongLogin), wrongLogin.text]);
for (const p of [admin, budi, sari]) check(`${p.login} signs in`, (await p.signIn()).status, 200);
const cookie = (await budi.signIn()).headers.get('set-cookie');
check('the session is a cookie that scripts and other sites do not get', [/HttpOnly/i.test(cookie), /SameSite=Strict/i.test(cookie)], [true, true]);
const from = await budi.call('POST', '/checklist/chk-0001/start', {}, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
check('a request another site made the browser send is refused', refusal(from), '403 cross-site');

// ── who may do what, with which data (BR-013 to BR-020) ──

console.log('\n── rights and reach ──');
const may = async (p, collection) => (await p.do('GET', '/access')).permissions[collection];
check('budi fills in checklists', await may(budi, 'checklist'), ['list', 'read', 'start', 'fill', 'submit']);
check('budi has nothing to do with people, forms or rights', [await may(budi, 'user'), await may(budi, 'templateVersion'), await may(budi, 'rolePermission'), await may(budi, 'auditLog')], [[], [], [], []]);
check('the administrator does not check results', (await may(admin, 'checklist')).filter((a) => ['approve', 'revise', 'fill'].includes(a)), []);
check('budi sees his checklist', names(await budi.do('GET', '/checklist?limit=100')), ['CONTOH-0001']);
check('sari sees building A, and her own work in building B', names(await sari.do('GET', '/checklist?limit=100')), ['CONTOH-0001', 'CONTOH-0002', 'CONTOH-0003']);
check('the administrator sees all of them', names(await admin.do('GET', '/checklist?limit=100')), ['CONTOH-0001', 'CONTOH-0002', 'CONTOH-0003']);
for (const path of ['/checklist/chk-0003', '/checklist/chk-0003/fill', '/checklist/chk-0003/actions', '/checklist/chk-0002']) {
  const r = await budi.call('GET', path);
  check(`budi, GET ${path}: not found, and nothing about it`, [r.status, /Sari|Gedung B|CONTOH/.test(r.text)], [404, false]);
}
check('budi does not read people', refusal(await budi.call('GET', '/user')), '403');
check('budi cannot be somebody who assigns', refusal(await budi.call('POST', '/checklist/chk-0001/assign', { assignee: { id: 'usr-sari' }, reason: 'x' })), '403');
const outside = await sari.call('POST', '/checklist', { periodDate: '2027-01-10', dueAt: '2027-12-31T10:00:00Z', templateVersion: { id: 'ver-toilet-a-1' }, divisionBuilding: { id: 'map-fac-b' } });
check('sari cannot plan work outside her division and building', refusal(outside), '403 place');

console.log('\n── one\'s own rights, and the last administrator ──');
check('nobody changes the rights of their own role', refusal(await admin.call('PUT', '/role/role-admin/matrix', { rows: [{ feature: 'prm-audit', rights: { read: false } }] })), '403 own-access');
check('nor deactivates themselves', refusal(await admin.call('POST', '/user/usr-admin/deactivate', { statusReason: 'x' })), '403 own-access');
check('nor gives themselves another role', refusal(await admin.call('POST', '/userAccessMapping', { scopeType: 'all_data', startDate: '2026-01-01T00:00:00Z', reason: 'x', user: { id: 'usr-admin' }, role: { id: 'role-supervisor' } })), '403 own-access');

// ── the whole life of a checklist ──

console.log('\n── a new officer ──');
const user = await admin.do('POST', '/user', { name: 'Tono Uji', employeeNumber: 'UJI-1', loginName: 'tono.uji', phone: '0812' });
check('a new user is active', user.status, 'active');
check('the login is there once, whatever its letters', problems(await admin.call('POST', '/user', { name: 'Lain', employeeNumber: 'UJI-2', loginName: 'TONO.uji' })).map((p) => p.split(' ')[0]), ['loginName']);
const access = await admin.do('POST', '/userAccessMapping', { scopeType: 'division_building', startDate: '2026-01-01T00:00:00Z', user: { id: user.id }, role: { id: 'role-executor' }, divisionBuilding: { id: 'map-ga-a' } });
check('a grant gets its number', /^ACC-\d{4}$/.test(access.name), true);
const has = async () => (await admin.do('GET', `/user/${user.id}/password`)).set;
const before = await has();
const { password: temporary } = await admin.do('POST', `/user/${user.id}/resetPassword`);
check('the service says who has no password yet', [before, await has()], [false, true]);
const tono = new Person('tono.uji');
check('the temporary password works', (await tono.signIn(temporary)).body.mustChangePassword, true);
check('and for nothing but choosing one\'s own', refusal(await tono.call('GET', '/checklist')), '403 password-change');
check('a weak one is refused', refusal(await tono.call('PUT', '/session/password', { current: temporary, password: 'pendek' })), '400 password-weak');
check('a good one is taken', (await tono.call('PUT', '/session/password', { current: temporary, password: 'kata-sandi-tono' })).status, 204);
check('then the app is open', (await tono.call('GET', '/checklist')).status, 200);

console.log('\n── a new form ──');
const template = await admin.do('POST', '/checklistTemplate', { name: 'Uji Pantry' });
const version = await admin.do('POST', '/templateVersion', { name: 'Kebersihan Pantry', verificationMode: 'single_level', checklistTemplate: { id: template.id }, formType: { id: 'ft-cleaning' }, workType: { id: 'wt-toilet' } });
check('it starts as a draft', [version.status, version.versionNumber, template.status], ['Draft', 1, 'new']);
const VERSION = `/templateVersion/${version.id}`;
const planned = (id) => ({ periodDate: '2027-01-10', dueAt: '2027-12-31T10:00:00Z', templateVersion: { id }, divisionBuilding: { id: 'map-ga-a' }, area: { id: 'area-a1-pantry' }, assignee: { id: user.id } });
check('nobody works with a draft (BR-001)', problems(await admin.call('POST', '/checklist', planned(version.id))).includes('templateVersion choice'), true);
check('an empty form is not published', problems(await admin.call('POST', `${VERSION}/publish`, { changeNote: 'x' })), [' VP-02']);
await admin.do('PATCH', VERSION, { section: [{ code: 's1', name: 'Pemeriksaan' }], field: [{ code: 'a', sectionCode: 'hilang', type: 'yes_no', label: 'Bersih?' }] });
check('nor one whose question points at a section that is gone', problems(await admin.call('POST', `${VERSION}/publish`, { changeNote: 'x' })).includes('field.a VP-00'), true);
await admin.do('PATCH', VERSION, {
  section: [{ code: 'periksa', name: 'Pemeriksaan' }, { code: 'tutup', name: 'Penutup' }],
  field: [
    { code: 'bersih', sectionCode: 'periksa', type: 'yes_no', label: 'Pantry bersih?', required: true },
    { code: 'sebab', sectionCode: 'periksa', type: 'long_text', label: 'Sebabnya', required: true },
    { code: 'foto', sectionCode: 'periksa', type: 'photo_upload', label: 'Foto', minFiles: 1, maxFiles: 2 },
    { code: 'gelas', sectionCode: 'periksa', type: 'number', label: 'Gelas bersih', required: true, minValue: '0', maxValue: '50' },
    { code: 'ttd', sectionCode: 'tutup', type: 'digital_signature', label: 'Tanda tangan', required: true },
  ],
  allowedFileType: [{ fieldCode: 'foto', mimeType: 'image/png' }, { fieldCode: 'foto', mimeType: 'image/jpeg' }],
  rule: [{ code: 'r1', action: 'show', targetFieldCode: 'sebab' }, { code: 'r2', action: 'require', targetFieldCode: 'foto' }],
  condition: [{ ruleCode: 'r1', triggerFieldCode: 'bersih', operator: 'equals', value: 'no' }, { ruleCode: 'r2', triggerFieldCode: 'bersih', operator: 'equals', value: 'no' }],
});
check('budi cannot publish', refusal(await budi.call('POST', `${VERSION}/publish`, { changeNote: 'x' })), '403');
check('published', (await admin.do('POST', `${VERSION}/publish`, { changeNote: 'Versi pertama' })).status, 'Published');
check('and in use', (await admin.do('GET', `/checklistTemplate/${template.id}`)).status, 'active');
check('from then on it does not change (BR-033)', refusal(await admin.call('PATCH', VERSION, { name: 'Lain' })), '409 status');

console.log('\n── what can be chosen goes with what else is chosen ──');
/** The names a form offers for a reference of a checklist, next to what else it has. */
const offers = async (who, list, what, given = {}) => names(await who.do('GET', `/${list}?limit=100&choiceFor=${what}${Object.entries(given).map(([k, v]) => `&choiceWith.${k}=${v}`).join('')}`));
const there = { templateVersion: version.id, divisionBuilding: 'map-ga-a' };
check('nobody gets work where they are not placed (BR-087)', [problems(await admin.call('POST', '/checklist', planned(version.id))), await offers(admin, 'user', 'checklist.create.assignee', there)], [['assignee choice'], ['Budi']]);
const placement = (more) => ({ startDate: '2026-01-01', user: { id: user.id }, operationalDomain: { id: 'dom-office-boy' }, divisionBuilding: { id: 'map-ga-a' }, ...more });
check('a placement is in one building (BR-027)', [problems(await admin.call('POST', '/userAssignment', placement({ floor: { id: 'flr-b1' } }))), problems(await admin.call('POST', '/userAssignment', placement({ floor: { id: 'flr-a2' }, area: { id: 'area-a1-toilet' } })))], [['floor choice'], ['area choice']]);
await admin.do('POST', '/userAssignment', placement());
check('…then they are offered', await offers(admin, 'user', 'checklist.create.assignee', there), ['Budi', 'Tono Uji']);
check('where they are placed and have no role, the service says that', problems(await admin.do('POST', '/userAssignment', placement({ divisionBuilding: { id: 'map-ga-b' } })).then(() => admin.call('POST', '/checklist', { ...planned(version.id), divisionBuilding: { id: 'map-ga-b' }, area: null }))), ['assignee able']);
check('floors and areas of the building (BR-046)', [await offers(admin, 'floor', 'checklist.create.floor', { divisionBuilding: 'map-ga-b' }), await offers(admin, 'area', 'checklist.create.area', { divisionBuilding: 'map-ga-b' }), await offers(admin, 'area', 'checklist.create.area', { divisionBuilding: 'map-ga-a', floor: 'flr-a2' })], [['Lantai 1'], [], ['Ruang Meeting']]);
check('…and no others', problems(await admin.call('POST', '/checklist', { ...planned(version.id), divisionBuilding: { id: 'map-fac-b' }, assignee: null })), ['area choice']);
check('sari plans only where she checks', await offers(sari, 'divisionBuilding', 'checklist.create.divisionBuilding'), ['Gedung A - General Affair']);
check('…and is told which choice is out of her reach', problems(outside), ['divisionBuilding place']);
const pairing = await admin.do('POST', '/divisionBuilding', { name: 'Gedung C - Facility', startDate: '2026-01-01', division: { id: 'div-fac' }, building: { id: 'bld-c' } });
const places = () => offers(admin, 'divisionBuilding', 'userAssignment.create.divisionBuilding');
const before = await places();
await admin.do('PATCH', `/divisionBuilding/${pairing.id}`, { endDate: '2026-01-31' });
check('a division that has left a building is not chosen there (BR-026)', [before.includes(pairing.name), (await places()).includes(pairing.name), problems(await admin.call('POST', '/userAssignment', placement({ divisionBuilding: { id: pairing.id } })))], [true, false, ['divisionBuilding choice']]);
await admin.do('PATCH', `/divisionBuilding/${pairing.id}`, { endDate: null });
await admin.do('POST', '/building/bld-c/deactivate', { statusReason: 'Direnovasi' });
check('nor is a building that is not in use (BR-031)', [(await places()).includes(pairing.name), await offers(admin, 'floor', 'area.create.floor')], [false, ['Lantai 1', 'Lantai 1', 'Lantai 2']]);
const forms = async () => (await offers(admin, 'templateVersion', 'checklist.create.templateVersion')).includes('Kebersihan Pantry');
const inUse = await forms();
await admin.do('POST', `/checklistTemplate/${template.id}/deactivate`, { statusReason: 'Diganti' });
check('a form that is not in use makes no new work (BR-037)', [inUse, await forms(), problems(await admin.call('POST', '/checklist', planned(version.id)))], [true, false, ['templateVersion choice']]);
await admin.do('POST', `/checklistTemplate/${template.id}/activate`);

console.log('\n── planned, filled in, sent back, sent again, approved ──');
const checklist = await admin.do('POST', '/checklist', planned(version.id));
check('its number is made by the service', /^CHK-\d{8}-\d{4}$/.test(checklist.name), true);
const C = `/checklist/${checklist.id}`;
check('budi does not see it', (await budi.call('GET', C)).status, 404);
let doc = await tono.do('GET', `${C}/fill`);
check('tono does, with what to do', [doc.record.title, doc.may, doc.form.fields.length], ['Kebersihan Pantry', ['start'], 5]);
await tono.do('POST', `${C}/start`);
await tono.do('PUT', `${C}/fill`, { answers: { bersih: 'no', gelas: '99' } });
const early = await sari.do('GET', `${C}/fill`);
check('sari sees how far it is, not the answers', [early.answers, early.files, early.progress.done, early.may], [{}, {}, 2, []]);
let refused = await tono.call('POST', `${C}/submit`, {});
check('what keeps it from being sent', [refusal(refused), problems(refused)], ['400 answers', ['sebab required', 'foto files-min', 'gelas max', 'ttd required']]);
check('a program that is called photo.png', refusal(await tono.call('POST', `${C}/fill/foto/file?name=photo.png`, Buffer.from('MZ\x90 not a picture'))), '400 file-type');
const photo = await tono.do('POST', `${C}/fill/foto/file?name=pantry.png`, picture(1));
const open = async (p) => (await p.call('GET', photo.url.replace(/^.*\/v1/, ''))).status;
check('the photo, before it is sent', [await open(tono), await open(sari), await open(budi)], [200, 404, 404]);
await tono.do('POST', `${C}/fill/ttd/file`, picture(2));
await tono.do('PUT', `${C}/fill`, { answers: { sebab: 'Air mati', gelas: '12' } });
const twenty = await Promise.all(Array.from({ length: 20 }, (_x, i) => tono.call('POST', `${C}/submit`, {}, { 'idempotency-key': `kirim-${i % 5}` })));
check('sent by twenty requests at the same moment, as one', [twenty.every((r) => [200, 409].includes(r.status)), (await sari.do('GET', `/checklistSubmission?checklist.id=${checklist.id}`)).length, (await sari.do('GET', `/statusHistory?limit=50&checklist.id=${checklist.id}`)).filter((h) => h.toStatus === 'Pending Verification').length], [true, 1, 1]);
check('from then on it is locked (BR-055)', refusal(await tono.call('PUT', `${C}/fill`, { answers: { gelas: '1' } })), '409 status');
check('the photo, after it was sent', [await open(sari), await open(budi)], [200, 404]);
check('tono does not check it', refusal(await tono.call('POST', `${C}/approve`, {})), '403');
check('sending back needs a note (BR-071)', problems(await sari.call('POST', `${C}/revise`, {})), ['note required']);
await sari.do('POST', `${C}/revise`, { note: 'Foto gelap', fields: [{ code: 'foto', note: 'Ulangi dengan lampu' }] });
doc = await tono.do('POST', `${C}/start`);
check('the second round keeps the answers, not the signature (BR-068)', [doc.round.number, doc.answers.gelas, doc.files.foto.length, doc.files.ttd, doc.decision.note], [2, '12', 1, undefined, 'Foto gelap']);
await tono.do('DELETE', `${C}/fill/foto/file/${doc.files.foto[0].id}`);
await tono.do('POST', `${C}/fill/foto/file?name=terang.png`, picture(3));
await tono.do('POST', `${C}/fill/ttd/file`, picture(4));
await tono.do('POST', `${C}/submit`, {});
const decided = await Promise.all([sari.call('POST', `${C}/approve`, {}), sari.call('POST', `${C}/revise`, { note: 'Lagi' })]);
check('two decisions at the same moment: the first counts (BR-072)', [decided.filter((r) => r.status === 200).length, (await sari.do('GET', '/verification?limit=100')).filter((v) => v.checklistSubmission?.name === `${checklist.name}-2`).length], [1, 1]);
doc = await sari.do('GET', `${C}/fill?round=1`);
check('the first round is as it was sent', [doc.answers.sebab, doc.files.foto[0].name], ['Air mati', 'pantry.png']);

console.log('\n── nobody checks their own work ──');
await sari.do('POST', '/checklist/chk-0003/start');
check('sari does not decide about hers', (await sari.do('GET', '/access')).permissions.checklist.includes('approve') && refusal(await sari.call('POST', '/checklist/chk-0003/approve', {})) !== '200', true);

// ── taking rights away works at once (BR-018) ──

console.log('\n── a right is taken away ──');
const buttons = (assign, cancel) => admin.do('PUT', '/role/role-supervisor/matrix', { rows: [{ feature: 'prm-reassign', buttons: { 'checklist.assign': assign, 'checklist.cancel': cancel } }] });
await buttons(true, false);
check('the next request is refused', refusal(await sari.call('POST', '/checklist/chk-0002/cancel', { cancelReason: 'x' })), '403');
const offered = await sari.do('GET', '/checklist/chk-0002/actions');
check('and that button is gone, not the one next to it', ['cancel', 'assign'].map((name) => offered.includes(name)), [false, true]);
await buttons(false, false);
check('without either of them', refusal(await sari.call('POST', '/checklist/chk-0002/assign', { assignee: { id: 'usr-budi' }, reason: 'x' })), '403');
await buttons(true, true);
check('given again, without signing in again', (await sari.do('POST', '/checklist/chk-0002/assign', { assignee: { id: 'usr-budi' }, reason: 'Pengganti' })).assignee.id, 'usr-budi');

// ── the access review (BR-021 to BR-023) ──

console.log('\n── access review ──');
const uar = { name: 'Uji UAR', dueDate: '2027-01-31', reviewer: { id: 'usr-admin' }, secondReviewer: { id: 'usr-sari' } };
check('nobody is asked who has no right to decide', problems(await admin.call('POST', '/accessReview', uar)), ['secondReviewer choice']);
await admin.do('PUT', '/role/role-supervisor/matrix', { rows: [{ feature: 'prm-uar', rights: { read: true, update: true } }] });
check('nor the reviewer about their own access (BR-021)', refusal(await admin.call('POST', '/accessReview', { ...uar, secondReviewer: null })), '409 own-access');
const review = await admin.do('POST', '/accessReview', uar);
const items = await admin.do('GET', `/accessReviewItem?limit=100&accessReview.id=${review.id}`);
const grants = (await admin.do('GET', '/userAccessMapping?limit=100')).length;
check('one item for every grant, one\'s own for somebody else', [items.length, items.filter((i) => i.reviewer.id === 'usr-sari').length], [grants, 1]);
const handOver = (first, second) => admin.call('POST', `/accessReview/${review.id}/handOver`, { reviewer: { id: first }, secondReviewer: { id: second }, reason: 'Cuti' });
check('it goes to somebody else, who may decide', problems(await handOver('usr-budi', 'usr-sari')), ['reviewer choice']);
await handOver('usr-sari', 'usr-admin');
const handed = await admin.do('GET', `/accessReviewItem?limit=100&accessReview.id=${review.id}`);
check('with everything that is undecided, but nobody\'s own', handed.filter((i) => i.reviewer.id === 'usr-admin').every((i) => i.userSnapshot === 'Sari') && handed.filter((i) => i.reviewer.id === 'usr-sari').every((i) => i.userSnapshot !== 'Sari'), true);
await handOver('usr-admin', 'usr-sari');
const closing = async () => (await admin.do('GET', `/accessReview/${review.id}/actions`)).includes('close');
check('not closed while something is undecided, and not offered', [refusal(await admin.call('POST', `/accessReview/${review.id}/close`)), await closing()], ['409 open-items', false]);
const mine = items.filter((i) => i.reviewer.id === 'usr-admin');
const [theirs] = items.filter((i) => i.reviewer.id === 'usr-sari');
const decide = (who, item, body) => who.call('POST', `/accessReviewItem/${item.id}/decide`, body);
check('a decision that something has to change says why', problems(await decide(admin, mine[0], { decision: 'needs_revoke' })), ['note required']);
const written = items.find((i) => i.userSnapshot === 'Budi');
check('an item says in words what somebody may do, and where', [written.permissionSnapshot, written.scopeSnapshot, written.assignmentSnapshot], ['Mengerjakan checklist sendiri: Lihat, Ubah', 'Gedung A - General Affair (hanya Office Boy)', 'Gedung A - General Affair']);
check('sari sees and decides only what she is asked', [(await sari.do('GET', '/accessReviewItem?limit=100')).map((i) => i.id), refusal(await decide(sari, mine[0], { decision: 'appropriate' }))], [[theirs.id], '404']);
for (const item of mine) await admin.do('POST', `/accessReviewItem/${item.id}/decide`, { decision: 'needs_revoke', note: 'Uji' });
check('nobody decides about themselves', refusal(await decide(admin, theirs, { decision: 'appropriate' })), '403 own-access');
await sari.do('POST', `/accessReviewItem/${theirs.id}/decide`, { decision: 'appropriate' });
check('then that is offered', await closing(), true);
check('then it is closed', (await admin.do('POST', `/accessReview/${review.id}/close`)).status, 'closed');
check('what was decided stays, what became of it is still written down (BR-023)', [refusal(await decide(admin, mine[0], { decision: 'appropriate' })), (await admin.do('POST', `/accessReviewItem/${mine[0].id}/followUp`, { followUpStatus: 'done' })).followUpStatus], ['409 status', 'done']);

// ── nobody has work they cannot do, or that nobody could check (BR-032, BR-085) ──

console.log('\n── work that would be left ──');
const nobodyChecks = { ...planned('ver-toilet-a-1'), divisionBuilding: { id: 'map-fac-b' }, area: null, assignee: null };
check('no checklist where nobody could check it (BR-032)', problems(await admin.call('POST', '/checklist', nobodyChecks)), ['divisionBuilding checker']);
const schedule = (place) => admin.call('POST', '/templateAssignment', { frequency: 'daily', startDate: '2027-01-01', checklistTemplate: { id: template.id }, divisionBuilding: { id: place }, timeSlot: [{ name: 'Pagi', availableTime: '06:00', dueTime: '09:00' }] });
check('nor a schedule for one', [problems(await schedule('map-fac-b')), (await schedule('map-ga-a')).status], [['divisionBuilding checker'], 201]);
const placement = await admin.do('POST', '/userAssignment', { startDate: '2026-01-01', user: { id: user.id }, operationalDomain: { id: 'dom-office-boy' }, divisionBuilding: { id: 'map-ga-a' } });
const given = async () => { const c = await admin.do('POST', '/checklist', planned(version.id)); return `/checklist/${c.id}`; };
const whose = async (address) => { const c = await sari.do('GET', address); return [c.assignee?.name ?? null, c.status]; };
const begun = await given();
await tono.do('POST', `${begun}/start`);
await tono.do('PUT', `${begun}/fill`, { answers: { gelas: '7' } });
await admin.do('PATCH', `/userAssignment/${placement.id}`, { endDate: '2026-02-01' });
check('work at a place where somebody no longer works waits for another officer', await whose(begun), [null, 'In Progress']);
check('and they are not asked there again', problems(await sari.call('POST', `${begun}/assign`, { assignee: { id: user.id }, reason: 'x' })), ['assignee able']);
await admin.do('PATCH', `/userAssignment/${placement.id}`, { endDate: null });
await sari.do('POST', `${begun}/assign`, { assignee: { id: user.id }, reason: 'Kembali' });
check('what was filled in is still there', (await tono.do('GET', `${begun}/fill`)).answers.gelas, '7');

const soon = async (is) => { for (let i = 0; i < 60 && !await is(); i += 1) await new Promise((resolve) => { setTimeout(resolve, 250); }); };
const short = await admin.do('POST', '/checklist', { ...planned(version.id), cutoffAt: new Date(Date.now() + 2000).toISOString() });
const SHORT = `/checklist/${short.id}`;
await tono.do('POST', `${SHORT}/start`);
await soon(async () => (await whose(SHORT))[1] === 'Expired');
check('a checklist nobody has sent in time is closed by the service (T-10)', [await whose(SHORT), (await sari.do('GET', `/statusHistory?limit=1&sort=-occurredAt&checklist.id=${short.id}`)).map((h) => [h.toStatus, h.actor ?? null, h.reason])],
  [['Tono Uji', 'Expired'], [['Expired', null, 'Batas akhirnya lewat dan belum dikirim.']]]);
check('and that is final (BR-058)', [refusal(await tono.call('POST', `${SHORT}/submit`, {})), refusal(await sari.call('POST', `${SHORT}/assign`, { assignee: { id: user.id }, reason: 'x' })), await sari.do('GET', `${SHORT}/actions`)], ['409 status', '409 status', []]);

// ── a grant ends in one step ──

const [held] = await admin.do('GET', `/userAccessMapping?user.id=${user.id}`);
check('a grant is only taken away with a reason', refusal(await admin.call('POST', `/userAccessMapping/${held.id}/revoke`, {})), '400');
await admin.do('POST', `/userAccessMapping/${held.id}/revoke`, { reason: 'Pindah bagian' });
check('it ends at once', refusal(await tono.call('GET', '/checklist')), '403');
check('and the work goes back, with the reason in its history', [await whose(begun), (await sari.do('GET', `/statusHistory?limit=1&sort=-occurredAt&checklist.id=${begun.split('/').pop()}`)).map((h) => [h.actor.name, h.reason, h.assignee ?? null])],
  [[null, 'In Progress'], [['Administrator Contoh', 'Petugasnya tidak bisa mengerjakannya lagi.', null]]]);
check('what is over stays with who had it', await whose(SHORT), ['Tono Uji', 'Expired']);
// of the two decisions at the same moment either can have been the first: approved it is done, sent back it is work again
const [by, how] = await whose(C);
check('what was approved too, but not what was sent back', by, how === 'Completed' ? 'Tono Uji' : null);
check('nobody takes their own away', refusal(await admin.call('POST', '/userAccessMapping/acc-admin/revoke', { reason: 'x' })), '403 own-access');

// ── deactivating, locking, and what is written down ──

console.log('\n── deactivated and locked ──');
await admin.do('POST', `/user/${user.id}/deactivate`, { statusReason: 'Pindah kerja' });
check('a deactivated user is out at once', refusal(await tono.call('GET', '/checklist')), '401 session');
check('and does not come in again', refusal(await tono.signIn('kata-sandi-tono')), '403 inactive');
const guesses = await Promise.all(Array.from({ length: 12 }, () => new Person('budi.contoh').signIn('tebakan-salah')));
check('of many guesses at once only five are tried', guesses.filter((r) => r.status === 401).length <= 5, true);
const locked = await new Person('budi.contoh').signIn();
check('then the right password waits too', [refusal(locked), Number(locked.headers.get('retry-after')) > 0], ['429 locked', true]);
check('who is signed in stays signed in', (await budi.call('GET', '/checklist')).status, 200);

console.log('\n── what is written down ──');
const log = await admin.call('GET', '/auditLog?limit=1000');
check('no password is in the log', [PASSWORD, temporary, 'kata-sandi-tono', 'argon2'].filter((s) => log.text.includes(s)), []);
const actions = new Set(log.body.map((a) => `${a.objectType} ${a.action}`));
check('what happened is', ['user create', 'user resetPassword', 'user deactivate', 'templateVersion publish', 'checklist create', 'checklist start', 'checklist submit', 'checklist revise', 'checklist assign', 'checklist release', 'checklist expire', 'rolePermission update', 'accessReview create', 'accessReviewItem handOver'].filter((a) => !actions.has(a)), []);
const [change] = await admin.do('GET', '/auditLog?limit=1&objectType=checklist&action=submit');
check('in words people read', change.change.map((c) => `${c.attribute}: ${c.oldValue} → ${c.newValue}`).filter((c) => c.startsWith('Status')), ['Status: Sedang dikerjakan → Menunggu pemeriksaan']);
check('nobody changes it, the administrator neither (BR-082)', [404, 405].includes((await admin.call('DELETE', `/auditLog/${log.body[0].id}`)).status), true);

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks of the checklist service passed');
process.exit(failures ? 1 : 0);
