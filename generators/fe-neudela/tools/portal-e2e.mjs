#!/usr/bin/env node
/**
 * The portal in a browser, on its mock API: nothing else has to run.
 *
 *   node fe-neudela/tools/portal-e2e.mjs                      every part of tools/portal-e2e/
 *   node fe-neudela/tools/portal-e2e.mjs --part dasar         one of them
 *   … --shots <folder>                                        keeps screenshots to look at
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { NEUDELA_LAB } from '../../shared/paths.mjs';
import { startBrowser, startPortal } from './portalE2eKit.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (!fs.existsSync(path.join(NEUDELA_LAB, 'node_modules', 'vite'))) {
  console.log('SKIP  neudela-lab has no node_modules (npm ci in results/fe-neudela/neudela-lab)');
  process.exit(0);
}
const folder = path.join(path.dirname(url.fileURLToPath(import.meta.url)), 'portal-e2e');
const parts = option('--part') ? [option('--part')] : fs.readdirSync(folder).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort();

const results = [];
const check = (label, ok, info = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || info === '' ? '' : ` — ${String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 500)}`}`);
};
/** A part of a story: what goes wrong in it is one failure, and the next one goes on. */
const section = async (name, run) => {
  try {
    await run();
  } catch (e) {
    check(name, false, e.message.split('\n').slice(0, 5).join(' '));
  }
};

const browser = await startBrowser({ shots: option('--shots') });
for (const part of parts) {
  console.log(`\n${part}`);
  const { default: run, starts } = await import(url.pathToFileURL(path.join(folder, `${part}.mjs`)).href);
  const portal = await startPortal(starts ?? 'penjualan');
  const before = browser.faults.length;
  /** Changes what the mock API does: components that are down, how slow it is. */
  const state = (next) => fetch(`${portal.base}/__mock/state`, { method: 'POST', body: JSON.stringify(next) }).then((r) => r.json());
  try {
    await run({ portal, base: portal.base, browser, check, section, state, startPortal });
  } catch (e) {
    check(part, false, e.stack);
  } finally {
    portal.stop();
  }
  const faults = [...new Set(browser.faults.slice(before))];
  check('no errors in the browser', faults.length === 0, faults.join(' | '));
}
await browser.stop();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
console.log(results.every(Boolean) ? 'all portal browser checks passed' : `${results.filter((x) => !x).length} failure(s)`);
process.exit(results.every(Boolean) ? 0 : 1);
