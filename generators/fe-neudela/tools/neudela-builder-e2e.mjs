#!/usr/bin/env node
/**
 * E2E of the screen on which a form is put together, tried and published (src/builder), with the mouse, the keyboard
 * and a finger.
 *
 *   node fe-neudela/tools/neudela-builder-e2e.mjs <base url> [--shots <dir>]
 *
 * <base url> = the app of be-go/internal/domain/testdata/inspection.domain.yaml: `npm run dev:mock`, or in front of the
 * generated Go service with its examples (SEED_PASSWORD=trial-password). What the test makes stays there.
 *
 *   1. What the changes of a form do to its codes, its conditions, and to one that arrives broken (src/builder/definition.ts).
 *   2. The form of BRD 12.7 (specs/be/operational-checklist.domain.yaml, ver-toilet-a-1) from an empty draft: built,
 *      tried and published, and what the service then has is the example apart from its codes.
 *   3. Moving, removing, undoing, options, conditions, what keeps a form from being published.
 *   4. Keeping: one request at a time, only what changed; no connection; an answer that gets lost; somebody else.
 *   5. A form that arrives broken, one that can only be looked at, a refusal to publish, a tablet, a phone.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';
import { SPECS } from '../../shared/paths.mjs';
import { BASE, TAG, check, finish, newVisitor, section } from './e2eKit.mjs';
import { runtime } from './runtime.mjs';

const ROOT = `${BASE}/tmf-api/siteInspection/v1`;
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const same = isDeepStrictEqual;
const is = (label, got, wanted) => check(label, same(got, wanted), `got ${JSON.stringify(got)}, expected ${JSON.stringify(wanted)}`);

// ── 1. the form itself, without a screen ──

const D = await runtime('builder/definition.ts');
const { checkDefinition } = await runtime('fill/engine.ts');
const LISTS = { sections: 'section', fields: 'field', options: 'option', files: 'fileType', rules: 'rule', conditions: 'condition' };
const field = (code, sectionCode, type = 'short_text', more = {}) => ({ code, sectionCode, type, label: code, ...more });
const form = (more = {}) => ({ sections: [{ code: 'a', name: 'A' }, { code: 'b', name: 'B' }], fields: [], options: [], files: [], rules: [], conditions: [], ...more });
/** A decides about B, C and the second section. */
const chain = form({
  fields: [field('one', 'a', 'yes_no'), field('two', 'a'), field('pick', 'a', 'radio_button'), field('three', 'b')],
  options: [{ fieldCode: 'pick', value: 'x', label: 'X' }, { fieldCode: 'pick', value: 'y', label: 'Y' }, { fieldCode: 'pick', value: 'z', label: 'Z' }],
  rules: [{ code: 'r1', action: 'show', targetFieldCode: 'two' }, { code: 'r2', action: 'hide', targetSectionCode: 'b', conjunction: 'or' }],
  conditions: [
    { ruleCode: 'r1', triggerFieldCode: 'one', operator: 'equals', value: 'no' },
    { ruleCode: 'r2', triggerFieldCode: 'one', operator: 'equals', value: 'yes' },
    { ruleCode: 'r2', triggerFieldCode: 'pick', operator: 'equals', value: 'x' },
  ],
});

await section('codes', async () => {
  let d = form();
  const at = { section: 'a', index: 0 };
  const add = (label, type = 'short_text') => { const made = D.addField(d, type, { ...at, index: d.fields.length }); d = D.withField(made.definition, made.spot.code, { label }); return made.spot.code; };
  const [first, second, long] = [add('Apakah toilet sudah bersih?'), add('Apakah  Toilet sudah bersih'), add('Café: suhu di dalam ruang penyimpanan bahan makanan beku (°C)')];
  const made = new Map();
  const codes = D.codesFor(d, made);
  is('a code is made of the words', codes.get(first), 'apakah_toilet_sudah_bersih');
  is('…another one of the same words is told apart', codes.get(second), 'apakah_toilet_sudah_bersih_2');
  check('…and it is short, of whole words and without accents', codes.get(long) === 'cafe_suhu_di_dalam_ruang_penyimpanan_bahan', codes.get(long));
  made.set(first, codes.get(first));
  d = D.withField(d, first, { label: 'Sudah bersih?' });
  is('once made it stays, whatever the words', D.written(d, made).fields.find((f) => f.label === 'Sudah bersih?').code, 'apakah_toilet_sudah_bersih');
  const list = D.addField(form(), 'single_select', at);
  const [one, two] = list.definition.options;
  let choice = D.withOptions(D.withField(list.definition, list.spot.code, { label: 'Warna', defaultValue: two.value }), list.spot.code, [{ ...one, label: 'Merah' }, { ...two, label: 'Biru' }]);
  choice = D.addField(choice, 'short_text', { section: 'a', index: 1 });
  const target = choice.spot;
  choice = D.addRule(choice.definition, target, 'show');
  const sent = D.written(choice);
  is('what refers to a question or an option has its code', [sent.options.map((o) => `${o.fieldCode}.${o.value}`), sent.fields[0].defaultValue, sent.conditions[0]], [['warna.merah', 'warna.biru'], 'biru', { ruleCode: 'r1', triggerFieldCode: 'warna', operator: 'equals', value: 'merah' }]);
  check('nothing that is sent is empty: a question without words has a sign for it', sent.fields.every((f) => f.label && f.code) && sent.fields[1].label === '…', JSON.stringify(sent.fields[1]));
  is('…which is no word when it comes back', D.read({ section: [{ code: 'a', name: '…' }], field: sent.fields.map((f) => ({ ...f })) }, LISTS).fields[1].label, '');
  const saved = (n) => D.read({ section: [{ id: `s${n}`, href: `/s${n}`, code: 'a', name: 'A' }], field: [{ id: `f${n}`, href: `/f${n}`, code: 'one', sectionCode: 'a', type: 'date', label: 'One' }] }, LISTS);
  is('the ids an entry has at every save are no part of it', [D.changes(D.written(saved(1)), D.written(saved(2)), LISTS), D.duplicate(saved(1), { kind: 'field', code: 'one' }, (n) => n).definition.fields.map((f) => f.id)], [null, [undefined, undefined]]);
  is('an empty line at the end of the options is none', D.written(D.withOptions(chain, 'pick', [...D.optionsOf(chain, 'pick'), D.newOption('pick')])).options.length, 3);
});

await section('moving and removing', async () => {
  const lost = (d) => D.loose(d).map((c) => `${c.ruleCode} ${c.triggerFieldCode}`);
  is('a form in order has no loose condition', lost(chain), []);
  is('removing a question leaves the conditions about its answer loose', lost(D.remove(chain, { kind: 'field', code: 'one' })), ['r1 one', 'r2 one']);
  const after = D.without(D.remove(chain, { kind: 'field', code: 'one' }), D.loose(D.remove(chain, { kind: 'field', code: 'one' })));
  is('…without them its rule goes, and one that has another condition stays', [after.rules, after.conditions.length], [[{ code: 'r2', action: 'hide', targetSectionCode: 'b', conjunction: undefined }], 1]);
  is('its own rules go with a question', D.remove(chain, { kind: 'field', code: 'two' }).rules.map((r) => r.code), ['r2']);
  is('a section takes everything in it along', Object.values(D.remove(chain, { kind: 'section', code: 'a' })).map((l) => l.length), [1, 1, 0, 0, 1, 2]);
  is('a question under what it decides about', lost(D.moveField(chain, 'one', { section: 'a', index: 1 })), ['r1 one']);
  is('…or in the section it decides about', lost(D.moveField(chain, 'pick', { section: 'b', index: 0 })), ['r2 pick']);
  is('a section before the one it depends on', lost(D.moveSection(chain, 'b', 0)), ['r2 one', 'r2 pick']);
  is('an option that is gone', lost(D.withOptions(chain, 'pick', D.optionsOf(chain, 'pick').slice(1))), ['r2 pick']);
  is('one step goes over the end of a section', [D.further(chain, 'pick', 1), D.further(chain, 'three', -1), D.further(chain, 'one', -1), D.further(chain, 'three', 1)], [{ section: 'b', index: 0 }, { section: 'a', index: 3 }, null, null]);
  const copy = D.duplicate(chain, { kind: 'section', code: 'a' }, (n) => `${n} 2`);
  const own = D.written(copy.definition);
  is('a copied section asks for its own answers', own.conditions.at(-1), { ruleCode: 'r3', triggerFieldCode: own.fields.filter((f) => f.sectionCode === 'a_2')[0].code, operator: 'equals', value: 'no' });
  is('…and is as right as the first', [checkDefinition(chain).length, checkDefinition(own).filter((p) => p.path.startsWith('rule.') || p.code === 'VP-00')], [0, []]);
});

