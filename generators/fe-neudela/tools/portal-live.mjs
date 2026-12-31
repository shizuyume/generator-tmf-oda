#!/usr/bin/env node
/**
 * The portal of the application Penjualan in a browser, over the services that really run on PostgreSQL: generated and
 * started with `tmfgen solution` as a person does, at the one address people open. What portal-e2e.mjs tries on data in
 * memory is not tried again; this is about what only the services can show: signing in with a password, a temporary one
 * that has to be changed, figures counted in the database, records of every component, a customer and an order made
 * without typing an id, a task whose answer moves its process on, and signing out. Nothing secret may reach the browser,
 * no request may be refused that the portal could have known about, and the console stays clean.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node fe-neudela/tools/portal-live.mjs    everything in one process
 *   … portal-live.mjs --split          party and stock in processes of their own behind the front door
 *   … --shots <folder>                 keeps screenshots to look at
 *
 * The people are those of its examples, with the rights identity.grants gives their roles.
 *
 * The database has to be disposable and its name has to end with _test: everything in it is removed. Needs Go,
 * documents/, psql, and the packages of neudela-lab, which are lent to the portal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { secretsOf } from '../../shared/solution/env.mjs';
import { forcibly, liveApp, needsAll, secret, sleep } from './portalLiveKit.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const split = args.includes('--split');
needsAll();
const { startBrowser } = await import('./portalE2eKit.mjs');
const live = liveApp({ folder: 'portal-live', split });
const { app, base, OUT, link, values, results, check, part, tmfgen, state, start, stop, api } = live;

live.generate();
const without = tmfgen('run', app, '--broker', 'none');
check('without its packages run says which command installs them, and downloads nothing', without.code !== 0 && /npm ci --prefix /.test(without.out) && !fs.existsSync(link), without.out);
live.lend();

let browser;
try {
  const first = await start('--seed');
  check('run builds the portal, and starts what was asked for', /membangun portal/.test(first) && state().processes.length === (split ? 4 : 1), first);
  browser = await startBrowser({ shots: option('--shots') });
  await story(browser);
  check('no error in the browser', browser.faults.length === 0, [...new Set(browser.faults)].join(' | '));
  await stop();
  const again = await start();
  check('a second run builds and compiles nothing', !/membangun|mengompilasi/.test(again), again);
  await stop();
} catch (err) {
  live.failed(err);
} finally {
  await browser?.stop();
}
console.log(`\n${results.passed} passed, ${results.failed} failed (${split ? 'party and stock apart, behind the front door' : 'one process'})`);
console.log(results.failed ? 'the portal does not work as it should over these services' : 'all live portal checks passed');
process.exit(results.failed ? 1 : 0);

// ── the story ──

async function story({ visit, shot }) {
  const { received, refused, open, signIn, enter } = live.people({ visit });
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const rows = (page) => page.locator('.lt-table[aria-busy="false"] tbody tr');
  const heading = (page, name) => page.getByRole('heading', { level: 1, name });
  const content = (page) => page.locator('.lab-content').innerText();
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.lab-content [aria-busy="true"]'));
  const go = async (page, route) => { await page.goto(base + route); await page.locator('.lab-shell').waitFor(); };
  const at = (page) => page.url().slice(base.length);
  const choose = async (page, group, name) => { await page.getByRole('group', { name: group }).locator('button, [tabindex]').first().click(); await page.getByRole('option', { name, exact: true }).click(); };
  const pick = async (page, group, text) => {
    const box = page.getByRole('group', { name: group }).getByRole('combobox').first();
    await box.click();
    await box.fill(text);
    await page.getByRole('option', { name: new RegExp(text) }).first().click();
  };

  // ── what is there before ──

  const dated = { lifecycleStatus: 'Active', lastUpdate: '2026-01-05T02:00:00Z' };
  const price = await api('POST', '/tmf-api/productCatalogManagement/v5/productOfferingPrice', { '@type': 'ProductOfferingPrice', name: 'Harga modem', priceType: 'oneTime', price: { unit: 'IDR', value: 850000 }, ...dated });
  const modem = await api('POST', '/tmf-api/productCatalogManagement/v5/productOffering', { '@type': 'ProductOffering', name: 'Modem Fiber X1', isSellable: true, productOfferingPrice: [{ '@type': 'ProductOfferingPriceRef', id: price.id, name: price.name }], ...dated });
  await api('POST', '/tmf-api/stock/v4/productStock', { name: 'Gudang utama', productStockStatusType: 'available', productStockLevel: { amount: 40, units: 'pcs' }, minStockLevel: { amount: 50, units: 'pcs' }, stockedProduct: { productOffering: { id: modem.id, name: modem.name } } });
  const hotel = await api('POST', '/tmf-api/partyManagement/v5/organization', { '@type': 'Organization', name: 'Hotel Puri Asri', organizationType: 'Perhotelan' });
  const large = await api('POST', '/tmf-api/productOrdering/v5/productOrder', {
    '@type': 'ProductOrder',
    relatedParty: [{ '@type': 'RelatedPartyRefOrPartyRoleRef', role: 'Customer', partyOrPartyRole: { '@type': 'PartyRef', '@referredType': 'Organization', id: hotel.id, name: hotel.name } }],
    productOrderItem: [{ '@type': 'ProductOrderItem', id: '1', action: 'add', quantity: 15, productOffering: { '@type': 'ProductOfferingRef', id: modem.id, name: modem.name } }],
    orderTotalPrice: [{ '@type': 'OrderPrice', priceType: 'nonRecurring', price: { '@type': 'Price', taxIncludedAmount: { unit: 'IDR', value: 12_750_000 } } }],
  }, 'portal-live-large');
  const runOf = async (order) => (await api('GET', `/api/flow/v1/run?about=${encodeURIComponent(`order.productOrder/${order}`)}`))[0];

  // ── the front door ──

  console.log('\nthe front door');
  await part('the front door', async () => {
    const page = await fetch(base);
    const html = await page.text();
    check('the portal is at the address of the application, with its security headers', page.status === 200 && /<title>Penjualan<\/title>/.test(html) && /default-src 'self'/.test(page.headers.get('content-security-policy') ?? '') && page.headers.get('x-frame-options') === 'DENY', [page.status, html.slice(0, 200)]);
    const deep = await fetch(`${base}/order-product-order`);
    const old = await fetch(`${base}/assets/of-an-older-build.js`);
    check('an address of a page is the app, a file that is not there is none', deep.status === 200 && (await deep.text()) === html && old.status === 404, [deep.status, old.status]);
    const nobody = await fetch(`${base}/tmf-api/productOrdering/v5/productOrder`);
    check('and nothing of a component is there for nobody', nobody.status === 401 && (await nobody.json()).problem === 'session', nobody.status);
  });

  console.log('\nsigning in');
  await part('signing in', async () => {
    const page = await open('/task', { expected: ['/api/people/v1/session'] });
    await signIn(page, 'budi', 'not-the-password');
    await page.getByText('Nama login atau kata sandi salah.').waitFor();
    check('a wrong password is said', true);
    await signIn(page, 'budi');
    await heading(page, 'Tugas saya').waitFor();
    check('the right one leads to the page one wanted', at(page).startsWith('/task'), at(page));
    check('no script can read what keeps somebody signed in', (await page.evaluate(() => document.cookie)) === '' && !(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes('usr-'));
    await page.context().close();
  });

  await part('a temporary password', async () => {
    const admin = await enter('dewi', '/people-person');
    await rows(admin).filter({ hasText: 'Nita Permata' }).click();
    await heading(admin, 'Nita Permata').waitFor();
    await settled(admin);
    const make = admin.locator('.dt-header__actions').getByRole('button', { name: 'Buat kata sandi sementara' }).or(admin.getByRole('menuitem', { name: 'Buat kata sandi sementara' })).first();
    if (!(await make.isVisible())) await admin.locator('.rs-more button').first().click();
    await make.click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Buat kata sandi sementara' }).click();
    await dialog.locator('.rs-password code').waitFor();
    const given = (await dialog.locator('.rs-password code').innerText()).trim();
    check('an administrator gives somebody a password for once', given.length >= 8, given.length);
    await admin.context().close();

    const page = await open('/');
    await signIn(page, 'nita', given);
    await page.getByRole('heading', { name: 'Buat kata sandi Anda' }).waitFor();
    check('with it one has to choose one of their own first', await page.locator('.lab-shell').count() === 0);
    const own = secret('own');
    await page.getByLabel('Kata sandi baru', { exact: true }).fill(own);
    await page.getByLabel('Ulangi kata sandi baru').fill(own);
    await button(page, 'Simpan kata sandi').click();
    await page.getByText('Akses Anda belum diatur').waitFor();
    check('and is in; somebody without a role is told so', true);
    await shot(page, 'live-no-role');
    await page.context().close();
  });

  // ── somebody who sells ──

  console.log('\nsomebody who sells');
  const customer = 'PT Maju Portal';
  let small;
  await part('a customer, and an order for them', async () => {
    const page = await enter('rina', '/party-organization/new');
    await page.getByLabel(/^Nama/).first().fill(customer);
    await page.getByRole('dialog').getByRole('button', { name: /^Buat/ }).click();
    await heading(page, customer).waitFor();
    check('a customer is made', true);
    await go(page, '/order-product-order/new');
    await pick(page, 'Pelanggan', customer);
    await pick(page, 'Barang', 'Modem Fiber X1');
    await page.getByLabel(/^Jumlah/).first().fill('2');
    await page.getByLabel(/^Nilai pesanan/).first().fill('1700000');
    await shot(page, 'live-new-order', false);
    await page.getByRole('dialog').getByRole('button', { name: 'Buat pesanan' }).click();
    await heading(page, /^ORD-\d{6}-\d{5}$/).waitFor();
    small = await heading(page, /^ORD-/).innerText();
    await settled(page);
    const text = await content(page);
    check('an order for them, chosen by name, opens with a number of its own', text.includes(customer) && text.includes('Modem Fiber X1') && /Rp\s1\.700\.000/.test(text), text.slice(0, 600));
    check('and everything filled in was kept', !(await page.locator('body').innerText()).includes('tidak menyimpan'), await page.locator('.lab-toast').allInnerTexts());
    await page.locator('.dt-header .neuron-badge', { hasText: 'Disetujui' }).waitFor({ timeout: 40_000 });
    check('its process goes on while one looks: a small order is accepted by itself', true);
    await shot(page, 'live-order');
    await page.context().close();
  });

  await part('the first page', async () => {
    const page = await enter('rina');
    await settled(page);
    await page.waitForFunction((name) => document.querySelector('.lab-content').textContent.includes(name), customer);
    const [orders, bills] = await Promise.all([api('GET', '/tmf-api/productOrdering/v5/productOrder/stats?date=creationDate&per=day&last=30&sum=total'), api('GET', '/tmf-api/customerBill/v5/customerBill/stats?date=billDate&per=day&last=30&sum=taxIncludedAmount')]);
    const figure = async (title) => (await page.locator('.fg-metric').filter({ hasText: title }).locator('.fg-metric__value').innerText()).trim();
    check('it counts what is in the database', Number(await figure('Pesanan masuk')) === orders.count && orders.count >= 2 && Number(orders.sum) >= 14_450_000 && /^Rp\s14/.test(await figure('Nilai penjualan')), [orders, await figure('Pesanan masuk'), await figure('Nilai penjualan')]);
    check('also what was billed', bills.count >= 1 && !/Rp\s0$/.test(await figure('Ditagihkan')), [bills, await figure('Ditagihkan')]);
    const text = await content(page);
    check('the best customers and what runs out', text.includes('Hotel Puri Asri') && text.includes('Gudang utama'), text);
    check('no block has failed', !/Coba lagi/.test(text), text);
    await shot(page, 'live-home');
    await page.context().close();
  });

  await part('lists and records', async () => {
    const page = await enter('rina');
    const links = await page.locator('.lab-sidebar a').evaluateAll((all) => all.map((a) => [a.textContent.trim(), new URL(a.href).pathname]));
    const lists = links.filter(([, to]) => /^\/(party|catalog|order|stock|bill)-/.test(to));
    check('the menu has the lists of every component', new Set(lists.map(([, to]) => to.split('-')[0])).size === 5, links);
    for (const [label, to] of lists) {
      await part(label, async () => {
        await go(page, to);
        await rows(page).first().waitFor();
        await rows(page).first().click();
        await page.waitForFunction((was) => window.location.pathname !== was, to);
        await heading(page, /.+/).waitFor();
        await settled(page);
        const text = await content(page);
        check(`${label}: a list, and a record of it`, !/[0-9a-f]{8}-[0-9a-f]{4}-|\{"|@type|undefined|\[object/.test(text) && !/Coba lagi/.test(text), text.slice(0, 500));
      });
    }
    await go(page, '/search?q=portal');
    await page.waitForFunction(() => document.querySelectorAll('.po-found .dt-card').length >= 2);
    check('one search over all of them', (await content(page)).includes(customer) && !/tidak bisa dicari/.test(await content(page)), await content(page));
    await page.context().close();
  });

  // ── somebody who decides ──

  console.log('\nsomebody who decides');
  await part('my tasks', async () => {
    const page = await enter('budi', '/');
    const task = page.locator('.pr-home__row').filter({ hasText: large.id });
    await task.waitFor({ timeout: 30_000 });
    check('what waits for a decision is on the first page', /Rp\s12\.750\.000/.test(await task.innerText()), await task.innerText());
    await task.getByRole('link').click();
    await button(page, 'Setujui').first().waitFor();
    const text = await content(page);
    check('with what it is about, and what each answer leads to', text.includes('Hotel Puri Asri') && text.includes('Modem Fiber X1') && text.includes('Pesanan diterima, lalu tagihan diterbitkan'), text);
    await shot(page, 'live-task');
    await button(page, 'Setujui').first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Setujui', exact: true }).click();
    await page.getByText(/Anda sudah memutuskan: Setujui/).first().waitFor();
    let run;
    for (let i = 0; i < 150 && run?.status !== 'completed'; i += 1) { run = await runOf(large.id); await sleep(200); }
    check('the answer moves its process on, to its end', run.status === 'completed' && run.ended?.as !== 'stopped', run);
    await page.context().close();
  });
  await part('the process of a task', async () => {
    const page = await enter('budi', `/order-product-order/${large.id}`);
    await page.locator('.dt-header .neuron-badge', { hasText: 'Disetujui' }).waitFor();
    await page.getByRole('tab', { name: /^Proses/ }).click();
    await page.getByText('Pesanan sampai tagihan').first().waitFor();
    check('the order says which process it went through', true);
    await go(page, '/run');
    await page.locator('.lab-content').getByText(large.id).first().click();
    await page.getByText('Terbitkan tagihan').first().waitFor();
    const text = await content(page);
    check('and who decided what, step by step', text.includes('Setujui, Budi Santoso') && text.includes('Pesan stok'), text);
    await shot(page, 'live-process');
    await page.context().close();
  });

  // ── somebody who gives rights ──

  console.log('\nsomebody who gives rights');
  await part('rights', async () => {
    const admin = await enter('dewi', '/people-role/manajer-penjualan?tab=permissions');
    await admin.getByRole('table').waitFor();
    const table = await admin.getByRole('table').innerText();
    check('one matrix over every component', ['Pelanggan', 'Katalog', 'Pesanan', 'Stok', 'Tagihan', 'Alur', 'Pengguna'].every((t) => table.includes(t)), table.slice(0, 900));
    await shot(admin, 'live-matrix');
    const budi = await enter('budi');
    const menu = () => budi.locator('.lab-sidebar').innerText();
    check('who may not read bills is not led to them', !(await menu()).includes('Tagihan') && (await menu()).includes('Pesanan'), await menu());
    await admin.getByRole('checkbox', { name: 'Lihat: Tagihan', exact: true }).click();
    await button(admin, 'Simpan hak akses').click();
    await admin.locator('.lab-toast').first().waitFor();
    if (split) await sleep(5500); // so long the front door remembers what somebody may do
    await go(budi, '/bill-customer-bill');
    await rows(budi).first().waitFor();
    check('a box ticked in it, and they are there', (await menu()).includes('Tagihan'), await menu());
    await admin.context().close();
    await budi.context().close();
  });

  // ── leaving ──

  console.log('\nleaving');
  await part('signing out', async () => {
    const page = await enter('budi');
    const cookies = await page.context().cookies();
    await page.getByRole('button', { name: /^Akun / }).click();
    await page.getByRole('menuitem', { name: 'Keluar' }).or(button(page, 'Keluar')).first().click();
    await page.getByLabel('Nama login').waitFor();
    check('signing out leads to where one signs in', true);
    const old = await fetch(`${base}/api/people/v1/access`, { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
    check('and the session is over in the service as well, for whoever kept the cookie', cookies.length > 0 && cookies.every((c) => c.httpOnly) && old.status === 401, [cookies.map((c) => c.name), old.status]);
    await page.context().close();
  });

  if (split) {
    console.log('\na component that stops');
    await part('a component that stops', async () => {
      const page = await enter('rina', '/', { expected: ['/tmf-api/stock/'] });
      const { pid } = state().processes.find((p) => p.components.includes('stock'));
      forcibly(pid, false);
      await go(page, '/stock-product-stock');
      await page.locator('.po-notice').filter({ hasText: 'Bagian Stok sedang tidak bisa dihubungi' }).waitFor();
      check('it is named, once, above everything', true);
      await go(page, '/order-product-order');
      await rows(page).first().waitFor();
      check('the others go on', (await content(page)).includes(large.id));
      await shot(page, 'live-component-down');
      await page.context().close();
    });
  }

  // ── what the browser got ──

  console.log('\nwhat the browser got');
  const hidden = secretsOf(values);
  const leaks = received.filter(([, text]) => hidden.some((s) => text.includes(s)) || /\beyJ[\w-]{8,}\.eyJ/.test(text) || /postgres(ql)?:\/\//.test(text)).map(([url]) => url);
  const dist = path.join(OUT, 'portal', 'dist');
  const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  const built = files.filter((f) => { const text = fs.readFileSync(f, 'latin1'); return hidden.some((s) => text.includes(s)) || text.includes(OUT) || text.includes(OUT.split(path.sep).join('/')); });
  check(`no secret, no token and no address of the database in ${received.length} answers and ${files.length} files`, received.length > 50 && !leaks.length && !built.length, [...new Set(leaks), ...built]);
  check('no request was refused that the portal could have known about, and none went to another site', refused.length === 0, [...new Set(refused)].slice(0, 12));
}
