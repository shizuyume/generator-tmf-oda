// Deciding, over the real engine: a task with what each answer leads to, answered from a phone; two people at the same
// task; an order one placed oneself; somebody who stands in for another; a record changed after it was asked about; and a
// deadline that passes, with an answer that comes too late.
import { FLOW, ORDER } from './kit.mjs';

export default async function run({ check, api, until, part, sleep, enter, go, button, dialog, rows, content, settled, shot, customer, product, place, orderAt, runOf, taskOf, level, flowWith }) {
  const who = await customer();
  const thing = await product({ price: 4_000_000, stock: 200 });
  const large = () => place(who, thing, 3); // 12 million: a manager decides
  const decide = async (page, answer, note) => {
    await page.locator('.pr-decide').getByRole('button', { name: answer }).click();
    if (note) await dialog(page).getByRole('textbox').fill(note);
    const asked = (await dialog(page).innerText()).replace(/\s+/g, ' ');
    await dialog(page).getByRole('button', { name: answer.replace('…', ''), exact: true }).click();
    return asked;
  };

  await part('a decision from a phone', async () => {
    const order = await large();
    const task = await taskOf(order);
    const page = await enter('budi', '/', { width: 'phone' });
    const row = page.locator('.pr-home__row').filter({ hasText: order });
    await row.waitFor({ timeout: 30_000 });
    check('what waits for a decision is on the first page, with what it comes to and by when', /Rp\s12\.000\.000/.test(await row.innerText()) && /\d\d\.\d\d/.test(await row.locator('.pr-home__due').innerText()), await row.innerText());
    await row.getByRole('link').click();
    await page.locator('.pr-decide').waitFor();
    const text = await content(page);
    check('what it is about, though who decides may not see all of it', text.includes(who.name) && text.includes(thing.name) && text.includes('Pesanan diterima, lalu tagihan diterbitkan') && /stok dilepas/i.test(text), text);
    await shot(page, 'live-task-phone', false);
    const asked = await decide(page, 'Setujui');
    check('it is asked once more, with what comes of it', /Rp\s12\.000\.000/.test(asked) && asked.includes('tagihan diterbitkan'), asked);
    await page.getByText(/Anda sudah memutuskan: Setujui/).first().waitFor();
    const run = await runOf(order, 'completed');
    check('the answer moves its process on, to its end', run.status === 'completed' && run.ended?.as === 'completed' && (await orderAt(order)).state === 'inProgress.accepted', run);
    check('and the list of what one decided lately has it', (await api('GET', `/api/flow/v1/task/${task.id}`)).decided?.by?.name === 'Budi Santoso');
    await page.context().close();
  });

  await part('the process of a task', async () => {
    const order = await large();
    const page = await enter('budi', `/order-product-order/${order}`);
    await page.locator('.pr-record').getByText(/Menunggu/).waitFor({ timeout: 20_000 });
    const line = await page.locator('.pr-record').innerText();
    check('the order says where its process is, above everything', /Persetujuan manajer/i.test(line) && line.includes('Pesanan sampai tagihan'), line);
    const task = await taskOf(order);
    const sari = await enter('sari', `/task/${task.id}`);
    await decide(sari, 'Setujui');
    await sari.getByText(/Anda sudah memutuskan/).first().waitFor();
    await page.locator('.dt-header .neuron-badge', { hasText: 'Disetujui' }).waitFor({ timeout: 25_000 });
    check('it moves on while one looks, without the page being opened again', await page.locator('.pr-record').count() === 0);
    await page.getByRole('tab', { name: /^Proses/ }).click();
    await page.getByRole('link', { name: /Pesanan sampai tagihan/ }).click();
    await page.getByText('Terbitkan tagihan').first().waitFor();
    const text = await content(page);
    check('and who decided what, step by step', text.includes('Setujui, Sari Wulandari') && text.includes('Pesan stok') && text.includes('Lainnya') === false, text);
    await shot(page, 'live-process');
    await go(page, '/run?is.status=completed');
    await page.locator('.lab-content').getByText(order).first().waitFor();
    check('the list of processes finds it', true);
    await page.context().close();
    await sari.context().close();
  });

  await part('two people at the same task', async () => {
    const order = await large();
    const task = await taskOf(order);
    const [budi, sari] = [await enter('budi', `/task/${task.id}`, { expected: [`409 POST ${FLOW}/task/`] }), await enter('sari', `/task/${task.id}`)];
    for (const page of [budi, sari]) await page.locator('.pr-decide').waitFor();
    await decide(sari, 'Tolak…', 'Melebihi anggaran');
    await sari.getByText(/Anda sudah memutuskan: Tolak/).first().waitFor();
    await decide(budi, 'Setujui');
    const said = await budi.locator('.pr-note--warn').innerText();
    check('the second one reads who was first, and that their answer was not sent', /Sudah ditolak Sari Wulandari/.test(said) && said.includes('Jawaban Anda tidak dikirim'), said);
    const run = await runOf(order, 'completed', 'undone');
    check('the first answer counts', run.ended?.as === 'stopped' && (await orderAt(order)).state === 'cancelled', run.ended);
    await budi.context().close();
    await sari.context().close();
  });

  await part('an order one placed oneself, and somebody who stands in', async () => {
    // budi may place orders now, and sari is away and names agus
    const admin = await enter('dewi', '/people-role/manajer-penjualan?tab=permissions');
    await admin.getByRole('checkbox', { name: 'Buat: Pesanan', exact: true }).click();
    for (const box of ['Lihat: Barang', 'Lihat: Harga barang']) { const b = admin.getByRole('checkbox', { name: box, exact: true }); if (await b.count() && !(await b.isChecked())) await b.click(); }
    await button(admin, 'Simpan hak akses').click();
    await admin.locator('.lab-toast').first().waitFor();
    await admin.context().close();
    await sleep(5500); // so long a front door remembers what somebody may do
    const sari = await enter('sari', '/task');
    await button(sari, 'Saya berhalangan…').click();
    const box = dialog(sari).getByRole('combobox').first();
    await box.fill('Agus');
    await dialog(sari).getByRole('option').first().click();
    const until_ = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await dialog(sari).getByLabel(/^(Sampai|Hingga)/).fill(until_);
    await dialog(sari).getByRole('button', { name: /^Simpan/ }).click();
    await sari.locator('.lab-toast').first().waitFor();
    check('somebody who is away names who decides for them', /Agus/.test(await sari.locator('.lab-toast').first().innerText()), await sari.locator('.lab-toast').first().innerText());
    await sari.context().close();

    const budi = await enter('budi', '/order-product-order/new');
    const order = await (async () => {
      const body = { customer: { id: who.id, '@referredType': 'Organization' }, items: [{ product: { id: thing.id }, quantity: 3 }] };
      const answer = await budi.evaluate(async (sent) => { const res = await fetch('/bff/do/place-order', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `own-${Date.now()}` }, body: JSON.stringify(sent) }); return res.json(); }, body);
      if (!answer.record) throw new Error(JSON.stringify(answer));
      return answer.record.id;
    })();
    const task = await taskOf(order);
    await go(budi, `/task/${task.id}`);
    await budi.locator('.pr-task__title').waitFor();
    const text = await budi.locator('.pr-task').innerText();
    check('nobody decides about their own order, and it says so', text.includes('Anda yang mengajukan pesanan ini, jadi orang lain yang memutuskan.') && await budi.locator('.pr-decide').count() === 0, text);
    await go(budi, '/task');
    await settled(budi);
    check('it is not among their tasks', !(await budi.locator('.pr-tasks__list').innerText()).includes(order));
    await budi.context().close();

    const agus = await enter('agus', `/task/${task.id}`);
    await agus.locator('.pr-decide').waitFor();
    check('whoever stands in has it, and reads for whom', (await agus.locator('.pr-task').innerText()).includes('Anda menggantikan Sari Wulandari'), await agus.locator('.pr-task').innerText());
    await decide(agus, 'Setujui');
    await agus.getByText(/Anda sudah memutuskan/).first().waitFor();
    const run = await runOf(order, 'completed');
    const step = run.steps.find((s) => s.step === 'approve');
    check('the process says who decided, and instead of whom', step.decided?.by?.name === 'Agus Prasetyo' || (/^Agus/.test(step.decided?.by?.name) && step.decided.insteadOf?.name === 'Sari Wulandari'), step.decided);
    await button(agus, 'Saya berhalangan…').click();
    await dialog(agus).getByText(/Sari Wulandari/).waitFor();
    check('and that they do is told to them', true);
    await agus.context().close();
    const back = await enter('sari', '/task');
    await button(back, 'Saya berhalangan…').click();
    await dialog(back).locator('.pr-note .dt-link').first().click();
    await back.locator('.lab-toast').first().waitFor();
    await back.context().close();
  });

  await part('a record that changed after it was asked about', async () => {
    const order = await large();
    const task = await taskOf(order);
    await sleep(1500);
    await api('PATCH', `${ORDER}/productOrder/${order}`, { description: 'Alamatnya pindah' });
    await until(() => api('GET', `/api/flow/v1/task/${task.id}`), (t) => t.aboutChangedAt);
    const page = await enter('budi', `/task/${task.id}`);
    await page.locator('.pr-task__title').waitFor();
    const text = await page.locator('.pr-task').innerText();
    check('whoever decides is told that it changed, and when', /diubah/.test(text) && /sesudah persetujuan diminta/.test(text), text);
    await page.context().close();
  });

  await part('a deadline that passes', async () => {
    const restore = await flowWith((d) => ({ ...d, steps: d.steps.map((s) => (s.id === 'approve' ? { ...s, due: '1m', remind: undefined } : s)) }), 'Batas satu menit');
    const before = await level(thing);
    const order = await large();
    const task = await taskOf(order); // it has begun, with this version
    await restore();
    const page = await enter('budi', `/task/${task.id}`, { expected: [`409 POST ${FLOW}/task/`] });
    await page.locator('.pr-decide').waitFor();
    check('a task says by when, and what happens then', /^Paling lambat hari ini \d\d\.\d\d/.test(await page.locator('.pr-due').innerText()) && /lewat batas/i.test(await page.locator('.pr-task').innerText()), await page.locator('.pr-task').innerText());
    await page.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click(); // and then they go for a coffee
    await taskOf(order, 'closed', 100_000);
    await dialog(page).getByRole('button', { name: 'Setujui', exact: true }).click();
    const said = await page.locator('.pr-note--warn').innerText();
    check('an answer after it is not taken, and it says why', /^Batas waktunya lewat .*jadi tugas ini sudah ditutup\.$/.test(said.trim()), said);
    const run = await runOf(order, 'completed');
    check('nobody answered: the order is cancelled, and its stock is back', run.ended?.as === 'stopped' && (await orderAt(order)).state === 'cancelled' && await level(thing) === before, [run.ended, before, await level(thing)]);
    await page.context().close();
  });
  void rows;
}