/** Questions of a section that is gone, a condition about one that is gone, a code that is there twice: what tables full of codes lead to. */
const BROKEN = {
  section: [{ code: 'periksa', name: 'Pemeriksaan' }],
  field: [
    { code: 'bersih', sectionCode: 'periksa', type: 'yes_no', label: 'Sudah bersih?', required: true },
    { code: 'alasan', sectionCode: 'periksa', type: 'long_text', label: 'Alasannya' },
    { code: 'tisu', sectionCode: 'perlengkapan', type: 'number', label: 'Sisa tisu' },
    { code: 'sabun', sectionCode: 'perlengkapan', type: 'number', label: 'Sisa sabun' },
    { code: 'bersih', sectionCode: 'periksa', type: 'yes_no', label: 'Lantai kering?' },
  ],
  option: [{ fieldCode: 'warna', value: 'merah', label: 'Merah' }],
  rule: [{ code: 'r1', action: 'show', targetFieldCode: 'alasan' }, { code: 'r2', action: 'show', targetFieldCode: 'catatan' }, { code: 'r3', action: 'require', targetFieldCode: 'alasan' }],
  condition: [
    { ruleCode: 'r1', triggerFieldCode: 'bersih', operator: 'equals', value: 'no' },
    { ruleCode: 'r2', triggerFieldCode: 'bersih', operator: 'equals', value: 'no' },
    { ruleCode: 'r3', triggerFieldCode: 'cuaca', operator: 'filled' },
  ],
};
await section('a broken form', async () => {
  const d = D.read(BROKEN, LISTS);
  const faults = D.faultsOf(d);
  is('what is wrong is found', [faults.lost.map((f) => f.label), faults.rules.map((r) => r.code), faults.twins], [['Sisa tisu', 'Sisa sabun'], ['r2', 'r3'], ['Lantai kering?']]);
  is('a form in order has nothing to repair', D.faultsOf(chain), null);
  const whole = D.written(D.repaired(d, 'Tanpa bagian'));
  is('lost questions get a section', [whole.sections.map((s) => s.name), whole.fields.map((f) => `${f.sectionCode}: ${f.label}`)], [['Pemeriksaan', 'Tanpa bagian'], ['periksa: Sudah bersih?', 'periksa: Alasannya', 'periksa: Lantai kering?', 'tanpa_bagian: Sisa tisu', 'tanpa_bagian: Sisa sabun']]);
  is('…rules about what is gone go, the others stay', [whole.rules.map((r) => r.code), whole.conditions.length, whole.options], [['r1'], 1, []]);
  is('…and then it can be published', checkDefinition(whole), []);
});

// ── the service ──

