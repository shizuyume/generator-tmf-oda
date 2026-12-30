#!/usr/bin/env node
// neudela-flow-e2e.mjs — the place where flows are put together, in a browser: a flow is composed from nothing, by
// mouse and by keyboard, by two people at once, without a connection, tried, and published. Each part has a flow of
// its own, so parts run side by side and in any order.
//
//   node generators/fe-neudela/tools/neudela-flow-e2e.mjs                 makes the app of neudela-flow-app.mjs first
//   node generators/fe-neudela/tools/neudela-flow-e2e.mjs <address>       a portal that is running
//     --only compose,trial   some parts           --shots <dir>   keeps pictures
//     --at-once <n>          parts side by side (3); 1 takes them one by one
//     --api <path>           of the orchestrator, below the address (/api/flow/v1)
//     FLOW_LOGIN, FLOW_PASSWORD = who signs in at an address that is no mock
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { FLOWS, RUNS, randomFlow, randomly } from './neudela-flow-samples.mjs';

const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const values = new Set(['--only', '--shots', '--api', '--at-once'].flatMap((o) => (argv.includes(o) ? [argv[argv.indexOf(o) + 1]] : [])));
const given = argv.find((a) => !a.startsWith('--') && !values.has(a));
const SHOTS = option('--shots');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
/** How many parts at once: they mostly wait for the service. */
const AT_ONCE = Number(option('--at-once') ?? 3);

let app;
if (!given) {
  const { freePort, makeApp, serve } = await import('./neudela-flow-app.mjs');
  const made = await makeApp();
  const served = await serve(made.dir, await freePort(5300)).catch((e) => { made.remove(); throw e; });
  app = { base: served.base, stop: () => { served.stop(); made.remove(); } };
}
const BASE = given ?? app.base;
const API = option('--api') ?? (given ? '/api/flow/v1' : '/tmf-api/siteInspection/v1/of/flow');
/** The mock takes rights away when a cookie says so; a real service would need another person. */
const mock = !given || await fetch(`${BASE}/__mock/state`).then((r) => r.ok, () => false);

// ── results ──

const results = [];
const check = (label, ok, info = '') => {
  results.push(!!ok);
  if (!ok || argv.includes('--all')) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 900)}`}`);
  return !!ok;
};
const same = (label, now, wanted) => check(label, JSON.stringify(now) === JSON.stringify(wanted), `${JSON.stringify(now)}\n      wanted ${JSON.stringify(wanted)}`);

// ── somebody at the app ──

const browser = await chromium.launch();
const WIDTHS = { wide: { width: 1440, height: 900 }, middle: { width: 1024, height: 768 }, phone: { width: 390, height: 844 } };

async function enter(context) {
  if (!given) return context.request.post(`${BASE}/tmf-api/siteInspection/v1/session`, { data: { login: 'ana', password: 'trial-password' } });
  if (mock) return context.request.post(`${BASE}/__mock/enter`, { data: { login: process.env.FLOW_LOGIN ?? 'ana' } });
  return context.request.post(`${BASE}/api/session`, { data: { login: process.env.FLOW_LOGIN, password: process.env.FLOW_PASSWORD } });
}

/** One part of the test: its own browser, its own flow, and what goes wrong on its pages. */
async function visitor({ width = 'wide', dark = false, may, lang } = {}) {
  const context = await browser.newContext({ viewport: WIDTHS[width], colorScheme: dark ? 'dark' : 'light', locale: lang ?? 'id-ID', timezoneId: 'Asia/Jakarta', reducedMotion: 'reduce', ...(width === 'phone' ? { hasTouch: true, isMobile: true } : {}) });
  const answer = await enter(context);
  if (!answer.ok()) throw new Error(`cannot sign in: ${answer.status()}`);
  const allow = (rights) => context.addCookies([{ name: 'flow-may', value: rights, url: BASE }]);
  if (may !== undefined) await allow(may);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const faults = [];
  page.on('pageerror', (e) => faults.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) faults.push(m.text().slice(0, 300)); });
  const call = async (method, at, data, headers = {}) => {
    const r = await context.request.fetch(`${BASE}${API}${at}`, { method, ...(data === undefined ? {} : { data }), headers });
    const text = await r.text();
    const body = text ? JSON.parse(text) : null;
    if (!r.ok()) throw Object.assign(new Error(`${method} ${at}: ${r.status()} ${text.slice(0, 300)}`), { status: r.status(), body });
    return { body, etag: r.headers().etag };
  };
  const v = {
    context, page, faults, allow, call,
    panel: page.locator('.fw-panel'),
    pop: page.locator('.fw-pop'),
    dialog: page.locator('[role="dialog"][aria-modal="true"], .neuron-modal'),
    /** A field of the panel, by its place in the step. */
    field: (at) => page.locator(`.fw-panel [data-field="${at}"]`).first(),
    /** What a value can be taken from, by its name: beside the name is what it is in the example. */
    source: (name, within = page.locator('.fw-pop')) => within.locator('button.fw-pop__one', { has: page.locator('span', { hasText: new RegExp(`^${name}$`) }) }).first(),
    card: (id) => page.locator(`.fw-view [data-id="${id}"]`),
    draft: async (id) => (await call('GET', `/flow/${id}/draft`)).body.document,
    /** Puts a flow into the draft behind the back of the page. */
    put: async (id, document) => { const { etag } = await call('GET', `/flow/${id}/draft`); await call('PUT', `/flow/${id}/draft`, { document: { ...document, name: id } }, { 'If-Match': etag }); },
    create: async (title, from = { flow: FLOWS[0].name }) => (await call('POST', '/flow', { title, from }, { 'Idempotency-Key': crypto.randomUUID() })).body.id,
    publish: async (id, more = {}) => { const { etag } = await call('GET', `/flow/${id}/draft`); return (await call('POST', `/flow/${id}/publish`, { note: '', ...more }, { 'If-Match': etag, 'Idempotency-Key': crypto.randomUUID() })).body; },
    go: async (at) => { await page.goto(`${BASE}${at}`); await page.locator('.fw-card, .fw-row, .fw-flow, .fw-panel, .fw-empty').first().waitFor(); },
    build: async (id, more = '') => { await v.go(`/flow/${id}/build${more}`); },
    button: (name, within = page) => within.getByRole('button', { name, exact: typeof name === 'string' }).first(),
    /** The + on a way. */
    plus: (spot) => page.locator(`[data-spot="${spot}"]`).first(),
    /** Everything on screen is with the service. */
    kept: async () => { await page.waitForTimeout(60); await page.locator('.fw-bar .fw-sign', { hasText: /^Tersimpan|^Saved|^Saves/ }).first().waitFor(); },
    /** Chooses what the input at this place is filled with. */
    from: async (at, name, group) => {
      await v.field(at).locator('.fw-src').first().click();
      await (group ? v.pop.locator(`section[aria-label="${group}"]`) : v.pop).locator('button.fw-pop__one', { has: page.locator(`span:text-is("${name}")`) }).first().click();
    },
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: 'disabled' }); },
    close: () => context.close(),
  };
  return v;
}
const until = async (ask, wanted, ms = 6000) => { const end = Date.now() + ms; for (;;) { const now = await ask(); if (wanted(now) || Date.now() > end) return now; await new Promise((r) => { setTimeout(r, 120); }); } };
const stepOf = (d, id) => d.steps.find((s) => s.id === id);

