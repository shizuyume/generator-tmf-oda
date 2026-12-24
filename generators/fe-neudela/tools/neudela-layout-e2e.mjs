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
 * top menu, steps, aside on the left, other form.rules, other controls and conditions, a record on
 * one page, a component of src/custom. The files are restored at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { chromium } from 'playwright';

const [BASE, APP] = process.argv.slice(2);
if (!BASE || !APP) {
  console.error('usage: neudela-layout-e2e.mjs <base url> <app dir> [--shots <dir>]');
  process.exit(2);
}
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LAYOUT = path.join(APP, 'spec', 'layout.yaml');
const CUSTOM = path.join(APP, 'src', 'custom');
const HELLO = path.join(CUSTOM, 'Hello.tsx');
if (fs.existsSync(HELLO)) throw new Error(`${HELLO} is not ours to replace`);
const hadCustom = fs.existsSync(CUSTOM);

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
/** New in every run: a name that is there already is asked about before saving. */
const OFFER = `Fiber Home ${process.pid}`;
try {
  await section('list and form', async () => {
    const page = await open();
    const groups = await page.locator('.fl-nav-group__label').allTextContents();
    check('menu groups', groups.join() === 'Catalog,Jobs,Integration', groups.join());
    const columns = (await page.locator('thead th').allTextContents()).map((t) => t.trim());
    check('columns in layout order', columns.join() === 'No,Name,Category,Product specification,Status,Last Update,Actions', columns.join());
    check('optional columns have values', await page.getByRole('cell', { name: 'Security, Cloud' }).count() === 1 && await page.getByRole('cell', { name: 'Managed firewall' }).count() === 1);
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

    await page.getByLabel('Name').first().fill(OFFER);
    await page.getByRole('group', { name: 'Status (required)' }).locator('button, [tabindex]').first().click();
    await page.getByText('Active', { exact: true }).last().click();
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
    check('create sends fields of every tab', body.name === OFFER && body.lifecycleStatus === 'Active' && body.category?.length === 1, JSON.stringify(body));
    await page.getByText(OFFER).first().waitFor();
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
    const statusReason = `Reason ${process.pid}`;
    await page.getByLabel('Status reason').fill(statusReason);
    const [patch] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'PATCH'),
      page.getByRole('button', { name: 'Save changes' }).click(),
    ]);
    check('edit sends only the change', patch.postData() === JSON.stringify({ statusReason }), patch.postData());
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
    text = change(text, 'detail: { template: main-aside }', 'detail: { template: aside-main }');
    fs.writeFileSync(LAYOUT, text);
    await page.locator('.lab-shell--nav-top').waitFor({ timeout: 15000 });
    check('saving layout.yaml updates the open page', true);

    await page.getByRole('button', { name: 'New Product Offering' }).click();
    await page.locator('.fl-steps').waitFor();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('Enter a name.').waitFor();
    check('a step with errors holds Next', (await page.locator('.fl-step.is-active').textContent()).includes('General'));
    await shot(page, 'steps');
    await page.goto(`${BASE}/product-offering-price`);
    await page.getByRole('cell', { name: 'Fiber installation', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiber installation' }).waitFor();
    const aside = await page.locator('.dt-overview__aside').boundingBox();
    const main = await page.locator('.dt-overview__main').boundingBox();
    check('aside-main puts the side cards on the left', aside.x < main.x);
    await page.close();
  });

  await section('changed rules', async () => {
    const page = await open();
    const given = '        name: { maxLength: 100, unique: warning }';
    if (!original.includes(given)) throw new Error(`layout has no "${given}"`);
    const withRules = (...lines) => fs.writeFileSync(LAYOUT, original.replace(new RegExp(`^${given.replace(/[{}]/g, '\\$&')}.*$`, 'm'), lines.join('\n')));
    withRules(
      given,
      '        statusReason: { required: "Say why.", minLength: 5 }',
      '        validFor.startDateTime: { min: today }',
      '        categoryItems: { min: 2, max: 2 }',
      '        channelItems: { required: true }',
      '        placeItems: { max: 1, uniqueBy: false }',
    );
    const form = page.locator('.fl-form');
    // the page takes the new rules over by itself, which closes a form that is open: open it until it has them
    const create = page.getByRole('button', { name: 'New Product Offering' });
    const required = page.getByRole('textbox', { name: 'Status reason' }).and(page.locator('[aria-required=true]'));
    for (const end = Date.now() + 15000; Date.now() < end && !await required.count();) {
      if (await create.count()) await create.click();
      await page.waitForTimeout(500);
    }
    await required.waitFor();
    await page.getByLabel('Name', { exact: true }).fill('Ruled');
    await page.getByRole('button', { name: 'Create product offering' }).click();
    await page.getByText('3 fields need attention').waitFor();
    check('a field made required says why', await page.getByText('Say why.').count() === 1);
    await form.getByRole('tab', { name: /^Catalog/ }).click();
    const lists = (await form.innerText()).replace(/\s+/g, ' ');
    check('lists that need entries', ['Add at least 2.', 'At least 2', 'Add at least 1.', 'At least one'].every((m) => lists.includes(m)), lists);
    for (const [i, category] of ['Broadband', 'Mobile'].entries()) {
      await page.getByRole('button', { name: 'Add category' }).click();
      await page.getByRole('group', { name: `Category ${i + 1}`, exact: true }).getByRole('combobox').click();
      await page.getByRole('option', { name: new RegExp(category) }).click();
    }
    check('…and take no more than', await page.getByText('No more than 2 can be added.').count() === 1 && await page.getByRole('button', { name: 'Add category' }).count() === 0);
    check('…which settles it at once', !(await form.innerText()).includes('Add at least 2.'));
    await shot(page, 'rules');

    // a record from before the limit: two places where one is allowed
    await page.goto(`${BASE}/product-offering`);
    await page.getByRole('cell', { name: 'Fiber Home 100', exact: true }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await form.getByRole('tab', { name: /^Catalog/ }).click();
    await page.getByRole('group', { name: 'Place 1', exact: true }).getByRole('combobox').click();
    await page.getByRole('option', { name: /^Medan/ }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('Keep at most 1.').waitFor();
    await page.getByRole('button', { name: 'Remove place 2' }).click();
    await page.getByText('Keep at most 1.').waitFor({ state: 'detached' });
    const [kept] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'PATCH'),
      page.getByRole('button', { name: 'Save changes' }).click(),
    ]);
    check('a list over a new limit is asked about once it is changed', kept.postDataJSON().place?.length === 1, kept.postData());
    logs.length = 0;

    withRules(given, '        isBundle: { maxLength: 3 }');
    await page.reload();
    await page.getByText('maxLength is no rule for a boolean field').first().waitFor({ timeout: 15000 });
    check('a rule that means nothing there stops the app, with the reason', true);
    logs.length = 0; // that was the error
    await page.close();
  });

  /** Changes the layout as data, and opens a page that has it. */
  const arranged = async (route, change, ready) => {
    const layout = yaml.load(original, { schema: yaml.CORE_SCHEMA });
    change(layout.pages, layout);
    fs.writeFileSync(LAYOUT, yaml.dump(layout));
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => logs.push(e.message));
    // the server reads the file again a moment after it was written
    for (const end = Date.now() + 15000; Date.now() < end;) {
      await page.goto(`${BASE}${route}`);
      if (await page.locator(ready).first().waitFor({ timeout: 2500 }).then(() => true, () => false)) return page;
    }
    throw new Error(`${route} never showed ${ready}`);
  };

  await section('other ways through the app', async () => {
    const page = await arranged('/', (_pages, layout) => {
      layout.shell.aboutApi = false;
      layout.defaults.form.afterCreate = 'list';
    }, '.lab-sidebar:not(:has(.lab-nav-item--about))');
    await page.goto(`${BASE}/about-api`);
    await page.getByRole('heading', { level: 1, name: 'Page not found' }).waitFor();
    check('aboutApi: false leaves the page about the API out', true);
    await page.goto(`${BASE}/category`);
    await page.getByRole('button', { name: 'New Category' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Back to the list');
    await page.getByRole('button', { name: 'Create category' }).click();
    await page.getByText('Category created successfully').waitFor();
    await page.getByRole('cell', { name: 'Back to the list', exact: true }).waitFor();
    check('afterCreate: list goes back to the list, which has the new record', new URL(page.url()).pathname === '/category', page.url());
    await page.close();
  });

  await section('other controls and conditions', async () => {
    const page = await arranged('/import-job', (pages) => {
      pages.importJob.list.pageSize = 5;
      pages.importJob.form = {
        mode: 'dialog',
        controls: {
          status: { control: 'radio-cards', options: [{ value: 'Succeeded', label: 'Done', hint: 'Nothing left to do.' }, 'Failed', 'Running'] },
          errorLog: { control: 'textarea', rows: 5, label: 'What went wrong', hint: 'Copied from the log.' },
          completionDate: { default: 'today' },
        },
        rules: { errorLog: { required: 'Say what went wrong.' } },
        sections: [
          { key: 'job', title: 'Job', fields: ['url', 'status', { field: 'contentType', showWhen: { field: 'url', filled: true } }] },
          { key: 'end', title: 'How it ended', showWhen: { field: 'status', equals: ['Succeeded', 'Failed'] }, fields: ['completionDate', { field: 'errorLog', showWhen: { field: 'status', equals: 'Failed' } }] },
        ],
        hidden: ['path', 'creationDate'],
      };
    }, '.lt-table tbody tr');
    check('rows per page', (await page.locator('.lt-psize__value').innerText()) === '5');
    await page.getByRole('button', { name: 'New Import Job' }).click();
    const dialog = page.getByRole('dialog');
    const ended = dialog.getByRole('heading', { name: 'How it ended' });
    check('a section waits for its answer, a field for something typed', await ended.count() === 0 && await dialog.getByLabel('Content type').count() === 0);
    await dialog.getByLabel('URL').fill('https://example.com/import.json');
    await dialog.getByLabel('Content type').waitFor();
    await dialog.getByRole('radio', { name: /^Failed/ }).check();
    await ended.waitFor();
    check('options as cards, each with its hint', (await dialog.getByRole('radiogroup', { name: 'Status' }).innerText()).includes('Nothing left to do.'));
    const log = dialog.getByRole('textbox', { name: 'What went wrong' });
    check('a text as a text area with another name', await log.evaluate((e) => e.tagName) === 'TEXTAREA' && await dialog.getByText('Copied from the log.').count() === 1);
    await shot(page, 'conditions');
    await dialog.getByRole('button', { name: 'Create import job' }).click();
    await dialog.getByText('Say what went wrong.').waitFor();
    check('what is on screen is required', true);
    await dialog.getByRole('radio', { name: /^Done/ }).check();
    check('…what is not, is not', await log.count() === 0 && await dialog.getByText('Say what went wrong.').count() === 0);
    const [post] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST'), dialog.getByRole('button', { name: 'Create import job' }).click()]);
    const { status, completionDate, errorLog } = post.postDataJSON();
    check('sent: the value behind the name, today, and nothing hidden', status === 'Succeeded' && Math.abs(Date.now() - Date.parse(completionDate)) < 2 * 864e5 && errorLog === undefined, post.postData());
    await page.close();
  });

  await section('a record on one page', async () => {
    const collections = ['relatedParty', 'category'];
    const page = await arranged('/product-catalog', (pages) => {
      delete pages.productCatalog.list.view;
      pages.productCatalog.detail = { rows: [
        [{ blocks: [{ block: 'text', title: 'Note', text: 'First line.\n\nSecond paragraph.' }] }],
        [{ span: 6, blocks: [{ block: 'collection', source: collections[0] }] }, { span: 6, blocks: [{ block: 'collection', source: collections[1] }, { block: 'text', text: 'Never', showWhen: { field: 'name', equals: 'Nobody' } }] }],
      ] };
    }, '.lt-table tbody tr');
    await page.getByRole('cell', { name: 'Consumer catalog', exact: true }).click();
    await page.getByRole('heading', { level: 2, name: 'Note' }).waitFor();
    check('everything in place, so no tabs', await page.getByRole('tab').count() === 0 && await page.locator('.dt-card').count() === 3, await page.locator('.dt-card').count());
    check('a text in paragraphs', await page.locator('.fl-text p').count() === 2);
    const [left, right] = await page.locator('.fl-row').nth(1).locator('.fl-col').evaluateAll((all) => all.map((c) => Math.round(c.getBoundingClientRect().width)));
    check('two equal columns', left === right && left > 400, `${left} ${right}`);
    const searches = await page.locator('.fl-row').nth(1).locator('.fl-col').evaluateAll((all) => all.map((c) => c.querySelectorAll('input').length));
    check('with nothing in it there is nothing to search', searches.join() === '0,1', searches.join());
    await page.close();
  });

  await section('a component of your own', async () => {
    const page = await arranged('/', (pages) => {
      pages.home.rows = [[{ blocks: [{ block: 'text', text: 'Before' }, { block: 'custom', component: 'Hello', title: 'Mine', props: { to: 'you' } }, { block: 'breakdown', page: 'productOffering', by: 'lifecycleStatus', values: ['Rejected', 'Active'] }] }]];
      pages.productOffering.detail.rows[0][0].blocks = [{ block: 'custom', component: 'Hello', props: { to: 'the record' } }];
    }, 'vite-error-overlay');
    check('one that is not there stops the app, with its name', await page.getByText('there is no src/custom/Hello.tsx').count() > 0);
    fs.mkdirSync(CUSTOM, { recursive: true });
    fs.writeFileSync(HELLO, `import type { CustomProps } from '../layout/custom';\n\nexport default function Hello({ to, record }: CustomProps) {\n  if (record?.name === 'Business Firewall') throw new Error('broken');\n  return <p className="mine">Hello {String(to)} {record?.name}</p>;\n}\n`);
    await page.locator('.mine').waitFor({ timeout: 15000 });
    check('it appears as soon as its file does, with its props', (await page.locator('.mine').innerText()).trim() === 'Hello you' && await page.getByRole('heading', { name: 'Mine' }).count() === 1);
    const bars = page.locator('.hm-bar');
    await bars.first().waitFor();
    const lines = (await bars.allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    check('values in the order that was asked for, the others together', /^Rejected 0,Active \d+,Other \d+$/.test(lines.join()), lines.join());
    logs.length = 0; // the overlay before the file was there
    await page.goto(`${BASE}/product-offering`);
    await openRecord(page);
    await page.locator('.mine').waitFor();
    check('on a record it gets the record', (await page.locator('.mine').innerText()).trim() === 'Hello the record Family Bundle');
    await page.getByRole('button', { name: 'Back to list' }).click();
    await page.getByRole('cell', { name: 'Business Firewall', exact: true }).click();
    await page.getByText('This part of the page could not be shown.').waitFor();
    check('when it breaks, the rest of the page stays', await page.getByRole('heading', { name: 'Product offering prices' }).count() === 1);
    logs.length = 0; // that was its error
    await page.close();
  });
} finally {
  fs.writeFileSync(LAYOUT, original);
  fs.rmSync(HELLO, { force: true });
  if (!hadCustom && fs.existsSync(CUSTOM)) fs.rmdirSync(CUSTOM);
  await browser.close();
}
check('console clean', logs.length === 0, [...new Set(logs)].join(' | '));
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
