// A record made by a simple action of the front door (kontrak/bff-api.md, 3): what is asked is less than what is kept,
// what it comes to is told while the form is filled in, what a thing costs where it is chosen, and why it cannot be
// done where it was filled in. And the lists of references a form has, such as the prices of a product.

export default async function run({ base, browser, check, section }) {
  const { visit, shot } = browser;
  const go = async (page, route) => { await page.goto(`${base}${route}`); await page.locator('.lab-shell').waitFor(); };
  const dialog = (page) => page.getByRole('dialog');
  const pick = async (page, group, text, n = 0) => {
    const box = page.getByRole('group', { name: group }).getByRole('combobox').nth(n);
    await box.click();
    await box.fill(text);
    const option = page.getByRole('option').filter({ hasText: text }).first();
    await option.waitFor();
    const said = await option.innerText();
    await option.click();
    return said;
  };
  const sum = (page) => page.locator('.po-reckoned dd').innerText();

  await section('an order, worked out while it is filled in', async () => {
    const page = await visit(base, { login: 'rina' });
    const asked = [];
    page.on('request', (r) => { if (r.url().includes('/bff/do/')) asked.push(r.url().slice(base.length)); });
    await go(page, '/order-product-order/new');
    await dialog(page).locator('.po-reckoned').waitFor();
    check('before anything is filled in nothing is asked', /dihitung setelah semuanya terisi/.test(await sum(page)) && asked.length === 0, [await sum(page), asked]);
    await pick(page, 'Pelanggan', 'Maju Jaya');
    const said = await pick(page, 'Barang', 'Modem Fiber X1');
    check('a product says what it costs where it is chosen', /Rp\s850\.000/.test(said), said);
    check('and still nothing, while the number is missing', asked.length === 0, asked);
    await page.getByLabel(/^Jumlah/).first().fill('2');
    await page.locator('.po-reckoned dd').filter({ hasText: /Rp\s1\.700\.000/ }).waitFor();
    await dialog(page).getByRole('button', { name: 'Tambah barang' }).click();
    check('another row that is empty yet asks for nothing either', await page.getByLabel(/^Jumlah/).count() === 2);
    await pick(page, 'Barang', 'Switch 24 Port', 1);
    await page.getByLabel(/^Jumlah/).nth(1).fill('1');
    await page.locator('.po-reckoned dd').filter({ hasText: /Rp\s4\.050\.000/ }).waitFor();
    check('it follows what is filled in', asked.every((a) => a.endsWith('?try=1')), asked);
    await shot(page, 'pesan', false);
    await dialog(page).getByRole('button', { name: 'Buat pesanan' }).click();
    await page.getByRole('heading', { level: 1, name: /^ORD-/ }).waitFor();
    await page.waitForFunction(() => /Rp\s4\.050\.000/.test(document.querySelector('.lab-content').textContent));
    const text = await page.locator('.lab-content').innerText();
    check('the order opens with its customer, its rows and what it came to', text.includes('PT Maju Jaya') && text.includes('Switch 24 Port'), text.slice(0, 400));
    check('and nobody is warned that something was not kept', !(await page.locator('body').innerText()).includes('tidak menyimpan'));
    check('it was sent once', asked.filter((a) => !a.includes('try')).length === 1, asked);
    await page.context().close();
  });

  await section('a product without a price', async () => {
    const page = await visit(base, { login: 'dewi' });
    await go(page, '/catalog-product-offering/new');
    await page.getByLabel(/^Nama/).first().fill('Barang tanpa harga');
    await page.getByRole('group', { name: /^Status/ }).locator('button, [tabindex]').first().click();
    await page.getByRole('option', { name: 'Aktif', exact: true }).click();
    await dialog(page).or(page.locator('.lab-content')).getByRole('button', { name: /^Buat/ }).last().click();
    await page.getByRole('heading', { level: 1, name: 'Barang tanpa harga' }).waitFor();
    await go(page, '/order-product-order/new');
    await pick(page, 'Pelanggan', 'Maju Jaya');
    await pick(page, 'Barang', 'Barang tanpa harga');
    await page.getByLabel(/^Jumlah/).first().fill('1');
    await page.locator('.po-reckoned').getByText('Barang ini belum punya harga.').waitFor();
    check('why there is no sum is said instead of it', true);
    await dialog(page).getByRole('button', { name: 'Buat pesanan' }).click();
    await dialog(page).locator('.fm-error, .fm-summary').getByText('Barang ini belum punya harga.').first().waitFor();
    check('and at the list, when it is sent all the same', await page.getByLabel(/^Jumlah/).first().inputValue() === '1');
    await shot(page, 'pesan-tanpa-harga', false);

    await go(page, '/catalog-product-offering');
    await page.getByText('Barang tanpa harga').first().click();
    await page.locator('.dt-header__actions').getByRole('button', { name: /^Ubah/ }).first().click();
    await page.getByRole('button', { name: /^Tambah harga/ }).click();
    await pick(page, 'Harga', 'Switch 24 Port');
    await page.getByRole('button', { name: /^Simpan/ }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await go(page, '/order-product-order/new');
    const said = await pick(page, 'Barang', 'Barang tanpa harga');
    check('a price attached to it later counts at once', /Rp\s2\.350\.000/.test(said), said);
    await page.context().close();
  });
}
