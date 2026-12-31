// A process that needs somebody, for reasons the services really have: an amount nobody filled in, an order somebody
// closed by hand, a decision nobody may take, stock that cannot be put back, and (with --split) a component that does not answer. What
// each button says before it is pressed is what happens after it.
import { FLOW, ORDER, STOCK } from './kit.mjs';

export default async function run({ base, split, check, api, until, part, enter, go, dialog, content, shot, customer, product, place, orderAt, runOf, taskOf, billsOf, level, flowWith, down, again }) {
  const approve = (order) => taskOf(order).then((t) => decided(t, 'approved'));
  let budi;
  /** What budi answers without a browser before him: this part is about whoever handles processes. */
  async function decided(task, outcome, note) {
    budi ??= await enter('budi');
    const said = await budi.evaluate(async ({ id, body }) => { const res = await fetch(`/api/flow/v1/task/${id}/decide`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `d-${id}` }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() }; }, { id: task.id, body: { outcome, ...(note ? { note } : {}) } });
    if (said.status !== 200) throw new Error(JSON.stringify(said));
  }
  const buttons = async (page) => { await page.locator('.pr-act button').first().waitFor(); return (await page.locator('.pr-act button').allInnerTexts()).join('|'); };
  /** Presses a button, reads what it leads to, fills in why, and does it. */
  async function press(page, name, { reason, choose, more } = {}) {
    await page.locator('.pr-act').getByRole('button', { name }).click();
    if (choose) await dialog(page).getByText(choose).click();
    if (more) await more();
    if (reason) await dialog(page).getByLabel(/^Alasan/).fill(reason);
    const asked = (await dialog(page).innerText()).replace(/\s+/g, ' ');
    await dialog(page).locator('.lab-modal-actions button').last().click();
    await dialog(page).waitFor({ state: 'detached' });
    return asked;
  }
  const stepOf = (run, id) => run.steps.filter((s) => s.step === id).at(-1);

  /** An order nobody said the value of: a manager lets it through, and then there is no amount for the bill. */
  async function worthless(thing, who) {
    const order = await place(who, thing, 2, null);
    await approve(order);
    return { order, run: await runOf(order, 'attention') };
  }

  await part('skipping a step', async () => {
    const [who, thing] = [await customer(), await product({ stock: 10 })];
    const { order, run } = await worthless(thing, who);
    const page = await enter('agus');
    const row = page.locator('.pr-home__row').filter({ hasText: order });
    await row.waitFor({ timeout: 20_000 });
    check('the first page of whoever looks after processes has it, and where it stopped', /Berhenti di .Terbitkan tagihan./.test(await row.innerText()), await row.innerText());
    await shot(page, 'live-attention');
    await row.getByRole('link').click();
    const offered = await buttons(page);
    const why = await page.locator('.pr-cause').innerText();
    check('why it stopped, and what can be done about it', /Isian .Jumlah. kosong/.test(why) && offered === 'Lewati…|Batalkan proses…' && JSON.stringify(run.may) === JSON.stringify(['skip', 'cancel']), [why, offered, run.may]);
    const rina = await enter('rina', `/order-product-order/${order}`);
    await rina.locator('.pr-record--bad').waitFor();
    const line = await rina.locator('.pr-record').innerText();
    check('the page of the order says so to whoever sells, without the way to the process', /Terbitkan tagihan/.test(line) && await rina.locator('.pr-record a').count() === 0, line);
    await rina.context().close();
    const asked = await press(page, 'Lewati…', { reason: 'Tagihan dibuat di kantor pusat' });
    const after = await runOf(order, 'completed');
    check('skipping says what comes next, and that comes', asked.includes('dianggap selesai, lalu prosesnya berakhir') && after.ended?.as === 'completed' && stepOf(after, 'make-bill').state === 'skipped' && stepOf(after, 'make-bill').skipped.by.name === 'Agus Prasetyo', [asked, after.ended, stepOf(after, 'make-bill')]);
    check('and nothing else: there is no bill, and the stock stays on hold', (await billsOf(who)).length === 0 && await level(thing) === 8);
    await page.getByText(/Tagihan dibuat di kantor pusat/).first().waitFor();
    await page.context().close();
  });

  await part('calling a process off', async () => {
    const [who, thing] = [await customer(), await product({ stock: 20 })];
    const page = await enter('agus');
    const first = await worthless(thing, who);
    await go(page, `/run/${first.run.id}`);
    await buttons(page);
    const asked = await press(page, 'Batalkan proses…', { reason: 'Pelanggan tidak jadi' });
    const undone = await runOf(first.order, 'undone');
    check('it says what is taken back and what is not, and does that', asked.includes('Yang dikembalikan: Lepas stok') && asked.includes('Yang tidak bisa dikembalikan: Terima pesanan') && undone.status === 'undone' && await level(thing) === 20, [asked, undone.status, await level(thing)]);
    check('who did it and why is kept, with what could not be taken back', undone.ended.by?.name === 'Agus Prasetyo' && undone.ended.reason === 'Pelanggan tidak jadi' && undone.ended.left.some((l) => l.title === 'Terima pesanan'), undone.ended);
    await page.locator('.pr-cause').getByText(/Terima pesanan/).waitFor();
    const second = await worthless(thing, who);
    await go(page, `/run/${second.run.id}`);
    await buttons(page);
    const plain = await press(page, 'Batalkan proses…', { reason: 'Diurus sendiri', choose: 'Hentikan saja, tanpa mengembalikan apa pun' });
    const stopped = await runOf(second.order, 'cancelled');
    check('stopped only, nothing is taken back', !plain.includes('Yang dikembalikan') && stopped.status === 'cancelled' && await level(thing) === 18, [plain, stopped.status, await level(thing)]);
    await page.context().close();
  });

  await part('a step that is refused, and done again', async () => {
    const restore = await flowWith((d) => ({ ...d, defaults: { ...d.defaults, refused: 'attention' } }), 'Penolakan ditangani orang');
    const [who, thing] = [await customer(), await product({ price: 6_000_000, stock: 10 })];
    const order = await place(who, thing, 2);
    await taskOf(order);
    await restore();
    await api('PATCH', `${ORDER}/productOrder/${order}`, { state: 'completed' }); // somebody closes it by hand meanwhile
    await approve(order);
    await runOf(order, 'attention');
    const page = await enter('agus', '/run?is.status=attention');
    await page.locator('.lab-content').getByText(order).first().click();
    const offered = await buttons(page);
    const why = await page.locator('.pr-cause').innerText();
    check('a component that refuses is named, with what it said', /Pesanan menolak/.test(why) && offered === 'Ulangi sekarang|Lewati…|Batalkan proses…', [why, offered]);
    await shot(page, 'live-refused');
    const once = await press(page, 'Ulangi sekarang');
    check('retrying says that it is safe', once.includes('Aman diulang'), once);
    const still = await until(() => runOf(order), (r) => r.status === 'attention');
    check('while nothing has changed it is refused again', still.attention?.code === 'refused', still.attention);
    await api('PATCH', `${ORDER}/productOrder/${order}`, { state: 'acknowledged' });
    await page.reload();
    await buttons(page);
    await press(page, 'Ulangi sekarang');
    const run = await runOf(order, 'completed');
    check('with its cause gone it goes on to its end, and there is one bill', run.ended?.as === 'completed' && (await billsOf(who)).length === 1, [run.status, run.attention, (await billsOf(who)).length]);
    await page.context().close();
  });

  await part('a decision nobody may take, handed over', async () => {
    // only who sells may decide now, and it is their own order
    const restore = await flowWith((d) => ({ ...d, steps: d.steps.map((s) => (s.id === 'approve' ? { ...s, who: { role: 'admin-penjualan' } } : s)) }), 'Penjual yang memutuskan');
    const [who, thing] = [await customer(), await product({ price: 6_000_000, stock: 10 })];
    const rina = await enter('rina');
    const made = await rina.evaluate(async (sent) => { const res = await fetch('/bff/do/place-order', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `rina-${Date.now()}` }, body: JSON.stringify(sent) }); return res.json(); }, { customer: { id: who.id, '@referredType': 'Organization' }, items: [{ product: { id: thing.id }, quantity: 2 }] });
    await rina.context().close();
    const order = made.record.id;
    const run = await runOf(order, 'attention');
    await restore();
    check('the engine sees that nobody can answer', run.attention?.code === 'nobody', run.attention);
    const page = await enter('agus', `/run/${run.id}`);
    const offered = await buttons(page);
    check('and its page offers to hand it over', offered.includes('Alihkan…') && /Tidak ada yang boleh memutuskan/.test(await page.locator('.pr-cause').innerText()), [offered, await page.locator('.pr-cause').innerText()]);
    await press(page, 'Alihkan…', { reason: 'Rina yang mengajukan', more: async () => { await dialog(page).getByRole('combobox').fill('Budi'); await dialog(page).getByRole('option').first().click(); } });
    await runOf(order, 'waiting');
    const other = await enter('budi', '/task');
    await other.locator('.pr-tasks__list').getByText(order).first().waitFor();
    check('whoever it went to has it among their tasks', true);
    await other.context().close();
    await approve(order);
    const after = await runOf(order, 'completed');
    check('and their answer counts', after.ended?.as === 'completed' && stepOf(after, 'approve').decided.by.name === 'Budi Santoso', [after.status, stepOf(after, 'approve').decided]);
    await page.context().close();
  });

  await part('taking back that fails', async () => {
    const [who, thing] = [await customer(), await product({ price: 6_000_000, stock: 10 })];
    const order = await place(who, thing, 2);
    const task = await taskOf(order);
    await api('DELETE', `${STOCK}/productStock/${thing.shelf}`);
    await decided(task, 'rejected', 'Tidak jadi');
    const run = await runOf(order, 'attention');
    const page = await enter('agus', `/run/${run.id}`);
    const offered = await buttons(page);
    const why = await page.locator('.pr-cause').innerText();
    check('what cannot be taken back waits for somebody, with the words of the component', run.attention?.code === 'undo-failed' && offered === 'Ulangi sekarang|Lewati…' && /Catatan stok asalnya sudah dihapus/.test(why), [run.attention, why, offered]);
    const steps = await page.locator('.pr-steps').innerText();
    check('and the step that waits for it reads as a sentence', /[Ss]edang dikembalikan/.test(steps) && !/Menunggu batalkan/.test(steps), steps);
    await shot(page, 'live-undo-failed');
    const asked = await press(page, 'Lewati…', { reason: 'Barangnya sudah dihitung ulang' });
    const after = await runOf(order, 'completed');
    check('taken care of by hand, the rest is taken back', asked.includes('dianggap sudah Anda kembalikan sendiri') && after.ended?.title === 'Pesanan tidak disetujui' && (await orderAt(order)).state === 'cancelled', [asked, after.status, after.ended]);
    await page.context().close();
  });

  if (split) {
    await part('a component that does not answer', async () => {
      const restore = await flowWith((d) => ({ ...d, defaults: { ...d.defaults, retry: { for: '1m' } } }), 'Satu menit');
      const [who, thing] = [await customer(), await product({ stock: 10 })];
      const page = await enter('agus', '/run', { expected: [STOCK, `${FLOW}/engine`] });
      down('stock');
      const orders = [await place(who, thing, 1), await place(who, thing, 2)];
      await Promise.all(orders.map((o) => runOf(o, 'running', 'waiting', 'attention')));
      await restore();
      await page.locator('.pr-engine, .pr-note').filter({ hasText: /Stok tidak menjawab/ }).first().waitFor({ timeout: 40_000 });
      check('the page of the processes names the part that is away, once, and how many wait for it', /2 proses menunggu/.test(await content(page)), (await content(page)).slice(0, 400));
      await shot(page, 'live-engine');
      const runs = [];
      for (const order of orders) runs.push(await until(() => runOf(order), (r) => r.status === 'attention', 110_000));
      check('after a minute somebody has to look', runs.every((r) => r.attention?.code === 'no-answer'), runs.map((r) => [r.status, r.attention]));
      await go(page, `/run/${runs[0].id}`);
      const offered = await buttons(page);
      const why = await page.locator('.pr-cause').innerText();
      check('it says who did not answer, for how long and how often', /Stok tidak menjawab selama 1 menit, \d+ kali dicoba/.test(why) && offered === 'Ulangi sekarang|Lewati…|Batalkan proses…', [why, offered]);
      await go(page, `/run/${runs[1].id}`);
      await buttons(page);
      await again();
      await go(page, `/run/${runs[0].id}`);
      await buttons(page);
      const asked = await press(page, 'Ulangi sekarang');
      const after = await runOf(orders[0], 'completed');
      check('once it is back, retrying does it once and goes on', asked.includes('Aman diulang') && after.ended?.as === 'completed' && await level(thing) === 9, [asked, after.status, await level(thing)]);
      await go(page, `/run/${runs[1].id}`);
      await buttons(page);
      await press(page, 'Batalkan proses…', { reason: 'Tidak jadi' });
      const off = await runOf(orders[1], 'undone', 'cancelled');
      check('and the one that is called off took nothing', await level(thing) === 9, [off.status, off.ended, await level(thing)]);
      await page.context().close();
    });
  }
  void base;
  await budi?.context().close();
}