/** Signs in, and says what one can ask the service then. */
async function person(login) {
  const answer = await fetch(`${ROOT}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: 'trial-password' }) });
  if (!answer.ok) throw new Error(`cannot sign in as ${login}: ${answer.status}`);
  const cookie = answer.headers.get('set-cookie').split(';')[0];
  const ask = async (method, address, body, headers = {}) => {
    const r = await fetch(`${ROOT}${address}`, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: body && JSON.stringify(body) });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${address}: ${r.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  return { ask, session: { cookies: [{ name: 'session', value: cookie.split('=')[1], url: BASE }] } };
}
const ana = await person('ana');
const cika = await person('cika');

let drafts = 0;
/** A sheet of its own for each, so that nothing here gets in the way of anything else. */
async function draft(more = {}) {
  drafts += 1;
  const sheet = await ana.ask('POST', '/sheet', { name: `${TAG} Lembar ${drafts}` });
  return ana.ask('POST', '/sheetVersion', { name: `${TAG} Form ${drafts}`, reviewMode: 'once', draftAllowed: true, sheet: { id: sheet.id }, topic: { id: 'top-clean' }, ...more });
}
/** The record; what is in its lists without the ids that the service gives it at every save. */
async function stored(id) {
  const record = await ana.ask('GET', `/sheetVersion/${id}`);
  const lists = Object.values(LISTS).map((name) => [name, record[name].map(({ id: _id, href: _href, ...entry }) => entry)]);
  return { ...record, ...Object.fromEntries(lists) };
}
/** The definition of a record, with the codes replaced by where things are: two forms are the same whatever their codes. */
function nameless(record, lists = LISTS) {
  const d = Object.fromEntries(Object.entries(lists).map(([k, name]) => [k, record[name] ?? []]));
  const sections = new Map(d.sections.map((s, i) => [s.code, `section ${i + 1}`]));
  const fields = new Map(d.fields.map((f, i) => [f.code, `question ${i + 1}`]));
  const rules = new Map(d.rules.map((r, i) => [r.code, `rule ${i + 1}`]));
  const options = new Map(d.options.map((o) => [`${o.fieldCode} ${o.value}`, `option ${d.options.filter((x) => x.fieldCode === o.fieldCode).indexOf(o) + 1}`]));
  return {
    sections: d.sections.map((s) => ({ ...s, code: sections.get(s.code) })),
    fields: d.fields.map((f) => ({ ...f, code: fields.get(f.code), sectionCode: sections.get(f.sectionCode) })),
    options: d.options.map((o) => ({ ...o, fieldCode: fields.get(o.fieldCode), value: options.get(`${o.fieldCode} ${o.value}`) })),
    files: d.files.map((x) => ({ ...x, fieldCode: fields.get(x.fieldCode) })),
    rules: d.rules.map((r) => ({ ...r, code: rules.get(r.code), ...(r.targetFieldCode ? { targetFieldCode: fields.get(r.targetFieldCode) } : { targetSectionCode: sections.get(r.targetSectionCode) }) })),
    conditions: d.conditions.map((c) => ({ ...c, ruleCode: rules.get(c.ruleCode), triggerFieldCode: fields.get(c.triggerFieldCode), ...(options.has(`${c.triggerFieldCode} ${c.value}`) ? { value: options.get(`${c.triggerFieldCode} ${c.value}`) } : {}) })),
  };
}

// ── the screen ──

const NARROW = { 390: { width: 390, height: 844 }, 768: { width: 768, height: 1024 }, 900: { width: 900, height: 1100 }, 1024: { width: 1024, height: 768 }, 1440: { width: 1440, height: 900 } };
/** Somebody at this screen, in a window of this width. */
async function desk(width = 1440, who = ana, more = {}) {
  const touch = width < 1440;
  const page = await newVisitor({ viewport: NARROW[width], hasTouch: touch, isMobile: width < 500, storageState: { cookies: [], origins: [] }, locale: 'id-ID', permissions: ['clipboard-read', 'clipboard-write'], ...more });
  await page.context().addCookies(who.session.cookies);
  const sent = [];
  page.on('request', (r) => { if (r.url().includes('/tmf-api/') && r.method() !== 'GET') sent.push({ method: r.method(), address: new URL(r.url()).pathname.split('/v1')[1], match: r.headers()['if-match'], body: r.postDataJSON(), at: Date.now() }); });
  const canvas = page.locator('[data-pane="canvas"]');
  const outline = page.locator('[data-pane="outline"]');
  const settings = page.locator('[data-pane="settings"]');
  const dialog = page.getByRole('dialog').last();
  const button = (name, within = page) => within.getByRole('button', { name, exact: true });
  const card = (label, pane = canvas) => pane.locator('[data-spot]').filter({ has: page.locator('[data-part="main"]').filter({ hasText: label }).or(page.locator(`[data-part="main"][aria-label^="${label}"]`)) }).last();
  const main = (label, pane = canvas) => card(label, pane).locator('[data-part="main"]');
  const kinds = (kind) => dialog.getByRole('button').filter({ has: page.locator('strong').getByText(kind, { exact: true }) });
  const type = (text) => page.keyboard.type(text);
  const press = (key) => page.keyboard.press(key);
  const self = {
    page, sent, canvas, outline, settings, dialog, button, card, main, kinds, type, press,
    go: async (id) => { await page.goto(`${BASE}/sheet-version/${id}/build`); await canvas.waitFor(); },
    /** Everything is with the service. */
    saved: async () => { await page.locator('.bd-sign').getByText(/^Tersimpan \d\d\.\d\d$/).waitFor(); },
    /** Chooses with the keyboard: the field, the first letters, Enter. */
    choose: async (name, letters, within = settings) => { await within.getByRole('combobox', { name, exact: true }).last().focus(); await type(letters); await press('Enter'); },
    /** A question of this kind at the end of a section. */
    add: async (kind, where) => { await button(where ? `Tambah pertanyaan di ${where}` : 'Tambah pertanyaan', where ? canvas : outline).click(); await kinds(kind).click(); await dialog.waitFor({ state: 'detached' }); },
    /** What the settings are of. */
    chosen: () => outline.locator('.is-picked .bd-row__name').evaluate((n) => n.firstChild.textContent),
    /** The questions and sections from top to bottom, as the outline has them. */
    order: async () => (await outline.locator('.bd-row__name').evaluateAll((all) => all.map((n) => n.firstChild.textContent))),
    focused: () => page.evaluate(() => { const e = document.activeElement; return { part: e.dataset.part ?? e.dataset.setting ?? e.tagName, pane: e.closest('[data-pane]')?.dataset.pane, on: e.closest('[data-spot]')?.dataset.spot ?? '', name: e.getAttribute('aria-label') ?? e.textContent.slice(0, 40) }; }),
    said: () => page.locator('.bd-page > [role="status"]').innerText().then((t) => t.trim()),
    shot: async (name) => { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), animations: 'disabled' }); } },
    /** Drags by a grip to the upper or lower edge of something else. */
    drag: async (from, to, edge = 'below') => {
      await from.scrollIntoViewIfNeeded();
      const [a, b] = [await from.boundingBox(), await to.boundingBox()];
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 10, { steps: 2 });
      await page.mouse.move(a.x + a.width / 2, edge === 'below' ? b.y + b.height - 3 : b.y + 3, { steps: 8 });
      await page.mouse.up();
    },
    close: () => page.context().close(),
  };
  return self;
}

// ── 2. the form of the BRD ──

await section('the form of BRD 12.7', async () => {
  const domain = yaml.load(fs.readFileSync(path.join(SPECS, 'be', 'operational-checklist.domain.yaml'), 'utf8'), { schema: yaml.CORE_SCHEMA });
  const example = domain.resources.find((r) => r.name === 'TemplateVersion').examples.find((e) => e.id === 'ver-toilet-a-1');
  const { id } = await draft({ topic: undefined });
  const it = await desk();
  const { page, canvas, outline, settings, dialog, button, type, press, choose, add } = it;
  const mandatory = async () => { await settings.getByRole('switch', { name: 'Wajib diisi' }).focus(); await press('Space'); };
  await it.go(id);
  check('an empty form says how to begin', await canvas.getByRole('heading', { name: 'Form ini masih kosong' }).isVisible());
  await it.shot('empty');

  await button('Tambah bagian', canvas).click();
  is('a new section: its name is typed at once', (await it.focused()).part, 'name');
  await type('Persiapan');
  await button('Tambah pertanyaan di Persiapan').click();
  is('the kinds are in words, and the keyboard is on the first', [(await it.focused()).name.startsWith('Ya atau tidak'), await dialog.getByRole('heading', { level: 3 }).allInnerTexts()], [true, ['Pilihan', 'Teks', 'Angka', 'Tanggal dan jam', 'Bukti', 'Keterangan']]);
  await it.shot('kinds');
  await it.kinds('Petunjuk').click();
  await type('Alat dan bahan yang disiapkan');
  await press('Tab');
  await type('Sapu, pel, cairan pembersih, dan tisu.');

  await button('Tambah bagian', outline).click();
  await type('Pemeriksaan');
  await button('Tambah pertanyaan di Pemeriksaan').click();
  await press('Enter'); // the first kind
  await dialog.waitFor({ state: 'detached' });
  is('a new question: its words are typed at once', (await it.focused()).part, 'name');
  await type('Apakah toilet sudah bersih?');
  await mandatory();
  await add('Teks panjang', 'Pemeriksaan');
  await type('Alasan belum bersih');
  await mandatory();
  await button('Tampilkan jika…').click();
  is('a condition starts with the question before it', [(await it.focused()).part, await settings.getByRole('combobox', { name: 'Pertanyaan' }).innerText()], ['rules', 'Apakah toilet sudah bersih?']);
  await choose('Jawaban', 'Ti');
  check('…and is said in words', await it.card('Alasan belum bersih').getByText('Tampil jika “Apakah toilet sudah bersih?” adalah Tidak', { exact: true }).isVisible());
  await add('Pilih satu', 'Pemeriksaan');
  await type('Kondisi fasilitas');
  await settings.getByRole('textbox', { name: 'Pilihan 1' }).click();
  await type('Baik');
  await press('Enter');
  await type('Perlu Perbaikan');
  await press('Enter'); // one too many
  await mandatory();
  await add('Foto', 'Pemeriksaan');
  await type('Foto fasilitas');
  await button('Wajibkan jika…').click();
  await choose('Jawaban', 'Pe');
  check('…a photo that is only needed then', await it.card('Foto fasilitas').getByText('Wajib jika “Kondisi fasilitas” adalah Perlu Perbaikan', { exact: true }).isVisible());

  await button('Tambah bagian', outline).click();
  await type('Perlengkapan');
  await add('Angka bulat', 'Perlengkapan');
  await type('Sisa tisu');
  await mandatory();
  await settings.getByLabel('Paling kecil').click();
  await type('0');
  await settings.getByLabel('Satuan').click();
  await type('gulung');
  await add('Teks singkat', 'Perlengkapan');
  await type('Tindak lanjut perlengkapan');
  await mandatory();
  await button('Tampilkan jika…').click();
  await choose('Perbandingan', 'kurang');
  await settings.getByRole('textbox', { name: 'Jawaban' }).click();
  await type('2');
  await button('Tambah bagian', outline).click();
  await type('Penutup');
  await add('Tanda tangan', 'Penutup');
  await type('Tanda tangan petugas');
  await mandatory();
  await it.shot('built');

  await it.saved();
  is('it kept itself: the example apart from its codes', nameless(await stored(id)), nameless(example, { ...LISTS, files: 'allowedFileType' }));
  check('the codes are made of the words', same((await stored(id)).field.map((f) => f.code), ['alat_dan_bahan_yang_disiapkan', 'apakah_toilet_sudah_bersih', 'alasan_belum_bersih', 'kondisi_fasilitas', 'foto_fasilitas', 'sisa_tisu', 'tindak_lanjut_perlengkapan', 'tanda_tangan_petugas']), JSON.stringify((await stored(id)).field.map((f) => f.code)));
  const said = await page.locator('body').innerText();
  check('no code is ever on screen', !/\w_\w|\+\d+\b|\bVP-\d/.test(said) && !await page.locator('input:not([type="radio"], [type="checkbox"]), textarea').evaluateAll((all) => all.some((i) => /\w_\w|^\+\d+$/.test(i.value))), said.match(/\w+_\w+|\+\d+\b/)?.[0]);

  // what is missing is an attribute of the form
  await button('Publikasikan').click();
  const missing = page.getByRole('region', { name: 'Yang perlu dilengkapi sebelum dipublikasikan' });
  is('publishing waits for what is missing', await missing.getByRole('listitem').allInnerTexts(), ['Form\nTopic belum diisi.']);
  await missing.getByRole('button').click();
  await dialog.getByRole('combobox', { name: 'Topic' }).click();
  await page.getByRole('option', { name: 'Kebersihan' }).click();
  await dialog.getByRole('button', { name: 'Simpan perubahan' }).click();
  await dialog.waitFor({ state: 'detached' });
  check('…which is filled in right here', await page.getByText('Siap dipublikasikan').isVisible() && (await stored(id)).topic?.id === 'top-clean');

  // ── tried ──
  const before = it.sent.length;
  await button('Coba form').click();
  await page.getByRole('heading', { level: 1, name: /^Coba form/ }).waitFor();
  const trial = page.locator('.bd-try__form');
  check('it is tried at the width of a phone', (await trial.boundingBox()).width <= 390 && await page.getByRole('radio', { name: 'HP' }).isChecked());
  check('…as somebody at work sees it', !await trial.getByText('Alasan belum bersih').isVisible() && await trial.getByText('Apakah toilet sudah bersih?').isVisible());
  await it.shot('try');
  await button('Periksa jawaban').click();
  check('what sending would say', await page.getByText('4 jawaban belum benar').isVisible() && await trial.getByText('Pilih salah satu jawaban.').first().isVisible(), await page.locator('.bd-try__result').innerText());
  await it.shot('try-checked');
  await trial.getByRole('radio', { name: 'Tidak' }).click();
  await trial.getByRole('textbox', { name: /^Alasan belum bersih/ }).click();
  await type('Pel basah');
  await trial.getByRole('radio', { name: 'Baik', exact: true }).click();
  await trial.getByRole('textbox', { name: /^Sisa tisu/ }).click();
  await type('5');
  await trial.locator('canvas').scrollIntoViewIfNeeded();
  const pad = await trial.locator('canvas').boundingBox();
  await page.mouse.move(pad.x + 40, pad.y + 40);
  await page.mouse.down();
  await page.mouse.move(pad.x + 160, pad.y + 90, { steps: 8 });
  await page.mouse.up();
  await trial.getByRole('button', { name: 'Pakai tanda tangan ini' }).click();
  await button('Periksa jawaban').click();
  check('…and when everything is right', await page.getByText('Semua jawaban sudah benar.').isVisible(), await page.locator('.bd-try__result').innerText());
  await page.getByRole('radio', { name: 'Layar lebar' }).click();
  check('it can be tried wide as well', (await trial.boundingBox()).width > 900);
  await it.shot('try-wide');
  await button('Mulai lagi').click();
  check('…and again from the start', !await trial.getByRole('radio', { name: 'Tidak' }).isChecked() && await page.locator('.bd-try__result').count() === 0);
  is('nothing of it is stored', it.sent.length, before);
  await page.goBack();
  await canvas.waitFor();
  check('Back leads to the form again', page.url().endsWith(`/${id}/build`));

  // ── published ──
  await button('Publikasikan').click();
  check('it says what publishing does', /menggantikan versi yang berlaku\. Pekerjaan yang sudah ada tetap memakai versinya\./.test(await dialog.innerText()), await dialog.innerText());
  await it.shot('publish');
  await dialog.getByRole('button', { name: 'Publikasikan' }).click();
  check('…and asks what has changed', await dialog.getByText('Isi change note.').isVisible() && it.sent.every((r) => !r.address.endsWith('/publish')));
  await dialog.getByRole('textbox', { name: 'Change note' }).click();
  await type('Versi pertama');
  await dialog.getByRole('button', { name: 'Publikasikan' }).click();
  await page.waitForURL(new RegExp(`/sheet-version/${id}$`));
  await page.locator('.dt-header').getByText('Published', { exact: true }).waitFor();
  const published = await stored(id);
  is('then the record opens, and the service has the form', [published.status, published.changeNote], ['Published', 'Versi pertama']);
  is('…which is the example apart from its codes', nameless(published), nameless(example, { ...LISTS, files: 'allowedFileType' }));
  await it.close();
});

// ── 3. putting it together ──

/** Three sections, with conditions from the first two into the others. */
const TOILET = {
  section: [{ code: 'persiapan', name: 'Persiapan' }, { code: 'periksa', name: 'Pemeriksaan' }, { code: 'penutup', name: 'Penutup' }],
  field: [
    { code: 'alat', sectionCode: 'persiapan', type: 'instruction', label: 'Alat yang disiapkan', content: 'Sapu dan pel.' },
    { code: 'bersih', sectionCode: 'periksa', type: 'yes_no', label: 'Sudah bersih?', required: true },
    { code: 'alasan', sectionCode: 'periksa', type: 'long_text', label: 'Alasannya', required: false },
    { code: 'kondisi', sectionCode: 'periksa', type: 'radio_button', label: 'Kondisi', required: true },
    { code: 'tisu', sectionCode: 'penutup', type: 'number', label: 'Sisa tisu', required: false, minValue: '0', maxValue: '20', unit: 'gulung' },
  ],
  option: [{ fieldCode: 'kondisi', value: 'baik', label: 'Baik' }, { fieldCode: 'kondisi', value: 'rusak', label: 'Rusak' }, { fieldCode: 'kondisi', value: 'hilang', label: 'Hilang' }],
  rule: [{ code: 'r1', action: 'show', targetFieldCode: 'alasan' }, { code: 'r2', action: 'show', targetSectionCode: 'penutup', conjunction: 'or' }],
  condition: [
    { ruleCode: 'r1', triggerFieldCode: 'bersih', operator: 'equals', value: 'no' },
    { ruleCode: 'r2', triggerFieldCode: 'bersih', operator: 'equals', value: 'yes' },
    { ruleCode: 'r2', triggerFieldCode: 'kondisi', operator: 'equals', value: 'rusak' },
  ],
};
const ALL = ['Persiapan', 'Alat yang disiapkan', 'Pemeriksaan', 'Sudah bersih?', 'Alasannya', 'Kondisi', 'Penutup', 'Sisa tisu'];

await section('moving, by keyboard and by dragging', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, canvas, outline, main, card, press, order, focused, button, dialog } = it;
  await it.go(id);
  is('the outline has everything in the order of the form', await order(), ALL);
  await main('Persiapan', outline).focus();
  for (let i = 0; i < 4; i += 1) await press('ArrowDown');
  is('the arrow keys go through it, and what one is on is picked', [await it.chosen(), (await focused()).pane], ['Alasannya', 'outline']);
  await press('Enter');
  is('Enter leads to its settings', (await focused()).part, 'name');
  await press('Escape');
  is('…and Escape back to it', [(await focused()).pane, (await focused()).on], ['canvas', 'field:alasan']);

  await press('Alt+ArrowDown');
  is('Alt with an arrow key moves it', await order(), ['Persiapan', 'Alat yang disiapkan', 'Pemeriksaan', 'Sudah bersih?', 'Kondisi', 'Alasannya', 'Penutup', 'Sisa tisu']);
  is('…says where it is now, and keeps the keyboard', [await it.said(), (await focused()).on], ['Dipindahkan ke urutan 3 dari 3 di “Pemeriksaan”', 'field:alasan']);
  await press('Alt+ArrowDown');
  is('…on into the next section', [(await order()).slice(-2), await it.said()], [['Alasannya', 'Sisa tisu'], 'Dipindahkan ke urutan 1 dari 2 di “Penutup”']);
  is('…where the keyboard still is on it', (await focused()).on, 'field:alasan');
  await button('Turunkan: Alasannya', canvas).click();
  await button('Turunkan: Alasannya', canvas).click();
  is('the buttons do the same, and stop at the end', (await order()).slice(-2), ['Sisa tisu', 'Alasannya']);
  await press('Control+z');
  await press('Control+z');
  await press('Control+z');
  is('three steps back', await order(), ALL);

  await card('Alat yang disiapkan', outline).hover();
  await it.drag(card('Alat yang disiapkan', outline).locator('[data-part="grip"]'), card('Kondisi', outline));
  is('dragged in the outline, into another section', await order(), ['Persiapan', 'Pemeriksaan', 'Sudah bersih?', 'Alasannya', 'Kondisi', 'Alat yang disiapkan', 'Penutup', 'Sisa tisu']);
  await card('Alat yang disiapkan', canvas).scrollIntoViewIfNeeded();
  await it.drag(card('Alat yang disiapkan', canvas).locator('[data-part="grip"]'), card('Kondisi', canvas), 'above');
  is('…and in the form', (await order()).slice(3, 6), ['Alasannya', 'Alat yang disiapkan', 'Kondisi']);
  await outline.locator('[data-spot="section:persiapan"]').hover();
  await it.drag(outline.locator('[data-spot="section:persiapan"] [data-part="grip"]'), card('Sisa tisu', outline));
  is('a section takes its questions along', await order(), ['Pemeriksaan', 'Sudah bersih?', 'Alasannya', 'Alat yang disiapkan', 'Kondisi', 'Penutup', 'Sisa tisu', 'Persiapan']);
  const grip = card('Kondisi', outline).locator('[data-part="grip"]');
  await card('Kondisi', outline).hover();
  const box = await grip.boundingBox();
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 8, box.y - 90, { steps: 4 });
  await press('Escape');
  await page.mouse.up();
  is('Escape gives up dragging', (await order())[4], 'Kondisi');
  await it.saved();
  is('…and all of that is stored', (await stored(id)).section.map((s) => s.code), ['periksa', 'penutup', 'persiapan']);

  // what others depend on
  for (let i = 0; i < 4; i += 1) await press('Control+z');
  await main('Sudah bersih?').click();
  await button('Turunkan: Sudah bersih?', canvas).click();
  check('moving a question under what it decides about asks first', /Dipakai di 1 syarat/.test(await dialog.innerText()) && /“Alasannya”: Tampil jika “Sudah bersih\?” adalah Tidak/.test(await dialog.innerText()), await dialog.innerText());
  await it.shot('used-move');
  await button('Biarkan seperti semula').click();
  check('…nothing has changed when it is left', same((await order()).slice(2, 5), ['Pemeriksaan', 'Sudah bersih?', 'Alasannya']) && (await focused()).name.startsWith('Turunkan'), JSON.stringify(await focused()));
  await button('Turunkan: Sudah bersih?', canvas).click();
  await button('Pindahkan dan hapus syaratnya').click();
  is('…or the condition goes', [(await order()).slice(2, 5), await card('Alasannya').getByText(/^Tampil jika/).count()], [['Pemeriksaan', 'Alasannya', 'Sudah bersih?'], 0]);
  await press('Control+z');
  is('…and comes back with one step', await card('Alasannya').getByText('Tampil jika “Sudah bersih?” adalah Tidak').count(), 1);
  await it.close();
});

await section('removing, copying, undoing', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, canvas, main, card, press, order, focused, button, dialog, settings, type } = it;
  await it.go(id);
  await main('Kondisi').click();
  await main('Kondisi').focus();
  await press('Delete');
  check('removing what a condition needs asks first', /Dipakai di 1 syarat/.test(await dialog.innerText()) && /“Penutup”: Tampil jika “Kondisi” adalah Rusak/.test(await dialog.innerText()), await dialog.innerText());
  await it.shot('used-remove');
  await button('Hapus beserta syaratnya').click();
  is('…then it is gone, with that condition only', [(await order()).includes('Kondisi'), await card('Penutup').locator('.bd-when').innerText()], [false, 'Tampil jika “Sudah bersih?” adalah Ya']);
  is('…and the keyboard is on what is beside it', (await focused()).on, 'field:alasan');
  const toast = page.locator('.bd-gone');
  check('what was removed is easy to get back', await toast.getByText('“Kondisi” dihapus.').isVisible());
  await it.shot('removed');
  await toast.getByRole('button', { name: 'Urungkan' }).click();
  is('…with everything', [await order(), await card('Penutup').locator('.bd-when').innerText(), await toast.count()], [ALL, 'Tampil jika “Sudah bersih?” adalah Ya atau “Kondisi” adalah Rusak', 0]);
  await press('Control+y');
  is('and again, the other way', (await order()).includes('Kondisi'), false);
  await button('Urungkan', page.locator('.bd-bar')).click();
  is('…or with the buttons', [await order(), (await focused()).name], [ALL, 'Urungkan']);

  await main('Pemeriksaan').click();
  await button('Hapus: Pemeriksaan').click();
  await button('Hapus beserta syaratnya').click();
  is('a section goes with its questions', [await order(), await toast.locator('.neuron-alert__title').innerText()], [['Persiapan', 'Alat yang disiapkan', 'Penutup', 'Sisa tisu'], '“Pemeriksaan” dan 3 pertanyaannya dihapus.']);
  await press('Control+z');

  await main('Sudah bersih?').click();
  await button('Duplikat: Sudah bersih?').click();
  is('a copy comes right after it, and its words are typed over', [(await order()).slice(3, 5), (await focused()).part], [['Sudah bersih?', 'Sudah bersih? (salinan)'], 'name']);
  await type('Lantai kering?');
  await main('Kondisi').click();
  await button('Duplikat: Kondisi').click();
  await it.saved();
  const now = await stored(id);
  is('…with a code of its own words, and its options', [now.field.map((f) => f.code).slice(1, 6), now.option.filter((o) => o.fieldCode === 'kondisi_salinan').map((o) => o.label)], [['bersih', 'lantai_kering', 'alasan', 'kondisi', 'kondisi_salinan'], ['Baik', 'Rusak', 'Hilang']]);

  // letters are one step, with a pause in between two
  await main('Alasannya').click();
  const label = settings.getByRole('textbox', { name: 'Pertanyaan' });
  await label.click();
  await press('Control+a');
  await type('Kenapa');
  await page.waitForTimeout(1100);
  await type(' belum');
  await press('Control+z');
  is('typing is taken back by pauses', await label.inputValue(), 'Kenapa');
  await press('Control+z');
  is('…and in the end whole', [await label.inputValue(), (await focused()).part], ['Alasannya', 'name']);
  await press('Control+Shift+z');
  is('…and forth again', await label.inputValue(), 'Kenapa');
  await label.blur();
  await it.saved();
  is('renaming a question does not touch its code', (await stored(id)).field.find((f) => f.label === 'Kenapa').code, 'alasan');
  is('…so what depends on it still does', (await stored(id)).rule[0].targetFieldCode, 'alasan');
  await canvas.waitFor();
  await it.close();
});

await section('options', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, settings, main, card, press, type, button, dialog } = it;
  await it.go(id);
  await main('Kondisi').click();
  const line = (n) => settings.getByRole('textbox', { name: `Pilihan ${n}`, exact: true });
  const labels = async () => settings.locator('.bd-option input').evaluateAll((all) => all.map((i) => i.value));
  await line(1).click();
  await press('End');
  await press('Enter');
  is('Enter adds one below, ready to type', [await labels(), await line(2).evaluate((i) => i === document.activeElement)], [['Baik', '', 'Rusak', 'Hilang'], true]);
  await type('Cukup');
  await press('Enter');
  await press('Backspace');
  is('…and Backspace in an empty one takes it away', [await labels(), await line(2).evaluate((i) => i === document.activeElement)], [['Baik', 'Cukup', 'Rusak', 'Hilang'], true]);
  await line(4).click();
  await press('Enter');
  await page.evaluate(() => navigator.clipboard.writeText('- Kotor\n2. Basah\n\nBau  '));
  await press('Control+v');
  is('a pasted list is one option per line', await labels(), ['Baik', 'Cukup', 'Rusak', 'Hilang', 'Kotor', 'Basah', 'Bau']);
  await settings.getByRole('button', { name: /^Pindahkan pilihan Bau/ }).focus();
  await press('ArrowUp');
  await press('ArrowUp');
  is('they are put in order with the keys', await labels(), ['Baik', 'Cukup', 'Rusak', 'Hilang', 'Bau', 'Kotor', 'Basah']);
  await it.drag(settings.getByRole('button', { name: /^Pindahkan pilihan Basah/ }), settings.locator('.bd-option').nth(0), 'above');
  is('…or dragged', await labels(), ['Basah', 'Baik', 'Cukup', 'Rusak', 'Hilang', 'Bau', 'Kotor']);
  await it.shot('options');
  await button('Hapus pilihan Rusak').click();
  check('one that a condition asks for is asked about', /Dipakai di 1 syarat/.test(await dialog.innerText()), await dialog.innerText());
  await button('Hapus beserta syaratnya').click();
  is('…and takes it along', await card('Penutup').locator('.bd-when').innerText(), 'Tampil jika “Sudah bersih?” adalah Ya');
  await it.saved();
  is('options that were there keep their codes', (await stored(id)).option.map((o) => o.value), ['basah', 'baik', 'cukup', 'hilang', 'bau', 'kotor']);
  await it.close();
});

await section('conditions', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { settings, main, card, press, type, button, choose } = it;
  await it.go(id);
  await main('Sudah bersih?').click();
  check('the first question can depend on nothing, and it says so', await settings.getByText('Belum ada pertanyaan sebelum ini.').isVisible() && await button('Tampilkan jika…').count() === 0);
  await main('Penutup').click();
  const condition = (n) => settings.getByRole('group', { name: `Syarat ${n}`, exact: true });
  await condition(1).getByRole('combobox', { name: 'Pertanyaan' }).click();
  is('only questions before it are offered, with their section', (await settings.getByRole('option').allInnerTexts()).map((t) => t.replace(/\s*\n\s*/g, ' / ')), ['Sudah bersih? / Pemeriksaan', 'Alasannya / Pemeriksaan', 'Kondisi / Pemeriksaan']);
  await press('Escape');
  await choose('Hubungan antarsyarat', 'semua');
  is('all of several conditions, or one of them', await card('Penutup').locator('.bd-when').innerText(), 'Tampil jika “Sudah bersih?” adalah Ya dan “Kondisi” adalah Rusak');
  await choose('Pertanyaan', 'Alas', condition(2));
  await condition(2).getByRole('combobox', { name: 'Perbandingan' }).click();
  is('the comparison fits the kind of the question', await settings.getByRole('option').allInnerTexts(), ['sudah diisi', 'belum diisi']);
  await press('Escape');
  is('…and asks for no answer where none is compared', await condition(2).getByRole('combobox', { name: 'Jawaban' }).count(), 0);
  await button('Hapus syarat 2', settings).click();
  is('one is taken away', await card('Penutup').locator('.bd-when').innerText(), 'Tampil jika “Sudah bersih?” adalah Ya');

  await it.add('Tanggal', 'Penutup');
  await type('Diperiksa pada');
  await button('Sembunyikan jika…').click();
  await choose('Perbandingan', 'antara');
  await settings.getByRole('textbox', { name: 'Dari' }).click();
  await type('5');
  await settings.getByRole('textbox', { name: 'Sampai' }).click();
  await type('1.000');
  is('a range, with the unit and the numbers of the language', await card('Diperiksa pada').locator('.bd-when').innerText(), 'Disembunyikan jika “Sisa tisu” antara 5 sampai 1.000 gulung');
  await it.saved();
  is('…stored as numbers', (await stored(id)).condition.at(-1), { ruleCode: 'r3', triggerFieldCode: 'tisu', operator: 'in_range', value: '5', valueTo: '1000' });
  await it.shot('conditions');
  await it.close();
});

await section('what keeps it from being published', async () => {
  const { id } = await draft();
  const it = await desk();
  const { page, main, card, press, type, button, dialog, settings, add, choose } = it;
  await it.go(id);
  const open = page.getByRole('region', { name: 'Yang perlu dilengkapi sebelum dipublikasikan' });
  const counted = () => page.locator('.bd-open').innerText();
  /** What the list says, as `title: text`. */
  const missing = async () => {
    await page.locator('.bd-open button').first().click();
    const all = (await open.getByRole('listitem').allInnerTexts()).map((t) => t.replace('\n', ': '));
    await press('Escape');
    return all;
  };
  /** On with the field one was in: looking at the list took the keyboard along. */
  const back = (label) => settings.getByLabel(label, { exact: true }).click();
  is('nothing in it', [await counted(), await missing()], ['1 belum lengkap', ['Form: Belum ada pertanyaan.']]);
  await add('Petunjuk');
  is('nothing to answer, and nothing written', await missing(), ['Form: Belum ada pertanyaan yang bisa dijawab.', 'Pertanyaan tanpa teks: Pertanyaannya belum ditulis.']);
  await back('Judul');
  await type('Bawa senter');
  is('…nor to read', (await missing()).at(-1), 'Bawa senter: Isinya belum ditulis.');
  await button('Tambah bagian', it.outline).click();
  await press('Backspace');
  is('a section without a name', (await missing()).at(-2), 'Bagian tanpa nama: Bagian ini belum punya nama.');
  await back('Nama bagian');
  await type('Kedua');
  is('…or without questions', (await missing()).at(-2), 'Kedua: Bagian ini belum punya pertanyaan.');
  await add('Pilih satu', 'Kedua');
  await type('Warna');
  is('fewer than two options', (await missing()).at(-1), 'Warna: Perlu paling sedikit dua pilihan.');
  await settings.getByRole('textbox', { name: 'Pilihan 1' }).click();
  await type('Merah');
  await press('Enter');
  await type('merah ');
  is('the same option twice', [(await missing()).at(-1), await settings.locator('.bd-options .neuron-helper-text--error').innerText()], ['Warna: Pilihan “merah” ada dua kali.', 'Pilihan “merah” ada dua kali.']);
  await main('Bawa senter').click();
  is('…is not told at another question', await settings.locator('.neuron-helper-text--error').count(), 0);
  await main('Warna').click();
  await settings.getByRole('textbox', { name: 'Pilihan 2' }).click();
  await press('Control+a');
  await type('Biru');
  await add('Angka desimal', 'Kedua');
  await type('Suhu');
  await settings.getByLabel('Paling kecil').click();
  await type('8,5');
  await settings.getByLabel('Paling besar').click();
  await type('2');
  is('limits the wrong way round', (await missing()).at(-1), 'Suhu: Batas terkecilnya lebih besar dari batas terbesarnya.');
  await back('Paling besar');
  await press('Control+a');
  await type('dua');
  await press('Tab');
  is('…or that are no number', [(await missing()).at(-1), await settings.getByText('Isi dengan angka.').count()], ['Suhu: Batasnya belum benar.', 1]);
  await settings.getByLabel('Paling besar').click();
  await press('Control+a');
  await type('30');
  await settings.getByText('Pengaturan lain').click();
  await settings.getByLabel('Isian awal').click();
  await type('4');
  is('a first answer that would not be accepted', (await missing()).at(-1), 'Suhu: Isian awalnya tidak sesuai dengan batasnya.');
  await back('Isian awal');
  await press('Control+a');
  await press('Delete');
  await add('Foto', 'Kedua');
  await type('Bukti');
  await settings.getByRole('checkbox', { name: 'Gambar JPG' }).click();
  await settings.getByRole('checkbox', { name: 'Gambar PNG' }).click();
  is('a photo of no kind', (await missing()).at(-1), 'Bukti: Pilih jenis file yang diterima.');
  await settings.getByRole('checkbox', { name: 'Gambar PNG' }).click();
  await choose('Foto paling sedikit', '5');
  is('…or of which there can be fewer than there have to be', (await missing()).at(-1), 'Bukti: Jumlah paling sedikit melebihi jumlah paling banyak.');
  await choose('Foto paling sedikit', '2');
  await button('Tampilkan jika…').click();
  is('a condition that is not finished', (await missing()).at(-1), 'Bukti: Ada syarat yang belum lengkap.');
  check('all of it is at its place too', await card('Bukti').getByText('Ada syarat yang belum lengkap.').isVisible() && await card('Kedua').getByText('Bagian ini').count() === 0);
  await it.shot('missing');

  // the way to a place
  await main('Bawa senter').click();
  await page.locator('.bd-open button').first().click();
  is('the list takes the keyboard', (await it.focused()).name.startsWith('Bawa senter'), true);
  await open.getByRole('button', { name: /^Bukti Ada syarat/ }).click();
  is('…and each thing in it leads to where it is put right', [await it.chosen(), (await it.focused()).part], ['Bukti', 'rules']);
  await choose('Pertanyaan', 'Wa');
  await main('Bawa senter').click();
  await settings.getByRole('textbox', { name: 'Isi' }).click();
  await type('Di gudang lantai 1.');
  is('once all of it is done', await counted(), 'Siap dipublikasikan');
  await button('Publikasikan').click();
  await dialog.getByRole('textbox', { name: 'Change note' }).waitFor();
  check('…it can be published', true);
  await press('Escape');

  // only a form from elsewhere can have one
  const late = await draft({ ...TOILET, field: [TOILET.field[0], TOILET.field[2], TOILET.field[1], ...TOILET.field.slice(3)] });
  await it.go(late.id);
  is('a condition about a question that comes later', await missing(), ['Alasannya: Ada syarat tentang pertanyaan yang baru muncul sesudahnya.']);
  await main('Sudah bersih?').click();
  await button('Naikkan: Sudah bersih?', it.canvas).click();
  is('…is put right by moving that one, without losing it', [await counted(), await card('Alasannya').locator('.bd-when').innerText()], ['Siap dipublikasikan', 'Tampil jika “Sudah bersih?” adalah Tidak']);
  await it.close();
});

// ── 4. keeping it ──

/** Slows down, breaks off or loses the answers to what the page sends. */
const between = async (page, how) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); if (how) await page.route(`${ROOT}/sheetVersion/**`, (route) => (route.request().method() === 'PATCH' ? how(route) : route.fallback())); };

await section('it keeps itself', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, main, settings, type, press, sent, button } = it;
  await it.go(id);
  check('nothing is sent as long as nothing is changed', sent.length === 0);
  let [running, most] = [0, 0];
  await between(page, async (route) => { running += 1; most = Math.max(most, running); await new Promise((r) => { setTimeout(r, 500); }); await route.continue(); running -= 1; });
  await main('Alasannya').click();
  await settings.getByRole('textbox', { name: 'Pertanyaan' }).click();
  await press('End');
  await type(' apa');
  await page.waitForTimeout(1200);
  await type(' saja');
  await settings.getByRole('switch', { name: 'Wajib diisi' }).click();
  await main('Persiapan').click();
  await settings.getByLabel('Nama bagian').click();
  await press('End');
  await type(' alat');
  await page.waitForTimeout(1700);
  await it.saved();
  check('one request at a time, a moment after the last change', most === 1 && sent.length >= 2 && sent.length <= 4, `${sent.length} requests, ${most} at once`);
  is('only the lists that changed', [Object.keys(sent[0].body), [...new Set(sent.flatMap((r) => Object.keys(r.body)))].sort()], [['field'], ['field', 'section']]);
  check('…each on what the one before it left', sent.every((r, i) => r.match === `"${i}"`), sent.map((r) => r.match).join());
  is('…and everything has arrived', [(await stored(id)).field[2], (await stored(id)).section[0].name], [{ code: 'alasan', sectionCode: 'periksa', type: 'long_text', label: 'Alasannya apa saja', required: true }, 'Persiapan alat']);
  const time = await page.locator('.bd-sign').first().innerText();
  check('it says since when', /^Tersimpan \d\d\.\d\d$/.test(time), time);

  // leaving with the last change still on its way
  await type('!');
  await button('Kembali').click();
  await page.waitForURL(new RegExp(`/sheet-version/${id}$`));
  is('going back waits for the last change', (await stored(id)).section[0].name, 'Persiapan alat!');
  await it.go(id);
  await main('Persiapan alat!').click();
  await settings.getByLabel('Nama bagian').click();
  await press('End');
  await type('?');
  await page.getByRole('navigation', { name: 'Menu utama' }).getByRole('link', { name: 'Lokasi' }).click();
  await page.waitForURL(/\/site$/);
  is('…and so does any other way out, without a question', [(await stored(id)).section[0].name, await page.getByRole('dialog').count()], ['Persiapan alat!?', 0]);
  await it.close();
});

await section('no connection', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, main, settings, type, press, button, dialog } = it;
  await it.go(id);
  await main('Persiapan').click();
  await settings.getByLabel('Nama bagian').click();
  await press('End');
  await page.context().setOffline(true);
  await type(' alat');
  const note = page.getByText('Layanan tidak bisa dihubungi. Perubahan Anda tetap ada di layar ini, dan disimpan begitu tersambung lagi.');
  await note.waitFor();
  check('it says so, and nothing is lost', await settings.getByLabel('Nama bagian').inputValue() === 'Persiapan alat' && (await stored(id)).section[0].name === 'Persiapan');
  await it.shot('offline');
  await type(' kerja');
  await button('Kembali').click();
  await dialog.getByText('Buang perubahan?').waitFor();
  check('leaving asks', true);
  await dialog.getByRole('button', { name: 'Lanjut mengisi' }).click();
  await page.context().setOffline(false);
  await note.waitFor({ state: 'detached' });
  await it.saved();
  is('once there is one again, it goes on by itself', (await stored(id)).section[0].name, 'Persiapan alat kerja');

  /** The service stores what is typed, but nobody is told; `meanwhile` = what happens until there is a connection again. */
  const unheard = async (text, meanwhile) => {
    await between(page, async (route) => { await route.fetch(); await route.abort(); });
    await settings.getByLabel('Nama bagian').click();
    await press('End');
    await type(text);
    await note.waitFor();
    await meanwhile?.();
    await between(page, null);
    await button('Coba lagi').click();
    await it.saved();
    return [await settings.getByLabel('Nama bagian').inputValue(), (await stored(id)).section[0].name, await page.getByRole('dialog').count()];
  };
  is('an answer that got lost is no conflict', await unheard(' lain'), ['Persiapan alat kerja lain', 'Persiapan alat kerja lain', 0]);
  is('…nor for whoever types on, and that gets lost as well', await unheard('nya', async () => { await type(' lagi'); await page.waitForTimeout(1500); }), ['Persiapan alat kerja lainnya lagi', 'Persiapan alat kerja lainnya lagi', 0]);
  is('…and what was undone meanwhile is undone there too', await unheard(' salah', () => press('Control+z')), ['Persiapan alat kerja lainnya lagi', 'Persiapan alat kerja lainnya lagi', 0]);
  await it.close();
});

