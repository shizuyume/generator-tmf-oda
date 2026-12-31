// Selling by hand, without typing an id: a price, a product that has it, some of it in stock, a customer, and an order
// that the front door works out; its process goes on while one looks. Then the figures of the first page, the list and a
// record of every component, and one search over all of them.
import { BILL, ORDER } from './kit.mjs';

export default async function run({ check, api, part, enter, go, pick, choose, rows, heading, dialog, content, settled, toast, shot, named, customer, product, place, runOf }) {
  const thing = named('Router Meja');
  const who = named('PT Maju Portal');
  await part('a product with its price', async () => {
    const page = await enter('dewi', '/catalog-product-offering-price/new');
    const save = (name) => dialog(page).or(page.locator('.lab-content')).getByRole('button', { name }).last();
    await page.getByLabel(/^Nama/).first().fill(`Harga ${thing}`);
    await page.getByLabel(/^Harga \(/).first().fill('725000');
    await choose(page, /^Cara bayar/, 'Sekali bayar');
    await choose(page, /^Status/, 'Aktif');
    await shot(page, 'live-price', false);
    await save(/^Buat/).click();
    await heading(page, `Harga ${thing}`).waitFor();
    check('a price is made', /Rp\s725\.000/.test(await content(page)), await content(page));

    await go(page, '/catalog-product-offering/new');
    await page.getByLabel(/^Nama/).first().fill(thing);
    await choose(page, /^Status/, 'Aktif');
    await page.getByRole('button', { name: /^Tambah harga/ }).click();
    const said = await pick(page, 'Harga', `Harga ${thing}`);
    await shot(page, 'live-product', false);
    await save(/^Buat/).click();
    await heading(page, thing).waitFor();
    await settled(page);
    check('and attached to a product, chosen by name', /Rp\s725\.000/.test(said) && (await content(page)).includes('Harga'), [said, await toast(page)]);
    await go(page, '/stock-product-stock/new');
    await pick(page, 'Barang', thing);
    await page.getByLabel(/^Nama/).first().fill(`Gudang ${thing}`);
    await page.getByLabel(/^Jumlah tersedia/).first().fill('40');
    await choose(page, /^Status/, 'Tersedia');
    await shot(page, 'live-stock', false);
    await save(/^Buat/).click();
    await heading(page, `Gudang ${thing}`).waitFor();
    check('there is some of it in stock', true);
    await page.context().close();
  });

  await part('a customer, and an order for them', async () => {
    const page = await enter('rina', '/party-organization/new');
    await page.getByLabel(/^Nama/).first().fill(who);
    await dialog(page).getByRole('button', { name: /^Buat/ }).click();
    await heading(page, who).waitFor();
    check('a customer is made', true);
    await go(page, '/order-product-order/new');
    await pick(page, 'Pelanggan', who);
    const offered = await pick(page, 'Barang', thing);
    check('what a product costs is said where it is chosen', /Rp\s725\.000/.test(offered), offered);
    check('nobody is asked what it comes to', await page.getByLabel(/^Nilai pesanan/).count() === 0);
    await page.getByLabel(/^Jumlah/).first().fill('2');
    await page.locator('.po-reckoned dd').filter({ hasText: /Rp\s1\.450\.000/ }).waitFor();
    check('it is worked out while it is filled in', true);
    await shot(page, 'live-new-order', false);
    await dialog(page).getByRole('button', { name: 'Buat pesanan' }).click();
    await heading(page, /^ORD-\d{6}-\d{5}$/).waitFor();
    await settled(page);
    const text = await content(page);
    check('an order for them, chosen by name, opens with a number of its own', text.includes(who) && text.includes(thing) && /Rp\s1\.450\.000/.test(text), text.slice(0, 600));
    check('and everything filled in was kept', !(await page.locator('body').innerText()).includes('tidak menyimpan'), await page.locator('.lab-toast').allInnerTexts());
    await page.locator('.dt-header .neuron-badge', { hasText: 'Disetujui' }).waitFor({ timeout: 40_000 });
    check('its process goes on while one looks: a small order is accepted by itself', true);
    await shot(page, 'live-order');
    await page.context().close();
  });

  await part('a product without a price', async () => {
    const dated = { lifecycleStatus: 'Active', lastUpdate: new Date().toISOString() };
    const free = named('Tanpa harga');
    await api('POST', '/tmf-api/productCatalogManagement/v5/productOffering', { '@type': 'ProductOffering', name: free, isSellable: true, ...dated });
    const page = await enter('rina', '/order-product-order/new', { expected: ['/bff/do/place-order'] });
    await pick(page, 'Pelanggan', who);
    await pick(page, 'Barang', free);
    await page.getByLabel(/^Jumlah/).first().fill('1');
    await page.locator('.po-reckoned').getByText('Barang ini belum punya harga.').waitFor();
    await dialog(page).getByRole('button', { name: 'Buat pesanan' }).click();
    await page.waitForFunction(() => document.querySelector('[role="dialog"]').innerText.split('Barang ini belum punya harga.').length > 2).catch(() => {});
    const after = await dialog(page).innerText();
    await shot(page, 'live-no-price', false);
    check('it is said before and after sending, and the form stays as it was filled in', after.split('Barang ini belum punya harga.').length > 2 && (await page.getByLabel(/^Jumlah/).first().inputValue()) === '1', after);
    await page.context().close();
  });

  await part('the first page', async () => {
    const low = await product({ stock: 5, least: 50 });
    const large = await customer();
    await runOf(await place(large, low, 2, 9_000_000), 'completed');
    const page = await enter('rina');
    await settled(page);
    await page.waitForFunction((name) => document.querySelector('.lab-content').textContent.includes(name), large.name);
    const [orders, bills] = await Promise.all([api('GET', `${ORDER}/productOrder/stats?date=creationDate&per=day&last=30&sum=total`), api('GET', `${BILL}/customerBill/stats?date=billDate&per=day&last=30&sum=taxIncludedAmount`)]);
    const figure = async (title) => (await page.locator('.fg-metric').filter({ hasText: title }).locator('.fg-metric__value').innerText()).trim();
    const digits = (s) => s.replace(/\D/g, '');
    check('it counts what is in the database', Number(await figure('Pesanan masuk')) === orders.count && orders.count >= 2 && Number(orders.sum) >= 10_450_000 && digits(String(orders.sum)).startsWith(digits(await figure('Nilai penjualan')).slice(0, 2)), [orders, await figure('Pesanan masuk'), await figure('Nilai penjualan')]);
    check('also what was billed', bills.count >= 2 && !/Rp\s0$/.test(await figure('Ditagihkan')), [bills, await figure('Ditagihkan')]);
    const text = await content(page);
    check('the best customers and what runs out', text.includes(large.name) && text.includes(`Gudang ${low.name}`), text);
    check('no block has failed', !/Coba lagi/.test(text), text);
    await shot(page, 'live-home');
    await page.context().close();
  });

  await part('lists and records', async () => {
    const page = await enter('rina');
    const links = await page.locator('.lab-sidebar a').evaluateAll((all) => all.map((a) => [a.textContent.trim(), new URL(a.href).pathname]));
    const lists = links.filter(([, to]) => /^\/(party|catalog|order|stock|bill)-/.test(to));
    check('the menu has the lists of every component', new Set(lists.map(([, to]) => to.split('-')[0])).size === 5, links);
    await api('POST', '/tmf-api/partyManagement/v5/individual', { '@type': 'Individual', givenName: 'Ratna', familyName: named('Uji') });
    await api('POST', '/tmf-api/productCatalogManagement/v5/category', { '@type': 'Category', name: named('Jaringan'), lifecycleStatus: 'Active', lastUpdate: new Date().toISOString() });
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
    await go(page, `/search?q=${encodeURIComponent('Maju Portal')}`);
    await page.waitForFunction(() => document.querySelectorAll('.po-found .dt-card').length >= 2);
    check('one search over all of them', (await content(page)).includes(who) && !/tidak bisa dicari/.test(await content(page)), await content(page));
    await page.context().close();
  });
}
