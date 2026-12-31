// portalE2eKit.mjs — a portal on its mock API and a browser before it, for tools/portal-e2e.mjs: every part starts
// its own server on a free port of this computer, and stops it.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { portalOf, workDir, writePortal } from './portalKit.mjs';

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

export const WIDTHS = { wide: { width: 1440, height: 900 }, tablet: { width: 768, height: 1024 }, phone: { width: 390, height: 844 } };

/** The app of golden/portal/<name>, running from memory. `files` changes what is generated, to try something else. */
export async function startPortal(name, { files = (f) => f, folder = name, starter } = {}) {
  const made = portalOf(name, { starter });
  const dir = writePortal(files(new Map(made.files)), workDir(folder));
  const port = await freePort();
  const server = spawn(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), '--mode', 'mock'], { cwd: dir, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  server.stdout.on('data', (d) => { said += d; });
  server.stderr.on('data', (d) => { said += d; });
  const base = `http://127.0.0.1:${port}`;
  const until = Date.now() + 60_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error(`the dev server stopped:\n${said}`);
    if (await fetch(`${base}/__mock/state`).then((r) => r.ok, () => false)) break;
    if (Date.now() > until) { server.kill(); throw new Error(`the dev server did not start:\n${said}`); }
    await new Promise((r) => { setTimeout(r, 200); });
  }
  return { ...made, dir, base, said: () => said, stop: () => { server.kill(); } };
}

export async function startBrowser({ shots } = {}) {
  const browser = await chromium.launch();
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const faults = [];
  /** A browser of its own; `login` = already signed in. */
  async function visit(base, { login, width = 'wide', dark = false, ...options } = {}) {
    const context = await browser.newContext({ viewport: WIDTHS[width], colorScheme: dark ? 'dark' : 'light', locale: 'id-ID', timezoneId: 'Asia/Jakarta', ...(width === 'phone' ? { hasTouch: true, isMobile: true } : {}), ...options });
    if (login) {
      const answer = await context.request.post(`${base}/__mock/enter`, { data: { login } });
      if (!answer.ok()) throw new Error(`${login} cannot sign in: ${answer.status()} ${await answer.text()}`);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => faults.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) faults.push(m.text()); });
    return page;
  }
  const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: full, animations: 'disabled' }); };
  /** With --shots: every page that is still open, as it was when something failed, and what it says. */
  const failing = async (name) => {
    if (!shots) return;
    const open = browser.contexts().flatMap((c) => c.pages());
    for (const [i, page] of open.entries()) {
      const file = `failed-${name.replace(/[^\w]+/g, '-')}-${i}`;
      await shot(page, file, false).catch(() => {});
      await page.locator('body').innerText().then((t) => fs.writeFileSync(path.join(shots, `${file}.txt`), `${page.url()}\n${t}`), () => {});
      await page.context().close().catch(() => {});
    }
  };
  return { visit, shot, faults, failing, stop: () => browser.close() };
}
