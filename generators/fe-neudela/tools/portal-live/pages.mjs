// pages.mjs — what the parts of portal-live.mjs do in every application: asking its API with the key of an outside system,
// using the pages of the portal as people do, and what has to be so after every part.
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from '../portalLiveKit.mjs';

export function askingOf({ base, values }) {
  /** What an outside system does with its key. It throws when it is refused, unless `status` says that is what is wanted. */
  async function api(method, at, body, { key, status, headers = {} } = {}) {
    const res = await fetch(base + at, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': values.API_KEY, ...(key ? { 'Idempotency-Key': key } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await res.json().catch(() => null);
    if (status ? res.status !== status : !res.ok) throw new Error(`${method} ${at}: ${res.status} ${JSON.stringify(answer)}`);
    return answer;
  }
  /** Asks until it is so; gives what it was, or the last thing there was. */
  async function until(ask, ok, ms = 45_000) {
    let last;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
      last = await ask();
      if (ok(last)) return last;
    }
    return last;
  }
  return { api, until };
}

export function pagesOf(base) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const dialog = (page) => page.getByRole('dialog');
  const rows = (page) => page.locator('.lt-table[aria-busy="false"] tbody tr');
  const heading = (page, name) => page.getByRole('heading', { level: 1, name });
  const content = (page) => page.locator('.lab-content').innerText();
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.lab-content [aria-busy="true"]'));
  const go = async (page, route) => { await page.goto(base + route); await page.locator('.lab-shell').waitFor(); };
  const at = (page) => page.url().slice(base.length);
  const toast = (page) => page.locator('.lab-toast').first().innerText();
  /** Chooses from the picker of a group by a text: the option there is, as people read it. */
  const pick = async (page, group, text) => {
    const box = page.getByRole('group', { name: group }).getByRole('combobox').first();
    await box.click();
    await box.fill(text);
    const option = page.getByRole('option').filter({ hasText: text }).first();
    await option.waitFor();
    const said = await option.innerText();
    await option.click();
    return said;
  };
  /** One of the few there are to choose from, by its name. */
  const choose = async (page, group, name) => { await page.getByRole('group', { name: group }).locator('button, [tabindex]').first().click(); await page.getByRole('option', { name, exact: true }).click(); };
  return { button, dialog, rows, heading, content, settled, go, at, toast, pick, choose };
}

export function endings({ live: { check }, browser, received, refused }) {
  let faults = 0;
  return {
    /** After every part: nothing was refused that should not have been, and the console is clean. */
    after(name) {
      check(`${name}: no request was refused that the portal could have known about, and none went to another site`, refused.length === 0, [...new Set(refused)].slice(0, 12));
      refused.length = 0;
      const news = [...new Set(browser.faults.slice(faults))];
      faults = browser.faults.length;
      check(`${name}: no error in the browser`, news.length === 0, news.join(' | '));
    },
    /** At the end: what browsers got, and what the portal was built into. */
    received(dist, hidden, out) {
      if (!fs.existsSync(dist)) return; // it never got so far
      const leaks = received.filter(([, text]) => hidden.some((s) => text.includes(s)) || /\beyJ[\w-]{8,}\.eyJ/.test(text) || /postgres(ql)?:\/\//.test(text)).map(([at_]) => at_);
      const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
      const built = files.filter((f) => { const text = fs.readFileSync(f, 'latin1'); return hidden.some((s) => text.includes(s)) || text.includes(out) || text.includes(out.split(path.sep).join('/')); });
      check(`no secret, no token and no address of the database in ${received.length} answers and ${files.length} files`, received.length > 20 && !leaks.length && !built.length, [...new Set(leaks), ...built]);
    },
  };
}
