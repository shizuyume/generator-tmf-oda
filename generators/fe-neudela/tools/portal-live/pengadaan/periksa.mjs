// What came in is checked where it is, on a phone; whoever is over the officer agrees; and the process of the purchase
// shows all of it, with the wait for complaints that comes after.
import { FLOW } from './kit.mjs';

export default async function run({ check, api, until, part, enter, button, dialog, content, settled, shot, supplier, good, arrived }) {
  const thing = await good();
  const order = await arrived(await supplier(), thing, 5);
  const question = (page, text) => page.locator('[data-question]').filter({ hasText: text }).first();
  const main = (page) => page.locator('.fi-bar .neuron-btn--primary').or(page.locator('.neuron-btn--primary')).last();
  /** From the first page to the record, and from there to its form. */
  const opens = async (page, how) => {
    const task = page.getByRole('link', { name: new RegExp(thing.code) }).first();
    await task.waitFor({ timeout: 30_000 });
    await task.click();
    await page.getByRole('button', { name: how, exact: true }).click();
  };

  await part('the check, on a phone', async () => {
    const page = await enter('wawan', '/', { width: 'phone' });
    await page.getByRole('link', { name: new RegExp(thing.code) }).first().waitFor({ timeout: 30_000 });
    check('the officer has it on the first page, by what is to be checked', true);
    await shot(page, 'live-b-tasks-phone', false);
    await opens(page, 'Kerjakan');
    await page.getByRole('button', { name: 'Mulai kerjakan' }).click();
    await question(page, 'Barang sesuai pesanan').getByText('Lulus', { exact: true }).or(question(page, 'Barang sesuai pesanan').getByText(/^(Sesuai|Ya|Baik)$/)).first().click();
    await question(page, 'Jumlah yang dihitung').getByRole('textbox').fill('5');
    await shot(page, 'live-b-fill-phone', false);
    await main(page).click();
    await page.locator('.fi-complete').waitFor();
    await button(page, 'Kirim').click();
    await button(dialog(page), 'Kirim').click();
    await page.locator('.fi-banner', { hasText: 'Terkirim' }).waitFor();
    check('filled in and sent', true);
    await page.context().close();
  });

  await part('looked at by somebody else', async () => {
    const page = await enter('cika', '/');
    await opens(page, 'Periksa');
    await button(page, 'Setujui').click();
    await button(dialog(page), 'Setujui').click();
    await page.locator('.fi-banner', { hasText: 'Disetujui' }).waitFor();
    check('agreed to', true);
    await page.context().close();
  });

  await part('the process of the purchase', async () => {
    const [run] = await until(() => api('GET', `${FLOW}/run?about=${encodeURIComponent(`procurement.purchaseOrder/${order.id}`)}&flow=pembelian-barang`), ([r]) => r?.now?.some((n) => n.title === 'Masa keluhan'));
    check('it goes on to the wait for complaints', run?.now?.[0]?.title === 'Masa keluhan', run);
    const page = await enter('agus', `/run/${run.id}`);
    await page.getByText('Masa keluhan').first().waitFor();
    await settled(page);
    const text = await content(page);
    check('and who looks after the processes sees every step of it', ['Persetujuan kepala bagian', 'Kirim ke pemasok', 'Tunggu barang datang', 'Siapkan tempat di gudang', 'Periksa setiap barang'].every((t) => text.includes(t)), text);
    await shot(page, 'live-b-process');
    await page.context().close();
  });
}