await section('somebody else', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, main, settings, type, press, button, dialog, order } = it;
  /** The same form, changed in another window. */
  const theirs = async (change) => { const now = await stored(id); await ana.ask('PATCH', `/sheetVersion/${id}`, change(now)); };
  await it.go(id);
  await theirs(() => ({ instruction: 'Bawa senter.' }));
  await main('Persiapan').click();
  await settings.getByLabel('Nama bagian').click();
  await press('End');
  await type(' alat');
  await it.saved();
  is('another attribute of the form does not get in the way', [(await stored(id)).instruction, (await stored(id)).section[0].name], ['Bawa senter.', 'Persiapan alat']);

  await theirs((now) => ({ section: now.section.map((s) => (s.code === 'penutup' ? { ...s, name: 'Selesai' } : s)), field: [...now.field, { code: 'catatan', sectionCode: 'penutup', type: 'long_text', label: 'Catatan akhir', required: false }] }));
  await type(' dan bahan');
  await dialog.getByText('Form ini juga diubah orang lain').waitFor();
  const told = await dialog.innerText();
  check('it says so, and how the two differ', /Anda yang menentukan/.test(told) && /Hanya ada di versi orang lain\s+Catatan akhir/.test(told) && /Berbeda di kedua versi\s+Persiapan alat\s+Selesai/.test(told), told);
  await it.shot('conflict');
  await press('Escape');
  check('…until the user has decided', await dialog.isVisible() && (await stored(id)).section[0].name === 'Persiapan alat');
  await button('Pakai versi orang lain').click();
  is('theirs is on screen', [(await order())[0], (await order()).at(-1), (await stored(id)).section[0].name], ['Persiapan alat', 'Catatan akhir', 'Persiapan alat']);
  await press('Control+z');
  is('…and mine is one step back', [(await order())[0], (await order()).includes('Catatan akhir')], ['Persiapan alat dan bahan', false]);
  await press('Control+y');
  await it.saved();

  await theirs((now) => ({ section: now.section.map((s) => (s.code === 'penutup' ? { ...s, name: 'Beres' } : s)) }));
  await main('Persiapan alat').click();
  await settings.getByLabel('Nama bagian').click();
  await press('End');
  await type('!');
  await button('Pakai versi saya').click();
  await it.saved();
  is('mine, on purpose', (await stored(id)).section.map((s) => s.name), ['Persiapan alat!', 'Pemeriksaan', 'Selesai']);

  await ana.ask('POST', `/sheetVersion/${id}/publish`, { changeNote: 'Dari jendela lain' });
  await type('!');
  await page.getByText('Status form ini “Published”, jadi isinya tidak bisa diubah lagi.').waitFor();
  check('published meanwhile: it is as it was published, and says why', await page.locator('.lab-toast').getByText('Statusnya sudah berubah').isVisible() && (await order())[0] === 'Persiapan alat!' && await button('Buat versi baru').isVisible());
  await it.close();
});

