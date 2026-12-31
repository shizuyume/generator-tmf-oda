// layout.mjs — the layout file of a portal (neudela-layout/v2): what an app of its own has (src/layout.mjs), with
// the blocks only a portal has (template/parts/portal/tools/portalBlocks.mjs) and pages of every component.
import yaml from 'js-yaml';
import { checkLayout } from '../../template/files/tools/checkLayout.mjs';
import { BLOCKS } from '../../template/files/tools/layoutRegistry.mjs';
import { layoutSchema } from '../../template/files/tools/layoutSchema.mjs';
import { PORTAL_BLOCKS } from '../../template/parts/portal/tools/portalBlocks.mjs';
import { layoutNames } from '../layout.mjs';

export const PORTAL_LAYOUT_VERSION = 'neudela-layout/v2';
const APP_LAYOUT_VERSION = 'neudela-layout/v1';

/** Runs `act` with the blocks of a portal; afterwards the registry is what every other app has. */
function withPortalBlocks(act) {
  const before = { ...BLOCKS };
  Object.assign(BLOCKS, PORTAL_BLOCKS);
  try {
    return act();
  } finally {
    for (const key of Object.keys(PORTAL_BLOCKS)) {
      if (key in before) BLOCKS[key] = before[key];
      else delete BLOCKS[key];
    }
  }
}

/** The names a layout of this portal may use; `merged` = the portal as one app (merge.mjs). */
export function portalNames(spec, merged) {
  const names = layoutNames(merged);
  for (const { page, path } of spec.app.navigation) names.menu[page] = path;
  for (const [id, { records = {} }] of Object.entries(spec.app.components)) {
    for (const [name, { config }] of Object.entries(spec.app.components[id].pages ?? {})) {
      if (records[name]?.shape) continue;
      // of a domain definition: what a record belongs to has its name in the list, and records can be counted by it
      const said = { ...config.list.rowFrom, ...Object.fromEntries((config.list.optionalColumns ?? []).map((c) => [c.key, c.from])) };
      const relations = Object.keys(said).filter((key) => said[key]?.pick?.[0] === `${key}.name`);
      const own = names.pages[`${id}.${name}`];
      own.attributes = [...new Set([...own.attributes, ...relations])];
    }
    for (const [name, { shape }] of Object.entries(records)) {
      if (!shape) continue; // only how a new one is made
      const own = names.pages[`${id}.${name}`];
      const inside = (attributes, prefix = '') => Object.entries(attributes).flatMap(([key, a]) => (a.kind === 'list' && !prefix ? inside(a.of, `${key}.`) : [[`${prefix}${key}`, a]]));
      const all = inside(shape);
      // what records can be counted by: a relation too, and what is in their lists
      own.attributes = [...new Set([...own.attributes, ...all.filter(([, a]) => a.kind === 'reference').map(([key]) => key)])];
      const { config } = spec.app.components[id].pages[name];
      const counted = new Set([...(config.form?.fields ?? []).filter((f) => f.kind === 'number').map((f) => f.name), ...all.filter(([, a]) => a.kind === 'money' || a.kind === 'quantity').map(([key]) => key), ...listNumbers(config, shape)]);
      if (counted.size) own.amounts = [...counted].filter((key) => all.some(([k]) => k === key));
    }
  }
  return names;
}
/** The numbers in the lists of a record, from its tables. */
const listNumbers = (config, shape) => Object.entries(shape).filter(([, a]) => a.kind === 'list').flatMap(([list, a]) => Object.entries(a.of).filter(([key, x]) => x.kind === 'quantity' || x.kind === 'money' || /quantity|amount|count|total/i.test(key)).map(([key]) => `${list}.${key}`));

export const portalLayoutSchema = (names) => withPortalBlocks(() => {
  const { title: _title, properties, ...schema } = layoutSchema(names);
  return { $schema: schema.$schema, title: PORTAL_LAYOUT_VERSION, ...schema, properties: { ...properties, apiVersion: { const: PORTAL_LAYOUT_VERSION } } };
});

/** Problems of a layout text against the names of a portal; [] when it is fine. */
export function checkPortalLayout(text, names) {
  let layout;
  try {
    layout = yaml.load(text, { schema: yaml.CORE_SCHEMA });
  } catch (err) {
    return [`not valid YAML: ${err.message}`];
  }
  if (layout?.apiVersion !== PORTAL_LAYOUT_VERSION) return [`apiVersion: a portal has ${PORTAL_LAYOUT_VERSION}`];
  return withPortalBlocks(() => checkLayout({ ...layout, apiVersion: APP_LAYOUT_VERSION }, names));
}
