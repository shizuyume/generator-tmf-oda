#!/usr/bin/env node
/**
 * E2E of what an app made from a domain definition does with a record, on a wide screen and on a phone: the steps it
 * can take, the records of other pages that belong to it, its files, and the ways to the screens made from it.
 *
 *   node fe-neudela/tools/neudela-actions-e2e.mjs <base url> [--shots <dir>] [--width 390]
 *
 * <base url> = `npm run dev:mock` of the app of be-go/internal/domain/testdata/inspection.domain.yaml. A small server in
 * front of it answers what this test is about as the contract says (be-go/docs/app-contract.md, 3, 5 and 6): who is
 * asking, the steps, the files. It can also refuse. Everything else goes on to the mock API, with the changes of the
 * steps on top.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { BASE, TAG, check, finish, newVisitor, section } from './e2eKit.mjs';

const ROOT = '/tmf-api/siteInspection/v1';
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;

// ── the service ──

const PEOPLE = {
  'per-admin': { name: 'Ana Admin', permissions: {} }, // not limited
  'per-check': { name: 'Cika Pemeriksa', permissions: { inspection: ['list', 'read', 'create', 'update', 'assign', 'cancel', 'approve', 'revise'], person: ['list', 'read'], site: ['list', 'read'], roleGrant: ['list', 'read'], accessReview: [] } },
  'per-work': { name: 'Wawan Petugas', permissions: { inspection: ['list', 'read', 'start', 'fill', 'submit'], person: [], auditEntry: [] } },
};
const OPEN = ['Not Started', 'In Progress', 'Changes Needed'];
const STEPS = {
  inspection: { assign: { from: OPEN }, cancel: { from: OPEN, to: 'Cancelled' }, start: { from: ['Not Started', 'Changes Needed'] }, fill: { from: ['In Progress'] }, submit: { from: ['In Progress'] }, approve: { from: ['Pending Review'] }, revise: { from: ['Pending Review'] } },
  person: { deactivate: { from: ['active'], to: 'inactive' }, activate: { from: ['inactive'], to: 'active' }, resetPassword: {} },
  sheetVersion: { newVersion: { from: ['Published'] }, publish: { from: ['Draft'] } },
};
const world = { who: 'per-admin', changes: new Map(), revisions: new Map(), files: new Map(), sent: [], refuse: null, only: null, slow: 0 };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const at = (collection, id) => `${collection}/${id}`;
const etag = (key) => `"${world.revisions.get(key) ?? 0}"`;
/** Somebody changes a record: from outside too. */
function change(key, attributes) {
  world.changes.set(key, { ...world.changes.get(key), ...attributes });
  world.revisions.set(key, (world.revisions.get(key) ?? 0) + 1);
}
const now = (collection, record) => ({ ...record, ...world.changes.get(at(collection, record.id)) });

const reply = (status, body, headers = {}) => ({ status, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? '' : JSON.stringify(body) });
const no = (status, message, more = {}) => reply(status, { code: String(status), reason: 'x', status: String(status), message, ...more });

/** A mock API where people sign in is read as the one who may see everything. */
const signedIn = await fetch(`${BASE}${ROOT}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: 'ana', password: 'trial-password' }) });
const session = signedIn.ok ? { cookie: signedIn.headers.get('set-cookie')?.split(';')[0] ?? '' } : {};
/** What belongs to the connection with this server, and what is answered here. */
const OWN = /^(host|connection|content-length|if-match|accept-encoding|origin|referer|cookie|sec-.*)$/;
async function forward(req, body) {
  const headers = { ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => !OWN.test(k))), ...session };
  const res = await fetch(`${BASE}${req.url}`, { method: req.method, headers, body: body.length ? body : undefined, redirect: 'manual' });
  return { status: res.status, headers: Object.fromEntries([...res.headers].filter(([k]) => !['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k))), body: Buffer.from(await res.arrayBuffer()) };
}
// somebody who works at the site of ins-2, or nobody could be asked to do that one; neudela-session-e2e.mjs, which runs on
// the same mock API at the same time, does not know them
const store = (collection, body) => fetch(`${BASE}${ROOT}/${collection}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...session }, body: JSON.stringify(body) }).then((r) => r.json());
const OMAR = await store('person', { name: 'Omar Petugas', login: 'omar' });
await store('roleGrant', { person: { id: OMAR.id }, role: { id: 'role-work' }, reaches: 'one_site', site: { id: 'site-b' }, startDate: '2026-01-01T00:00:00Z' });
const recordOf = async (collection, id) => now(collection, await fetch(`${BASE}${ROOT}/${collection}/${id}`, { headers: session }).then((r) => r.json()));