// ── 5. what arrives, what is refused, who may only look ──

await section('a form that arrives broken', async () => {
  const { id } = await draft(BROKEN);
  const it = await desk();
  const { page, button, order, sent, main, settings, type, press } = it;
  await it.go(id);
  const note = await page.locator('.neuron-alert--warning').innerText();
  check('it opens, and says what is wrong', /perlu diperbaiki dulu/.test(note) && /2 pertanyaan tidak ada di bagian mana pun[^]*Sisa tisu\s+Sisa sabun/.test(note) && /2 syarat memakai pertanyaan atau bagian yang sudah tidak ada/.test(note) && /“Alasannya”: Wajib jika pertanyaan yang sudah tidak ada sudah diisi/.test(note), note);
  check('…and changes nothing by itself', sent.length === 0 && await button('Tambah pertanyaan').count() === 0 && await button('Publikasikan').count() === 0);
  await it.shot('broken');
  await button('Perbaiki form').click();
  is('on request it is repaired', [await order(), await page.locator('.neuron-alert--warning').count()], [['Pemeriksaan', 'Sudah bersih?', 'Alasannya', 'Lantai kering?', 'Tanpa bagian', 'Sisa tisu', 'Sisa sabun'], 0]);
  await it.saved();
  const now = await stored(id);
  is('…and stored whole', [now.section.map((s) => s.code), now.field.map((f) => f.sectionCode), now.rule.map((r) => r.code), checkDefinition(D.read(now, LISTS))], [['periksa', 'tanpa_bagian'], ['periksa', 'periksa', 'periksa', 'tanpa_bagian', 'tanpa_bagian'], ['r1'], []]);
  await main('Tanpa bagian').click();
  await settings.getByLabel('Nama bagian').click();
  await press('Control+a');
  await type('Perlengkapan');
  is('from then on it is a form like any other', (await order())[4], 'Perlengkapan');
  await it.close();
});

