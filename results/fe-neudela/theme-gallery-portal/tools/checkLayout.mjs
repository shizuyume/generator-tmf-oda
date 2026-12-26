import { Ajv2020 } from 'ajv/dist/2020.js';
import { luminance } from './colour.mjs';
import { BLOCKS, CHOICES, FIELDS, TESTS, kindWith } from './layoutRegistry.mjs';
import { layoutSchema } from './layoutSchema.mjs';

// Used by the app (tools/layoutYaml.ts) and by the generator, so both accept the same layouts: first
// the shape of the YAML, then every name in it against the app (spec/layout.names.json).

/** How days and hours are written in `min`, `max` and `default`. */
const CLOCK = {
  date: { form: /^(today|\d{4}-\d{2}-\d{2})$/, wanted: 'a day, 2026-01-31 or today' },
  time: { form: /^(now|([01]\d|2[0-3]):[0-5]\d)$/, wanted: 'an hour, 06:00 or now' },
  datetime: { form: /^(now|(today|\d{4}-\d{2}-\d{2})(T([01]\d|2[0-3]):[0-5]\d)?)$/, wanted: 'a point in time, 2026-01-31T06:00 or todayT17:00, a day, today or now' },
};
/** As a value to start with: the next time it is that late. */
const NEXT = /^nextT([01]\d|2[0-3]):[0-5]\d$/;
const listed = (names) => `known: ${names.join(', ') || 'none'}`;
const inRows = (rows, what) => (rows ?? []).flat().flatMap((column) => column[what] ?? []);

/** What is wrong with the shape, with what would have been right. */
const shapeProblem = ({ instancePath, message, params }) => {
  const more = params.allowedValues ?? params.additionalProperty ?? params.tagValue;
  return `${instancePath || '/'}: ${message}${more === undefined ? '' : ` (${[more].flat().join(', ')})`}`;
};

// ── fields of a form ──

/** Is `value` something this field can hold? What is wrong with it if not. */
function valueProblem(value, kind, options, limit) {
  if (kind === 'datetime' && NEXT.test(value)) return null;
  if (kind === 'boolean') return typeof value === 'boolean' ? null : 'true or false is needed';
  if (kind === 'number') return typeof value === 'number' ? null : 'a number is needed';
  if (kind in CLOCK) return CLOCK[kind].form.test(value) ? null : `${CLOCK[kind].wanted}, is needed`;
  if (options) return options.includes(String(value)) ? null : `"${value}" is not one of its options (${options.join(', ')})`;
  // 1.0 without quotes is the number 1
  if (typeof value !== 'string') return `a text is needed: put "${value}" in quotes`;
  return value.length > limit ? `the service stores ${limit} characters at most` : null;
}

/** The values a field can be given: those of the layout, else those of the API; undefined = any. */
const optionsOf = (path, { options = {} }, controls = {}) => controls[path]?.options?.map((o) => o.value ?? o) ?? options[path];

/** What stands in the way of showing a number as a scale. */
function scaleProblem({ whole, ...limits } = {}, rule = {}) {
  const { min, max } = { ...limits, ...rule };
  if (!whole) return 'rating is for whole numbers';
  if (typeof min !== 'number' || typeof max !== 'number') return 'rating needs a min and a max, in form.rules';
  return max - min > 10 ? 'rating shows 11 steps at most' : null;
}

/** The fields directly inside an object or a list. */
const fieldsIn = (inputs, path) => Object.keys(inputs).filter((p) => p.startsWith(`${path}.`) && !p.slice(path.length + 1).includes('.'));

/** Is an entry of the list one choice and nothing else? */
function isOfChoices(path, inputs, controls) {
  const [only, ...more] = fieldsIn(inputs, path);
  return more.length === 0 && (['ref', 'enum'].includes(inputs[only]) || (inputs[only] === 'text' && !!controls[only]?.options));
}

