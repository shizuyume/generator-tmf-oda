#!/usr/bin/env node
/**
 * E2E of an app whose service signs people in itself: signing in and out, the end of a session, passwords, one's own
 * profile, what a role may do, and reviews of what everybody may do. On a wide screen and on a phone.
 *
 *   node fe-neudela/tools/neudela-session-e2e.mjs <base url> [--shots <dir>]
 *
 * <base url> = `npm run dev:mock` of the app of be-go/internal/domain/testdata/inspection.domain.yaml, whose mock API
 * (mock/domain.ts) answers as the contract says (be-go/docs/app-contract.md, 2 to 4). Everybody there has the same
 * password; ana manages access, cika checks, wawan and oki do the work.
 */
import { BASE, TAG, button, check, finish, newVisitor, page, section, shot } from './e2eKit.mjs';

const ROOT = '/tmf-api/siteInspection/v1';
const PASSWORD = 'trial-password';
/** A login nobody has. */
const NOBODY = `nobody.${process.pid}`;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

// ── on any page ──

/** A request of the page itself, with its session. */
const ask = (p, method, path, body) => p.evaluate(async ([m, url, b]) => {
  const res = await fetch(url, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}, [method, `${ROOT}${path}`, body]);
const signInForm = (p) => ({
  login: p.getByLabel('Nama login', { exact: true }),
  password: p.getByLabel('Kata sandi', { exact: true }),
  submit: p.getByRole('button', { name: 'Masuk', exact: true }),
});
const account = (p) => p.getByRole('button', { name: /^Akun / });
async function signIn(p, login, password = PASSWORD, address = '/') {
  await p.goto(`${BASE}${address}`);
  const f = signInForm(p);
  await f.login.fill(login);
  await f.password.fill(password);
  await f.password.press('Enter');
}
const inside = (p) => account(p).waitFor();
const path = (p) => new URL(p.url()).pathname;
const heading = (p, name) => p.getByRole('heading', { level: 1, name });
const toastOf = (p) => p.locator('.lab-toast');
const seen = (locator) => locator.waitFor().then(() => true, () => false);
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const leave = async (p) => {
  await account(p).click();
  await p.getByRole('menuitem', { name: 'Keluar' }).click();
};

// ── signing in ──

const f = signInForm(page);
await section('signing in', async () => {
  await page.goto(`${BASE}/site?search=gedung`);
  await heading(page, 'Masuk').waitFor();
  check('nobody sees anything before signing in: neither the menu nor the page', await page.locator('.lab-sidebar, .lab-content').count() === 0);
  check('the fields have names a password manager knows', await f.login.getAttribute('autocomplete') === 'username' && await f.password.getAttribute('autocomplete') === 'current-password');
  await shot('sign-in');
  await f.submit.click();
  check('with nothing filled in it says what is missing, and asks nothing', await seen(page.getByText('Isi nama login dan kata sandi.')));

  await f.login.fill('ana');
  await f.password.fill('not-this-one');
  await page.getByRole('button', { name: 'Tampilkan kata sandi' }).click();
  check('the password can be looked at', await f.password.getAttribute('type') === 'text');
  await f.password.press('Enter');
  const said = page.getByText('Nama login atau kata sandi salah.');
  check('a wrong password', await seen(said));
  check('…is not kept, and can be typed again at once', await f.password.inputValue() === '' && await f.password.evaluate((e) => e === document.activeElement));
  await f.login.fill(NOBODY);
  await f.password.fill('not-this-one');
  await f.password.press('Enter');
  check('a login nobody has gets the same answer', await seen(said));

  for (let i = 0; i < 5; i += 1) await ask(page, 'POST', '/session', { login: NOBODY, password: 'x' });
  await f.password.fill('not-this-one');
  await f.password.press('Enter');
  const wait = page.getByText(/Terlalu banyak percobaan\. Coba lagi dalam \d+:\d\d\./);
  check('after too many attempts it says how long to wait', await seen(wait));
  const first = await wait.innerText();
  await page.waitForFunction((t) => !document.body.innerText.includes(t), first);
  check('…counts down, and does not try before that', await f.submit.isDisabled());
  await shot('sign-in-locked');

  await page.reload();
  await f.login.fill('ana');
  await f.password.fill(PASSWORD);
  await f.password.press('Enter');
  await inside(page);
  check('the page that was asked for opens, as it was asked for', path(page) === '/site' && page.url().includes('search=gedung'), page.url());
});

// ── the account ──

await section('account', async () => {
  await account(page).click();
  const menu = page.getByRole('menu');
  check('who one is, and with which role', /Ana Admin/.test(await menu.innerText()) && /ana/.test(await menu.innerText()), await menu.innerText());
  await shot('account-menu');
  await page.keyboard.press('End');
  check('the keyboard leads through the menu', await page.getByRole('menuitem', { name: 'Keluar' }).evaluate((e) => e === document.activeElement));
  await page.keyboard.press('Escape');
  check('…and out of it, back to where one was', await menu.count() === 0 && await account(page).evaluate((e) => e === document.activeElement));
  await account(page).click();
  await page.getByRole('menuitemcheckbox', { name: 'Tampilan gelap' }).click();
  check('dark and light are there too', await seen(page.locator('html.dark-theme')));
  await shot('dark');
  await page.getByRole('menuitemcheckbox', { name: 'Tampilan gelap' }).click();
  await page.getByRole('menuitem', { name: 'Profil saya' }).click();
  await heading(page, 'Profil saya').waitFor();
  const roles = page.getByRole('region', { name: 'Role saya' });
  await roles.getByRole('listitem').first().waitFor();
  check('the profile says which roles one has, where, and until when', /Berlaku untuk/.test(await roles.innerText()) && /Sampai/.test(await roles.innerText()), await roles.innerText());

  const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAA8CAIAAACb22+3AAAAOElEQVR42u3NQQkAAAgEsItjHDOZ3BgiDPZfavpExGKxWCwWi8VisVgsFovFYrFYLBaLxWLxp3gB5XUoSHU+AQMAAAAASUVORK5CYII=', 'base64');
  await page.locator('input[type="file"]').setInputFiles({ name: 'saya.png', mimeType: 'image/png', buffer: picture });
  check('a picture of oneself', await seen(toastOf(page).getByText('Foto tersimpan')));
  check('…shows at the top at once', await account(page).locator('img').count() === 1);
  const sent = await page.evaluate(async () => {
    const img = document.querySelector('.ss-photo img');
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  check('…cut to a square of 256 pixels', sent.join() === '256,256', sent.join());
  await page.locator('input[type="file"]').setInputFiles({ name: 'saya.png', mimeType: 'image/png', buffer: Buffer.from('no picture') });
  check('what is no picture is refused in words', await seen(page.getByText('File ini bukan foto yang bisa dibaca.')));
  await shot('profile');
  await page.getByRole('button', { name: 'Hapus', exact: true }).click();
  check('…and can be taken away', await seen(toastOf(page).getByText('Foto dihapus')) && await account(page).locator('img').count() === 0);
});

// ── passwords ──

await section('one\'s own password', async () => {
  const wawan = await newVisitor();
  await signIn(wawan, 'wawan');
  await inside(wawan);
  const elsewhere = await newVisitor();
  await signIn(elsewhere, 'wawan');
  await inside(elsewhere);
  await wawan.goto(`${BASE}/profile`);
  const now = wawan.getByLabel('Kata sandi sekarang', { exact: true });
  const next = wawan.getByLabel('Kata sandi baru', { exact: true });
  const again = wawan.getByLabel('Ulangi kata sandi baru', { exact: true });
  const save = wawan.getByRole('button', { name: 'Simpan kata sandi' });
  await now.fill('something-else');
  await next.fill('short');
  await again.fill('shorter');
  check('that both are not the same shows while typing', await seen(wawan.getByText('Keduanya tidak sama.')));
  await save.click();
  check('too short is refused before anything is sent', await seen(wawan.getByText('Minimal 10 karakter.', { exact: true })));
  await next.fill('kuda laut biru');
  await again.fill('kuda laut biru');
  await save.click();
  check('the wrong current password is no end of the session', await seen(wawan.getByText('Kata sandi yang sekarang salah.')) && await wawan.getByRole('dialog').count() === 0);
  await now.fill(PASSWORD);
  await save.click();
  check('a new password', await seen(toastOf(wawan).getByText('Kata sandi diganti.')));
  check('…is not left on the page', await now.inputValue() === '' && await next.inputValue() === '');
  check('…and ends the sessions elsewhere', (await ask(elsewhere, 'GET', '/access')).status === 401 && (await ask(wawan, 'GET', '/access')).status === 200);
  await ask(wawan, 'PUT', '/session/password', { current: 'kuda laut biru', password: PASSWORD });
  await wawan.context().close();
  await elsewhere.context().close();
});

await section('a temporary password', async () => {
  const { body } = await ask(page, 'POST', '/person/per-other/resetPassword');
  const oki = await newVisitor(PHONE);
  await signIn(oki, 'oki', body.password, '/inspection');
  await heading(oki, 'Buat kata sandi Anda').waitFor();
  check('nothing but choosing one\'s own password is possible', await oki.locator('.lab-sidebar').count() === 0 && (await ask(oki, 'GET', '/inspection')).status === 403);
  check('…and the one that was given is not asked again', await oki.getByLabel('Kata sandi sementara').count() === 0);
  await oki.getByLabel('Kata sandi baru', { exact: true }).fill('rumput hijau 7');
  await oki.getByLabel('Ulangi kata sandi baru', { exact: true }).fill('rumput hijau 7');
  await oki.getByRole('button', { name: 'Simpan kata sandi' }).click();
  await inside(oki);
  check('then the page that was asked for opens', path(oki) === '/inspection', oki.url());
  check('on a phone nothing is wider than the screen', await sideways(oki) <= 0, await sideways(oki));

  await ask(page, 'POST', '/person/per-other/deactivate', { statusReason: 'E2E' });
  check('a person who is no longer active is out at the next request', (await ask(oki, 'GET', '/access')).status === 401);
  const later = await newVisitor();
  await signIn(later, 'oki', 'rumput hijau 7');
  check('…and is told so, only with the right password', await seen(later.getByText('Akun ini tidak aktif. Hubungi administrator.')));
  // the tests after this one sign in with the password everybody has
  await ask(page, 'POST', '/person/per-other/activate');
  await ask(later, 'POST', '/session', { login: 'oki', password: 'rumput hijau 7' });
  check('and back again', (await ask(later, 'PUT', '/session/password', { current: 'rumput hijau 7', password: PASSWORD })).status === 204);
  await oki.context().close();
  await later.context().close();
});

await section('somebody new', async () => {
  const { body: made } = await ask(page, 'POST', '/person', { name: `${TAG} Pendatang`, login: `pendatang.${process.pid}` });
  const todo = page.locator('.ac-newcomer');
  const title = (steps) => todo.getByRole('heading', { name: `${steps} langkah lagi sebelum ${made.name} bisa memakai aplikasi ini` });
  await page.goto(`${BASE}/person/${made.id}`);
  check('their page says what is missing: a role and a password', await seen(title('Dua')) && await todo.getByText(/^Belum ada/).count() === 2, await todo.innerText().catch(() => ''));
  await shot('newcomer');
  await todo.getByRole('button', { name: 'Beri role' }).click();
  const dialog = page.getByRole('dialog');
  check('the button for a role opens its form, for this person', await seen(dialog.getByText(new RegExp(`: ${made.name}\\.`))));
  await dialog.getByRole('button', { name: 'Batal' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('tab').first().click();
  await page.getByRole('tab', { name: /^Pemberian peran/ }).click();
  await page.locator('.dt-panel .lt-empty').waitFor();
  check('…once: another look at the tab does not', await dialog.count() === 0);
  await ask(page, 'POST', '/roleGrant', { reaches: 'one_site', startDate: '2026-01-01T00:00:00Z', person: { id: made.id }, role: { id: 'role-work' }, site: { id: 'site-a' } });
  await page.reload();
  check('with a role there is one step left', await seen(title('Satu')) && await todo.getByText('Sudah ada.').count() === 1);
  await todo.getByRole('button', { name: 'Buat kata sandi' }).click();
  await dialog.getByRole('button', { name: 'Buat kata sandi sementara' }).click();
  await dialog.locator('code').waitFor();
  await dialog.getByRole('button', { name: 'Selesai' }).click();
  await todo.waitFor({ state: 'detached' });
  await page.reload();
  await heading(page, made.name).waitFor();
  await page.waitForLoadState('networkidle');
  check('with a password nothing is missing, and nothing is said any more', await todo.count() === 0);
  await page.goto(`${BASE}/person/per-work`);
  await heading(page, 'Wawan Petugas').waitFor();
  await page.waitForLoadState('networkidle');
  check('…as for everybody who has both', await todo.count() === 0);
  await ask(page, 'POST', `/person/${made.id}/deactivate`, { statusReason: 'E2E' });
});

await section('somebody without a role', async () => {
  const login = `e2e.${process.pid}`;
  const { body: made } = await ask(page, 'POST', '/person', { name: `${TAG} Baru`, login });
  const { body } = await ask(page, 'POST', `/person/${made.id}/resetPassword`);
  const baru = await newVisitor();
  await signIn(baru, login, body.password, '/inspection');
  await baru.getByLabel('Kata sandi baru', { exact: true }).fill('hujan sore 88');
  await baru.getByLabel('Ulangi kata sandi baru', { exact: true }).fill('hujan sore 88');
  await baru.getByRole('button', { name: 'Simpan kata sandi' }).click();
  check('is told whom to ask, and can leave', await seen(heading(baru, 'Akses Anda belum diatur')) && await account(baru).isVisible());
  await leave(baru);
  await heading(baru, 'Masuk').waitFor();
  await baru.context().close();
});

// ── what one may not do ──

await section('without the right', async () => {
  const cika = await newVisitor();
  await signIn(cika, 'cika', PASSWORD, '/role');
  check('a page opened by its address says that one may not see it', await seen(heading(cika, 'Anda tidak boleh membuka halaman ini')));
  check('…and is not in the menu', await cika.locator('.lab-sidebar').getByText('Role', { exact: true }).count() === 0);
  const place = (p) => p.locator('.lab-content').getByText('Gedung A', { exact: true });
  const toPlace = (p) => p.locator('.lab-content').getByRole('link', { name: 'Gedung A', exact: true });
  await cika.goto(`${BASE}/inspection/ins-1`);
  check('the name of a related record leads to its page', await seen(toPlace(cika)));
  const wawan = await newVisitor();
  await signIn(wawan, 'wawan', PASSWORD, '/inspection/ins-1');
  check('…and is only a name to somebody who may not open that page', await seen(place(wawan)) && await toPlace(wawan).count() === 0);
  await wawan.context().close();
  await cika.context().close();
});

// ── the end of a session ──

await section('the end of a session', async () => {
  await page.goto(`${BASE}/region/new`);
  const name = page.getByLabel(/^Nam[ae]/).first();
  await name.fill(`${TAG} Wilayah`);
  await ask(page, 'DELETE', '/session');
  await page.getByRole('button', { name: /^(Buat|Simpan)/ }).last().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Sesi Anda berakhir' });
  await dialog.waitFor();
  check('it says so where one is, and asks only for the password', await dialog.getByRole('textbox').count() + await dialog.locator('input[type="password"]').count() >= 1 && await dialog.getByLabel('Nama login').count() === 0);
  await shot('session-ended');
  await dialog.getByLabel('Kata sandi', { exact: true }).fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Lanjutkan' }).click();
  await dialog.waitFor({ state: 'detached' });
  check('what was typed is still there', await name.inputValue() === `${TAG} Wilayah`);
  await page.getByRole('button', { name: /^(Buat|Simpan)/ }).last().click();
  await heading(page, `${TAG} Wilayah`).waitFor();
  check('…and can be saved', true);
  const { body } = await ask(page, 'GET', `/region?name=${encodeURIComponent(`${TAG} Wilayah`)}`);
  for (const r of body) await ask(page, 'DELETE', `/region/${r.id}`);
});

await section('somebody else signs in instead', async () => {
  const shared = await newVisitor();
  await signIn(shared, 'cika', PASSWORD, '/inspection');
  await inside(shared);
  await ask(shared, 'DELETE', '/session');
  await shared.getByRole('button', { name: 'Muat ulang' }).click();
  const dialog = shared.getByRole('dialog').filter({ hasText: 'Sesi Anda berakhir' });
  await dialog.getByRole('button', { name: 'Masuk sebagai orang lain' }).click();
  await heading(shared, 'Masuk').waitFor();
  check('the app begins anew, at its first page', path(shared) === '/', shared.url());
  await shared.context().close();
});

await section('nothing happens for a while', async () => {
  const idle = await newVisitor();
  await idle.clock.install();
  await signIn(idle, 'cika');
  await inside(idle);
  const ending = idle.getByRole('dialog').filter({ hasText: 'Masih di sini?' });
  await idle.clock.runFor('27:00');
  check('for long there is no question', await ending.count() === 0);
  await idle.clock.runFor('01:20');
  check('two minutes before the end there is one, that counts down', await seen(ending) && /Anda akan dikeluarkan dalam 1:\d\d/.test(await ending.innerText()), await ending.innerText().catch(() => ''));
  await ending.getByRole('button', { name: 'Tetap masuk' }).click();
  await ending.waitFor({ state: 'detached' });
  await idle.clock.runFor('20:00');
  await Promise.all([idle.waitForResponse((r) => r.url().endsWith('/access')), idle.mouse.click(700, 500)]);
  await idle.clock.runFor('20:00');
  check('whoever is at work is not asked', await ending.count() === 0);
  await idle.context().close();
});

await section('leaving', async () => {
  const cika = await newVisitor();
  await signIn(cika, 'cika', PASSWORD, '/inspection');
  await inside(cika);
  const second = await cika.context().newPage();
  await second.goto(`${BASE}/site`);
  await inside(second);
  await leave(cika);
  await heading(cika, 'Masuk').waitFor();
  check('in one tab ends it in all of them', await seen(heading(second, 'Masuk')));
  check('…and in the service', (await ask(cika, 'GET', '/access')).status === 401);
  await cika.goBack();
  check('"back" shows nothing of before', await seen(heading(cika, 'Masuk')) && await cika.locator('.lab-sidebar').count() === 0);
  await cika.context().close();

  const away = await newVisitor();
  await signIn(away, 'cika', PASSWORD, '/inspection');
  await inside(away);
  await away.context().setOffline(true);
  await leave(away);
  check('without a connection everything is hidden all the same, and it says what is still to come', await seen(away.getByText(/Anda akan dikeluarkan begitu tersambung lagi/)) && await away.locator('.lab-sidebar').count() === 0);
  const told = away.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith('/session'));
  await away.context().setOffline(false);
  check('…and the service is told once there is one', (await told).status() === 204);
  await away.context().close();
});

// ── what a role may do ──

const matrix = page.getByRole('region', { name: /^Yang boleh dilakukan/ });
const cell = (right, feature) => matrix.getByRole('checkbox', { name: `${right}: ${feature}`, exact: true });
const isOn = async (box) => await box.getAttribute('aria-checked') === 'true' || await box.isChecked().catch(() => false);
await section('the permissions of a role', async () => {
  const cika = await newVisitor();
  await signIn(cika, 'cika', PASSWORD, '/site');
  await inside(cika);
  const { body: roles } = await ask(page, 'GET', '/role');
  const { body: mine } = await ask(page, 'GET', '/me');
  const own = roles.find((r) => mine.grants.some((g) => g.role === r.name));
  await page.goto(`${BASE}/role/${own.id}?tab=permissions`);
  await matrix.waitFor();
  check('one\'s own role can be read, but not changed, and it says why', await seen(matrix.getByText(/Ini role Anda sendiri/)) && await matrix.getByRole('checkbox', { disabled: false }).count() === 0);

  const reviewer = roles.find((r) => r.id === 'role-check');
  await page.goto(`${BASE}/role/${reviewer.id}?tab=permissions`);
  await matrix.waitFor();
  await shot('permissions');
  const row = matrix.getByRole('rowheader').first();
  const feature = await row.innerText();
  const before = await ask(page, 'GET', `/role/${reviewer.id}/matrix`);
  const target = before.body.rows.find((r) => r.offered.includes('read') && r.offered.includes('update') && !r.rights.update && !r.rights.read) ?? before.body.rows.find((r) => r.offered.includes('update') && !r.rights.update);
  check('features and what can be done with them', feature.length > 0 && !!target, JSON.stringify(before.body).slice(0, 300));
  await cell('Ubah', target.name).click();
  check('changing something means looking at it as well', await isOn(cell('Ubah', target.name)) && await isOn(cell('Lihat', target.name)));
  await cell('Lihat', target.name).click();
  check('…and without looking nothing is left', !await isOn(cell('Ubah', target.name)));
  await cell('Ubah', target.name).click();
  check('what is not saved yet is counted, with whom it is about', await seen(matrix.getByText(/^\d+ perubahan, berlaku untuk \d+ pengguna$/)));
  await page.getByRole('tab').first().click();
  const question = page.getByRole('dialog');
  check('another tab asks before that is lost', await seen(question));
  await question.getByRole('button').first().click();
  await question.waitFor({ state: 'detached' });
  await leave(page);
  check('…and so does signing out', await seen(question) && (await ask(page, 'GET', '/access')).status === 200);
  await question.getByRole('button').first().click();
  check('…and staying keeps it', await isOn(cell('Ubah', target.name)));
  await button('Simpan hak akses').click();
  check('it is saved', await seen(toastOf(page).getByText(/Hak akses tersimpan/)));
  const after = await ask(page, 'GET', `/role/${reviewer.id}/matrix`);
  const changed = after.body.rows.find((r) => r.feature === target.feature);
  check('…as shown, and nothing else', changed.rights.update && JSON.stringify(after.body.rows.filter((r) => r.feature !== target.feature)) === JSON.stringify(before.body.rows.filter((r) => r.feature !== target.feature)));

  // what cika may do with sites is taken away while she is looking at them
  const sites = after.body.rows.find((r) => r.rights.read && /lokasi|site|place|tempat/i.test(r.name)) ?? null;
  if (sites) {
    await ask(page, 'PUT', `/role/${reviewer.id}/matrix`, { rows: [{ feature: sites.feature, rights: Object.fromEntries(sites.offered.map((c) => [c, false])) }] });
    await cika.getByRole('button', { name: 'Muat ulang' }).click();
    check('a right that is taken away is gone at the next step, without signing in again', await seen(heading(cika, 'Anda tidak boleh membuka halaman ini')));
    await ask(page, 'PUT', `/role/${reviewer.id}/matrix`, { rows: [{ feature: sites.feature, rights: sites.rights }] });
  } else check('a right that is taken away is gone at the next step', false, 'no feature with sites');
  await ask(page, 'PUT', `/role/${reviewer.id}/matrix`, { rows: [{ feature: target.feature, rights: target.rights }] });
  await cika.context().close();

  const phone = await newVisitor(PHONE);
  await signIn(phone, 'ana', PASSWORD, `/role/${reviewer.id}?tab=permissions`);
  await phone.getByRole('region', { name: /^Yang boleh dilakukan/ }).waitFor();
  check('on a phone every box has its name next to it, and nothing is wider than the screen', await sideways(phone) <= 0 && await phone.locator('.ac-table td[data-label]').first().evaluate((e) => getComputedStyle(e, '::after').content.length > 2));
  await phone.context().close();
});

// ── access reviews ──

await section('an access review', async () => {
  const reviews = (on) => ask(page, 'PUT', '/role/role-check/matrix', { rows: [{ feature: 'ftr-review', rights: { read: on, update: on } }] });
  await reviews(true);
  const { body: period, status } = await ask(page, 'POST', '/accessReview', { name: `${TAG} Tinjauan`, dueDate: '2030-12-31', reviewer: { id: 'per-admin' }, secondReviewer: { id: 'per-check' } });
  check('is opened', status === 201, JSON.stringify(period));
  await page.goto(`${BASE}/access-review/${period.id}?tab=accessReviewItem`);
  const review = page.getByRole('region', { name: 'Akses yang ditinjau' });
  await review.waitFor();
  const progress = () => review.getByText(/^\d+ dari \d+ sudah diputuskan$/).first().innerText();
  const all = Number((await progress()).split(' ')[2]);
  const items = review.locator('.ac-item');
  await items.first().waitFor();
  const own = items.filter({ has: page.getByRole('heading', { name: 'Ana Admin' }) });
  check('what waits for oneself is there first', all >= 3 && await items.count() === all - 1 && await own.count() === 0 && /Wawan/.test(await review.innerText()), await progress());
  await review.getByRole('button', { name: 'Tampilkan semua' }).click();
  await own.waitFor();
  check('one item for everybody\'s role, with who, what and where', await items.count() === all && /Wawan/.test(await review.innerText()), await progress());
  check('one\'s own access is decided by somebody else', /Diputuskan oleh Cika/.test(await own.innerText()) && await own.getByRole('group', { name: /^Putuskan/ }).count() === 0);
  const close = page.locator('.dt-header__actions').getByRole('button', { name: 'Tutup', exact: true });
  check('there is no way to close it while something is undecided, and it says when there is', await close.count() === 0 && await seen(review.getByText('Tinjauan bisa ditutup setelah semuanya diputuskan.')));
  await shot('review');
  const open = review.getByRole('group', { name: /^Putuskan akses/ });
  await open.first().getByRole('button', { name: 'Sesuai' }).or(open.first().getByRole('button').first()).first().click();
  await review.getByText(new RegExp(`^1 dari ${all} `)).first().waitFor();
  check('what fits takes one click', true);
  check('the next one has the keyboard', await open.first().getByRole('button').first().evaluate((e) => e === document.activeElement));
  await open.first().getByRole('button').last().click();
  await review.getByRole('button', { name: 'Simpan keputusan' }).click();
  check('anything else needs a reason', await seen(review.getByText(/Tulis alasannya, supaya/)));
  await review.getByRole('textbox').fill('Sudah pindah bagian.');
  await review.getByRole('button', { name: 'Simpan keputusan' }).click();
  await review.getByText(new RegExp(`^2 dari ${all} `)).first().waitFor();
  check('…which stays with it', /Sudah pindah bagian\./.test(await review.innerText()));
  await shot('review-decided');
  const refused = await ask(page, 'POST', `/accessReview/${period.id}/close`, {});
  check('the service refuses it all the same', refused.status === 409 && refused.body.problem === 'open-items', JSON.stringify(refused));

  const cika = await newVisitor(PHONE);
  await signIn(cika, 'cika');
  const waiting = cika.locator('.fi-group', { hasText: 'Tinjauan akses menunggu Anda' });
  const card = waiting.getByRole('link').filter({ hasText: period.name });
  check('the second reviewer is told on the start page, with how much and until when', await seen(card) && /1 akses belum diputuskan/.test(await card.innerText()) && /Paling lambat .*2030/.test(await card.innerText()), await cika.locator('.lab-content').innerText());
  await cika.screenshot().catch(() => {});
  await card.click();
  const theirs = cika.getByRole('region', { name: 'Akses yang ditinjau' });
  check('…and finds what is theirs, on a phone too', await seen(theirs.getByRole('heading', { name: 'Ana Admin' })) && await theirs.locator('.ac-item').count() === 1 && await sideways(cika) <= 0, await cika.locator('body').innerText().then((t) => t.slice(0, 300)));
  await theirs.getByRole('button', { name: 'Sesuai' }).or(theirs.getByRole('group', { name: /^Putuskan/ }).getByRole('button').first()).first().click();
  check('their part is done, the rest is not', await seen(theirs.getByText('Bagian Anda sudah selesai. Sisanya diputuskan orang lain.')), await theirs.innerText());
  await cika.goto(BASE);
  await cika.locator('.fi-tasks:not([aria-busy])').waitFor();
  check('…and nothing waits any more', await waiting.count() === 0, await cika.locator('.fi-tasks').innerText());
  await cika.context().close();

  await page.goto(BASE);
  check('whoever has not finished is told as well', await seen(page.locator('.fi-group', { hasText: 'Tinjauan akses menunggu Anda' }).getByRole('link').filter({ hasText: period.name })));
  await page.goto(`${BASE}/access-review/${period.id}?tab=accessReviewItem`);
  await open.first().waitFor();
  for (let left = await open.count(); left > 0; left -= 1) {
    await open.first().getByRole('button').first().click();
    await page.waitForFunction((n) => document.querySelectorAll('.ac-item [role=group]').length === n, left - 1);
  }
  check('with the last decision there is a way to close it, at once', await seen(close));
  await shot('review-closing');
  await close.click();
  check('…and it is closed', await seen(page.locator('.dt-header').getByText('closed')), await page.locator('.dt-header').innerText());
  await reviews(false);
});

await finish();