/**
 * A flow without what may differ between two people who put the same thing together: ids become titles, the order of
 * the steps does not count, and what is the usual way anyway is written out.
 */
function plain(d) {
  const names = new Map(d.steps.map((s) => [s.id, s.title]));
  const to = (id) => names.get(id) ?? id;
  const walk = (x, key) => {
    if (Array.isArray(x)) return x.map((y) => walk(y, key));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, y]) => [k, ['next', 'join', 'do', 'refused', 'failed', 'none', 'stopped'].includes(k) && typeof y === 'string' ? to(y) : walk(y, k)]));
    return x;
  };
  const steps = d.steps.map(({ id: _id, refused, outcomes, ...s }) => ({
    ...s,
    ...(refused ? { refused: Object.fromEntries(Object.entries(refused).map(([k, t]) => [k, to(t)])) } : {}),
    ...(outcomes ? { outcomes: outcomes.map(({ id: _o, ...o }) => o) } : {}),
  }));
  const { key: _key, ...start } = d.start;
  return walk({
    description: d.description, owner: d.owner, start, stop: (d.stop ?? []).map((s) => ({ next: 'undo', ...s })),
    defaults: { failed: 'attention', refused: 'undo', ...d.defaults, retry: { for: '1h', ...d.defaults?.retry } },
    steps: steps.sort((a, b) => (a.title < b.title ? -1 : 1)),
  });
}
/** Where two of them differ first. */
function differs(a, b, at = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return '';
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return `${at}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => differs(a[k], b[k], `${at}.${k}`)).filter(Boolean).slice(0, 4).join('; ');
}

const [ORDER] = FLOWS;
const TITLE = `Uji ${process.pid}`;

const parts = {
  /** Two ways to look at the same flow, and to go through it. */
  async picture() {
    const v = await visitor();
    const { page } = v;
    const id = await v.create(`${TITLE} gambar`);
    await v.build(id);
    // the arrow keys follow the way: down along it, right into a branch, back to where it came from
    await v.card('@start').locator('.fw-card__main').focus();
    const at = () => page.evaluate(() => document.activeElement?.closest('[data-id]')?.dataset.id);
    const trail = [];
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowDown']) { await page.keyboard.press(key); trail.push(await at()); }
    same('the arrow keys go along the flow', trail, ['reserve', 'big-order', 'approve', 'put-back', 'cancel-order', 'put-back', 'approve', 'big-order', 'accept-order', 'make-bill']);
    check('one Tab for the whole picture', await page.locator('.fw-view .fw-card__main[tabindex="0"]').count() === 1);
    const seen = async (step) => page.evaluate((s) => { const c = document.querySelector(`.fw-view [data-id="${s}"]`).getBoundingClientRect(); const b = document.querySelector('.fw-view').getBoundingClientRect(); return c.top >= b.top - 1 && c.bottom <= b.bottom + 1 && c.left >= b.left - 1 && c.right <= b.right + 1; }, step);
    check('…and what they come to is in sight', await until(() => seen('make-bill'), Boolean));

    const zoom = async () => Number((await page.locator('.fw-zoom output').textContent()).replace('%', ''));
    const first = await zoom();
    await v.button('Perbesar').click();
    check('larger with a button', await until(zoom, (n) => n > first) > first);
    await v.button('Paskan ke layar').click();
    const all = await until(zoom, (n) => n < first);
    const inside = await page.evaluate(() => { const b = document.querySelector('.fw-view'); return b.scrollHeight - b.clientHeight; });
    check('all of it in sight', all < first && inside < 4, `${all}%, ${inside} px more`);
    await page.locator('.fw-view').hover();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    check('larger with the wheel', await until(zoom, (n) => n > all) > all);

    const said = (root) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((c) => [c.dataset.id, c.querySelector('strong').textContent]).sort(), root);
    const picture = await said('.fw-card');
    await v.button('Daftar').click();
    await page.locator('.fw-row').first().waitFor();
    same('the list has the same steps as the picture', await said('.fw-row'), picture);
    same('…in the order they are read', await page.evaluate(() => [...document.querySelectorAll('.fw-row')].map((r) => r.dataset.id)), ['@start', 'reserve', 'hold-order', 'big-order', 'approve', 'put-back', 'cancel-order', 'accept-order', 'make-bill']);

    await v.build(id, '?tab=edit&item=make-bill');
    await v.button('Gambar').click();
    check('a link leads to a step', await until(() => seen('make-bill'), Boolean) && await v.panel.getByRole('heading', { name: 'Terbitkan tagihan' }).isVisible());
    return v;
  },

  /** The flow of the contract, put together from nothing with a mouse. */
  async compose() {
    const v = await visitor();
    const { page, panel, field, plus, card } = v;
    await v.go('/flow');
    await v.button('Buat alur').click();
    await v.dialog.locator('input').first().fill(`${TITLE} dari kosong`);
    await v.dialog.getByRole('button', { name: 'Buat', exact: true }).click();
    await page.waitForURL(/\/build/);
    const id = new URL(page.url()).pathname.split('/').at(-2);
    const offer = (name) => panel.locator('.fw-opt', { has: page.locator(`strong:text-is("${name}")`) }).first();
    const name = (text) => field('title').locator('input').fill(text);
    /** Leads a way to a step that is there, or to one of the ends. */
    const lead = (at, label) => field(at).locator('select').first().selectOption(['undo', 'attention'].includes(label) ? label : { label });

    // what starts it, for which orders, and what stops it
    await offer('Pesanan dibuat').click();
    await v.button('Hanya untuk sebagian').click();
    await field('start.when').locator('.fw-src').click();
    await v.source('Status').click();
    await field('start.when').locator('select').last().selectOption({ label: 'Diterima' });
    await v.button('Tambah kejadian').click();
    await field('stop.0').locator('select').first().selectOption({ label: 'Status pesanan berubah' });
    await field('stop.0').locator('.fw-src').click();
    await v.source('Status', v.pop.locator('section', { hasText: 'Status' }).first()).click();
    await field('stop.0.when').locator('select').last().selectOption({ label: 'Dibatalkan' });
    await field('stop.0').locator('input').first().fill('Pesanan dibatalkan');
    await field('description').locator('textarea').fill(ORDER.description);
    await field('owner').locator('select').first().selectOption({ label: 'Admin penjualan' });

    // reserve: what it needs is filled in by itself
    await plus('@start|next').click();
    await offer('Pesan stok').click();
    await panel.getByRole('heading', { name: 'Pesan stok' }).waitFor();
    await v.kept();
    const filled = (await v.draft(id)).steps.find((s) => s.type === 'action');
    same('what is certain is filled in by itself', filled.input, stepOf(ORDER, 'reserve').input);
    const reserve = filled.id;

    // no stock: the order is held, for one reason and for the other
    await field('refused.not-enough').getByRole('button').last().click();
    await offer('Tahan pesanan').click();
    await name('Tahan pesanan karena stok kurang');
    await field('input.reason').locator('.fw-mix').fill('Stok tidak cukup');
    const hold = await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id);
    await plus(`${hold}|next`).click();
    await offer('Berhenti di sini').click();
    await v.button(/^Berhenti|^Dihentikan/, page.locator('.fw-origin')).click();
    await name('Pesanan ditahan');
    await card(reserve).locator('.fw-card__main').click();
    await lead('refused.no-stock', 'Tahan pesanan karena stok kurang');

    // a large order needs somebody
    await plus(`${reserve}|next`).click();
    await offer('Keputusan').click();
    await name('Pesanan besar?');
    const rule = async (i, how) => {
      await field(`branches.${i}.when`).locator('.fw-src').click();
      await v.pop.locator('button.fw-pop__one', { has: page.locator('span:text-is("Nilai pesanan")') }).first().click();
      await field(`branches.${i}.when`).locator('select').first().selectOption({ label: how });
    };
    const way = (i) => panel.locator('.fw-cond').nth(i).locator('.fw-cond__top input');
    await way(0).fill('Di atas 10 juta');
    await rule(0, 'paling sedikit');
    await field('branches.0.when').locator('input[inputmode]').pressSequentially('10000000');
    check('an amount is written with its signs', await field('branches.0.when').locator('input[inputmode]').inputValue() === '10.000.000');
    if ((await v.panel.locator('.fw-cond').count()) < 3) await v.button('Tambah jalur').click();
    await way(1).fill('Nilainya belum diisi');
    await rule(1, 'belum diisi');
    const decide = await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id);

    // …and who that is
    await field('branches.0.next').getByRole('button').last().click();
    await offer('Persetujuan').click();
    await name('Persetujuan manajer');
    await field('who').locator('select').first().selectOption({ label: 'Manajer penjualan' });
    await field('due').locator('input').fill('1');
    if (await field('remind.0').count() === 0 && await field('remind').locator('input').count() === 0) await v.button('Tambah pengingat').click();
    await field('remind').locator('input').first().fill('4');
    await field('remind').locator('select').first().selectOption('h');
    const shown = async (label) => { await v.button('Tambah', field('show')).click(); await v.pop.locator('button.fw-pop__one', { has: page.locator(`span:text-is("${label}")`) }).first().click(); };
    for (const old of await field('show').locator('.fw-chip .fw-tool').all()) await old.click().catch(() => {});
    while (await field('show').locator('.fw-chip .fw-tool').count()) await field('show').locator('.fw-chip .fw-tool').first().click();
    for (const label of ['Pelanggan', 'Nilai pesanan', 'Barang di pesanan']) await shown(label);
    const approve = await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id);
    await panel.locator('[data-field="outcomes"] .fw-cond').nth(1).locator('input[type="checkbox"]').check();
    await card(decide).locator('.fw-card__main').click();
    await lead('branches.1.next', 'Persetujuan manajer');

    // it was turned down: everything is put back, and the order is cancelled
    await card(approve).locator('.fw-card__main').click();
    await field('outcomes.1.next').getByRole('button').last().click();
    await offer('Batalkan yang sudah dikerjakan').click();
    await name('Batalkan yang sudah dikerjakan');
    const back = await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id);
    await plus(`${back}|next`).click();
    await offer('Batalkan pesanan').click();
    await name('Batalkan pesanan');
    await field('input.reason').locator('.fw-mix').fill('Tidak disetujui');
    const cancel = await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id);
    await plus(`${cancel}|next`).click();
    await offer('Berhenti di sini').click();
    await v.button(/^Berhenti|^Dihentikan/, page.locator('.fw-origin')).click();
    await name('Pesanan tidak disetujui');
    await card(approve).locator('.fw-card__main').click();
    await lead('overdue.next', 'Batalkan yang sudah dikerjakan');

    // everything else goes on: accepted, and billed
    await plus(`${decide}|otherwise.next`).or(plus(`${decide}|otherwise`)).first().click();
    await offer('Setujui pesanan').click();
    await name('Terima pesanan');
    await field('undo').locator('select').first().selectOption({ label: 'Dibiarkan' });
    const accept = await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id);
    await card(approve).locator('.fw-card__main').click();
    await lead('outcomes.0.next', 'Terima pesanan');
    await plus(`${accept}|next`).click();
    await offer('Terbitkan tagihan').click();
    await v.from('input.amount', 'Nilai pesanan', 'Pesanan');
    await field('input.subject').locator('.fw-mix').click();
    await page.keyboard.type('Pesanan ');
    await v.button('Sisipkan data').click();
    await v.pop.locator('button.fw-pop__one', { has: page.locator('span:text-is("Pelanggan")') }).first().click();

    // what is refused anywhere else
    await card('@start').locator('.fw-card__main').click();
    await lead('defaults.refused', 'Batalkan yang sudah dikerjakan');
    await v.kept();
    await v.shot('composed');
    const made = plain(await v.draft(id));
    const wanted = plain(ORDER);
    check('the flow of the contract, put together from nothing', JSON.stringify(made) === JSON.stringify(wanted), differs(made, wanted));
    check('…and it could be published', await v.button('Terbitkan').isEnabled() && await page.getByText('Siap diterbitkan').isVisible());
    return v;
  },

  /** Taken over from an example, moved, removed, copied, and taken back. */
  async change() {
    const v = await visitor();
    const { page, panel } = v;
    const id = await v.create(`${TITLE} ubah`, 'empty');
    await v.build(id);
    await panel.locator('.fw-opt', { has: page.locator(`strong:text-is("${ORDER.title}")`) }).first().click();
    await v.card('make-bill').waitFor();
    await v.kept();
    const first = await v.draft(id);
    check('a flow begins with an example', first.steps.length === ORDER.steps.length && first.title === `${TITLE} ubah`);

    // pulled with the mouse to another +
    const middle = async (of) => { const b = await of.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    await v.card('make-bill').scrollIntoViewIfNeeded();
    await v.card('make-bill').locator('.fw-card__main').click();
    const [x, y] = await middle(v.card('make-bill'));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y - 20, { steps: 3 });
    // the + above the step before it: all ways that meet there
    const spots = await page.evaluate(() => [...document.querySelectorAll('.fw-plus')].map((p) => p.dataset.spot));
    const meet = spots.find((s) => s.includes('accept-order') && !s.startsWith('accept-order|'));
    await page.mouse.move(...await middle(v.plus(meet)), { steps: 8 });
    check('the place it would go to stands out', await v.plus(meet).evaluate((e) => e.classList.contains('is-over')));
    await page.mouse.up();
    await v.kept();
    const moved = await v.draft(id);
    same('a card pulled to another place goes there', [stepOf(moved, 'make-bill').next, stepOf(moved, 'accept-order').next, stepOf(moved, 'approve').outcomes[0].next, stepOf(moved, 'big-order').otherwise.next], ['accept-order', 'done', 'make-bill', 'make-bill']);
    await page.keyboard.press('Control+z');
    await v.kept();
    same('Ctrl+Z puts it back exactly', (({ view: _v, ...d }) => d)(await v.draft(id)), (({ view: _v, ...d }) => d)(first));
    await page.keyboard.press('Control+y');
    await v.kept();
    same('Ctrl+Y does it again', stepOf(await v.draft(id), 'make-bill').next, 'accept-order');
    await page.keyboard.press('Control+z');

    // a step others use, with several ways: two questions, and what is lost is said
    await v.kept();
    const uses = structuredClone(first);
    stepOf(uses, 'accept-order').next = 'make-bill';
    stepOf(uses, 'make-bill').input.subject = { text: 'Pesanan {start.customer} {steps.approve.note}' };
    if (uses.defaults) delete uses.defaults.refused; // putting back is reached from the approval only, so it goes with it
    await v.put(id, uses);
    await v.build(id);
    await v.card('approve').locator('.fw-card__main').click();
    await page.keyboard.press('Delete');
    await v.dialog.getByText('Jalur mana yang diteruskan').first().waitFor();
    await v.dialog.getByRole('radio').first().click();
    await v.dialog.getByRole('button', { name: 'Hapus langkah' }).click();
    check('what others use is said before it is removed', await v.dialog.getByText('Terbitkan tagihan: Alasan yang ditulis').isVisible().catch(() => false), await v.dialog.textContent().catch(() => ''));
    await v.button('Tetap hapus').click();
    await page.locator('.fw-gone').waitFor();
    check('…and what went with it', /Batalkan|langkah/.test(await page.locator('.fw-gone').textContent()), await page.locator('.fw-gone').textContent());
    await v.kept();
    check('nothing is left over that nobody comes to', !stepOf(await v.draft(id), 'approve'));
    await v.button('Urungkan', page.locator('.fw-gone')).click();
    await v.kept();
    same('all of it comes back at once', (await v.draft(id)).steps.map((s) => s.id).sort(), uses.steps.map((s) => s.id).sort());

    // copied to another place
    await v.card('hold-order').locator('.fw-card__main').click();
    await v.card('hold-order').locator('.fw-card__main').focus();
    await page.keyboard.press('Control+c');
    await v.card('make-bill').locator('.fw-card__main').focus();
    await page.keyboard.press('Control+v');
    await v.kept();
    const after = await v.draft(id);
    const copy = stepOf(after, stepOf(after, 'make-bill').next);
    check('a step is copied with all that is set in it', copy.action === 'order.productOrder.hold' && copy.id !== 'hold-order' && copy.next === 'done' && copy.input.reason === 'Stok tidak cukup', copy);
    return v;
  },

  /** Without a mouse. */
  async keyboard() {
    const v = await visitor();
    const { page } = v;
    const press = async (...keys) => { for (const k of keys) await page.keyboard.press(k); };
    const id = await v.create(`${TITLE} papan ketik`, 'empty');
    await v.put(id, { ...(await v.draft(id)), start: { event: 'order.productOrder.created', next: 'selesai' } });
    await v.build(id);
    /** Tabs on until the field at this place has the focus. */
    const tabTo = async (at) => { for (let i = 0; i < 60; i += 1) { if (await page.evaluate((a) => !!document.activeElement?.closest(`.fw-panel [data-field="${a}"]`), at)) return true; await press('Tab'); } return false; };
    await v.card('@start').locator('.fw-card__main').focus();
    await press('Insert');
    await page.locator('.fw-panel input[type="search"]').waitFor();
    check('what can be added can be searched at once', await page.evaluate(() => document.activeElement?.matches('.fw-panel input[type="search"]')));
    await page.keyboard.type('pesan stok');
    await press('Enter');
    await v.panel.getByRole('heading', { name: 'Pesan stok' }).waitFor();
    // the list is chosen again by hand
    check('Tab comes to the list of goods', await tabTo('input.items'));
    await press('Enter');
    await v.pop.waitFor();
    await press('Escape');
    check('Escape closes only what was opened last', await v.pop.count() === 0 && await v.panel.getByRole('heading', { name: 'Pesan stok' }).isVisible());
    await press('Enter');
    await v.pop.waitFor();
    if (await v.pop.locator('input[type="search"]').count()) { await page.keyboard.type('barang'); await press('Tab'); }
    await press('Enter');
    await v.pop.waitFor({ state: 'detached' });

    await v.card(await page.evaluate(() => document.querySelector('.fw-card.is-picked').dataset.id)).locator('.fw-card__main').focus();
    await press('Insert');
    await page.keyboard.type('terbitkan tagihan');
    await press('Enter');
    await v.panel.getByRole('heading', { name: 'Terbitkan tagihan' }).waitFor();
    check('Tab comes to the amount', await tabTo('input.amount'));
    await press('Enter');
    await v.pop.waitFor();
    // the first thing that fits has the focus
    await press('Enter');
    check('Tab comes to the words', await tabTo('input.subject'));
    await page.keyboard.type('Pesanan ');
    await page.keyboard.press('{');
    await v.pop.waitFor();
    await page.keyboard.type('pelanggan');
    await press('Tab', 'Enter');
    await v.kept();
    const d = await v.draft(id);
    const [stock, bill] = [d.steps.find((s) => s.action === 'stock.productStock.reserve'), d.steps.find((s) => s.action === 'bill.customerBill.issue')];
    same('“Pesan stok” filled in without a mouse', stock?.input, stepOf(ORDER, 'reserve').input);
    same('“Terbitkan tagihan” filled in without a mouse', bill?.input, stepOf(ORDER, 'make-bill').input);

    // moved, and removed
    await v.card(bill.id).locator('.fw-card__main').focus();
    await press('Alt+ArrowUp');
    await v.kept();
    check('Alt and an arrow move a step', (await v.draft(id)).start.next === bill.id);
    check('…and it is said', /Dipindah/.test(await page.locator('.fw [role="status"].dt-sr-only').last().textContent()));
    check('the focus stays at the card', await page.evaluate(() => document.activeElement?.closest('[data-id]')?.dataset.id) === bill.id);
    await press('Delete');
    await v.kept();
    check('Delete removes it', !(await v.draft(id)).steps.some((s) => s.id === bill.id));
    return v;
  },

  /** Data that need not be there, and several values where one is needed. */
  async data() {
    const v = await visitor();
    const { page, field } = v;
    const id = await v.create(`${TITLE} data`);
    const d = await v.draft(id);
    stepOf(d, 'make-bill').input.due = undefined;
    await v.put(id, d);
    await v.build(id, '?tab=edit&item=make-bill');
    await field('input.due').locator('.fw-src').click();
    await v.pop.locator('button.fw-pop__one', { hasText: 'Waktu keputusan' }).or(v.pop.locator('section[aria-label="Persetujuan manajer"] button.fw-pop__one')).first().click();
    check('data of a step not every process comes to asks for another value', await field('input.due').locator('.fw-or').isVisible());
    await v.kept();
    const wrongs = () => page.locator('.fw-warn').count();
    check('…and until it has one, the flow is not ready', await until(wrongs, (n) => n === 1) === 1);
    await field('input.due').locator('select').first().selectOption('plus');
    await field('input.due').locator('.fw-src').click();
    await v.source('Saat itu').click();
    await v.kept();
    same('a time some days later', stepOf(await v.draft(id), 'make-bill').input.due, { from: 'now' });
    check('now it is ready', await until(wrongs, (n) => n === 0) === 0);
    // one of several: added up
    await v.from('input.amount', 'Harga, dijumlahkan');
    await v.kept();
    const { amount } = stepOf(await v.draft(id), 'make-bill').input;
    check('several values are added up', amount.take === 'sum' && /productOrderItem/.test(amount.from), amount);
    check('what does not fit is shown with the reason', await (async () => { await field('input.amount').locator('.fw-src').click(); const t = await v.pop.locator('.is-shut').first().textContent(); await page.keyboard.press('Escape'); return /bukan uang/.test(t); })());
    return v;
  },

  /** Two people at the same flow. */
  async two() {
    const [a, b] = [await visitor(), await visitor()];
    const id = await a.create(`${TITLE} berdua`);
    await Promise.all([a.build(id, '?tab=edit&item=approve'), b.build(id, '?tab=edit&item=make-bill')]);
    await a.field('due').locator('input').fill('2');
    await a.kept();
    await b.field('input.subject').locator('.fw-mix').click();
    await b.page.keyboard.press('End');
    await b.page.keyboard.type(' segera');
    await b.kept();
    const both = await until(() => a.draft(id), (d) => stepOf(d, 'approve').due === '2d' && /segera/.test(JSON.stringify(stepOf(d, 'make-bill').input.subject)));
    check('what two people change in different places is brought together', stepOf(both, 'approve').due === '2d' && /segera/.test(JSON.stringify(stepOf(both, 'make-bill').input.subject)), both);
    check('…without a question', await b.dialog.count() === 0);

    // the same place, differently
    await a.build(id, '?tab=edit&item=approve');
    await b.build(id, '?tab=edit&item=approve');
    await a.field('due').locator('input').fill('3');
    await a.kept();
    await b.field('due').locator('input').fill('5');
    await b.dialog.waitFor();
    const words = await b.dialog.textContent();
    check('the same place is asked about, with both', /5 hari/.test(words) && /3 hari/.test(words) && /batas waktu/i.test(words), words);
    await b.shot('clash');
    await b.dialog.getByRole('button', { name: 'Pakai yang ini' }).last().click();
    await b.kept();
    same('what was chosen goes on', stepOf(await b.draft(id), 'approve').due, '3d');
    await b.page.keyboard.press('Control+z');
    await b.kept();
    same('one’s own can be taken back again', stepOf(await until(() => b.draft(id), (d) => stepOf(d, 'approve').due === '5d'), 'approve').due, '5d');
    await b.close();
    if (b.faults.length) a.faults.push(...b.faults);
    return a;
  },

  /** The service cannot be reached for a while. */
  async apart() {
    const v = await visitor();
    const id = await v.create(`${TITLE} putus`);
    let { page } = v;
    await v.build(id, '?tab=edit&item=approve');
    const cut = (p) => p.route(`**${API}/**`, (route) => route.abort('internetdisconnected'));
    await cut(page);
    await v.field('due').locator('input').fill('2');
    await page.locator('.fw-bar__note', { hasText: 'aman di perangkat ini' }).waitFor();
    check('what is not kept yet is said', await page.locator('.fw-bar .fw-sign', { hasText: 'Belum tersimpan' }).isVisible());
    check('nothing can be published meanwhile', await v.button('Terbitkan').isDisabled());
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await v.kept();
    same('with a connection it is sent at once', stepOf(await v.draft(id), 'approve').due, '2d');

    // the page is closed before that
    await cut(page);
    await v.field('due').locator('input').fill('6');
    await page.locator('.fw-bar .fw-sign', { hasText: 'Belum tersimpan' }).waitFor();
    await page.close({ runBeforeUnload: false });
    page = await v.context.newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(`${BASE}/flow/${id}/build`);
    const left = page.locator('.neuron-modal, [role="dialog"][aria-modal="true"]').first();
    await left.getByText('belum terkirim').first().waitFor();
    await left.getByRole('button', { name: 'Lanjutkan' }).click();
    const due = await until(async () => stepOf(await v.draft(id), 'approve').due, (x) => x === '6d');
    same('what an earlier visit had not sent goes on', due, '6d');
    return v;
  },

  /** What may be done, and what no longer. */
  async rights() {
    if (!mock) return console.log('SKIP  rights: another person would be needed'), null;
    const v = await visitor();
    const { page } = v;
    const id = await v.create(`${TITLE} hak`);
    await v.build(id, '?tab=edit&item=approve');
    await v.allow('read');
    await v.field('due').locator('input').fill('2');
    await page.getByText('Izin Anda berubah').waitFor();
    check('what was written stays when the right is gone', await v.field('due').locator('input').inputValue() === '2' && await v.button('Salin sebagai teks').isVisible());
    await v.build(id, '?tab=edit&item=approve');
    check('whoever may only look finds no tools', await page.locator('.fw-plus').count() === 0 && await v.button('Terbitkan').count() === 0 && await page.getByText('Anda bisa melihat alur ini').isVisible());
    check('…and no field that can be filled in', await v.field('due').locator('input').isDisabled());
    await v.go('/flow');
    check('…and cannot begin a flow', await v.button('Buat alur').count() === 0);
    await v.allow('read.update');
    await v.build(id, '?tab=edit&item=approve');
    // what could not be sent while the right was gone is still on this computer
    check('what could not be sent is offered again once the right is back', await v.dialog.getByText('Ada perubahan yang belum terkirim').waitFor().then(() => true, () => false));
    await v.button('Lanjutkan', v.dialog).click();
    check('…and comes back', await until(() => v.field('due').locator('input').inputValue(), (t) => t === '2') === '2');
    await v.field('due').locator('input').fill('4');
    await v.kept();
    await v.button('Yang berubah').click();
    check('whoever may not publish can show it to somebody', await page.getByText('Penerbitan dilakukan orang yang berizin').isVisible() && await v.button('Salin tautan').isVisible());
    await v.allow('');
    return v;
  },

  /** Every end is reached with an example, and nothing is changed by it. */
  async trial() {
    const v = await visitor();
    const { page } = v;
    const id = await v.create(`${TITLE} coba`);
    const asked = [];
    page.on('request', (r) => { if (r.url().includes(API) && r.method() !== 'GET') asked.push(`${r.method()} ${new URL(r.url()).pathname.split('/').slice(-2).join('/')}`); });
    await v.build(id);
    await v.button('Coba').click();
    const title = v.panel.locator('.fw-panel__head h2');
    const next = async (to) => { for (let i = 0; i < 12 && await title.textContent() !== to; i += 1) await v.button('Maju').click(); return title.textContent(); };
    await v.panel.getByText(/Langkah 1 dari/).waitFor();
    check('it begins with a real order', await v.panel.locator('.fw-pickone [aria-pressed="true"]').last().textContent().then((t) => /^ORD-/.test(t)));
    const chip = (name) => v.panel.locator('.fw-pickone button', { hasText: name }).first();
    const end = async () => { await v.button('Sampai akhir').click().catch(() => {}); return title.textContent(); };
    same('approved: it comes to its end', await end(), 'Selesai');
    await v.button('Dari awal').click();
    same('step by step it comes to the approval', await next('Persetujuan manajer'), 'Persetujuan manajer');
    check('…and says for whom it waits', /menunggu Manajer penjualan/.test(await v.panel.textContent()));
    await v.shot('trial');
    await chip('Tolak').click();
    await until(async () => (await v.panel.textContent()), (t) => /Langkah 4 dari 7/.test(t));
    same('turned down: another end', await until(end, (t) => t === 'Pesanan tidak disetujui'), 'Pesanan tidak disetujui');
    await v.button('Dari awal').click();
    await next('Persetujuan manajer');
    await chip('Tidak dijawab').click();
    same('nobody answers: the same end', await until(end, (t) => t === 'Pesanan tidak disetujui'), 'Pesanan tidak disetujui');
    await v.button('Dari awal').click();
    await next('Pesan stok');
    await chip('Stok tidak cukup').click();
    same('no stock: the order is held', await until(end, (t) => t === 'Pesanan ditahan'), 'Pesanan ditahan');
    // a small order takes the other way
    await v.button('Dari awal').click();
    await next('Pesan stok');
    await chip('Berhasil').click();
    await v.panel.locator('.fw-pickone button', { hasText: 'ORD-202612-00041' }).click();
    await until(async () => page.locator('.fw-card[data-id="approve"]').getAttribute('class'), (c) => /is-off/.test(c));
    check('a small order needs nobody', /is-off/.test(await v.card('approve').getAttribute('class')));
    // one made up
    await v.button('Contoh lain').click();
    await v.panel.locator('.fw-field', { hasText: 'Nilai pesanan' }).locator('input').fill('99000000');
    await v.button('Coba dengan ini').click();
    await until(async () => page.locator('.fw-card[data-id="approve"]').getAttribute('class'), (c) => !/is-off/.test(c));
    check('a made-up example works as well', !/is-off/.test(await v.card('approve').getAttribute('class')));
    same('nothing is asked for but trials', [...new Set(asked)], ['POST draft/try']);
    return v;
  },

  /** From the first version to the fourth. */
  async publish() {
    const v = await visitor();
    const { page, dialog } = v;
    const id = await v.create(`${TITLE} terbit`);
    await v.build(id);
    await v.button('Terbitkan').click();
    await dialog.getByText('Terbitkan versi 1?').waitFor();
    await dialog.getByRole('button', { name: 'Terbitkan versi 1' }).click();
    await page.getByText('Versi 1 berlaku sekarang.').waitFor();
    // the limit of the owner's own first test
    await v.card('big-order').locator('.fw-card__main').click();
    await v.field('branches.0.when').locator('input[inputmode]').fill('25.000.000');
    await v.card('approve').locator('.fw-card__main').click();
    await v.field('due').locator('input').fill('2');
    await v.kept();
    await v.button('Terbitkan').click();
    await dialog.getByText('Terbitkan versi 2?').waitFor();
    await dialog.locator('.fw-skel').waitFor({ state: 'detached' }); // what changed comes with the version it is compared with
    const words = await dialog.textContent();
    check('what has changed is said in sentences', /Rp\s25\.000\.000/.test(words) && /Rp\s10\.000\.000/.test(words) && /2 hari/.test(words) && /1 hari/.test(words), words);
    check('…and is proposed as the note', /25\.000\.000/.test(await dialog.locator('textarea').inputValue()));
    await v.shot('publish');
    await dialog.getByRole('button', { name: 'Terbitkan versi 2' }).click();
    await page.getByText('Versi 2 berlaku sekarang.').waitFor();
    const second = (await v.call('GET', `/flow/${id}/version/2`)).body;
    same('version 2 says so', [second.document.steps.find((s) => s.id === 'approve').due, second.document.steps.find((s) => s.id === 'big-order').branches[0].when.all[0].atLeast.value.value], ['2d', 25_000_000]);

    // somebody else publishes while this one is being changed
    await v.card('approve').locator('.fw-card__main').click();
    await v.field('due').locator('input').fill('3');
    await v.kept();
    await v.call('POST', `/flow/${id}/publish`, { version: 1, note: 'Kembali ke versi 1' }, { 'Idempotency-Key': crypto.randomUUID() });
    await v.button('Terbitkan').click();
    await dialog.getByRole('button', { name: /^Terbitkan versi/ }).click();
    await dialog.getByRole('button', { name: 'Terbitkan di atas versi 3' }).waitFor();
    check('a newer version is not written over unseen', /versi 3|Versi 3/.test(await dialog.locator('.fw-box--bad').textContent()));
    await dialog.getByRole('button', { name: 'Terbitkan di atas versi 3' }).click();
    await page.getByText('Versi 4 berlaku sekarang.').waitFor();

    // an action somebody may not do themselves
    await v.card('approve').locator('.fw-card__main').click();
    await v.field('due').locator('input').fill('4');
    await v.kept();
    await page.route('**/publish', (route) => route.fulfill({ status: 403, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '403', reason: 'Forbidden', message: 'Some of its actions are not yours to do', problem: 'rights', errors: [{ path: 'make-bill', code: 'rights', message: 'x', params: { step: 'make-bill', title: 'Terbitkan tagihan' } }] }) }));
    await v.button('Terbitkan').click();
    await dialog.getByRole('button', { name: /^Terbitkan versi/ }).click();
    check('an action that is not theirs is named', /Terbitkan tagihan/.test(await dialog.locator('.fw-box--bad').textContent()));
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await dialog.getByRole('button', { name: 'Batal', exact: true }).click();

    // back to an older version
    await v.go(`/flow/${id}`);
    const row = page.locator('.fw-versions > li', { hasText: 'Versi 2' });
    await row.getByRole('button', { name: 'Lihat' }).click();
    await page.getByText('Anda melihat versi 2').waitFor();
    await row.getByRole('button', { name: 'Kembali ke versi ini' }).click();
    await dialog.getByRole('button', { name: 'Kembali ke versi 2' }).click();
    await page.getByText('Versi 5 berlaku sekarang.').waitFor();
    const five = (await v.call('GET', `/flow/${id}/version/5`)).body;
    same('an older version is in force again, as a new one', five.document.steps, second.document.steps);
    same('…and the draft is still there', stepOf(await v.draft(id), 'approve').due, '4d');
    await v.shot('home');
    // thrown away
    await v.button('Lainnya').click();
    await v.button('Buang draf').click();
    await dialog.getByRole('button', { name: 'Buang draf' }).click();
    await until(async () => (await v.call('GET', `/flow/${id}`)).body.draft, (x) => !x);
    same('a draft can be thrown away', stepOf(await v.draft(id), 'approve').due, '2d');
    return v;
  },

  /** Paused, offered, broken, and never published. */
  async states() {
    if (!mock) return console.log('SKIP  states: the flows of the samples are needed'), null;
    const v = await visitor();
    const { page, dialog } = v;
    await v.go('/flow');
    const list = await page.locator('.fw-cards').textContent();
    check('the list says how flows are', ['Aktif', 'Dijeda', 'Perlu diperbaiki', 'Belum diterbitkan', '1 perlu ditangani', '2 ditahan'].every((w) => list.includes(w)), list);
    await v.shot('flows');
    await v.go('/flow/periksa-barang');
    await v.button('Lanjutkan').click();
    await dialog.getByText('2 proses menunggu untuk dimulai.').waitFor();
    await v.button('Mulai semuanya').click();
    await until(async () => (await v.call('GET', '/flow/periksa-barang')).body.state, (s) => s === 'active');
    same('a paused flow goes on', (await v.call('GET', '/flow/periksa-barang')).body.state, 'active');
    await v.button('Jeda').click();
    await dialog.getByRole('button', { name: 'Jeda' }).click();
    same('…and is paused again', await until(async () => (await v.call('GET', '/flow/periksa-barang')).body.state, (s) => s === 'paused'), 'paused');

    await v.go('/flow/pembelian-barang');
    await v.button('Lihat bedanya').click();
    await v.button('Pakai versi ini').click();
    await dialog.getByText('Pakai versi baru dari pembuat aplikasi?').waitFor(); // it comes once the version is read
    await dialog.locator('.fw-skel').waitFor({ state: 'detached' });
    const words = await dialog.textContent();
    check('what the app came with is taken over with its differences', /batas waktu/i.test(words) && /1 hari/.test(words), words);
    await dialog.getByRole('button', { name: 'Pakai versi ini' }).click();
    await page.getByText('Versi 2 berlaku sekarang.').waitFor();
    check('…and is not offered again', (await v.call('GET', '/flow/pembelian-barang')).body.offered === null);

    await v.go('/flow/ingatkan-pembayaran');
    check('a flow whose action is gone says so', /sudah tidak ada/.test(await page.locator('.fw-notes').textContent()));
    await v.build('ingatkan-pembayaran');
    check('…and its step is still there', /Kirim pengingat/.test(await v.card('ingatkan').textContent()) && await page.locator('.fw-warn').isVisible());
    return v;
  },

  /** A flow nobody could publish: every fault is named at its step, and most are one click. */
  async wrong() {
    const v = await visitor();
    const { page } = v;
    const id = await v.create(`${TITLE} salah`);
    const d = await v.draft(id);
    stepOf(d, 'make-bill').input.amount = undefined;
    stepOf(d, 'approve').who = { role: '' };
    stepOf(d, 'cancel-order').next = undefined;
    await v.put(id, d);
    // a kind of step that a newer orchestrator knows: this service refuses it, as the contract says, so the page is
    // given it on the way, and what the page sends back is looked at on the way, without it for the service
    const unknown = { id: 'sesuatu', title: 'Sesuatu yang baru', type: 'baru', with: { a: 1 }, next: 'done' };
    let sent;
    await page.route((u) => u.pathname.endsWith(`/flow/${id}/draft`), async (route) => {
      const request = route.request();
      if (request.method() === 'GET') {
        const r = await route.fetch();
        const body = await r.json();
        body.document.steps.push(unknown);
        return route.fulfill({ response: r, json: body });
      }
      if (request.method() !== 'PUT') return route.continue();
      const body = request.postDataJSON();
      sent = body.document;
      return route.continue({ postData: JSON.stringify({ ...body, document: { ...body.document, steps: body.document.steps.filter((s) => s.id !== unknown.id) } }) });
    });
    await v.build(id);
    await page.locator('.fw-warn').waitFor();
    check('how much is open is said', /\d/.test(await page.locator('.fw-warn').textContent()));
    await page.locator('.fw-warn').click();
    const rows = page.locator('.fw-wrongs > li');
    const words = await rows.allTextContents();
    check('every fault with its step', ['Terbitkan tagihan', 'Persetujuan manajer', 'Batalkan pesanan'].every((w) => words.some((t) => t.includes(w))), words);
    await v.shot('wrong');
    await v.button('Terbitkan').click();
    check('it is not published like this', await v.dialog.count() === 0 && await rows.first().isVisible());
    await rows.filter({ hasText: 'Terbitkan tagihan' }).getByRole('button').first().click();
    await v.pop.waitFor();
    check('one click leads to the empty input, with what fits it', await v.pop.getByText('Nilai pesanan').first().isVisible());
    await v.pop.locator('button.fw-pop__one', { has: page.locator('span:text-is("Nilai pesanan")') }).first().click();
    await v.kept();
    const kept = sent && stepOf(sent, unknown.id);
    check('a kind of step this portal does not know stays as it is', kept && !differs(kept, unknown), kept ? differs(kept, unknown) : 'it was not sent back');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    return v;
  },

  /** A process on the picture of its flow. */
  async runs() {
    if (given) return console.log('SKIP  runs: they have a page of their own here'), null;
    const v = await visitor();
    const { page } = v;
    const at = async (step) => { const c = v.card(step); return { is: /is-(\w+)/.exec((await c.getAttribute('class')).replace(/is-(picked|long)/g, ''))?.[1], words: (await c.locator('.fw-card__say').textContent()).trim() }; };
    const wanted = {
      waiting: { reserve: ['done', /09\.12/], 'big-order': ['done', /Di atas 10 juta/], approve: ['waiting', /Menunggu Manajer penjualan/], 'accept-order': ['ahead', /Belum sampai/], 'hold-order': ['off', /Tidak dilewati/] },
      running: { 'big-order': ['done', /Lainnya/], approve: ['off', /./], 'make-bill': ['here', /sudah 2 kali/] },
      attention: { approve: ['done', /Setujui, Budi Santoso/], 'make-bill': ['stuck', /5 kali/] },
      completed: { 'make-bill': ['done', /./], approve: ['off', /./] },
      undoing: { reserve: ['undoing', /./], 'accept-order': ['off', /./] },
      undone: { reserve: ['undone', /./], approve: ['done', /Tolak, Budi Santoso/], 'cancel-order': ['done', /./] },
      cancelled: { reserve: ['done', /./] },
      held: { reserve: ['ahead', /./] },
      refused: { reserve: ['refused', /stok tidak cukup/i], 'hold-order': ['done', /./], 'big-order': ['off', /./] },
      stopped: { '@start': ['stop', /pesanan dibatalkan/i], reserve: ['undone', /./] },
      'undo-failed': { reserve: ['stuck', /Belum bisa dikembalikan/] },
      overdue: { approve: ['done', /./], 'cancel-order': ['done', /./] },
      skipped: { 'make-bill': ['skipped', /Dewi Lestari/] },
      'old-version': { reserve: ['done', /./], 'make-bill': ['here', /./] },
      parallel: { send: ['done', /./], arrive: ['waiting', /./], 'approve-head': ['done', /./], latest: ['ahead', /./] },
      each: { 'check-lines': ['stuck', /12 dari 20/] },
    };
    for (const [name, steps] of Object.entries(wanted)) {
      if (!RUNS[name]) { check(`a process: ${name}`, false, 'there is no example'); continue; }
      await page.goto(`${BASE}/run-picture?run=${name}`);
      await page.locator('.fw-card').first().waitFor();
      await page.waitForTimeout(150);
      const wrong = [];
      for (const [step, [is, words]] of Object.entries(steps)) { const now = await at(step); if (now.is !== is || !words.test(now.words)) wrong.push(`${step}: ${now.is} “${now.words}”`); }
      check(`a process: ${name}`, wrong.length === 0, wrong.join('; '));
      await v.shot(`run-${name}`);
    }
    // the ways that were taken are drawn thick, the others broken
    await page.goto(`${BASE}/run-picture?run=refused`);
    await page.locator('.fw-card').first().waitFor();
    check('the way it took stands out without a colour', await page.locator('.fw-say.is-on').count() === 1 && await page.locator('.fw-lines .is-off').count() > 3);
    await v.card('hold-order').locator('.fw-card__main').click();
    same('a step can be picked', await page.locator('[data-picked]').textContent(), 'hold-order');
    check('the old version has its own steps', (await page.goto(`${BASE}/run-picture?run=old-version`), await page.locator('.fw-card').first().waitFor(), await page.locator('.fw-card').count()) === 3);
    return v;
  },

  /** On a phone everything is in the list. */
  async phone() {
    const v = await visitor({ width: 'phone' });
    const { page } = v;
    const id = await v.create(`${TITLE} telepon`);
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await v.go('/flow');
    check('no page is wider than a phone: the flows', await wide() <= 0, `${await wide()} px`);
    await v.go(`/flow/${id}`);
    check('…one flow', await wide() <= 0, `${await wide()} px`);
    await v.build(id);
    check('…and where it is put together', await wide() <= 0, `${await wide()} px`);
    check('it begins with the list', await page.locator('.fw-row').count() === 9);
    await v.shot('phone-list');
    await page.locator('.fw-row[data-id="approve"]').tap();
    await v.field('who').locator('select').first().selectOption({ label: 'Direktur' });
    await v.shot('phone-step');
    await v.button('Selesai mengisi').tap();
    await v.kept();
    same('somebody else decides', stepOf(await v.draft(id), 'approve').who, { role: 'direktur' });
    await page.locator('.fw-row[data-id="make-bill"]').tap();
    await v.field('input.amount').locator('.fw-src').tap();
    const box = await v.pop.boundingBox();
    check('what data comes from is at the bottom of the screen', box.width >= 388 && box.y + box.height > 820, box);
    await v.shot('phone-pick');
    await v.pop.locator('button.fw-pop__one', { has: page.locator('span:text-is("Nilai pesanan")') }).first().tap();
    await v.button('Selesai mengisi').tap();
    const small = await page.evaluate(() => [...document.querySelectorAll('.fw button, .fw select, .fw input')].filter((e) => e.offsetParent && !e.closest('.fw-list > ol > .fw-gap i')).map((e) => ({ e: `${e.className} ${e.textContent.slice(0, 20)}`, h: e.getBoundingClientRect().height })).filter((x) => x.h > 0 && x.h < 36));
    check('everything can be hit with a finger', small.length === 0, small);
    await v.button('Coba').tap();
    await v.panel.getByText(/Langkah 1 dari/).waitFor();
    for (let i = 0; i < 9; i += 1) { const go = v.button('Maju'); if (await go.isDisabled()) break; await go.tap(); }
    same('it is tried to its end', await v.panel.locator('.fw-panel__head h2').textContent(), 'Selesai');
    await v.shot('phone-trial');
    return v;
  },

  /** As many steps as a flow can have. */
  async large() {
    const v = await visitor();
    const { page } = v;
    const rnd = randomly(7);
    let big;
    for (let i = 0; i < 400 && (big?.steps.length !== 100); i += 1) { const d = randomFlow(rnd, 88 + (i % 14)); if (!big || Math.abs(d.steps.length - 100) < Math.abs(big.steps.length - 100)) big = d; }
    while (big.steps.length > 100) big = randomFlow(rnd, 84);
    const id = await v.create(`${TITLE} besar`, 'empty');
    await v.put(id, { ...big, name: id, title: `${TITLE} besar` });
    await v.build(id);
    check(`a flow of ${big.steps.length} steps opens`, await page.locator('.fw-card').count() > 80);
    check('it is said that there is not much room left', await page.locator('.fw-bar__note').isVisible());
    const step = big.steps.find((s) => s.type === 'decision').id;
    await v.card(step).locator('.fw-card__main').click();
    const input = v.field('title').locator('input');
    await input.click();
    // how long from a key to what is seen: as the browser itself measures it
    await page.evaluate(() => { window.keys = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.name === 'keydown' || e.name === 'input') window.keys.push(e.duration); })).observe({ type: 'event', durationThreshold: 16 }); });
    const typed = 'apakah ini cukup besar';
    const t0 = Date.now();
    await page.keyboard.type(typed);
    const each = (Date.now() - t0) / typed.length;
    await page.waitForTimeout(200);
    const slow = await page.evaluate(() => window.keys.sort((a, b) => a - b));
    const median = slow.length < typed.length ? 16 : slow[Math.floor(slow.length / 2)];
    check(`typing in it is quick (${Math.round(each)} ms for a letter)`, median <= 56, `${median} ms, ${slow.slice(-5)}`);
    results.typing = `${Math.round(each)} ms`;
    await v.kept();
    await v.button('Paskan ke layar').click();
    await v.shot('large');
    return v;
  },

  /** The other language, and pictures of every state for whoever looks at them. */
  async looks() {
    if (!SHOTS) return null;
    for (const dark of [false, true]) {
      const v = await visitor({ dark });
      const { page } = v;
      const name = (n) => `${dark ? 'dark' : 'light'}-${n}`;
      const id = await v.create(`${TITLE} ${dark ? 'gelap' : 'terang'}`);
      await v.build(id);
      await v.shot(name('build'));
      await v.card('reserve').locator('.fw-card__main').click();
      await v.shot(name('step'));
      await v.card('make-bill').locator('.fw-card__main').click();
      await v.field('input.amount').locator('.fw-src').click();
      await v.shot(name('pick'));
      await page.keyboard.press('Escape');
      await v.card('big-order').locator('.fw-card__main').click();
      await v.shot(name('rule'));
      await v.plus('big-order|otherwise').or(v.plus('reserve|next')).first().click();
      await v.shot(name('add'));
      await page.keyboard.press('Escape');
      await v.close();
    }
    return null;
  },
};