/** What is wrong with options that are the entries of another list. */
function optionsFromProblem(path, { list, ...attributes }, inputs) {
  if (inputs[list] !== 'list' || list.includes('.')) return `"${list}" is not a list of the form`;
  if (path.startsWith(`${list}.`)) return `"${list}" is the list it is in; another one is needed`;
  const wrong = Object.entries(attributes).find(([, name]) => !['text', 'enum'].includes(inputs[`${list}.${name}`]));
  return wrong ? `${wrong[0]}: "${wrong[1]}" is not a text of its entries (${listed(fieldsIn(inputs, list).map((p) => p.slice(list.length + 1)))})` : null;
}

function checkControls(controls, own, rules, where) {
  const { inputs, limits = {}, options = {}, numbers = {} } = own;
  const errors = [];
  for (const [path, settings] of Object.entries(controls)) {
    const say = (message) => errors.push(`${where}."${path}": ${message}`);
    const kind = inputs[path];
    if (!kind) {
      say('there is no such field (see inputs in spec/layout.names.json)');
      continue;
    }
    const has = FIELDS[kind];
    for (const name of Object.keys(settings).filter((n) => n !== 'control' && !has.settings.includes(n))) say(`${name} is no setting for a ${kind} field (${has.settings.join(', ')})`);
    const looks = settings.options || settings.optionsFrom ? CHOICES : has.controls;
    if (settings.control && !looks.includes(settings.control)) {
      const hint = has.settings.includes('options') && !settings.options && CHOICES.includes(settings.control) ? '; it needs options' : '';
      say(`${settings.control} is no control for a ${kind} field (${looks.join(', ') || 'it has none'})${hint}`);
    } else if (settings.control === 'rating') {
      const problem = scaleProblem(numbers[path], rules[path]);
      if (problem) say(problem);
    } else if (['checkboxes', 'multi-select'].includes(settings.control) && !isOfChoices(path, inputs, controls)) {
      say(`${settings.control} is for a list whose entries are one relation, or one value with options (${listed(fieldsIn(inputs, path))})`);
    }
    if (settings.optionsFrom && has.settings.includes('optionsFrom')) {
      const problem = settings.options ? 'options says already what can be chosen, keep one' : optionsFromProblem(path, settings.optionsFrom, inputs);
      if (problem) say(`optionsFrom: ${problem}`);
    }
    if (settings.options && has.settings.includes('options')) {
      const given = settings.options.map((o) => o.value ?? o);
      for (const v of new Set(given.filter((x, i) => given.indexOf(x) !== i))) say(`options: "${v}" is there more than once`);
      for (const v of given.filter((x) => options[path] && !options[path].includes(x))) say(`options: "${v}" is not a value of the API (${options[path].join(', ')})`);
      for (const v of given.filter((x) => x.length > limits[path])) say(`options: "${v}": the service stores ${limits[path]} characters at most`);
    }
    if (settings.default === undefined || !has.settings.includes('default')) continue;
    if (kind !== 'group') {
      const problem = typeof settings.default === 'object' ? 'one value is needed' : valueProblem(settings.default, kind, optionsOf(path, own, controls), limits[path]);
      if (problem) say(`default: ${problem}`);
    } else if (typeof settings.default !== 'object') say('default: a value per field is needed, { field: value }');
    else {
      for (const [name, value] of Object.entries(settings.default)) {
        const inner = `${path}.${name}`;
        const problem = inputs[inner] ? valueProblem(value, inputs[inner], optionsOf(inner, own, controls), limits[inner]) : 'is not one of its fields';
        if (problem) say(`default: ${name}: ${problem}`);
      }
    }
  }
  return errors;
}

