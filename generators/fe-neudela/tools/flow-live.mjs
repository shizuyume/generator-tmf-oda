#!/usr/bin/env node
/**
 * The place where flows are put together, in the portal of the application Penjualan as it is generated, and against the
 * orchestrator that really runs on PostgreSQL. What neudela-flow-e2e.mjs tries on data in memory is not tried again; this
 * is about what only the engine can show: the limit of an approval is changed, tried and published, and the next order
 * follows it while the one under way keeps its own version; every fault its checker finds is shown where it belongs; two
 * people at one flow; whoever may only look, and whoever may not; a flow from nothing that runs to its end; and processes
 * that really went wrong, on the picture of their flow (docs/solution-engine/05-kanvas.md, 5: 2, 3, 4, 9, 10 and 11).
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node fe-neudela/tools/flow-live.mjs     everything in one process
 *   … flow-live.mjs --split          party and stock in processes of their own: the core of it, and stock that stops (4)
 *   … --shots <folder>               keeps screenshots to look at
 *
 * The database has to be disposable and its name has to end with _test: everything in it is removed (portalLiveKit.mjs).
 */
import crypto from 'node:crypto';
import { canvasOf, stepOf, until } from './neudela-flow-page.mjs';
import { runtime } from './neudela-flow-runtime.mjs';
import { forcibly, liveApp, needsAll } from './portalLiveKit.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const split = args.includes('--split');
needsAll();
const { startBrowser } = await import('./portalE2eKit.mjs');
const live = liveApp({ folder: 'flow-live', split });
const { base, results, check, part, psql, state, start, stop, api } = live;
const same = (label, now, wanted) => check(label, JSON.stringify(now) === JSON.stringify(wanted), `${JSON.stringify(now)} instead of ${JSON.stringify(wanted)}`);

const API = '/api/flow/v1';
const ORDERS = '/tmf-api/productOrdering/v5';
const FLOW = 'pesanan-sampai-tagihan';
const began = Date.now();
let told = began;
/** How long each part takes: the whole has to stay short enough to be run often. */
const title = (name) => { console.log(`\n${name}   (${((Date.now() - told) / 1000).toFixed(0)} s)`); told = Date.now(); };

live.generate();
live.lend();
let browser;
try {
  await start('--seed', 'people');
  console.log(`      generated, built and started in ${((Date.now() - began) / 1000).toFixed(0)} s`);
  browser = await startBrowser({ shots: option('--shots') });
  await story(browser);
  check('no error in the browser', browser.faults.length === 0, [...new Set(browser.faults)].join(' | '));
  await stop();
} catch (err) {
  live.failed(err);
} finally {
  await browser?.stop();
}
console.log(`\n${results.passed} passed, ${results.failed} failed in ${((Date.now() - began) / 1000).toFixed(0)} s (${split ? 'party and stock apart, behind the front door' : 'one process'})`);
console.log(results.failed ? 'flows do not work as they should over this engine' : 'all live checks of the canvas passed');
process.exit(results.failed ? 1 : 0);

// ── the story ──

