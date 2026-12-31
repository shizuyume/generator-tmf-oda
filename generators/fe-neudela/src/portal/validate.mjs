// validate.mjs — is a neudela-fe/v2 document right? Its shape (schema/neudela-fe.v2.schema.json), then every page
// with the rules of a neudela-fe/v1 app, over the portal as the one app it is, and last what only a portal has.
// A problem is told at its place in the document itself: `components.order.pages.productOrder.config.list…`.
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { ICONS, V1_SCHEMA, validateSpec } from '../validate.mjs';
import { mergedApp } from './merge.mjs';
import { SCREENS, keyOf, slugOf } from './names.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'schema', 'neudela-fe.v2.schema.json'), 'utf8'));

/** The pages of a portal show amounts too: in the words of its shapes, money, a quantity, a period. */
const PAGE_SCHEMA = { ...V1_SCHEMA, $id: 'neudela-fe/v2/pages', $defs: { ...V1_SCHEMA.$defs, expr: { ...V1_SCHEMA.$defs.expr, anyOf: [...V1_SCHEMA.$defs.expr.anyOf, ...['money', 'amount', 'span'].map((k) => ({ required: [k] }))] } } };

let validateShape;

/** `app.pages.order.productOrder.config` of the merged app → where that is in the document. */
function placeIn(app, at) {
  const [, block, rest] = /^app\.(\w+)\.?(.*)$/.exec(at) ?? [];
  if (block === 'pages' && !rest.startsWith('home')) return `components.${rest.replace('.', '.pages.')}`;
  if (block === 'lookups') return `components.${rest.replace(/^items\./, '').replace('.', '.lookups.')}`;
  const service = block === 'services' && /^\[(\d+)\](.*)/.exec(rest);
  return service ? `components: a service${service[2]}` : at.replace(/^app\./, '');
}

const walk = (value, at, visit) => {
  visit(value, at);
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${at}[${i}]`, visit));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, `${at}.${k}`, visit);
};

/** @returns {{ ok: boolean, errors: { path: string, message: string }[] }} */
export function validatePortal(spec) {
  validateShape ??= new Ajv2020({ allErrors: true, strict: false }).compile(SCHEMA);
  const errors = [];
  const err = (at, message) => errors.push({ path: at, message });
  if (!validateShape(spec)) {
    for (const e of validateShape.errors.filter((x) => x.keyword !== 'if')) {
      const more = e.params.additionalProperty ?? e.params.allowedValues?.join(' | ') ?? e.params.missingProperty;
      err(e.instancePath.replace(/^\/app\/?/, '').replaceAll('/', '.') || '(root)', `${e.message}${more && !e.message.includes(more) ? ` (${more})` : ''}`);
    }
    return { ok: false, errors };
  }

  const { app } = spec;
  const components = Object.entries(app.components);
  const pageOf = (key) => { const [id, name] = key.split('.'); return app.components[id]?.pages?.[name]; };

  // who signs in where, and what runs by itself
  if (app.identity && !app.components[app.identity.component]?.pages) err('identity.component', `"${app.identity.component}" is not a component with pages`);
  if (app.flow && !app.components[app.flow.component]) err('flow.component', `there is no component "${app.flow.component}"`);

  // the menu: every page once, at the address its folder has
  const seen = new Set();
  for (const [i, n] of app.navigation.entries()) {
    const at = `navigation[${i}]`;
    if (seen.has(n.page)) err(`${at}.page`, `"${n.page}" is there twice`);
    seen.add(n.page);
    if (!ICONS.has(n.icon)) err(`${at}.icon`, `icon "${n.icon}" is not a lucide-react icon`);
    if (n.page.includes('.')) {
      if (!pageOf(n.page)) err(`${at}.page`, `there is no page "${n.page}"`);
      else if (n.path !== `/${slugOf(n.page)}`) err(`${at}.path`, `the address of "${n.page}" is /${slugOf(n.page)}`);
    } else if (n.page !== 'home' && n.path !== SCREENS[n.page]) err(`${at}.path`, `the address of "${n.page}" is ${SCREENS[n.page]}`);
    if (['task', 'run', 'flow'].includes(n.page) && !app.flow) err(`${at}.page`, `"${n.page}" needs the component with the processes (flow)`);
  }
  if (app.navigation[0].page !== 'home' || app.navigation[0].path !== '/') err('navigation[0]', 'the first page is home, at /');
  for (const [id, c] of components) for (const name of Object.keys(c.pages ?? {})) if (!seen.has(`${id}.${name}`)) err('navigation', `"${id}.${name}" has no address`);
  for (const [i, key] of (app.search ?? []).entries()) if (!pageOf(key)) err(`search[${i}]`, `there is no page "${key}"`);

  for (const [id, { api, pages = {}, lookups = {}, records = {}, services = [], remote }] of components) {
    const at = `components.${id}`;
    if (remote && !Object.keys(pages).length) err(`${at}.remote`, 'it has no pages');
    for (const name of Object.keys(remote?.pages ?? {})) if (!pages[name]) err(`${at}.remote.pages.${name}`, 'there is no such page');
    const others = components.filter(([other, c]) => other !== id && (c.api.basePath === api.basePath || c.api.basePath.startsWith(`${api.basePath}/`)));
    for (const [other] of others) err(`${at}.api.basePath`, `requests for "${other}" would come here as well`);
    // a picker leads to pages of the app, wherever they are
    for (const [name, { to }] of Object.entries(lookups)) for (const t of to) if (!pageOf(keyOf(id, t))) err(`${at}.lookups.${name}.to`, `there is no page "${keyOf(id, t)}"`);
    for (const name of Object.keys(records)) if (!pages[name]) err(`${at}.records.${name}`, 'there is no such page');
    for (const [name, page] of Object.entries(pages)) {
      const place = `${at}.pages.${name}`;
      if (!services.some((s) => s.name === page.service)) err(`${place}.service`, `there is no service "${page.service}"`);
      const steps = records[name]?.steps;
      for (const [i, a] of (page.config.actions ?? []).entries()) if (records[name]?.shape && !steps?.[a.name]) err(`${place}.config.actions[${i}].name`, `records.${name}.steps does not say how "${a.name}" is sent`);
      // people never type what a program reads
      walk(page.config, `${place}.config`, (v, p) => {
        if (v?.kind === 'json') err(p, 'nobody fills in JSON: give its parts a name in the capabilities');
        // in a domain definition what refers to a record is a reference; a text such as a tax id is what people know
        if (v?.manualId && records[name]) err(p, 'nobody types an id: it needs a picker');
        if (/^(id|href|uuid)$/.test(v?.path ?? '') && /\.(items|fields)\[\d+\](\.value)?$/.test(p)) err(p, `an id says nothing to people: "${v.path}"`);
      });
    }
  }
  if (errors.length) return { ok: false, errors };

  for (const e of validateSpec(mergedApp(spec), PAGE_SCHEMA).errors) err(placeIn(app, e.path), e.message);
  return { ok: errors.length === 0, errors };
}