/** What the person can do with a record now: their rights and its status. */
function possible(collection, record) {
  const allowed = PEOPLE[world.who].permissions[collection];
  const can = (a) => !allowed || allowed.includes(a);
  const steps = Object.entries(STEPS[collection] ?? {}).filter(([name, s]) => can(name) && (!s.from || s.from.includes(record.status)));
  const work = ['start', 'fill', 'submit'];
  const theirs = steps.map(([name]) => name).filter((name) => !work.includes(name) || record.inspector?.id === world.who);
  const all = [...(can('update') && !(collection === 'sheetVersion' && record.status !== 'Draft') ? ['update'] : []), ...theirs];
  return world.only ? all.filter((a) => world.only.includes(a)) : all;
}

let copies = 0;
async function answer(req, body) {
  const [address] = req.url.slice(ROOT.length).split('?');
  const [collection, id, step] = address.split('/').filter(Boolean).map(decodeURIComponent);
  const key = at(collection, id);
  if (collection === 'access') {
    const { name, permissions } = PEOPLE[world.who];
    return reply(200, { subject: world.who, name, signIn: 'password', user: { id: world.who, name, login: world.who.slice(4) }, roles: [], mustChangePassword: false, permissions });
  }
  if (collection === 'file') {
    const file = world.files.get(id);
    return file ? { status: 200, headers: { 'Content-Type': file.type }, body: file.content } : no(404, 'file not found');
  }
  if (req.method !== 'GET') world.sent.push({ method: req.method, address, match: req.headers['if-match'], type: req.headers['content-type'], body: /json/.test(req.headers['content-type'] ?? '') && body.length ? JSON.parse(body) : body });
  if (step === 'actions') return reply(200, possible(collection, await recordOf(collection, id)));
  if (step === 'photo') {
    if (world.refuse) return no(...world.refuse);
    if (world.slow) await new Promise((r) => { setTimeout(r, world.slow); });
    const file = `f-${world.files.size + 1}`;
    if (req.method === 'PUT') world.files.set(file, { type: req.headers['content-type'], content: body });
    change(key, { photo: req.method === 'PUT' ? `${ROOT}/file/${file}` : undefined });
    return reply(200, await recordOf(collection, id), { ETag: etag(key) });
  }
  if (step && req.method === 'POST') {
    const record = await recordOf(collection, id);
    const own = STEPS[collection]?.[step];
    if (!own) return no(404, 'not found');
    if (world.refuse) return no(...world.refuse);
    if (world.slow) await new Promise((r) => { setTimeout(r, world.slow); });
    if (own.from && !own.from.includes(record.status)) return no(409, `${step} is not possible at ${record.status}`, { problem: 'status' });
    if (req.headers['if-match'] && req.headers['if-match'] !== etag(key)) return no(412, `${collection} ${id} has been changed in the meantime`);
    if (step === 'resetPassword') return reply(200, { password: 'batu-kali-7342', expiresAt: '2030-01-02T03:00:00Z' });
    if (step === 'newVersion') {
      copies += 1;
      return reply(201, { ...record, id: `ver-new-${copies}`, status: 'Draft', number: record.number + 1 });
    }
    const { reason: _reason, ...asked } = JSON.parse(body.length ? body : '{}');
    if (asked.inspector) asked.inspector = { id: asked.inspector.id, name: (await recordOf('person', asked.inspector.id)).name };
    change(key, { ...asked, ...(own.to ? { status: own.to } : {}) });
    return reply(200, await recordOf(collection, id), { ETag: etag(key) });
  }
  if (world.refuse && req.method !== 'GET') return no(...world.refuse);
  // the mock API keeps the records
  const res = await forward(req, body);
  if (req.method !== 'GET' || res.status !== 200) return res;
  const data = JSON.parse(res.body);
  const { etag: _etag, ...headers } = res.headers;
  return Array.isArray(data)
    ? { ...res, body: JSON.stringify(data.map((r) => now(collection, r))) }
    : { status: 200, headers: { ...headers, ETag: etag(key) }, body: JSON.stringify(now(collection, data)) };
}
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  try {
    const { status, headers, body: content } = await (req.url.startsWith(ROOT) ? answer(req, body) : forward(req, body));
    res.writeHead(status, headers).end(content);
  } catch (e) {
    res.writeHead(502).end(e.message);
  }
});
await new Promise((resolve) => { server.listen(0, 'localhost', resolve); });
const HERE = `http://localhost:${server.address().port}`;
const sentTo = (part) => world.sent.filter((r) => r.address.includes(part));

// ── the app ──