await section('publishing is refused', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, button, dialog, type, main, settings, press, card } = it;
  await it.go(id);
  // a question of this session: the service knows it by a code that is nowhere on this screen
  await it.add('Teks singkat', 'Penutup');
  await type('Catatan');
  await it.saved();
  const refuse = (status, body) => page.route(`${ROOT}/sheetVersion/*/publish`, (route) => route.fulfill({ status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: String(status), reason: 'x', message: 'raw words', status: String(status), ...body }) }));
  const publish = async () => { await button('Publikasikan').click(); await dialog.getByRole('textbox', { name: 'Change note' }).click(); await type('Percobaan'); await dialog.getByRole('button', { name: 'Publikasikan' }).click(); };
  await refuse(400, { problem: 'definition', errors: [{ path: 'field.catatan', code: 'VP-04', message: 'raw' }, { path: 'rule.r2', code: 'VP-08', message: 'raw' }, { path: 'topic', code: 'VP-01', message: 'raw' }] });
  await publish();
  await dialog.waitFor({ state: 'detached' });
  const list = page.getByRole('region', { name: 'Yang perlu dilengkapi sebelum dipublikasikan' });
  is('what the service finds is told at its place', [(await list.getByRole('listitem').allInnerTexts()).map((t) => t.replace('\n', ': ')), await card('Penutup').getByText('Ada syarat yang belum lengkap.').count()], [['Catatan: Isinya belum ditulis.', 'Penutup: Ada syarat yang belum lengkap.', 'Form: Topic belum diisi.'], 1]);
  check('…in words', await page.locator('.lab-toast').getByText('Form ini belum lengkap, jadi belum dipublikasikan.').isVisible() && !(await page.locator('body').innerText()).includes('raw'));
  await it.shot('refused');
  await press('Escape');
  await main('Catatan').click();
  await settings.getByRole('switch', { name: 'Wajib diisi' }).click();
  is('…until something is changed', await page.locator('.bd-open').innerText(), 'Siap dipublikasikan');

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await refuse(400, { errors: [{ path: 'changeNote', code: 'max-length', params: { max: '5' }, message: 'raw' }] });
  await publish();
  await dialog.getByText('Paling banyak 5 karakter.').waitFor();
  is('what is wrong with the note is at the note, which stays', await dialog.getByRole('textbox', { name: 'Change note' }).inputValue(), 'Percobaan');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await refuse(403, { problem: 'place' });
  await dialog.getByRole('button', { name: 'Publikasikan' }).click();
  await page.locator('.lab-toast').getByText('Ini di luar lokasi yang menjadi tanggung jawab Anda.').waitFor();
  check('any other refusal in words', await dialog.isVisible() && (await stored(id)).status === 'Draft');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await dialog.getByRole('button', { name: 'Publikasikan' }).click();
  await page.waitForURL(new RegExp(`/sheet-version/${id}$`));
  is('and then it is published', (await stored(id)).status, 'Published');
  await it.close();
});