/** Problems of the rules of one page. */
function checkRules(rules, { inputs, limits = {}, fields }, controls, where) {
  const errors = [];
  for (const [path, rule] of Object.entries(rules)) {
    const say = (message) => errors.push(`${where}."${path}": ${message}`);
    if (!inputs[path]) {
      say('there is no such field (see inputs in spec/layout.names.json)');
      continue;
    }
    const kind = kindWith(inputs[path], controls[path]);
    for (const name of Object.keys(rule).filter((n) => !FIELDS[kind].rules.includes(n))) {
      say(`${name} is no rule for a ${kind} field (${FIELDS[kind].rules.join(', ') || 'it has none'})`);
    }
    // the path of something next to this field, or inside it
    const beside = (name) => [...path.split('.').slice(0, -1), name].join('.');
    const sameKind = (a, b) => inputs[a] === inputs[b] && (inputs[a] === 'number' || inputs[a] in CLOCK);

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
    for (const limit of ['min', 'max'].filter((n) => FIELDS[kind].rules.includes(n) && rule[n] !== undefined)) {
      const value = rule[limit];
      const clock = CLOCK[kind];
      if (clock ? !clock.form.test(value) : typeof value !== 'number') say(`${limit}: ${clock?.wanted ?? 'a number'} is needed`);
      else if (kind === 'list' && !(Number.isInteger(value) && value >= 1)) say(`${limit}: a list has 1 entry or more`);
    }
    if (typeof rule.min === typeof rule.max && rule.min > rule.max && !['today', 'now'].includes(rule.min)) say('min is more than max');
    if (typeof rule.notBefore === 'string') {
      const other = beside(rule.notBefore);
      if (!inputs[other]) say(`notBefore: "${rule.notBefore}" is not next to it`);
      else if (other === path || !(sameKind(path, other) || (kind === 'datetime' && inputs[other] === 'date'))) say(`notBefore: "${rule.notBefore}" is not another ${kind} field`);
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

// ── theme ──

function checkTheme({ primary, tokens = {} }, names, at = 'theme') {
  const errors = [];
  if (primary && luminance(primary) > 0.9) errors.push(`${at}.primary: ${primary} is almost white; a button of that colour is not seen`);
  for (const [mode, given] of Object.entries(tokens)) {
    for (const name of Object.keys(given)) if (!names.tokens.includes(name)) errors.push(`${at}.tokens.${mode}: neudela has no token "${name}" (see tokens in spec/layout.names.json)`);
  }
  return errors;
}

// ── showWhen ──

/** Problems of one condition; `kinds` = the kind of what it can be about, `options` its values where they are known. */
function conditionProblems(condition, kinds, options) {
  const { field } = condition;
  const tests = TESTS.filter((t) => condition[t] !== undefined);
  if (!(field in kinds)) return [`"${field}" does not exist (${listed(Object.keys(kinds))})`];
  if (tests.length !== 1) return [`one test is needed: ${TESTS.join(', ')}`];
  if (tests[0] === 'filled') return [];
  const kind = kinds[field];
  if ([...Object.keys(CLOCK), 'json', 'ref', 'group', 'list'].includes(kind)) return [`${tests[0]} cannot be asked of a ${kind} field, only filled`];
  const allowed = options(field);
  return [condition[tests[0]]].flat().map((v) => valueProblem(v, kind, allowed, Infinity)).filter(Boolean).map((p) => `${tests[0]}: ${p}`);
}

/** Problems of the conditions in a form: about fields that are there, not in a circle, never on what the API requires. */
function checkConditions(sections, hidden, own, controls, where) {
  const errors = [];
  const top = Object.fromEntries(Object.keys(own.fields).map((f) => [f, own.inputs[f]]));
  const dependsOn = {};
  for (const s of sections) {
    for (const f of s.fields.map((x) => (typeof x === 'string' ? { field: x } : x))) {
      const conditions = [s.showWhen, f.showWhen].filter(Boolean);
      dependsOn[f.field] = conditions.map((c) => c.field);
      if (conditions.length && own.fields[f.field]) errors.push(`${where}: "${f.field}" is required by the API, so it cannot have showWhen, nor can its section`);
    }
    for (const [at, condition] of [[`sections.${s.key}`, s.showWhen], ...s.fields.map((f) => [f.field, f.showWhen])]) {
      if (!condition) continue;
      errors.push(...conditionProblems(condition, top, (f) => optionsOf(f, own, controls)).map((p) => `${where}.${at}.showWhen: ${p}`));
      if (hidden.includes(condition.field)) errors.push(`${where}.${at}.showWhen: "${condition.field}" is in hidden, so it never changes`);
    }
  }
  const circle = (field, path = []) => (path.includes(field) ? [...path.slice(path.indexOf(field)), field] : (dependsOn[field] ?? []).map((f) => circle(f, [...path, field])).find(Boolean));
  const found = Object.keys(dependsOn).map((f) => circle(f)).find(Boolean);
  if (found) errors.push(`${where}: showWhen goes in a circle: ${found.join(' → ')}`);
  return errors;
}

// ── related records ──

/** Problems of `detail.related`: pages that refer to this one, by a reference they have, with columns of their own list. */
function checkRelated(related, own, pages, where) {
  return related.flatMap(({ page, by, columns = [], first }, i) => {
    const references = own.related?.[page];
    if (!references) return [`${where}[${i}]: no record of "${page}" refers to this page (${listed(Object.keys(own.related ?? {}))})`];
    const unknown = columns.filter((c) => !pages[page].columns.includes(c));
    return [
      ...(by && !references.includes(by) ? [`${where}[${i}].by: "${by}" does not exist (${listed(references)})`] : []),
      ...(!by && references.length > 1 ? [`${where}[${i}]: say by which reference: by (${listed(references)})`] : []),
      ...(related.findIndex((r) => r.page === page && (r.by ?? references[0]) === (by ?? references[0])) !== i ? [`${where}[${i}]: "${page}" is there more than once`] : []),
      ...(first && related.findIndex((r) => r.first) !== i ? [`${where}[${i}]: only one of them can be first`] : []),
      ...unknown.map((c) => `${where}[${i}].columns: "${c}" does not exist (${listed(pages[page].columns)})`),
    ];
  });
}

/** The layout as it is with one of its `themes`: what the theme arranges itself comes in place of what the layout says. */
export function withTheme({ themes: _themes, ...layout }, { shell, defaults = {}, pages = {} }) {
  const parts = (base = {}, own) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(own)])].map((k) => [k, { ...base[k], ...own[k] }]));
  return {
    ...layout,
    shell: { ...layout.shell, ...shell },
    defaults: parts(layout.defaults, defaults),
    // the Overview is one whole; of another page its list, its form or its record
    pages: { ...parts(layout.pages, pages), ...(pages.home ? { home: pages.home } : {}) },
  };
}
export const arranges = (theme) => !!(theme.shell || theme.defaults || theme.pages);