/** The whole story on one width. */
async function story(width) {
  const phone = width < 768;
  const page = await newVisitor(phone ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width, height: 900 } });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), animations: 'disabled' }); };
  const says = (what) => `${width}px: ${what}`;
  const button = (name) => page.getByRole('button', { name, exact: true });
  /** Is this the page that opens? */
  const opens = (title) => page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor().then(() => true, () => false);
  const header = page.locator('.dt-header__actions');
  const badge = page.locator('.dt-header .neuron-badge');
  const dialog = page.getByRole('dialog').last();
  const toast = page.locator('.lab-toast');
  /** The way in and out of a question: the first button goes back. */
  const back = () => dialog.locator('.lab-modal-actions button').first().click();
  const go = async (address, who = world.who) => {
    Object.assign(world, { who, sent: [], refuse: null, only: null, slow: 0 });
    await page.goto(`${HERE}${address}`);
  };
  const open = async (address, who) => {
    const answered = page.waitForResponse((r) => r.url().endsWith('/actions'));
    await go(address, who);
    await answered;
    await page.locator('.dt-header__title').waitFor();
  };
  /** The buttons of a record, without the way back. */
  const buttons = async () => (await header.locator('> button').allInnerTexts()).slice(1).map((t) => t.trim());
  /** What a record offers, the first button first. */
  const offers = async () => {
    const shown = await buttons();
    const more = header.locator('.rs-more button');
    if (!await more.count()) return shown;
    await more.click();
    const others = (await page.getByRole('menuitem').allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    return [...shown, ...others];
  };
  const pick = async (name) => {
    const visible = header.getByRole('button', { name, exact: true });
    if (await visible.count()) return visible.click();
    await header.locator('.rs-more button').click();
    return page.getByRole('menuitem', { name, exact: true }).click();
  };
  const row = (name) => (phone ? page.locator('.lt-card', { hasText: name }) : page.locator('.lt-table tbody tr', { hasText: name }));
  /** Does something with a row whose buttons are all on its card on a phone. */
  const pickInRow = async (name, what) => {
    if (phone) return row(name).getByRole('button', { name: new RegExp(`^${what}`) }).click();
    await row(name).locator('.lt-action--menu').click();
    return page.getByRole('menuitem', { name: what, exact: true }).click();
  };
  const listed = () => (phone ? page.locator('.lt-card') : page.locator('.lt-table[aria-busy="false"] tbody tr')).first().waitFor();
  /** What can be done with a row: on a phone the first is a button, or all of them when they are few. */
  const rowOffers = async (name) => {
    const buttons = phone ? (await row(name).locator('.lt-card__action').allInnerTexts()).map((t) => t.trim()) : [];
    const more = row(name).locator('.lt-action--menu');
    if (!await more.count()) return buttons;
    await more.click();
    const items = (await page.getByRole('menuitem').allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    return [...buttons, ...items];
  };
  /** Nothing sticks out of the screen. */
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const text = async () => (await page.locator('main').innerText());

  world.changes.clear();
  world.revisions.clear();
  world.files.clear();

  await section(says('what a record offers'), async () => {
    await open('/inspection/ins-1', 'per-check');
    check(says('somebody who plans: the form first, then the steps, what ends it last'), same(await offers(), ['Lihat form', 'Tetapkan petugas', 'Ubah', 'Batalkan']), await offers());
    check(says(phone ? 'one button, and the others behind "…"' : 'the step that matters is a button too, and stands out'), same(await buttons(), phone ? ['Lihat form'] : ['Lihat form', 'Tetapkan petugas']) && (phone || await header.locator('.neuron-btn--primary').innerText() === 'Tetapkan petugas'), await buttons());
    await shot('record');
    check(says('…and it fits the screen'), await fits());
    await open('/inspection/ins-1', 'per-work');
    check(says('the person whose work it is: to do it, and nothing they may not'), same(await offers(), ['Kerjakan']), await offers());
    await pick('Kerjakan');
    check(says('…on its own screen'), page.url().endsWith('/inspection/ins-1/fill'), page.url());
    await open('/inspection/ins-3', 'per-work');
    check(says('somebody else’s work can be looked at'), same(await offers(), ['Lihat form']), await offers());
    change('inspection/ins-3', { status: 'Pending Review' });
    await open('/inspection/ins-3', 'per-check');
    check(says('work that waits for a check: to check it'), (await offers())[0] === 'Periksa', await offers());

    world.changes.delete('inspection/ins-3');
    Object.assign(world, { who: 'per-check' });
    const answered = page.waitForResponse((r) => r.url().endsWith('/actions'));
    world.only = ['assign'];
    await page.goto(`${HERE}/inspection/ins-2`);
    await answered;
    await (phone ? header.locator('.rs-more button') : header.getByRole('button', { name: 'Tetapkan petugas' })).waitFor();
    check(says('the service has the last word on what is possible'), same(await offers(), ['Lihat form', 'Tetapkan petugas']), await offers());
    check(says('no id is on the page'), !/\b(ins|per|site|ver)-\w+/.test(await text()), (await text()).match(/\b(ins|per|site|ver)-\w+/)?.[0]);
  });

  await section(says('a step that asks something'), async () => {
    await open('/inspection/ins-2', 'per-check');
    await pick('Tetapkan petugas');
    await dialog.waitFor();
    check(says('says which record it is about'), (await dialog.innerText()).includes('CONTOH-2'));
    await dialog.getByRole('button', { name: 'Tetapkan petugas' }).click();
    check(says('checks what it needs'), await dialog.getByText('Pilih orang.').isVisible() && sentTo('/assign').length === 0);
    const box = dialog.getByRole('combobox');
    const [request] = await Promise.all([page.waitForRequest((r) => r.url().includes('/person?') && r.url().includes('omar')), box.fill('omar')]);
    const query = new URL(request.url()).searchParams;
    const filter = query.get('filter');
    check(says('asks who can do it there'), same(['choiceFor', 'choiceWith.site', 'choiceWith.sheetVersion'].map((k) => query.get(k)), ['inspection.assign.inspector', 'site-b', 'ver-door-1']), request.url());
    check(says('offers only people who are active'), filter.startsWith("$[?(@.status=='active' && ("), filter);
    const option = page.getByRole('option', { name: /Omar Petugas/ });
    await option.waitFor();
    check(says('a second line tells them apart, and it is no id'), /^Omar Petugas\s+omar$/.test((await option.innerText()).trim()), await option.innerText());
    await shot('step-form');
    await box.fill('wawan');
    check(says('and nobody who works elsewhere'), await dialog.getByText('Tidak ada yang cocok dengan “wawan”.').waitFor().then(() => true, () => false));
    await box.fill('omar');
    await option.click();
    await dialog.getByLabel('Alasan').fill('Petugas lama cuti');
    await dialog.getByRole('button', { name: 'Tetapkan petugas' }).click();
    await toast.getByText('Perubahan disimpan.').waitFor();
    const [sent] = sentTo('/inspection/ins-2/assign');
    check(says('sends what was asked, and the revision that was seen'), sent.body.inspector.id === OMAR.id && sent.body.reason === 'Petugas lama cuti' && sent.match === '"0"', JSON.stringify(sent));
    check(says('the page shows the new state'), (await text()).includes('Omar Petugas') && await page.getByRole('dialog').count() === 0);
  });

  await section(says('a step that cannot be undone'), async () => {
    await open('/inspection/ins-1', 'per-check');
    await pick('Batalkan');
    check(says('says what it does'), (await dialog.innerText()).includes('Tidak bisa dikerjakan lagi.'));
    const field = dialog.getByLabel('Cancel reason');
    await field.fill('Lokasi ditutup');
    await back();
    check(says('asks before what was typed is lost'), await page.getByRole('dialog').count() === 2);
    await shot('step-leave');
    await back(); // stay
    check(says('…and keeps it'), await field.inputValue() === 'Lokasi ditutup' && await page.getByRole('dialog').count() === 1);

    world.refuse = [400, 'cancelReason must be longer', { problem: 'answers', errors: [{ path: 'cancelReason', message: 'is already used by another Inspection' }] }];
    await dialog.getByRole('button', { name: 'Batalkan', exact: true }).click();
    await dialog.locator('.neuron-helper-text--error, .fm-error').first().waitFor();
    check(says('a refusal of a value is next to its field'), await field.getAttribute('aria-invalid') === 'true');
    world.refuse = [403, '{"raw":1}', { problem: 'place' }];
    await dialog.getByRole('button', { name: 'Batalkan', exact: true }).click();
    await toast.getByText('Ini di luar lokasi yang menjadi tanggung jawab Anda.').waitFor();
    check(says('any other in words, and the form stays'), await field.inputValue() === 'Lokasi ditutup' && !(await page.locator('body').innerText()).includes('raw'));

    world.refuse = null;
    world.slow = 300;
    world.sent = [];
    await dialog.getByRole('button', { name: 'Batalkan', exact: true }).dblclick();
    await toast.getByText('Dibatalkan.').waitFor();
    check(says('a double click sends it once'), sentTo('/cancel').length === 1, sentTo('/cancel').length);
    await badge.getByText('Cancelled').waitFor();
    check(says('the new status, and what is possible now: there is no result to look at'), same(await offers(), ['Lihat form', 'Ubah']), await offers());
    await shot('step-done');
  });

  await section(says('changed by somebody else meanwhile'), async () => {
    await open('/inspection/ins-3', 'per-check');
    await pick('Batalkan');
    await dialog.getByLabel('Cancel reason').fill('Tidak jadi');
    change('inspection/ins-3', { status: 'Completed' });
    await dialog.getByRole('button', { name: 'Batalkan', exact: true }).click();
    await toast.getByText('Statusnya sudah berubah, jadi ini tidak bisa dilakukan lagi.').waitFor();
    await badge.getByText('Completed').waitFor();
    check(says('says so, and shows how it is now'), await page.getByRole('dialog').count() === 0 && !(await offers()).includes('Batalkan'), await offers());
    await shot('step-stale');
    // the same status, but another revision
    change('person/per-other', { name: 'Oki Petugas', status: 'active' }); // whatever the other test does with them
    await open('/person/per-other', 'per-admin');
    change('person/per-other', { name: 'Oki P. Petugas' });
    await pick('Nonaktifkan');
    await dialog.getByLabel('Alasan').fill('Pindah');
    await dialog.getByRole('button', { name: 'Nonaktifkan', exact: true }).click();
    await toast.getByText('Data ini baru saja diubah orang lain.').waitFor();
    await page.getByRole('heading', { level: 1, name: 'Oki P. Petugas' }).waitFor();
    check(says('nothing is done with a record that is no longer as it was seen'), await badge.getByText('Aktif', { exact: true }).isVisible());
  });

  await section(says('steps without a question, a copy, and a new password'), async () => {
    change('person/per-check', { status: 'inactive' });
    await open('/person/per-check', 'per-admin');
    world.slow = 300;
    check(says('what takes it further is the first button'), (await offers())[0] === 'Aktifkan', await offers());
    await header.getByRole('button', { name: 'Aktifkan' }).dblclick();
    await badge.getByText('Aktif', { exact: true }).waitFor();
    check(says('one click does it, two do it once'), sentTo('/activate').length === 1, sentTo('/activate').length);
    world.slow = 0;

    await pick('Buat kata sandi sementara');
    check(says('a new password says what it does first'), (await dialog.innerText()).includes('Kata sandi lama tidak berlaku lagi') && sentTo('/resetPassword').length === 0);
    await dialog.getByRole('button', { name: 'Buat kata sandi sementara' }).click();
    await dialog.getByText('batu-kali-7342').waitFor();
    check(says('…and is shown to be passed on'), /Cika Pemeriksa/.test(await dialog.innerText()) && await dialog.getByRole('button', { name: 'Salin kata sandi' }).isVisible());
    await shot('password');
    await page.keyboard.press('Escape');
    check(says('…until it is closed on purpose'), await dialog.getByText('batu-kali-7342').isVisible());
    await dialog.getByRole('button', { name: 'Selesai' }).click();
    check(says('…and then it is gone'), await page.getByText('batu-kali-7342').count() === 0);

    await open('/sheet-version/ver-door-1', 'per-admin');
    check(says('a form that is published can be looked at'), same(await offers(), ['Lihat form', 'Buat versi baru']), await offers());
    check(says('…without its lists as tables'), !/\b(sebab|terbuka)\b/.test(await text()));
    await pick('Buat versi baru');
    await page.waitForURL(/\/sheet-version\/ver-new-\d+\/build$/);
    check(says('a copy opens, where a form is put together'), true);
    await page.goBack();
    await page.waitForURL(/\/sheet-version\/ver-door-1$/);
    check(says('…and Back returns to what it was made from'), await opens('Pintu darurat'));
  });

  await section(says('a save the service refuses for a reason'), async () => {
    await open('/person/per-other', 'per-admin');
    await pick('Ubah');
    const field = dialog.getByLabel('Nama', { exact: true });
    await field.fill('Oki Dua');
    world.refuse = [409, 'nobody else can manage access', { problem: 'last-admin' }];
    await dialog.getByRole('button', { name: 'Simpan perubahan' }).click();
    await toast.getByText('Harus selalu ada yang bisa mengelola akses.').waitFor();
    check(says('says it, tries once, and keeps what was typed'), sentTo('/person/per-other').length === 1 && await field.inputValue() === 'Oki Dua', sentTo('/person/per-other').length);
  });

  await section(says('looking for a record'), async () => {
    world.changes.clear();
    await go('/inspection', 'per-check');
    await listed();
    if (phone) {
      const { y } = await page.locator('.lt-card').first().boundingBox();
      check(says('the list begins in the upper half of the first screen'), y < 422, y);
      const tools = page.locator('.lt-toolbar__left').getByRole('button');
      const boxes = await tools.evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => { const { width: w, height: h } = b.getBoundingClientRect(); return { w, h, sign: b.querySelector('svg').getBoundingClientRect().width }; }));
      check(says('…its tools are signs that can be hit, and still have names'), boxes.length === 2 && boxes.every((b) => b.w >= 44 && b.h >= 44 && b.sign >= 14) && await page.getByRole('button', { name: 'Filter', exact: true }).isVisible(), JSON.stringify(boxes));
    }
    const box = page.getByRole('textbox', { name: 'Cari di tabel' });
    check(says('the search box says that it looks in more than the number'), /^Cari nomor, versi lembar periksa, /.test(await box.getAttribute('placeholder')), await box.getAttribute('placeholder'));
    /** The numbers of those that are found. */
    const found = async (text, ...numbers) => {
      await box.fill(text);
      return page.waitForFunction((want) => {
        const all = [...document.querySelectorAll('.lt-card, .lt-table[aria-busy="false"] tbody tr')].map((r) => r.innerText.match(/CONTOH-\d/)?.[0]);
        return JSON.stringify(all.sort()) === JSON.stringify(want);
      }, numbers).then(() => true, () => false);
    };
    check(says('by what it is about'), await found('pintu', 'CONTOH-1', 'CONTOH-2', 'CONTOH-3'));
    check(says('…where'), await found('gedung b', 'CONTOH-2'));
    check(says('…by whom'), await found('wawan', 'CONTOH-1'));
    check(says('…and still by its number'), await found('contoh-3', 'CONTOH-3'));
    await shot('search');
    await go('/inspection/ins-1?tab=inspectionHistory', 'per-check');
    const past = page.locator('.dt-panel').getByRole('textbox', { name: 'Cari di tabel' });
    check(says('a history is searched by who and why, in words that make sense'), await past.getAttribute('placeholder') === 'Cari nama orang atau alasan', await past.getAttribute('placeholder'));
    await page.waitForLoadState('networkidle');
    await go('/site/site-a?tab=inspection', 'per-admin');
    check(says('a tab does not offer to look for the record it belongs to'), !/lokasi/i.test(await past.getAttribute('placeholder')), await past.getAttribute('placeholder'));
  });

  await section(says('the way back from a record whose list is in no menu'), async () => {
    await go('/placement/plc-work', 'per-admin');
    const back_ = header.getByRole('button').first();
    await back_.getByText('Kembali ke orang').waitFor();
    const crumbs = (await page.locator('.dt-header__crumbs').innerText()).split('\n').map((t) => t.trim()).filter(Boolean);
    check(says('it says to whom the record belongs'), crumbs.includes('Orang') && crumbs.includes('Wawan Petugas') && !crumbs.includes('Penempatan'), crumbs);
    await back_.click();
    await page.waitForURL(/\/person\/per-work\?tab=placement$/);
    check(says('…and leads there, to the tab with it'), await opens('Wawan Petugas') && await page.getByRole('tab', { name: /^Penempatan/ }).getAttribute('aria-selected') === 'true');
    await go('/inspection/ins-1', 'per-admin');
    await header.getByRole('button', { name: 'Kembali ke daftar' }).waitFor();
    check(says('one with a list in the menu goes back to that'), true);
  });

  await section(says('the steps of a row'), async () => {
    world.changes.clear();
    await go('/inspection', 'per-check');
    await listed();
    check(says('by its status and the rights of the user'), same(await rowOffers('CONTOH-1'), ['Lihat form', 'Lihat detail', 'Tetapkan petugas', 'Ubah', 'Batalkan']), await rowOffers('CONTOH-1'));
    await shot('list');
    const tops = phone ? await row('CONTOH-1').locator('.lt-card__actions button').evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().top))) : [];
    check(says('…on one line'), await fits() && new Set(tops).size <= 1, tops);
    change('inspection/ins-2', { status: 'Completed' });
    await page.reload();
    await listed();
    const finished = await rowOffers('CONTOH-2');
    check(says('one that is finished offers less'), same(finished, ['Lihat hasil', 'Lihat detail', 'Ubah']), finished);

    await row('CONTOH-1').locator('.lt-action--menu').click();
    await page.getByRole('menuitem', { name: 'Batalkan' }).click();
    await dialog.getByLabel('Cancel reason').fill('Dari daftar');
    await dialog.getByRole('button', { name: 'Batalkan', exact: true }).click();
    await toast.getByText('Dibatalkan.').waitFor();
    await row('CONTOH-1').getByText('Cancelled').waitFor();
    check(says('a step from the list, with the revision of the record'), sentTo('/ins-1/cancel')[0].match === etag('inspection/ins-1').replace(/\d+/, (n) => n - 1), JSON.stringify(sentTo('/cancel')[0]));

    await go('/inspection', 'per-work');
    await listed();
    const others = await rowOffers('CONTOH-3');
    check(says('somebody else’s work in the list'), same(others, ['Lihat form', 'Lihat detail']), others);
    world.changes.clear();
    await page.reload();
    await listed();
    const theirs = row('CONTOH-1');
    if (!phone) await theirs.locator('.lt-action--menu').click();
    await (phone ? theirs.getByRole('button', { name: /^Kerjakan/ }) : page.getByRole('menuitem', { name: /^Kerjakan/ })).click();
    await page.waitForURL(/\/inspection\/ins-1\/fill$/);
    check(says('…and their own leads to the screen it is done on'), true);
  });

  await section(says('records that belong to a record'), async () => {
    const tab = page.getByRole('tab', { name: /^Lokasi/ });
    const count = async (n) => { await page.waitForFunction((want) => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.startsWith('Lokasi'))?.querySelector('.dt-tab__count')?.textContent === want, String(n)); };
    await go('/region/reg-west', 'per-admin');
    await tab.waitFor();
    await count(2);
    check(says('a tab says how many there are'), true);
    await tab.click();
    await listed();
    const names = async () => (await (phone ? page.locator('.lt-card__title') : page.locator('.lt-table tbody a.lt-cell-open')).allInnerTexts()).map((t) => t.trim());
    check(says('only those of this record'), same((await names()).sort(), ['Gedung A', 'Gedung B']), await names());
    check(says('the record itself is no column'), !(await page.locator('.dt-panel').innerText()).includes('Barat'));
    await shot('related');

    const made = `${TAG} Gedung ${width}`;
    await button('Buat lokasi').click();
    await dialog.waitFor();
    check(says('a new one belongs to it: that is said, not asked'), (await dialog.innerText()).includes('Wilayah: Barat.') && await dialog.getByRole('group', { name: 'Wilayah' }).count() === 0 && await dialog.getByRole('combobox', { name: /Wilayah/ }).count() === 0, await dialog.innerText());
    await shot('related-new');
    await dialog.getByLabel('Name', { exact: true }).fill(made);
    await dialog.getByRole('button', { name: 'Buat lokasi' }).click();
    await row(made).waitFor();
    await count(3);
    check(says('…is sent along, listed and counted'), sentTo('/site')[0].body.region.id === 'reg-west', JSON.stringify(sentTo('/site')[0]));

    const search = page.locator('.dt-panel input').first();
    const searchBox = page.locator('.dt-panel .lt-toolbar__search input');
    await (await searchBox.count() ? searchBox : search).fill('Gedung B');
    await page.waitForFunction((name) => !document.querySelector('.dt-panel').innerText.includes(name), made);
    check(says('they can be searched'), same(await names(), ['Gedung B']), await names());
    await (await searchBox.count() ? searchBox : search).fill('');
    await row(made).waitFor();
    await pickInRow(made, 'Ubah');
    await dialog.getByLabel('Name', { exact: true }).fill(`${made} B`);
    await dialog.getByRole('button', { name: 'Simpan perubahan' }).click();
    await row(`${made} B`).waitFor();
    const patch = sentTo('/site/').find((r) => r.method === 'PATCH');
    check(says('edited there, they still belong to it'), same(patch.body, { name: `${made} B` }), JSON.stringify(patch.body));
    await pickInRow(made, 'Hapus');
    await dialog.getByRole('button', { name: 'Hapus', exact: true }).click();
    await count(2);
    check(says('…and deleted there'), sentTo('/site/').some((r) => r.method === 'DELETE'));

    await (phone ? page.locator('.lt-card__main', { hasText: 'Gedung A' }) : row('Gedung A').getByRole('link')).click();
    await page.waitForURL(/\/site\/site-a$/);
    check(says('a row opens the record on its own page'), await opens('Gedung A'));
    await page.goBack();
    await page.waitForURL(/\/region\/reg-west\?tab=site$/);
    await listed();
    check(says('Back returns to the tab'), await tab.getAttribute('aria-selected') === 'true');

    // rights hold there as well
    await go('/region/reg-west?tab=site', 'per-check');
    await listed();
    check(says('who may only look at them can do no more there'), await button('Buat lokasi').count() === 0 && same(await rowOffers('Gedung A'), ['Lihat detail']), await rowOffers('Gedung A'));

    // what the user may not see has no tab, and what is a tab elsewhere no menu entry
    await go('/person/per-other', 'per-check');
    await page.getByRole('tab', { name: /^Pemeriksaan/ }).waitFor();
    check(says('no tab without the right to see it'), await page.getByRole('tab', { name: /^Tinjauan akses/ }).count() === 0);
    const menu = await page.locator('.lab-sidebar').innerText();
    check(says('a page out of the menu'), menu.includes('Pemeriksaan') && !menu.includes('Inspection round'), menu.replaceAll('\n', ' '));
    await go('/inspection-round', 'per-admin');
    check(says('…still has its address'), await opens('Inspection round'));
  });

  await section(says('a form that has just been made'), async () => {
    // a sheet of its own: there is one draft of each at a time
    const sheet = await (await fetch(`${BASE}${ROOT}/sheet`, { method: 'POST', headers: { ...session, 'content-type': 'application/json' }, body: JSON.stringify({ name: `${TAG} Lembar ${width}` }) })).json();
    await go(`/sheet/${sheet.id}?tab=sheetVersion`, 'per-admin');
    await button('Buat versi lembar periksa').first().click();
    await dialog.waitFor();
    check(says('is not asked for its lists'), !/section|condition/i.test(await dialog.innerText()), await dialog.innerText());
    await dialog.getByLabel('Name', { exact: true }).fill(`${TAG} Versi ${width}`);
    await dialog.getByRole('group', { name: /Review mode/ }).locator('button, [tabindex]').first().click();
    await page.getByRole('option', { name: 'Once' }).click();
    await dialog.getByRole('button', { name: 'Buat versi lembar periksa' }).click();
    await page.waitForURL(/\/sheet-version\/[^/]+\/build$/);
    check(says('…and is put together next'), true);
  });

  await section(says('files'), async () => {
    /** A picture as a camera makes it: large. */
    const picture = async (type, w, h) => Buffer.from(await page.evaluate(async ([t, x, y]) => {
      const c = document.createElement('canvas');
      c.width = x; c.height = y;
      const p = c.getContext('2d');
      p.fillStyle = '#7aa'; p.fillRect(0, 0, x, y); p.fillStyle = '#c55'; p.fillRect(x / 4, y / 4, x / 2, y / 2);
      const blob = await new Promise((r) => { c.toBlob(r, t); });
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, [type, w, h]));
    const input = page.locator('input[type=file]');
    await open('/person/per-work', 'per-admin');
    await button('Unggah: Foto').waitFor();
    check(says('an empty one can be filled'), await page.getByText('Belum ada file').isVisible() && await input.getAttribute('accept') === 'image/jpeg,image/png');

    world.slow = 400;
    await input.setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: await picture('image/png', 3000, 2000) });
    await page.getByRole('status').getByText('Mengirim…').waitFor();
    check(says('says that it is on its way'), await button('Unggah: Foto').isDisabled());
    await toast.getByText('File disimpan.').waitFor();
    const [put] = sentTo('/person/per-work/photo');
    const size = await page.evaluate(async (bytes) => { const b = await createImageBitmap(new Blob([new Uint8Array(bytes)])); return [b.width, b.height]; }, [...put.body]);
    check(says('a picture is made smaller first'), put.method === 'PUT' && put.type === 'image/jpeg' && same(size, [1600, 1067]), `${put.type} ${size}`);
    await page.waitForFunction(() => document.querySelector('.rs-picture img')?.naturalWidth > 0);
    await shot('file');
    await button('Perbesar foto').click();
    await page.waitForFunction(() => document.querySelector('.rs-large')?.naturalWidth === 1600);
    const [wide, inCell] = await page.locator('.rs-large').evaluate((img) => [img.offsetWidth, !!img.closest('dd, td')]);
    check(says('…is shown small, and large on request'), wide >= (phone ? 300 : 900) && !inCell && await fits(), `${wide} px, in a cell: ${inCell}`);
    await shot('file-large');
    await page.keyboard.press('Escape');
    world.slow = 0;

    world.sent = [];
    await input.setInputFiles({ name: 'catatan.txt', mimeType: 'text/plain', buffer: Buffer.from('halo') });
    check(says('another kind of file is refused before it is sent'), await page.getByRole('alert').getByText('Pilih file berjenis JPG, PNG.').isVisible() && world.sent.length === 0);
    await input.setInputFiles({ name: 'rusak.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is no picture') });
    await page.getByRole('alert').getByText('Gambar ini tidak bisa dibaca.').waitFor();
    check(says('…and a picture that is none'), world.sent.length === 0);
    world.refuse = [413, 'photo is too large', { problem: 'file-size' }];
    await input.setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await picture('image/jpeg', 200, 100) });
    await page.getByRole('alert').getByText('File ini terlalu besar.').waitFor();
    check(says('a refusal of the service in words'), await page.locator('.rs-picture').isVisible());
    world.refuse = null;

    await button('Hapus: Foto').click();
    check(says('taking it away is asked first'), (await dialog.innerText()).includes('tidak bisa dikembalikan') && sentTo('/photo').every((r) => r.method !== 'DELETE'));
    await dialog.getByRole('button', { name: 'Hapus', exact: true }).click();
    await toast.getByText('File dihapus.').waitFor();
    check(says('…and then it is gone'), await page.locator('.rs-picture').count() === 0);

    world.files.set('f-list', { type: 'image/png', content: await picture('image/png', 60, 60) });
    change('person/per-work', { photo: `${ROOT}/file/f-list` });
    await open('/person/per-work', 'per-check');
    await page.locator('.rs-picture').waitFor();
    check(says('who may not change it can look at it'), await input.count() === 0);
    if (phone) return;
    await go('/person', 'per-admin');
    await page.waitForFunction(() => document.querySelector('.rs-picture--small img')?.naturalWidth > 0);
    await page.locator('.rs-picture--small').click();
    check(says('a small one in the list opens large, not the record'), await dialog.getByRole('img', { name: 'Foto' }).isVisible() && page.url().endsWith('/person'), page.url());
    await shot('file-list');
  });

  await page.context().close();
}

if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
for (const width of process.argv.includes('--width') ? [Number(process.argv[process.argv.indexOf('--width') + 1])] : [1440, 390]) await story(width);
server.close();
await finish();
