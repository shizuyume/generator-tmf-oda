import { Ajv2020 } from 'ajv/dist/2020.js';

// Used by the app (tools/layoutYaml.ts) and by the generator, so both accept the same layouts.

/**
 * Problems of a layout: first its JSON Schema, then every name it uses against the app
 * (spec/layout.names.json).
 */
export function checkLayout(layout, names, schema) {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  if (!validate(layout)) return validate.errors.map((e) => `${e.instancePath || '/'}: ${e.message}`);

  const errors = [];
  const known = (all, used, where) => {
    for (const n of used) if (!all.includes(n)) errors.push(`${where}: "${n}" does not exist (known: ${all.join(', ')})`);
  };
  const once = (used, where) => {
    for (const n of new Set(used.filter((x, i) => used.indexOf(x) !== i))) errors.push(`${where}: "${n}" is placed more than once`);
  };
  const keys = (list) => list.map((x) => x.key);

  const menu = (layout.shell?.menu ?? []).flatMap((g) => g.pages);
  known(Object.keys(names.menu), menu, 'shell.menu');
  once(menu, 'shell.menu');

  for (const [key, page] of Object.entries(layout.pages ?? {})) {
    const own = names.pages[key];
    if (!own) {
      errors.push(`pages: "${key}" is not a resource page (known: ${Object.keys(names.pages).join(', ')})`);
      continue;
    }
    if (page.statusField) known(own.attributes, [page.statusField], `${key}.statusField`);
    if (page.list?.columns) {
      known(Object.keys(own.columns), page.list.columns, `${key}.list.columns`);
      const flexible = page.list.columns.filter((c) => own.columns[c] === false).length;
      if (flexible !== 1) {
        const options = Object.keys(own.columns).filter((c) => !own.columns[c]).join(', ');
        errors.push(`${key}.list.columns: keep exactly one column without a fixed width (${options}), found ${flexible}`);
      }
    }
    if (page.list?.filters) known(own.filters, page.list.filters, `${key}.list.filters`);

    if (page.form && !own.fields) errors.push(`${key}.form: the resource has no create form`);
    else if (page.form) {
      const fields = Object.keys(own.fields);
      const hidden = page.form.hidden ?? [];
      const placed = page.form.sections.flatMap((s) => s.fields.map((f) => f.field ?? f));
      known(fields, [...placed, ...hidden], `${key}.form`);
      once([...placed, ...hidden], `${key}.form`);
      once(keys(page.form.sections), `${key}.form.sections`);
      for (const f of hidden) if (own.fields[f]) errors.push(`${key}.form.hidden: "${f}" is required`);
      const left = fields.filter((n) => !placed.includes(n) && !hidden.includes(n));
      if (left.length && (page.form.unplaced ?? layout.defaults?.form?.unplaced) === 'error') errors.push(`${key}.form: not placed: ${left.join(', ')}`);
      if (left.length && page.form.sections.some((s) => s.key === 'other')) errors.push(`${key}.form.sections: "other" is taken by the fields no section places: ${left.join(', ')}`);
    }

    for (const [area, blocks] of Object.entries(page.detail?.areas ?? {})) {
      for (const b of blocks) {
        const where = `${key}.detail.areas.${area}.${b.block}`;
        if (b.block === 'stats' && b.items) known(own.stats, b.items, where);
        if (b.block === 'key-value') known(own.details, b.items, where);
        if (b.block === 'entity-rows') known(own.collections, [b.source], where);
      }
    }
    const tabs = page.detail?.tabs ?? [];
    const shown = tabs.flatMap((t) => t.show);
    known(own.collections, shown, `${key}.detail.tabs`);
    once(shown, `${key}.detail.tabs`);
    // a tab may be named after a collection it shows, not after one that keeps a tab of its own
    once(['overview', ...keys(tabs), ...own.collections.filter((c) => !shown.includes(c))], `${key}.detail.tabs`);
  }
  return errors;
}
