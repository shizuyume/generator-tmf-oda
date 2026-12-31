// Goods asked for by hand, without typing an id: what they come to is worked out at the front door. The head sends the
// purchase back, it is corrected and submitted again, agreed to, sent, and received, and then there is more in stock.
import { BUY } from './kit.mjs';

export default async function run({ check, api, part, enter, go, pick, heading, dialog, content, settled, shot, supplier, good, stock, taskOf, inStatus, purchaseAt, decide, toast }) {
  const from = await supplier();
  const thing = await good({ price: 725_000 });
  let order;
  const badge = (page, text) => page.locator('.dt-header .neuron-badge', { hasText: text }).waitFor({ timeout: 40_000 });
  const answer = async (page, name, note) => {
    await page.locator('.pr-decide').getByRole('button', { name }).click();
    if (note) await dialog(page).getByRole('textbox').fill(note);
    await dialog(page).getByRole('button', { name: name.replace('…', ''), exact: true }).click();
    await page.getByText(/Anda sudah memutuskan/).first().waitFor();
  };

  await part('asking for goods', async () => {
    const page = await enter('sinta', '/procurement-purchase-order/new');
    await pick(page, 'Pemasok', from.name);
    await page.getByLabel(/^Keperluan/).first().fill('Kursi ruang rapat');
    const offered = await pick(page, 'Barang', thing.name);
    check('a supplier of another component and goods are chosen by name', offered.includes(thing.name), offered);
    check('nobody is asked what it comes to, or for a code', await page.getByLabel(/^Nilai pembelian/).count() === 0 && await page.getByLabel(/^Kode barang/).count() === 0);
    await page.getByLabel(/^Jumlah/).first().fill('4');
    await page.locator('.po-reckoned dd').filter({ hasText: /2[.,]900[.,]000/ }).waitFor();
    await shot(page, 'live-b-new', false);
    await dialog(page).or(page.locator('.lab-content')).getByRole('button', { name: 'Ajukan pembelian' }).last().click();
    await heading(page, /^PO-\d{6}-\d{4}$/).waitFor();
    await settled(page);
    order = { name: await heading(page, /^PO-/).innerText(), id: page.url().split('/').pop().split('?')[0] };
    const text = await content(page);
    check('it opens with a number of its own, and says from whom and what for', text.includes(from.name) && text.includes('Kursi ruang rapat') && /2[.,]900[.,]000/.test(text), text.slice(0, 700));
    await page.locator('.pr-record').getByText(/Menunggu/).waitFor({ timeout: 20_000 });
    check('and where its process is', /Persetujuan kepala bagian/i.test(await page.locator('.pr-record').innerText()));
    check('it cannot be changed any more', await page.getByRole('button', { name: 'Ubah', exact: true }).count() === 0);
    await shot(page, 'live-b-order');
    await page.context().close();
  });

  await part('sent back, and corrected', async () => {
    const task = await taskOf(order.id, 'Persetujuan kepala bagian');
    const budi = await enter('budi', `/task/${task.id}`);
    await budi.locator('.pr-decide').waitFor();
    const text = await content(budi);
    check('the head sees what it is about', text.includes(from.name) && text.includes(thing.name) && text.includes('Kursi ruang rapat'), text);
    await answer(budi, 'Minta perbaikan…', 'Tiga saja cukup');
    await budi.context().close();
    await inStatus(order.id, 'revision');

    const page = await enter('sinta', `/procurement-purchase-order/${order.id}`);
    await badge(page, 'Perlu diperbaiki');
    check('who asked for it reads what to correct', (await content(page)).includes('Tiga saja cukup'));
    const change = page.locator('.dt-header__actions').getByRole('button', { name: 'Ubah', exact: true }).or(page.getByRole('menuitem', { name: 'Ubah', exact: true })).first();
    if (!(await change.isVisible())) await page.locator('.rs-more button').first().click();
    await change.click();
    const form = dialog(page).or(page.locator('.lab-content'));
    await form.getByLabel(/^Jumlah/).first().fill('3');
    await form.getByLabel(/^Nilai pembelian/).first().fill('2175000');
    await form.getByRole('button', { name: /^Simpan/ }).last().click();
    await page.locator('.lab-toast').first().waitFor();
    check('and can change it now', Number((await purchaseAt(order.id)).line[0].quantity) === 3, [await toast(page), await purchaseAt(order.id)]);
    await page.getByRole('button', { name: 'Ajukan lagi', exact: true }).first().click();
    if (await dialog(page).count()) await dialog(page).getByRole('button', { name: 'Ajukan lagi', exact: true }).click();
    await badge(page, 'Diajukan');
    check('submitted again', true);
    await page.context().close();
  });

  await part('agreed to, sent, and received', async () => {
    await decide('budi', order.id, 'Persetujuan kepala bagian', 'approved');
    await inStatus(order.id, 'sent');
    const page = await enter('joko', `/procurement-purchase-order/${order.id}`);
    await badge(page, 'Dikirim ke pemasok');
    await page.getByRole('button', { name: 'Terima barang', exact: true }).first().click();
    if (await dialog(page).count()) await dialog(page).getByRole('button', { name: 'Terima barang', exact: true }).click();
    await badge(page, 'Barang diterima');
    check('received with one button', await stock(thing) === 3, await stock(thing));
    await shot(page, 'live-b-received');
    await go(page, `/procurement-item/${thing.id}`);
    await heading(page, thing.name).or(heading(page, thing.code)).first().waitFor();
    await settled(page);
    check('and the goods say how many there are', /Jumlah di gudang\s+3\b/.test((await content(page)).replace(/\s+/g, ' ')), await content(page));
    await page.context().close();
  });

  await part('what belongs together', async () => {
    const page = await enter('sinta', `/supplier-organization/${from.id}`);
    await heading(page, from.name).waitFor();
    await page.getByRole('tab', { name: /^Pembelian/ }).click();
    await page.getByText(order.name).first().waitFor();
    check('a supplier has a tab with what was bought there', true);
    await go(page, '/search');
    await page.getByRole('searchbox').or(page.getByRole('textbox')).last().fill(order.name);
    await page.getByRole('link', { name: new RegExp(order.name) }).first().waitFor();
    check('the search finds a purchase by its number', true);
    await page.context().close();
    check('and the API has it as everybody saw it', (await api('GET', `${BUY}/purchaseOrder/${order.id}`)).status === 'received');
  });
}