// ── all of them ──

const only = option('--only')?.split(',');
const wanted = Object.keys(parts).filter((name) => !only || only.includes(name));
const began = Date.now();
const spent = {};
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let name = wanted.shift(); name; name = wanted.shift()) {
    const t0 = Date.now();
    let v;
    try {
      v = await parts[name]();
      if (v) { check(`${name}: no errors on its pages`, v.faults.length === 0, v.faults.slice(0, 3).join(' | ')); await v.close(); }
    } catch (e) {
      check(name, false, e.message.split('\n').slice(0, 6).join(' '));
      if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const [k, p] of c.pages().entries()) if (p.url().includes('/flow')) await p.screenshot({ path: path.join(SHOTS, `failed-${name}-${i}-${k}.png`) }).catch(() => {});
    }
    spent[name] = `${((Date.now() - t0) / 1000).toFixed(0)} s`;
  }
}));
await browser.close();
app?.stop();
const good = results.filter(Boolean).length;
console.log(`${good === results.length ? 'PASS' : 'FAIL'}  ${good} of ${results.length} checks of the canvas in ${((Date.now() - began) / 1000).toFixed(0)} s (${Object.entries(spent).map(([k, s]) => `${k} ${s}`).join(', ')})${results.typing ? `; ${results.typing} for a letter in a flow of 100 steps` : ''}`);
process.exit(good === results.length ? 0 : 1);
