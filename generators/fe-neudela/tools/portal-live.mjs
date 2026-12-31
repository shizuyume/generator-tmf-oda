#!/usr/bin/env node
/**
 * The portal of an application in a browser, over the services that really run on PostgreSQL: generated and
 * started with `tmfgen solution` as a person does, at the one address people open. What portal-e2e.mjs tries on data in
 * memory is not tried again; this is about what only the services can show. The parts, in portal-live/, each stand by
 * themselves, and what one leaves behind is in no other's way:
 *
 *   contoh      a fresh application with its examples (run --seed), and doing that again
 *   masuk       the front door, signing in, a temporary password, rights, signing out
 *   jual        a price, a product, a customer and an order by hand; figures, lists, and the search
 *   putuskan    tasks: deciding, two at once, one's own order, a substitute, a deadline that passes
 *   batal       an order cancelled while it runs, one rejected, too little stock, a flow started from a record
 *   tangani     a process that needs somebody: retry, skip, call off, hand over, and taking back that fails
 *   sesi        a session that ended, a right taken away, a record somebody else changed, a component that stops
 *
 * With --app pengadaan the second application, whose parts are in portal-live/pengadaan/:
 *
 *   contoh      a fresh application with its examples, and the first page of three people
 *   masuk       signing in, the matrix of rights over every component, somebody without a role, what each is led to
 *   beli        goods asked for by hand, sent back, corrected, agreed to, and received, with what is in stock then
 *   periksa     the check of what came in, on a phone, its review, and the process of the purchase
 *
 *   SOLUTION_TEST_DATABASE_URL=postgres://…/<name>_test node fe-neudela/tools/portal-live.mjs    everything in one process
 *   … portal-live.mjs --split          party, stock and flow in processes of their own behind the front door
 *   … --part batal,tangani             only these
 *   … --app pengadaan                  the second application
 *   … --port 4860                      beside something else that uses 4800: the same application at another address
 *   … --shots <folder>                 keeps screenshots to look at
 *
 * Nothing secret may reach the browser, no request may be refused that the portal could have known about, and the
 * console stays clean, in every part. The people are those of the examples, with the rights identity.grants gives them.
 *
 * The database has to be disposable and its name has to end with _test: everything in it is removed. Needs Go,
 * documents/, psql, and the packages of neudela-lab, which are lent to the portal.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { secretsOf } from '../../shared/solution/env.mjs';
import { forcibly, liveApp, needsAll } from './portalLiveKit.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
/** Each application: where its parts and its kit are, in which order they go, and what runs in processes of its own. */
const APPS = {
  penjualan: { folder: '.', parts: ['contoh', 'masuk', 'jual', 'putuskan', 'batal', 'tangani', 'sesi'], apart: 'party,stock,flow' },
  pengadaan: { folder: 'pengadaan', parts: ['contoh', 'masuk', 'beli', 'periksa'], apart: 'supplier,inspection' },
};
const wantedApp = option('--app') ?? 'penjualan';
if (!APPS[wantedApp]) {
  console.log(`FAIL  no application ${wantedApp}; there are ${Object.keys(APPS).join(', ')}`);
  process.exit(2);
}
const { folder, parts: PARTS, apart } = APPS[wantedApp];
const split = args.includes('--split');
const wanted = option('--part')?.split(',') ?? PARTS;
const unknown = wanted.filter((p) => !PARTS.includes(p));
if (unknown.length) {
  console.log(`FAIL  no part ${unknown.join(', ')}; there are ${PARTS.join(', ')}`);
  process.exit(2);
}
needsAll();
const { startBrowser } = await import('./portalE2eKit.mjs');
const { tools } = await import(url.pathToFileURL(path.join(import.meta.dirname, 'portal-live', folder, 'kit.mjs')).href);
const live = liveApp({ app: wantedApp, folder: folder === '.' ? 'portal-live' : `portal-live-${folder}`, split, apart, port: option('--port') && Number(option('--port')) });
const { app, OUT, link, values, results, check, tmfgen, state, start, stop, empty } = live;

live.generate();
if (wanted.includes('masuk')) {
  const without = tmfgen('run', app, '--broker', 'none');
  check('without its packages run says which command installs them, and downloads nothing', without.code !== 0 && /npm ci --prefix /.test(without.out) && !fs.existsSync(link), without.out);
}
live.lend();

const browser = await startBrowser({ shots: option('--shots') });
const kit = tools({ live, browser });
/** The component stops at once, as if its computer had gone; `again` starts everything again. */
const down = (component) => forcibly(state().processes.find((p) => p.components.includes(component)).pid, false);
const again = async () => { await stop(); await start(); };

try {
  let running = false;
  let said = '';
  for (const name of wanted) {
    const { default: run, seed = 'people' } = await import(url.pathToFileURL(path.join(import.meta.dirname, 'portal-live', folder, `${name}.mjs`)).href);
    console.log(`\n── ${name} ──`);
    const began = Date.now();
    if (running && seed !== 'people') { await stop(); running = false; }
    if (!running) {
      if (seed !== 'people') empty();
      said = await start(...(seed === 'people' ? ['--seed', 'people'] : ['--seed']));
      running = true;
      if (split) check('every process is there', state().processes.length === apart.split(',').length + 2, state().processes);
    }
    await kit.part(name, () => run({ ...kit, said, start, stop, again, down }));
    if (seed !== 'people') { await stop(); empty(); running = false; }
    kit.after(name);
    console.log(`      ${Math.round((Date.now() - began) / 1000)} seconds`);
  }
  if (running) await stop();
  if (wanted.includes('masuk')) {
    const second = await start();
    check('a second run builds and compiles nothing', !/membangun|mengompilasi/.test(second), second);
    await stop();
  }
  kit.received(path.join(OUT, 'portal', 'dist'), secretsOf(values), OUT);
  if (results.failed) live.complaints();
} catch (err) {
  live.failed(err);
} finally {
  await browser.stop();
}
console.log(`\n${results.passed} passed, ${results.failed} failed (${wanted.length === PARTS.length ? 'every part' : wanted.join(', ')}; ${split ? `${apart} apart, behind the front door` : 'one process'})`);
console.log(results.failed ? 'the portal does not work as it should over these services' : 'all live portal checks passed');
process.exit(results.failed ? 1 : 0);
