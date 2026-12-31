// What does not go through, and is taken back in the right order: an order cancelled by hand while its process waits, one
// a manager rejects, one that is more than there is in stock, and two that want the last of it. And a flow somebody
// starts from the page of a record.
import crypto from 'node:crypto';
import { FLOW } from './kit.mjs';

export default async function run({ check, api, until, part, enter, go, button, dialog, content, settled, shot, customer, product, place, orderAt, runOf, runsOf, taskOf, billsOf, level }) {
  const back = (run) => run.steps.map((s) => [s.step, s.state, s.undo?.state]).filter(([, state]) => state === 'undone');

  await part('an order cancelled while its process waits', async () => {
    const who = await customer();
    const thing = await product({ price: 4_000_000, stock: 10 });
    const order = await place(who, thing, 3);
    const task = await taskOf(order);
    const [budi, page] = [await enter('budi', `/task/${task.id}`, { expected: [`409 POST ${FLOW}/task/`] }), await enter('rina', `/order-product-order/${order}`)];
    await budi.locator('.pr-decide').waitFor();
    await page.locator('.pr-record').getByText(/Menunggu/).waitFor();
    check('its stock is on hold', await level(thing) === 7, await level(thing));
    const cancel = page.locator('.dt-header__actions').getByRole('button', { name: 'Batalkan pesanan' }).or(page.getByRole('menuitem', { name: 'Batalkan pesanan' })).first();
    if (!(await cancel.isVisible())) await page.locator('.rs-more button').first().click();
    await cancel.click();
    await dialog(page).getByRole('textbox').first().fill('Pelanggan berubah pikiran');
    await dialog(page).getByRole('button', { name: 'Batalkan pesanan' }).click();
    await page.locator('.dt-header .neuron-badge', { hasText: 'Dibatalkan' }).waitFor({ timeout: 20_000 });
    const run = await runOf(order, 'undone', 'completed');
    check('its process ends, and says because of what', run.status === 'undone' && run.ended?.title === 'Pesanan dibatalkan', [run.status, run.ended]);
    check('what was done is taken back: the stock is there again', await level(thing) === 10 && JSON.stringify(back(run)) === JSON.stringify([['reserve', 'undone', 'done']]), [await level(thing), back(run)]);
    check('there is no bill', (await billsOf(who)).length === 0);
    await page.locator('.pr-record').waitFor({ state: 'detached', timeout: 15_000 });
    await page.getByRole('tab', { name: /^Proses/ }).click();
    check('the page of the order says how its process ended', /Dibatalkan/.test(await page.locator('.pr-record-runs').innerText()), await page.locator('.pr-record-runs').innerText());
    await shot(page, 'live-cancelled');
    // the manager had it open all the time
    await budi.locator('.pr-decide').getByRole('button', { name: 'Setujui' }).click();
    await dialog(budi).getByRole('button', { name: 'Setujui', exact: true }).click();
    const said = await budi.locator('.pr-note--warn').innerText();
    check('whoever still had the task open reads why nobody has to decide', said.includes('Tidak perlu diputuskan lagi') && said.includes('Pesanan dibatalkan'), said);
    await page.context().close();
    await budi.context().close();
  });

  await part('an order that is rejected', async () => {
    const who = await customer();
    const thing = await product({ price: 4_000_000, stock: 10 });
    const order = await place(who, thing, 4);
    const task = await taskOf(order);
    const page = await enter('budi', `/task/${task.id}`, { expected: [] });
    await page.locator('.pr-decide').getByRole('button', { name: 'Tolak…' }).click();
    const asked = (await dialog(page).innerText()).replace(/\s+/g, ' ');
    check('what rejecting leads to is said first, in the order it happens', /[Ss]tok dilepas.*pesanan dibatalkan/.test(asked), asked);
    await dialog(page).getByRole('button', { name: 'Tolak', exact: true }).click();
    check('it wants a reason', await dialog(page).isVisible());
    await dialog(page).getByRole('textbox').fill('Melebihi anggaran');
    await dialog(page).getByRole('button', { name: 'Tolak', exact: true }).click();
    await page.getByText(/Anda sudah memutuskan: Tolak/).first().waitFor();
    const run = await runOf(order, 'completed');
    const log = await api('GET', `${FLOW}/run/${run.id}/log?limit=100`);
    const at = (code, step) => log.findIndex((l) => l.code === code && l.step === step);
    check('first the stock goes back, then the order is cancelled', at('undone', 'reserve') >= 0 && at('undone', 'reserve') < at('done', 'cancel-order'), log.map((l) => [l.code, l.step]));
    check('and so it is', await level(thing) === 10 && (await orderAt(order)).state === 'cancelled' && run.ended?.title === 'Pesanan tidak disetujui', [await level(thing), run.ended]);
    await go(page, `/run/${run.id}`);
    await page.locator('.pr-steps').waitFor();
    await page.locator('.pr-step__head').filter({ hasText: 'Persetujuan manajer' }).click();
    const text = await content(page);
    check('its page tells the same, with the reason', text.includes('Melebihi anggaran') && text.includes('Pesanan tidak disetujui') && /dikembalikan/i.test(text), text);
    await shot(page, 'live-rejected');
    await page.context().close();
  });

  await part('too little stock, and the last of it', async () => {
    const who = await customer();
    const thing = await product({ price: 100_000, stock: 5 });
    const order = await place(who, thing, 6);
    const run = await runOf(order, 'completed');
    check('it is on hold, and nothing was taken from the stock', run.ended?.title === 'Pesanan ditahan' && (await orderAt(order)).state === 'held' && await level(thing) === 5, run.ended);
    const page = await enter('rina');
    await settled(page);
    const todo = page.locator('.dt-card, .lab-content section').filter({ hasText: 'Pesanan ditahan' }).first();
    await todo.getByText(order).first().waitFor();
    check('the first page has it under what is on hold', true);
    await go(page, `/order-product-order/${order}`);
    await page.locator('.dt-header .neuron-badge', { hasText: 'Ditahan' }).waitFor();
    await settled(page);
    check('and the order says why', (await content(page)).includes('Stok tidak cukup'), await content(page));
    await shot(page, 'live-held');
    await page.context().close();
    const agus = await enter('agus', `/run/${run.id}`);
    await agus.locator('.pr-steps').waitFor();
    check('its process says which step was refused, in words', /stok tidak cukup/i.test(await agus.locator('.pr-steps').innerText()), await agus.locator('.pr-steps').innerText());
    await agus.context().close();

    const two = await Promise.all([place(who, thing, 4), place(who, thing, 4)]);
    await Promise.all(two.map((o) => runOf(o, 'completed')));
    const states = (await Promise.all(two.map(orderAt))).map((o) => o.state).sort();
    check('of two that want the last of it one gets it and the other is on hold', JSON.stringify(states) === JSON.stringify(['held', 'inProgress.accepted']) && await level(thing) === 1, [states, await level(thing)]);
  });

  await part('a flow started from the page of a record', async () => {
    const name = `telepon-${crypto.randomBytes(3).toString('hex')}`;
    const { id } = await api('POST', `${FLOW}/flow`, { title: 'Telepon pelanggan', from: 'empty' }, { key: name });
    const document = {
      apiVersion: 'flow/v1', kind: 'Flow', name: id, title: 'Telepon pelanggan',
      start: { manual: { ask: [{ name: 'order', type: 'reference', to: 'order.productOrder', title: 'Pesanan', required: true }, { name: 'about', type: 'text', title: 'Tentang apa', required: true }] }, about: 'start.order' },
      steps: [
        { id: 'call', title: 'Telepon pelanggannya', type: 'approval', who: { role: 'manajer-penjualan' }, show: ['start.order', 'start.about'], outcomes: [{ id: 'done', title: 'Sudah ditelepon', next: 'end' }, { id: 'not', title: 'Tidak diangkat', next: 'end' }] },
        { id: 'end', title: 'Selesai', type: 'end' },
      ],
    };
    const saved = await api('PUT', `${FLOW}/flow/${id}/draft`, { document });
    if (saved.problems.some((p) => p.level === 'error')) throw new Error(JSON.stringify(saved.problems));
    await api('POST', `${FLOW}/flow/${id}/publish`, { note: 'Uji' }, { key: `${name}-p` });
    const order = await place(await customer(), await product(), 1);
    await runOf(order, 'completed');
    const page = await enter('agus', `/order-product-order/${order}`);
    await page.getByRole('tab', { name: /^Proses/ }).click();
    await button(page, 'Mulai proses…').click();
    await dialog(page).getByLabel(/^Tentang apa/).waitFor();
    const asked = await dialog(page).innerText();
    check('it is offered there, with the order filled in, and the one that had its turn is not', asked.includes('Telepon pelanggan') && asked.includes(order) && !asked.includes('Pesanan sampai tagihan') && await dialog(page).getByRole('combobox').count() === 0, asked);
    await dialog(page).getByLabel(/^Tentang apa/).fill('Jam kirim');
    await dialog(page).getByRole('button', { name: 'Mulai', exact: true }).click();
    await page.locator('.pr-record').getByText(/Telepon pelanggan/).first().waitFor();
    const [run] = await until(() => runsOf(order), (all) => all.length === 2);
    check('and it runs about this order, which says so', run.status === 'waiting' && run.about?.id === order, run);
    await shot(page, 'live-started');
    await page.context().close();
    await api('POST', `${FLOW}/run/${run.id}/cancel`, { reason: 'Uji selesai', undo: false });
    await api('POST', `${FLOW}/flow/${id}/pause`, {});
  });
}
