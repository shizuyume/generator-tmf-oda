// Handling a process that waits for somebody: every cause of flow-api.md 8 in words, with the buttons it allows; retry,
// skip, call off and hand over, each with what it leads to before it is pressed; a step nobody knows the end of; a skip
// whose result later steps need; a process that already runs for the same record; events that failed; a part that does
// not answer. Processes are those of the mock (mock/runs.ts); /__mock/runs sets up the rest.

export default async function run({ base, browser, check, section }) {
  const { visit, shot } = browser;
  const go = async (page, route) => { await page.goto(`${base}${route}`); await page.locator('.lab-shell').waitFor(); };
  const mock = async (body) => {
    const res = await fetch(`${base}/__mock/runs`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const said = await res.json();
    if (!res.ok) throw new Error(`/__mock/runs ${JSON.stringify(body)}: ${res.status} ${JSON.stringify(said)}`);
    return said;
  };
  const until = async (test, ms = 12_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await new Promise((r) => { setTimeout(r, 250); }); } return false; };
  const agus = (await fetch(`${base}/__mock/enter`, { method: 'POST', body: JSON.stringify({ login: 'agus' }) })).headers.get('set-cookie').split(';')[0];
  const api = async (path, init = {}) => { const res = await fetch(`${base}/api/flow/v1${path}`, { ...init, headers: { 'Content-Type': 'application/json', cookie: agus, ...(init.headers ?? {}) } }); return { status: res.status, body: await res.json().catch(() => null) }; };
  const runOf = async (id) => (await api(`/run/${id}`)).body;
  /** A process of an order that stops as the script says. */
  const begun = async (about, script, document) => {
    const { run } = await mock({ start: { about, script, ...(document ? { document } : {}) } });
    await until(async () => ['attention', 'waiting'].includes((await runOf(run)).status));
    return run;
  };
  const dialog = (page) => page.getByRole('dialog');
  const [model] = (await api('/run?limit=100')).body.filter((r) => r.status === 'completed');
  const flow = (await runOf(model.id)).document;

  await section('every cause in words, with what it allows', async () => {
    const tagihan = { component: 'Tagihan', for: '1h' };
    const causes = {
      'no-answer': [{ stuck: { at: 'end', code: 'no-answer', attempts: 5, params: tagihan } }, 'Bagian Tagihan tidak menjawab selama 1 jam, 5 kali dicoba.', 'Ulangi sekarang|Lewati…|Batalkan proses…'],
      refused: [{ stuck: { at: 'end', code: 'refused', params: { component: 'Tagihan', message: 'Pelanggan diblokir' } } }, 'Bagian Tagihan menolaknya dengan sebab yang tidak dikenal alur ini: Pelanggan diblokir.', 'Ulangi sekarang|Lewati…|Batalkan proses…'],
      'not-allowed': [{ stuck: { at: 'end', code: 'not-allowed', params: { component: 'Tagihan' } } }, 'Alur ini belum diberi izin di bagian Tagihan.', 'Ulangi sekarang|Lewati…|Batalkan proses…'],
      input: [{ stuck: { at: 'end', code: 'input', params: { title: 'Jumlah' } } }, 'Isian “Jumlah” kosong saat langkah ini dijalankan.', 'Lewati…|Batalkan proses…'],
      unclear: [{ unclear: true }, 'Syaratnya tidak bisa dinilai: “Nilai pesanan” tidak bisa dibandingkan.', 'Lewati…|Batalkan proses…'],
      gone: [{ stuck: { at: 'end', code: 'gone', params: {} } }, 'Yang dikerjakan langkah ini sudah tidak ada di aplikasi.', 'Lewati…|Batalkan proses…'],
      nobody: [{ nobody: true }, 'Tidak ada yang boleh memutuskan “Persetujuan manajer”.', 'Ulangi sekarang|Lewati…|Alihkan…|Batalkan proses…'],
      'too-long': [{ stuck: { at: 'end', code: 'too-long', params: {} } }, 'Batas jumlah langkah satu proses sudah tercapai.', 'Batalkan proses…'],
      internal: [{ stuck: { at: 'end', code: 'internal', params: {} } }, 'Ada kesalahan di mesin alur. Rinciannya ada di catatan service.', 'Ulangi sekarang|Batalkan proses…'],
    };
    const page = await visit(base, { login: 'agus' });
    const wrong = [];
    for (const [code, [script, said, buttons]] of Object.entries(causes)) {
      // a small order goes on to its bill at once; a large one waits for its approval
      const id = await begun(code === 'nobody' ? 'ORD-202612-00062' : 'ORD-202612-00061', script);
      await go(page, `/run/${id}`);
      await page.locator('.pr-cause--bad').waitFor();
      await page.locator('.pr-act button').first().waitFor();
      const cause = (await page.locator('.pr-cause__why').innerText()).trim();
      const offered = (await page.locator('.pr-act button').allInnerTexts()).join('|');
      if (cause !== said || offered !== buttons) wrong.push(`${code}: ${cause} / ${offered}`);
    }
    // waiting for somebody on purpose: the deadline of an approval leads to somebody
    const chosen = await begun('ORD-202612-00062', {}, { ...flow, steps: flow.steps.map((s) => (s.id === 'approve' ? { ...s, overdue: { next: 'attention' } } : s)) });
    const task = (await mock()).tasks.find((t) => t.run === chosen && t.state === 'open');
    await mock({ late: task.id });
    await go(page, `/run/${chosen}`);
    await page.locator('.pr-cause--bad').waitFor();
    await page.locator('.pr-act button').first().waitFor();
    if ((await page.locator('.pr-cause__why').innerText()).trim() !== 'Alur ini memang menunggu orang di titik ini.' || (await page.locator('.pr-act button').allInnerTexts()).join('|') !== 'Ulangi sekarang|Lewati…|Alihkan…|Batalkan proses…') wrong.push(`chosen: ${await page.locator('.pr-cause').innerText()}`);
    // what takes a step back is refused
    const back = await begun('ORD-202612-00061', { stuck: { at: 'end', code: 'no-answer', params: tagihan }, undoFails: true });
    await mock({ cancel: { run: back, undo: true, by: 'usr-agus', reason: 'Pelanggan membatalkan' } });
    await until(async () => (await runOf(back)).attention?.code === 'undo-failed');
    await go(page, `/run/${back}`);
    await page.locator('.pr-cause--bad').waitFor();
    await page.locator('.pr-act button').first().waitFor();
    if ((await page.locator('.pr-cause__why').innerText()).trim() !== 'Pembatalannya ditolak atau tidak dijawab bagian Stok.' || (await page.locator('.pr-act button').allInnerTexts()).join('|') !== 'Ulangi sekarang|Lewati…') wrong.push(`undo-failed: ${await page.locator('.pr-cause').innerText()}`);
    check('each of the eleven causes is said, with only what it allows', wrong.length === 0, wrong);
    await shot(page, 'undo-failed');
    await page.context().close();
  });

  await section('retry, and the process goes on', async () => {
    const id = await begun('ORD-202612-00061', { stuck: { at: 'end', code: 'no-answer', attempts: 9, params: { component: 'Tagihan', for: '1h' } } });
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${id}`);
    await page.locator('.pr-act').getByRole('button', { name: 'Ulangi sekarang' }).click();
    const asked = (await dialog(page).innerText()).replace(/\s+/g, ' ');
    check('it says which step, and that it is safe', asked.includes('Ulangi “Terbitkan tagihan”?') && asked.includes('Langkah ini dikirim lagi ke bagian Tagihan. Aman diulang'), asked);
    await dialog(page).getByRole('button', { name: 'Ulangi sekarang' }).click();
    await page.locator('.lab-toast').getByText('Langkahnya diulang.').waitFor();
    check('and the process goes on to its end', await until(async () => (await runOf(id)).status === 'completed'), (await runOf(id)).status);
    await page.getByText('Selesai').first().waitFor();
    await page.context().close();
  });

  await section('nobody knows whether it happened', async () => {
    const id = await begun('ORD-202612-00061', { stuck: { at: 'end', code: 'no-answer', params: { component: 'Tagihan', for: '1h', unsure: true } } });
    const blind = await api(`/run/${id}/retry`, { method: 'POST', body: JSON.stringify({ step: 'make-bill' }) });
    check('retrying without looking first is refused: 409 unsure', blind.status === 409 && blind.body.problem === 'unsure', blind);
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${id}`);
    await page.locator('.pr-act button').first().waitFor();
    const offered = (await page.locator('.pr-act button').allInnerTexts()).join('|');
    check('one says what was found there', offered === 'Belum terjadi, ulangi|Sudah terjadi, lanjutkan…|Batalkan proses…', offered);
    await page.locator('.pr-act').getByRole('button', { name: 'Belum terjadi, ulangi' }).click();
    check('and what that leads to', (await dialog(page).innerText()).includes('Langkah ini dikirim lagi sebagai kiriman baru.'));
    await dialog(page).getByRole('button', { name: 'Ulangi sekarang' }).click();
    check('then it is sent again', await until(async () => (await runOf(id)).status === 'completed'), (await runOf(id)).status);
    await page.context().close();
  });

  await section('a skip whose result later steps need', async () => {
    const document = { ...flow, steps: flow.steps.flatMap((s) => (s.id === 'make-bill' ? [{ ...s, next: 'look-bill' }, { id: 'look-bill', title: 'Baca tagihan', type: 'find', find: 'bill.customerBill.find', where: { id: { from: 'steps.make-bill.record.id' } }, take: 'one', none: 'attention', next: 'done' }] : [s])) };
    const id = await begun('ORD-202612-00061', { stuck: { at: 'make-bill', code: 'no-answer', params: { component: 'Tagihan', for: '1h' } } }, document);
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${id}`);
    await page.locator('.pr-act').getByRole('button', { name: 'Lewati…' }).click();
    const asked = (await dialog(page).innerText()).replace(/\s+/g, ' ');
    check('it says what comes after it', asked.includes('“Terbitkan tagihan” dianggap selesai, lalu lanjut ke “Baca tagihan”.'), asked);
    await dialog(page).getByLabel(/^Alasan/).fill('Tagihan dibuat manual');
    await dialog(page).getByRole('button', { name: 'Lewati' }).click();
    await dialog(page).getByText('Pilih tagihan yang Anda buat sendiri.').waitFor();
    check('a result the next steps need is asked for', (await dialog(page).innerText()).includes('Langkah berikutnya memakai hasil langkah ini.'));
    await dialog(page).getByRole('combobox', { name: 'Tagihan' }).fill('sinar');
    await dialog(page).getByRole('option').first().click();
    await dialog(page).getByRole('button', { name: 'Lewati' }).click();
    await page.locator('.lab-toast').getByText('Langkahnya dilewati.').waitFor();
    check('and with it, the process goes on', await until(async () => (await runOf(id)).status === 'completed'), (await runOf(id)).status);
    const skipped = (await runOf(id)).steps.find((s) => s.step === 'make-bill');
    check('the step says who skipped it, and why', skipped.state === 'skipped' && skipped.skipped?.by?.id === 'usr-agus' && skipped.skipped.reason === 'Tagihan dibuat manual', skipped);
    await page.context().close();
  });

  await section('a way chosen by hand', async () => {
    const id = await begun('ORD-202612-00061', { unclear: true });
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${id}`);
    await page.locator('.pr-act').getByRole('button', { name: 'Lewati…' }).click();
    await dialog(page).getByLabel('Lainnya').check();
    await dialog(page).getByLabel(/^Alasan/).fill('Nilainya kecil');
    await dialog(page).getByRole('button', { name: 'Lewati' }).click();
    await page.locator('.lab-toast').getByText('Langkahnya dilewati.').waitFor();
    check('the process goes the way that was chosen', await until(async () => (await runOf(id)).steps.some((s) => s.step === 'accept-order')), (await runOf(id)).steps.map((s) => s.step));
    await page.context().close();
  });

  await section('calling it off, with what is taken back', async () => {
    const id = await begun('ORD-202612-00061', { stuck: { at: 'end', code: 'no-answer', params: { component: 'Tagihan', for: '1h' } } });
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${id}`);
    await page.locator('.pr-act').getByRole('button', { name: 'Batalkan proses…' }).click();
    const asked = (await dialog(page).innerText()).replace(/\s+/g, ' ');
    check('what is taken back and what cannot be, before it is pressed', asked.includes('Proses berhenti.') && asked.includes('Yang dikembalikan: Lepas stok.') && asked.includes('Yang tidak bisa dikembalikan: Terima pesanan.'), asked);
    await dialog(page).getByLabel(/^Alasan/).fill('Pelanggan membatalkan');
    await shot(page, 'cancel', false);
    await dialog(page).getByRole('button', { name: 'Batalkan proses' }).click();
    await page.locator('.lab-toast').getByText('Prosesnya dihentikan.').waitFor();
    check('and it is taken back', await until(async () => (await runOf(id)).status === 'undone'), (await runOf(id)).status);
    await page.context().close();
  });

  await section('a task nobody may decide, handed over', async () => {
    const id = await begun('ORD-202612-00062', { nobody: true });
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${id}`);
    await page.locator('.pr-act').getByRole('button', { name: 'Alihkan…' }).click();
    await dialog(page).getByRole('combobox', { name: 'Kepada' }).fill('bud');
    await dialog(page).getByRole('option', { name: /Budi Santoso/ }).click();
    await dialog(page).getByLabel(/^Alasan/).fill('Manajer lain sedang cuti');
    await dialog(page).getByRole('button', { name: 'Alihkan' }).click();
    await page.locator('.lab-toast').getByText('Tugasnya dialihkan ke Budi Santoso.').waitFor();
    check('the process waits for that person', await until(async () => (await runOf(id)).status === 'waiting'), (await runOf(id)).status);
    await page.context().close();
    const budi = await visit(base, { login: 'budi' });
    await go(budi, '/task');
    await budi.locator('.pr-line').first().waitFor();
    const task = (await mock()).tasks.find((t) => t.run === id && t.state === 'open');
    check('who now has the task', task.persons.includes('usr-budi') && (await budi.locator('.pr-lines').first().innerText()).length > 0, task);
    await go(budi, `/run/${id}`);
    await budi.locator('.pr-cause').waitFor();
    check('somebody who may not handle processes sees no buttons', await budi.locator('.pr-act').count() === 0);
    await budi.context().close();
  });

  await section('starting one, and one that already runs', async () => {
    const page = await visit(base, { login: 'budi' });
    await go(page, '/run');
    await page.getByRole('button', { name: 'Mulai proses…' }).click();
    await dialog(page).getByText('Pesanan sampai tagihan').waitFor();
    check('whoever may only start processes gets the flows they can start', true);
    await dialog(page).getByRole('combobox').fill('00066');
    await dialog(page).getByRole('option').first().click();
    await dialog(page).getByRole('button', { name: 'Mulai' }).click();
    const said = await dialog(page).locator('.pr-answer__error').innerText();
    check('a process that already runs for it is named', /^Sudah ada proses yang berjalan untuk data ini: proses \d+\.$/.test(said.trim()), said);
    await dialog(page).getByRole('button', { name: /^Buka proses \d+$/ }).click();
    await page.locator('.pr-cause').waitFor();
    check('and opened', /\/run\/0197/.test(page.url()), page.url());
    await go(page, '/run');
    await page.getByRole('button', { name: 'Mulai proses…' }).click();
    await dialog(page).getByRole('combobox').fill('00060');
    await dialog(page).getByRole('option').first().click();
    await dialog(page).getByRole('button', { name: 'Mulai' }).click();
    await page.locator('.lab-toast').getByText(/^Proses \d+ dimulai\.$/).waitFor();
    check('one that does not begins, and opens', /\/run\/0197/.test(page.url()) && (await page.locator('.pr-run__head').innerText()).includes('ORD-202612-00060'), page.url());
    await page.context().close();
  });

  await section('what the engine says, and events that failed', async () => {
    await mock({ failed: 1 });
    const page = await visit(base, { login: 'agus' });
    await go(page, '/run');
    await page.locator('.pr-engine').waitFor();
    const said = (await page.locator('.pr-engine').innerText()).replace(/\s+/g, ' ');
    check('a part that does not answer is named once, with how many wait for it', /Bagian Tagihan tidak menjawab sejak .+\. \d+ proses menunggu\./.test(said), said);
    check('and the events that could not be worked with', said.includes('2 kejadian tidak bisa diproses.'), said);
    await page.locator('.pr-engine').getByRole('button', { name: 'Lihat' }).click();
    await page.locator('.pr-events li').first().waitFor();
    check('each with what it was about and why', (await page.locator('.pr-events li').first().innerText()).includes('Pesanan dibuat'));
    await page.locator('.pr-events li').first().getByRole('button', { name: 'Proses lagi' }).click();
    await page.locator('.lab-toast').getByText('Kejadiannya diproses lagi.').waitFor();
    await page.locator('.pr-events li').first().getByRole('button', { name: 'Buang…' }).click();
    await dialog(page).getByLabel(/^Alasan/).fill('Sudah ditangani di luar aplikasi');
    await dialog(page).getByRole('button', { name: 'Buang' }).click();
    await page.locator('.lab-toast').getByText('Kejadiannya dibuang.').waitFor();
    const left = await api('/event?status=failed');
    check('worked with again, or thrown away with a reason', left.body.length === 0, left.body);
    await shot(page, 'engine');
    await page.context().close();
  });
}
