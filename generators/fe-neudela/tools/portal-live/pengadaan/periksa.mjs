// What came in is checked where it is, on a phone; whoever is over the officer agrees; and the process of the purchase
// shows all of it, with the wait for complaints that comes after.
import { FLOW } from './kit.mjs';

export default async function run({ check, api, until, part, enter, dialog, content, settled, shot, supplier, good, arrived }) {
  const thing = await good();
  const order = await arrived(await supplier(), thing, 5);
  const question = (page, text) => page.locator('.fi-question').filter({ hasText: text });

  await part('the check, on a phone', async () => {
    const page = await enter('wawan', '/', { width: 'phone' });
    const task = page.locator('.fi-task').filter({ hasText: thing.code }).or(page.getByRole('link', { name: new RegExp(thing.code) })).first();
    await task.waitFor({ timeout: 30_000 });
    check('the officer has it on the first page', true);
    await shot(page, 'live-b-tasks-phone', false);
    await task.click();
    await page.getByRole('button', { name: /^Mulai/ }).first().click();
    await question(page, 'Barang sesuai pesanan').first().waitFor();
    await question(page, 'Barang sesuai pesanan').getByText(/^(Ya|Sesuai|Lulus|Baik)$/).first().click();
    await question(page, 'Jumlah yang dihitung').getByRole('textbox').or(question(page, 'Jumlah yang dihitung').getByRole('spinbutton')).first().fill('5');
    await shot(page, 'live-b-fill-phone', false);
    await page.getByRole('button', { name: /^(Periksa|Kirim|Selesai|Lanjut)/ }).last().click();
    const send = page.getByRole('button', { name: /^Kirim/ }).last();
    await send.waitFor();
    await send.click();
    if (await dialog(page).count()) await dialog(page).getByRole('button', { name: /^Kirim/ }).click();
    await page.getByText(/Menunggu diperiksa|Terkirim|Sudah dikirim/i).first().waitFor();
    check('filled in and sent', true);
    await page.context().close();
  });

  await part('looked at by somebody else', async () => {
    const page = await enter('cika', '/');
    const task = page.locator('.fi-task').filter({ hasText: thing.code }).or(page.getByRole('link', { name: new RegExp(thing.code) })).first();
    await task.waitFor({ timeout: 30_000 });
    await task.click();
    await page.getByRole('button', { name: 'Setujui', exact: true }).first().click();
    await dialog(page).getByRole('button', { name: 'Setujui', exact: true }).click();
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
