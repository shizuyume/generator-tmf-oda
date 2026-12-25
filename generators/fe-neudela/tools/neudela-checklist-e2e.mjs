#!/usr/bin/env node
/**
 * The checklist app in a browser as its three kinds of user, on the generated service and a real PostgreSQL. One story:
 * an officer is new, gets work with a form that was changed for it, fills it in on a phone, corrects it, and it is
 * approved. Then rights that are taken away, the access review to its end, addresses typed by hand, a session that ends
 * while somebody types, and a look at every page of the menu.
 *
 *   node neudela-checklist-e2e.mjs <portal url> <password of the examples> [--shots <dir>]
 *
 * neudela-go-live.mjs --checklist empties and fills the test database, starts service and portal, and runs this. What a
 * screen does in detail is tested on the mock service: neudela-{session,fill,builder}-e2e.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BASE, check, finish, newVisitor, section } from './e2eKit.mjs';

const argv = process.argv.slice(2);
const [, PASSWORD] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--shots');
const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ROOT = '/tmf-api/operationalChecklist/v1';
const SIZES = { 390: { width: 390, height: 844 }, 768: { width: 768, height: 1024 }, 1440: { width: 1440, height: 900 } };
const DAY = 86_400_000;
/** The new officer; another one every time, so that this can run again on the same database. */
const RINA = { name: `Rina ${process.pid}`, login: `rina.${process.pid}`, number: `UJI-${process.pid}`, password: 'hujan sore di kota' };
const FORM = 'Kebersihan Toilet - Gedung A';

// ── somebody at a device ──

/** What went wrong without a word to the user: in the console, and in the service. (That it refuses something is none.) */
const unheard = [];
const seen = (locator) => locator.waitFor().then(() => true, () => false);

async function device(width) {
  const phone = width < 768;
  const page = await newVisitor({ viewport: SIZES[width], locale: 'id-ID', hasTouch: width < 1440, isMobile: phone });
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) unheard.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 500) unheard.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  const press = (target) => (phone ? target.tap() : target.click());
  const button = (name, within = page) => within.getByRole('button', { name, exact: typeof name === 'string' });
  const dialog = page.getByRole('dialog').last();
  const bar = page.locator('.fi-bar');
  return {
    page, phone, press, button, dialog,
    go: (address) => page.goto(`${BASE}${address}`),
    path: () => new URL(page.url()).pathname,
    heading: (name) => page.getByRole('heading', { level: 1, name }),
    toast: (text) => page.locator('.lab-toast', { hasText: text }),
    account: page.getByRole('button', { name: /^Akun / }),
    signIn: async (login, password = PASSWORD) => {
      await page.goto(BASE);
      await page.getByLabel('Nama login', { exact: true }).fill(login);
      await page.getByLabel('Kata sandi', { exact: true }).fill(password);
      await press(button('Masuk'));
    },
    /** Opens a page by the menu, as people do. */
    menu: (name) => press(page.locator('.lab-sidebar').getByRole('link', { name, exact: true })),
    /** What else can be done with the record on screen. */
    more: async () => { await press(button(/^Aksi untuk /).first()); return page.getByRole('menu'); },
    /** Chooses a record in a field of the form that is open. */
    pick: async (field, name) => {
      const box = dialog.getByRole('group', { name: field }).getByRole('combobox').first();
      await press(box);
      await box.fill(name);
      await press(page.getByRole('option', { name: new RegExp(name) }).first());
    },
    /** A request of the page itself, with its session. */
    ask: (method, address, body) => page.evaluate(async ([m, url, b]) => {
      const res = await fetch(url, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    }, [method, `${ROOT}${address}`, body]),
    // the form that is filled in
    task: page.locator('.fi-task', { hasText: FORM }).first(),
    question: (text) => page.locator('[data-question]').filter({ hasText: text }).first(),
    main: bar.locator('.neuron-btn--primary'),
    at: (name) => page.locator('.fi-section__title', { hasText: name }).waitFor(),
    kept: page.locator('.fi-kept', { hasText: /^Tersimpan \d\d\.\d\d$/ }),
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), animations: 'disabled' }); },
  };
}

/** A photo as a camera makes one, each of another colour. */
async function photo({ page }, name, hue) {
  const bytes = await page.evaluate(async (h) => {
    const c = Object.assign(document.createElement('canvas'), { width: 2400, height: 1800 });
    const p = c.getContext('2d');
    p.fillStyle = `hsl(${h} 45% 60%)`;
    p.fillRect(0, 0, 2400, 1800);
    p.fillStyle = '#fff';
    p.fillRect(500, 400, 700, 1000);
    return [...new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/jpeg'); })).arrayBuffer())];
  }, hue);
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) };
}

/** Signs in the box with a finger, and uses it. */
async function sign({ page, press, button }) {
  const pad = page.locator('canvas');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  const line = Array.from({ length: 30 }, (_, i) => ({ x: box.x + 60 + i * 7, y: box.y + box.height / 2 + Math.sin(i / 2.2) * 40 }));
  const touch = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [line[0]]);
  for (const point of line) await send('touchMove', [point]);
  await send('touchEnd', []);
  await press(button('Pakai tanda tangan ini'));
  await page.locator('.fi-signed').waitFor();
}

