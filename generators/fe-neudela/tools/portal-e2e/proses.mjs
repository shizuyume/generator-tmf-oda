// All processes and one of them: every status in an icon and a word, a sentence for where each one is, its steps as a
// timeline with all eleven kinds of steps, the picture of its flow, its history; five thousand of them; and somebody
// who may not look at them. A portal without the flow part (src/flow) has the timeline all the same.
import { RUNS } from '../neudela-flow-samples.mjs';

/** Processes of the contract as the engine would answer them, with the flow each follows (testdata/flow/runs). */
const sample = (name) => structuredClone(RUNS[name]);

export default async function run({ base, browser, check, section, startPortal }) {
  const { visit, shot } = browser;
  const go = async (page, route) => { await page.goto(`${base}${route}`); await page.locator('.lab-shell').waitFor(); };
  const mock = async (body) => {
    const res = await fetch(`${base}/__mock/runs`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const said = await res.json();
    if (!res.ok) throw new Error(`/__mock/runs ${JSON.stringify(body)}: ${res.status} ${JSON.stringify(said)}`);
    return said;
  };
  const until = async (test, ms = 10_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await new Promise((r) => { setTimeout(r, 250); }); } return false; };
  const rows = (page) => page.locator('.lt-table[aria-busy="false"] tbody tr');
  const { runs } = await mock();
  const of = (status, test = () => true) => runs.find((r) => r.status === status && test(r));

  await section('all processes, a few at a time', async () => {
    const page = await visit(base, { login: 'agus' });
    await go(page, '/run');
    await rows(page).first().waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.pr-chip__count').length === 6);
    const chips = await page.locator('.pr-chip').allInnerTexts();
    const count = (name) => Number(chips.find((c) => c.startsWith(name))?.replace(/\D+/g, '') ?? -1);
    check('which ones, each counted by the service', count('Semua') === runs.length && count('Perlu ditangani') === runs.filter((r) => r.status === 'attention').length && count('Aktif') === runs.filter((r) => ['held', 'running', 'waiting', 'attention', 'undoing'].includes(r.status)).length, chips);
    const first = await rows(page).first().innerText();
    check('the newest first, with where it is now', first.includes(String(Math.max(...runs.map((r) => r.number)))), first);
    await page.locator('.pr-chip').filter({ hasText: 'Perlu ditangani' }).click();
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('.lt-table[aria-busy="false"] tbody tr')]; return r.length > 0 && r.every((x) => x.textContent.includes('Perlu ditangani')); });
    check('those that wait for somebody, kept in the address', new URL(page.url()).search.includes('is.status=attention'), page.url());
    await shot(page, 'runs');
    await page.locator('.pr-chip').filter({ hasText: 'Semua' }).click();
    const stuck = of('attention');
    await page.getByPlaceholder('Cari nomor atau nama…').fill(String(stuck.number));
    await page.waitForFunction((n) => { const r = [...document.querySelectorAll('.lt-table[aria-busy="false"] tbody tr')]; return r.length === 1 && r[0].textContent.includes(String(n)); }, stuck.number);
    check('looked for by its number', true);
    await rows(page).first().click();
    await page.locator('.pr-cause').waitFor();
    check('and opened', new URL(page.url()).pathname === `/run/${stuck.id}`, page.url());
    await page.context().close();
  });

  await section('every status, in a word and a sentence', async () => {
    const page = await visit(base, { login: 'agus' });
    const wanted = {
      held: ['Ditunda', /^Ditahan sampai alurnya dilanjutkan\.$/],
      running: ['Berjalan', /^Sedang mengerjakan “.+”$/],
      waiting: ['Menunggu', /^Menunggu persetujuan manajer, paling lambat (hari ini|besok) \d\d\.\d\d$/],
      attention: ['Perlu ditangani', /^Berhenti di “Terbitkan tagihan”$/],
      undoing: ['Sedang dibatalkan', /^Sedang mengembalikan “.+”$/],
      completed: ['Selesai|Berhenti', /^(Selesai .+|Berhenti: .+)$/],
      undone: ['Dibatalkan', /^Dibatalkan .+: pesanan dibatalkan$/],
      cancelled: ['Dihentikan', /^Dihentikan .+$/],
    };
    const wrong = [];
    for (const [status, [word, sentence]] of Object.entries(wanted)) {
      const one = of(status);
      if (!one) { wrong.push(`no process is ${status}`); continue; }
      await go(page, `/run/${one.id}`);
      await page.locator('.pr-cause__title').waitFor();
      const [badge, said] = [await page.locator('.pr-run__head .pr-mark').innerText(), await page.locator('.pr-cause__title').innerText()];
      if (!new RegExp(`^(${word})$`).test(badge.trim()) || !sentence.test(said.trim())) wrong.push(`${status}: ${badge} / ${said}`);
    }
    check('each status has its icon, word and sentence', wrong.length === 0, wrong);
    const stuck = of('attention');
    await go(page, `/run/${stuck.id}`);
    const cause = (await page.locator('.pr-cause').innerText()).replace(/\s+/g, ' ');
    check('why it waits for somebody, and what is safe', cause.includes('Bagian Tagihan tidak menjawab selama 1 jam, 14 kali dicoba.') && cause.includes('Periksa di sana dulu supaya tidak terjadi dua kali.'), cause);
    const ended = of('cancelled');
    await go(page, `/run/${ended.id}`);
    check('who stopped it, and why', /Dihentikan Agus Prasetyo: -\./.test(await page.locator('.pr-cause').innerText()), await page.locator('.pr-cause').innerText());
    await shot(page, 'run-cancelled');
    await page.context().close();
  });

  await section('all eleven kinds of steps', async () => {
    // processes of the contract as the engine would answer them, and one of this application that waits for a while
    const [first] = runs.filter((r) => r.status === 'completed');
    const agus = await (await fetch(`${base}/__mock/enter`, { method: 'POST', body: JSON.stringify({ login: 'agus' }) })).headers.get('set-cookie').split(';')[0];
    const flow = (await (await fetch(`${base}/api/flow/v1/run/${first.id}`, { headers: { cookie: agus } })).json()).document;
    const document = { ...flow, steps: flow.steps.flatMap((s) => (s.id === 'accept-order' ? [{ ...s, next: 'rest' }, { id: 'rest', title: 'Tunggu sehari', type: 'wait', for: '1d', next: 'make-bill' }] : [s])) };
    const { run: waiting } = await mock({ start: { about: 'ORD-202612-00061', document } });
    await until(async () => (await mock()).runs.find((r) => r.id === waiting)?.status === 'waiting');
    const each = sample('each');
    const undone = sample('overdue');
    await mock({ put: [each, undone] });
    const page = await visit(base, { login: 'agus' });
    const kinds = new Set();
    for (const id of [each.id, undone.id, waiting, first.id]) {
      await go(page, `/run/${id}`);
      await page.locator('.pr-steps').first().waitFor();
      for (const k of await page.locator('.pr-step[data-type]').evaluateAll((all) => all.map((e) => e.dataset.type))) kinds.add(k);
    }
    const eleven = ['action', 'find', 'decision', 'approval', 'wait', 'waitEvent', 'parallel', 'each', 'flow', 'undo', 'end'];
    check('every kind of step is in a timeline', eleven.every((k) => kinds.has(k)), [...kinds]);
    await go(page, `/run/${each.id}`);
    await page.locator('.pr-steps').first().waitFor();
    const ways = await page.locator('.pr-way__title').allInnerTexts();
    check('ways that go on at the same time, under their own titles', ways.includes('Pengiriman') && ways.includes('Tempat'), ways);
    const lines = await page.locator('.pr-step--rows > details > summary').allInnerTexts();
    check('what is done for every line is folded under its step', lines.some((l) => /^Periksa setiap barang: \d+ dari \d+$/.test(l)), lines);
    await shot(page, 'run-each');
    await go(page, `/run/${of('attention').id}`);
    await page.locator('.pr-step[data-type="decision"] summary').first().click();
    const why = await page.locator('.pr-step[data-type="decision"] .pr-step__why').first().innerText();
    check('a decision says why', why.includes('Sebabnya') && /Nilai pesanan Rp\s[\d.]+ paling sedikit Rp\s10\.000\.000: (ya|tidak)/.test(why), why);
    await go(page, `/run/${waiting}`);
    await page.locator('.pr-step[data-type="wait"]').waitFor();
    check('a process that waits for a moment says until when', /Menunggu sampai (hari ini|besok) \d\d\.\d\d/.test(await page.locator('.pr-step[data-type="wait"]').innerText()), await page.locator('.pr-step[data-type="wait"]').innerText());
    await page.context().close();
  });

  await section('the picture of its flow', async () => {
    const stuck = of('attention');
    const page = await visit(base, { login: 'agus' });
    await go(page, `/run/${stuck.id}?tab=picture`);
    await page.locator('.fw-card').first().waitFor();
    const said = (await page.locator('.fw-card[data-id="make-bill"] .fw-card__say').innerText()).trim();
    check('the picture says what the timeline says', /^14 percobaan, terakhir .+$/.test(said), said);
    await page.locator('.fw-card[data-id="make-bill"] .fw-card__main').click();
    await page.locator('.pr-picture__step h3').waitFor();
    check('a step picked in the picture opens what it was given and did', (await page.locator('.pr-picture__step').innerText()).includes('Terbitkan tagihan'));
    await shot(page, 'run-picture');
    await page.getByRole('tab', { name: 'Riwayat' }).click();
    await page.locator('.pr-log li').first().waitFor();
    const history = await page.locator('.pr-log').innerText();
    check('its history in sentences', history.includes('Dimulai (Pesanan dibuat).') && history.includes('Terbitkan tagihan berhenti: tidak dijawab.'), history.slice(0, 600));
    await page.context().close();
  });

  await section('somebody who may not look at processes', async () => {
    const page = await visit(base, { login: 'rina' });
    await go(page, '/');
    check('has no way to them in the menu', await page.locator('.lab-nav-item').filter({ hasText: 'Semua proses' }).count() === 0);
    await go(page, '/run');
    await page.getByText('Anda tidak boleh membuka halaman ini').waitFor();
    check('and is told so at their address', true);
    await page.context().close();
  });

  await section('five thousand processes', async () => {
    await mock({ many: 5000 });
    const page = await visit(base, { login: 'agus' });
    await go(page, '/run');
    await rows(page).first().waitFor();
    await go(page, '/task');
    await page.locator('.pr-tasks').waitFor();
    const began = Date.now();
    await page.locator('.lab-nav-item').filter({ hasText: 'Semua proses' }).click();
    await rows(page).first().waitFor();
    const took = Date.now() - began;
    check('the first page is there in less than a second', took < 1000, `${took} ms`);
    await page.waitForFunction(() => document.querySelectorAll('.pr-chip__count').length === 6);
    const all = Number((await page.locator('.pr-chip').filter({ hasText: 'Semua' }).innerText()).replace(/\D+/g, ''));
    check('25 of them, all of them counted', await rows(page).count() === 25 && all >= 5000, [await rows(page).count(), all]);
    await page.context().close();
  });

  await section('every width, light and dark', async () => {
    const wrong = [];
    const stuck = of('attention');
    for (const width of ['wide', 'tablet', 'phone']) {
      for (const dark of [false, true]) {
        const page = await visit(base, { login: 'agus', width, dark });
        for (const route of ['/run', `/run/${stuck.id}`, `/run/${stuck.id}?tab=log`]) {
          await go(page, route);
          await page.locator('.pr-runs, .pr-run').first().waitFor();
          await page.waitForTimeout(400);
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          if (over > 0) wrong.push(`${route} at ${width}: ${over} px too wide`);
        }
        await page.context().close();
      }
    }
    check('no page of processes is wider than the screen', wrong.length === 0, wrong);
  });

  await section('a portal without the flow part', async () => {
    const without = await startPortal('penjualan', {
      folder: 'penjualan-without-flow',
      files: (all) => {
        const files = new Map([...all].filter(([rel]) => !rel.startsWith('src/flow/') && !/^mock\/flow(s|Check|Try)?\.ts$/.test(rel)));
        const change = (rel, pairs) => {
          let text = files.get(rel);
          for (const [from, to] of pairs) { if (text.split(from).length !== 2) throw new Error(`${rel} no longer says once: ${from}`); text = text.replace(from, to); }
          files.set(rel, text);
        };
        change('vite.config.ts', [["import { flowMock } from './mock/flow.ts';\nimport { FLOWS } from './mock/flows.ts';\n", ''], [', flowMock({ ...FLOWS, runs: runs?.count })', '']]);
        change('src/app/shell.tsx', [["const FlowPage = createProtectedPage(() => import('../flow'), { pageName: 'FlowPage' });\n", ''], [/\n {2}\{ path: '\/flow',[^\n]*/.exec(files.get('src/app/shell.tsx'))[0], '']]);
        return files;
      },
    });
    try {
      const { runs: theirs } = await (await fetch(`${without.base}/__mock/runs`)).json();
      const stuck = theirs.find((r) => r.status === 'attention');
      const page = await visit(without.base, { login: 'agus' });
      await page.goto(`${without.base}/run/${stuck.id}`);
      await page.locator('.pr-steps').first().waitFor();
      const tabs = await page.getByRole('tab').allInnerTexts();
      check('the timeline is all there is, and all that is needed', !tabs.some((t) => t.includes('Gambar alur')) && tabs.some((t) => t.includes('Langkah')) && await page.locator('.pr-step').count() >= 4, tabs);
      await page.context().close();
    } finally {
      without.stop();
    }
  });
}
