// The portal as somebody uses it every day, and what it does when something is wrong: a component that does not
// answer, a session that ends, a right that is taken away, a record somebody else has changed.

export default async function run({ base, browser, check, section, state, startPortal }) {
  const { visit, shot } = browser;
  const at = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
  const go = async (page, route) => { await page.goto(`${base}${route}`); await page.locator('.lab-shell').waitFor(); };
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.lab-content [aria-busy="true"]'));
  const rows = (page) => page.locator('.lt-table[aria-busy="false"] tbody tr');
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const pick = async (page, group, text, option = text) => {
    const box = page.getByRole('group', { name: group }).getByRole('combobox').first();
    await box.click();
    await box.fill(text);
    await page.getByRole('option', { name: new RegExp(option) }).first().click();
  };

  await section('signing in', async () => {
    const page = await visit(base);
    await page.goto(`${base}/order-product-order`);
    await page.getByLabel('Nama login').fill('rina');
    await page.getByLabel('Kata sandi', { exact: true }).fill('wrong');
    await button(page, 'Masuk').click();
    await page.getByText('Nama login atau kata sandi salah.').waitFor();
    await page.getByLabel('Kata sandi', { exact: true }).fill('trial-password');
    await button(page, 'Masuk').click();
    await rows(page).first().waitFor();
    check('one sign-in for everything, and on to the page one wanted', at(page).startsWith('/order-product-order'), at(page));
    await shot(page, 'orders');
    await page.context().close();
  });

  await section('the overview', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, '/');
    await settled(page);
    check('it greets by name', /^Selamat .+, Rina$/.test(await page.getByRole('heading', { level: 1 }).innerText()));
    const heads = await page.locator('.po-home h2').allInnerTexts();
    check('what there is to do comes first', heads[0] === 'Pesanan ditahan' && heads.includes('Barang terlaris') && heads.includes('Stok menipis'), heads);
    const sales = page.locator('.fg-metric').filter({ hasText: 'Nilai penjualan' });
    const value = async () => (await sales.locator('.fg-metric__value').innerText()).trim();
    const month = await value();
    check('a figure with the time before in words', /^Rp/.test(month) && /(naik|turun|sama).*30 hari sebelumnya/.test((await sales.locator('.fg-metric__note').innerText()).replace(/\s+/g, ' ')), [month, await sales.innerText()]);
    await page.getByText('7 hari', { exact: true }).click();
    await page.waitForFunction((was) => document.querySelector('.fg-metric__value').textContent.trim() !== was, month);
    await settled(page);
    check('another range changes every figure', (await sales.innerText()).includes('7 hari sebelumnya'));
    await page.reload();
    await sales.getByText('7 hari sebelumnya').waitFor();
    check('and is remembered', true);
    await page.getByText('90 hari', { exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.fg-metric__note').textContent.includes('90 hari'));
    await settled(page);
    const chart = page.getByRole('group', { name: 'Grafik: Nilai penjualan' });
    await chart.focus();
    await page.keyboard.press('End');
    const said = await page.locator('.dt-card', { has: chart }).locator('[role=status]').innerText();
    check('a chart can be read with the keyboard, a quarter by weeks', /\d+ ?– ?\d+ .+: Rp/.test(said), said); // a week can end in the next year
    await page.locator('.dt-card', { has: chart }).getByRole('button', { name: 'Tampilkan sebagai tabel' }).click();
    check('and as a table', await page.getByRole('row').filter({ hasText: 'Rp' }).count() >= 13);
    await page.locator('.fg-bar').filter({ hasText: 'Ditahan' }).first().click();
    await rows(page).first().waitFor();
    const states = await page.locator('.lt-table tbody .neuron-badge').allInnerTexts();
    check('a bar leads to its own records', at(page).includes('is.state=held') && states.length > 0 && states.every((s) => s === 'Ditahan'), [at(page), states]);
    await page.context().close();
  });

  await section('rights', async () => {
    const page = await visit(base, { login: 'nita' });
    await go(page, '/');
    await page.getByText('Akses Anda belum diatur').waitFor();
    check('somebody without a role is told so, and sees no menu of others', await page.locator('.lab-nav-item').filter({ hasText: 'Pesanan' }).count() === 0);
    await page.context().close();
    const admin = await visit(base, { login: 'dewi' });
    await go(admin, '/people-role/admin-penjualan?tab=permissions');
    await admin.getByRole('table').waitFor();
    const table = await admin.getByRole('table').innerText();
    check('one matrix for all of it, by component', ['Pesanan', 'Stok barang', 'Tagihan', 'Batalkan pesanan', 'Proses'].every((t) => table.includes(t)), table.slice(0, 600));
    await shot(admin, 'matrix');
    // to make orders without being able to look for whom they are for
    const odd = admin.getByRole('status').filter({ hasText: 'Ada hak yang janggal' });
    check('nothing is odd about these rights', await odd.count() === 0);
    for (const name of ['Pelanggan perorangan', 'Pelanggan perusahaan']) await admin.getByRole('checkbox', { name: `Lihat: ${name}` }).click({ force: true });
    await odd.waitFor();
    check('rights that are odd together are said, before they are saved', /bisa membuat Pesanan, tetapi tidak bisa mencari Pelanggan perorangan atau Pelanggan perusahaan\./.test(await odd.innerText()), await odd.innerText());
    await shot(admin, 'matrix-odd');
    await admin.context().close();
  });

  await section('a service that only knows the rights over its own records', async () => {
    // the others refuse everything then: nothing of them is offered, and nothing is asked of them
    const page = await visit(base);
    await page.route('**/access', async (route) => { const response = await route.fetch(); const { components: _components, ...json } = await response.json(); await route.fulfill({ response, json }); });
    const asked = [];
    page.on('request', (q) => { if (q.url().includes('/tmf-api/')) asked.push(q.url()); });
    for (const [login, sees] of [['budi', ['Tugas saya']], ['dewi', ['Tugas saya', 'Pengguna']]]) {
      await page.context().request.post(`${base}/__mock/enter`, { data: { login } });
      await go(page, '/');
      await page.getByRole('heading', { level: 1, name: /^Selamat/ }).waitFor();
      await settled(page);
      const menu = await page.locator('.lab-sidebar').innerText();
      check(`${login} is offered what is known to be allowed, and no more`, sees.every((t) => menu.includes(t)) && !/Pesanan|Stok|Alur/.test(menu) && asked.length === 0, [menu, asked[0]]);
    }
    await page.context().close();
  });

  await section('a list and its records', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, '/order-product-order');
    await rows(page).first().waitFor();
    const search = page.getByPlaceholder('Cari nomor pesanan atau pelanggan');
    await search.fill('angkasa');
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('.lt-table[aria-busy="false"] tbody tr')]; return r.length > 0 && r.every((x) => x.textContent.includes('PT Angkasa Data')); });
    check('looked for by the customer', true);
    await search.fill('00062');
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('.lt-table[aria-busy="false"] tbody tr')]; return r.length === 1 && r[0].textContent.includes('ORD-202612-00062'); });
    check('and by its number', true);
    await rows(page).first().getByText('ORD-202612-00062').click();
    await page.getByRole('heading', { level: 1, name: 'ORD-202612-00062' }).waitFor();
    await settled(page);
    const text = await page.locator('.lab-content').innerText();
    check('amounts as people write them', /Rp\s13\.000\.000/.test(text), text.slice(0, 400));
    check('no id of a machine and no JSON on the page', !/[0-9a-f]{8}-[0-9a-f]{4}|\{"|@type|org-\d/.test(text), text);
    await page.locator('.dt-kv').getByRole('link', { name: 'PT Angkasa Data' }).click();
    await page.getByRole('heading', { level: 1, name: 'PT Angkasa Data' }).waitFor();
    check('a customer is one click away, whichever kind it is', at(page).startsWith('/party-organization/'), at(page));
    await page.getByRole('tab', { name: /^Pesanan/ }).click();
    await rows(page).first().waitFor();
    check('with what was ordered as a tab', (await page.getByRole('tab', { name: /^Tagihan/ }).innerText()).match(/\d/), await page.getByRole('tablist').innerText());
    await page.context().close();
  });

  await section('a new record over three components', async () => {
    const page = await visit(base, { login: 'rina' });
    const denied = [];
    page.on('response', (r) => { if (r.status() === 403) denied.push(r.url()); });
    await go(page, '/order-product-order/new');
    const box = page.getByRole('group', { name: 'Pelanggan' }).getByRole('combobox');
    await box.click();
    await page.getByRole('listbox').getByRole('option').first().waitFor();
    const kinds = (await page.getByRole('listbox').getByRole('option').allInnerTexts()).join(' ');
    check('one picker for people and companies, each says what it is', /Ratna Dewanti\s+Orang/.test(kinds) && /PT Maju Jaya\s+Perusahaan/.test(kinds), kinds.slice(0, 300));
    await box.fill('Ratna');
    await page.getByRole('option', { name: /Ratna Dewanti/ }).click();
    const item = page.getByRole('group', { name: 'Barang' }).getByRole('combobox').first();
    await item.click();
    await item.fill('modem');
    const option = page.getByRole('option', { name: /Modem Fiber X1/ });
    await option.click();
    await page.getByRole('spinbutton', { name: 'Jumlah' }).or(page.getByLabel(/^Jumlah/)).first().fill('2');
    await shot(page, 'new-order', false);
    await page.getByRole('dialog').getByRole('button', { name: 'Buat pesanan' }).click();
    await page.getByRole('heading', { level: 1, name: /^ORD-/ }).waitFor();
    await settled(page);
    const text = await page.locator('.lab-content').innerText();
    check('and nothing that was filled in is said to be lost', !(await page.locator('body').innerText()).includes('tidak menyimpan'), await page.locator('.lab-toast').allInnerTexts());
    check('it opens with a number of its own', text.includes('Ratna Dewanti') && text.includes('Modem Fiber X1') && text.includes('Diterima'), text.slice(0, 500));

    // a step with a reason
    await page.locator('.rs-more button').first().click();
    await page.getByRole('menuitem', { name: 'Batalkan pesanan' }).or(page.locator('.rs-more').getByText('Batalkan pesanan')).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Batalkan pesanan' }).click();
    check('a step that wants to know why does not go without', await dialog.isVisible());
    await dialog.getByRole('textbox').fill('Pelanggan berubah pikiran');
    await dialog.getByRole('button', { name: 'Batalkan pesanan' }).click();
    await page.locator('.dt-header .neuron-badge', { hasText: 'Dibatalkan' }).waitFor();
    check('and the record is as it is after that', true);
    check('nothing was asked that she has no right to, such as which flows there are', denied.length === 0, denied);
    await page.context().close();
  });

  await section('searching everything', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, '/search');
    await page.getByLabel('Cari nama atau nomor').fill('sinar');
    await page.locator('.po-found .dt-card').first().waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.po-found .dt-card').length >= 3);
    const kinds = await page.locator('.po-found h2').allInnerTexts();
    check('a customer, and what is about them', ['Perusahaan', 'Pesanan', 'Tagihan'].every((k) => kinds.includes(k)), kinds);
    check('the address keeps the question', at(page) === '/search?q=sinar', at(page));
    await page.getByLabel('Cari nama atau nomor').fill('zzzz');
    await page.locator('.po-empty__title').waitFor();
    check('nothing found says what to try', (await page.locator('.po-empty').innerText()).includes('lebih pendek'));
    await page.context().close();
  });

  await section('a component that does not answer', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, '/');
    await settled(page);
    await state({ down: ['stock'] });
    await page.locator('.lab-nav-item').filter({ hasText: 'Stok barang' }).click();
    await page.locator('.po-notice').filter({ hasText: 'Bagian Stok sedang tidak bisa dihubungi' }).waitFor();
    check('it is named, once, above everything', (await page.locator('.po-notice').innerText()).includes('Bagian lain tetap bisa dipakai'));
    await shot(page, 'component-down');
    await page.locator('.lab-nav-item').filter({ hasText: 'Pesanan' }).click();
    await rows(page).first().waitFor();
    check('the others go on', true);
    await page.locator('.lab-nav-item').filter({ hasText: 'Beranda' }).click();
    await page.locator('.fg-metric__value').first().waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.fg-bar').length > 4);
    const low = page.locator('.dt-card').filter({ hasText: 'Stok menipis' });
    await low.getByText('tidak bisa dihubungi').waitFor();
    check('on the overview only its own block is missing', (await page.locator('.fg-bars').count()) >= 3);
    await page.locator('.lab-nav-item').filter({ hasText: 'Stok barang' }).click();
    await state({ down: [] });
    await rows(page).first().waitFor({ timeout: 25_000 });
    check('when it is back the page comes by itself', await page.locator('.po-notice').isHidden());
    await page.context().close();
  });

  await section('a session that ends', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, '/party-organization/new');
    await page.getByLabel(/^Nama/).first().fill('PT Contoh Baru');
    await page.context().clearCookies();
    await page.getByRole('dialog').getByRole('button', { name: /^Buat/ }).click();
    await page.getByText('Sesi Anda berakhir').waitFor();
    await page.getByLabel('Kata sandi', { exact: true }).fill('trial-password');
    await button(page, 'Lanjutkan').click();
    await page.getByText('Sesi Anda berakhir').waitFor({ state: 'hidden' });
    check('one signs in again on the spot, and the form is as it was', await page.getByLabel(/^Nama/).first().inputValue() === 'PT Contoh Baru');
    await page.getByRole('dialog').getByRole('button', { name: /^Buat/ }).click();
    await page.getByRole('heading', { level: 1, name: 'PT Contoh Baru' }).waitFor();
    check('and it can be saved', true);
    await page.context().close();
  });

  await section('a right that is taken away', async () => {
    const page = await visit(base, { login: 'rina' });
    const admin = await visit(base, { login: 'dewi' });
    await go(page, '/stock-product-stock');
    await rows(page).first().waitFor();
    const change = (read) => admin.context().request.put(`${base}/api/people/v1/role/admin-penjualan/matrix`, { data: { rows: [{ feature: 'stock-productStock', rights: { read, create: read, update: read }, buttons: {} }] } });
    await change(false);
    await button(page, 'Muat ulang').click();
    await page.locator('.lab-nav-item').filter({ hasText: 'Stok barang' }).waitFor({ state: 'detached' });
    check('it is gone from the menu after the first refusal', true);
    await change(true);
    await page.context().close();
    await admin.context().close();
  });

  await section('two people at one record', async () => {
    const mine = await visit(base, { login: 'rina' });
    const theirs = await visit(base, { login: 'rina' });
    await go(mine, '/party-organization/org-3/edit');
    await mine.getByLabel(/^Jenis usaha/).fill('Pertanian');
    const other = await theirs.context().request.patch(`${base}/tmf-api/partyManagement/v5/organization/org-3`, { data: { organizationType: 'Koperasi tani' } });
    check('the other one saves first', other.ok(), other.status());
    await mine.getByRole('dialog').getByRole('button', { name: 'Simpan perubahan' }).click();
    const dialog = mine.locator('.fm-conflict');
    await dialog.waitFor();
    const text = await dialog.innerText();
    check('both versions side by side, and one chooses', text.includes('Pertanian') && text.includes('Koperasi tani'), text);
    await mine.getByRole('button', { name: 'Pakai versi saya' }).click();
    await mine.getByRole('heading', { level: 1, name: 'UD Tani Makmur' }).waitFor();
    await mine.getByText('Pertanian').first().waitFor();
    check('what no page shows is still there', (await (await mine.context().request.get(`${base}/tmf-api/partyManagement/v5/organization/org-3`)).json())['@type'] === 'Organization');
    await mine.context().close();
    await theirs.context().close();
  });

  await section('every width, light and dark', async () => {
    const wrong = [];
    for (const width of ['wide', 'tablet', 'phone']) {
      for (const dark of [false, true]) {
        const page = await visit(base, { login: 'rina', width, dark });
        for (const route of ['/', '/order-product-order', '/order-product-order/ORD-202612-00062', '/stock-product-stock', '/menu', '/search?q=maju']) {
          await go(page, route);
          await settled(page).catch(() => {});
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          if (over > 0) wrong.push(`${route} at ${width}: ${over} px too wide`);
          if (width === 'phone') {
            const small = await page.evaluate(() => [...document.querySelectorAll('.lab-sidebar a, .po-menu a, .fg-bar, .wk-row')].filter((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && b.height < 43; }).map((e) => `${e.className} ${Math.round(e.getBoundingClientRect().height)}`));
            if (small.length) wrong.push(`${route} on a phone: too small to touch: ${small[0]}`);
          }
        }
        if (width === 'phone' && !dark) {
          await go(page, '/');
          const shown = await page.locator('.lab-sidebar .lab-nav-item:visible').allInnerTexts();
          check('on a phone the ways are at the bottom, the last one leads to all others', shown.includes('Beranda') && shown.at(-1) === 'Menu' && shown.length <= 4, shown);
        }
        await page.context().close();
      }
    }
    check('no page is wider than the screen, and everything can be touched', wrong.length === 0, wrong);
  });

  await section('an application with less', async () => {
    const small = await startPortal('directory');
    try {
      const page = await visit(small.base);
      await page.goto(small.base);
      await page.locator('.po-home').waitFor();
      const menu = await page.locator('.lab-nav-item:visible').allInnerTexts();
      check('without sign-in and processes there is nothing of them, and it speaks its own language', !menu.some((m) => /task|process|flow/i.test(m)) && menu.includes('People') && /Good/.test(await page.getByRole('heading', { level: 1 }).innerText()), menu);
      await page.goto(`${small.base}/party-individual/new`);
      await page.getByLabel(/^First name/).fill('Ada');
      await page.getByLabel(/^Last name/).fill('Lovelace');
      await page.getByRole('dialog').getByRole('button', { name: /^(New|Create)/ }).click();
      await page.getByRole('heading', { level: 1, name: 'Ada Lovelace' }).waitFor();
      check('and a record can be made in it', true);
      await page.context().close();
    } finally {
      small.stop();
    }
  });
}
