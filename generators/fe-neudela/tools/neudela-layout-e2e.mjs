#!/usr/bin/env node
/**
 * E2E of spec/layout.yaml on a generated TMF620 app with specs/fe-neudela/tmf620.layout.yaml
 * (vite --mode mock):
 *
 *   node fe-neudela/tools/neudela-layout-e2e.mjs <base url> <app dir> [--shots <dir>]
 *
 * Menu groups, list columns and status badge; the form page (tabs, errors per tab, discard
 * question, create, PATCH); record tabs that stack several collections; every page opens; no
 * sideways scroll on a phone. Then it rewrites <app dir>/spec/layout.yaml while the server runs:
 * top menu, steps, aside on the left. The file is restored at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const [BASE, APP] = process.argv.slice(2);
if (!BASE || !APP) {
  console.error('usage: neudela-layout-e2e.mjs <base url> <app dir> [--shots <dir>]');
  process.exit(2);
}
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LAYOUT = path.join(APP, 'spec', 'layout.yaml');

const results = [];
const logs = [];
const check = (label, ok, info = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${info}`}`);
};
const browser = await chromium.launch();

async function open(width = 1440, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => logs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  await page.goto(`${BASE}/product-offering`);
  await page.getByText('Family Bundle').first().waitFor();
  return page;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const openRecord = async (page) => {
  await page.getByRole('cell', { name: 'Family Bundle', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'Family Bundle' }).waitFor(); // the skeleton has the same areas
};
const section = async (name, run) => {
  try {
    await run();
  } catch (e) {
    check(name, false, e.message.split('\n').slice(0, 3).join(' '));
  }
};

const original = fs.readFileSync(LAYOUT, 'utf8');
try {
  await section('list and form', async () => {
    const page = await open();
    const groups = await page.locator('.fl-nav-group__label').allTextContents();
    check('menu groups', groups.join() === 'Catalog,Jobs,Integration', groups.join());
    const columns = (await page.locator('thead th').allTextContents()).map((t) => t.trim());
    check('columns in layout order', columns.join() === 'No,Name,Category,Description,Version,Status,Last Update,Actions', columns.join());
    check('optional column has values', await page.getByRole('cell', { name: 'Security, Cloud' }).count() === 1);
    check('status badge', await page.locator('tbody .neuron-badge', { hasText: 'In test' }).count() === 1);
    check('no form before it is opened', await page.locator('.fl-page').count() === 0);
    await shot(page, 'list');

    await page.getByRole('button', { name: 'New Product Offering' }).click();
    const tabs = page.locator('.fl-form [role=tab]');
    await tabs.nth(1).click();
    await page.getByRole('button', { name: 'Create product offering' }).click();
    await page.locator('.fm-summary').waitFor();
    check('a failed submit opens the tab with the errors', (await page.locator('.fl-form [role=tab][aria-selected=true]').textContent()).startsWith('General'));
    check('fields no section places are under Other', (await tabs.last().textContent()) === 'Other');

    await page.getByLabel('Name').first().fill('Fiber Home 1000');
    await page.getByRole('group', { name: 'Status (required)' }).locator('button, [tabindex]').first().click();
    await page.getByText('Active', { exact: true }).last().click();
    await page.getByRole('group', { name: 'Last update (required)' }).locator('button').first().click();
    await page.getByRole('button', { name: 'Today' }).click();
    await page.keyboard.press('Escape');
    await shot(page, 'form');
    await tabs.nth(1).click();
    await page.getByRole('button', { name: 'Add category' }).click();
    await page.getByRole('combobox').first().click();
    await page.getByText('Broadband', { exact: true }).last().click();

    await page.getByRole('button', { name: 'Cancel' }).click();
    check('cancel asks before dropping changes', await page.getByText('Discard your changes?').isVisible());
    await page.getByRole('button', { name: 'Keep editing' }).click();
    const [post] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST'),
      page.getByRole('button', { name: 'Create product offering' }).click(),
    ]);
    const body = post.postDataJSON();
    check('create sends fields of every tab', body.name === 'Fiber Home 1000' && body.lifecycleStatus === 'Active' && body.category?.length === 1, JSON.stringify(body));
    await page.getByText('Fiber Home 1000').first().waitFor();
    await page.close();
  });

  await section('record', async () => {
    const page = await open();
    await openRecord(page);
    check('no form under the record', await page.locator('.fl-page').count() === 0);
    check('17 tabs became 6', await page.locator('[role=tab]').count() === 6);
    await shot(page, 'record');
    await page.locator('.dt-stat--link').first().click();
    check('a stat opens the tab its collection moved to', (await page.locator('[role=tab][aria-selected=true]').textContent()).includes('Catalog'));
    check('the tab stacks its collections', await page.locator('.dt-panel .dt-card').count() === 4);

    await page.getByRole('button', { name: 'Edit' }).click();
    const version = `9.${process.pid}`;
    await page.getByLabel('Version').fill(version);
    const [patch] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'PATCH'),
      page.getByRole('button', { name: 'Save changes' }).click(),
    ]);
    check('edit sends only the change', patch.postData() === JSON.stringify({ version }), patch.postData());
    await page.locator('.dt-tabs').first().waitFor();

    for (const route of ['', 'product-catalog', 'category', 'product-offering-price', 'product-specification', 'import-job', 'export-job', 'hub']) {
      await page.goto(`${BASE}/${route}`);
      await page.locator('h1').first().waitFor();
      const create = page.getByRole('button', { name: /^New / });
      if (route && await create.count()) {
        await create.first().click();
        await page.locator('.fl-page, [role=dialog]').first().waitFor();
      }
    }
    check('every page and its create form opens', true);
    await page.close();
  });

  await section('phone', async () => {
    const page = await open(390, 844);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('list: no sideways scroll', await overflow() <= 0);
    await page.getByRole('button', { name: 'New Product Offering' }).click();
    await page.locator('.fl-page').waitFor();
    check('form: no sideways scroll', await overflow() <= 0);
    await page.close();
  });

  await section('changed layout', async () => {
    const page = await open();
    const change = (text, from, to) => {
      if (!text.includes(from)) throw new Error(`layout has no "${from}"`);
      return text.replace(from, to);
    };
    let text = change(original, 'navigation: left ', 'navigation: top ');
    text = change(text, 'navigation: tabs ', 'navigation: steps ');
    text = change(text, 'template: main-aside  ', 'template: aside-main  ');
    fs.writeFileSync(LAYOUT, text);
    await page.locator('.lab-shell--nav-top').waitFor({ timeout: 15000 });
    check('saving layout.yaml updates the open page', true);

    await page.getByRole('button', { name: 'New Product Offering' }).click();
    await page.locator('.fl-steps').waitFor();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('Enter a name.').waitFor();
    check('a step with errors holds Next', (await page.locator('.fl-step.is-active').textContent()).includes('General'));
    await shot(page, 'steps');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await openRecord(page);
    const aside = await page.locator('.dt-overview__aside').boundingBox();
    const main = await page.locator('.dt-overview__main').boundingBox();
    check('aside-main puts the side cards on the left', aside.x < main.x);
    await page.close();
  });
} finally {
  fs.writeFileSync(LAYOUT, original);
  await browser.close();
}
check('console clean', logs.length === 0, [...new Set(logs)].join(' | '));
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
