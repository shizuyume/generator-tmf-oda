// What changes under somebody who has a page open: their session ends, a right is taken away, somebody else changes the
// record they are changing, and (with --split) the orchestrator or a component stops and comes back. What they filled in stays.
import { FLOW, PARTY, PEOPLE, STOCK } from './kit.mjs';

export default async function run({ base, split, values, check, api, part, sleep, enter, go, button, dialog, rows, heading, content, shot, customer, product, named, place, runOf, taskOf, down, again }) {
  await part('a session that ended while a form is open', async () => {
    const page = await enter('rina', '/party-organization/new', { expected: [PARTY, PEOPLE] });
    const name = named('PT Sesi');
    await page.getByLabel(/^Nama/).first().fill(name);
    await page.context().request.delete(`${base}${PEOPLE}/session`); // as if it had run out
    if (split) await sleep(5500);
    const cookies = await page.context().cookies();
    check('the session is over', cookies.length === 0 || (await page.context().request.get(`${base}${PEOPLE}/access`)).status() === 401);
    await dialog(page).getByRole('button', { name: /^Buat/ }).click();
    await page.getByText('Sesi Anda berakhir').waitFor();
    check('one is asked to sign in again where one is', page.url().includes('/party-organization/new'));
    await page.getByLabel('Kata sandi', { exact: true }).fill(values.SEED_PASSWORD);
    await button(page, 'Lanjutkan').click();
    await page.getByText('Sesi Anda berakhir').waitFor({ state: 'hidden' });
    check('and what was filled in is still there', await page.getByLabel(/^Nama/).first().inputValue() === name);
    if (await heading(page, name).count() === 0) await dialog(page).getByRole('button', { name: /^Buat/ }).click();
    await heading(page, name).waitFor();
    check('it is saved, once', (await api('GET', `${PARTY}/organization?name=${encodeURIComponent(name)}`)).length === 1);
    await page.context().close();
  });

  await part('a right taken away while the page is open', async () => {
    await product();
    const page = await enter('budi', '/stock-product-stock', { expected: [STOCK] });
    await rows(page).first().waitFor();
    const admin = await enter('dewi', '/people-role/manajer-penjualan?tab=permissions');
    const box = () => admin.getByRole('checkbox', { name: 'Lihat: Stok', exact: true }).or(admin.getByRole('checkbox', { name: /^Lihat: Stok/ })).first();
    const change = async () => { await box().click(); await button(admin, 'Simpan hak akses').click(); await admin.locator('.lab-toast').first().waitFor(); await sleep(split ? 5500 : 300); };
    await change();
    await page.getByRole('button', { name: /^Muat ulang|^Segarkan/ }).first().click();
    await page.waitForFunction(() => !document.querySelector('.lab-sidebar').textContent.includes('Stok'), undefined, { timeout: 15_000 });
    await heading(page, 'Anda tidak boleh membuka halaman ini').waitFor();
    const text = await page.locator('body').innerText();
    check('after the first refusal it is gone from the menu, and the page says why', text.includes('Hubungi administrator') && (await page.locator('.lab-sidebar').innerText()).includes('Pesanan'), text.slice(0, 600));
    await shot(page, 'live-right-gone');
    await change();
    await go(page, '/stock-product-stock');
    await rows(page).first().waitFor();
    check('given back, it is there again', (await page.locator('.lab-sidebar').innerText()).includes('Stok'));
    await admin.context().close();
    await page.context().close();
  });

  await part('a record somebody else changes in between', async () => {
    const who = await customer();
    const page = await enter('rina', `/party-organization/${who.id}`, { expected: [PARTY] });
    const edit = async () => { await page.locator('.dt-header__actions').getByRole('button', { name: /^Ubah/ }).first().click(); await dialog(page).getByLabel(/^Nama/).first().waitFor(); };
    const kind = () => dialog(page).getByLabel(/^Jenis/).first();
    const save = () => dialog(page).getByRole('button', { name: /^Simpan/ }).click();
    await edit();
    await api('PATCH', `${PARTY}/organization/${who.id}`, { tradingName: 'Maju', organizationType: 'Kontraktor' });
    await dialog(page).getByLabel(/^Nama/).first().fill(`${who.name} Tbk`);
    await save();
    await heading(page, `${who.name} Tbk`).waitFor();
    const both = await api('GET', `${PARTY}/organization/${who.id}`);
    check('two who change different things both have them', both.name === `${who.name} Tbk` && both.tradingName === 'Maju', both);
    await edit();
    await api('PATCH', `${PARTY}/organization/${who.id}`, { organizationType: 'Distributor' });
    await kind().fill('Toko');
    await save();
    const asked = page.locator('.fm-conflict');
    await asked.waitFor();
    const text = await asked.innerText();
    check('the same thing: both values are shown, and one chooses', text.includes('Distributor') && text.includes('Toko'), text);
    await shot(page, 'live-conflict', false);
    await button(page, 'Pakai versi saya').click();
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    const kept = (await api('GET', `${PARTY}/organization/${who.id}`)).organizationType;
    check('and what one chose is kept', kept === 'Toko' && (await content(page)).includes(kept), kept);
    await page.context().close();
  });

  if (split) {
    await part('the orchestrator stops while somebody decides', async () => {
      const order = await place(await customer(), await product({ price: 6_000_000 }), 2);
      const task = await taskOf(order);
      const page = await enter('budi', `/task/${task.id}`, { expected: [FLOW] });
      await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
      down('flow');
      await dialog(page).getByRole('button', { name: 'Setujui', exact: true }).click();
      await dialog(page).getByText('Belum terkirim. Jawaban Anda masih di sini. Tekan lagi setelah tersambung.').waitFor({ timeout: 20_000 });
      check('an answer that was not sent stays where it was', true);
      const rina = await enter('rina', `/order-product-order/${order}`, { expected: [FLOW] });
      await rina.locator('.pr-record--quiet').waitFor({ timeout: 20_000 });
      check('the order is there, and says that its processes cannot be shown now', (await rina.locator('.pr-record--quiet').innerText()).includes('Data pesanan tetap bisa dipakai') && (await content(rina)).includes(order), await rina.locator('.pr-record--quiet').innerText());
      await shot(rina, 'live-orchestrator-down');
      const late = await place(await customer(), await product(), 1);
      await again();
      await dialog(page).getByRole('button', { name: 'Setujui', exact: true }).click();
      const run = await runOf(order, 'completed');
      check('sent again once it is back, it counts once', run.ended?.as === 'completed' && run.steps.filter((s) => s.step === 'approve').length === 1, run.ended);
      check('and an order placed meanwhile gets its process', (await runOf(late, 'completed'))?.ended?.as === 'completed');
      await rina.context().close();
      await page.context().close();
    });

    await part('a component that stops, and comes back', async () => {
      const order = await place(await customer(), await product(), 1);
      await runOf(order, 'completed');
      const page = await enter('rina', '/', { expected: [STOCK] });
      down('stock');
      await go(page, '/stock-product-stock');
      await page.locator('.po-notice').filter({ hasText: 'Bagian Stok sedang tidak bisa dihubungi' }).waitFor();
      check('it is named, once, above everything', await page.locator('.po-notice').count() === 1);
      await go(page, '/order-product-order');
      await rows(page).first().waitFor();
      check('the others go on', (await content(page)).includes(order));
      await shot(page, 'live-component-down');
      await go(page, '/stock-product-stock');
      await page.locator('.po-notice').waitFor();
      await again();
      await rows(page).first().waitFor({ timeout: 40_000 });
      check('back again, its page looks by itself', await page.locator('.po-notice').filter({ hasText: 'tidak bisa dihubungi' }).count() === 0);
      await page.context().close();
    });
  }
}