await section('only to look at', async () => {
  const { id } = await draft(TOILET);
  await ana.ask('POST', `/sheetVersion/${id}/publish`, { changeNote: 'x' });
  const it = await desk();
  const { page, main, settings, button, sent, press, order } = it;
  const changing = page.getByRole('button', { name: /^(Tambah|Hapus|Duplikat|Naikkan|Pindahkan|Urungkan|Publikasikan)/ });
  await it.go(id);
  check('a form in force says why it stays as it is', await page.getByText('Status form ini “Published”, jadi isinya tidak bisa diubah lagi.').isVisible() && await changing.count() === 0);
  await main('Sisa tisu').click();
  const facts = await settings.innerText();
  check('what is set can be read', /^Angka bulat\s/.test(facts) && /Jawaban yang diterima\s+0 sampai 20\s+Satuan\s+gulung/.test(facts) && await settings.getByRole('textbox').count() === 0, facts);
  await main('Sisa tisu').focus();
  await press('Delete');
  await press('Alt+ArrowUp');
  await press('Control+z');
  is('…and no key changes it', [await order(), sent.length], [ALL, 0]);
  await it.shot('fixed');
  await button('Coba form').click();
  await page.locator('.bd-try__form').getByText('Sudah bersih?').waitFor();
  await button('Kembali ke susunan').click();
  await button('Buat versi baru').click();
  await page.waitForURL((u) => /\/sheet-version\/[^/]+\/build$/.test(u.pathname) && !u.pathname.includes(id));
  await button('Tambah pertanyaan').waitFor();
  const made = page.url().split('/').at(-2);
  is('a new version opens here, to be changed', [await order(), (await stored(made)).status, (await stored(made)).number], [ALL, 'Draft', 2]);
  await it.close();

  const other = await desk(1440, cika);
  await other.go(made);
  check('who may only read sees the draft, and no more', await other.page.getByText('Anda bisa melihat form ini, tetapi tidak bisa mengubahnya.').isVisible() && await other.page.getByRole('button', { name: /^(Tambah|Hapus|Publikasikan|Ubah|Buat versi)/ }).count() === 0);
  await other.close();
});

