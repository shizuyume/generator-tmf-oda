#!/usr/bin/env node
/**
 * E2E of `theme` in spec/layout.yaml on a generated TMF620 app with specs/fe-neudela/tmf620.layout.yaml
 * (vite --mode mock). It gives the running app one theme after another and restores the file at the end:
 *
 *   node fe-neudela/tools/neudela-theme-e2e.mjs <base url> <app dir> [--shots <dir>] [--only <name>]
 *
 * For every preset, and for main colours that are hard to write on, in light and dark: all text on the
 * Overview, a list, a form with errors, a dialog with its pickers, a scale, a list of choices and a
 * record is measured as it is on screen, against what is behind it (WCAG AA: 4.5, large text 3). Then
 * corners, density, font, the look of components, single tokens, what a mistake in the YAML says, and
 * the app as it is built.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import yaml from 'js-yaml';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const [BASE, APP] = args;
if (!BASE || !APP) {
  console.error('usage: neudela-theme-e2e.mjs <base url> <app dir> [--shots <dir>] [--only <name>]');
  process.exit(2);
}
const SHOTS = option('--shots');
const ONLY = option('--only');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LAYOUT = path.join(APP, 'spec', 'layout.yaml');
const original = fs.readFileSync(LAYOUT, 'utf8');
const { pages, ...layout } = yaml.load(original, { schema: yaml.CORE_SCHEMA });
// controls the layout of this app has no use for
pages.productCatalog.form = { controls: { categoryItems: { control: 'multi-select' } } };
pages.productOfferingPrice.form = { controls: { recurringChargePeriodLength: { control: 'rating' } }, rules: { recurringChargePeriodLength: { min: 1, max: 5 } } };

const results = [];
const check = (label, ok, info = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ` — ${String(info).slice(0, 1200)}`}`);
};
const section = async (name, run) => {
  if (ONLY && !name.includes(ONLY)) return;
  try {
    await run();
  } catch (e) {
    check(name, false, e.message.split('\n').slice(0, 3).join(' '));
  }
};

const browser = await chromium.launch();
const faults = [];
async function open(dark = false, { width = 1440, height = 900, ...device } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...device });
  await context.addInitScript((mode) => localStorage.setItem('product-catalog-portal:theme', mode), dark ? 'dark' : 'light');
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => faults.push(e.message));
  return page;
}

/** A page that reloads by itself, for a new theme, breaks off a navigation under way. */
const visit = (page, route) => page.goto(`${BASE}${route}`).catch(() => page.goto(`${BASE}${route}`));

let turn = 0;
/** Gives the app a theme. A token nothing uses tells when a page has it. */
function wear(theme) {
  turn += 1;
  const marker = `0 0 0 ${turn}px #000`;
  const tokens = { ...theme.tokens, light: { ...theme.tokens?.light, '--shadow-xl': marker } };
  fs.writeFileSync(LAYOUT, yaml.dump({ ...layout, pages, theme: { ...theme, tokens } }));
  return async (page, route = '/') => {
    for (const end = Date.now() + 15000; Date.now() < end;) {
      // the page may just be reloading by itself
      const there = await page.goto(`${BASE}${route}`).then(() => page.locator('.lab-topbar').waitFor()).then(() => true, () => false);
      if (there && (await token(page, '--shadow-xl').catch(() => '')) === marker) return;
      await page.waitForTimeout(300);
    }
    throw new Error('the app did not take the theme over');
  };
}
const token = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const style = (locator, property) => locator.first().evaluate((e, p) => getComputedStyle(e)[p], property);
/** #2563eb → rgb(37, 99, 235), as a browser tells it. */
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: 'disabled' }); };

