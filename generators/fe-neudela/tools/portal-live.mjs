#!/usr/bin/env node
/**
 * The portal of the application Penjualan in a browser, over the services that really run on PostgreSQL: generated and
 * started with `tmfgen solution` as a person does, at the one address people open. What portal-e2e.mjs tries on data in
 * memory is not tried again; this is about what only the services can show: signing in with a password, a temporary one
 * that has to be changed, figures counted in the database, records of every component, a customer and an order made
 * without typing an id, a task whose answer moves its process on, and signing out. Nothing secret may reach the browser,
 * no request may be refused that the portal could have known about, and the console stays clean.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node fe-neudela/tools/portal-live.mjs    everything in one process
 *   … portal-live.mjs --split          party and stock in processes of their own behind the front door
 *   … --lent                           rights over the components are lent by this test, while the services give none (below)
 *   … --shots <folder>                 keeps screenshots to look at
 *
 * What somebody may do in the components comes with `components` in GET /access. While it is not there, the steps that
 * need it are SKIP. --lent tries them all the same: what the browser asks of the components goes with the key of an
 * outside system then, so everything is real but who is asking.
 *
 * The database has to be disposable and its name has to end with _test: everything in it is removed. Needs Go,
 * documents/, psql, and the packages of neudela-lab, which are lent to the portal.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CLI, DOCUMENTS, NEUDELA_LAB, WORK } from '../../shared/paths.mjs';
import { maskOf, secretsOf } from '../../shared/solution/env.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const split = args.includes('--split');
const DB = process.env.SOLUTION_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
for (const [there, what] of [
  [DB, 'no SOLUTION_TEST_DATABASE_URL: the services need a database'], [fs.existsSync(DOCUMENTS), `no ${DOCUMENTS}`], [!spawnSync('go', ['version']).error, 'Go is not installed'],
  [!spawnSync('psql', ['--version']).error, 'psql is not on the PATH'], [fs.existsSync(path.join(NEUDELA_LAB, 'node_modules', 'vite')), 'neudela-lab has no node_modules (npm ci in results/fe-neudela/neudela-lab)'],
]) {
  if (there) continue;
  console.log(`SKIP  ${what}`);
  process.exit(0);
}
if (!decodeURIComponent(new URL(DB).pathname).endsWith('_test')) {
  console.log('FAIL  the name of the database has to end with _test: this test empties it');
  process.exit(2);
}
const { startBrowser } = await import('./portalE2eKit.mjs');

const app = 'penjualan';
const base = 'http://127.0.0.1:4800';
const ROOT = path.join(WORK, 'portal-live');
const OUT = path.join(ROOT, 'results', app);
const link = path.join(OUT, 'portal', 'node_modules');
const ENV = { ...process.env, TMFGEN_SOLUTION_RESULTS: path.join(ROOT, 'results') };
const secret = (name) => `${name}-${crypto.randomBytes(18).toString('hex')}`;
const values = { DATABASE_URL: DB, API_KEY: secret('key'), SEED_PASSWORD: secret('word'), ENTRY_SECRET: secret('entry') };
const mask = maskOf(secretsOf(values));

const results = { passed: 0, failed: 0, skipped: 0 };
const say = (kind, label, info = '') => console.log(mask(`${kind}  ${label}${info === '' ? '' : ` — ${String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 900)}`}`));
const check = (label, ok, info = '') => { results[ok ? 'passed' : 'failed'] += 1; say(ok ? 'PASS' : 'FAIL', label, ok ? '' : info); return !!ok; };

// ── the application, as a person runs it ──

function psql(script) {
  const u = new URL(DB);
  const r = spawnSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', script], {
    encoding: 'utf8', env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) },
  });
  if (r.status !== 0) throw new Error(mask(`psql: ${r.error?.message ?? r.stderr}`));
}
const tmfgen = (...given) => { const r = spawnSync(process.execPath, [CLI, 'solution', ...given], { env: ENV, encoding: 'utf8', timeout: 600_000 }); return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }; };
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const forcibly = (pid, tree = true) => (process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(pid), ...(tree ? ['/T'] : []), '/F'], { stdio: 'ignore' }) : process.kill(pid, 'SIGKILL'));
const state = () => { try { return JSON.parse(fs.readFileSync(path.join(OUT, '.run', 'state.json'), 'utf8')); } catch { return null; } };

let running = null;
async function start(...more) {
  const child = spawn(process.execPath, [CLI, 'solution', 'run', app, '--broker', 'none', ...(split ? ['--split', 'party,stock'] : []), ...more], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  running = { child, out: '' };
  const mine = running;
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { mine.out += d; });
  while (child.exitCode === null && !/Ctrl\+C menghentikan/.test(mine.out)) await sleep(200);
  if (child.exitCode !== null) throw new Error(`run stopped:\n${mine.out}`);
  return mine.out;
}
async function stop() {
  const { child, out } = running;
  const ended = new Promise((resolve) => { child.once('exit', resolve); });
  const r = tmfgen('stop', app);
  const code = await Promise.race([ended, sleep(40_000)]);
  running = null;
  check('stop ends it, and nothing of what run says is secret', r.code === 0 && code === 0 && mask(out) === out, `${r.out} ${code}`);
}
process.on('exit', () => {
  if (running) forcibly(running.child.pid);
  if (fs.existsSync(link)) fs.unlinkSync(link); // whoever clears the folder later must not follow it
  fs.rmSync(path.join(OUT, '.env'), { force: true }); // it has the address of the database
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

/** What is there before anybody opens the portal is put there by an outside system. */
async function api(method, at, body, key) {
  const res = await fetch(base + at, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': values.API_KEY, ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${at}: ${res.status} ${JSON.stringify(answer)}`);
  return answer;
}

// ── generated from nothing ──

if (fs.existsSync(link)) fs.unlinkSync(link); // the link, never what it leads to
for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) if (f !== '.run') fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
psql('drop schema public cascade; create schema public;');
const made = tmfgen('generate', app);
if (!check('the application is generated, with its portal', made.code === 0 && /portal\/\s+ditulis [1-9]/.test(made.out), made.out)) process.exit(1);
fs.writeFileSync(path.join(OUT, 'outside.yaml'), 'roles:\n  api-key: ["party:*:*", "catalog:*:*", "order:*:*", "stock:*:*", "bill:*:*", "flow:*:*"]\n');
fs.writeFileSync(path.join(OUT, '.env'), `${Object.entries(values).map(([k, v]) => `${k}='${v}'`).join('\n')}\nRBAC_FILE=outside.yaml\nRATE_LIMIT_RPS=0\n`);
const without = tmfgen('run', app, '--broker', 'none');
check('without its packages run says which command installs them, and downloads nothing', without.code !== 0 && /npm ci --prefix /.test(without.out) && !fs.existsSync(link), without.out);
fs.symlinkSync(path.join(NEUDELA_LAB, 'node_modules'), link, 'junction');

