#!/usr/bin/env node
/**
 * The built portal on a real nginx with its own deploy/nginx.conf, at / and at /catalog/.
 *
 *   node fe-neudela/tools/neudela-nginx-e2e.mjs        NGINX = path of nginx, when it is not on the PATH
 *
 * In front of it stands what a gateway does: /tmf-api to the service (here the mock), the rest to
 * nginx. Every violation of the security policy, every request to another host and every error in
 * the page is a failure.
 *
 * Then the checklist portal, whose service signs people in itself: no gateway, its own nginx passes
 * requests on.
 */
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { RESULTS } from '../../shared/paths.mjs';

const APP = path.join(RESULTS, 'fe-neudela', 'product-catalog-portal');
const VITE = path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js');
/** Windows reserves port ranges that move with every restart: ask for ports that can be used. */
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const PORT = { gateway: await freePort(), nginx: await freePort(), mock: await freePort() };
const WINDOWS = process.platform === 'win32';
if (!fs.existsSync(VITE)) throw new Error(`run npm ci in ${APP} first`);

function findNginx() {
  if (process.env.NGINX) return process.env.NGINX;
  const known = ['C:/nginx', 'C:/laragon/bin/nginx'].flatMap((d) => (fs.existsSync(d) ? [d, ...fs.readdirSync(d).map((n) => path.join(d, n))] : [])).map((d) => path.join(d, 'nginx.exe'));
  return ['nginx', ...known].find((c) => spawnSync(c, ['-v']).status === 0);
}
const nginx = findNginx();
if (!nginx) {
  console.log('SKIP  no nginx on this computer (set NGINX)');
  process.exit(0);
}

let failures = 0;
const check = (label, ok, info = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${String(info).slice(0, 500)}`}`);
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neudela-nginx-')).replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const up = async (url) => {
  for (let i = 0; i < 200; i += 1) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await sleep(100);
  }
  throw new Error(`${url} does not answer`);
};
const children = [];
const stopChild = (c) => { if (WINDOWS) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F']); else c.kill('SIGTERM'); };

const MIME = 'types { text/html html; text/css css; text/javascript js; application/json json; image/svg+xml svg; font/woff2 woff2; text/plain txt; }';
function serve(root, base, { app = APP, service } = {}) {
  const dir = `${tmp}/run-${path.basename(app)}${base.replaceAll('/', '-')}`;
  for (const d of ['logs', 'temp']) fs.mkdirSync(`${dir}/${d}`, { recursive: true });
  // the file of the app as it is; only the lines a deployment sets are changed
  const own = fs.readFileSync(path.join(app, 'deploy', 'nginx.conf'), 'utf8')
    .replace(/(upstream service \{ server )[^;]+;/, `$1${service};`)
    .replace('listen 8080;', `listen 127.0.0.1:${PORT.nginx};`)
    .replace('root /usr/share/nginx/html;', `root ${root};`)
    .replace('set $base /;', `set $base ${base};`);
  fs.writeFileSync(`${dir}/app.conf`, own);
  fs.writeFileSync(`${dir}/nginx.conf`, `daemon off; master_process off; worker_processes 1; pid ${dir}/logs/nginx.pid; error_log ${dir}/logs/error.log;
events {} http { ${MIME} default_type application/octet-stream; access_log off;
${['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'].map((k) => `${k}_temp_path ${dir}/temp/${k};`).join(' ')} include ${dir}/app.conf; }`);
  const child = spawn(nginx, ['-p', dir, '-c', `${dir}/nginx.conf`], { windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] });
  children.push(child);
  return child;
}

/** What the gateway does, without the signing in (neudela-sso-e2e.mjs has that). */
const gateway = http.createServer((req, res) => {
  const on = http.request({ host: 'localhost', port: req.url.startsWith('/tmf-api/') ? PORT.mock : PORT.nginx, path: req.url, method: req.method, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  on.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(on);
});

const build = (base, outDir, app = APP) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [path.join(app, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], { cwd: app, env: { ...process.env, BASE_PATH: base }, windowsHide: true });
  let out = '';
  for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; });
  c.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(out))));
});

