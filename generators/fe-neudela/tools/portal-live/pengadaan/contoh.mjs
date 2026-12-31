// A fresh application with its examples: `run --seed` asks for goods through the front door as somebody who may, so every
// purchase has begun its process, and the first page has something to say to everybody. Done again it doubles nothing.
import { BUY, FLOW, SUPPLIER } from './kit.mjs';

export const seed = 'all';

export default async function run({ check, api, until, part, enter, settled, content, shot, stop, start, said }) {
  const how = async () => Object.fromEntries(await Promise.all(Object.entries({ supplier: `${SUPPLIER}/organization`, item: `${BUY}/item`, purchase: `${BUY}/purchaseOrder` }).map(async ([name, at]) => [name, (await api('GET', `${at}/stats`)).count])));
  const before = await how();
  check('run --seed puts every example in', JSON.stringify(before) === JSON.stringify({ supplier: 3, item: 3, purchase: 4 }) && !/ditolak|peringatan/.test(said), [before, said]);
  const runs = await until(() => api('GET', `${FLOW}/run?limit=100`), (all) => all.length === 4 && all.every((r) => r.status === 'waiting'));
  check('each purchase waits for the head of the department', runs.length === 4 && runs.every((r) => r.status === 'waiting' && r.now[0].title === 'Persetujuan kepala bagian'), runs.map((r) => [r.about?.name, r.status, r.now, r.attention]));
  const orders = await api('GET', `${BUY}/purchaseOrder?limit=100`);
  check('a purchase comes to what its goods cost', orders.every((o) => o.line.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0) === Number(o.totalAmount)), orders.map((o) => [o.totalAmount, o.line]));

  await part('the first page of a fresh application', async () => {
    for (const [login, wanted] of [['sinta', ['Nilai pembelian', 'Pembelian menurut status', 'Pemasok terbesar', 'PT Komputer Sejahtera', 'Diajukan']], ['budi', ['Menunggu keputusan Anda', 'Persetujuan kepala bagian', 'Periksa']]]) {
      const page = await enter(login);
      await settled(page);
      await page.waitForFunction((words) => words.every((w) => document.querySelector('.lab-content').textContent.includes(w)), wanted).catch(() => {});
      const text = await content(page);
      check(`it has something to say to ${login}`, wanted.every((w) => text.includes(w)) && !/Coba lagi/.test(text), text);
      await shot(page, `live-b-contoh-${login}`);
      await page.context().close();
    }
  });

  await part('the examples once more', async () => {
    await stop();
    const out = await start('--seed');
    const after = await how();
    check('--seed again doubles nothing', JSON.stringify(after) === JSON.stringify(before) && !/ditolak/.test(out), [after, out]);
  });
}
