// My tasks: what waits for somebody, answered from a phone too, and what happens when the answer cannot be taken:
// somebody else was first, the deadline passed, one asked for it oneself, the connection was gone. Processes are those
// of the mock (mock/runs.ts); /__mock/runs sets up the rest.

export default async function run({ base, browser, check, section }) {
  const { visit, shot } = browser;
  const go = async (page, route) => { await page.goto(`${base}${route}`); await page.locator('.lab-shell').waitFor(); };
  const mock = async (body) => {
    const res = await fetch(`${base}/__mock/runs`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const said = await res.json();
    if (!res.ok) throw new Error(`/__mock/runs ${JSON.stringify(body)}: ${res.status} ${JSON.stringify(said)}`);
    return said;
  };
  const open = async (number) => (await mock()).tasks.find((t) => t.about?.name === number && t.state === 'open');
  /** A process begun for a record by a test reaches its approval a moment later. */
  const waiting = async (number) => { let task; await until(async () => { task = await open(number); return !!task; }); if (!task) throw new Error(`no task for ${number}`); return task; };
  const as = async (login) => {
    const res = await fetch(`${base}/__mock/enter`, { method: 'POST', body: JSON.stringify({ login }) });
    return res.headers.get('set-cookie').split(';')[0];
  };
  const agus = await as('agus');
  const api = async (path) => (await fetch(`${base}/api/flow/v1${path}`, { headers: { cookie: agus } })).json();
  const decisions = async (runId) => (await api(`/run/${runId}/log`)).filter((l) => l.code === 'decided').length;
  const until = async (test, ms = 10_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await new Promise((r) => { setTimeout(r, 250); }); } return false; };
  const confirm = (page) => page.getByRole('dialog');

  await section('what waits, and in the menu', async () => {
    const page = await visit(base, { login: 'budi' });
    await go(page, '/task');
    await page.locator('.pr-line').first().waitFor();
    const heading = await page.locator('.pr-tasks__heading').first().innerText();
    check('the tasks of whoever is signed in, counted', heading === 'Menunggu Anda (2)', heading);
    await page.locator('.po-count__number').waitFor();
    check('the count is on the menu and in the title of the tab', (await page.locator('.po-count__number').innerText()) === '2' && /^\(2\) /.test(await page.title()), [await page.title()]);
    const first = await page.locator('.pr-line').first().innerText();
    check('the one that is due first comes first', first.includes('ORD-202612-00066') && /Rp\s12\.400\.000/.test(first) && /Hari ini|Besok/.test(first), first); // late in the evening it is due tomorrow
    const task = page.locator('.pr-task');
    await task.getByText('Paling lambat').waitFor();
    const text = (await task.innerText()).replace(/\s+/g, ' ');
    check('it says by when, and what the approver needs to know', /Paling lambat (hari ini|besok) \d\d\.\d\d, /.test(text) && text.includes('Pelanggan') && text.includes('PT Maju Jaya') && text.includes('Modem Fiber X1'), text.slice(0, 400));
    check('and what each answer leads to', text.includes('Disetujui Pesanan diterima, lalu tagihan diterbitkan') && /Ditolak atau lewat batas Stok dilepas, pesanan dibatalkan, lalu berakhir: pesanan tidak disetujui\./.test(text), text);
    check('who asked for it', /Diajukan Rina Hartono, /.test(text), text);
    check('an answer that needs a reason says so', (await task.getByRole('button').allInnerTexts()).join('|') === 'Tolak…|Setujui', await task.getByRole('button').allInnerTexts());
    await shot(page, 'tasks');
    await page.context().close();
  });

  await section('answering from a phone, tapping twice', async () => {
    const page = await visit(base, { login: 'budi', width: 'phone' });
    await go(page, '/task');
    await page.locator('.pr-line').first().waitFor();
    check('on a phone the list comes first', await page.locator('.pr-task').count() === 0);
    await page.locator('.pr-line').first().click();
    await page.locator('.pr-task').waitFor();
    const bar = await page.locator('.pr-decide').evaluate((e) => ({ fixed: getComputedStyle(e).position === 'fixed', bottom: Math.round(window.innerHeight - e.getBoundingClientRect().bottom), tall: Math.min(...[...e.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height)) }));
    check('the answers stand at the bottom, in the place of the menu', bar.fixed && bar.bottom <= 1 && bar.tall >= 44 && await page.locator('.lab-sidebar').isHidden(), bar);
    await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    const dialog = confirm(page);
    await dialog.waitFor();
    const asked = (await dialog.innerText()).replace(/\s+/g, ' ');
    check('it asks once more, with what the answer leads to', asked.includes('Setujui pesanan ORD-202612-00066 senilai Rp 12.400.000?') && asked.includes('Pesanan diterima, lalu tagihan diterbitkan.'), asked);
    await shot(page, 'answer-phone', false);
    const { run } = (await mock()).tasks.find((t) => t.about?.name === 'ORD-202612-00066');
    await dialog.getByRole('button', { name: 'Setujui' }).dblclick();
    await page.locator('.lab-toast').getByText('Disetujui').waitFor();
    check('two taps are one answer', await decisions(run) === 1, await decisions(run));
    check('and its process goes on', await until(async () => (await api(`/run/${run}`)).status === 'completed'), (await api(`/run/${run}`)).status);
    await page.locator('.pr-back').click();
    await page.getByText('Terakhir diputuskan').waitFor();
    check('the answered one is with those decided lately', (await page.locator('.pr-lines--past').innerText()).includes('ORD-202612-00066') && (await page.locator('.pr-tasks__heading').first().innerText()) === 'Menunggu Anda (1)');
    await page.context().close();
  });

  await section('somebody else was first', async () => {
    const page = await visit(base, { login: 'budi' });
    const task = await open('ORD-202612-00067');
    await go(page, `/task/${task.id}`);
    await page.locator('.pr-decide').waitFor();
    await mock({ answer: task.id, by: 'usr-sari' });
    await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    await confirm(page).getByRole('button', { name: 'Setujui' }).click();
    const note = page.locator('.pr-note--warn');
    await note.waitFor();
    const said = await note.innerText();
    check('who answered, and when; nothing is sent', /^Sudah disetujui Sari Wulandari .+\. Jawaban Anda tidak dikirim\.$/.test(said.trim()), said);
    check('and there is nothing more to press', await page.locator('.pr-decide').count() === 0);
    await page.context().close();
  });

  await section('the deadline passed', async () => {
    await mock({ start: { about: 'ORD-202612-00062' } });
    const task = await waiting('ORD-202612-00062');
    const page = await visit(base, { login: 'budi' });
    await go(page, `/task/${task.id}`);
    await page.locator('.pr-decide').waitFor();
    await mock({ late: task.id });
    await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    await confirm(page).getByRole('button', { name: 'Setujui' }).click();
    const said = await page.locator('.pr-note--warn').innerText();
    check('an answer after the deadline is not taken, and it says why', /^Batas waktunya lewat pukul \d\d\.\d\d, jadi tugas ini sudah ditutup\.$/.test(said.trim()), said);
    await page.context().close();
  });

  await section('asked for by oneself', async () => {
    await mock({ start: { about: 'ORD-202612-00054', by: 'usr-budi' } });
    const task = await waiting('ORD-202612-00054');
    const page = await visit(base, { login: 'budi' });
    await go(page, '/task');
    await page.locator('.pr-line').first().waitFor();
    check('it is not among the tasks of whoever asked for it', !(await page.locator('.pr-lines').first().innerText()).includes('ORD-202612-00054'));
    await go(page, `/task/${task.id}`);
    await page.locator('.pr-task__title').waitFor();
    const text = await page.locator('.pr-task').innerText();
    check('opened by its address, it says why somebody else decides', text.includes('Anda yang mengajukan pesanan ini, jadi orang lain yang memutuskan.') && await page.locator('.pr-decide').count() === 0, text);
    await page.context().close();
    const sari = await visit(base, { login: 'sari' });
    await go(sari, '/task');
    await sari.locator('.pr-line').first().waitFor();
    check('the other one who may decide has it', (await sari.locator('.pr-lines').first().innerText()).includes('ORD-202612-00054'));
    await sari.context().close();
  });

  await section('somebody has to take something back', async () => {
    const [first] = await api('/run?limit=1');
    const flow = (await api(`/run/${first.id}`)).document;
    const document = { ...flow, steps: flow.steps.map((s) => (s.id === 'accept-order' ? { ...s, undo: { by: { role: 'manajer-penjualan' }, text: 'Hubungi pelanggan dan batalkan penerimaannya.' } } : s)) };
    const { run } = await mock({ start: { about: 'ORD-202612-00061', document, script: { stuck: { at: 'end', code: 'no-answer', params: { component: 'Tagihan', for: '1h' } } } } });
    await until(async () => (await api(`/run/${run}`)).status === 'attention');
    await mock({ cancel: { run, undo: true, by: 'usr-agus', reason: 'Pelanggan membatalkan' } });
    const task = (await mock()).tasks.find((t) => t.run === run && t.state === 'open');
    check('it is a task for whoever the flow names', task?.kind === 'undo', task);
    const page = await visit(base, { login: 'budi' });
    await go(page, `/task/${task.id}`);
    await page.locator('.pr-decide').waitFor();
    check('with one button', (await page.locator('.pr-decide').getByRole('button').allInnerTexts()).join('|') === 'Sudah dikerjakan', await page.locator('.pr-decide').getByRole('button').allInnerTexts());
    await page.locator('.pr-decide').getByRole('button', { name: 'Sudah dikerjakan' }).click();
    const asked = (await confirm(page).innerText()).replace(/\s+/g, ' ');
    check('saying what comes after it', asked.includes('Stok dilepas'), asked);
    await confirm(page).getByRole('button', { name: 'Sudah dikerjakan' }).click();
    await page.locator('.lab-toast').waitFor();
    check('and the process is taken back to the end', await until(async () => (await api(`/run/${run}`)).status === 'undone'), (await api(`/run/${run}`)).status);
    await page.context().close();
  });

  await section('the connection is gone while answering', async () => {
    await mock({ start: { about: 'ORD-202612-00056' } });
    const task = await waiting('ORD-202612-00056');
    const page = await visit(base, { login: 'sari' });
    await go(page, `/task/${task.id}`);
    await page.locator('.pr-decide').waitFor();
    await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    const dialog = confirm(page);
    await dialog.waitFor();
    await page.context().setOffline(true);
    await dialog.getByRole('button', { name: 'Setujui' }).click();
    await dialog.getByText('Belum terkirim. Jawaban Anda masih di sini. Tekan lagi setelah tersambung.').waitFor();
    check('the answer stays where it was', await dialog.isVisible());
    await page.context().setOffline(false);
    await dialog.getByRole('button', { name: 'Setujui' }).click();
    await page.locator('.lab-toast').getByText('Disetujui').waitFor();
    const { run } = (await mock()).tasks.find((t) => t.id === task.id);
    check('pressed again, it is sent once', await decisions(run) === 1, await decisions(run));
    await page.context().close();
  });

  await section('the record is cancelled meanwhile', async () => {
    await mock({ start: { about: 'ORD-202612-00066' } });
    const task = await waiting('ORD-202612-00066');
    const page = await visit(base, { login: 'budi' });
    await go(page, `/task/${task.id}`);
    await page.locator('.pr-decide').waitFor();
    const rina = await as('rina');
    const cancelled = await fetch(`${base}/tmf-api/productOrdering/v5/cancelProductOrder`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: rina }, body: JSON.stringify({ productOrder: { id: 'ORD-202612-00066' }, cancellationReason: 'Pelanggan berubah pikiran' }) });
    check('somebody cancels the record', cancelled.status === 201, cancelled.status);
    await until(async () => (await mock()).tasks.find((t) => t.id === task.id)?.state === 'closed');
    await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    await confirm(page).getByRole('button', { name: 'Setujui' }).click();
    const said = await page.locator('.pr-note--warn').innerText();
    check('the task says it needs no decision any more, and why', said.trim() === 'Tidak perlu diputuskan lagi: Pesanan dibatalkan.', said);
    check('and its process takes back what it did', await until(async () => (await api(`/run/${task.run}`)).status === 'undone'), (await api(`/run/${task.run}`)).status);
    await page.context().close();
  });

  await section('somebody stands in', async () => {
    await mock({ start: { about: 'ORD-202612-00062' } });
    const theirs = await waiting('ORD-202612-00062');
    const page = await visit(base, { login: 'budi' });
    await go(page, '/task');
    await page.getByRole('button', { name: 'Saya berhalangan…' }).click();
    const dialog = confirm(page);
    await dialog.getByRole('combobox').fill('dew');
    await dialog.getByRole('option', { name: /Dewi Lestari/ }).click();
    const tomorrow = new Date(Date.now() + 86_400_000);
    await dialog.getByLabel('Sampai').fill(`${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`);
    await dialog.getByRole('button', { name: 'Simpan' }).click();
    await page.locator('.lab-toast').getByText('Dewi Lestari menggantikan Anda.').waitFor();
    check('a substitute is chosen by name', true);
    await page.context().close();
    const dewi = await visit(base, { login: 'dewi' });
    await go(dewi, '/task');
    await dewi.locator('.pr-line').first().waitFor();
    const listed = await dewi.locator('.pr-lines').first().innerText();
    check('and gets the tasks of whom they stand in for, but not what that one asked for', listed.includes('ORD-202612-00062') && !listed.includes('ORD-202612-00054'), listed);
    await go(dewi, `/task/${theirs.id}`);
    await dewi.locator('.pr-task__title').waitFor();
    const text = await dewi.locator('.pr-task').innerText();
    check('saying for whom', text.includes('Anda menggantikan Budi Santoso.'), text);
    await dewi.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    await confirm(dewi).getByRole('button', { name: 'Setujui' }).click();
    await dewi.locator('.lab-toast').getByText('Disetujui').waitFor();
    const decided = (await api(`/run/${theirs.run}`)).steps.find((s) => s.step === 'approve').decided;
    check('the answer says that it was for them', decided.by?.id === 'usr-dewi' && decided.insteadOf?.id === 'usr-budi', decided);
    await dewi.context().close();
  });

  await section('a task of somebody else', async () => {
    const task = (await mock()).tasks.find((t) => t.state === 'decided');
    const page = await visit(base, { login: 'rina' });
    await go(page, `/task/${task.id}`);
    await page.getByText('Tugas ini bukan untuk Anda.').waitFor();
    check('says that it is not for them', true);
    await page.context().close();
  });

  await section('every width, light and dark', async () => {
    const wrong = [];
    const any = (await mock()).tasks.find((t) => t.state !== 'open') ?? (await mock()).tasks[0];
    for (const width of ['wide', 'tablet', 'phone']) {
      for (const dark of [false, true]) {
        const page = await visit(base, { login: 'sari', width, dark });
        for (const route of ['/task', `/task/${any.id}`]) {
          await go(page, route);
          await page.locator('.pr-tasks').waitFor();
          await page.waitForTimeout(300);
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          if (over > 0) wrong.push(`${route} at ${width}: ${over} px too wide`);
        }
        await page.context().close();
      }
    }
    check('no task page is wider than the screen', wrong.length === 0, wrong);
  });
}