let validate;

/** Problems of a layout; [] when it is fine. `names.custom`, the components of src/custom, is only known in an app. */
export function checkLayout(layout, names) {
  validate ??= new Ajv2020({ allErrors: true, strict: false, discriminator: true }).compile(layoutSchema());
  if (!validate(layout)) return validate.errors.map(shapeProblem);
  const { themes = [] } = layout;
  const errors = arrangementProblems(layout, names);
  errors.push(...checkTheme(layout.theme ?? {}, names));
  if (layout.theme && themes.length) errors.push('themes: give either theme (one look) or themes (the user picks), not both');
  themes.forEach(({ name }, i) => { if (themes.findIndex((t) => t.name === name) !== i) errors.push(`themes: "${name}" is there more than once`); });
  themes.forEach((t, i) => {
    errors.push(...checkTheme(t, names, `themes[${i}]`));
    if (arranges(t)) errors.push(...arrangementProblems(withTheme(layout, t), names).filter((e) => !errors.includes(e)).map((e) => `themes[${i}] (${t.name}): ${e}`));
  });
  return errors;
}

/** Problems of the names in the menu, the Overview and the pages. */
function arrangementProblems(layout, names) {
  const errors = [];
  const known = (all, used, where) => {
    for (const n of used) if (!all.includes(n)) errors.push(`${where}: "${n}" does not exist (${listed(all)})`);
  };
  const once = (used, where) => {
    for (const n of new Set(used.filter((x, i) => used.indexOf(x) !== i))) errors.push(`${where}: "${n}" is placed more than once`);
  };
  const either = (o, a, b, where) => { if (o?.[a] && o[b]) errors.push(`${where}: ${a} and ${b} say the same thing, keep one`); };
  const keys = (list) => list.map((x) => x.key);

  /** Every name a block uses; `own` = the page it is on. */
  const checkBlock = (b, own, where) => {
    const lists = {
      ...own,
      collections: Object.keys(own?.collections ?? {}),
      pages: Object.keys(names.pages),
      attributes: names.pages[b.page]?.attributes,
      dates: names.pages[b.page]?.dates,
      amounts: names.pages[b.page] && (names.pages[b.page].amounts ?? []),
      custom: names.custom,
    };
    const check = (props, given, at) => {
      for (const [key, p] of Object.entries(props)) {
        const value = given[key];
        const list = lists[p.names ?? p.keys];
        if (value === undefined) continue;
        if (p.names === 'custom') {
          if (list && !list.includes(value)) errors.push(`${at}: there is no src/custom/${value}.tsx`);
        } else if (list) known(list, p.keys ? Object.keys(value) : [value].flat(), `${at}.${key}`);
        if (p.each) value.forEach((v, i) => check(p.each.props, v, `${at}.${key}[${i}]`));
      }
    };
    check(BLOCKS[b.block].props, b, where);
    for (const [attribute, given] of Object.entries({ ...b.where, ...(b.values ? { [b.by]: b.values } : {}) })) {
      const options = names.pages[b.page]?.options?.[attribute];
      if (options) known(options, [given].flat().map(String), `${where}: ${attribute}`);
    }
    if (b.showWhen) {
      const kinds = Object.fromEntries([...own.attributes, ...own.details].map((a) => [a, own.inputs?.[a] ?? 'text']));
      // an object or a relation of the record can only be there or not; a text may hold anything
      errors.push(...conditionProblems(b.showWhen, kinds, (a) => own.options?.[a]).map((p) => `${where}.showWhen: ${p}`));
    }
  };

  const menu = (layout.shell?.menu ?? []).flatMap((g) => g.pages);
  known(Object.keys(names.menu), menu, 'shell.menu');
  once(menu, 'shell.menu');
  known(Object.keys(names.menu), layout.shell?.hidden ?? [], 'shell.hidden');
  for (const n of layout.shell?.hidden ?? []) if (menu.includes(n)) errors.push(`shell.hidden: "${n}" is in shell.menu as well`);

  const { home, ...pages } = layout.pages ?? {};
  for (const b of inRows(home?.rows, 'blocks')) {
    checkBlock(b, undefined, `home.${b.block}`);
    const { dates } = names.pages[b.page] ?? {};
    if (b.block === 'recent' && dates && !b.by && !dates.includes('lastUpdate')) errors.push(`home.recent: "${b.page}" has no lastUpdate; say what makes a record recent with by (${listed(dates)})`);
    if (b.sum && !b.title) errors.push(`home.${b.block}: say with title what is summed up`);
    if (b.look === 'ring' && (!b.where || b.sum)) errors.push('home.metric: a ring shows which part of all records it is: it needs where, and has no sum');
    for (const [i, link] of (b.block === 'links' ? b.items : []).entries()) {
      const at = `home.links.items[${i}]`;
      if (!link.page === !link.url) errors.push(`${at}: a page or a url is needed, one of them`);
      if (link.url && !link.label) errors.push(`${at}: a url needs a label`);
      if (link.create && names.pages[link.page]?.create === false) errors.push(`${at}: nothing can be created on "${link.page}"`);
    }
  }

  for (const [key, page] of Object.entries(pages)) {
    const own = names.pages[key];
    if (!own) {
      errors.push(`pages: "${key}" is not a resource page (${listed(Object.keys(names.pages))})`);
      continue;
    }
    if (page.statusField) known(own.attributes, [page.statusField], `${key}.statusField`);
    if (page.list?.columns) known(own.columns, page.list.columns, `${key}.list.columns`);
    if (page.list?.view === 'board' && !page.statusField) errors.push(`${key}.list.view: a board has a column per status; say which attribute that is with statusField`);
    if (page.list?.filters) known(own.filters, page.list.filters, `${key}.list.filters`);
    if (page.list?.sort) known(own.sorts, [page.list.sort.replace(/^-/, '')], `${key}.list.sort`);

    if (page.form && !own.fields) errors.push(`${key}.form: the resource has no create form`);
    else if (page.form) {
      const { hidden = [], rules = {}, controls = {} } = page.form;
      either(page.form, 'rows', 'sections', `${key}.form`);
      const navigation = page.form.navigation ?? layout.defaults?.form?.navigation;
      if (page.form.rows && ['tabs', 'steps'].includes(navigation)) errors.push(`${key}.form.rows: ${navigation} show one section at a time; use navigation: scroll, or sections instead of rows`);
      errors.push(...checkControls(controls, own, rules, `${key}.form.controls`), ...checkRules(rules, own, controls, `${key}.form.rules`));

      const sections = page.form.sections ?? inRows(page.form.rows, 'sections');
      const fields = Object.keys(own.fields);
      const placed = sections.flatMap((s) => s.fields.map((f) => f.field ?? f));
      known(fields, [...placed, ...hidden], `${key}.form`);
      once([...placed, ...hidden], `${key}.form`);
      for (const f of hidden) if (own.fields[f] || rules[f]?.required) errors.push(`${key}.form.hidden: "${f}" is required`);
      errors.push(...checkConditions(sections, hidden, own, controls, `${key}.form`));
      if (sections.length) {
        once(keys(sections), `${key}.form.sections`);
        const left = fields.filter((n) => !placed.includes(n) && !hidden.includes(n));
        if (left.length && (page.form.unplaced ?? layout.defaults?.form?.unplaced) === 'error') errors.push(`${key}.form: not placed: ${left.join(', ')}`);
        if (left.length && sections.some((s) => s.key === 'other')) errors.push(`${key}.form.sections: "other" is taken by the fields no section places: ${left.join(', ')}`);
      }
    }

    if (page.result && !own.fill) errors.push(`${key}.result: nothing is filled in on this page`);

    const { rows, areas, tabs = [], collections = {} } = page.detail ?? {};
    either(page.detail, 'rows', 'areas', `${key}.detail`);
    either(page.detail, 'rows', 'template', `${key}.detail`);
    for (const [area, blocks] of Object.entries(areas ?? {})) for (const b of blocks) checkBlock(b, own, `${key}.detail.areas.${area}.${b.block}`);
    const inPlace = inRows(rows, 'blocks');
    for (const b of inPlace) checkBlock(b, own, `${key}.detail.rows.${b.block}`);
    const every = Object.keys(own.collections);
    const whole = [...inPlace, ...Object.values(areas ?? {}).flat()].filter((b) => b.block === 'collection').map((b) => b.source);
    once(whole, `${key}.detail`);
    const shown = tabs.flatMap((t) => t.show);
    known(every, shown, `${key}.detail.tabs`);
    once(shown, `${key}.detail.tabs`);
    // a tab may be named after a collection it shows, not after one that keeps a tab of its own
    once(['overview', ...keys(tabs), ...every.filter((c) => !shown.includes(c) && !whole.includes(c))], `${key}.detail.tabs`);
    known(every, Object.keys(collections), `${key}.detail.collections`);
    errors.push(...checkRelated(page.detail?.related ?? [], own, names.pages, `${key}.detail.related`));
    for (const [c, { columns = [] }] of Object.entries(collections)) known(own.collections[c] ?? columns, columns, `${key}.detail.collections.${c}.columns`);
  }
  return errors;
}