/** What is too small for a finger: less than 44 px with the room around it that belongs to it. Measured once nothing moves any more. */
const small = (page) => page.evaluate(async () => {
  await Promise.allSettled(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished));
  for (let [at, calm] = [NaN, 0]; calm < 6; calm = window.scrollY === at ? calm + 1 : 0) {
    at = window.scrollY;
    await new Promise(requestAnimationFrame);
  }
  const boxes = (e) => [e, e.closest('label'), e.matches('input, textarea') && e.parentElement].filter(Boolean).map((x) => x.getBoundingClientRect());
  const around = (e) => { const { width, height } = getComputedStyle(e, '::after'); return { width: parseFloat(width) || 0, height: parseFloat(height) || 0 }; };
  const most = (all, side) => Math.max(...all.map((x) => x[side]));
  return [...document.querySelectorAll(':is(.bd-page, .bd-gone, [role="dialog"]) :is(button, input, textarea, summary, [role="combobox"])')]
    .filter((e) => !e.closest('[inert]') && e.checkVisibility({ visibilityProperty: true }))
    .map((e) => ({ e, all: [...boxes(e), around(e)] }))
    .filter(({ all }) => Math.min(most(all, 'width'), most(all, 'height')) < 43.5)
    .map(({ e, all }) => `${e.getAttribute('aria-label') ?? (e.textContent.trim() || e.className)} ${Math.round(most(all, 'width'))}x${Math.round(most(all, 'height'))}`);
});

for (const width of [1024, 768]) {
  await section(`a tablet, ${width}px`, async () => {
    const { id } = await draft(TOILET);
    const it = await desk(width);
    const { page, card, settings, button, press, type, dialog } = it;
    const says = (what) => `${width}px: ${what}`;
    await it.go(id);
    check(says('the settings are out of the way until something is picked'), !await settings.isVisible());
    await it.shot('tablet');
    await card('Alasannya').tap({ position: { x: 200, y: 60 } });
    await settings.waitFor();
    await page.waitForTimeout(500);
    const [sheet, picked, bar] = [await settings.boundingBox(), await card('Alasannya').boundingBox(), await page.locator('.bd-bar').boundingBox()];
    check(says('then they come from the bottom, with the question in sight above them'), Math.abs(sheet.y + sheet.height - NARROW[width].height) < 2 && picked.y >= bar.y + bar.height && picked.y + 60 < sheet.y, JSON.stringify({ sheet, picked, bar }));
    await it.shot('tablet-settings');
    check(says('the bar is one line'), bar.height < 70, bar.height);
    is(says('everything to touch is large enough'), await small(page), []);
    check(says('nothing sticks out'), await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await button('Tutup', settings).tap();
    check(says('they close again'), !await settings.isVisible() && (await it.focused()).on === 'field:alasan', JSON.stringify(await it.focused()));

    // dragging with a finger
    const grip = await card('Kondisi').locator('[data-part="grip"]');
    await grip.scrollIntoViewIfNeeded();
    const [a, b] = [await grip.boundingBox(), await card('Sudah bersih?').boundingBox()];
    const touch = await page.context().newCDPSession(page);
    const finger = (kind, x, y) => touch.send('Input.dispatchTouchEvent', { type: kind, touchPoints: kind === 'touchEnd' ? [] : [{ x, y }] });
    const x = a.x + a.width / 2;
    await finger('touchStart', x, a.y + a.height / 2);
    for (let i = 1; i <= 8; i += 1) await finger('touchMove', x, a.y + a.height / 2 + ((b.y + 4) - (a.y + a.height / 2)) * (i / 8));
    await finger('touchEnd');
    is(says('a finger drags a question'), (await it.order()).slice(2, 6), ['Pemeriksaan', 'Kondisi', 'Sudah bersih?', 'Alasannya']);
    await page.locator('h1').tap(); // the emulated finger does not click right after it has dragged, on any page
    await it.outline.getByRole('button', { name: 'Tambah pertanyaan' }).tap();
    await it.kinds('Skala').tap();
    await type('Kebersihan');
    is(says('a new question: its settings are open, and its words are typed at once'), [await it.chosen(), await settings.isVisible()], ['Kebersihan', true]);
    await press('Escape');
    check(says('Escape closes them'), !await settings.isVisible());

    const tight = [];
    await it.main('Kondisi').tap();
    await settings.locator('details').evaluateAll((all) => all.forEach((d) => { d.open = true; }));
    tight.push(...await small(page));
    await button('Hapus: Kondisi').tap();
    await dialog.waitFor();
    tight.push(...await small(page));
    await button('Hapus beserta syaratnya').tap();
    await page.locator('.bd-gone').waitFor();
    tight.push(...await small(page));
    await button('Publikasikan').tap();
    await dialog.getByRole('button', { name: 'Publikasikan' }).waitFor();
    tight.push(...await small(page));
    is(says('…also in the other settings, in what is asked, and in what is told'), tight, []);
    await it.close();
  });
}

await section('next to the menu, 900px', async () => {
  const { id } = await draft(TOILET);
  const it = await desk(900);
  const { page, outline, settings, button, press, focused } = it;
  await it.go(id);
  check('900px: there is no room for the outline next to the form', !await outline.isVisible());
  await button('Susunan').tap();
  is('900px: it opens over it, and the keyboard goes along', [await outline.isVisible(), (await focused()).pane], [true, 'outline']);
  await it.shot('outline');
  await press('ArrowDown');
  await press('Escape');
  is('900px: Escape closes it', [await outline.isVisible(), (await focused()).name], [false, 'Susunan']);
  await press('Enter');
  await press('ArrowDown');
  await press('Enter');
  is('900px: from there to the settings', [await outline.isVisible(), await settings.isVisible(), (await focused()).part], [false, true, 'name']);
  await press('Escape');
  await button('Susunan').tap();
  await it.card('Penutup', outline).tap();
  is('900px: what is touched in it is picked in the form', [await outline.isVisible(), (await focused()).pane, (await focused()).on], [false, 'canvas', 'section:penutup']);
  await button('Susunan').tap();
  await page.locator('h1').tap();
  check('900px: touching anything else closes it', !await outline.isVisible());
  await it.close();
});

await section('a phone', async () => {
  const { id } = await draft(TOILET);
  const it = await desk(390);
  const { page, canvas, button } = it;
  await it.go(id);
  check('390px: the form can be read, and it says what changing it needs', await page.getByText('buka di layar yang lebih lebar').isVisible() && await canvas.getByText('Sudah bersih?').first().isVisible());
  check('390px: nothing can be changed', await page.getByRole('button', { name: /^(Tambah|Hapus|Duplikat|Naikkan|Pindahkan|Urungkan|Publikasikan|Ubah)/ }).count() === 0);
  check('390px: nothing sticks out', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await it.shot('phone');
  await button('Coba form').tap();
  await page.locator('.bd-try__form').getByRole('radio', { name: 'Tidak' }).tap();
  await page.locator('.bd-try__form').getByText('Alasannya', { exact: true }).waitFor();
  check('390px: it can be tried', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await it.shot('phone-try');
  await it.close();
});

await section('for whoever does not see it', async () => {
  const { id } = await draft(TOILET);
  const it = await desk();
  const { page, main, settings } = it;
  await it.go(id);
  for (const label of ['Sudah bersih?', 'Kondisi', 'Sisa tisu', 'Penutup']) {
    await main(label).click();
    await settings.locator('details').evaluateAll((all) => all.forEach((d) => { d.open = true; }));
    const nameless_ = await page.evaluate(() => [...document.querySelectorAll('.bd-page :is(button, input, textarea, [role=combobox], [role=switch])')].filter((e) => !e.closest('[inert]') && e.checkVisibility()).filter((e) => !(e.getAttribute('aria-label') || [...(e.getAttribute('aria-labelledby') ?? '').split(' ')].some((x) => x && document.getElementById(x)?.textContent.trim()) || e.labels?.[0]?.textContent.trim() || (e.tagName === 'BUTTON' && e.textContent.trim()))).map((e) => e.outerHTML.slice(0, 120)));
    check(`everything has a name: ${label}`, nameless_.length === 0, nameless_.join(' | '));
  }
  const twice = await page.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); return ids.filter((x, i) => ids.indexOf(x) !== i); });
  check('no id is there twice', twice.length === 0, twice.join());
  const stops = await page.evaluate(() => [...document.querySelectorAll('[data-pane="canvas"] :is(button, input, textarea, [tabindex])')].filter((e) => e.tabIndex >= 0 && !e.closest('[inert]') && e.checkVisibility()).length);
  check('the Tab key does not stop at every question', stops < 14, stops);
  is('sections and questions are headings', await page.locator('[data-pane="canvas"] :is(h2, h3)').evaluateAll((all) => all.filter((h) => !h.closest('[inert]')).map((h) => h.tagName).join(' ')), 'H2 H3 H2 H3 H3 H3 H2 H3');
  await it.close();
});

if (SHOTS) {
  await section('in the dark', async () => {
    const { id } = await draft(TOILET);
    for (const width of [1440, 1024, 768]) {
      const it = await desk(width, ana, { colorScheme: 'dark' });
      await it.go(id);
      await it.main('Penutup').click({ position: { x: 40, y: 12 } });
      await it.shot('dark');
      await it.close();
    }
  });
}

await finish();
