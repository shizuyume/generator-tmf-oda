// The front door and who is at it: the portal at the address of the application, signing in with a password, a temporary
// one that has to be changed, somebody without a role, a right given in the matrix, and signing out for good.
import crypto from 'node:crypto';
import { ORDER, PEOPLE } from './kit.mjs';

export default async function run({ base, check, split, sleep, part, open, signIn, enter, go, at, rows, heading, button, settled, shot, customer, product, place, runOf }) {
  const secret = (name) => `${name}-${crypto.randomBytes(18).toString('hex')}`;
  // a bill to look at
  await runOf(await place(await customer(), await product(), 1), 'completed');

  // ── the front door ──

  console.log('\nthe front door');
  await part('the front door', async () => {
    const page = await fetch(base);
    const html = await page.text();
    check('the portal is at the address of the application, with its security headers', page.status === 200 && /<title>Penjualan<\/title>/.test(html) && /default-src 'self'/.test(page.headers.get('content-security-policy') ?? '') && page.headers.get('x-frame-options') === 'DENY', [page.status, html.slice(0, 200)]);
    const deep = await fetch(`${base}/order-product-order`);
    const old = await fetch(`${base}/assets/of-an-older-build.js`);
    check('an address of a page is the app, a file that is not there is none', deep.status === 200 && (await deep.text()) === html && old.status === 404, [deep.status, old.status]);
    const nobody = await fetch(`${base}${ORDER}/productOrder`);
    check('and nothing of a component is there for nobody', nobody.status === 401 && (await nobody.json()).problem === 'session', nobody.status);
  });

  console.log('\nsigning in');
  await part('signing in', async () => {
    const page = await open('/task', { expected: [`${PEOPLE}/session`] });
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
    const old = await fetch(`${base}${PEOPLE}/access`, { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
    check('and the session is over in the service as well, for whoever kept the cookie', cookies.length > 0 && cookies.every((c) => c.httpOnly) && old.status === 401, [cookies.map((c) => c.name), old.status]);
    await page.context().close();
  });
}