async function story({ visit, shot }) {
  const { refused, enter } = live.people({ visit });

  /** Somebody with the canvas before them, and with the API of the engine under their own name. */
  async function at(login, route, given) {
    const page = await enter(login, route, { reducedMotion: 'reduce', ...given });
    const call = async (method, to, data, headers = {}) => {
      const r = await page.request.fetch(`${base}${to}`, { method, ...(data === undefined ? {} : { data }), headers: { ...headers, ...(method === 'POST' ? { 'Idempotency-Key': crypto.randomUUID() } : {}) } });
      const text = await r.text();
      const body = text ? JSON.parse(text) : null;
      if (!r.ok()) throw Object.assign(new Error(`${method} ${to}: ${r.status()} ${text.slice(0, 400)}`), { status: r.status(), body });
      return { body, etag: r.headers().etag };
    };
    const v = {
      page, call, ...canvasOf(page),
      go: async (to) => { await page.goto(base + to); await page.locator('.fw-card, .fw-row, .fw-flow, .fw-panel, .fw-empty').first().waitFor(); },
      build: (id, more = '') => v.go(`/flow/${id}/build${more}`),
      draft: async (id) => (await call('GET', `${API}/flow/${id}/draft`)).body.document,
      /** Puts a flow into the draft behind the back of the page. → what the engine finds in it */
      put: async (id, document) => { const { etag } = await call('GET', `${API}/flow/${id}/draft`); return (await call('PUT', `${API}/flow/${id}/draft`, { document }, { 'If-Match': etag })).body; },
      publish: async (id, more = {}) => { const { etag } = await call('GET', `${API}/flow/${id}/draft`); return (await call('POST', `${API}/flow/${id}/publish`, { note: '', ...more }, more.version ? {} : { 'If-Match': etag })).body; },
      close: () => page.context().close(),
    };
    return v;
  }
  const versionOf = async (id) => (await api('GET', `${API}/flow/${id}`)).version?.number;

  // ── what is there before ──

  const dated = { lifecycleStatus: 'Active', lastUpdate: '2026-01-05T02:00:00Z' };
  const customer = await api('POST', '/tmf-api/partyManagement/v5/organization', { '@type': 'Organization', name: 'Hotel Puri Asri', organizationType: 'Perhotelan' });
  const goods = async (name, amount) => {
    const offering = await api('POST', '/tmf-api/productCatalogManagement/v5/productOffering', { '@type': 'ProductOffering', name, isSellable: true, ...dated });
    const shelf = await api('POST', '/tmf-api/stock/v4/productStock', { name: `Gudang ${name}`, productStockStatusType: 'available', productStockLevel: { amount, units: 'pcs' }, stockedProduct: { productOffering: { id: offering.id, name } } });
    return { id: offering.id, name, shelf: shelf.id };
  };
  const [modem, cable] = [await goods('Modem Fiber X1', 500), await goods('Kabel UTP', 50)];
  const order = async (value, quantity = 1, what = modem) => (await api('POST', `${ORDERS}/productOrder`, {
    '@type': 'ProductOrder',
    relatedParty: [{ '@type': 'RelatedPartyRefOrPartyRoleRef', role: 'Customer', partyOrPartyRole: { '@type': 'PartyRef', '@referredType': 'Organization', id: customer.id, name: customer.name } }],
    productOrderItem: [{ '@type': 'ProductOrderItem', id: '1', action: 'add', quantity, productOffering: { '@type': 'ProductOfferingRef', id: what.id, name: what.name } }],
    orderTotalPrice: [{ '@type': 'OrderPrice', priceType: 'nonRecurring', price: { '@type': 'Price', taxIncludedAmount: { unit: 'IDR', value } } }],
  }, crypto.randomUUID())).id;

  /** The process about a record once it is as wanted, in full. */
  async function run(about, wanted, ms = 30_000, resource = 'order.productOrder') {
    const all = await until(() => api('GET', `${API}/run?about=${encodeURIComponent(`${resource}/${about}`)}`), ([r]) => r && wanted(r), ms);
    if (!all[0]) throw new Error(`there is no process about ${about}`);
    return api('GET', `${API}/run/${all[0].id}`);
  }
  const is = (...status) => (r) => status.includes(r.status);
  const task = async (id) => (await api('GET', `${API}/task?status=open&limit=100`)).find((t) => t.about?.id === id);
  const decide = async (who, id, outcome, note) => { const t = await until(() => task(id), Boolean); await who.call('POST', `${API}/task/${t.id}/decide`, { outcome, ...(note ? { note } : {}) }); };

  // ── who may what ──

  title('who may what');
  const old = await order(12_750_000, 15); // it waits for somebody with the version there is now
  await part('who may only look', async () => {
    const v = await at('agus', '/flow');
    await v.page.locator('.fw-flow').waitFor();
    check('the menu leads to the flows for whoever may read them', (await v.page.locator('.lab-sidebar').innerText()).includes('Alur') && await v.button('Buat alur').count() === 0);
    await v.build(FLOW, '?tab=edit&item=approve');
    check('whoever may only look finds the flow, and no tools', await v.page.getByText('Anda bisa melihat alur ini').isVisible() && await v.page.locator('.fw-plus').count() === 0 && await v.button('Terbitkan').count() === 0 && await v.field('due').locator('input').isDisabled());
    const answer = await v.call('PUT', `${API}/flow/${FLOW}/draft`, { document: await v.draft(FLOW) }).catch((e) => e);
    check('…and the engine does not let them either', answer.status === 403, answer.message);
    await v.close();
  });
  await part('who may not', async () => {
    const v = await at('rina', '/');
    check('whoever may not read flows is not led to them', !(await v.page.locator('.lab-sidebar').innerText()).includes('Alur'));
    await v.page.goto(`${base}/flow`);
    await v.page.locator('.lab-content').getByText(/tidak punya akses|tidak berhak|tidak boleh|tidak ada izin/i).first().waitFor();
    check('…and is told so at its address', await v.page.locator('.fw-flow').count() === 0);
    await v.close();
  });

  // ── the owner's own test: the limit of the approval ──

  title('the limit of the approval');
  // a name that is taken, a draft that is behind, and what two people change at once are answered with an error
  const dewi = await at('dewi', '/flow', { expected: [`409 POST ${API}/flow`, `412 PUT ${API}/flow/${FLOW}/draft`] });
  await part('the flow is drawn', async () => {
    const { page } = dewi;
    await page.locator('.fw-flow', { hasText: 'Pesanan sampai tagihan' }).getByRole('link').first().click();
    await page.locator('.fw-card').first().waitFor();
    same('every step is drawn', (await page.locator('.fw-home .fw-card').evaluateAll((all) => all.map((c) => c.dataset.id))).sort(), ['@start', 'accept-order', 'approve', 'big-order', 'cancel-order', 'hold-order', 'make-bill', 'put-back', 'reserve']);
    const words = await page.locator('.fw-home').innerText();
    check('and told in sentences, with the version in force', /Rp\s10\.000\.000/.test(words) && words.includes('Versi 1') && !/undefined|\[object|steps\.|start\./.test(words), words.slice(0, 900));
    await shot(page, 'flow-home');
  });

  let small;
  await part('changed, tried and published', async () => {
    const v = dewi;
    const { page, dialog, panel } = v;
    await v.button(/Ubah|Susun|Lanjutkan/, page.locator('.dt-header')).click();
    await v.card('big-order').locator('.fw-card__main').click();
    await v.field('branches.0.when').locator('input[inputmode]').fill('25.000.000');
    await v.kept();
    same('the new limit is with the engine, as money', stepOf(await v.draft(FLOW), 'big-order').branches[0].when.all[0].atLeast, { value: { value: 25_000_000, unit: 'IDR' } });
    check('nothing is wrong with it', await page.getByText('Siap diterbitkan').isVisible(), await page.locator('.fw-bar').innerText());

    // tried with the order that waits right now
    const rows = () => psql(`select string_agg(table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', table_name), false, true, '')))[1]::text, ',' order by table_name) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`);
    const before = rows();
    await v.button('Coba').click();
    await panel.getByText(/Langkah 1 dari/).waitFor();
    await v.example(old);
    await panel.getByText(/Langkah 1 dari 6/).waitFor(); // what starts it, stock, limit, accepted, billed, and its end
    const facts = await panel.innerText();
    check('it is tried with a real order, read with the rights of whoever tries', facts.includes('Hotel Puri Asri') && /Rp\s12\.750\.000/.test(facts) && facts.includes('Modem Fiber X1'), facts);
    await v.button('Sampai akhir').click();
    const end = await panel.locator('.fw-panel__head h2').textContent();
    check('12,75 million needs nobody any more', end === 'Selesai' && (await v.looks('approve')).is === 'off' && (await v.looks('make-bill')).is === 'done', [end, await v.looks('approve')]);
    await shot(page, 'flow-trial');
    await v.button('Contoh lain').click();
    await panel.locator('.fw-field', { hasText: 'Nilai pesanan' }).locator('input').fill('30000000');
    await v.button('Coba dengan ini').click();
    await panel.getByText(/Langkah 1 dari/).waitFor();
    await until(() => v.looks('approve'), (x) => x.is !== 'off');
    const chip = (name) => panel.locator('.fw-pickone button', { hasText: name }).first();
    for (let i = 0; i < 8 && await panel.locator('.fw-panel__head h2').textContent() !== 'Persetujuan manajer'; i += 1) await v.button('Maju').click();
    check('30 million does, and it is said who', /menunggu Manajer penjualan/.test(await panel.innerText()), await panel.innerText());
    await v.button('Maju').click();
    check('…and what is taken for granted has its name', /Dianggap: setujui/.test(await panel.innerText()), await panel.innerText());
    await v.button('Mundur').click();
    await chip('Tolak').click();
    await until(() => panel.innerText(), (t) => /Lepas stok/.test(t) || /dari 8/.test(t));
    await v.button('Sampai akhir').click();
    const back = await panel.innerText();
    check('turned down: the stock is given back, and it ends another way', /Lepas stok\s*Dikembalikan/.test(back) && await panel.locator('.fw-panel__head h2').textContent() === 'Pesanan tidak disetujui', back);
    same('no trial leaves anything behind', rows(), before);

    await v.button('Kembali menyusun').click();
    await v.button('Terbitkan').click();
    await dialog.getByText('Terbitkan versi 2?').waitFor();
    await dialog.locator('.fw-skel').waitFor({ state: 'detached' });
    const words = await dialog.innerText();
    check('what changes is said before it is published, and what happens to the one under way', /Rp\s25\.000\.000/.test(words) && /Rp\s10\.000\.000/.test(words) && /\d proses yang sedang berjalan tetap memakai versi 1/.test(words), words);
    await shot(page, 'flow-publish', false);
    await dialog.getByRole('button', { name: 'Terbitkan versi 2' }).click();
    await page.getByText('Versi 2 berlaku sekarang.').waitFor();
    same('version 2 is in force', await versionOf(FLOW), 2);
    small = await order(12_750_000, 15);
    const next = await run(small, is('completed', 'attention', 'waiting'));
    same('the next order follows it: nobody is asked', [next.flow.version, next.status, next.ended?.as, next.steps.some((s) => s.step === 'approve')], [2, 'completed', 'completed', false]);
    const waits = await run(old, is('waiting'));
    same('the one under way keeps its own version', [waits.flow.version, waits.status, waits.now.map((n) => n.step)], [1, 'waiting', ['approve']]);
  });

  // ── a flow from nothing ──

  title('a flow from nothing');
  const FRESH = 'pelanggan-baru';
  let newcomer;
  await part('a flow from nothing', async () => {
    const v = dewi;
    const { page, dialog, panel, field, offer, plus } = v;
    const name = (text) => field('title').locator('input').fill(text);
    await v.go('/flow');
    await v.button('Buat alur').click();
    await dialog.locator('input').first().fill('pesanan sampai tagihan');
    await dialog.getByRole('button', { name: 'Buat', exact: true }).click();
    await dialog.getByRole('alert').waitFor();
    check('a name that is taken is refused, and said', await dialog.isVisible());
    await dialog.locator('input').first().fill('Pelanggan baru');
    await dialog.getByRole('button', { name: 'Buat', exact: true }).click();
    await page.waitForURL(/\/build/);
    await v.button('Semua kejadian').click();
    await offer('Perusahaan dibuat').click();
    await plus('@start|next').click();
    await offer('Keputusan').click();
    await name('Kontraktor?');
    await field('branches.0.when').locator('.fw-src').click();
    await v.source('Jenis usaha').click();
    await field('branches.0.when').locator('input').last().fill('Kontraktor');
    await panel.locator('.fw-cond').first().locator('.fw-cond__top input').fill('Kontraktor');
    await field('branches.0.next').getByRole('button').last().click();
    await offer('Persetujuan').click();
    await name('Boleh berutang?');
    const approve = await v.picked();
    await field('who').locator('select').first().selectOption({ label: 'Manajer penjualan' });
    await plus(`${approve}|outcomes.0`).click();
    await offer('Tunggu waktu').click();
    await name('Beri waktu');
    const wait = await v.picked();
    await field('for').locator('input').fill('1');
    await field('for').locator('select').selectOption('m');
    await plus(`${wait}|next`).click();
    await offer('Terbitkan tagihan').click();
    await name('Biaya pendaftaran');
    await v.kept();
    const bill = await v.picked();
    same('the customer is filled in by itself', stepOf(await v.draft(FRESH), bill).input.customer, { from: 'start' });
    await field('input.amount').locator('.fw-src').click();
    await v.pop.locator('.fw-pop__own input').fill('250000');
    await v.button('Pakai', v.pop.locator('.fw-pop__own')).click();
    await field('input.subject').locator('.fw-mix').click();
    await page.keyboard.type('Pendaftaran ');
    await v.button('Sisipkan data').click();
    await v.source('Nama').click();
    await v.kept();
    await page.getByText('Siap diterbitkan').waitFor();
    await shot(page, 'flow-from-nothing');
    await v.button('Terbitkan').click();
    await dialog.getByRole('button', { name: 'Terbitkan versi 1' }).click();
    await page.getByText('Versi 1 berlaku sekarang.').waitFor();
    newcomer = await api('POST', '/tmf-api/partyManagement/v5/organization', { '@type': 'Organization', name: 'PT Bangun Jaya', organizationType: 'Kontraktor' });
    const now = await run(newcomer.id, is('waiting', 'attention'), 30_000, 'party.organization');
    same('something happens, and it begins: somebody is asked', [now.flow.id, now.now.map((n) => [n.title, n.state])], [FRESH, [['Boleh berutang?', 'waiting']]]);
  });
  const [budi, agus] = [await at('budi', '/'), await at('agus', '/')]; // who decides, and who looks after the processes
  await part('it goes on', async () => {
    await decide(budi, newcomer.id, 'approved');
    const now = await run(newcomer.id, (r) => r.now.some((n) => n.waits?.kind === 'time'), 30_000, 'party.organization');
    same('…and after the answer it waits a minute', now.now.map((n) => n.title), ['Beri waktu']);
  });

  // ── what goes wrong with a process ──

  title('versions side by side, and what goes wrong');
  /** A process on the picture of its flow, in the portal. */
  const picture = async (r, wanted, name) => {
    await agus.page.goto(`${base}/run/${r.id}?tab=picture`);
    await agus.page.locator('.fw-card').first().waitFor();
    const wrong = [];
    for (const [step, [looks, words]] of Object.entries(wanted)) {
      const now = await until(() => agus.looks(step), (x) => x.is === looks && words.test(x.words), 1500);
      if (now.is !== looks || !words.test(now.words)) wrong.push(`${step}: ${now.is} “${now.words}”`);
    }
    check(name, wrong.length === 0, wrong.join('; '));
  };
  /** How many lines stand out as gone along. */
  const along = () => agus.page.locator('.fw-lines .is-on').count();

  // one version for what follows: nobody waits longer than a minute for an answer, and nothing is repeated longer
  await part('two versions', async () => {
    const document = await dewi.draft(FLOW);
    const approve = stepOf(document, 'approve');
    approve.due = '1m';
    delete approve.remind;
    stepOf(document, 'big-order').branches[0].when.all[0].atLeast.value.value = 10_000_000;
    document.defaults.retry = { for: '1m' };
    await dewi.put(FLOW, document);
    same('…published as the third version', (await dewi.publish(FLOW, { note: 'Satu menit' })).number, 3);
    const [first, second] = [await run(old, is('waiting')), await run(small, is('completed'))];
    await picture(first, { reserve: ['done', /./], 'big-order': ['done', /10 juta/], approve: ['waiting', /Menunggu/], 'make-bill': ['ahead', /./], 'hold-order': ['off', /./] }, '9: the older one on its own version: it waits');
    await shot(agus.page, 'run-old-version');
    await picture(second, { reserve: ['done', /./], 'big-order': ['done', /./], approve: ['off', /./], 'make-bill': ['done', /./] }, '9: the newer one on its own: nobody was asked');
    await decide(budi, old, 'approved');
    const done = await run(old, is('completed', 'attention'));
    same('9: the older one ends with the version it began with', [done.flow.version, done.status, done.ended?.as], [1, 'completed', 'completed']);
    await picture(done, { approve: ['done', /Budi Santoso/], 'make-bill': ['done', /./] }, '9: …with who decided on it');
  });

  const [late, greedy, cancelled, broken] = [await order(12_000_000), await order(1_000_000, 5000), await order(12_000_000, 2), await order(12_000_000, 3, cable)];
  await part('not enough stock', async () => {
    const r = await run(greedy, is('completed', 'attention', 'undone'));
    same('2: the engine says why the step was refused', [r.ended?.as, r.steps.find((s) => s.step === 'reserve').refused], ['stopped', { code: 'not-enough', title: 'Stok tidak cukup' }]);
    await picture(r, { reserve: ['refused', /stok tidak cukup/i], 'hold-order': ['done', /./], 'big-order': ['off', /./], 'make-bill': ['off', /./] }, '2: not enough stock: refused, and the order is held');
    check('2: the way it took stands out, and no other', await along() > 0 && await agus.page.locator('.fw-say.is-on').count() === 1);
    await shot(agus.page, 'run-refused');
    await budi.page.goto(`${base}/run/${r.id}?tab=picture`);
    await budi.page.locator('.fw-card').first().waitFor();
    const words = await budi.page.locator('.fw-run').innerText();
    check('…also for somebody who may not read flows, with nothing said to be missing', /Ditolak: stok tidak cukup/i.test(words) && !/belum dipilih|manajer-penjualan/.test(words), words);
  });
  await part('cancelled halfway', async () => {
    await run(cancelled, is('waiting'));
    await budi.call('POST', `${ORDERS}/cancelProductOrder`, { '@type': 'CancelProductOrder', productOrder: { '@type': 'ProductOrderRef', id: cancelled }, cancellationReason: 'Pelanggan batal' });
    const r = await run(cancelled, is('undone', 'attention', 'completed'));
    same('3: the order was cancelled halfway, so everything is taken back', [r.status, r.steps.find((s) => s.step === 'reserve').state], ['undone', 'undone']);
    await picture(r, { '@start': ['stop', /pesanan dibatalkan/i], reserve: ['undone', /Dikembalikan/], approve: ['off', /./], 'make-bill': ['off', /./] }, '3: the start says what stopped it, and the step that it was taken back');
    await shot(agus.page, 'run-stopped');
  });
  await part('taking back fails', async () => {
    await run(broken, is('waiting'));
    await api('DELETE', `/tmf-api/stock/v4/productStock/${cable.shelf}`);
    await decide(budi, broken, 'rejected', 'Melebihi anggaran');
    const r = await run(broken, is('attention', 'completed', 'undone'));
    same('11: what was reserved cannot be given back, so somebody has to look', [r.status, r.attention?.code], ['attention', 'undo-failed']);
    await picture(r, { reserve: ['stuck', /./], approve: ['done', /Budi Santoso/], 'put-back': ['undoing', /./], 'accept-order': ['off', /./], 'cancel-order': ['ahead', /Belum sampai/] }, '11: the step that could not be taken back stands out');
    await shot(agus.page, 'run-undo-failed');
  });

  // ── faults, versions, two people ──

  if (!split) {
    title('every fault where it belongs');
    await part('faults', () => faults(dewi).catch(async (e) => { await shot(dewi.page, 'faults-failed', false); throw e; }));
  }

  title('versions');
  await part('versions', async () => {
    const v = dewi;
    const { page, dialog } = v;
    const mine = await v.draft(FLOW);
    mine.description = 'Belum selesai.';
    await v.put(FLOW, mine);
    await v.go(`/flow/${FLOW}`);
    const row = page.locator('.fw-versions > li', { hasText: 'Versi 2' });
    await row.getByRole('button', { name: 'Lihat' }).click();
    await page.getByText('Anda melihat versi 2').waitFor();
    await page.locator('.fw-home', { hasText: /Rp\s25\.000\.000/ }).waitFor();
    check('an older version is looked at as it was', true);
    await row.getByRole('button', { name: 'Kembali ke versi ini' }).click();
    await dialog.getByRole('button', { name: 'Kembali ke versi 2' }).click();
    await page.getByText('Versi 4 berlaku sekarang.').waitFor();
    const [four, two] = [await api('GET', `${API}/flow/${FLOW}/version/4`), await api('GET', `${API}/flow/${FLOW}/version/2`)];
    same('…and is in force again, as a new one', four.document.steps, two.document.steps);
    same('what somebody was working on is still there', (await v.draft(FLOW)).description, 'Belum selesai.');
    const next = await run(await order(12_750_000), is('completed', 'waiting', 'attention'));
    same('the next order follows it', [next.flow.version, next.status], [4, 'completed']);
    // what is based on an older version is not written over the newer one unseen
    await v.build(FLOW);
    await v.button('Terbitkan').click();
    await dialog.getByRole('button', { name: /^Terbitkan versi/ }).click();
    await dialog.getByRole('button', { name: 'Terbitkan di atas versi 4' }).waitFor();
    check('a draft that is behind says so, with who was faster', /Dewi Lestari/.test(await dialog.innerText()), await dialog.innerText());
    await dialog.getByRole('button', { name: 'Batal', exact: true }).click();
    await v.go(`/flow/${FLOW}`);
    await v.button('Lainnya').click();
    await v.button('Buang draf').click();
    await dialog.getByRole('button', { name: 'Buang draf' }).click();
    same('a draft can be thrown away', (await until(async () => (await v.call('GET', `${API}/flow/${FLOW}`)).body.draft, (x) => !x)) ?? null, null);
  });

  title('two people');
  await part('two people', async () => {
    await dewi.call('POST', '/api/people/v1/grant', { startDate: '2026-01-01T00:00:00Z', person: { id: 'usr-sari' }, role: { id: 'admin' } });
    if (split) await new Promise((r) => { setTimeout(r, 5500); }); // so long the front door remembers what somebody may do
    // both are at it, and neither knows of the other: what the engine answers 412 to is no error
    const sari = await at('sari', '/', { expected: [`412 PUT ${API}/flow/${FLOW}/draft`] });
    const [a, b] = [dewi, sari];
    await Promise.all([a.build(FLOW, '?tab=edit&item=approve'), b.build(FLOW, '?tab=edit&item=make-bill')]);
    await a.field('due').locator('input').fill('2');
    await a.kept();
    await b.field('input.subject').locator('.fw-mix').click();
    await b.page.keyboard.press('End');
    await b.page.keyboard.type(' segera');
    await b.kept();
    const both = await until(() => a.draft(FLOW), (d) => /segera/.test(JSON.stringify(stepOf(d, 'make-bill').input.subject)));
    check('two people at different places: both changes are kept, and nobody is asked', stepOf(both, 'approve').due === '2d' && /segera/.test(JSON.stringify(stepOf(both, 'make-bill').input.subject)) && await b.dialog.count() === 0, both);
    await b.build(FLOW, '?tab=edit&item=approve');
    await a.build(FLOW, '?tab=edit&item=approve');
    await a.field('due').locator('input').fill('3');
    await a.kept();
    await b.field('due').locator('input').fill('5');
    await b.dialog.waitFor();
    const words = await b.dialog.innerText();
    check('at the same place it is asked, with who did it', /5 hari/.test(words) && /3 hari/.test(words) && /Dewi Lestari/.test(words), words);
    await b.dialog.getByRole('button', { name: 'Pakai yang ini' }).last().click();
    await b.kept();
    same('and what was chosen goes on', stepOf(await b.draft(FLOW), 'approve').due, '3d');
    await b.close();
  });

  // ── what took its time ──

  title('what took its time');
  await part('not answered', async () => {
    const r = await run(late, is('completed', 'attention', 'undone'), 75_000);
    same('10: nobody answered in time: it goes the way for that', [r.status, r.ended?.as, r.ended?.title], ['completed', 'stopped', 'Pesanan tidak disetujui']);
    await picture(r, { reserve: ['undone', /./], approve: ['done', /./], 'put-back': ['done', /./], 'cancel-order': ['done', /./], 'accept-order': ['off', /./] }, '10: the picture has the way after the time was over');
    check('10: …which stands out, and the answers do not', (await agus.page.locator('.fw-say.is-on').allTextContents()).some((t) => /lewat 1 menit/i.test(t)) && !(await agus.page.locator('.fw-say.is-on').allTextContents()).some((t) => /^Setujui$/.test(t)), await agus.page.locator('.fw-say.is-on').allTextContents());
    await shot(agus.page, 'run-overdue');
  });
  await part('to its end', async () => {
    const r = await run(newcomer.id, is('completed', 'attention', 'undone'), 75_000, 'party.organization');
    same('the flow from nothing comes to its end by itself', [r.status, r.ended?.as, r.steps.map((s) => s.type)], ['completed', 'completed', ['decision', 'approval', 'wait', 'action', 'end']]);
    const bills = await api('GET', '/tmf-api/customerBill/v5/customerBill?limit=100');
    check('…and its bill is there', bills.some((x) => x.taxIncludedAmount?.value === 250_000 && x.relatedParty?.[0]?.partyOrPartyRole?.id === newcomer.id), bills.map((x) => x.taxIncludedAmount));
  });

  if (split) {
    title('a component that stops');
    await part('a component that stops', async () => {
      await dewi.publish(FLOW, { version: 3, note: 'Satu menit' });
      const { pid } = state().processes.find((p) => p.components.includes('stock'));
      forcibly(pid, false);
      const id = await order(1_000_000);
      const tries = await run(id, (r) => r.now.some((n) => n.step === 'reserve'));
      await picture(tries, { reserve: ['here', /./], 'big-order': ['ahead', /./] }, '4: while stock does not answer it is tried again');
      const r = await run(id, is('attention'), 100_000);
      same('4: and then somebody has to look', [r.attention?.step, r.attention?.code], ['reserve', 'no-answer']);
      await picture(r, { reserve: ['stuck', /kali|percobaan/], 'big-order': ['ahead', /Belum sampai/], 'make-bill': ['ahead', /./] }, '4: the step where it is stuck, and what has not come yet');
      await shot(agus.page, 'run-stuck');
    });
  }

  await Promise.all([dewi.close(), budi.close(), agus.close()]);
  check('no request was refused that the portal could have known about, and none went to another site', refused.length === 0, [...new Set(refused)].slice(0, 12));

  // ── the faults ──

  /**
   * Flows nobody could publish, each wrong in as many ways as do not hide one another. What the engine finds is what
   * the page has to say, at the step it is about, with a button that leads to the place.
   */
  async function faults(v) {
    const { page, panel } = v;
    const { contextOf, fixesOf, problemsOf } = await runtime('flow/check.ts');
    const { problemWords, titleOf } = await runtime('flow/say.ts');
    const { WORDS } = await runtime('flow/text.ts');
    const { kindsOf } = await runtime('flow/kinds.ts');
    const { body: catalog } = await v.call('GET', `${API}/catalog`);
    const model = (await api('GET', `${API}/flow/${FLOW}/version/1`)).document;
    const { body: { id } } = await v.call('POST', `${API}/flow`, { title: 'Penuh kesalahan', from: { flow: FLOW, version: 1 } });
    const end = { id: 'done', title: 'Selesai', type: 'end' };
    const when = (field, how) => ({ all: [{ field, ...how }] });
    const cases = {
      'what leads nowhere, and what is empty': (d, s) => {
        d.start.next = 'gone';
        delete d.stop[0].match;
        d.stop.push({ title: 'Lain', event: 'order.productOrder.informationRequired', match: { 'event.id': 'start.id' }, next: 'gone' });
        d.steps.push({ ...end, title: 'Lagi' });
        delete s('make-bill').next;
        s('hold-order').next = 'gone';
        s('big-order').branches = [];
        s('approve').who = { role: 'raja' };
        s('approve').outcomes = [];
        s('accept-order').action = 'order.productOrder.praise';
        s('make-bill').input = { colour: 'merah', amount: { from: 'start.creationDate' }, subject: { from: 'start.productOrderItem.quantity' } };
        s('reserve').retry = { for: '31d' };
        d.steps.push({ id: 'none', title: 'Tanpa aksi', type: 'action', next: 'done' }, { id: 'arrive', title: 'Tunggu', type: 'waitEvent', next: 'done' }, { id: 'arrive2', title: 'Tunggu lagi', type: 'waitEvent', event: 'order.productOrder.stateChanged', next: 'done' }, { id: 'look', title: 'Cari', type: 'find', next: 'done' }, { id: 'look2', title: 'Cari lagi', type: 'find', find: 'order.nothing.find', next: 'done' }, { id: 'other', title: 'Alur lain', type: 'flow', next: 'done' }, { id: 'other2', title: 'Alur lain lagi', type: 'flow', flow: 'tidak-ada', next: 'done' }, { id: 'lines', title: 'Tiap baris', type: 'each', do: 'none', join: 'done' });
      },
      'nothing starts it, nobody decides': (d, s) => { delete d.start.event; delete s('approve').who; },
      'ways that go wrong': (d, s) => {
        d.steps.push({ id: 'alone', title: 'Sendiri', type: 'wait', for: '60w', next: 'done' });
        s('make-bill').next = 'accept-order';
        s('hold-order').next = 'round';
        d.steps.push({ id: 'round', title: 'Berputar', type: 'wait', for: '1d', next: 'round2' }, { id: 'round2', title: 'Berputar lagi', type: 'wait', for: '1d', next: 'round' });
        delete s('accept-order').undo;
        s('make-bill').input.subject = { text: 'Pesanan {steps.approve.note}' };
        delete s('approve').due;
        delete s('approve').overdue;
        delete s('hold-order').title;
      },
      'conditions that make no sense': (d, s) => {
        s('big-order').branches = [
          { title: 'Warna', when: when('start.colour', { is: 'merah' }), next: 'approve' },
          { title: 'Status', when: when('start.state', { atLeast: 3 }), next: 'approve' },
          { title: 'Jumlah', when: when('start.productOrderItem.quantity', { moreThan: 3 }), next: 'approve' },
          { title: 'Pilihan', when: when('start.state', { is: 'lunas' }), next: 'approve' },
          { title: 'Nilai', when: when('start.total', { atLeast: 10_000_000 }), next: 'approve' },
        ];
        delete s('approve').overdue;
        delete d.defaults.refused;
        d.start.event = 'order.productOrder.stateChanged';
      },
      'ways that run together and do not meet': (d, s) => {
        s('accept-order').next = 'both';
        d.steps.push({ id: 'both', title: 'Bersamaan', type: 'parallel', join: 'make-bill', branches: [{ title: 'Satu', next: 'one' }, { title: 'Dua', next: 'two' }, { title: 'Tiga', next: 'three' }] },
          { id: 'one', title: 'Satu', type: 'wait', for: '1d', next: 'cancel-order' }, { id: 'two', title: 'Dua', type: 'wait', for: '1d', next: 'stop-here' }, { id: 'stop-here', title: 'Sampai di sini', type: 'end' },
          { id: 'three', title: 'Tiga', type: 'approval', who: { role: 'manajer-penjualan' }, due: '1d', overdue: { next: 'attention' }, outcomes: [{ id: 'ok', title: 'Ya', next: 'attention' }] });
      },
    };
    const seen = new Set();
    for (const [name, change] of Object.entries(cases)) {
      const document = structuredClone({ ...model, name: id, title: 'Penuh kesalahan' });
      change(document, (x) => stepOf(document, x));
      const { problems } = await v.put(id, document);
      problems.forEach((p) => seen.add(p.code));
      const ctx = contextOf(catalog, document, { kinds: kindsOf([], catalog), currency: 'IDR' });
      const own = problemsOf(ctx, problems, document);
      const lost = problems.filter((p) => !own.some((o) => o.step === p.step && o.code === p.code)).map((p) => `${p.step} ${p.field} ${p.code}`);
      same(`${name}: nothing the engine finds is left out (${problems.length} things)`, lost, []);
      const silent = own.filter((p) => problemWords(ctx, p) === WORDS.wrong.other || /undefined|\[object/.test(problemWords(ctx, p))).map((p) => p.code);
      await v.build(id);
      await page.locator('.fw-warn').click();
      const rows = panel.locator('.fw-wrongs > li');
      const said = await until(() => rows.evaluateAll((all) => all.map((li) => `${li.querySelector('strong').textContent}: ${li.querySelector('p').textContent}`).sort()), (all) => all.length >= own.length);
      same(`${name}: each is on the page, in a sentence, with its step`, [silent, said], [[], own.map((p) => `${p.step ? titleOf(ctx.graph.steps.get(p.step)) : WORDS.wrong.whole}: ${problemWords(ctx, p)}`).sort()]);
      // the button of each leads to its step, and to the field if there is one
      const astray = [];
      for (const [i, p] of own.entries()) {
        const [fix] = fixesOf(ctx, p);
        if (p.level !== 'error' || !fix || fix.change || fix.remove) continue;
        const row = rows.nth(i);
        await row.getByRole('button').first().click();
        const there = await until(() => page.evaluate((field) => {
          const names = [...document.querySelectorAll('.fw-panel [data-field]')].map((x) => x.dataset.field);
          const near = names.filter((x) => x === field || field?.startsWith(`${x}.`)).sort((a, b) => b.length - a.length)[0];
          const on = document.activeElement?.closest('[data-field]')?.dataset.field ?? null;
          return { title: document.querySelector('.fw-panel__head h2')?.textContent, near, on, open: !!document.querySelector('.fw-pop') };
        }, fix.field), (x) => !x.near || x.open || x.on === x.near, 1500);
        const step = p.step ? titleOf(ctx.graph.steps.get(p.step)) : undefined;
        if ((step && there.title !== step) || (there.near && !there.open && there.on !== there.near)) astray.push([p.step, p.field, p.code, there]);
        if (there.open) await page.keyboard.press('Escape');
        await page.locator('.fw-warn').click();
        await rows.first().waitFor();
      }
      same(`${name}: each button leads to where it is`, astray, []);
      await shot(page, `faults-${Object.keys(cases).indexOf(name) + 1}`, false);
    }
    const wanted = ['start-missing', 'id-taken', 'next-missing', 'step-missing', 'branch-missing', 'outcome-missing', 'unreachable', 'no-end', 'loop', 'outside-branch', 'end-in-branch', 'no-join', 'action-missing', 'event-missing', 'find-missing', 'flow-missing',
      'action-gone', 'event-gone', 'find-gone', 'flow-gone', 'input-required', 'input-unknown', 'input-type', 'operator-type', 'field-unknown', 'field-later', 'many-values', 'match-missing', 'undo-open', 'who-missing', 'who-unknown', 'too-long',
      'title-missing', 'maybe-empty', 'refusal-open', 'due-open', 'overdue-open', 'unit-open', 'undo-blocked', 'starts-itself'];
    same(`${wanted.length} kinds of faults were met`, wanted.filter((code) => !seen.has(code)), []);
  }
}
