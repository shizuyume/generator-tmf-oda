#!/usr/bin/env node
/**
 * A component whose pages come from an app of its own, released by the team that looks after it (04-portal-induk.md,
 * T14): an app is made of the domain definition of the purchases of Pengadaan, built, and served at another address, as
 * such a team would; the portal, over the services that really run on PostgreSQL, shows its pages with who is signed in,
 * their rights and the address of the portal. Then that app is away, and the rest of the portal is not.
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node fe-neudela/tools/portal-remote.mjs [--shots <folder>]
 *
 * The database is emptied (portalLiveKit.mjs).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { CLI, GENERATORS, NEUDELA_LAB } from '../../shared/paths.mjs';
import { liveApp, needsAll } from './portalLiveKit.mjs';
import { tools } from './portal-live/pengadaan/kit.mjs';

const args = process.argv.slice(2);
needsAll();
const { startBrowser } = await import('./portalE2eKit.mjs');
const PORT = 4871;
const SITE = `http://127.0.0.1:${PORT}`;
const live = liveApp({ app: 'pengadaan', folder: 'portal-remote', port: 4835, sites: [SITE] });
const { app, base, OUT, check, part, results, start, stop } = live;

// ── the app of the other team ──

const own = path.join(OUT, '..', '..', 'pembelian');
const cli = (...given) => { const r = spawnSync(process.execPath, [CLI, ...given], { cwd: GENERATORS, encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${given[0]}: ${r.stdout}${r.stderr}`); };
function built() {
  const lent = path.join(own, 'app');
  for (const e of fs.existsSync(lent) ? fs.readdirSync(lent) : []) { const link = path.join(lent, e, 'node_modules'); if (fs.existsSync(link)) fs.unlinkSync(link); } // the link, never what it leads to
  fs.rmSync(own, { recursive: true, force: true });
  fs.mkdirSync(own, { recursive: true });
  const spec = path.join(own, 'pembelian.yaml');
  cli('fe-spec', '--domain', path.join(app, 'procurement.domain.yaml'), '--api-port', '4835', '--out', spec);
  cli('fe-gen', 'scaffold', '--spec', spec, '--out', lent);
  const dir = path.join(lent, fs.readdirSync(lent)[0]);
  fs.symlinkSync(path.join(NEUDELA_LAB, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  const r = spawnSync(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: dir, encoding: 'utf8', env: { ...process.env, BASE_PATH: `${SITE}/` } }); // where it is, not where it is shown
  fs.unlinkSync(path.join(dir, 'node_modules'));
  if (r.status !== 0) throw new Error(`the build: ${r.stdout}${r.stderr}`);
  return path.join(dir, 'dist');
}
const KINDS = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
let away = false;
const asked = [];
/** Any web server does: files, and the header that lets another site load them. */
const serves = (dist) => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    const at = path.join(dist, path.normalize(new URL(req.url, SITE).pathname));
    asked.push(req.url);
    if (away || !at.startsWith(dist) || !fs.existsSync(at) || !fs.statSync(at).isFile()) { res.writeHead(away ? 503 : 404, { 'Access-Control-Allow-Origin': '*' }).end(); return; }
    res.writeHead(200, { 'Content-Type': KINDS[path.extname(at)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
    fs.createReadStream(at).pipe(res);
  }).listen(PORT, '127.0.0.1', () => resolve(server));
});

