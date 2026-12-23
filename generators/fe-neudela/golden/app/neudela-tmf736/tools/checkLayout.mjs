import { Ajv2020 } from 'ajv/dist/2020.js';

// Used by the app (tools/layoutYaml.ts) and by the generator, so both accept the same layouts.

/** The rules each kind of field can have (`pages.<page>.form.rules`). */
export const FIELD_RULES = {
  text: ['required', 'minLength', 'maxLength', 'pattern', 'message', 'unique'],
  url: ['required', 'minLength', 'maxLength', 'unique'],
  textarea: ['required', 'minLength', 'maxLength', 'pattern', 'message'],
  number: ['required', 'min', 'max', 'notBefore'],
  date: ['required', 'min', 'max', 'notBefore'],
  enum: ['required'],
  json: ['required'],
  boolean: [],
  ref: ['required'],
  group: ['required', 'order'],
  list: ['required', 'min', 'max', 'uniqueBy'],
};

/** Problems of the rules of one page; `inputs` = the kind of every field by path, `limits` = the most characters the API stores. */
function checkRules(rules, { inputs, limits = {}, fields }, where) {
  const errors = [];
  for (const [path, rule] of Object.entries(rules)) {
    const at = `${where}."${path}"`;
    const kind = inputs[path];
    if (!kind) {
      errors.push(`${at}: there is no such field (see inputs in spec/layout.names.json)`);
      continue;
    }
    const say = (message) => errors.push(`${at}: ${message}`);
    for (const name of Object.keys(rule).filter((n) => !FIELD_RULES[kind].includes(n))) {
      say(`${name} is no rule for a ${kind} field (${FIELD_RULES[kind].join(', ') || 'it has none'})`);
    }
    // the path of something next to this field, or inside it
    const beside = (name) => [...path.split('.').slice(0, -1), name].join('.');
    const sameKind = (a, b) => inputs[a] === inputs[b] && ['date', 'number'].includes(inputs[a]);

    if (rule.unique && !(path in fields)) say('unique only works for a field of the record itself, not inside an object or a list');
    if (rule.maxLength > limits[path]) say(`maxLength ${rule.maxLength}: the service stores ${limits[path]} characters at most`);
    if (rule.minLength > (rule.maxLength ?? limits[path])) say('minLength is more than what fits');
    if (rule.pattern) {
      try {
        RegExp(rule.pattern, 'u');
      } catch (err) {
        say(`pattern: ${err.message}`);
      }
    }
    for (const limit of ['min', 'max'].filter((n) => FIELD_RULES[kind].includes(n) && rule[n] !== undefined)) {
      const value = rule[limit];
      if ((typeof value === 'string') !== (kind === 'date')) say(`${limit}: ${kind === 'date' ? 'a day, 2026-01-31 or today' : 'a number'} is needed`);
      else if (kind === 'list' && !(Number.isInteger(value) && value >= 1)) say(`${limit}: a list has 1 entry or more`);
    }
    if (typeof rule.min === typeof rule.max && rule.min > rule.max && rule.min !== 'today') say('min is more than max');
    if (typeof rule.notBefore === 'string') {
      const other = beside(rule.notBefore);
      if (!inputs[other]) say(`notBefore: "${rule.notBefore}" is not next to it`);
      else if (other === path || !sameKind(path, other)) say(`notBefore: "${rule.notBefore}" is not another ${kind} field`);
    }
    if (Array.isArray(rule.order)) {
      const own = rule.order.map((n) => `${path}.${n}`);
      for (const [i, p] of own.entries()) if (!inputs[p]) say(`order: "${rule.order[i]}" is not one of its fields`);
      if (own.every((p) => inputs[p]) && !own.every((p) => sameKind(p, own[0]))) say('order: only dates, or only numbers, can be compared');
    }
    for (const p of rule.uniqueBy || []) {
      const field = p.replace(/\.id$/, '');
      if (!inputs[`${path}.${field}`]) say(`uniqueBy: "${p}" is not a field of its entries`);
      else if ((inputs[`${path}.${field}`] === 'ref') !== (field !== p)) say(`uniqueBy: ${field === p ? `a relation is told apart by its id: "${p}.id"` : `"${field}" has no id`}`);
    }
  }
  return errors;
}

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
      known(own.columns, page.list.columns, `${key}.list.columns`);
    }
    if (page.list?.filters) known(own.filters, page.list.filters, `${key}.list.filters`);

    if (page.form && !own.fields) errors.push(`${key}.form: the resource has no create form`);
    else if (page.form) {
      const { sections, hidden = [], rules = {} } = page.form;
      errors.push(...checkRules(rules, own, `${key}.form.rules`));
      const fields = Object.keys(own.fields);
      const placed = (sections ?? []).flatMap((s) => s.fields.map((f) => f.field ?? f));
      known(fields, [...placed, ...hidden], `${key}.form`);
      once([...placed, ...hidden], `${key}.form`);
      for (const f of hidden) if (own.fields[f] || rules[f]?.required) errors.push(`${key}.form.hidden: "${f}" is required`);
      if (sections) {
        once(keys(sections), `${key}.form.sections`);
        const left = fields.filter((n) => !placed.includes(n) && !hidden.includes(n));
        if (left.length && (page.form.unplaced ?? layout.defaults?.form?.unplaced) === 'error') errors.push(`${key}.form: not placed: ${left.join(', ')}`);
        if (left.length && sections.some((s) => s.key === 'other')) errors.push(`${key}.form.sections: "other" is taken by the fields no section places: ${left.join(', ')}`);
      }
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
