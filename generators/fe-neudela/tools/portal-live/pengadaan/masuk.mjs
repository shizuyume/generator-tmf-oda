// Who is at the door, when people sign in at a component that has more to do than that: each is led to what they may see,
// one matrix gives rights over every component, and somebody without a role is told so.
import { BUY } from './kit.mjs';

export default async function run({ base, check, split, sleep, part, open, signIn, enter, go, rows, heading, button, shot, supplier, good, purchase }) {
  await purchase(await supplier(), await good(), 1);

  console.log('\nsigning in');
  await part('signing in', async () => {
    const page = await open('/task', { expected: ['/api/inspection/v1/session'] });
    await signIn(page, 'budi', 'not-the-password');
    await page.getByText('Nama login atau kata sandi salah.').waitFor();
    await signIn(page, 'budi');
    await heading(page, 'Tugas saya').waitFor();
    check('a wrong password is said, the right one leads to the page one wanted', true);
    const menu = await page.locator('.lab-sidebar').innerText();
    check('the menu has what the head of a department works with', ['Pembelian', 'Barang', 'Pemasok'].every((t) => menu.includes(t)) && !/Hak peran|Pengguna\b|Lembar periksa/.test(menu), menu);
    await page.context().close();
    const nobody = await fetch(`${base}${BUY}/purchaseOrder`);
    check('nothing of a component is there for nobody', nobody.status === 401, nobody.status);
  });

  await part('somebody without a role', async () => {
    const page = await open('/');
    await signIn(page, 'nita');
    await page.getByText('Akses Anda belum diatur').waitFor();
    check('somebody without a role is told so', true);
    await page.context().close();
  });

  await part('somebody who works in the field', async () => {
    const page = await enter('wawan', '/', { width: 'phone' });
    const text = await page.locator('.lab-content').innerText();
    check('an officer has nothing of the purchases', !/Nilai pembelian|Pemasok terbesar/.test(text), text.slice(0, 400));
    await go(page, '/procurement-purchase-order');
    await page.getByText(/tidak punya akses|tidak ada|Tidak bisa dibuka|belum diatur/i).first().waitFor();
    check('and an address typed by hand does not lead there', true);
    await page.context().close();
  });

  console.log('\nsomebody who gives rights');
  await part('rights', async () => {
    const admin = await enter('dewi', '/inspection-role/gudang?tab=permissions');
    await admin.getByRole('table').waitFor();
    const table = await admin.getByRole('table').innerText();
    check('one matrix over every component', ['Pemasok', 'Pembelian', 'Pemeriksaan', 'Alur', 'Pengguna'].every((t) => table.includes(t)), table.slice(0, 900));
    await shot(admin, 'live-b-matrix');
    const joko = await enter('joko');
    const menu = () => joko.locator('.lab-sidebar').innerText();
    check('who may not see the checks is not led to them', !(await menu()).includes('Pemeriksaan') && (await menu()).includes('Barang'), await menu());
    await admin.getByRole('checkbox', { name: 'Lihat: Penugasan', exact: true }).click();
    await button(admin, 'Simpan hak akses').click();
    await admin.locator('.lab-toast').first().waitFor();
    if (split) await sleep(5500); // so long the front door remembers what somebody may do
    await go(joko, '/inspection-inspection');
    await rows(joko).first().waitFor();
    check('a box ticked in it, and they are there', (await menu()).includes('Pemeriksaan'), await menu());
    await admin.context().close();
    await joko.context().close();
  });
}
