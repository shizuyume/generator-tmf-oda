// Processes where the records are: a line above the tabs of a record and in the form that changes it, a tab with all of
// them, the record read again when its process moves on, what happens when the orchestrator does not answer or a
// process never began; and on the Overview, what waits for a decision and what waits for somebody to handle it.

export default async function run({ base, browser, check, section, state, startPortal }) {
  const { visit, shot } = browser;
  const go = async (page, route) => { await page.goto(`${base}${route}`); await page.locator('.lab-shell').waitFor(); };
  const mock = async (body) => {
    const res = await fetch(`${base}/__mock/runs`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const said = await res.json();
    if (!res.ok) throw new Error(`/__mock/runs ${JSON.stringify(body)}: ${res.status} ${JSON.stringify(said)}`);
    return said;
  };
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.lab-content [aria-busy="true"]'));
  const order = '/order-product-order';

  await section('a line above the record, and a tab with all its processes', async () => {
    const page = await visit(base, { login: 'budi' });
    await go(page, `${order}/ORD-202612-00066`);
    await page.locator('.pr-record__now').waitFor();
    const line = (await page.locator('.pr-record').innerText()).replace(/\s+/g, ' ');
    check('where its process is, and by when', /^Menunggu persetujuan manajer, paling lambat (hari ini|besok) \d\d\.\d\d Proses \d+, Pesanan sampai tagihan Lihat proses$/.test(line.trim()), line);
    const tab = page.getByRole('tab', { name: /^Proses/ });
    check('a tab with how many there are', /1/.test(await tab.innerText()), await tab.innerText());
    await tab.click();
    await page.locator('.pr-record-runs li').first().waitFor();
    check('each of them with where it is', (await page.locator('.pr-record-runs').innerText()).includes('Menunggu persetujuan manajer'));
    await shot(page, 'record-process');
    await page.locator('.pr-record').getByRole('link', { name: 'Lihat proses' }).click();
    await page.locator('.pr-cause').waitFor();
    check('and the way to it, for whoever may look at processes', new URL(page.url()).pathname.startsWith('/run/'), page.url());
    await page.context().close();
  });

  await section('somebody who may read the record but not processes', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, `${order}/ORD-202612-00066`);
    await page.locator('.pr-record__now').waitFor();
    check('reads where it is in short, without a way to it', (await page.locator('.pr-record').innerText()).includes('Menunggu persetujuan manajer') && await page.locator('.pr-record a').count() === 0);
    await page.context().close();
  });

  await section('the process moves on while the page is open', async () => {
    const page = await visit(base, { login: 'budi' });
    await go(page, `${order}/ORD-202612-00067`);
    await page.locator('.pr-record__now').waitFor();
    const badge = page.locator('.dt-header .neuron-badge').first();
    const before = await badge.innerText();
    const task = (await mock()).tasks.find((t) => t.about?.name === 'ORD-202612-00067' && t.state === 'open');
    await mock({ answer: task.id, by: 'usr-sari' });
    await page.locator('.pr-record').waitFor({ state: 'detached', timeout: 25_000 });
    await page.waitForFunction((was) => document.querySelector('.dt-header .neuron-badge')?.textContent !== was, before, { timeout: 15_000 });
    check('the record is read again where it is, with what the process did to it', (await badge.innerText()) === 'Disetujui' && new URL(page.url()).pathname === `${order}/ORD-202612-00067`, [before, await badge.innerText()]);
    check('and the line is gone once the process has ended', await page.locator('.pr-record').count() === 0);
    await page.context().close();
  });

  await section('changing a record a process is at', async () => {
    // orders change by their steps only; a flow put together later is about customers, whose form changes them
    const document = {
      apiVersion: 'flow/v1', kind: 'Flow', name: 'periksa-pelanggan', title: 'Pemeriksaan pelanggan', start: { event: 'party.organization.changed', key: 'start.id' },
      steps: [{ id: 'check', title: 'Periksa data pelanggan', type: 'approval', who: { role: 'manajer-penjualan' }, due: '1d', outcomes: [{ id: 'ok', title: 'Sesuai', next: 'done' }] }, { id: 'done', title: 'Selesai', type: 'end' }],
    };
    const { run } = await mock({ start: { about: 'org-3', document } });
    const page = await visit(base, { login: 'rina' });
    await go(page, '/party-organization/org-3');
    await page.locator('.pr-record__now').waitFor();
    check('any kind of record has its processes once one is about it', (await page.locator('.pr-record').innerText()).includes('Menunggu periksa data pelanggan'), await page.locator('.pr-record').innerText());
    await go(page, '/party-organization/org-3/edit');
    await page.getByRole('dialog').getByText('Pelanggan perusahaan ini sedang diproses (Pemeriksaan pelanggan). Perubahan Anda bisa memengaruhi langkah berikutnya.').waitFor();
    check('the form says what it may do to the process', !!run);
    await shot(page, 'record-edit', false);
    await page.context().close();
  });

  await section('the orchestrator does not answer', async () => {
    const page = await visit(base, { login: 'budi' });
    await state({ down: ['flow'] });
    try {
      await go(page, `${order}/ORD-202612-00066`);
      await page.getByRole('heading', { level: 1, name: 'ORD-202612-00066' }).waitFor();
      await page.locator('.pr-record--quiet').waitFor();
      check('the record is there, and its processes say they cannot be shown', (await page.locator('.pr-record--quiet').innerText()).includes('Proses tidak bisa ditampilkan sekarang. Data pesanan tetap bisa dipakai.'));
      await page.locator('.po-notice').filter({ hasText: 'Bagian Alur sedang tidak bisa dihubungi' }).waitFor();
      check('and which part it is, once, above everything', true);
      await go(page, '/task');
      await page.getByText('Tugas tidak bisa dimuat. Dicoba lagi sendiri.').waitFor();
      check('tasks say so too, and the rest goes on', true);
    } finally {
      await state({ down: [] });
    }
    await page.context().close();
  });

  await section('a process that never began', async () => {
    /** An order made while no event reaches the processes (RabbitMQ is down), two minutes ago. */
    const lost = async (at) => {
      const rina = (await fetch(`${at}/__mock/enter`, { method: 'POST', body: JSON.stringify({ login: 'rina' }) })).headers.get('set-cookie').split(';')[0];
      const events = (on) => fetch(`${at}/__mock/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events: on }) });
      await events(false);
      const made = await fetch(`${at}/tmf-api/productOrdering/v5/productOrder`, {
        method: 'POST', headers: { cookie: rina, 'Content-Type': 'application/json' },
        body: JSON.stringify({ creationDate: new Date(Date.now() - 120_000).toISOString(), relatedParty: [{ role: 'Customer', partyOrPartyRole: { id: 'org-2', name: 'CV Sinar Abadi', '@referredType': 'Organization' } }], productOrderItem: [{ id: '1', quantity: 1, productOffering: { id: 'off-1', name: 'Modem Fiber X1' } }], orderTotalPrice: [{ priceType: 'nonRecurring', price: { taxIncludedAmount: { unit: 'IDR', value: 850000 } } }] }),
      });
      await events(true);
      return (await made.json()).id;
    };
    // the flow of this application begins only for some orders: a missing process then says nothing
    const quiet = await lost(base);
    const page = await visit(base, { login: 'budi' });
    await go(page, `${order}/${quiet}`);
    await page.getByRole('tab', { name: /^Proses/ }).click();
    await page.getByText('Belum ada proses untuk pesanan ini.').waitFor();
    check('a flow with a condition: a record without a process is nothing to say', await page.locator('.pr-record').count() === 0);
    await page.context().close();
    // one that begins for every order
    const every = await startPortal('penjualan', {
      folder: 'penjualan-every',
      files: (all) => new Map([...all].map(([rel, text]) => [rel, ['mock/flows.ts', 'mock/processes.ts'].includes(rel) ? text.replace(/\n\s*when: \{ all: \[\{ field: 'start\.state', is: 'acknowledged' \}\] \},/, '') : text])),
    });
    try {
      const id = await lost(every.base);
      const there = await visit(every.base, { login: 'budi' });
      await there.goto(`${every.base}${order}/${id}`);
      await there.locator('.pr-record--bad').waitFor();
      check('a record whose process did not begin says so, and that it need not be made again', (await there.locator('.pr-record--bad').innerText()).includes('Prosesnya belum dimulai. Pesanan ini sudah tersimpan, jadi tidak perlu dibuat lagi.'));
      await there.locator('.pr-record--bad').getByRole('button', { name: 'Mulai prosesnya' }).click();
      await there.locator('.pr-record--bad').waitFor({ state: 'detached', timeout: 15_000 });
      await there.locator('.pr-record__now').waitFor();
      check('whoever may start processes starts it from there', (await there.locator('.pr-record').innerText()).includes('Pesanan sampai tagihan'), await there.locator('.pr-record').innerText());
      await there.context().close();
    } finally {
      every.stop();
    }
  });

  await section('the Overview: what waits for a decision, and what waits to be handled', async () => {
    const budi = await visit(base, { login: 'budi' });
    await go(budi, '/');
    await settled(budi);
    const tasks = budi.locator('.dt-card').filter({ hasText: 'Menunggu keputusan Anda' });
    await tasks.waitFor();
    const heads = await budi.locator('.po-home h2').allInnerTexts();
    check('a decision that waits comes first', heads[0].startsWith('Menunggu keputusan Anda'), heads);
    await tasks.getByRole('link', { name: 'Periksa' }).first().click();
    await budi.locator('.pr-task__title').waitFor();
    check('and leads to the task', new URL(budi.url()).pathname.startsWith('/task/'), budi.url());
    await budi.context().close();
    const agus = await visit(base, { login: 'agus' });
    await go(agus, '/');
    const handle = agus.locator('.dt-card').filter({ hasText: 'Perlu ditangani' });
    await handle.waitFor();
    check('what waits for whoever handles processes, in a sentence', /Berhenti di “Terbitkan tagihan”/.test(await handle.innerText()), await handle.innerText());
    await handle.getByRole('link', { name: 'Tangani' }).first().click();
    await agus.locator('.pr-cause--bad').waitFor();
    check('and leads to the process', new URL(agus.url()).pathname.startsWith('/run/'), agus.url());
    await shot(agus, 'home-attention');
    await agus.context().close();
    const rina = await visit(base, { login: 'rina' });
    await go(rina, '/');
    await settled(rina);
    await rina.locator('.po-home h2').first().waitFor();
    const theirs = await rina.locator('.po-home h2').allInnerTexts();
    check('somebody with neither has neither block', !theirs.some((h) => h.startsWith('Menunggu keputusan') || h.startsWith('Perlu ditangani')), theirs);
    await rina.context().close();
  });
}
