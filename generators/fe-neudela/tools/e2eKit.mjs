// e2eKit.mjs — what the browser tests of a generated TMF620 app share (neudela-contract-e2e.mjs,
// neudela-rules-e2e.mjs): records of their own in the service behind the app, the requests the app
// makes, and its forms. Works against `npm run dev:mock` and against the generated Go service.
//
//   node <test>.mjs <base url> [--shots <dir>]      BE_API_KEY = the key of the service
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
export const [BASE] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--shots');
if (!BASE) {
  console.error(`usage: ${path.basename(process.argv[1])} <base url> [--shots <dir>]`);
  process.exit(2);
}
const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
export const API = `${BASE}/tmf-api/productCatalogManagement/v5`;
export const KEY = process.env.BE_API_KEY ?? '';
/** In the name of every record a test makes. */
export const TAG = `E2E ${process.pid}`;

// ── results ──

const results = [];
export const check = (label, ok, info = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${String(info).slice(0, 400)}`}`);
};
export const section = async (name, run) => {
  try {
    await run();
  } catch (e) {
    check(name, false, e.message.split('\n').slice(0, 4).join(' '));
  }
};

// ── records of our own ──

/** Paths of the records to remove at the end, the ones that refer to others first. */
export const made = [];
export async function api(method, route, body) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(KEY ? { 'X-API-Key': KEY } : {}), ...(process.env.E2E_COOKIE ? { Cookie: process.env.E2E_COOKIE } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
export async function make(route, body) {
  const record = await api('POST', route, { lastUpdate: new Date().toISOString(), lifecycleStatus: 'Active', ...body });
  made.push(`${route}/${record.id}`);
  return record;
}
/** Records the app made: found by name, removed at the end. */
export async function adopt(route, name) {
  const found = await api('GET', `${route}?name=${encodeURIComponent(name)}`);
  for (const r of found) if (!made.includes(`${route}/${r.id}`)) made.unshift(`${route}/${r.id}`);
  return found;
}

// ── the app ──

const browser = await chromium.launch();
export const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(8000);
const faults = [];
page.on('pageerror', (e) => faults.push(e.message));
/** Somebody else's browser, or a phone: nothing of this one is in it. */
export async function newVisitor(options = { viewport: { width: 1440, height: 900 } }) {
  const other = await (await browser.newContext(options)).newPage();
  other.setDefaultTimeout(8000);
  other.on('pageerror', (e) => faults.push(e.message));
  return other;
}
export const calls = [];
page.on('request', (r) => { if (/\/tmf-api\/|\/mock-lookup-api\//.test(r.url())) calls.push(r); });
export const sent = (method) => calls.filter((r) => r.method() === method);
export const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: 'disabled' }); };

export const form = page.locator('.fl-form');
export const toast = page.locator('.lab-toast');
export const save = page.getByRole('button', { name: 'Save changes' });
export const tab = (name) => form.getByRole('tab', { name: new RegExp(`^${name}`) });
export const openTab = async (name) => tab(name).click();
/** A button of the page on screen. */
export const button = (name) => page.getByRole('button', { name, exact: true });

/** Opens a list and waits for its rows or cards, or for word that there are none. (A table that is loading has rows as well: empty ones.) */
export const list = async (route) => {
  await page.goto(`${BASE}${route}`);
  await page.locator('.lt-table[aria-busy="false"] tbody tr, .lt-tile__title, .lt-empty').first().waitFor();
};
export const openRecord = async (route, name) => {
  await page.goto(`${BASE}${route}`);
  await page.getByRole('textbox', { name: 'Search records in table' }).fill(name);
  await page.getByRole('cell', { name, exact: true }).click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
};
export const edit = async () => button('Edit').click();
/** Picks a record in the relation field of this name; `within` = the list entry it is in. */
export const pick = async (group, name, within = page) => {
  const box = within.getByRole('group', { name: group }).getByRole('combobox').first();
  await box.click();
  await box.fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
};
/** Chooses an option of a dropdown (an enum field). */
export const choose = async (group, option) => {
  await page.getByRole('group', { name: group }).locator('button, [tabindex]').first().click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

/** Runs `act` and returns the body of the request it leads to. */
export const requestOf = async (method, act) => {
  const [r] = await Promise.all([page.waitForRequest((x) => x.method() === method && x.url().includes('/tmf-api/')), act()]);
  return r.postDataJSON();
};
export const refuse = (status, message, headers = {}) => (route) => route.fulfill({
  status,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ code: String(status), reason: 'x', message, status: String(status), '@type': 'Error' }),
});
/** Answers requests in the service's place again and again, until clear(). `when` picks them. */
export const answer = (when, reply) => page.route(`${API}/**`, (route) => (when(route.request()) ? reply(route) : route.fallback()));
export const clear = () => page.unrouteAll({ behavior: 'ignoreErrors' });

/** Closes the browser, removes what the test made and reports. */
export async function finish() {
  await browser.close();
  for (const record of made) await api('DELETE', record).catch((e) => console.log(`      could not remove ${record}: ${e.message}`));
  // what the app made without the test noting it has the tag in its name as well
  for (const route of ['/productOffering', '/productCatalog', '/category', '/productSpecification', '/productOfferingPrice']) {
    const left = await api('GET', `${route}?limit=100&name=${encodeURIComponent(TAG)}`).catch(() => []);
    for (const r of left.filter((x) => x.name.toLowerCase().includes(TAG.toLowerCase()))) await api('DELETE', `${route}/${r.id}`).catch((e) => console.log(`      could not remove ${r.name}: ${e.message}`));
  }
  check('no page errors', faults.length === 0, faults.join(' | '));
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
}
