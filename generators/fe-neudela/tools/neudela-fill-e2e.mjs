#!/usr/bin/env node
/**
 * E2E of work that is filled in: the list of what there is to do, the form section by section, photos, the signature,
 * what is kept without a connection and from two devices, sending it once, the result, and checking it. On a phone
 * (390 px, by touch) and on a wide screen.
 *
 *   node fe-neudela/tools/neudela-fill-e2e.mjs <base url> [--shots <dir>] [--width 390 | 1440]
 *
 * <base url> = `npm run dev:mock` of the app of be-go/internal/domain/testdata/inspection.domain.yaml. The forms and the
 * work are made through its API. What a bad connection does is done to the requests of the browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BASE, TAG, check, finish, newVisitor, section } from './e2eKit.mjs';

const ROOT = `${BASE}/tmf-api/siteInspection/v1`;
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const PASSWORD = 'trial-password';
const [HOUR, DAY] = [3_600_000, 86_400_000];
const from = (ms) => new Date(Date.now() + ms).toISOString();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── the service, asked directly ──

/** Somebody who talks to the service without the app; `ok: false` = a refusal is fine. */
async function person(login) {
  const signedIn = await fetch(`${ROOT}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: PASSWORD }) });
  const cookie = signedIn.headers.get('set-cookie').split(';')[0];
  return async (method, route, body, { type = 'application/json', match, ok = true } = {}) => {
    const res = await fetch(`${ROOT}${route}`, { method, headers: { 'Content-Type': type, cookie, ...(match ? { 'If-Match': match } : {}) }, body: body && (type === 'application/json' ? JSON.stringify(body) : body) });
    const text = await res.text();
    if (ok && !res.ok) throw new Error(`${method} ${route}: ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
}
const [ana, cika, wawan] = [await person('ana'), await person('cika'), await person('wawan')];

const options = (fieldCode, labels) => labels.map((label) => ({ fieldCode, value: label.toLowerCase().replaceAll(' ', '_'), label }));
const pictures = (fieldCode) => ['image/jpeg', 'image/png'].map((mimeType) => ({ fieldCode, mimeType }));
/** A form with every kind of question there is. */
const EVERY = {
  instruction: 'Bawa senter dan kunci panel.\nHubungi penjaga dulu.',
  reviewMode: 'once',
  draftAllowed: true,
  section: [{ code: 'umum', name: 'Umum', description: 'Isi sebelum berkeliling.' }, { code: 'ruang', name: 'Kondisi ruangan' }, { code: 'ukuran', name: 'Ukuran dan waktu' }, { code: 'rusak', name: 'Kerusakan' }, { code: 'bukti', name: 'Bukti' }],
  field: [
    { code: 'baca', sectionCode: 'umum', type: 'instruction', label: 'Sebelum mulai', content: 'Matikan alarm.' },
    { code: 'penjaga', sectionCode: 'umum', type: 'short_text', label: 'Nama penjaga', required: true, maxValue: '30' },
    { code: 'panel', sectionCode: 'umum', type: 'short_text', label: 'Kode panel', content: 'Tertulis di pintunya.', format: '[A-Z]{2}-\\d{3}', placeholder: 'AB-123' },
    { code: 'catatan', sectionCode: 'umum', type: 'long_text', label: 'Catatan' },
    { code: 'depan', sectionCode: 'ruang', type: 'section_header', label: 'Bagian depan' },
    { code: 'bersih', sectionCode: 'ruang', type: 'yes_no', label: 'Ruangan bersih?', required: true },
    { code: 'sebab', sectionCode: 'ruang', type: 'long_text', label: 'Kenapa belum bersih?', required: true },
    { code: 'pintu', sectionCode: 'ruang', type: 'pass_fail', label: 'Pintu bisa dibuka', required: true },
    { code: 'engsel', sectionCode: 'ruang', type: 'photo_upload', label: 'Foto engsel', required: true, minFiles: 1, maxFiles: 3 },
    { code: 'lampu', sectionCode: 'ruang', type: 'radio_button', label: 'Kondisi lampu', required: true },
    { code: 'lantai', sectionCode: 'ruang', type: 'single_select', label: 'Lantai yang diperiksa', required: true },
    { code: 'alat', sectionCode: 'ruang', type: 'multi_select', label: 'Alat yang ada', maxValue: '2' },
    { code: 'darurat', sectionCode: 'ruang', type: 'static_information', label: 'Nomor darurat', content: '021-555-0101' },
    { code: 'jumlah', sectionCode: 'ukuran', type: 'number', label: 'Jumlah kursi', required: true, minValue: '1', maxValue: '60', unit: 'buah' },
    { code: 'suhu', sectionCode: 'ukuran', type: 'decimal', label: 'Suhu', minValue: '-30', maxValue: '40', unit: '°C', decimalPlaces: 1 },
    { code: 'servis', sectionCode: 'ukuran', type: 'date', label: 'Terakhir diservis' },
    { code: 'mulai', sectionCode: 'ukuran', type: 'time', label: 'Jam mulai', required: true },
    { code: 'teknisi', sectionCode: 'ukuran', type: 'date_time', label: 'Teknisi datang' },
    { code: 'rapi', sectionCode: 'ukuran', type: 'rating', label: 'Seberapa rapi?', required: true },
    { code: 'bising', sectionCode: 'ukuran', type: 'rating', label: 'Tingkat bising', minValue: '0', maxValue: '10' },
    { code: 'temuan', sectionCode: 'rusak', type: 'long_text', label: 'Apa yang rusak?', required: true },
    { code: 'foto', sectionCode: 'bukti', type: 'photo_upload', label: 'Foto ruangan', required: true, minFiles: 2, maxFiles: 4, content: 'Dari dua sudut.' },
    { code: 'surat', sectionCode: 'bukti', type: 'file_attachment', label: 'Surat jalan', maxFiles: 2 },
    { code: 'setuju', sectionCode: 'bukti', type: 'checkbox', label: 'Saya memeriksa semuanya sendiri', required: true },
    { code: 'ttd', sectionCode: 'bukti', type: 'digital_signature', label: 'Tanda tangan', required: true },
  ],
  option: [...options('lampu', ['Baik', 'Redup', 'Mati']), ...options('lantai', Array.from({ length: 12 }, (_, i) => `Lantai ${i + 1}`)), ...options('alat', ['Sapu', 'Pel', 'Ember'])],
  fileType: [...pictures('engsel'), ...pictures('foto'), { fieldCode: 'surat', mimeType: 'application/pdf' }, ...pictures('surat')],
  rule: [{ code: 'r1', action: 'show', targetFieldCode: 'sebab' }, { code: 'r2', action: 'show', targetFieldCode: 'engsel' }, { code: 'r3', action: 'show', targetSectionCode: 'rusak' }],
  condition: [
    { ruleCode: 'r1', triggerFieldCode: 'bersih', operator: 'equals', value: 'no' },
    { ruleCode: 'r2', triggerFieldCode: 'pintu', operator: 'equals', value: 'fail' },
    { ruleCode: 'r3', triggerFieldCode: 'lampu', operator: 'equals', value: 'mati' },
  ],
};
/** One that is not kept half done, is not checked, and begins with an answer. */
const AT_ONCE = {
  reviewMode: 'none',
  draftAllowed: false,
  section: [{ code: 'cek', name: 'Cek' }],
  field: [
    { code: 'baik', sectionCode: 'cek', type: 'yes_no', label: 'Semua baik?', required: true },
    { code: 'alat', sectionCode: 'cek', type: 'number', label: 'Alat pemadam', required: true, minValue: '0', defaultValue: '2' },
  ],
  option: [], fileType: [], rule: [], condition: [],
};
async function publish(name, content) {
  const sheet = await ana('POST', '/sheet', { name: `${TAG} ${name}` });
  const made = await ana('POST', '/sheetVersion', { name, ...content, sheet: { id: sheet.id }, topic: { id: 'top-safety' } });
  await ana('POST', `/sheetVersion/${made.id}/publish`, { changeNote: TAG });
  return { id: made.id, name };
}
const DOOR = { id: 'ver-door-1', name: 'Pintu darurat' };
// oki works in the east again, and there is somebody else than cika who can check: without either the service plans no work there
await ana('POST', '/placement', { startDate: '2026-01-01', person: { id: 'per-other' }, site: { id: 'site-c' } });
const dewi = await ana('POST', '/person', { name: 'Dewi Pengawas', login: `dewi.${TAG}`.replace(/\W+/g, '.').toLowerCase() });
await ana('POST', '/roleGrant', { person: { id: dewi.id }, role: { id: 'role-check' }, startDate: '2026-01-01T00:00:00Z', reaches: 'everything', reason: TAG });
const [every, atOnce] = [await publish('Ruang panel', EVERY), await publish('Cek cepat', AT_ONCE)];
const [SITE_A, SITE_C] = [{ id: 'site-a', name: 'Gedung A' }, { id: 'site-c', name: 'Gedung C' }];
const [WAWAN, OKI] = [{ id: 'per-work', name: 'Wawan Petugas' }, { id: 'per-other', name: 'Oki Petugas' }];

/** Work for somebody, wawan if nobody is named. */
const work = (sheetVersion, dueAt, more = {}) => ana('POST', '/inspection', { sheetVersion, dueAt, site: SITE_A, inspector: WAWAN, ...more });
const at = (record, step = 'fill') => `/inspection/${record.id}/${step}`;
const documentOf = (record, by = wawan) => by('GET', at(record));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** The door form filled in and sent, without the app. */
async function sent(record, answers = { terbuka: 'pass', jumlah: '3' }) {
  await wawan('POST', at(record, 'start'), {});
  await wawan('POST', `${at(record)}/ttd/file?name=signature.png`, PNG, { type: 'image/png' });
  return wawan('POST', at(record, 'submit'), { answers });
}
const OPEN = ['Not Started', 'In Progress', 'Changes Needed', 'Pending Review'].map((s) => `@.status=='${s}'`).join(' || ');
/** All work that is not finished: the examples of the app, and what has been made since. */
async function unfinished() {
  const all = await ana('GET', `/inspection?limit=100&fields=id,status,inspector&filter=${encodeURIComponent(`$[?(${OPEN})]`)}`);
  const isExample = ({ id }) => /^ins-\d$/.test(id);
  return { examples: all.filter(isExample), made: all.filter((r) => !isExample(r)) };
}
/** What was made before is out of the way: the lists of this test are its own. (What cika did cannot be approved by cika, and is in nobody's list.) */
async function clear() {
  const { made } = await unfinished();
  await Promise.all(made.map(({ id, status }) => (status === 'Pending Review' ? cika('POST', `/inspection/${id}/approve`, {}, { ok: false }) : ana('POST', `/inspection/${id}/cancel`, { cancelReason: TAG }))));
}

// ── the app ──

/** What nobody could use where it was looked at: too small for a thumb, too faint to read, or wider than the screen. */
const unfit = new Set();

/** Somebody with a device of their own. */
async function device(login, width) {
  const phone = width < 768;
  const page = await newVisitor(phone ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width, height: 900 } });
  await page.goto(BASE);
  await page.getByLabel('Nama login').fill(login);
  await page.getByLabel('Kata sandi', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.locator('.lab-content').waitFor();
  /** What the app asked the service about a piece of work, in order. */
  const asked = [];
  page.on('request', (r) => { if (/\/inspection\/[^/?]+\//.test(r.url())) asked.push(r); });
  const press = (target) => (phone ? target.tap() : target.click());
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const main = page.locator('.fi-bar .neuron-btn--primary');
  const question = (code) => page.locator(`[data-question="${code}"]`);
  return {
    page, phone, asked, press, button, main, question,
    context: page.context(),
    dialog: page.getByRole('dialog').last(),
    kept: page.locator('.fi-kept', { hasText: /^Tersimpan \d\d\.\d\d$/ }),
    to: (record, step) => page.goto(`${BASE}${at(record, step)}`),
    /** Looks at what is on screen, and takes a picture of it if they are wanted. */
    look: async (name) => {
      await pause(250); // colours fade in
      for (const found of [...await small(page), ...await faint(page), ...(await fits(page) ? [] : ['wider than the screen'])]) unfit.add(`${name}-${width}: ${found}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), animations: 'disabled' });
    },
    sentTo: (method, end) => asked.filter((r) => r.method() === method && new URL(r.url()).pathname.endsWith(end)),
    /** The section with this name is on screen, and its heading has the focus. */
    arrives: async (name) => {
      await page.locator('.fi-section__title', { hasText: name }).waitFor();
      return page.waitForFunction((n) => document.activeElement?.textContent === n, name).then(() => true, () => false);
    },
    step: (name) => page.locator('.fi-step', { hasText: name }),
    /** Is this read out? */
    hears: (text) => page.locator('.fi-form > [role=status]', { hasText: text }).waitFor({ state: 'attached' }).then(() => true, () => false),
    /** A step as it is read out. */
    said: async (name) => (await page.locator('.fi-step', { hasText: name }).innerText()).replace(/\s+/g, ' ').replace(' ,', ','),
  };
}

/** Pictures as a camera makes them: large, and each another one. */
async function photos(page, count, first = 1) {
  const buffers = await page.evaluate(async ([n, from]) => Promise.all(Array.from({ length: n }, async (_, i) => {
    const c = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
    const p = c.getContext('2d');
    p.fillStyle = `hsl(${(from + i) * 50} 40% 55%)`; p.fillRect(0, 0, 3000, 2000); p.fillStyle = '#fff'; p.fillRect(900, 600, 1200, 800);
    const blob = await new Promise((r) => { c.toBlob(r, 'image/jpeg'); });
    return [...new Uint8Array(await blob.arrayBuffer())];
  })), [count, first]);
  return buffers.map((b, i) => ({ name: `IMG_${first + i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b) }));
}

/** Writes a name in the box, with a finger or the mouse. */
async function draw({ page, phone, context }) {
  const pad = page.locator('canvas');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  const line = Array.from({ length: 30 }, (_, i) => ({ x: box.x + 40 + i * 7, y: box.y + box.height / 2 + Math.sin(i / 2.2) * 40 }));
  if (phone) {
    const touch = await context.newCDPSession(page);
    const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [line[0]]);
    for (const p of line) await send('touchMove', [p]);
    await send('touchEnd', []);
  } else {
    await page.mouse.move(line[0].x, line[0].y);
    await page.mouse.down();
    for (const p of line) await page.mouse.move(p.x, p.y);
    await page.mouse.up();
  }
}
/** How much of the box is written on. */
const inkOf = (page) => page.locator('canvas').evaluate((c) => {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n += 1;
  return n / (c.width * c.height);
});
async function sign(on) {
  await draw(on);
  await on.press(on.button('Pakai tanda tangan ini'));
  await on.page.locator('.fi-signed').waitFor();
}

/** Text that is too faint for what is behind it (WCAG AA). */
const faint = (page) => page.evaluate(() => {
  const paper = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const colour = (css) => {
    paper.clearRect(0, 0, 1, 1);
    paper.fillStyle = css;
    paper.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paper.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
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
  return [...document.querySelectorAll('.fi-page *, .fi-tasks *, .fi-ask *, .fi-viewer *')].flatMap((e) => {
    if (e.closest('svg, :disabled, .dt-sr-only') || !e.checkVisibility({ opacityProperty: true })) return [];
    const hint = e.matches('input, textarea') && !e.value && e.placeholder;
    const text = hint || [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join('').trim();
    if (!text) return [];
    const style = getComputedStyle(e, hint ? '::placeholder' : null);
    const ground = behind(e);
    const [x, y] = [light(over(colour(style.color), ground)), light(ground)].sort((a, b) => b - a);
    const ratio = (x + 0.05) / (y + 0.05);
    return ratio < (parseFloat(style.fontSize) >= 24 ? 3 : 4.5) - 0.05 ? [`"${text.slice(0, 24)}" ${ratio.toFixed(1)} .${e.className}`] : [];
  });
});
/** What is too small for a thumb, and letters a phone zooms in on. */
const small = (page) => page.evaluate(() => {
  const own = [...document.querySelectorAll('.fi-page, .fi-tasks, .fi-ask, .fi-viewer')].flatMap((p) => [...p.querySelectorAll('button, a, input:not([type=file]), textarea, label:has(input)')]).filter((e) => e.checkVisibility({ opacityProperty: true }) && !e.closest('.neuron-datepicker-dropdown'));
  const name = (e) => `${e.tagName} ${(e.ariaLabel || e.textContent || e.className).trim().slice(0, 30)}`;
  const size = (e) => {
    const { width, height } = e.getBoundingClientRect();
    const more = getComputedStyle(e, '::after');
    // what looks small may have room around it that can be touched as well
    return more.position === 'absolute' && more.content !== 'none' ? [Math.max(width, parseFloat(more.width) || 0), Math.max(height, parseFloat(more.height) || 0)] : [width, height];
  };
  return [
    ...own.filter((e) => !(e.matches('input') && e.closest('label'))).flatMap((e) => { const [w, h] = size(e); return w < 47.5 || h < 47.5 ? [`${name(e)}: ${Math.round(w)}×${Math.round(h)}`] : []; }),
    ...own.filter((e) => e.matches('input:not([type=radio], [type=checkbox]), textarea') && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => `${name(e)}: letters of ${getComputedStyle(e).fontSize}`),
  ];
});
/** What cannot be pressed in the calendar that is open, because something else lies over it or it is out of the window. */
const covered = async (page) => {
  await page.locator('.neuron-datepicker-dropdown').waitFor();
  await pause(300); // it slides in
  return page.evaluate(() => [...document.querySelectorAll('.neuron-datepicker-dropdown button')].filter((b) => {
    const { left, top, width, height } = b.getBoundingClientRect();
    return !b.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  }).map((b) => b.ariaLabel || b.textContent));
};
/** A phone makes its window wider when something sticks out: what counts is the width it has. */
const fits = (page) => page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize().width);
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** A double tap, quicker than any page can take the button away. */
const twice = (target) => target.evaluate((button) => { button.click(); button.click(); });

/** The whole story on one width. */
async function story(width) {
  const phone = width < 768;
  const says = (what) => `${width}px: ${what}`;
  await clear();
  const worker = await device('wawan', width);
  const { page, press, button, main, question, dialog, kept, step, said, hears, arrives, look, sentTo, asked } = worker;
  const checker = await device('cika', width);

  await section(says('the work there is'), async () => {
    const { examples } = await unfinished();
    const examplesOf = ({ id }) => examples.filter((r) => r.inspector?.id === id).length;
    const midnight = new Date();
    midnight.setHours(23, 59, 30, 0);
    const late = await work(DOOR, from(-2 * DAY - HOUR));
    await work(every, midnight.toISOString());
    await work(DOOR, from(DAY + 26 * HOUR));
    await work(DOOR, from(4 * DAY), { opensAt: from(3 * DAY) });
    await work(DOOR, from(400 * DAY));
    await work(DOOR, from(-9 * DAY), { closesAt: from(-8 * DAY) });
    const back = await work(DOOR, from(5 * DAY));
    await sent(back);
    await cika('POST', at(back, 'revise'), { note: 'Engselnya salah hitung', fields: [{ code: 'jumlah', note: 'Ada empat' }] });
    await page.goto(BASE);
    const groups = page.locator('.fi-group h2');
    await groups.first().waitFor();
    const group = (on, title) => on.locator('.fi-group', { has: on.locator('h2', { hasText: title }) });
    /** "Terlambat 1", as it is seen. */
    const titles = (on) => on.locator('.fi-group h2').evaluateAll((all) => all.map((h) => `${h.firstChild.data} ${h.querySelector('.fi-group__count').textContent}`));
    const mine = await titles(page);
    check(says('in groups, the most urgent first, only those with something in them'), same(mine.slice(0, 4), ['Perlu diperbaiki 1', 'Terlambat 1', 'Hari ini 1', `Nanti ${3 + examplesOf(WAWAN)}`]) && !mine.some((t) => /pemeriksaan|petugas/.test(t)), mine);
    const card = group(page, 'Terlambat').locator('.fi-task');
    const text = await card.innerText();
    check(says('a card says what, where, how late it is and its status'), ['Pintu darurat', 'Gedung A', 'Terlambat 2 hari', 'Belum dikerjakan'].every((t) => text.includes(t)) && await card.locator('.neuron-badge svg').count() === 1, text);
    /** A day in another year is said with its year, and one in this year with the day of the week. */
    const otherYear = (ms) => new Date(Date.now() + ms).getFullYear() !== new Date().getFullYear();
    const opens = otherYear(3 * DAY) ? /Mulai \d+ \S+ \d{4} \d\d\.\d\d/ : /Mulai \S+, \d+ \S+ \d\d\.\d\d/;
    check(says('until when is said in words'), /Hari ini 23\.59/.test(await group(page, 'Hari ini').innerText()) && opens.test(await group(page, 'Nanti').innerText()), await group(page, 'Nanti').innerText());
    const later = await group(page, 'Nanti').locator('.fi-task').allInnerTexts();
    check(says('…with how many there are, in words for whoever hears it'), await page.getByRole('region', { name: `Nanti ${3 + examplesOf(WAWAN)} tugas` }).count() === 1);
    check(says('…and the soonest comes first'), later.length === 3 && !later[0].includes('Mulai') && / \d{4} /.test(later[0]) === otherYear(DAY + 26 * HOUR) && later[1].includes('Mulai') && / \d{4} \d\d\.\d\d/.test(later[2]), later);
    check(says('…and what can no longer be done is not there'), !(await page.locator('.fi-tasks').innerText()).includes('Terlambat 9 hari'));
    await look('list');
    await press(card);
    await page.waitForURL(`**${at(late)}`);
    await button('Mulai kerjakan').waitFor();
    await press(button('Kembali'));
    await card.waitFor();
    check(says('the whole card opens the form, and the way back leads to the list'), new URL(page.url()).pathname === '/', page.url());

    await sent(await work(DOOR, from(DAY)));
    await work(DOOR, from(DAY), { inspector: undefined });
    await checker.page.goto(BASE);
    await checker.page.locator('.fi-group').first().waitFor();
    const theirs = await titles(checker.page);
    check(says('who checks and assigns sees what waits for them'), theirs.includes('Menunggu pemeriksaan 1') && theirs.some((t) => /^Belum ada petugas \d+$/.test(t)), theirs);
    check(says('…and whose work it is'), (await group(checker.page, 'Menunggu pemeriksaan').innerText()).includes('Wawan Petugas'));
    await checker.look('list-checker');
    await page.reload();
    await groups.first().waitFor();
    check(says('what was finished lately is at the end'), (await titles(page)).at(-1).startsWith('Terakhir dikerjakan') && (await page.locator('.fi-group').last().innerText()).includes('Menunggu pemeriksaan'), await titles(page));

    await Promise.all(Array.from({ length: 25 }, (_, i) => work(DOOR, from((2 + i) * DAY), { inspector: OKI, site: SITE_C })));
    const total = 25 + examplesOf(OKI);
    const oki = await device('oki', width);
    await oki.page.locator('.fi-clear').waitFor();
    const list = oki.page.locator('.fi-group').first();
    check(says('nothing today: that is said, with what is next'), (await oki.page.locator('.fi-clear').innerText()).includes('Tidak ada tugas untuk hari ini.') && (await titles(oki.page))[0] === `Berikutnya ${total}`, await list.innerText());
    await oki.look('list-empty');
    const cards = list.locator('.fi-task');
    const counts = [await cards.count()];
    for (const [more, wanted] of [[20, 23], [total - 23, total]]) {
      await oki.press(oki.button(`Tampilkan ${more} lagi`));
      await cards.nth(wanted - 1).waitFor();
      counts.push(await cards.count());
    }
    check(says('many are shown a page at a time'), same(counts, [3, 23, total]) && await oki.button(/^Tampilkan/).count() === 0, counts);
    await oki.page.context().close();
  });

  await section(says('before one starts'), async () => {
    await clear();
    const record = await work(every, from(-3 * HOUR), { closesAt: from(30 * HOUR) });
    await worker.to(record);
    await main.waitFor();
    const text = await page.locator('.fi-page').innerText();
    check(says('what, where, until when, what to bring and how much it is'), ['Ruang panel', 'Gedung A', 'Terlambat 3 jam', 'Ditutup', 'Bawa senter dan kunci panel.', '19 pertanyaan dalam 4 bagian', 'Perlu foto dan tanda tangan'].every((t) => text.includes(t)), text);
    check(says('one button, where the thumb is'), same(await page.locator('.fi-bar button').allInnerTexts(), ['Mulai kerjakan']) && (!phone || (await main.boundingBox()).y > 740), (await main.boundingBox()).y);
    await look('start');
    const why = async (who, more, wanted) => {
      const other = await work(DOOR, from(DAY), more);
      await who.to(other);
      await who.page.locator('.fi-reason').waitFor();
      const reason = await who.page.locator('.fi-reason').first().innerText();
      check(says(`not possible: ${wanted}`), reason.includes(wanted) && await who.main.count() === 0, reason);
    };
    await why(worker, { opensAt: from(20 * HOUR) }, 'Bisa dikerjakan mulai');
    await why(worker, { closesAt: from(-HOUR) }, 'Batas waktunya sudah lewat. Ditutup');
    await why(checker, {}, 'Ini tugas Wawan Petugas.');
    await why(checker, { inspector: undefined }, 'Belum ada petugasnya.');
  });

  /** The piece of work that is done from here on. */
  let record;
  /** Whatever happened before: there is a connection again. */
  const part = (name, run) => section(says(name), async () => { await worker.context.setOffline(false); await run(); });
  await section(says('one section after the other'), async () => {
    record = await work(every, from(5 * HOUR));
    await worker.to(record);
    asked.length = 0;
    await twice(main);
    check(says('starting leads to the first section, once'), await arrives('Umum') && sentTo('POST', '/start').length === 1, sentTo('POST', '/start').length);
    check(says('how far it is'), (await page.locator('.fi-side__said').innerText()).includes('0 dari 19 terisi'), await page.locator('.fi-side__said').innerText());
    check(says('the sections with their state, in words too'), same(await Promise.all(['Umum', 'Kondisi ruangan', 'Periksa dan kirim'].map(said)), ['1 Umum, belum lengkap', '2 Kondisi ruangan, belum lengkap', 'Periksa dan kirim']) && await step('Kerusakan').count() === 0, await said('Umum'));
    const [side, form, bar] = [await page.locator('.fi-side').boundingBox(), await page.locator('.fi-form').boundingBox(), await main.boundingBox()];
    if (phone) check(says('the form has the screen to itself, with back and next where the thumb is'), await page.locator('.lab-topbar').isHidden() && bar.y > 740 && (await button('Kembali').boundingBox()).y > 740 && side.height < 125, JSON.stringify([side, bar]));
    else check(says('the sections are a list on the left'), side.x + side.width <= form.x && (await step('Bukti').boundingBox()).y > (await step('Umum').boundingBox()).y, JSON.stringify([side, form]));
    check(says('what is only read is text'), /Sebelum mulai\s+Matikan alarm\./.test(await page.locator('.fi-say').innerText()));
    await press(main);
    await arrives('Kondisi ruangan');
    await press(step('Bukti'));
    check(says('any section with one tap'), await arrives('Bukti'));
    await page.goBack();
    check(says('the back button of the browser goes one section back'), await arrives('Kondisi ruangan'));
    await press(button('Kembali'));
    check(says('…as the button at the bottom does'), await arrives('Umum'));
    await page.goBack();
    await button('Lanjutkan').or(button('Mulai kerjakan')).waitFor();
    check(says('…and before the first is the start'), !page.url().includes('tab='), page.url());
    await press(main);
    await arrives('Umum');
    await press(button('Ke awal form ini'));
    await main.waitFor();
    check(says('the arrow at the top leads out of it'), !page.url().includes('tab='), page.url());
    await press(main);
    await arrives('Umum');
  });

  await part('questions of every kind', async () => {
    const label = async (code) => (await question(code).locator('.neuron-label, .neuron-datepicker-label, .fm-choice__text').first().innerText()).trim();
    check(says('mandatory ones are marked, help is below'), await label('penjaga') === 'Nama penjaga *' && await label('catatan') === 'Catatan' && (await question('panel').innerText()).includes('Tertulis di pintunya.'), await label('penjaga'));
    const panel = page.getByLabel('Kode panel');
    const [over, box] = [await question('panel').locator('.neuron-label').boundingBox(), await panel.boundingBox()];
    check(says('the label is above its answer'), over.y + over.height <= box.y && over.x === box.x, JSON.stringify([over, box]));
    await panel.fill('ab');
    await page.getByLabel('Catatan').focus();
    check(says('what is wrong is said once a question is left, and read out'), (await question('panel').innerText()).includes('Penulisannya tidak sesuai.') && await panel.getAttribute('aria-invalid') === 'true' && await hears(/^Kode panel: Penulisannya/), await question('panel').innerText());
    await panel.fill('AB-123');
    check(says('…until it is right'), !(await question('panel').innerText()).includes('Penulisannya'));
    await page.getByLabel('Nama penjaga').fill('x'.repeat(28));
    check(says('the last characters are counted down'), (await question('penjaga').innerText()).includes('Sisa 2 karakter'));
    await page.getByLabel('Nama penjaga').fill('Pak Darto');
    await press(main);
    await arrives('Kondisi ruangan');
    check(says('a section that is complete has a tick'), await said('Umum') === 'Umum, lengkap' && await step('Umum').locator('.fi-step__sign svg').count() === 1, await said('Umum'));

    const boxes = await question('bersih').locator('.fi-two__option').evaluateAll((all) => all.map((e) => { const { width: w, height: h, top } = e.getBoundingClientRect(); return [Math.round(w), Math.round(h), Math.round(top)]; }));
    check(says('yes and no are two large buttons next to each other'), boxes.length === 2 && boxes.every(([w, h]) => w > 140 && h >= 56) && boxes[0][2] === boxes[1][2], boxes);
    await question('bersih').getByRole('radio', { name: 'Ya' }).focus();
    await page.keyboard.press('ArrowRight');
    await question('sebab').waitFor();
    check(says('…which the arrow keys work on too'), await question('bersih').getByRole('radio', { name: 'Tidak' }).isChecked());
    check(says('a question that comes with an answer is there at once, told, and counted'), await hears(/^Sekarang perlu diisi juga: “Kenapa belum bersih\?”\.$/) && (await page.locator('.fi-side__said p').innerText()).endsWith(' dari 20 terisi'), await page.locator('.fi-side__said p').innerText());
    check(says('…in its place, below the question that brought it'), await page.locator('[data-question=bersih] + [data-question=sebab]').count() === 1);
    await page.getByLabel('Kenapa belum bersih?').fill('Lantai basah');
    check(says('a few options are all in sight'), await question('lampu').getByRole('radio').count() === 3 && await question('lampu').getByRole('combobox').count() === 0);
    await press(question('lampu').getByText('Mati', { exact: true }));
    await step('Kerusakan').waitFor();
    check(says('a whole section comes with an answer'), await hears('Apa yang rusak?'));
    await press(question('lampu').getByText('Baik', { exact: true }));
    await step('Kerusakan').waitFor({ state: 'detached' });
    check(says('…and goes with another, which is told as well'), await hears(/^Tidak perlu diisi lagi/));
    const floors = page.getByRole('combobox', { name: 'Lantai yang diperiksa' });
    await press(floors);
    await floors.fill('11');
    await page.getByRole('option').first().waitFor();
    check(says('many options are searched'), same(await page.getByRole('option').allInnerTexts(), ['Lantai 11']), await page.getByRole('option').allInnerTexts());
    await press(page.getByRole('option', { name: 'Lantai 11' }));
    for (const name of ['Sapu', 'Pel']) await press(question('alat').getByText(name, { exact: true }));
    check(says('several can be ticked, up to the limit'), await question('alat').getByRole('checkbox', { name: 'Ember' }).isDisabled() && await question('alat').getByRole('checkbox', { checked: true }).count() === 2);
    await look('questions');
    await kept.waitFor();

    await press(step('Ukuran'));
    await arrives('Ukuran dan waktu');
    const number = page.getByLabel('Jumlah kursi');
    check(says('a number has number keys, its unit and its limits'), await number.getAttribute('inputmode') === 'numeric' && await page.getByLabel('Suhu', { exact: true }).getAttribute('inputmode') === 'decimal' && /buah/.test(await question('jumlah').innerText()) && (await question('jumlah').innerText()).includes('Isi angka dari 1 sampai 60.'), await question('jumlah').innerText());
    await number.fill('99');
    await number.blur();
    check(says('…outside of them it says so'), (await question('jumlah').innerText()).includes('Isi 60 atau kurang.'), await question('jumlah').innerText());
    await press(main);
    await arrives('Bukti');
    check(says('a section with something wrong has a mark'), await said('Ukuran') === '! Ukuran dan waktu, ada yang belum benar', await said('Ukuran'));
    await press(step('Ukuran'));
    await arrives('Ukuran dan waktu');
    await number.fill('12');
    const cold = page.getByLabel('Suhu', { exact: true });
    await cold.fill('4,5');
    if (phone) await press(button('Plus atau minus: Suhu'));
    else await cold.fill('-4,5');
    await cold.blur();
    check(says('a comma is a comma, and the number may be below zero'), await cold.inputValue() === '-4,5', await cold.inputValue());
    await press(question('servis').locator('button[aria-haspopup]'));
    check(says('no day of a calendar is behind something'), same(await covered(page), []), await covered(page));
    await press(page.locator('.neuron-datepicker-day--today').first());
    await page.getByRole('combobox', { name: 'Jam mulai' }).fill('0730');
    const length = () => page.evaluate(() => document.documentElement.scrollHeight);
    const long = await length();
    await press(question('teknisi').locator('button[aria-haspopup]'));
    check(says('…nor of one at the end of the page'), same(await covered(page), []), await covered(page));
    await press(page.locator('.neuron-datepicker-day--today').first());
    await page.locator('.neuron-datepicker-dropdown').waitFor({ state: 'detached' });
    check(says('…and the page is as long as before when it closes'), await length() === long, `${await length()} px, before ${long}`);
    await page.getByRole('combobox', { name: 'Teknisi datang: jam' }).fill('9');
    await page.getByRole('combobox', { name: 'Teknisi datang: jam' }).blur();
    await press(question('rapi').locator('.fi-star').nth(3));
    check(says('a scale of five has stars, and says how many'), await question('rapi').getByRole('radio', { name: '4 dari 5' }).isChecked() && await question('rapi').locator('.fi-star.is-on').count() === 4 && (await question('rapi').innerText()).includes('4 dari 5'));
    await press(question('bising').locator('.fm-choice__option').nth(7));
    check(says('a longer one has its numbers'), await question('bising').getByRole('radio').count() === 11);
    await look('numbers');
    await pause(1200);
    await kept.waitFor();
    const { answers } = await documentOf(record);
    const today = new Date().toLocaleDateString('sv');
    check(says('the answers are kept as the service wants them'), same([answers.penjaga, answers.panel, answers.bersih, answers.lampu, answers.lantai, answers.alat, answers.jumlah, answers.suhu, answers.servis, answers.mulai, answers.teknisi, answers.rapi, answers.bising], ['Pak Darto', 'AB-123', 'no', 'baik', 'lantai_11', ['sapu', 'pel'], '12', '-4.5', today, '07:30', `${today}T09:00`, '4', '7']), JSON.stringify(answers));
  });

  await part('photos', async () => {
    await press(step('Bukti'));
    await arrives('Bukti');
    const inputs = question('foto').locator('input[type=file]');
    check(says(phone ? 'take one, or choose from the phone' : 'a computer offers to choose'), same(await question('foto').locator('.fi-files__add button').allInnerTexts(), phone ? ['Ambil foto', 'Pilih foto'] : ['Pilih foto']) && (!phone || await inputs.first().getAttribute('capture') === 'environment') && await inputs.last().getAttribute('multiple') !== null);
    const count = question('foto').locator('.fi-files__count');
    check(says('how many are needed is said'), await count.innerText() === '0 foto, minimal 2, maksimal 4', await count.innerText());
    // the second is refused, the third is slow
    let uploads = 0;
    let release;
    await page.route('**/fill/foto/file**', async (route) => {
      uploads += 1;
      if (uploads === 2) return route.fulfill({ status: 413, contentType: 'application/json', body: JSON.stringify({ message: 'too large', problem: 'file-size' }) });
      if (uploads === 3) await new Promise((r) => { release = r; });
      return route.continue();
    });
    asked.length = 0;
    await inputs.last().setInputFiles(await photos(page, 3));
    await page.waitForFunction(() => /Mengirim/.test(document.querySelector('[data-question=foto] .is-sending')?.innerText ?? '') && document.querySelector('.fi-failed'));
    check(says('several at once, each with how far it is'), await question('foto').locator('.fi-thumb:not(.is-sending)').count() === 1 && await question('foto').locator('.is-sending').count() === 1);
    check(says('one that is refused says why, and leaves the others alone'), (await question('foto').locator('.fi-failed').innerText()).includes('File ini terlalu besar.'), await question('foto').locator('.fi-failed').innerText());
    await look('photos');
    // on to another section and back: they are still on their way
    await press(step('Umum'));
    await arrives('Umum');
    await press(step('Periksa dan kirim'));
    await arrives('Periksa dan kirim');
    check(says('what is still on its way keeps it from being sent'), /1 file masih dikirim/.test(await page.locator('.fi-missing').innerText()) && /1 file belum terkirim/.test(await page.locator('.fi-missing').innerText()), await page.locator('.fi-missing').innerText());
    await press(step('Bukti'));
    await arrives('Bukti');
    release();
    const has = (n, code = 'foto') => page.waitForFunction(([c, wanted]) => document.querySelector(`[data-question=${c}] .fi-files__count`).innerText.startsWith(`${wanted} foto`), [code, n]);
    await has(2);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await press(button('Buang: IMG_2.jpg'));
    check(says('…and can be put aside'), await page.locator('.fi-failed').count() === 0);
    const first = sentTo('POST', '/foto/file')[0];
    const size = await page.evaluate(async (bytes) => { const b = await createImageBitmap(new Blob([new Uint8Array(bytes)])); return [b.width, b.height]; }, [...first.postDataBuffer()]);
    check(says('a photo is made smaller before it is sent'), same(size, [1600, 1067]) && first.headers()['content-type'] === 'image/jpeg', size);
    // it arrives, but the answer to it is lost
    await page.route('**/fill/foto/file**', async (route) => { await route.fetch(); await route.abort('connectionreset'); });
    await inputs.last().setInputFiles(await photos(page, 1, 5));
    await page.locator('.fi-failed', { hasText: 'Layanan tidak bisa dihubungi' }).waitFor();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await press(button('Coba lagi: IMG_5.jpg'));
    await has(3);
    check(says('trying again gets it there, and never twice'), await count.innerText() === '3 foto, minimal 2, maksimal 4' && (await documentOf(record)).files.foto.length === 3, await count.innerText());
    await inputs.last().setInputFiles([...await photos(page, 2, 8), { name: 'catatan.txt', mimeType: 'text/plain', buffer: Buffer.from('halo') }]);
    await has(4);
    const notice = await question('foto').locator('.fi-files__notice').innerText();
    check(says('no more than the limit, and no other kind'), /Hanya file JPG, PNG/.test(notice) && /Hanya 1 yang pertama ditambahkan, karena maksimal 4\./.test(notice) && await question('foto').locator('.fi-files__add').count() === 0, notice);
    await press(question('foto').locator('.fi-thumb__open').nth(1));
    const about = page.locator('.fi-viewer__about');
    await about.getByText('2 dari 4').waitFor();
    await page.keyboard.press('ArrowRight');
    await about.getByText('3 dari 4').waitFor();
    await press(button('Foto sebelumnya'));
    await about.getByText('2 dari 4').waitFor();
    check(says('they open large, one after the other'), (await about.innerText()).includes('Wawan Petugas') && (await page.locator('.fi-viewer__shot img').nth(1).boundingBox()).width >= (phone ? 380 : 700));
    await look('photo-large');
    await page.keyboard.press('Escape');
    await press(question('foto').getByRole('button', { name: /^Hapus IMG_1/ }).first());
    check(says('taking one away is asked first'), (await dialog.innerText()).includes('Hapus foto ini?'));
    await press(dialog.getByRole('button', { name: 'Hapus' }));
    await has(3);
    check(says('…and then it is gone from the service too'), (await documentOf(record)).files.foto.length === 3);
    await question('surat').locator('input[type=file]').last().setInputFiles({ name: 'surat.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 surat') });
    await question('surat').getByRole('link', { name: /surat\.pdf/ }).waitFor();
    check(says('other files are links'), (await question('surat').getByRole('link').getAttribute('href')).startsWith('blob:'));

    // an answer that would take photos off the screen
    await press(step('Kondisi'));
    await arrives('Kondisi ruangan');
    await press(question('pintu').getByText('Tidak lulus'));
    await question('engsel').locator('input[type=file]').last().setInputFiles(await photos(page, 2));
    await has(2, 'engsel');
    await press(question('pintu').getByText('Lulus', { exact: true }));
    await dialog.waitFor();
    check(says('an answer that hides photos is asked about'), (await dialog.innerText()).includes('“Foto engsel” tidak ditanyakan lagi, dan 2 foto di dalamnya tidak ikut dikirim.'), await dialog.innerText());
    await look('photo-hide');
    await press(dialog.getByRole('button', { name: 'Tidak jadi' }));
    check(says('…and can be left as it was'), await question('pintu').getByRole('radio', { name: 'Tidak lulus' }).isChecked() && await question('engsel').isVisible());
  });

  await part('the signature', async () => {
    await press(step('Bukti'));
    await arrives('Bukti');
    const pad = page.locator('canvas');
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    if (phone) check(says('the box is as wide as the screen'), Math.round(box.width) === width, box.width);
    check(says('who comes with the keyboard is told what is needed'), await pad.getAttribute('tabindex') === '0' && (await page.locator(`[id="${await pad.getAttribute('aria-describedby')}"]`).innerText()) === 'Tanda tangan di kotak ini dengan jari, pena, atau mouse.');
    const use = button('Pakai tanda tangan ini');
    check(says('nothing drawn is no signature'), await use.isDisabled());
    await draw(worker);
    const ink = await inkOf(page);
    const still = await pad.boundingBox();
    check(says('drawing in it does not move the page'), ink > 0.002 && Math.abs(still.y - box.y) < 1, `${ink}, from ${box.y} to ${still.y}`);
    await look('signature');
    if (phone) {
      await page.setViewportSize({ width: 844, height: 390 });
      await pause(200);
      const turned = await inkOf(page);
      await page.setViewportSize({ width, height: 844 });
      await pause(200);
      check(says('turning the phone keeps the lines'), turned > 0.001 && Math.abs(await inkOf(page) - ink) < ink / 10, `${ink} → ${turned} → ${await inkOf(page)}`);
    }
    await press(step('Umum'));
    await arrives('Umum');
    await press(step('Bukti'));
    await arrives('Bukti');
    check(says('…and so does another section'), await inkOf(page) > 0.001 && await use.isEnabled());
    await press(button('Hapus'));
    check(says('it can be wiped off'), await inkOf(page) === 0 && await use.isDisabled());
    await sign(worker);
    check(says('used, it has the name and the time under it'), /^Wawan Petugas · hari ini \d\d\.\d\d$/.test(await page.locator('.fi-signed figcaption').innerText()), await page.locator('.fi-signed figcaption').innerText());
    check(says('…and is a picture in the service'), (await documentOf(record)).files.ttd?.[0].type === 'image/png');
  });

  await part('kept by itself', async () => {
    await press(step('Umum'));
    await arrives('Umum');
    await kept.waitFor();
    const [guard, notes] = [page.getByLabel('Nama penjaga'), page.getByLabel('Catatan')];
    const saves = () => sentTo('PUT', '/fill').map((r) => r.postDataJSON().answers);
    asked.length = 0;
    await notes.pressSequentially('satu dua', { delay: 60 });
    check(says('nothing is sent while somebody types'), saves().length === 0, JSON.stringify(saves()));
    const typed = Date.now();
    await page.waitForRequest((r) => r.method() === 'PUT');
    check(says('about a second after the last change it goes, and only what changed'), Date.now() - typed < 2500 && same(saves(), [{ catatan: 'satu dua' }]), `${Date.now() - typed} ms ${JSON.stringify(saves())}`);
    await kept.waitFor();
    asked.length = 0;
    await notes.fill('tiga');
    await guard.focus();
    await pause(300);
    check(says('…and at once when the question is left'), same(saves(), [{ catatan: 'tiga' }]), JSON.stringify(saves()));

    // one at a time
    let [now, most] = [0, 0];
    await page.route('**/fill', async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      now += 1;
      most = Math.max(most, now);
      await pause(700);
      now -= 1;
      return route.continue();
    });
    asked.length = 0;
    await notes.fill('empat');
    await guard.focus();
    check(says('it says that it is on its way'), await page.locator('.fi-kept', { hasText: 'Menyimpan…' }).isVisible());
    await guard.fill('Pak Dar');
    await notes.focus();
    await notes.fill('lima');
    await guard.focus();
    await pause(400);
    await kept.waitFor();
    await pause(1000);
    await kept.waitFor();
    check(says('one request at a time, and the last word counts'), most === 1 && same(await documentOf(record).then(({ answers: a }) => [a.catatan, a.penjaga]), ['lima', 'Pak Dar']), `${most} at once, ${JSON.stringify(saves())}`);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // no connection
    await worker.context.setOffline(true);
    await notes.fill('tanpa sinyal');
    await guard.focus();
    await page.locator('.fi-stuck').waitFor();
    check(says('no connection: that is said, and the answers stay'), await page.locator('.fi-stuck').innerText() === 'Tidak ada koneksi, isian Anda tetap di layar ini.' && await notes.inputValue() === 'tanpa sinyal' && (await page.locator('.fi-side [role=status]').innerText()).startsWith('Tidak ada koneksi'), await page.locator('.fi-stuck').innerText());
    await look('offline');
    /** Leaves the form, and thinks better of it. */
    const leaveAndStay = async () => {
      if (phone) {
        await press(button('Ke awal form ini'));
        await button('Lanjutkan').waitFor();
      }
      await press(phone ? button('Kembali') : page.locator('.lab-nav-item').first());
      await dialog.getByText('Buang perubahan?').waitFor();
      await press(dialog.getByRole('button', { name: 'Lanjut mengisi' }));
      if (!phone) return;
      await press(main);
      await page.locator('.fi-side').waitFor();
      await press(step('Umum'));
      await arrives('Umum');
    };
    await leaveAndStay();
    check(says('…and leaving asks first'), await notes.inputValue() === 'tanpa sinyal', await notes.inputValue());
    await worker.context.setOffline(false);
    await kept.waitFor();
    check(says('…until there is one again: it goes by itself'), (await documentOf(record)).answers.catatan === 'tanpa sinyal' && await page.locator('.fi-stuck').count() === 0);

    // a service that is down is tried again and again
    let tries = 0;
    await page.route('**/fill', (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      tries += 1;
      return tries < 3 ? route.fulfill({ status: 503, body: '' }) : route.continue();
    });
    await notes.fill('layanan mati');
    await guard.focus();
    await page.locator('.fi-stuck', { hasText: 'Belum tersimpan, akan dicoba lagi.' }).waitFor();
    await page.locator('.fi-stuck').waitFor({ state: 'detached', timeout: 12_000 });
    check(says('a service that does not answer is asked again until it does'), tries === 3 && (await documentOf(record)).answers.catatan === 'layanan mati', tries);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // an answer the service does not take: it stays here, the others go on without it
    await page.route('**/fill', async (route) => {
      const { answers } = route.request().method() === 'PUT' ? route.request().postDataJSON() : {};
      if (answers?.catatan === 'jauh terlalu panjang') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'x', problem: 'answers', errors: [{ path: 'catatan', code: 'max-length', params: { max: '10' }, message: 'x' }] }) });
      if (answers) await pause(500);
      return route.continue();
    });
    asked.length = 0;
    await guard.fill('Bu Tuti');
    await notes.fill('jauh terlalu panjang');
    await page.getByLabel('Kode panel').fill('CD-456');
    await question('catatan').getByText('10 karakter').waitFor();
    const heard = await page.locator('.fi-work > [role=status]').innerText();
    await page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
    await kept.waitFor();
    const taken = await documentOf(record);
    check(says('an answer that is refused while it is kept: that is said at its question, and the rest is kept without it'), same(saves(), [{ penjaga: 'Bu Tuti' }, { catatan: 'jauh terlalu panjang', panel: 'CD-456' }, { panel: 'CD-456' }]) && same([taken.answers.penjaga, taken.answers.panel, taken.answers.catatan], ['Bu Tuti', 'CD-456', 'layanan mati']) && await notes.inputValue() === 'jauh terlalu panjang' && await said('Umum') === '! Umum, ada yang belum benar' && heard === 'Catatan: Paling banyak 10 karakter.', `${JSON.stringify(saves())} ${await said('Umum')} ${heard}`);
    await look('refused-kept');
    await leaveAndStay();
    check(says('…it is not lost without a word either'), await notes.inputValue() === 'jauh terlalu panjang', await notes.inputValue());
    await notes.fill('pendek');
    await guard.focus();
    await page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
    await kept.waitFor();
    check(says('…and once it is another one, it is kept'), (await documentOf(record)).answers.catatan === 'pendek' && !(await question('catatan').innerText()).includes('10 karakter'), await question('catatan').innerText());
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // a second device
    const theirs = await documentOf(record);
    await wawan('PUT', at(record), { answers: { panel: 'ZZ-999', bersih: 'yes' } }, { match: theirs.round.revision });
    await notes.fill('dari ponsel ini');
    await guard.focus();
    await page.locator('.lab-toast', { hasText: 'Form ini juga diisi di tempat lain.' }).waitFor();
    await kept.waitFor();
    const { answers: both } = await documentOf(record);
    check(says('filled in on a second device: its answers are taken over, with what was just typed on top'), await page.getByLabel('Kode panel').inputValue() === 'ZZ-999' && await notes.inputValue() === 'dari ponsel ini' && same([both.panel, both.bersih, both.catatan], ['ZZ-999', 'yes', 'dari ponsel ini']), JSON.stringify(both));

    // the phone is locked, or the page closed, before the second is over
    await page.evaluate(() => {
      const real = window.fetch;
      window.lasting = [];
      window.fetch = (url, init) => { if (init?.method === 'PUT') window.lasting.push(!!init.keepalive); return real(url, init); };
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.seen ?? 'visible' });
    });
    await notes.fill('ponsel terkunci');
    await page.evaluate(() => { window.seen = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); });
    await pause(600);
    check(says('a locked phone: it goes at once, in a request that outlives the page'), (await documentOf(record)).answers.catatan === 'ponsel terkunci' && same(await page.evaluate(() => window.lasting), [true]), await page.evaluate(() => window.lasting));
    await wawan('PUT', at(record), { answers: { penjaga: 'Bu Rina' } });
    await page.evaluate(() => { window.seen = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Bu Rina'));
    check(says('…and back again it shows what is new'), true);
    await notes.fill('halaman ditutup');
    await page.goto('about:blank');
    await pause(600);
    check(says('a page that is closed takes nothing with it'), (await documentOf(record)).answers.catatan === 'halaman ditutup', (await documentOf(record)).answers.catatan);

    await worker.to(record);
    await button('Lanjutkan').waitFor();
    check(says('coming back, one goes on where something is missing'), (await page.locator('.fi-far').innerText()).includes('dari 20 terisi'), await page.locator('.fi-far').innerText());
    await look('go-on');
    await press(main);
    check(says('…in that section'), await arrives('Bukti'));
  });

  await part('sending it', async () => {
    await press(step('Periksa dan kirim'));
    await arrives('Periksa dan kirim');
    const missing = page.locator('.fi-missing');
    check(says('what is missing is listed'), /1 isian belum lengkap\s+Saya memeriksa semuanya sendiri\s+Ini harus dicentang\./.test(await missing.innerText()), await missing.innerText());
    check(says('all answers are there once more, by section'), same(await page.locator('.fi-answers__section h2').allInnerTexts(), ['Umum', 'Kondisi ruangan', 'Ukuran dan waktu', 'Bukti']) && ['-4,5 °C', 'Lantai 11', '4 dari 5', '07.30'].every((t) => page.locator('.fi-answers').getByText(t).first()), await page.locator('.fi-answers').innerText());
    await look('last-look');
    await press(main);
    check(says('it cannot be sent like that'), await page.waitForFunction(() => document.activeElement.className === 'fi-missing').then(() => true, () => false) && await dialog.count() === 0);
    await press(missing.getByRole('button'));
    await page.waitForFunction(() => document.activeElement?.type === 'checkbox');
    check(says('a link leads to the question itself'), (await question('setuju').innerText()).includes('Ini harus dicentang.'));
    await press(question('setuju').locator('label'));
    await press(main);
    await page.locator('.fi-complete').waitFor();
    check(says('then everything is there'), (await page.locator('.fi-complete').innerText()) === 'Semua sudah terisi.');

    // no connection
    await kept.waitFor();
    asked.length = 0;
    await worker.context.setOffline(true);
    await press(main);
    check(says('it asks once more, because the answers are locked then'), (await dialog.innerText()).includes('isian tidak bisa diubah lagi'), await dialog.innerText());
    await look('ask');
    await press(dialog.getByRole('button', { name: 'Kirim' }));
    await page.locator('.fi-unsent').waitFor();
    check(says('no connection while sending: nothing is lost, and it can be sent again'), /Belum terkirim/.test(await page.locator('.fi-unsent').innerText()) && await main.innerText() === 'Kirim lagi' && await page.locator('.fi-answers').isVisible(), await page.locator('.fi-unsent').innerText());
    await look('unsent');
    await worker.context.setOffline(false);

    // the answer is lost on its way back, although it has been sent
    await page.route('**/submit', async (route) => { await route.fetch(); await route.abort('connectionreset'); });
    await press(main);
    await page.waitForFunction(() => document.querySelector('.fi-bar .neuron-btn--primary')?.disabled === false);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await press(main);
    await page.locator('.fi-banner').waitFor();
    const attempts = sentTo('POST', '/submit');
    const keys = new Set(attempts.map((r) => r.headers()['idempotency-key']));
    const after = await documentOf(record);
    check(says('an answer that got lost: the same attempt again, and it was sent once'), attempts.length === 3 && keys.size === 1 && ![...keys][0].includes('undefined') && after.rounds.length === 1 && after.record.status === 'Pending Review', `${attempts.length} attempts, ${keys.size} keys, ${after.record.status}`);
    check(says('it says that it has arrived, and what is next'), /Terkirim\s+Sekarang menunggu diperiksa\./.test(await page.locator('.fi-banner').innerText()) && !page.url().includes('tab='), await page.locator('.fi-banner').innerText());
    check(says('…and that is where the focus is'), await page.evaluate(() => document.activeElement.className) === 'fi-banner', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
    await look('sent');
    await page.goBack();
    check(says('back does not lead into the form again'), !(new URL(page.url()).searchParams.has('tab')), page.url());

    // a double tap
    const small_ = await work(DOOR, from(DAY));
    await worker.to(small_);
    await press(main);
    await arrives('Pintu');
    await press(question('terbuka').getByText('Lulus', { exact: true }));
    await page.getByLabel('Jumlah engsel').fill('4');
    await press(main);
    await arrives('Penutup');
    await sign(worker);
    await press(main);
    await page.locator('.fi-complete').waitFor();
    await press(main);
    asked.length = 0;
    const go = dialog.getByRole('button', { name: 'Kirim' });
    await twice(go);
    await page.locator('.fi-banner').waitFor();
    check(says('a double tap sends it once'), sentTo('POST', '/submit').length === 1, sentTo('POST', '/submit').length);

    // what the service does not accept is shown at the question
    const refused = await work(DOOR, from(DAY));
    await worker.to(refused);
    await press(main);
    await arrives('Pintu');
    await press(question('terbuka').getByText('Lulus', { exact: true }));
    await page.getByLabel('Jumlah engsel').fill('4');
    await press(main);
    await arrives('Penutup');
    await sign(worker);
    await press(main);
    await page.locator('.fi-complete').waitFor();
    await page.route('**/submit', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'x', problem: 'answers', errors: [{ path: 'jumlah', code: 'max', params: { max: '3' }, message: 'must be at most 3' }] }) }));
    await press(main);
    await press(go);
    await page.waitForFunction(() => document.activeElement?.closest('[data-question=jumlah]'));
    check(says('refused by the service: the question opens, and says why'), (await question('jumlah').innerText()).includes('Isi 3 atau kurang.') && await said('Pintu') === '! Pintu, ada yang belum benar', await question('jumlah').innerText());
    await look('refused');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.getByLabel('Jumlah engsel').fill('3');
    check(says('…until it is answered anew'), !(await question('jumlah').innerText()).includes('Isi 3 atau kurang.'));
    // meanwhile somebody else gets the work: cika, who may do it at this site as well
    await ana('POST', `/inspection/${refused.id}/assign`, { inspector: { id: 'per-check', name: 'Cika Pemeriksa' } });
    await page.getByLabel('Jumlah engsel').blur();
    await page.locator('.fi-form').waitFor({ state: 'detached' });
    check(says('somebody else’s now: it stops, and says so'), (await page.locator('.fi-page').innerText()).includes('Ini bukan tugas Anda lagi.') && await main.count() === 0, await page.locator('.fi-page').innerText());
    await clear();
  });

  /** One that is late, has photos, and will be sent back. */
  let shown;
  await part('the result', async () => {
    shown = await work(every, from(-DAY));
    await wawan('POST', at(shown, 'start'), {});
    for (const n of [1, 2]) await wawan('POST', `${at(shown)}/foto/file?name=IMG_${n}.png`, Buffer.concat([PNG, Buffer.from([n])]), { type: 'image/png' });
    await wawan('POST', `${at(shown)}/ttd/file`, PNG, { type: 'image/png' });
    await checker.to(shown);
    await checker.page.locator('.fi-reason').waitFor();
    check(says('until it is sent, others only see how far it is'), /Ini tugas Wawan Petugas\./.test(await checker.page.locator('.fi-page').innerText()) && await checker.page.locator('.fi-answers').count() === 0, await checker.page.locator('.fi-page').innerText());
    await wawan('POST', at(shown, 'submit'), { answers: { penjaga: 'Pak Darto', bersih: 'yes', pintu: 'pass', lampu: 'baik', lantai: 'lantai_2', alat: ['sapu', 'ember'], jumlah: '1200', mulai: '06:00', rapi: '5', setuju: 'true' } }, { ok: false });
    await wawan('POST', at(shown, 'submit'), { answers: { penjaga: 'Pak Darto', bersih: 'yes', pintu: 'pass', lampu: 'baik', lantai: 'lantai_2', alat: ['sapu', 'ember'], jumlah: '12', mulai: '06:00', rapi: '5', setuju: 'true' } });
    await worker.to(shown);
    const answers = page.locator('.fi-answers');
    await answers.waitFor();
    const text = await answers.innerText();
    check(says('the answers by section, in words'), same(await answers.locator('h2').allInnerTexts(), ['Umum', 'Kondisi ruangan', 'Ukuran dan waktu', 'Bukti']) && /Alat yang ada\s+Sapu\s+Ember/.test(text) && /Jumlah kursi\s+12 buah/.test(text) && /Catatan\s+Tidak diisi/.test(text) && /Pintu bisa dibuka\s+Lulus/.test(text), text);
    check(says('late, by whom and when'), /Terlambat/.test(await page.locator('.fi-facts').innerText()) && /Wawan Petugas/.test(await page.locator('.fi-facts').innerText()) && /Dikirim hari ini \d\d\.\d\d/.test(await page.locator('.fi-facts').innerText()), await page.locator('.fi-facts').innerText());
    check(says('what did not apply is left out'), !text.includes('Apa yang rusak?'));
    await press(button('Tampilkan 3 pertanyaan yang tidak berlaku'));
    check(says('…but can be shown'), /Apa yang rusak\?\s+Tidak berlaku/.test(await answers.innerText()), await answers.innerText());
    check(says('the signature with its name and time'), /^Wawan Petugas · hari ini/.test(await answers.locator('.fi-signed figcaption').innerText()));
    await press(answers.locator('.fi-thumb__open').first());
    await page.locator('.fi-viewer__about', { hasText: '1 dari 2' }).waitFor();
    await press(button('Foto berikutnya'));
    await page.locator('.fi-viewer__about', { hasText: '2 dari 2' }).waitFor();
    check(says('photos to page through'), await button('Foto berikutnya').isDisabled());
    await page.keyboard.press('Escape');
    await look('result');
    await page.emulateMedia({ media: 'print' });
    check(says('on paper there is only the result'), await page.locator('.lab-topbar').isHidden() && await page.locator('.lab-sidebar').isHidden() && await button('Cetak').isHidden() && await answers.isVisible());
    const paper = await page.locator('.fi-page').innerText();
    check(says('…with dates that still hold tomorrow'), !/hari ini|kemarin|besok/i.test(paper) && new RegExp(`Dikirim \\d+ \\S+ ${new Date().getFullYear()}, \\d\\d\\.\\d\\d`).test(paper), paper);
    if (SHOTS && !phone) await page.pdf({ path: path.join(SHOTS, 'result.pdf'), format: 'A4', preferCSSPageSize: true });
    await page.emulateMedia({ media: null });
    await page.route(`${ROOT}${at(shown)}`, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.files.surat = [{ id: 'x', name: 'surat.pdf', type: 'application/pdf', size: 9, url: 'javascript:alert(1)' }];
      return route.fulfill({ response, json });
    });
    await worker.to(shown);
    const file = answers.locator('a', { hasText: 'surat.pdf' });
    check(says('what is no web address is no link'), await file.getAttribute('href') === null, await file.getAttribute('href'));
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  await part('checking it', async () => {
    const waiting = await work(DOOR, from(2 * DAY));
    await sent(waiting);
    const { page: desk, press: hit, button: at_, dialog: ask, question: q, main: go, look: lookAt } = checker;
    await checker.to(shown);
    await at_('Setujui').waitFor();
    check(says('two buttons at the bottom'), same(await desk.locator('.fi-bar button').allInnerTexts(), ['Minta perbaikan', 'Setujui']) && (await go.boundingBox()).y > (phone ? 740 : 780), (await go.boundingBox()).y);
    await lookAt('check');
    await hit(at_('Minta perbaikan'));
    await hit(q('foto').locator('.fi-mark'));
    await desk.getByLabel('Apa yang salah pada “Foto ruangan”?').fill('Terlalu gelap');
    await hit(q('jumlah').locator('.fi-mark'));
    await lookAt('mark');
    await hit(go);
    await hit(ask.getByRole('button', { name: 'Minta perbaikan' }));
    check(says('a note for the whole is needed'), (await ask.innerText()).includes('Tulis apa yang harus diperbaiki.') && checker.sentTo('POST', '/revise').length === 0);
    await ask.getByRole('textbox').fill('Foto dan jumlahnya belum benar');
    await lookAt('note');
    await checker.context.setOffline(true);
    await hit(ask.getByRole('button', { name: 'Minta perbaikan' }));
    const why = desk.locator('.fi-bar__problem');
    await why.waitFor();
    check(says('it did not arrive: that is said above the buttons, and nothing of it is lost'), (await why.innerText()).includes('Layanan tidak bisa dihubungi') && await desk.locator('.fi-mark input:checked').count() === 2 && await desk.getByLabel('Apa yang salah pada “Foto ruangan”?').inputValue() === 'Terlalu gelap');
    await lookAt('undecided');
    await checker.context.setOffline(false);
    await hit(go);
    await hit(ask.getByRole('button', { name: 'Minta perbaikan' }));
    await desk.waitForURL(`**${at(waiting)}`);
    await at_('Setujui').waitFor();
    const { decision } = await documentOf(shown);
    check(says('it goes back with the note and the questions'), same([decision.what, decision.note, decision.fields], ['revise', 'Foto dan jumlahnya belum benar', [{ code: 'foto', note: 'Terlalu gelap' }, { code: 'jumlah' }]]), JSON.stringify(decision));
    check(says('…and the next one that waits is there'), (await desk.locator('.lab-toast').innerText()).includes('Ini yang berikutnya.') && await at_('Setujui').isVisible(), await desk.locator('.lab-toast').innerText());
    // meanwhile somebody else has sent it back, and it has been corrected
    await cika('POST', at(waiting, 'revise'), { note: 'Hitung lagi' });
    await sent(waiting, { terbuka: 'pass', jumlah: '5' });
    await hit(at_('Setujui'));
    await hit(ask.getByRole('button', { name: 'Setujui' }));
    await why.waitFor();
    check(says('an old screen decides about nothing newer: it shows the new answers, and says so'), (await why.innerText()) === 'Isiannya sudah berubah sejak Anda membukanya. Periksa lagi, lalu putuskan.' && /Jumlah engsel\s+5/.test(await desk.locator('.fi-answers').innerText()) && (await documentOf(waiting)).record.status === 'Pending Review', await desk.locator('.fi-page').innerText());
    await lookAt('changed');
    await hit(at_('Setujui'));
    check(says('approving asks once, with the work and the person'), (await ask.innerText()).includes('Pintu darurat, dikerjakan Wawan Petugas.'), await ask.innerText());
    checker.asked.length = 0;
    await twice(ask.getByRole('button', { name: 'Setujui' }));
    await desk.locator('.fi-banner').waitFor();
    check(says('…is done once, and says that nothing else waits'), checker.sentTo('POST', '/approve').length === 1 && /Disetujui: Pintu darurat/.test(await desk.locator('.fi-banner').innerText()) && /Tidak ada lagi yang menunggu/.test(await desk.locator('.fi-banner').innerText()) && (await documentOf(waiting)).record.status === 'Completed', await desk.locator('.fi-banner').innerText());
    const own = await work(DOOR, from(DAY), { inspector: { id: 'per-check', name: 'Cika Pemeriksa' } });
    await cika('POST', at(own, 'start'), {});
    await cika('POST', `${at(own)}/ttd/file`, PNG, { type: 'image/png' });
    await cika('POST', at(own, 'submit'), { answers: { terbuka: 'pass', jumlah: '2' } });
    await checker.to(own);
    await desk.locator('.fi-answers').waitFor();
    check(says('nobody checks their own work'), await desk.locator('.fi-bar').count() === 0);
  });

  await part('correcting it', async () => {
    await worker.to(shown);
    await button('Perbaiki').waitFor();
    const text = await page.locator('.fi-decision').innerText();
    check(says('who sent it back, why, and which questions'), ['Dikembalikan oleh Cika Pemeriksa', 'Foto dan jumlahnya belum benar', 'Foto ruangan', 'Terlalu gelap', 'Jumlah kursi'].every((t) => text.includes(t)), text);
    await look('repair');
    await press(main);
    check(says('it opens where something was marked'), await arrives('Ukuran dan waktu') && (await question('jumlah').innerText()).includes('Ini perlu diperbaiki.') && await said('Bukti') === 'Bukti, perlu diperbaiki', await said('Bukti'));
    check(says('the answers are there, the signature is not'), await page.getByLabel('Jumlah kursi').inputValue() === '12' && await page.locator('.fi-step', { hasText: 'Umum' }).isVisible());
    await press(step('Bukti'));
    await arrives('Bukti');
    check(says('…with what was said at the question'), (await question('foto').innerText()).includes('Perlu diperbaiki: Terlalu gelap') && await question('foto').locator('.fi-thumb').count() === 2 && await page.locator('canvas').isVisible());
    await sign(worker);
    await press(step('Periksa dan kirim'));
    await page.locator('.fi-complete').waitFor();
    await press(main);
    await press(dialog.getByRole('button', { name: 'Kirim' }));
    const note = page.getByLabel('Apa yang sudah diperbaiki?');
    await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA');
    check(says('nothing has changed: then it has to be said why'), (await page.locator('.fi-last').innerText()).includes('Belum ada yang berubah sejak dikembalikan.'));
    await look('unchanged');
    await note.fill('Fotonya memang gelap, lampunya mati');
    await press(main);
    await press(dialog.getByRole('button', { name: 'Kirim' }));
    await page.locator('.fi-banner').waitFor();
    const { round } = await documentOf(shown);
    check(says('the note goes along'), round.number === 2 && round.note === 'Fotonya memang gelap, lampunya mati', JSON.stringify(round));
    // whoever asked for it sees what that was, next to what became of it
    const { page: desk, press: hit, button: at_, question: q } = checker;
    await checker.to(shown);
    const before = desk.locator('.fi-decision');
    await before.waitFor();
    const request = await before.innerText();
    check(says('in the second round the checker sees what they asked for in the first'), ['Diminta Cika Pemeriksa di putaran 1', 'Foto dan jumlahnya belum benar', 'Foto ruangan', 'Terlalu gelap', 'Jumlah kursi'].every((t) => request.includes(t)), request);
    check(says('…and at each question it was about'), (await q('foto').innerText()).includes('Diminta diperbaiki di putaran 1: Terlalu gelap') && (await q('jumlah').innerText()).includes('Diminta diperbaiki di putaran 1') && !(await q('penjaga').innerText()).includes('putaran 1'), await q('foto').innerText());
    await checker.look('second-round');
    await hit(at_('Minta perbaikan'));
    check(says('…also while marking what is wrong now'), await q('foto').locator('.fi-mark').isVisible() && (await q('foto').innerText()).includes('putaran 1: Terlalu gelap'));
    await cika('POST', at(shown, 'approve'), {});
    await checker.to(shown);
    const rounds = checker.page.locator('.fi-rounds');
    await rounds.waitFor();
    check(says('all rounds with what was said about them'), /Putaran 2[\s\S]+Selesai[\s\S]+Putaran 1[\s\S]+Perlu diperbaiki/.test(await rounds.innerText()) && (await checker.page.locator('.fi-page').innerText()).includes('Catatan Wawan Petugas'), await rounds.innerText());
    await checker.press(rounds.getByRole('button', { name: /Putaran 1/ }));
    await checker.page.locator('.fi-rounds button[aria-current]', { hasText: 'Putaran 1' }).waitFor();
    await checker.page.waitForFunction(() => document.querySelector('.fi-answers') && !document.querySelector('.fi-page').innerText.includes('Catatan Wawan Petugas'));
    check(says('…each with its own answers'), (await checker.page.locator('.fi-answers').innerText()).includes('12 buah') && (await checker.page.locator('.fi-facts').innerText()).includes('Putaran 1 dari 2'));
    await checker.look('rounds');
    /** Where the answers and the facts lie, the rounds too. */
    const places = () => desk.evaluate(() => Object.fromEntries(['answers', 'facts', 'rounds'].map((k) => [k, document.querySelector(`.fi-${k}`).getBoundingClientRect().toJSON()])));
    const below = ({ answers, facts, rounds: r }) => facts.bottom < answers.top && answers.bottom < r.top;
    if (width < 1200) check(says('the result is one column: the facts, the answers, the rounds'), below(await places()), JSON.stringify(await places()));
    else {
      const wide = await places();
      check(says('on a wide screen the facts and the rounds are beside the answers'), wide.facts.left > wide.answers.right && wide.facts.top === wide.answers.top && wide.rounds.left === wide.facts.left && wide.answers.width > 1.5 * wide.facts.width, JSON.stringify(wide));
      await desk.setViewportSize({ width, height: 600 });
      await desk.evaluate(() => window.scrollTo(0, 400));
      const scrolled = await places();
      check(says('…and stay in sight'), scrolled.answers.top < 0 && scrolled.facts.top >= 60, JSON.stringify(scrolled));
      await desk.setViewportSize({ width: 1100, height: 900 });
      await desk.waitForFunction(() => document.querySelector('.fi-result__main .fi-rounds'));
      check(says('…below 1200 px they are one column'), below(await places()), JSON.stringify(await places()));
      await desk.setViewportSize({ width, height: 900 });
    }
  });

  await part('a form that is not kept half done', async () => {
    const once = await work(atOnce, from(DAY));
    await worker.to(once);
    await main.waitFor();
    check(says('says so before one starts'), (await page.locator('.fi-page').innerText()).includes('Isian tidak disimpan sebelum dikirim.'));
    asked.length = 0;
    await press(main);
    await arrives('Cek');
    check(says('begins with the answers its author gave'), await page.getByLabel('Alat pemadam').inputValue() === '2');
    await press(question('baik').getByText('Ya', { exact: true }));
    await pause(1500);
    check(says('nothing is sent along the way, and that is told'), sentTo('PUT', '/fill').length === 0 && (await page.locator('.fi-kept').innerText()) === 'Tersimpan setelah dikirim', await page.locator('.fi-kept').innerText());
    await page.goBack();
    await main.waitFor();
    await press(button('Kembali'));
    await dialog.getByText('Buang perubahan?').waitFor();
    check(says('leaving asks first'), true);
    await press(dialog.getByRole('button', { name: 'Lanjut mengisi' }));
    await press(main);
    await page.locator('.fi-complete').waitFor();
    await press(main);
    await press(dialog.getByRole('button', { name: 'Kirim' }));
    await page.locator('.fi-banner').waitFor();
    check(says('sent in one go, and done'), (await documentOf(once)).record.status === 'Completed' && (await page.locator('.fi-banner').innerText()).includes('Tugas ini sudah selesai.'), await page.locator('.fi-banner').innerText());
    await press(button('Ke daftar tugas'));
    await page.locator('.fi-tasks').waitFor();
    check(says('…and on to the next one'), new URL(page.url()).pathname === '/');
  });

  await part('for everybody', async () => {
    const all = await work(every, from(DAY));
    await wawan('POST', at(all, 'start'), {});
    await wawan('PUT', at(all), { answers: { bersih: 'no', pintu: 'fail', lampu: 'mati', jumlah: '99', bising: '3', rapi: '2' } });
    await worker.to(all, 'fill?tab=umum');
    await press(step('Ukuran'));
    await arrives('Ukuran dan waktu');
    check(says('who follows a mark sees at once what is wrong'), (await question('jumlah').innerText()).includes('Isi 60 atau kurang.'), await question('jumlah').innerText());
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { for (const key of Object.keys(localStorage)) if (key.endsWith(':theme')) localStorage.setItem(key, t); }, theme);
      for (const [name, tab] of [['start', ''], ['missing', '*'], ['umum', 'umum'], ['ruang', 'ruang'], ['ukuran', 'ukuran'], ['bukti', 'bukti']]) {
        await worker.to(all, `fill${tab && `?tab=${encodeURIComponent(tab)}`}`);
        await page.locator('.fi-page:not([aria-busy])').waitFor();
        if (tab === '*') await page.locator('.fi-missing').waitFor();
        await look(`${theme}-${name}`);
      }
      await worker.to(shown);
      await page.locator('.fi-answers').waitFor();
      await look(`${theme}-result`);
    }
    if (phone) {
      await page.setViewportSize({ width: 320, height: 640 });
      for (const tab of ['', '*', 'umum', 'ruang', 'ukuran', 'bukti']) {
        await worker.to(all, `fill${tab && `?tab=${encodeURIComponent(tab)}`}`);
        await page.locator('.fi-page:not([aria-busy])').waitFor();
        await look(`narrow-${tab === '*' ? 'last' : tab || 'start'}`);
      }
      await page.setViewportSize({ width, height: 844 });
      const waiting = await work(DOOR, from(DAY));
      await sent(waiting);
      await checker.page.setViewportSize({ width: 320, height: 640 });
      await checker.to(waiting);
      await checker.button('Minta perbaikan').waitFor();
      await checker.look('narrow-check');
      await checker.press(checker.button('Minta perbaikan'));
      await checker.press(checker.question('jumlah').locator('.fi-mark'));
      await checker.look('narrow-mark');
      await checker.page.setViewportSize({ width, height: 844 });
    }
    check(says('wherever it was looked at, in light and dark: large enough to touch, dark enough to read, not wider than the screen'), unfit.size === 0, [...unfit].join(' | '));
    unfit.clear();
    const outline = await page.evaluate(() => [...document.querySelectorAll('h1, h2, h3')].filter((h) => h.checkVisibility()).map((h) => h.tagName));
    check(says('one heading for the page, and one for each part'), outline.filter((h) => h === 'H1').length === 1 && outline.includes('H2'), outline.join(' '));
  });

  await clear();
  await page.context().close();
  await checker.page.context().close();
}

const only = process.argv.includes('--width') && Number(process.argv[process.argv.indexOf('--width') + 1]);
for (const width of [390, 1440]) if (!only || only === width) await story(width);
await finish();