const spec = path.join(app, 'solution.yaml');
fs.writeFileSync(spec, fs.readFileSync(spec, 'utf8').replace(/^portal:\n/m, `portal:\n  remotes:\n    procurement: { entry: "${SITE}/remoteEntry.js" }\n`));
let server;
let browser;
try {
  server = await serves(built());
  live.generate();
  live.lend();
  await start('--seed', 'people');
  browser = await startBrowser({ shots: args.includes('--shots') ? args[args.indexOf('--shots') + 1] : undefined });
  const kit = tools({ live, browser });
  await story(kit);
  kit.after('all of it');
  await stop();
} catch (err) {
  live.failed(err);
} finally {
  await browser?.stop();
  server?.close();
}
console.log(`\n${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);

async function story({ enter, go, at, rows, heading, button, dialog, content, settled, shot, supplier, good, purchase, inStatus, toast }) {
  const from = await supplier();
  const order = await purchase(from, await good({ price: 1_250_000 }), 4, 'Kursi dari app lain');
  await part('its pages in the portal', async () => {
    const page = await enter('sinta', '/procurement-purchase-order');
    await rows(page).first().waitFor();
    check('the page comes from the app of its own', asked.includes('/remoteEntry.js') && asked.some((x) => /\.js/.test(x) && x !== '/remoteEntry.js'), asked.slice(0, 5));
    check('with the menu of the portal around it, once', await page.locator('.lab-sidebar').count() === 1 && (await content(page)).includes(order.name));
    const headers = (await fetch(base)).headers.get('content-security-policy');
    check('scripts are taken from that site and no other', headers.includes(`script-src 'self' ${SITE};`) && headers.includes("default-src 'self';"), headers);
    await shot(page, 'remote-list');
    await rows(page).first().click();
    await heading(page, order.name).waitFor();
    check('a record has an address of the portal', at(page) === `/procurement-purchase-order/${order.id}`, at(page));
    await page.reload();
    await heading(page, order.name).waitFor();
    check('which a refresh keeps', true);
    await page.goBack();
    await rows(page).first().waitFor();
    check('and Back leads to the list', at(page).startsWith('/procurement-purchase-order'), at(page));
    await page.context().close();
  });

  await part('rights are those of the portal', async () => {
    const page = await enter('sinta', `/procurement-purchase-order/${order.id}`);
    await heading(page, order.name).waitFor();
    await settled(page);
    const choices = async (p) => { if (await p.locator('.rs-more button').count()) await p.locator('.rs-more button').first().click(); return p.locator('.dt-header').innerText(); };
    const hers = `${await choices(page)} ${await page.locator('body').innerText()}`;
    check('who may cancel a purchase is offered that', hers.includes('Batalkan pembelian') && !hers.includes('Terima barang'), hers.slice(0, 600));
    await page.getByRole('menuitem', { name: 'Batalkan pembelian' }).or(button(page, 'Batalkan pembelian')).first().click();
    await dialog(page).getByRole('textbox').fill('Dibeli di tempat lain');
    await dialog(page).getByRole('button', { name: 'Batalkan pembelian' }).click();
    await inStatus(order.id, 'cancelled');
    check('and can do it there', true);
    await page.context().close();
    const other = await enter('hadi', '/procurement-purchase-order');
    await rows(other).first().waitFor();
    check('who may only look has no button for a new one', await other.getByRole('button', { name: /^Tambah|^Ajukan|^Buat/ }).count() === 0, await content(other));
    await other.context().close();
  });

  await part('that app is away', async () => {
    away = true;
    const page = await enter('sinta', '/');
    await settled(page);
    await go(page, '/procurement-purchase-order');
    await page.locator('.lab-content').getByRole('button', { name: /Coba lagi|Muat ulang/ }).first().waitFor({ timeout: 20_000 });
    check('its page says so, and offers to try again', true);
    await shot(page, 'remote-away');
    await go(page, `/supplier-organization/${from.id}`);
    await heading(page, from.name).waitFor();
    await page.getByRole('tab', { name: /^Pembelian/ }).click();
    await page.getByText(order.name).first().waitFor();
    check('the rest of the portal goes on, with the purchases of a supplier', true);
    away = false;
    await go(page, '/procurement-purchase-order');
    await rows(page).first().waitFor();
    check('and once it is back so is its page', true, await toast(page).catch(() => ''));
    browser.faults.length = 0; // what could not be loaded was meant to be
    await page.context().close();
  });
}