/** Text on screen that has too little contrast with what is behind it. */
const faint = (page) => page.evaluate(() => {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const colour = (css) => {
    if (!known.has(css)) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      known.set(css, [r, g, b, a / 255]);
    }
    return known.get(css);
  };
  const over = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a));
  const luminance = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = (e) => {
    const layers = [];
    for (let at = e; at; at = at.parentElement) {
      const c = colour(getComputedStyle(at).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255]);
  };
  const out = new Map();
  const judge = (e, css, text) => {
    const s = getComputedStyle(e);
    let opacity = 1;
    for (let at = e; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
    const ground = behind(e);
    const [r, g, b, a] = colour(css);
    const [x, y] = [luminance(over([r, g, b, a * opacity], ground)), luminance(ground)].sort((p, q) => q - p);
    const ratio = (x + 0.05) / (y + 0.05);
    const size = parseFloat(s.fontSize);
    const least = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < least - 0.05) out.set(`${e.className || e.tagName}`, `"${text.trim().slice(0, 30)}" .${String(e.className).split(' ').join('.')} ${ratio.toFixed(2)} (${css} on ${ground.map(Math.round)})`);
  };
  for (const e of document.querySelectorAll('body *')) {
    // what is disabled does not count
    if (e.closest('svg, :disabled, [aria-disabled=true], .is-disabled, .dt-sr-only') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const text = [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join('');
    if (text.trim()) judge(e, getComputedStyle(e).color, text);
    if (e.placeholder && !e.value) judge(e, getComputedStyle(e, '::placeholder').color, e.placeholder);
  }
  return [...out.values()];
});

/** The screens with the most kinds of text; returns what is too faint on each. */
async function measure(page, arrive, name) {
  const found = [];
  const look = async (what) => {
    await page.waitForTimeout(200); // colours fade in
    found.push(...(await faint(page)).map((f) => `${what}: ${f}`));
    await shot(page, `${name}-${what}`);
  };
  await arrive(page);
  await page.locator('.hm-record').first().waitFor();
  await page.locator('.hm-bar').first().waitFor();
  await look('overview');

  await visit(page, '/product-offering');
  await page.locator('tbody tr').nth(1).waitFor();
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.locator('tbody tr').nth(1).hover();
  await look('list');

  await visit(page, '/category');
  await page.getByRole('button', { name: 'New Category' }).click();
  await page.getByRole('button', { name: 'Create category' }).click();
  await page.getByText('needs attention').waitFor();
  await page.getByRole('button', { name: 'Add product offering' }).click();
  await look('form');
  await page.locator('.neuron-datepicker-trigger-btn').first().click();
  await page.locator('.neuron-datepicker-day').first().waitFor();
  await page.locator('.neuron-datepicker-day:not(:disabled)').nth(15).hover();
  await look('dates');

  await visit(page, '/product-catalog');
  await page.getByRole('button', { name: 'New Product Catalog' }).click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: /^Create/ }).hover();
  await look('dialog');
  await page.getByRole('combobox', { name: 'Categories' }).click();
  await page.getByRole('option').first().click(); // the list stays open for the next one
  await page.locator('.fm-chosen__item').waitFor();
  await look('choices');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click(); // the app does not let go of it otherwise

  await visit(page, '/product-offering-price/new');
  await page.getByRole('radio', { name: '3', exact: true }).click();
  await page.getByRole('radio', { name: '4', exact: true }).hover();
  await look('scale');

  await visit(page, '/product-offering');
  await page.locator('tbody tr').nth(1).locator('.lt-action').click();
  await page.getByRole('menuitem', { name: 'Delete' }).hover();
  await look('menu');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').waitFor();
  await look('delete');

  await visit(page, '/product-offering');
  await page.getByRole('cell', { name: 'Family Bundle', exact: true }).click();
  await page.locator('.dt-kv').first().waitFor();
  await look('record');
  return found;
}