async function drive(browser, base, root) {
  const at = base === '/' ? 'at /' : `at ${base}`;
  const HOST = `http://localhost:${PORT.gateway}`;
  const dist = path.join(root, base);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const faults = [];
  const elsewhere = [];
  const loaded = new Set();
  page.on('pageerror', (e) => faults.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /content security/i.test(m.text())) faults.push(m.text()); });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith('http') && u.origin !== HOST) elsewhere.push(r.url());
    if (u.pathname.includes('/assets/')) loaded.add(path.basename(u.pathname));
  });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`Content Security Policy: ${e.violatedDirective} ${e.blockedURI} ${e.sample}`)));

  await page.goto(`${HOST}${base}`);
  await page.locator('.lab-nav-item').first().waitFor();
  const before = new Set(loaded);
  const first = page.getByRole('link', { name: 'Product Offerings', exact: true }).or(page.locator('.lab-nav-item[href*="product-offering"]')).first();
  check(`${at}: links of the menu name the path of the app`, (await first.getAttribute('href')).startsWith(`${base}product-offering`), await first.getAttribute('href'));
  await first.click();
  const open = page.locator('a.lt-cell-open').first();
  await open.waitFor();
  const later = [...loaded].filter((f) => !before.has(f) && f.endsWith('.js'));
  const record = await open.getAttribute('href');
  check(`${at}: links to a record too`, record.startsWith(`${base}product-offering/`), record);
  await open.click();
  await page.locator('h1').first().waitFor();
  check(`${at}: the address follows`, new URL(page.url()).pathname === record, page.url());
  const title = await page.locator('h1').first().innerText();
  await page.reload();
  await page.getByRole('heading', { level: 1, name: title }).waitFor();
  check(`${at}: a refresh on a record opens the record`, true);
  const crumb = page.locator('nav a[href*="product-offering"]:not(.lab-nav-item), .lab-breadcrumb a').first();
  if (await crumb.count()) check(`${at}: the way back too`, (await crumb.getAttribute('href')).startsWith(base), await crumb.getAttribute('href'));

  const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')); });
  check(`${at}: the fonts are those of the app`, fonts.includes('Inter'), fonts.join());
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.endsWith(':theme')) localStorage.setItem(k, 'dark'); });
  await page.route('**/src/**', (r) => r.abort());
  await page.goto(`${HOST}${base}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.documentElement.classList.contains('dark-theme'));
  check(`${at}: the saved theme is applied by a file, not by a script in the page`, !/<script>/.test(await (await fetch(`${HOST}${base}`)).text()));
  check(`${at}: the security policy is never in the way, and nothing fails`, faults.length === 0, faults.join(' | '));
  check(`${at}: no request to another host`, elsewhere.length === 0, elsewhere.join());

  // what nginx says
  const get = (p) => fetch(`${HOST}${p}`);
  const index = await get(base);
  const policy = index.headers.get('content-security-policy') ?? '';
  check(`${at}: index.html is asked for every time, with every security header`, index.headers.get('cache-control') === 'no-cache' && policy.includes("script-src 'self'") && !/script-src[^;]*unsafe/.test(policy)
    && ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy'].every((h) => index.headers.has(h)), JSON.stringify([...index.headers]));
  const asset = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.js'));
  const js = await get(`${base}assets/${asset}`);
  check(`${at}: files with a hash are kept for a year`, js.ok && /immutable/.test(js.headers.get('cache-control')) && js.headers.has('content-security-policy'), js.headers.get('cache-control'));
  check(`${at}: remoteEntry.js is not`, (await get(`${base}remoteEntry.js`)).headers.get('cache-control') === 'no-cache');
  const missing = await get(`${base}assets/gone-123.js`);
  check(`${at}: a file that is gone is a 404, not the app, and nobody remembers it`, missing.status === 404 && !missing.headers.has('cache-control'), missing.headers.get('cache-control'));
  const lost = await fetch(`http://127.0.0.1:${PORT.nginx}/tmf-api/x`);
  check(`${at}: an API request that lands here is a 404, not the app`, lost.status === 404);

  // a new version is put in place while the app is open: the page not opened yet is gone
  const gone = later.map((f) => path.join(dist, 'assets', f));
  const hide = (f) => fs.renameSync(f, `${f}.old`);
  const back = (f) => fs.existsSync(`${f}.old`) && fs.renameSync(`${f}.old`, f);
  check(`${at}: a page is loaded when it is opened`, gone.length > 0);
  const stale = await (await browser.newContext()).newPage();
  stale.setDefaultTimeout(10000);
  let loads = 0;
  stale.on('request', (r) => { if (r.isNavigationRequest()) loads += 1; });
  await stale.goto(`${HOST}${base}`);
  await stale.locator('.lab-nav-item').first().waitFor();
  gone.forEach(hide);
  stale.on('response', (r) => { if (r.status() === 404 && r.url().includes('/assets/')) gone.forEach(back); });
  await stale.locator('.lab-nav-item[href*="product-offering"]').first().click();
  await stale.locator('a.lt-cell-open').first().waitFor();
  check(`${at}: after a new version the app loads itself again, once, and opens the page`, loads === 2, `${loads} loads`);
  gone.forEach(back);
  await stale.context().close();

  const broken = await (await browser.newContext()).newPage();
  broken.setDefaultTimeout(10000);
  loads = 0;
  broken.on('request', (r) => { if (r.isNavigationRequest()) loads += 1; });
  await broken.goto(`${HOST}${base}`);
  await broken.locator('.lab-nav-item').first().waitFor();
  gone.forEach(hide);
  await broken.locator('.lab-nav-item[href*="product-offering"]').first().click();
  await broken.locator('.lab-page [role="alert"], .lab-page .neuron-alert').first().waitFor();
  await sleep(500);
  check(`${at}: if that does not help it says so, and does not go on for ever`, loads === 2, `${loads} loads`);
  gone.forEach(back);
  await broken.getByRole('button', { name: 'Try again' }).click();
  await broken.locator('a.lt-cell-open').first().waitFor();
  check(`${at}: …and trying again works once the file is there`, loads === 3, `${loads} loads`);
  await broken.context().close();
  await context.close();
}