/** What nobody should have to look at on this page; `strict` = names that are shortened with … count too. */
const faultsOf = (page, strict = false) => page.evaluate(([width, all]) => {
  const found = new Set();
  const say = (e) => `"${(e.innerText || e.value || e.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  if (document.documentElement.scrollWidth > width) found.add(`scrolls sideways: ${document.documentElement.scrollWidth}`);

  const paper = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const colour = (css) => {
    if (known.has(css)) return known.get(css);
    paper.clearRect(0, 0, 1, 1);
    paper.fillStyle = css;
    paper.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paper.getImageData(0, 0, 1, 1).data;
    known.set(css, [r, g, b, a / 255]);
    return known.get(css);
  };
  const over = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a));
  const light = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = (e) => {
    const layers = [];
    for (let up = e; up; up = up.parentElement) {
      const c = colour(getComputedStyle(up).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255]);
  };
  // what is under an open dialog is dimmed on purpose
  const scene = [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? document.body;
  for (const e of scene.querySelectorAll('*')) {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest('svg, .dt-sr-only')) continue;
    if (e.matches('button, a') && !(e.innerText.trim() || e.ariaLabel || e.title || e.querySelector('img[alt]:not([alt=""])'))) found.add(`a button without a name: ${e.outerHTML.slice(0, 80)}`);
    if (e.matches('img') && e.complete && !e.naturalWidth) found.add(`a picture that does not show: ${e.src}`);
    if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())) continue;
    const style = getComputedStyle(e);
    const cut = e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3;
    const told = style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none';
    if (e.clientWidth && cut && ['hidden', 'clip'].includes(style.overflowX) && (all || !told)) found.add(`cut off: ${say(e)}`);
    const { right, width: w } = e.getBoundingClientRect();
    if (w && right > width + 1) {
      let up = e.parentElement;
      while (up && !['auto', 'scroll'].includes(getComputedStyle(up).overflowX)) up = up.parentElement;
      if (!up) found.add(`over the edge: ${say(e)}`);
    }
    if (!e.closest(':disabled, [aria-disabled="true"]')) {
      const ground = behind(e);
      const [x, y] = [light(over(colour(style.color), ground)), light(ground)].sort((a, b) => b - a);
      const ratio = (x + 0.05) / (y + 0.05);
      if (ratio < (parseFloat(style.fontSize) >= 24 ? 3 : 4.5) - 0.05) found.add(`too faint: ${say(e)} ${ratio.toFixed(1)}`);
    }
  }

  const text = document.body.innerText;
  const raw = {
    'a code': /\b[a-z]{2,}_[a-z_]{2,}\b|\b(?:user|role|checklist|templateVersion|checklistTemplate)\.[a-z]\w+/g,
    'an id': /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}|\b(?:usr|chk|ver|tpl|bld|flr|map|div|role|prm|acc|asg|grp|wt|ft|dom)-[a-z0-9-]+/g,
    'a date as computers write it': /\b\d{4}-\d\d-\d\d/g,
    'a status in English': /\b(?:Not Started|In Progress|Pending Verification|Revision Required|Completed|Cancelled|Draft|Published|Superseded|inactive|single_level)\b/g,
    nothing: /\b(?:undefined|null|true|false|NaN|Invalid Date)\b|\[object Object\]/g,
    English: /\b(?:Save|Cancel|Create|Edit|Search|Loading|Error|Close|Back|Next|Previous|Submit|Yes|None|Select|Choose|Add|Remove|Settings|Overview|Details?|Name|Description|Rows|of|the|and|with|from|records?|pages?|items?|Show|Hide|Copy|View|New|Update|Failed|Unknown|Required|Optional|Today|Clear|Apply|Reset)\b/g,
  };
  for (const [what, words] of Object.entries(raw)) for (const [word] of text.matchAll(words)) found.add(`${what}: ${word}`);
  return [...found];
}, [page.viewportSize().width, strict]);
/** The page has what it shows. */
const settled = async (page) => {
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"], .dt-skel'));
  await page.waitForTimeout(120); // colours fade in
};

const [admin, rina, sari] = [await device(1440), await device(390), await device(390)];
/** The checklist of this story: `/checklist/<id>`. */
let work;
const documentOf = async (who, round) => (await who.ask('GET', `${work}/fill${round ? `?round=${round}` : ''}`)).body;

// ── 1. the administrator prepares it ──

let temporary;
await section('a new officer', async () => {
  const { page, press, button, dialog, pick, heading, more } = admin;
  await admin.signIn('admin.contoh');
  await press(page.getByRole('link').filter({ hasText: 'Lalu beri role dan lokasinya.' }));
  await dialog.getByLabel(/^Nama(\s*\*)?$/).fill(RINA.name);
  await dialog.getByLabel(/^Nomor pegawai/).fill(RINA.number);
  await dialog.getByLabel(/^Nama login/).fill('Budi.Contoh');
  await press(button('Buat pengguna', dialog));
  check('a login that is taken is said at its field', await seen(dialog.getByText('Nama login ini sudah dipakai pengguna lain.')));
  await dialog.getByLabel(/^Nama login/).fill(RINA.login);
  await press(button('Buat pengguna', dialog));
  check('a user is made from the start page, and opens', await seen(heading(RINA.name)));
  const todo = page.locator('.ac-newcomer');
  check('…with what is still missing before she can begin', await seen(todo.getByRole('heading', { name: `Dua langkah lagi sebelum ${RINA.name} bisa memakai aplikasi ini` })));
  await admin.shot('newcomer');

  await press(button('Beri role', todo));
  await pick(/^Role/, 'Petugas Operasional');
  await press(dialog.getByText('Satu divisi di satu gedung'));
  await pick(/^Divisi dan gedung/, 'Gedung A - General Affair');
  await press(button('Buat akses pengguna', dialog));
  check('…gets a role for one place', await seen(page.getByRole('cell', { name: 'Petugas Operasional', exact: true })) && await seen(page.getByRole('cell', { name: 'Gedung A - General Affair', exact: true })));
  check('…then a password is all that is missing', await seen(todo.getByRole('heading', { name: /^Satu langkah lagi/ })));

  await press(page.getByRole('tab', { name: /^Penempatan kerja/ }));
  await press(button('Buat penempatan kerja').first());
  const area = dialog.getByRole('group', { name: /^Area/ });
  check('an area is only chosen once the building is', await area.getByRole('combobox').isDisabled() && await seen(area.getByText('Pilih dulu: divisi dan gedung.')));
  await pick(/^Bidang operasional/, 'Office Boy');
  await pick(/^Divisi dan gedung/, 'Gedung A - General Affair');
  await pick(/^Area/, 'Toilet');
  await pick(/^Divisi dan gedung/, 'Gedung B - Facility');
  check('…and is emptied when it is in another building', await seen(area.getByText(/^Dikosongkan karena tidak cocok/)) && await area.getByRole('combobox').inputValue() === '');
  await pick(/^Divisi dan gedung/, 'Gedung A - General Affair');
  await pick(/^Area/, 'Toilet');
  await press(button('Buat penempatan kerja', dialog));
  check('…and a place to work', await seen(page.getByRole('cell', { name: 'Toilet', exact: true })));

  await press(button('Buat kata sandi sementara', page.locator('.dt-header__actions')));
  await press(button('Buat kata sandi sementara', dialog));
  temporary = await dialog.locator('code').innerText();
  check('…and a password that is shown once, with how long it holds', temporary.length >= 10 && /Berlaku sampai \d+ \S+ \d{4}, \d\d\.\d\d/.test(await dialog.innerText()));
  await press(button('Selesai', dialog));
  await todo.waitFor({ state: 'detached' });
  check('…and nothing is missing any more', true);
});

await section('a new template', async () => {
  const { page, press, button, dialog, menu, heading } = admin;
  await menu('Template checklist');
  await press(button('Buat template checklist').first());
  await dialog.getByLabel(/^Nama template/).fill(`Uji ${process.pid}`);
  await press(button('Buat template checklist', dialog));
  await heading(`Uji ${process.pid}`).waitFor();
  await page.waitForLoadState('networkidle');
  check('says that it has no form, and does not offer to put it to use', await seen(page.locator('.dt-header').getByText('Belum punya form')) && await button('Aktifkan').count() === 0 && await seen(button('Buat versi template').first()), await page.locator('.lab-content').innerText());
});

await section('the form gets a new version', async () => {
  const { page, press, button, dialog, menu, heading } = admin;
  await menu('Template checklist');
  await press(page.getByRole('cell', { name: 'Kebersihan Toilet', exact: true }));
  await press(page.getByRole('tab', { name: /^Versi form/ }));
  await press(page.locator('.lt-table tbody tr', { hasText: 'Berlaku' }).getByRole('link', { name: FORM }));
  await heading(FORM).waitFor();
  await press(button('Kembali ke template checklist'));
  check('from a version one goes back to its template, not to a list that is in no menu', await seen(heading('Kebersihan Toilet')) && await page.getByRole('tab', { name: /^Versi form/ }).getAttribute('aria-selected') === 'true');
  await press(page.locator('.lt-table tbody tr', { hasText: 'Berlaku' }).getByRole('link', { name: FORM }));
  await heading(FORM).waitFor();
  await press(button('Buat versi baru'));
  const [canvas, settings] = ['canvas', 'settings'].map((pane) => page.locator(`[data-pane="${pane}"]`));
  const add = async (kind, words) => {
    await press(button('Tambah pertanyaan di Perlengkapan', canvas));
    await press(dialog.getByRole('button').filter({ has: page.locator('strong').getByText(kind, { exact: true }) }));
    await dialog.waitFor({ state: 'detached' });
    await page.keyboard.type(words);
    await press(settings.getByRole('switch', { name: 'Wajib diisi' }));
  };
  await add('Ya atau tidak', 'Apakah ada yang rusak?');
  await add('Pilih beberapa', 'Apa saja yang rusak?');
  await press(settings.getByRole('textbox', { name: 'Pilihan 1' }));
  for (const option of ['Keran', 'Pintu', 'Lampu']) {
    await page.keyboard.type(option);
    if (option !== 'Lampu') await page.keyboard.press('Enter');
  }
  await press(button('Tampilkan jika…', settings));
  check('two questions more, the second only after a "yes" to the first', await seen(canvas.getByText('Tampil jika “Apakah ada yang rusak?” adalah Ya', { exact: true })));
  await page.locator('.bd-sign').getByText(/^Tersimpan \d\d\.\d\d$/).waitFor();
  await admin.shot('builder');

  await press(button('Coba form'));
  const tried = (text) => page.locator('.bd-try__form [data-question]').filter({ hasText: text });
  await tried('Apakah ada yang rusak?').waitFor();
  const hidden = await tried('Apa saja yang rusak?').count() === 0;
  await press(tried('Apakah ada yang rusak?').getByText('Ya', { exact: true }));
  check('it can be tried before anybody gets it', hidden && await seen(tried('Apa saja yang rusak?')));
  await press(button('Kembali ke susunan'));
  await press(button('Publikasikan'));
  await dialog.getByRole('textbox').fill('Menanyakan yang rusak');
  await press(button('Publikasikan', dialog));
  check('published', await seen(admin.toast('Sudah dipublikasikan.')));
  const { body: versions } = await admin.ask('GET', '/templateVersion?checklistTemplate.id=tpl-toilet-a&sort=versionNumber&limit=100');
  const states = versions.map((v) => v.status);
  check('…it takes the place of the version before', states.at(-1) === 'Published' && states.slice(0, -1).every((s) => s === 'Superseded'), states);
});

await section('work is planned', async () => {
  const { page, press, button, dialog, pick, menu } = admin;
  await menu('Checklist');
  await press(button('Buat checklist').first());
  await press(dialog.getByRole('group', { name: /^Form/ }).getByRole('combobox'));
  await page.getByRole('option').first().waitFor();
  check('only the form that is in use now can be chosen', await page.getByRole('option').count() === 1, await page.getByRole('option').allInnerTexts());
  await press(page.getByRole('option').first());
  await pick(/^Divisi dan gedung/, 'Gedung A - General Affair');
  /** What a field offers before anything is typed. */
  const offered = async (field) => {
    await press(dialog.getByRole('group', { name: field }).getByRole('combobox'));
    await page.getByRole('option').first().waitFor();
    const found = await page.getByRole('option').locator('.neuron-dropdown__option-label').allInnerTexts();
    await page.keyboard.press('Escape');
    return found.sort();
  };
  const [officers, floors] = [await offered(/^Petugas/), await offered(/^Lantai/)];
  check('only those who are placed there can be asked', officers.includes(RINA.name) && !officers.includes('Sari') && !officers.includes('Administrator Contoh'), officers);
  check('and only the floors there', floors.join() === 'Lantai 1,Lantai 2', floors);
  await pick(/^Petugas/, RINA.name);
  await pick(/^Area/, 'Toilet');
  await press(dialog.getByRole('group', { name: /^Tenggat/ }).first().locator('button[aria-haspopup]').first());
  await press(page.locator(`.neuron-datepicker-day[aria-label="${new Date(Date.now() + DAY).toDateString()}"]`));
  await press(button('Buat checklist', dialog));
  const made = admin.heading(/^CHK-\d{8}-\d{4}$/);
  check('a checklist for her, with a number of its own', await seen(made) && await seen(page.getByText(RINA.name).first()));
  work = `/checklist/${admin.path().split('/').at(-1)}`;
  await menu('Checklist');
  await page.locator('.lt-table[aria-busy="false"] tbody tr').first().waitFor();
  const short = (await faultsOf(page, true)).filter((f) => f.startsWith('cut off'));
  check('the list has its number, form and place in full', short.length === 0, short);
  const search = page.getByRole('textbox', { name: 'Cari di tabel' });
  const rows = page.locator('.lt-table[aria-busy="false"] tbody tr');
  const found = async (text, wanted) => {
    await search.fill(text);
    await page.waitForURL((url) => url.searchParams.get('q') === text);
    await rows.first().or(page.locator('.lt-empty')).first().waitFor();
    return seen(rows.filter({ hasText: wanted }).first());
  };
  const about = await found('toilet', FORM);
  const [others, all] = [await rows.filter({ hasNotText: FORM }).count(), await rows.count()];
  check('"toilet" finds the checklists for toilets', about && all >= 4 && others === 0, `${all} rows, ${others} others`);
  check('…her name finds hers, and "gedung b" the one there', await found(RINA.name, RINA.name) && await rows.count() === 1 && await found('gedung b', 'CONTOH-0003') && await rows.count() === 1, await rows.allInnerTexts());
});

// ── 2. the officer does it on a phone ──

await section('the first day', async () => {
  const { page, press, button, heading, account, task } = rina;
  await rina.signIn(RINA.login, temporary);
  check('the temporary password only leads to choosing one\'s own', await seen(heading('Buat kata sandi Anda')) && await page.locator('.lab-sidebar').count() === 0);
  await page.getByLabel('Kata sandi baru', { exact: true }).fill(RINA.password);
  await page.getByLabel('Ulangi kata sandi baru', { exact: true }).fill(RINA.password);
  await press(button('Simpan kata sandi'));
  await account.waitFor();
  await press(account);
  await press(page.getByRole('menuitem', { name: 'Profil saya' }));
  await page.locator('input[type=file]').setInputFiles(await photo(rina, 'saya.jpg', 20));
  check('a photo in the profile shows at the top', await seen(account.locator('img')));
  await rina.menu('Beranda');
  await task.waitFor();
  const tasks = await page.locator('.fi-tasks').innerText();
  check('the work waits on the first page, hers and nobody else\'s', ['Gedung A - General Affair · Toilet', 'Belum dikerjakan'].every((t) => tasks.includes(t)) && await page.locator('.fi-task').count() === 1, tasks);
  await rina.shot('first-day');
});

await section('filling it in', async () => {
  const { page, press, button, question, main, at, kept, task } = rina;
  await press(task);
  await press(button('Mulai kerjakan'));
  await at('Persiapan');
  await press(main);
  await at('Pemeriksaan');
  await press(question('Apakah toilet sudah bersih?').getByText('Tidak', { exact: true }));
  await question('Alasan belum bersih').getByRole('textbox').fill('Air mati sejak pagi');
  await press(question('Kondisi fasilitas').getByText('Perlu Perbaikan'));
  check('what is broken needs a photo', (await question('Foto fasilitas').innerText()).includes('minimal 1'));
  await question('Foto fasilitas').locator('input[type=file]').last().setInputFiles(await photo(rina, 'IMG_1.jpg', 200));
  check('…which arrives', await seen(question('Foto fasilitas').getByText('1 foto, minimal 1, maksimal 3')));
  await kept.waitFor();

  // no signal in the basement
  await page.context().setOffline(true);
  await press(main);
  await at('Perlengkapan');
  await question('Sisa tisu').getByRole('textbox').fill('1');
  await question('Tindak lanjut').getByRole('textbox').fill('Minta ke gudang');
  check('without a connection it goes on, and says so', await seen(page.locator('.fi-stuck', { hasText: 'Tidak ada koneksi' })));
  await rina.shot('offline');
  await page.context().setOffline(false);
  await page.locator('.fi-stuck').waitFor({ state: 'detached' });
  await kept.waitFor();
  check('…and is kept as soon as there is one', (await documentOf(rina)).answers.tindak_lanjut === 'Minta ke gudang');

  // the questions that were added; then the phone is locked in the middle of a word, and the browser forgets the page
  await press(question('Apakah ada yang rusak?').getByText('Ya', { exact: true }));
  for (const thing of ['Keran', 'Lampu']) await press(question('Apa saja yang rusak?').getByText(thing));
  await question('Tindak lanjut').getByRole('textbox').fill('Minta enam gulung ke gudang');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.goto('about:blank');
  await rina.go('/');
  check('back again the work is where it was', (await task.innerText()).includes('Sedang dikerjakan'), await task.innerText());
  await press(task);
  const far = await page.locator('.fi-far').innerText();
  check('…with everything that was typed', far.includes('8 dari 9 terisi') && (await documentOf(rina)).answers.tindak_lanjut === 'Minta enam gulung ke gudang', far);
  await press(button('Lanjutkan'));
  check('…and it goes on where something is missing', await seen(page.locator('.fi-section__title', { hasText: 'Penutup' })), await page.locator('.fi-section__title').innerText());
  check('a section that only has something to read is done', (await page.locator('.fi-step', { hasText: 'Persiapan' }).innerText()).includes('lengkap') && !(await page.locator('.fi-step', { hasText: 'Persiapan' }).innerText()).includes('belum'));
  await sign(rina);
  await press(main);
  await page.locator('.fi-complete').waitFor();
  await press(button('Kirim'));
  await press(button('Kirim', rina.dialog));
  check('sent', await seen(page.locator('.fi-banner', { hasText: 'Terkirim' })));
  await rina.shot('sent');
});

// ── 3. the supervisor sends it back, and approves it ──

await section('sent back', async () => {
  const { page, press, button, dialog, question, task } = sari;
  await sari.signIn('sari.contoh');
  const waiting = page.locator('.fi-group', { hasText: 'Menunggu pemeriksaan' });
  check('what waits for the supervisor is on top, with whose it is', await seen(waiting.getByText(RINA.name)) && (await page.locator('.fi-group h2').first().innerText()).startsWith('Menunggu pemeriksaan'), await page.locator('.fi-tasks').innerText());
  await press(waiting.locator(task));
  await button('Setujui').waitFor();
  const said = await page.locator('.fi-answers').innerText();
  check('the answers in words, those of the new questions too', ['Air mati sejak pagi', 'Perlu Perbaikan', '1 gulung', 'Keran', 'Lampu'].every((t) => said.includes(t)) && !/Pintu/.test(said), said);
  await press(button('Minta perbaikan'));
  await press(question('Foto fasilitas').locator('.fi-mark'));
  await question('Foto fasilitas').getByRole('textbox').fill('Terlalu gelap');
  await sari.shot('mark');
  await press(button(/^Tulis catatan/));
  await dialog.getByRole('textbox').fill('Tolong ulangi fotonya');
  await press(button('Minta perbaikan', dialog));
  check('it goes back with a note', await seen(page.locator('.fi-banner', { hasText: 'Dikembalikan' })));
});

await section('corrected', async () => {
  const { page, press, button, dialog, question, main, at, task } = rina;
  await press(button('Ke daftar tugas').or(page.getByRole('link', { name: 'Ke daftar tugas' })));
  check('the officer finds it on top of the list', await seen(page.locator('.fi-group', { hasText: 'Perlu diperbaiki' }).locator(task)));
  await press(task);
  const why = await page.locator('.fi-decision').innerText();
  check('…with who sent it back and why', ['Dikembalikan oleh Sari', 'Tolong ulangi fotonya', 'Foto fasilitas', 'Terlalu gelap'].every((t) => why.includes(t)), why);
  await press(button('Perbaiki'));
  await at('Pemeriksaan');
  const picture = question('Foto fasilitas');
  await press(button(/^Hapus/, picture).first());
  await press(button('Hapus', dialog));
  await picture.getByText('0 foto').waitFor();
  await picture.locator('input[type=file]').last().setInputFiles(await photo(rina, 'IMG_2.jpg', 60));
  await picture.getByText('1 foto').waitFor();
  await press(page.locator('.fi-step', { hasText: 'Penutup' }));
  await at('Penutup');
  await sign(rina);
  await press(main);
  await page.getByLabel('Apa yang sudah diperbaiki?').fill('Diulang dengan lampu menyala');
  await press(button('Kirim'));
  await press(button('Kirim', dialog));
  check('sent once more', await seen(page.locator('.fi-banner', { hasText: 'Terkirim' })) && (await page.locator('.fi-facts').innerText()).includes('Putaran 2 dari 2'), await page.locator('.fi-facts').innerText());
});

await section('approved', async () => {
  const { page, press, button, dialog, task } = sari;
  await sari.menu('Beranda');
  await press(page.locator('.fi-group', { hasText: 'Menunggu pemeriksaan' }).locator(task));
  check('the supervisor reads what was done about it', await seen(page.getByText('Diulang dengan lampu menyala')));
  const asked = await page.locator('.fi-decision').innerText();
  check('…next to what they asked for in the first round', ['Diminta Sari di putaran 1', 'Tolong ulangi fotonya', 'Terlalu gelap'].every((t) => asked.includes(t)) && (await sari.question('Foto fasilitas').innerText()).includes('Diminta diperbaiki di putaran 1: Terlalu gelap'), asked);
  await sari.shot('second-round');
  await press(button('Setujui'));
  await press(button('Setujui', dialog));
  check('approved', await seen(page.locator('.fi-banner', { hasText: 'Disetujui' })) && (await documentOf(sari)).record.status === 'Completed');
  await sari.shot('approved');
  const [first, second] = [await documentOf(sari, 1), await documentOf(sari, 2)];
  check('both rounds stay as they were sent', first.files.foto_fasilitas[0].name === 'IMG_1.jpg' && second.files.foto_fasilitas[0].name === 'IMG_2.jpg' && first.answers.sisa_tisu === '1');
});

// ── 4. rights, and the review of them ──

await section('a right is taken away', async () => {
  const { page, press, button, menu } = admin;
  await sari.go('/checklist/chk-0002');
  const cancel = async () => { const n = await (await sari.more()).getByRole('menuitem', { name: 'Batalkan checklist' }).count(); await sari.page.keyboard.press('Escape'); return n; };
  const before = await cancel();
  await menu('Role');
  await press(page.getByRole('cell', { name: 'Supervisor / Coordinator', exact: true }));
  await press(page.getByRole('tab', { name: 'Hak akses' }));
  const matrix = page.getByRole('region', { name: /^Yang boleh dilakukan/ });
  await press(matrix.getByRole('checkbox', { name: 'Batalkan checklist', exact: true }));
  await press(matrix.getByRole('checkbox', { name: 'Ubah: Tinjauan akses (UAR)', exact: true }));
  await admin.shot('matrix');
  await press(button('Simpan hak akses'));
  await admin.toast('Hak akses tersimpan').waitFor();
  await sari.menu('Beranda');
  await press(sari.page.locator('.fi-group', { hasText: 'Belum ada petugas' }).locator('.fi-task').first());
  await sari.heading('CONTOH-0002').waitFor();
  check('the button to cancel is gone for the supervisor, without signing in again', before === 1 && await cancel() === 0);
  check('…the one next to it is not', await (await sari.more()).getByRole('menuitem', { name: 'Tetapkan petugas' }).count() === 1);
  await sari.page.keyboard.press('Escape');
});

await section('the access review', async () => {
  const { page, press, button, dialog, pick, menu } = admin;
  const NAME = `Tinjauan ${process.pid}`;
  await menu('Tinjauan akses');
  await press(button('Buat tinjauan akses').first());
  await dialog.getByLabel(/^Nama/).fill(NAME);
  await press(dialog.getByRole('group', { name: /^Batas waktu/ }).locator('button[aria-haspopup]').first());
  await press(page.locator('.neuron-datepicker-day--today').first());
  await pick(/^Peninjau(?! kedua)/, 'Administrator Contoh');
  await pick(/^Peninjau kedua/, 'Budi');
  await press(button('Buat tinjauan akses', dialog));
  check('somebody who may not decide cannot be asked to, and the form says what is needed', await seen(dialog.getByText('Ini tidak bisa dipilih di sini.')) && await seen(dialog.getByText(/^Rolenya harus boleh mengubah/)));
  await pick(/^Peninjau kedua/, 'Sari');
  await press(button('Buat tinjauan akses', dialog));
  await admin.heading(NAME).waitFor();
  const address = `${admin.path()}?tab=accessReviewItem`;
  await press(page.getByRole('tab', { name: /^Akses yang ditinjau/ }));
  const items = page.locator('.ac-item');
  const progress = (who = page) => who.locator('.ac-review__head strong').innerText();
  await items.first().waitFor();
  const all = Number((await progress()).split(' ')[2]);
  check('what waits for the reviewer is there first', await items.count() === all - 1, `${await items.count()} of ${all}`);
  await press(button('Tampilkan semua'));
  const own = await items.filter({ has: page.getByRole('heading', { name: 'Administrator Contoh' }) }).innerText();
  check('one\'s own access is decided by somebody else, and it says why', own.includes('Ini akses Anda sendiri. Diputuskan oleh Sari.') && !own.includes('Perlu dicabut'), own);
  const handOver = async (first, second) => {
    await press(button('Ganti peninjau', page.locator('.dt-header__actions')));
    await pick(/^Peninjau(?! kedua)/, first);
    await pick(/^Peninjau kedua/, second);
    await dialog.getByLabel(/^Alasan/).fill('Cuti panjang');
    await press(button('Ganti peninjau', dialog));
    await admin.toast('Peninjau diganti.').waitFor();
    await dialog.waitFor({ state: 'detached' });
    await items.first().waitFor();
  };
  await handOver('Sari', 'Administrator Contoh');
  await press(button('Tampilkan semua')); // one's own come first again
  const mine = await items.filter({ has: page.getByRole('heading', { name: 'Administrator Contoh' }) }).innerText();
  check('the review goes to somebody else, with what is undecided', mine.includes('Diputuskan oleh Sari') && await items.filter({ has: page.getByRole('heading', { name: 'Budi' }) }).getByRole('button', { name: 'Sesuai' }).count() === 0, mine);
  await handOver('Administrator Contoh', 'Sari');
  await press(button('Sesuai').first());
  await page.getByText(`1 dari ${all} sudah diputuskan`).first().waitFor();
  await press(button('Perlu dicabut').first());
  await page.locator('.ac-review').getByRole('textbox').fill('Sudah pindah bagian');
  await press(button('Simpan keputusan'));
  await page.getByText(`2 dari ${all} sudah diputuskan`).first().waitFor();
  await admin.shot('review');
  await press(page.getByRole('link', { name: 'Buka akses ini' }).first());
  await page.waitForURL(/\/user-access-mapping\//);
  await press((await admin.more()).getByRole('menuitem', { name: 'Cabut akses' }));
  check('a grant that has to go can be taken away from there, with a reason', await seen(dialog.getByLabel(/^Alasan/)) && (await dialog.innerText()).includes('langsung tidak berlaku lagi'), await dialog.innerText());
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await admin.go(address);
  await items.first().waitFor();
  await page.waitForLoadState('networkidle');
  check('there is no way to close it while something is undecided, and it says so', await button('Tutup tinjauan').count() === 0 && await seen(page.getByText('Tinjauan bisa ditutup setelah semuanya diputuskan.')));

  await sari.go('/'); // as she opens the app: the right to decide is new
  const waiting = sari.page.locator('.fi-group', { hasText: 'Tinjauan akses menunggu Anda' }).getByRole('link').filter({ hasText: NAME });
  check('the second reviewer is told on the start page', await seen(waiting) && /1 akses belum diputuskan/.test(await waiting.innerText()), await sari.page.locator('.fi-tasks').innerText());
  await sari.shot('review-waiting');
  await sari.press(waiting);
  await sari.page.locator('.ac-item').first().waitFor();
  check('…and sees only what they are asked', await sari.page.locator('.ac-item').count() === 1 && await seen(sari.page.getByRole('heading', { name: 'Administrator Contoh' })));
  await sari.press(sari.button('Sesuai'));
  await sari.page.getByText('1 dari 1 sudah diputuskan').first().waitFor();
  check('…and is not told that all of it is done', /kalau peninjau lain juga sudah selesai/.test(await sari.page.locator('.ac-review').innerText()), await sari.page.locator('.ac-review').innerText());
  for (let left = all - 3; left > 0; left -= 1) {
    await press(button('Sesuai').first());
    await page.waitForFunction((n) => document.querySelectorAll('.ac-item [role=group]').length === n, left - 1);
  }
  check('everything is decided', await progress() === `${all - 1} dari ${all} sudah diputuskan` || await progress() === `${all} dari ${all} sudah diputuskan`, await progress());
  await press(button('Tutup tinjauan'));
  await press(button('Tutup tinjauan', dialog));
  check('…then it is closed, and nothing can be decided any more', await seen(admin.toast('Tinjauan ditutup.')) && await seen(page.locator('.dt-header').getByText('Ditutup')) && await button('Ubah keputusan').count() === 0);
});

await section('small things', async () => {
  const { page, press, button, dialog, more } = admin;
  await admin.go('/checklist/chk-0002');
  await press((await more()).getByRole('menuitem', { name: 'Batalkan checklist' }));
  await dialog.getByRole('textbox').fill('Toilet sedang direnovasi');
  await press(button('Batalkan checklist', dialog));
  await page.locator('.dt-header').getByText('Dibatalkan').waitFor();
  check('work that was called off before anybody began has a form, but no result', await seen(button('Lihat form')) && await button('Lihat hasil').count() === 0);
  await admin.go('/checklist/chk-0002?tab=statusHistory');
  const hint = await page.locator('.dt-panel').getByRole('textbox', { name: 'Cari di tabel' }).getAttribute('placeholder');
  check('its history is searched in words that make sense', hint === 'Cari nama orang atau alasan', hint);
  await sari.menu('Checklist');
  const card = sari.page.locator('.lt-card').first();
  await card.waitFor();
  const { y } = await card.boundingBox();
  check('on a phone a list begins in the upper half of the first screen', y < SIZES[390].height / 2, y);
  await sari.shot('list');
});

// ── 5. addresses typed by hand, and a session that ends ──

await section('addresses typed by hand', async () => {
  const closed = 'Anda tidak boleh membuka halaman ini';
  const absent = 'Tidak ada checklist di alamat ini';
  const officer = {
    '/user': closed, '/user/usr-sari': closed, '/user/new': closed, '/role/role-admin?tab=permissions': closed, '/access-review': closed, '/audit-log': closed,
    '/template-version/ver-toilet-a-1': closed, '/template-version/ver-toilet-a-1/build': closed, '/checklist-submission': closed,
    '/checklist/chk-0003': absent, '/checklist/chk-0003/edit': absent, '/checklist/chk-0003/fill': absent, '/checklist/chk-0003/fill?tab=pemeriksaan': absent,
    '/tidak-ada': 'Halaman tidak ditemukan',
  };
  const wrong = [];
  for (const [address, wanted] of Object.entries(officer)) {
    await rina.go(address);
    const there = await seen(rina.page.getByText(wanted).first());
    const text = await rina.page.locator('.lab-content').innerText();
    if (!there || /CONTOH-0003|Sari|Gedung B|Supervisor/.test(text)) wrong.push(`${address}: ${text.slice(0, 80)}`);
  }
  check(`the officer: ${Object.keys(officer).length} addresses out of reach say so, and nothing about what is there`, wrong.length === 0, wrong);
  await rina.go('/checklist/new');
  await rina.heading('Checklist').waitFor();
  check('…and a form to plan work does not open', await rina.page.getByRole('dialog').count() === 0);
  for (const address of ['/role/role-supervisor?tab=permissions', '/audit-log']) {
    await sari.go(address);
    if (!await seen(sari.page.getByText(closed))) wrong.push(address);
  }
  for (const address of ['/user/new', '/user/usr-budi/edit', '/template-version/ver-toilet-a-1/edit']) {
    await sari.go(address);
    await settled(sari.page);
    if (await sari.page.getByRole('dialog').count()) wrong.push(address);
  }
  check('the supervisor: neither rights nor the log, and no form for what one may only look at', wrong.length === 0, wrong);
});

await section('a session that ends while somebody types', async () => {
  const budi = await device(390);
  const { page, press, button, dialog, question, main, at, kept, task } = budi;
  await budi.signIn('budi.contoh');
  await press(task);
  await press(main);
  await at('Persiapan');
  await press(main);
  await at('Pemeriksaan');
  await press(question('Apakah toilet sudah bersih?').getByText('Tidak', { exact: true }));
  await kept.waitFor();
  await budi.ask('DELETE', '/session');
  const why = question('Alasan belum bersih').getByRole('textbox');
  await why.fill('Lantai masih basah');
  check('it asks for the password, where one is', await seen(dialog.getByText('Sesi Anda berakhir')));
  await dialog.getByLabel('Kata sandi', { exact: true }).fill(PASSWORD);
  await press(button('Lanjutkan', dialog));
  await dialog.waitFor({ state: 'detached' });
  await kept.waitFor();
  const { body } = await budi.ask('GET', '/checklist/chk-0001/fill');
  check('…and nothing of what was typed is lost', await why.inputValue() === 'Lantai masih basah' && body.answers.alasan === 'Lantai masih basah', JSON.stringify(body.answers));
  await admin.go('/checklist/chk-0001/fill');
  check('the administrator sees how far it is, and no answer', await seen(admin.page.getByText('Ini tugas Budi. 2 dari 6 terisi.')) && !(await admin.page.locator('.fi-page').innerText()).includes('Lantai masih basah'));
  await page.context().close();
});

await section('an officer leaves', async () => {
  const { page, press, button, dialog } = admin;
  await admin.go('/user/usr-budi');
  await admin.heading('Budi').waitFor();
  await press((await admin.more()).getByRole('menuitem', { name: 'Nonaktifkan' }));
  check('it says what becomes of the work', (await dialog.innerText()).includes('dilepas dan menunggu petugas baru'), await dialog.innerText());
  await dialog.getByLabel(/^Alasan nonaktif/).fill('Pindah kerja');
  await press(button('Nonaktifkan', dialog));
  await admin.toast('Pengguna dinonaktifkan.').waitFor();
  await sari.menu('Beranda');
  const waiting = sari.page.locator('.fi-group', { hasText: 'Belum ada petugas' }).locator('.fi-task', { hasText: 'CONTOH-0001' });
  check('the supervisor finds it among what has nobody, begun as it is', await seen(waiting) && (await waiting.innerText()).includes('Sedang dikerjakan'), await sari.page.locator('.fi-tasks').innerText());
  await sari.shot('nobody');
  await sari.press(waiting);
  await sari.heading('CONTOH-0001').waitFor();
  await sari.press((await sari.more()).getByRole('menuitem', { name: 'Tetapkan petugas' }));
  await sari.pick(/^Petugas/, RINA.name);
  await sari.dialog.getByLabel(/^Alasan/).fill('Pengganti Budi');
  await sari.press(sari.button('Tetapkan petugas', sari.dialog));
  await sari.toast('Petugas ditetapkan.').waitFor();
  const { body } = await rina.ask('GET', '/checklist/chk-0001/fill');
  check('somebody else goes on with what was filled in', body.answers.alasan === 'Lantai masih basah' && body.may.includes('fill'), JSON.stringify(body));
});

// ── 6. every page of the menu ──

let pressed = 0;
/** Presses the buttons of a list, and says which do nothing at all. */
async function dead({ page, press }) {
  const without = [];
  const buttons = page.locator('.lab-content button:enabled:not([aria-current])');
  for (let i = 0; i < Math.min(await buttons.count(), 9); i += 1) {
    pressed += 1;
    const target = buttons.nth(i);
    const name = await target.evaluate((e) => (e.ariaLabel || e.innerText).trim());
    await page.evaluate(() => {
      window.watching?.disconnect();
      window.happened = 0;
      window.watching = new MutationObserver((all) => { window.happened += all.length; });
      window.watching.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    const address = page.url();
    await press(target);
    if (!await page.waitForFunction(() => window.happened > 0, null, { timeout: 1000 }).then(() => true, () => false)) without.push(name);
    await page.keyboard.press('Escape');
    if (page.url() !== address) await page.goto(address);
    await settled(page);
  }
  return without;
}

await section('a look at every page', async () => {
  let pages = 0;
  const { body: [done] } = await admin.ask('GET', '/checklist?status=Completed&limit=1');
  const { body: [review] } = await admin.ask('GET', '/accessReview?limit=1');
  const logged = async (what) => (await admin.ask('GET', `/auditLog?limit=1&${what}`)).body[0].id;
  const records = [
    `/audit-log/${await logged('objectType=checklist&action=create')}`, `/audit-log/${await logged('objectType=rolePermission&action=update')}`,
    '/profile', '/checklist/new', `/checklist/${done.id}`, `/checklist/${done.id}?tab=statusHistory`, `/checklist/${done.id}/fill`, '/checklist-template/tpl-toilet-a?tab=templateVersion', '/template-version/ver-toilet-a-1', '/template-version/ver-toilet-a-1/build',
    '/user/usr-budi', '/user/usr-budi?tab=userAccessMapping', '/user/new', '/role/role-supervisor?tab=permissions', '/building/bld-a?tab=floor', `/access-review/${review.id}?tab=accessReviewItem`,
  ];
  for (const width of [1440, 768, 390]) {
    const who = await device(width);
    const { page, press } = who;
    const wrong = [];
    const look = async (name) => {
      await settled(page);
      pages += 1;
      wrong.push(...(await faultsOf(page)).map((f) => `${name}: ${f}`));
    };
    await page.goto(BASE);
    await who.button('Masuk').waitFor();
    await look('sign-in');
    await who.signIn('admin.contoh');
    await who.account.waitFor();
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await press(who.account);
        await press(page.getByRole('menuitemcheckbox', { name: 'Tampilan gelap' }));
        await page.locator('html.dark-theme').waitFor();
        await page.keyboard.press('Escape');
      }
      const menu = page.locator('.lab-sidebar a');
      await menu.first().waitFor();
      const names = await menu.allInnerTexts();
      for (const [i, name] of names.entries()) {
        await press(menu.nth(i));
        await who.heading(name.trim()).waitFor();
        await look(`${name.trim()}, ${theme}`);
        if (width === 1440 && theme === 'light' && i > 0) wrong.push(...(await dead(who)).map((b) => `${name.trim()}: "${b}" does nothing`));
      }
      if (theme === 'dark') await who.shot('dark');
      // the pages behind the menu: light on the tablet, dark on the others
      if ((theme === 'light') === (width === 768)) {
        for (const address of records) {
          await who.go(address);
          await page.locator('h1, [role=dialog]').first().waitFor();
          await look(`${address.replace(/[0-9a-f-]{36}/, '…')}, ${theme}`);
        }
      }
    }
    check(`${width}px, light and dark: nothing runs out of the page, is cut off, too faint, in English or a code, and no button is dead`, wrong.length === 0, wrong.join('\n        '));
    await page.context().close();
  }
  console.log(`      ${pages} pages looked at, ${pressed} buttons pressed`);
  check('nothing went wrong unheard: no error in the console, none in the service', unheard.length === 0, unheard.join(' | '));
});

await finish();