/** Rules that still write neudela's orange, or a shade of it, themselves. */
const orange = (page) => page.evaluate(() => {
  const found = [];
  const walk = (rules) => {
    for (const r of rules) {
      if (r.cssRules) walk(r.cssRules);
      for (const p of r.style ?? []) if (!p.startsWith('--') && /223, 126, 48|195, 87, 28|#df7e30|#c3571c/i.test(r.style.getPropertyValue(p))) found.push(`${r.selectorText} { ${p} }`);
    }
  };
  for (const sheet of document.styleSheets) if (!sheet.href?.includes('googleapis')) walk(sheet.cssRules);
  return found;
});

const COLOURS = {
  ocean: { preset: 'ocean' },
  forest: { preset: 'forest' },
  mono: { preset: 'mono' },
  yellow: { primary: '#facc15', neutral: 'brand', components: { topbar: { tone: 'brand' }, sidebar: { tone: 'dark' } } },
  blue: { primary: '#3b82f6', components: { topbar: { tone: 'dark' }, sidebar: { tone: 'brand' } } },
};

try {
  for (const [name, theme] of Object.entries(COLOURS)) {
    await section(`colours of ${name}`, async () => {
      const arrive = wear(theme);
      const [light, dark] = await Promise.all([open(), open(true)]);
      const [inLight, inDark] = await Promise.all([measure(light, arrive, name), measure(dark, arrive, `${name}-dark`)]);
      check(`${name}: all text can be read`, inLight.length === 0, inLight.join('\n        '));
      check(`${name}, dark: all text can be read`, inDark.length === 0, inDark.join('\n        '));
      await Promise.all([light.context().close(), dark.context().close()]);
    });
  }

  await section('one main colour', async () => {
    const page = await open();
    await wear({})(page, '/product-offering');
    const icon = page.locator('link[rel=icon]');
    check('without a colour neudela keeps its own', (await orange(page)).length > 50 && (await icon.getAttribute('href')) === '/favicon.svg');
    const create = page.getByRole('button', { name: 'New Product Offering' });
    // no goto: a page that is open takes a new theme over by itself
    wear({ primary: '#2563eb' });
    await page.waitForFunction((colour) => [...document.querySelectorAll('.neuron-btn--primary')].some((b) => getComputedStyle(b).backgroundColor === colour), rgb('#2563eb'));
    check('an open page changes with the YAML, and a button has exactly that colour', (await style(create, 'color')) === rgb('#ffffff'));
    check('no orange is left', (await orange(page)).length === 0, (await orange(page)).join());
    check('the icon of the tab has it too', decodeURIComponent(await icon.getAttribute('href')).includes('#2563eb'));
    await page.locator('.lt-toolbar .neuron-input').focus();
    await page.waitForTimeout(300); // it fades in
    check('so has a field that is typed in', (await style(page.locator('.neuron-input:focus'), 'borderTopColor')) === rgb(await token(page, '--brand-600')));
    await page.context().close();
  });

  await section('components', async () => {
    const page = await open();
    await wear({ radius: 'none', components: { button: { radius: 'full' }, field: { radius: 'sm' }, card: { radius: 'lg', shadow: 'none', border: false }, badge: { radius: 'md' }, table: { striped: true, lines: 'grid' } } })(page, '/product-offering');
    const rows = page.locator('.lt-table tbody tr');
    await rows.nth(2).waitFor();
    const corner = (selector) => style(page.locator(selector), 'borderTopLeftRadius');
    const corners = await Promise.all(['.neuron-btn--primary', '.neuron-input', '.lt', '.lt .neuron-badge', '.lab-nav-item'].map(corner));
    check('corners per kind of component, the others as `radius` says', corners.join() === '9999px,4px,12px,8px,0px', corners.join());
    check('a card without shadow and line', (await style(page.locator('.lt'), 'boxShadow')) === 'none' && (await style(page.locator('.lt'), 'borderTopColor')) === 'rgba(0, 0, 0, 0)');
    const ground = (n) => style(rows.nth(n).locator('td').nth(1), 'backgroundColor');
    const [first, second, third] = [await ground(0), await ground(1), await ground(2)];
    check('every other row has another ground', first === third && first !== second, [first, second, third].join());
    await rows.nth(1).hover();
    await page.waitForTimeout(300);
    check('…and still shows where the pointer is', (await ground(1)) !== second && (await ground(1)) !== first);
    check('lines between columns', (await style(rows.nth(0).locator('td').nth(1), 'borderRightWidth')) === '1px');
    await shot(page, 'components');
    await page.context().close();
  });

  await section('density', async () => {
    const seen = {};
    for (const density of ['compact', 'normal', 'roomy']) {
      const arrive = wear({ density });
      const [page, phone] = await Promise.all([open(), open(false, { width: 390, height: 844, isMobile: true, hasTouch: true })]);
      await Promise.all([arrive(page, '/product-offering'), arrive(phone, '/category')]);
      await Promise.all([page.getByRole('cell', { name: 'Family Bundle', exact: true }).waitFor(), phone.getByRole('button', { name: 'New Category' }).click()]);
      await phone.locator('.fl-page').waitFor();
      const height = async (locator) => Math.round((await locator.first().boundingBox()).height);
      seen[density] = [await height(page.locator('.lt-table tbody tr')), await height(page.locator('.neuron-input')), await height(phone.locator('.fl-page .neuron-input')), await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)];
      await shot(page, `density-${density}`);
      await shot(phone, `density-${density}-phone`);
      await Promise.all([page.context().close(), phone.context().close()]);
    }
    const [compact, normal, roomy] = Object.values(seen);
    check('rows and fields are lower or higher', compact[0] < normal[0] && normal[0] < roomy[0] && [compact, normal, roomy].map((s) => s[1]).join() === '32,35,42', JSON.stringify(seen));
    check('a finger never has less room than before', [compact, roomy].every((s) => s[2] >= normal[2]), JSON.stringify(seen));
    check('nothing sticks out on a phone', [compact, normal, roomy].every((s) => s[3] <= 0), JSON.stringify(seen));
  });

  await section('font', async () => {
    const page = await open();
    const loaded = () => page.locator('link[rel=stylesheet]').evaluateAll((all) => all.map((l) => l.getAttribute('href')).join(' '));
    const family = () => style(page.locator('body'), 'fontFamily');
    await wear({ font: 'Plus Jakarta Sans' })(page);
    check('another font is loaded and used', (await loaded()).includes('family=Plus+Jakarta+Sans:wght@400;500;600;700') && (await family()).startsWith('"Plus Jakarta Sans"'), await family());
    await wear({ font: 'system' })(page);
    check('the font of the device loads nothing', !/Inter|Jakarta/.test(await loaded()) && (await family()).startsWith('system-ui'), await loaded());
    await wear({ font: { name: 'Acme Sans', stylesheet: '/acme/fonts.css' } })(page);
    check('a font of your own', (await loaded()).includes('/acme/fonts.css') && (await family()).startsWith('"Acme Sans"'), await loaded());
    await page.context().close();
  });

  await section('tokens and mistakes', async () => {
    const [page, night] = await Promise.all([open(), open(true)]);
    const arrive = wear({ tokens: { light: { '--color-bg-canvas': '#eef2ff' }, dark: { '--color-bg-canvas': '#020617' } } });
    await Promise.all([arrive(page), arrive(night)]);
    check('a single token, for light and for dark', (await style(page.locator('body'), 'backgroundColor')) === rgb('#eef2ff') && (await style(night.locator('body'), 'backgroundColor')) === rgb('#020617'));
    wear({ primary: '#fffdf5', tokens: { dark: { '--color-canvas': '#000' } } });
    const overlay = page.locator('vite-error-overlay .message-body');
    await visit(page, '/');
    await overlay.waitFor();
    const said = await overlay.innerText();
    check('a mistake says what is wrong', said.includes('#fffdf5 is almost white') && said.includes('neudela has no token "--color-canvas"'), said);
    await Promise.all([page.context().close(), night.context().close()]);
    faults.length = 0;
  });

  await section('the built app', async () => {
    wear({ preset: 'forest', density: 'compact', radius: 'none', components: { button: { radius: 'lg' } } });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'neudela-theme-'));
    const vite = (...argv) => spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), ...argv, '--outDir', out], { cwd: APP, stdio: 'ignore', windowsHide: true });
    const port = await new Promise((resolve) => { const s = net.createServer().listen(0, () => { const { port: free } = s.address(); s.close(() => resolve(free)); }); });
    let preview;
    try {
      const code = await new Promise((resolve) => { vite('build', '--emptyOutDir').on('exit', resolve); });
      check('it builds', code === 0 && fs.existsSync(path.join(out, 'index.html')), `exit ${code}`);
      preview = vite('preview', '--port', String(port), '--strictPort');
      const page = await open();
      await page.route('**/tmf-api/**', (route) => route.fulfill({ json: [], headers: { 'X-Total-Count': '0' } }));
      for (const end = Date.now() + 20000; Date.now() < end && !await page.goto(`http://localhost:${port}/product-offering`).then(() => true, () => false);) await page.waitForTimeout(200);
      const create = page.getByRole('button', { name: 'New Product Offering' }).first();
      await create.waitFor();
      const seen = [await style(create, 'backgroundColor'), await style(create, 'height'), await style(create, 'borderTopLeftRadius'), await style(page.locator('.lt-toolbar .neuron-input'), 'height'), await style(page.locator('.lab-sidebar'), 'backgroundColor') !== 'rgb(255, 255, 255)'];
      check('…and looks the same, whatever order its stylesheets come in', seen.join(' ') === `${rgb('#2c7a4b')} 36px 12px 32px true`, seen.join(' '));
      check('…without orange', (await orange(page)).length === 0, (await orange(page)).join());
      await shot(page, 'built');
      await page.context().close();
    } finally {
      preview?.kill();
      fs.rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
} finally {
  fs.writeFileSync(LAYOUT, original);
  await browser.close();
}
check('no errors in the page', faults.length === 0, faults.join(' | '));
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