let browser;
try {
  const first = await start('--seed');
  check('run builds the portal, and starts what was asked for', /membangun portal/.test(first) && state().processes.length === (split ? 4 : 1), first);
  browser = await startBrowser({ shots: option('--shots') });
  await story(browser);
  check('no error in the browser', browser.faults.length === 0, [...new Set(browser.faults)].join(' | '));
  await stop();
  const again = await start();
  check('a second run builds and compiles nothing', !/membangun|mengompilasi/.test(again), again);
  await stop();
} catch (err) {
  check('the story', false, err.stack);
  const logs = path.join(OUT, '.run', 'logs');
  for (const f of fs.existsSync(logs) ? fs.readdirSync(logs) : []) console.log(mask(`── ${f}\n${fs.readFileSync(path.join(logs, f), 'utf8').split('\n').filter((l) => /level=(WARN|ERROR)/.test(l)).slice(-10).join('\n')}`));
  if (running) tmfgen('stop', app);
} finally {
  await browser?.stop();
}
console.log(`\n${results.passed} passed, ${results.failed} failed, ${results.skipped} skipped (${split ? 'party and stock apart, behind the front door' : 'one process'}${args.includes('--lent') ? ', rights lent' : ''})`);
console.log(results.failed ? 'the portal does not work as it should over these services' : 'all live portal checks passed');
process.exit(results.failed ? 1 : 0);