// ── a portal with its own sign-in ──

const OWN = path.join(RESULTS, 'fe-neudela', 'operational-checklist-portal');
/** A service that says what reached it. */
const echo = http.createServer((req, res) => {
  let size = 0;
  req.on('data', (d) => { size += d.length; });
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.end(JSON.stringify({ host: req.headers.host, client: req.headers['x-forwarded-for'], size }));
  });
});

async function passesOn() {
  const HOST = `http://127.0.0.1:${PORT.nginx}`;
  const send = (method, size = 0) => fetch(`${HOST}/tmf-api/x/v1/file`, { method, ...(size ? { body: Buffer.alloc(size), headers: { 'Content-Type': 'image/jpeg' } } : {}) });
  const got = await send('GET');
  const { host, client } = await got.json();
  check('own sign-in: the service sees the host the browser asked, and who asks', host === `127.0.0.1:${PORT.nginx}` && client === '127.0.0.1', `${host} ${client}`);
  check('own sign-in: what the service says about caching and types stands once, its own policy too', got.headers.get('cache-control') === 'private, no-cache' && got.headers.get('x-content-type-options') === 'nosniff'
    && got.headers.get('x-frame-options') === 'DENY' && got.headers.get('content-security-policy').includes('sandbox'), JSON.stringify([...got.headers]));
  check('own sign-in: a photo of 5 MB gets through', (await (await send('PUT', 5 << 20)).json()).size === 5 << 20);
  check('own sign-in: more than the service takes does not', (await send('PUT', 8 << 20).then((r) => r.status, () => 413)) === 413);
}

async function signedIn(browser) {
  const HOST = `http://127.0.0.1:${PORT.nginx}`;
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(10000);
  const faults = [];
  page.on('pageerror', (e) => faults.push(e.message));
  page.on('console', (m) => { if (/content security/i.test(m.text())) faults.push(m.text()); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`Content Security Policy: ${e.violatedDirective} ${e.blockedURI} ${e.sample}`)));
  await page.goto(`${HOST}/profile`);
  await page.getByLabel('Nama login').fill('admin.contoh');
  await page.getByLabel('Kata sandi', { exact: true }).fill('trial-password');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { level: 1, name: 'Profil saya' }).waitFor();
  check('own sign-in: signing in works without a gateway', new URL(page.url()).pathname === '/profile', page.url());
  const shown = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    const image = new Image();
    image.src = URL.createObjectURL(await new Promise((r) => { canvas.toBlob(r); }));
    return image.decode().then(() => true, () => false);
  });
  check('own sign-in: pictures the browser made itself can be shown, and nothing else is in the way', shown && faults.length === 0, faults.join(' | '));
  await page.context().close();
}

const listening = (server) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

let browser;
try {
  const roots = { '/': `${tmp}/root`, '/catalog/': `${tmp}/sub` };
  // one after the other: Vite allows one build of a project at a time
  for (const [base, root] of Object.entries(roots)) await build(base, `${root}${base}`);
  const mock = spawn(process.execPath, [VITE, '--mode', 'mock', '--port', String(PORT.mock), '--strictPort'], { cwd: APP, stdio: 'ignore', windowsHide: true });
  children.push(mock);
  await new Promise((resolve, reject) => { gateway.on('error', reject); gateway.listen(PORT.gateway, resolve); });
  await up(`http://localhost:${PORT.mock}/`);
  browser = await chromium.launch();
  for (const [base, root] of Object.entries(roots)) {
    const server = serve(root, base);
    await up(`http://127.0.0.1:${PORT.nginx}/healthz`);
    try {
      await drive(browser, base, root);
    } catch (e) {
      check(`${base}: ${e.message.split('\n').slice(0, 5).join(' ')}`, false);
    }
    stopChild(server);
    await sleep(500);
  }
  if (fs.existsSync(path.join(OWN, 'node_modules', 'vite'))) {
    const root = `${tmp}/own`;
    await build('/', `${root}/`, OWN);
    const port = await freePort();
    children.push(spawn(process.execPath, [path.join(OWN, 'node_modules', 'vite', 'bin', 'vite.js'), '--mode', 'mock', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: OWN, stdio: 'ignore', windowsHide: true }));
    await up(`http://127.0.0.1:${port}/`);
    for (const [service, run] of [[`127.0.0.1:${await listening(echo)}`, passesOn], [`127.0.0.1:${port}`, () => signedIn(browser)]]) {
      const server = serve(root, '/', { app: OWN, service });
      await up(`http://127.0.0.1:${PORT.nginx}/healthz`);
      await run().catch((e) => check(`own sign-in: ${e.message.split('\n').slice(0, 5).join(' ')}`, false));
      stopChild(server);
      await sleep(500);
    }
  } else console.log(`SKIP  ${path.basename(OWN)} has no packages (npm ci)`);
} finally {
  echo.close();
  await browser?.close();
  children.forEach(stopChild);
  gateway.closeAllConnections();
  gateway.close();
  await sleep(300);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(failures ? `${failures} failure(s)` : 'all neudela nginx checks passed');
process.exit(failures ? 1 : 0);