// ── the story ──

async function story({ visit, shot }) {
  const received = []; // what the browser got, to look for secrets in it
  const refused = []; // requests that were answered with an error nobody expected
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const rows = (page) => page.locator('.lt-table[aria-busy="false"] tbody tr');
  const heading = (page, name) => page.getByRole('heading', { level: 1, name });
  const content = (page) => page.locator('.lab-content').innerText();
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.lab-content [aria-busy="true"]'));
  const go = async (page, route) => { await page.goto(base + route); await page.locator('.lab-shell').waitFor(); };
  const at = (page) => page.url().slice(base.length);
  const choose = async (page, group, name) => { await page.getByRole('group', { name: group }).locator('button, [tabindex]').first().click(); await page.getByRole('option', { name, exact: true }).click(); };
  const pick = async (page, group, text) => {
    const box = page.getByRole('group', { name: group }).getByRole('combobox').first();
    await box.click();
    await box.fill(text);
    await page.getByRole('option', { name: new RegExp(text) }).first().click();
  };

  /** What goes wrong in a part of the story is one failure; the next part goes on. */
  const part = async (name, run) => {
    try { await run(); } catch (e) { check(name, false, e.message.split('\n').slice(0, 5).join(' ')); }
  };

  /** A browser of its own, at the page where one signs in; `expected` = errors that belong to what is tried. */
  async function open(route = '/', { expected = [] } = {}) {
    const page = await visit(base);
    const context = page.context();
    if (lent) await lend(context);
    context.on('response', async (res) => {
      const url = res.url().slice(base.length);
      if (!res.url().startsWith(base)) { refused.push(`another site: ${res.url()}`); return; }
      // before anybody has signed in the portal has to ask who they are
      if (res.status() >= 400 && !(res.status() === 401 && url === '/api/people/v1/access') && !expected.some((x) => url.startsWith(x))) refused.push(`${res.status()} ${res.request().method()} ${decodeURIComponent(url)}`);
      const body = await res.text().catch(() => '');
      received.push([url, `${body}\n${JSON.stringify(res.headers())}`]);
    });
    await page.goto(base + route);
    await page.getByLabel('Nama login').waitFor();
    return page;
  }
  async function signIn(page, login, password = values.SEED_PASSWORD) {
    await page.getByLabel('Nama login').fill(login);
    await page.getByLabel('Kata sandi', { exact: true }).fill(password);
    await button(page, 'Masuk').click();
  }
  const enter = async (login, route = '/', given = {}) => { const page = await open(route, given); await signIn(page, login); await page.locator('.lab-shell').waitFor(); return page; };

  // ── who may do what ──

  let lent = false;
  const granted = await (async () => {
    const page = await visit(base);
    await page.context().request.post(`${base}/api/people/v1/session`, { data: { login: 'rina', password: values.SEED_PASSWORD } });
    const access = await (await page.context().request.get(`${base}/api/people/v1/access`)).json();
    await page.context().close();
    return !!access.components;
  })();
  if (!granted && args.includes('--lent')) lent = true;
  const mayAll = granted || lent;
  /** A part that needs rights over the components. */
  const withRights = async (name, run) => {
    if (mayAll) { await part(name, run); return; }
    results.skipped += 1;
    say('SKIP', name, 'GET /access does not have `components` yet, so nobody who signs in may read or write there (--lent tries it)');
  };
  /** The rights of admin-penjualan and manajer-penjualan in solution.yaml, and requests that go with the key of the outside system. */
  async function lend(context) {
    const [read, write] = [['list', 'read'], ['list', 'read', 'create', 'update', 'delete']];
    const of = (...lists) => ({
      party: { individual: write, organization: write }, catalog: { category: read, productOffering: read, productOfferingPrice: read },
      order: { productOrder: [...read, 'create', 'update', 'hold'], cancelProductOrder: [...read, 'create'] }, stock: { productStock: read, reserveProductStock: read },
      bill: { customerBill: read, appliedCustomerBillingRate: read }, flow: { flow: [], run: ['read'] }, ...Object.assign({}, ...lists),
    });
    await context.route(/\/(tmf-api\/|api\/flow\/v1\/run)/, (route) => route.continue({ headers: { ...route.request().headers(), 'x-api-key': values.API_KEY } }));
    await context.route(/\/api\/people\/v1\/(access|session)$/, async (route) => {
      const response = await route.fetch();
      const json = response.ok() && response.status() === 200 ? await response.json() : null;
      await route.fulfill(json?.permissions && json.roles.length ? { response, json: { ...json, components: of({ people: json.permissions }) } } : { response });
    });
  }

  // ── what is there before ──

  const dated = { lifecycleStatus: 'Active', lastUpdate: '2026-01-05T02:00:00Z' };
  const price = await api('POST', '/tmf-api/productCatalogManagement/v5/productOfferingPrice', { '@type': 'ProductOfferingPrice', name: 'Harga modem', priceType: 'oneTime', price: { unit: 'IDR', value: 850000 }, ...dated });
  const modem = await api('POST', '/tmf-api/productCatalogManagement/v5/productOffering', { '@type': 'ProductOffering', name: 'Modem Fiber X1', isSellable: true, productOfferingPrice: [{ '@type': 'ProductOfferingPriceRef', id: price.id, name: price.name }], ...dated });
  await api('POST', '/tmf-api/stock/v4/productStock', { name: 'Gudang utama', productStockStatusType: 'available', productStockLevel: { amount: 40, units: 'pcs' }, minStockLevel: { amount: 50, units: 'pcs' }, stockedProduct: { productOffering: { id: modem.id, name: modem.name } } });
  const hotel = await api('POST', '/tmf-api/partyManagement/v5/organization', { '@type': 'Organization', name: 'Hotel Puri Asri', organizationType: 'Perhotelan' });
  const large = await api('POST', '/tmf-api/productOrdering/v5/productOrder', {
    '@type': 'ProductOrder',
    relatedParty: [{ '@type': 'RelatedPartyRefOrPartyRoleRef', role: 'Customer', partyOrPartyRole: { '@type': 'PartyRef', '@referredType': 'Organization', id: hotel.id, name: hotel.name } }],
    productOrderItem: [{ '@type': 'ProductOrderItem', id: '1', action: 'add', quantity: 15, productOffering: { '@type': 'ProductOfferingRef', id: modem.id, name: modem.name } }],
    orderTotalPrice: [{ '@type': 'OrderPrice', priceType: 'nonRecurring', price: { '@type': 'Price', taxIncludedAmount: { unit: 'IDR', value: 12_750_000 } } }],
  }, 'portal-live-large');
  const runOf = async (order) => (await api('GET', `/api/flow/v1/run?about=${encodeURIComponent(`order.productOrder/${order}`)}`))[0];

  // ── the front door ──

  console.log('\nthe front door');
  await part('the front door', async () => {
    const page = await fetch(base);
    const html = await page.text();
    check('the portal is at the address of the application, with its security headers', page.status === 200 && /<title>Penjualan<\/title>/.test(html) && /default-src 'self'/.test(page.headers.get('content-security-policy') ?? '') && page.headers.get('x-frame-options') === 'DENY', [page.status, html.slice(0, 200)]);
    const deep = await fetch(`${base}/order-product-order`);
    const old = await fetch(`${base}/assets/of-an-older-build.js`);
    check('an address of a page is the app, a file that is not there is none', deep.status === 200 && (await deep.text()) === html && old.status === 404, [deep.status, old.status]);
    const nobody = await fetch(`${base}/tmf-api/productOrdering/v5/productOrder`);
    check('and nothing of a component is there for nobody', nobody.status === 401 && (await nobody.json()).problem === 'session', nobody.status);
  });

  console.log('\nsigning in');
  await part('signing in', async () => {
    const page = await open('/task', { expected: ['/api/people/v1/session'] });
    await signIn(page, 'budi', 'not-the-password');
    await page.getByText('Nama login atau kata sandi salah.').waitFor();
    check('a wrong password is said', true);
    await signIn(page, 'budi');
    await heading(page, 'Tugas saya').waitFor();
    check('the right one leads to the page one wanted', at(page).startsWith('/task'), at(page));
    check('no script can read what keeps somebody signed in', (await page.evaluate(() => document.cookie)) === '' && !(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes('usr-'));
    await page.context().close();
  });

  await part('a temporary password', async () => {
    const admin = await enter('dewi', '/people-person');
    await rows(admin).filter({ hasText: 'Nita Permata' }).click();
    await heading(admin, 'Nita Permata').waitFor();
    await settled(admin);
    const make = admin.locator('.dt-header__actions').getByRole('button', { name: 'Buat kata sandi sementara' }).or(admin.getByRole('menuitem', { name: 'Buat kata sandi sementara' })).first();
    if (!(await make.isVisible())) await admin.locator('.rs-more button').first().click();
    await make.click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Buat kata sandi sementara' }).click();
    await dialog.locator('.rs-password code').waitFor();
    const given = (await dialog.locator('.rs-password code').innerText()).trim();
    check('an administrator gives somebody a password for once', given.length >= 8, given.length);
    await admin.context().close();

    const page = await open('/');
    await signIn(page, 'nita', given);
    await page.getByRole('heading', { name: 'Buat kata sandi Anda' }).waitFor();
    check('with it one has to choose one of their own first', await page.locator('.lab-shell').count() === 0);
    const own = secret('own');
    await page.getByLabel('Kata sandi baru', { exact: true }).fill(own);
    await page.getByLabel('Ulangi kata sandi baru').fill(own);
    await button(page, 'Simpan kata sandi').click();
    await page.getByText('Akses Anda belum diatur').waitFor();
    check('and is in; somebody without a role is told so', true);
    await shot(page, 'live-no-role');
    await page.context().close();
  });

  // ── somebody who sells ──

  console.log('\nsomebody who sells');
  const customer = 'PT Maju Portal';
  let small;
  if (!mayAll) {
    await part('without rights over the components', async () => {
      const page = await enter('rina');
      await heading(page, /^Selamat .+, Rina$/).waitFor();
      await settled(page);
      check('the portal offers nothing that would be refused, and what is for everybody', !(await page.locator('.lab-sidebar').innerText()).includes('Pesanan') && (await page.locator('.lab-sidebar').innerText()).includes('Tugas saya'), await page.locator('.lab-sidebar').innerText());
      await shot(page, 'live-home-without-rights');
      await page.context().close();
    });
  }
  await withRights('a customer, and an order for them', async () => {
    const page = await enter('rina', '/party-organization/new');
    await page.getByLabel(/^Nama/).first().fill(customer);
    await page.getByRole('dialog').getByRole('button', { name: /^Buat/ }).click();
    await heading(page, customer).waitFor();
    check('a customer is made', true);
    await go(page, '/order-product-order/new');
    await pick(page, 'Pelanggan', customer);
    await pick(page, 'Barang', 'Modem Fiber X1');
    await page.getByLabel(/^Jumlah/).first().fill('2');
    await page.getByLabel(/^Nilai pesanan/).first().fill('1700000');
    await shot(page, 'live-new-order', false);
    await page.getByRole('dialog').getByRole('button', { name: 'Buat pesanan' }).click();
    await heading(page, /^ORD-\d{6}-\d{5}$/).waitFor();
    small = await heading(page, /^ORD-/).innerText();
    await settled(page);
    const text = await content(page);
    check('an order for them, chosen by name, opens with a number of its own', text.includes(customer) && text.includes('Modem Fiber X1') && /Rp\s1\.700\.000/.test(text), text.slice(0, 600));
    check('and everything filled in was kept', !(await page.locator('body').innerText()).includes('tidak menyimpan'), await page.locator('.lab-toast').allInnerTexts());
    await page.locator('.dt-header .neuron-badge', { hasText: 'Disetujui' }).waitFor({ timeout: 40_000 });
    check('its process goes on while one looks: a small order is accepted by itself', true);
    await shot(page, 'live-order');
    await page.context().close();
  });

  await withRights('the first page', async () => {
    const page = await enter('rina');
    await settled(page);
    await page.waitForFunction((name) => document.querySelector('.lab-content').textContent.includes(name), customer);
    const [orders, bills] = await Promise.all([api('GET', '/tmf-api/productOrdering/v5/productOrder/stats?date=creationDate&per=day&last=30&sum=total'), api('GET', '/tmf-api/customerBill/v5/customerBill/stats?date=billDate&per=day&last=30&sum=taxIncludedAmount')]);
    const figure = async (title) => (await page.locator('.fg-metric').filter({ hasText: title }).locator('.fg-metric__value').innerText()).trim();
    check('it counts what is in the database', Number(await figure('Pesanan masuk')) === orders.count && orders.count >= 2 && Number(orders.sum) >= 14_450_000 && /^Rp\s14/.test(await figure('Nilai penjualan')), [orders, await figure('Pesanan masuk'), await figure('Nilai penjualan')]);
    check('also what was billed', bills.count >= 1 && !/Rp\s0$/.test(await figure('Ditagihkan')), [bills, await figure('Ditagihkan')]);
    const text = await content(page);
    check('the best customers and what runs out', text.includes('Hotel Puri Asri') && text.includes('Gudang utama'), text);
    check('no block has failed', !/Coba lagi/.test(text), text);
    await shot(page, 'live-home');
    await page.context().close();
  });

  await withRights('lists and records', async () => {
    const page = await enter('rina');
    const links = await page.locator('.lab-sidebar a').evaluateAll((all) => all.map((a) => [a.textContent.trim(), new URL(a.href).pathname]));
    const lists = links.filter(([, to]) => /^\/(party|catalog|order|stock|bill)-/.test(to));
    check('the menu has the lists of every component', new Set(lists.map(([, to]) => to.split('-')[0])).size === 5, links);
    for (const [label, to] of lists) {
      await part(label, async () => {
        await go(page, to);
        await rows(page).first().waitFor();
        await rows(page).first().click();
        await page.waitForFunction((was) => window.location.pathname !== was, to);
        await heading(page, /.+/).waitFor();
        await settled(page);
        const text = await content(page);
        check(`${label}: a list, and a record of it`, !/[0-9a-f]{8}-[0-9a-f]{4}-|\{"|@type|undefined|\[object/.test(text) && !/Coba lagi/.test(text), text.slice(0, 500));
      });
    }
    await go(page, '/search?q=portal');
    await page.waitForFunction(() => document.querySelectorAll('.po-found .dt-card').length >= 2);
    check('one search over all of them', (await content(page)).includes(customer) && !/tidak bisa dicari/.test(await content(page)), await content(page));
    await page.context().close();
  });

  // ── somebody who decides ──

  console.log('\nsomebody who decides');
  await part('my tasks', async () => {
    const page = await enter('budi', '/');
    const task = page.locator('.pr-home__row').filter({ hasText: large.id });
    await task.waitFor({ timeout: 30_000 });
    check('what waits for a decision is on the first page', /Rp\s12\.750\.000/.test(await task.innerText()), await task.innerText());
    await task.getByRole('link').click();
    await button(page, 'Setujui').first().waitFor();
    const text = await content(page);
    check('with what it is about, and what each answer leads to', text.includes('Hotel Puri Asri') && text.includes('Modem Fiber X1') && text.includes('Pesanan diterima, lalu tagihan diterbitkan'), text);
    await shot(page, 'live-task');
    await button(page, 'Setujui').first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Setujui', exact: true }).click();
    await page.getByText(/Anda sudah memutuskan: Setujui/).first().waitFor();
    let run;
    for (let i = 0; i < 150 && run?.status !== 'completed'; i += 1) { run = await runOf(large.id); await sleep(200); }
    check('the answer moves its process on, to its end', run.status === 'completed' && run.ended?.as !== 'stopped', run);
    await page.context().close();
  });
  await withRights('the process of a task', async () => {
    const page = await enter('budi', `/order-product-order/${large.id}`);
    await page.locator('.dt-header .neuron-badge', { hasText: 'Disetujui' }).waitFor();
    await page.getByRole('tab', { name: /^Proses/ }).click();
    await page.getByText('Pesanan sampai tagihan').first().waitFor();
    check('the order says which process it went through', true);
    await go(page, '/run');
    await page.locator('.lab-content').getByText(large.id).first().click();
    await page.getByText('Terbitkan tagihan').first().waitFor();
    const text = await content(page);
    check('and who decided what, step by step', text.includes('Setujui, Budi Santoso') && text.includes('Pesan stok'), text);
    await shot(page, 'live-process');
    await page.context().close();
  });

  if (split) {
    console.log('\na component that stops');
    await withRights('a component that stops', async () => {
      const page = await enter('rina', '/', { expected: ['/tmf-api/stock/'] });
      const { pid } = state().processes.find((p) => p.components.includes('stock'));
      forcibly(pid, false);
      await go(page, '/stock-product-stock');
      await page.locator('.po-notice').filter({ hasText: 'Bagian Stok sedang tidak bisa dihubungi' }).waitFor();
      check('it is named, once, above everything', true);
      await go(page, '/order-product-order');
      await rows(page).first().waitFor();
      check('the others go on', (await content(page)).includes(large.id));
      await shot(page, 'live-component-down');
      await page.context().close();
    });
  }

  // ── leaving ──

  console.log('\nleaving');
  await part('signing out', async () => {
    const page = await enter('budi');
    const cookies = await page.context().cookies();
    await page.getByRole('button', { name: /^Akun / }).click();
    await page.getByRole('menuitem', { name: 'Keluar' }).or(button(page, 'Keluar')).first().click();
    await page.getByLabel('Nama login').waitFor();
    check('signing out leads to where one signs in', true);
    const old = await fetch(`${base}/api/people/v1/access`, { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
    check('and the session is over in the service as well, for whoever kept the cookie', cookies.length > 0 && cookies.every((c) => c.httpOnly) && old.status === 401, [cookies.map((c) => c.name), old.status]);
    await page.context().close();
  });

  // ── what the browser got ──

  console.log('\nwhat the browser got');
  const hidden = secretsOf(values);
  const leaks = received.filter(([, text]) => hidden.some((s) => text.includes(s)) || /\beyJ[\w-]{8,}\.eyJ/.test(text) || /postgres(ql)?:\/\//.test(text)).map(([url]) => url);
  const dist = path.join(OUT, 'portal', 'dist');
  const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  const built = files.filter((f) => { const text = fs.readFileSync(f, 'latin1'); return hidden.some((s) => text.includes(s)) || text.includes(OUT) || text.includes(OUT.split(path.sep).join('/')); });
  check(`no secret, no token and no address of the database in ${received.length} answers and ${files.length} files`, received.length > 50 && !leaks.length && !built.length, [...new Set(leaks), ...built]);
  check('no request was refused that the portal could have known about, and none went to another site', refused.length === 0, [...new Set(refused)].slice(0, 12));
}
