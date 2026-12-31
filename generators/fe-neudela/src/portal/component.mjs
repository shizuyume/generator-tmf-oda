// component.mjs — the pages of a component that is described by its capabilities (capabilities/v1): what its
// records are called, what they say, how they are made, and the steps they can take.
//
// A page only knows the names in that list, never those of the API: `customer`, not
// `relatedParty[role=Customer].partyOrPartyRole`. Where they are kept is in `records`, which the app reads and
// writes by (template/parts/portal/src/portal/shape.ts). An attribute without a name is on no page, and stays
// as it is when the record is changed. What may be sent, and what has to be, comes from the API itself (`ir`).
import { cap, inside, kebab, lowerFirst, words } from '../attributes.mjs';
import { WORDS } from '../words.mjs';
import { identifierAt, topOf } from './names.mjs';
import { PORTAL_WORDS } from './words.mjs';

/** Fields a form starts with; the rest is there for a layout to add. */
const FORM_FIELDS = 8;
/** Columns of a list next to its name, and those of a table inside a record. */
const COLUMNS = 5;
const TABLE_COLUMNS = 6;
/** What nobody fills in: the service or the app does. */
const KEPT = new Set(['id', 'href', 'version', 'creationDate', 'createdDate', 'lastUpdate', 'statusChangeDate']);
/** Dates the API wants from whoever saves a record. */
const NOW = new Set(['lastUpdate']);

const pascal = (name) => words(name).map(cap).join('');
const isPlace = (at) => /[.[]/.test(at);
/** What an API calls the records of a page: `order.productOrder` → ProductOrder. */
export const classOf = (key) => pascal(key.split('.')[1]);

// ── attributes ──

/** What the row of a list is called when the row itself is the reference (capabilities/v1). */
const ITSELF = 'this';

/** The attributes of a record, or of the input of an action, as the pages know them; `at` is empty for the row itself. */
export function attributesOf(fields) {
  return Object.entries(fields).filter(([, f]) => !f.hidden && f.type !== 'file').map(([key, f]) => {
    const at = f.at ?? (key === ITSELF ? '' : key);
    const targets = [f.to ?? []].flat();
    return { ...f, type: f.type === 'record' ? 'reference' : f.type, name: identifierAt(key), at, targets, ...(f.of ? { of: attributesOf(f.of) } : {}) };
  });
}

/** The questions of a simple action of the front door (bff/v1) as the input of an action of a component. */
export const askedBy = (questions) => attributesOf(Object.fromEntries(questions.map(({ name, of, ...q }) => [name, { ...q, ...(of ? { of: fieldsOf(of) } : {}) }])));
const fieldsOf = (questions) => Object.fromEntries(questions.map(({ name, of, ...q }) => [name, { ...q, ...(of ? { of: fieldsOf(of) } : {}) }]));
/** A row of the list is itself the record it refers to. */
const isLinks = (a) => a.type === 'list' && a.of.length === 1 && a.of[0].type === 'reference' && a.of[0].at === '';

/** Where the attributes are kept, for the app. */
export function shapeOf(attributes, classOf) {
  return Object.fromEntries(attributes.map(({ name, at, type, of, targets, with: extra }) => [name, {
    at,
    ...(['money', 'quantity', 'period', 'reference', 'list'].includes(type) ? { kind: type } : {}),
    ...(type === 'list' ? { of: shapeOf(of, classOf) } : {}),
    ...(type === 'reference' && targets.length ? { to: Object.fromEntries(targets.map((t) => [t, extra?.['@referredType'] && targets.length === 1 ? extra['@referredType'] : classOf(t)])) } : {}),
    ...(type === 'reference' && extra ? { with: extra } : {}),
  }]));
}

/** What an attribute reads as on a page. */
export function shown({ name, type, options }) {
  switch (type) {
    case 'boolean': return { yesNo: name };
    case 'date': return { day: name };
    case 'datetime': return { dateTime: name };
    case 'choice': return { oneOf: name, labels: Object.fromEntries(options.map((o) => [String(o.value), o.title])) };
    case 'money': return { money: name, unit: `${name}Unit` };
    case 'quantity': return { amount: name, unit: `${name}Unit` };
    case 'period': return { span: [`${name}Start`, `${name}End`] };
    case 'reference': return { pick: [`${name}.name`] };
    default: return { path: name };
  }
}
const numeric = (a) => ['number', 'integer', 'money', 'quantity'].includes(a.type);
const dated = (a) => ['date', 'datetime'].includes(a.type);
const long = (a, column) => /description|note|comment|reason|text$/i.test(a.name) || (column?.length ?? 0) >= 500;

// ── one resource ──

/**
 * @param {object} caps the capabilities of the component
 * @param {{ lang: string, symbol: string, pages: (name: string) => object | undefined, ir?: object, doors?: object[] }} world
 *   symbol = of the currency; pages = what is known of a resource anywhere in the app; doors = the simple actions of
 *   the front door (bff/v1, defined): one that makes a record of a page is how it is made there
 */
export function componentBlock(caps, world) {
  const T = WORDS[world.lang];
  const P = PORTAL_WORDS[world.lang];
  const id = caps.component;
  const out = { title: caps.title, api: { basePath: caps.basePath }, records: {}, pages: {}, services: [], lookups: {}, schemas: {} };
  const refusals = Object.fromEntries(Object.values(caps.actions).flatMap((a) => a.refusals ?? []).map((r) => [r.code, r.title]));
  if (Object.keys(refusals).length) out.refusals = refusals;
  const warnings = [];
  /** Pages whose records nobody can look for by what they are called: a date is no text. */
  const nameless = [];

  for (const [name, resource] of Object.entries(caps.resources)) {
    const model = modelOf(name, resource, caps, world);
    if (!model.listed) continue; // nobody can look for them
    const page = pageOf(model);
    out.pages[name] = page;
    out.services.push({ name: `${lowerFirst(pascal(name))}Service`, path: resource.path, type: pascal(name), ...(model.create ? { create: `${pascal(name)}_FVO` } : {}), ...(model.edited.length ? { update: `${pascal(name)}_MVO` } : {}) });
    out.records[name] = recordsOf(model);
    Object.assign(out.schemas, schemasOf(model));
  }
  return { block: out, warnings, nameless };

  // ── what is known of it ──

  function modelOf(name, resource, { actions, queries }, { ir }) {
    const own = ir?.resources.find((r) => r.pathSegment === name || r.paths.collection === resource.path);
    const attributes = attributesOf(resource.fields);
    const query = queries[`${id}.${name}.find`];
    const status = attributes.find((a) => a.name === identifierAt(resource.states?.field ?? ''));
    const moves = resource.states?.moves ?? [];
    const named = [resource.nameField ?? []].flat().map((key) => attributes.find((a) => a.name === identifierAt(key))).filter(Boolean);
    const all = Object.entries(actions).map(([full, a]) => ({ ...a, full, short: full.split('.')[2], input: attributesOf(a.input) }));
    /** The attribute of the request that is a record of this page. */
    const recordOf = (a) => a.input.find((x) => x.type === 'reference' && x.targets.length === 1 && x.targets[0] === `${id}.${name}` && (x.name === 'record' || x.required || a.call.path.includes(`{${x.name}}`)));
    const makes = (a) => a.kind === 'create' && [a.output?.record?.to].flat().includes(`${id}.${name}`);
    // what asks why is the exception: the ordinary way on comes first
    const asksWhy = (a) => a.input.some((x) => x.name === 'reason');
    const steps = all.filter((a) => !a.hidden && recordOf(a)).map((a) => ({ ...a, record: recordOf(a), moves: moves.filter((m) => m.action === a.full && m.from !== null).map((m) => m.from) }))
      .sort((a, b) => asksWhy(a) - asksWhy(b));
    /** A step of a record next to it makes one: that is where it is taken. */
    const stepOfOther = (a) => a.resource !== name && a.input.some((x) => x.type === 'reference' && x.required && x.targets.length === 1 && x.targets[0] === `${id}.${a.resource}`);
    const makers = all.filter((a) => !a.hidden && makes(a) && !steps.some((s) => s.full === a.full));
    const creator = through(makers.find((a) => !stepOfOther(a)));
    const byStep = !creator && makers.length > 0;
    const label = inside(resource.title);
    const plural = resource.plural ? inside(resource.plural) : world.lang === 'id' ? label : `${label}s`;
    const m = { name, key: `${id}.${name}`, resource, own, attributes, status, named, steps, creator, moves, filters: (query?.filters ?? []).map(identifierAt), listed: !!query, label, plural, Title: resource.title, Plural: resource.plural ?? cap(plural) };
    // what goes through steps ends with one of them; it is not taken out of the books
    m.operations = own ? { ...own.operations, delete: own.operations.delete && !moves.length } : { create: false, update: false, delete: false };
    const sent = new Set(own?.createShape?.properties ?? []);
    const changed = new Set(own?.updateShape?.properties ?? []);
    const required = new Set(own?.createShape?.required ?? []);
    /** Somebody can fill it in: it is sent, and leads to something that can be chosen. */
    const asked = (a, allowed) => allowed.has(topOf(a.at)) && !KEPT.has(topOf(a.at)) && !(a === status && moves.length) && !(a.type === 'reference' && !a.targets.some(world.pages))
      && (a.type !== 'list' || required.has(topOf(a.at)) || isPlace(a.at) || a.at !== a.name || (isLinks(a) && a.of[0].targets.some(world.pages)));
    m.required = (a) => (a.required ?? required.has(topOf(a.at)));
    const rank = (a) => (m.required(a) ? 0 : named.includes(a) ? 1 : a === status ? 2 : isPlace(a.at) ? 3 : dated(a) ? 5 : 4);
    const best = (allowed) => attributes.filter((a) => asked(a, allowed)).map((a, i) => [a, rank(a), i]).sort(([, x, i], [, y, j]) => x - y || i - j)
      .filter(([, r], i) => r === 0 || i < FORM_FIELDS).sort(([, , i], [, , j]) => i - j).map(([a]) => a);
    m.fields = creator ? creator.input : m.operations.create ? best(sent) : m.operations.update && own ? best(changed) : [];
    if (byStep) m.fields = [];
    m.create = !!(creator || (m.operations.create && m.fields.length));
    // what a record is made of by an action is not what is changed about it later
    m.edited = !creator && m.operations.update ? m.fields.filter((a) => changed.has(topOf(a.at)) && a.at !== 'id') : [];
    const owned = attributes.some((a) => a.type === 'reference' && m.filters.includes(a.name) && a.targets.some((t) => t !== m.key && world.pages(t)));
    // a tab of the record it belongs to, and no list one would look for in a menu
    m.part = owned && (byStep || (creator && creator.resource !== name) || (!m.create && !m.edited.length && !steps.length));
    const covered = new Set([...m.fields.map((a) => topOf(a.at)), '@type', ...KEPT]);
    const missing = creator ? [] : [...required].filter((k) => !covered.has(k));
    if (m.create && missing.length) warnings.push(`${m.key}: the API requires ${missing.join(', ')}, which has no name in the capabilities; creating one will be refused`);
    return m;
  }

  /**
   * How a record is made: by the action of its component, or by the one of the front door that does so. That one asks
   * for less, because it works out the rest; what it works out is told before it is sent.
   */
  function through(action) {
    const door = action && (world.doors ?? []).find((d) => d.write.action === action.full);
    if (!door) return action;
    const told = Object.entries(door.write.input).flatMap(([name, value]) => {
      const [, own] = /^computed\.(\w+)$/.exec(value?.from ?? '') ?? [];
      const about = own && action.input.find((x) => x.name === identifierAt(name));
      return about ? [{ name: own, title: about.title, ...(['money', 'quantity'].includes(about.type) ? { kind: about.type } : {}) }] : [];
    });
    return { ...action, title: door.title, description: door.hint ?? action.description, icon: door.icon ?? action.icon, input: askedBy(door.ask), door: { path: `/bff/do/${door.name}`, told } };
  }

  // ── how it is kept ──

  /** The classes of the objects on the way, which most TMF APIs want to be told. */
  function classesOf(own, attributes) {
    const fixed = {};
    if (!own) return fixed;
    if (own.createShape?.required?.includes('@type')) fixed['@type'] = own.specName ?? own.name;
    for (const { at, type, of } of attributes) {
      const top = topOf(at);
      const list = own.subResources?.find((s) => s.propertyName === top);
      const object = own.flattenedRefs?.find((f) => f.name === top);
      if (list?.requiredFields?.includes('@type')) fixed[`${top}[].@type`] = list.itemRef;
      if (object && !/Ref(OrValue)?$/.test(object.targetRef) && type !== 'money' && type !== 'quantity' && type !== 'period' && object.columns.some((c) => c.sourceProp === '@type') && isPlace(at)) fixed[`${top}.@type`] = object.targetRef;
      for (const inner of type === 'list' ? of : []) {
        const ref = list?.flattenedRefs?.find((f) => f.name === topOf(inner.at));
        if (ref?.columns?.some((c) => c.sourceProp === '@type') && !/Ref(OrValue)?$/.test(ref.targetRef) && isPlace(inner.at)) fixed[`${top}[].${topOf(inner.at)}.@type`] = ref.targetRef;
      }
    }
    return fixed;
  }

  function requestOf(a, record) {
    if (a.door) return { path: a.door.path, door: true, ...(a.door.told.length ? { told: a.door.told } : {}), shape: shapeOf(a.input, classOf), right: a.permission };
    return {
      path: a.call.path,
      ...(record ? { record: record.name } : {}),
      shape: shapeOf(a.input, classOf),
      ...(a.call.fixed ? { fixed: a.call.fixed } : {}),
      ...(a.call.headers ? { headers: a.call.headers } : {}),
      right: a.permission,
    };
  }

  function recordsOf(m) {
    const now = m.create && !m.creator ? (m.own?.createShape?.required ?? []).filter((k) => NOW.has(k)) : [];
    const steps = Object.fromEntries(m.steps.map((a) => {
      const answers = [a.output?.record?.to].flat()[0];
      return [a.short, { ...requestOf(a, a.record), ...(answers && answers !== m.key ? { answers } : {}) }];
    }));
    const fixed = classesOf(m.own, m.attributes);
    return {
      shape: shapeOf(m.attributes, classOf),
      ...(Object.keys(fixed).length ? { fixed } : {}),
      ...(now.length ? { now } : {}),
      filters: m.filters,
      ...(m.creator ? { create: requestOf(m.creator) } : {}),
      ...(Object.keys(steps).length ? { steps } : {}),
    };
  }

  /** The records as TypeScript knows them. */
  function schemasOf(m) {
    const type = pascal(m.name);
    const refs = {};
    const property = (a) => {
      if (a.type === 'reference') {
        refs[`${pascal(a.name)}Ref`] = { kind: 'ref', properties: { id: { type: 'string', required: true }, name: { type: 'string' } } };
        return { ref: `${pascal(a.name)}Ref` };
      }
      return { type: a.type === 'boolean' ? 'boolean' : numeric(a) ? 'number' : dated(a) ? 'date-time' : 'string', ...(a.type === 'choice' && !a.open ? { enum: a.options.map((o) => String(o.value)) } : {}) };
    };
    const lists = {};
    const properties = (attributes, owner) => Object.fromEntries(attributes.flatMap((a) => {
      if (a.type === 'period') return [[`${a.name}Start`, { type: 'date-time' }], [`${a.name}End`, { type: 'date-time' }]];
      if (a.type === 'money' || a.type === 'quantity') return [[a.name, { type: 'number' }], [`${a.name}Unit`, { type: 'string' }]];
      if (a.type !== 'list') return [[a.name, property(a)]];
      lists[`${owner}${pascal(a.name)}`] = { kind: 'entry', properties: properties(a.of, `${owner}${pascal(a.name)}`) };
      return [[a.name, { array: `${owner}${pascal(a.name)}` }]];
    }));
    const own = { id: { type: 'string', serverManaged: true }, ...properties(m.attributes, type) };
    const made = properties(m.fields, `${type}New`);
    // what one is made of can have other names than what it says later
    const all = { ...made, ...own };
    return {
      ...refs, ...lists,
      [type]: { kind: 'resource', properties: all, shapes: { ...(m.create ? { FVO: Object.keys(made) } : {}), ...(m.edited.length ? { MVO: Object.keys(properties(m.edited, type)) } : {}) } },
    };
  }

  // ── its page ──

  function pageOf(m) {
    const form = m.fields.length && (m.create || m.edited.length) ? formOf(m) : null;
    const actions = m.steps.map((a) => stepOf(m, a));
    const config = {
      list: listOf(m, !!form?.edit),
      ...(form ? { form } : {}),
      detail: detailOf(m),
      ...(m.status ? { status: m.status.name } : {}),
      ...(actions.length ? { actions } : {}),
    };
    const usesRef = JSON.stringify([form?.fields ?? [], actions.map((a) => a.form?.fields ?? [])]).includes('"kind":"ref"');
    return { kind: 'resource', comment: `${m.Plural}: list, form and record page, from config.ts.`, ...(m.part ? { part: true } : {}), service: `${lowerFirst(pascal(m.name))}Service`, lookups: usesRef, config };
  }

  /** The text that names a record: one attribute, or several next to each other. */
  function titleOf(m) {
    const parts = m.named.length ? m.named : m.attributes.filter((a) => a.type === 'text').slice(0, 1);
    if (!parts.length) return { path: 'id', from: { text: m.Title }, attributes: [] };
    const paths = parts.map((a) => (a.type === 'reference' ? `${a.name}.name` : a.name));
    // the parts of a name follow each other; anything else is told apart
    const sep = parts.every((a) => a.type === 'text') ? ' ' : ', ';
    return { path: paths[0], from: parts.length === 1 && parts[0].type === 'text' ? { path: paths[0] } : { parts: parts.map((a) => ({ expr: shown(a) })), sep }, attributes: parts };
  }

  function columnOf(a) {
    const head = { key: a.name, label: a.title, ...(!isPlace(a.at) && a.type !== 'reference' && a.type !== 'list' && a.type !== 'period' ? { sortable: true } : {}) };
    const from = a.type === 'reference' || a.type === 'period' ? shown(a) : { path: a.name };
    const value = ['choice', 'money', 'quantity', 'date'].includes(a.type) ? { value: shown(a) } : {};
    if (a.type === 'datetime') return { ...head, width: 158, render: 'datetime-stack', from };
    if (a.type === 'boolean') return { ...head, width: 110, render: 'primary-plain', empty: 'em-dash', from: shown(a) };
    if (a.type === 'choice') return { ...head, width: Math.max(120, 52 + 8 * Math.max(...a.options.map((o) => o.title.length))), render: 'primary-plain', empty: 'em-dash', from, ...value };
    if (a.type === 'list') return { key: a.name, label: a.title, width: 120, render: 'count-badge', from: { count: a.name }, badge: { icon: 'ListTree', one: inside(a.title), many: inside(a.title) } };
    if (a.type === 'reference' || a.type === 'text') return { ...head, width: 180, render: 'two-lines', empty: 'em-dash', from };
    return { ...head, width: a.type === 'money' ? 136 : 130, render: 'primary-plain', empty: 'em-dash', from, ...value };
  }

  /** How much a column says about a record next to its name. */
  function weightOf(m, a) {
    if (a === m.status) return 10;
    if (a.type === 'reference') return a.targets.some(world.pages) ? 8 : 2;
    if (a.type === 'money') return m.attributes.find((x) => x.type === 'money') === a ? 7 : 3;
    if (a.type === 'quantity') return m.attributes.find((x) => x.type === 'quantity') === a ? 7 : 2;
    if (dated(a)) return m.attributes.filter(dated).find((x) => /creat|date$/i.test(x.name)) === a ? 6 : 1;
    if (a.type === 'choice') return 4;
    return long(a) ? 0 : a.type === 'list' ? 1 : 2;
  }

  function listOf(m, editable) {
    const title = titleOf(m);
    const key = title.attributes[0]?.name ?? 'id';
    // a date in the name of a record is a column as well: the newest first
    const others = m.attributes.filter((a) => a !== title.attributes[0] && !(title.attributes.includes(a) && !dated(a)));
    const shownOnes = others.map((a) => [a, weightOf(m, a)]).filter(([, w]) => w > 3).sort(([, x], [, y]) => y - x).slice(0, COLUMNS).map(([a]) => a);
    const order = [...shownOnes.filter((a) => a === m.status), ...m.attributes.filter((a) => shownOnes.includes(a) && a !== m.status)];
    // the first relation says most about a record that only has a number
    const about = title.attributes.length === 1 && isNumber(title.attributes[0]) ? order.find((a) => a.type === 'reference') : undefined;
    const flexible = ({ width: _width, ...c }) => c;
    const first = { key, label: title.attributes.length > 1 && title.attributes.every((a) => a.type === 'text') ? m.Title : title.attributes[0]?.title ?? m.Title, ...(title.attributes[0] && !isPlace(title.attributes[0].at) && title.attributes[0].type === 'text' ? { sortable: true } : {}), render: 'primary' };
    const columns = [
      about ? { ...first, width: 200 } : first,
      ...order.map((a) => (a === about ? flexible(columnOf(a)) : columnOf(a))),
    ];
    const withoutFrom = ({ from: _from, ...c }) => c;
    const optional = others.filter((a) => !shownOnes.includes(a)).map(columnOf);
    const filterable = (a) => m.filters.includes(a.name);
    const filterOf = (a) => {
      const field = { key: a.name, label: a.title };
      if (a.type === 'choice') return { ...field, type: 'options', options: a.options.map((o) => ({ value: String(o.value), label: o.title })) };
      if (dated(a)) return { ...field, type: 'date', ...(a.type === 'date' ? { dayOnly: true } : {}) };
      if (a.type === 'reference') return { ...field, type: 'text', param: `${a.name}.name`, placeholder: T.nameOf(a.title) };
      return a.type === 'text' ? { ...field, type: 'text' } : null;
    };
    const texts = title.attributes.filter((a) => ['text', 'reference'].includes(a.type));
    // by what it is about too, unless that is another one of its kind, or in a list of its own, which cannot be
    // asked together with a name
    const looked = [...texts, ...order.filter((a) => a.type === 'reference' && !a.targets.includes(`${id}.${m.name}`) && (!/\[/.test(a.at) || !texts.some((x) => x.type === 'text' && !isNumber(x))))].filter((a, i, all) => (filterable(a) || a.at === 'id') && all.indexOf(a) === i).slice(0, 3);
    const params = looked.map((a) => (a.type === 'reference' ? `${a.name}.name` : a.name));
    if (!params.length) {
      nameless.push(m.name);
      const said = m.attributes.find((a) => a.type === 'text' && filterable(a));
      if (said) { looked.push(said); params.push(said.name); }
    }
    const lines = order.filter((a) => a !== m.status && a !== about && !dated(a)).slice(0, 2).map(shown);
    const when = order.find(dated);
    return {
      breadcrumb: [caps.title, m.Plural],
      title: m.Plural,
      subtitle: T.canDo({ create: m.create, edit: editable, remove: !!m.operations.delete }, m.plural),
      card: {
        title: m.Plural,
        noun: [m.label, m.plural],
        minTableWidth: Math.max(860, columns.reduce((sum, c) => sum + (c.width ?? 200), 144)),
        buttonActionVariant: 'menu',
        rowLabel: key,
        searchParam: params.length > 1 ? params : params[0] ?? 'id',
        searchPlaceholder: params.length ? P.look(looked.map((a) => inside(a.title))) : T.search(m.plural),
        emptyTitle: T.noneYet(m.plural),
        emptyBody: m.create ? T.createFirst(createLabel(m)) : T.appearHere(cap(m.plural)),
        ...(m.create ? { primaryAction: { label: createLabel(m), icon: { icon: m.creator?.icon ?? 'Plus', size: 16 } } } : {}),
        refresh: true,
        compact: true,
        rowClick: 'open-detail',
      },
      rowFrom: { id: { path: 'id' }, [key]: title.from, ...Object.fromEntries(order.flatMap((a) => [[a.name, columnOf(a).from], ...(a.type === 'money' || a.type === 'quantity' ? [[`${a.name}Unit`, { path: `${a.name}Unit` }]] : [])])) },
      columns: columns.map(withoutFrom),
      ...(optional.length ? { optionalColumns: optional } : {}),
      sortOptions: columns.filter((c) => c.sortable).map((c) => ({ key: c.key, label: c.label })),
      filterFields: m.attributes.filter(filterable).map(filterOf).filter(Boolean),
      rowActions: [
        { key: 'view', label: T.view, ariaLabel: T.viewOf(`{${key}}`), icon: { icon: 'Eye', size: 16 }, tone: 'brand', action: 'open-detail' },
        ...(editable ? [{ key: 'edit', label: T.edit, ariaLabel: T.editOf(`{${key}}`), icon: { icon: 'Pencil', size: 16 }, tone: 'neutral', action: 'open-edit' }] : []),
        ...(m.operations.delete ? [{ key: 'delete', label: T.delete, ariaLabel: T.deleteOf(`{${key}}`), icon: { icon: 'Trash2', size: 16 }, tone: 'danger', action: 'confirm-delete' }] : []),
      ],
      mobileCard: {
        ...(about ? { id: key } : {}),
        title: about ? about.name : key,
        ...(m.status ? { badge: m.status.name } : {}),
        ...(lines.length ? { subtitle: lines.length > 1 ? { parts: lines.map((expr) => ({ expr })), sep: ' · ' } : lines[0] } : {}),
        ...(when ? { meta: shown(when) } : {}),
      },
      ...(m.operations.delete ? { delete: { title: T.deleteTitle(m.label), strong: key, text: T.deleteText, confirmLabel: T.delete, toast: T.deleted(cap(m.label)) } } : {}),
    };
  }
  /** A number the service gives, or an id people read. */
  function isNumber(a) {
    return a.at === 'id' || /(No|Number|number)$/.test(a.name);
  }
  function createLabel(m) {
    return m.creator?.title ?? T.newOne(m.Title);
  }

  // ── forms ──

  /** A field, and what of it is sent. */
  function control(a, req) {
    const base = { name: a.name, label: a.title };
    const help = a.help ? { helperText: a.help } : {};
    const start = a.default === undefined ? {} : { default: a.default };
    const optional = req ? {} : { omitEmpty: true };
    const from = { from: a.name, ...optional };
    const label = inside(a.title);
    const pick = req ? { required: { message: T.pickOne(label) } } : {};
    const enter = req ? { required: { message: T.enter(label) } } : {};
    const limits = Object.fromEntries(['min', 'max'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
    switch (a.type) {
      case 'reference': {
        const known = a.targets.filter(world.pages);
        const lookup = lookupFor(known);
        // "for" is no thing to choose
        const noun = known.length === 1 ? inside(world.pages(known[0]).title) : label;
        return { field: { kind: 'ref', ...base, lookup, placeholder: T.pick(noun), ...(req ? { required: { message: T.pickOne(noun) } } : {}), ...help }, node: { lovRef: a.name, type: 'Ref', referredType: classOf(known[0]), ...optional }, guard: `${a.name}.id` };
      }
      case 'choice': return { field: { kind: 'enum', ...base, placeholder: T.pick(label), options: a.options.map((o) => ({ value: String(o.value), label: o.title })), ...pick, ...help, ...start }, node: from, guard: a.name };
      case 'boolean': return { field: { kind: 'boolean', ...base, ...(req ? { required: true } : {}), ...start, ...(a.help ? { description: a.help } : {}) }, node: from };
      case 'date': return { field: { kind: 'date', dayOnly: true, ...base, placeholder: T.pickDate, ...pick, ...help }, node: from, guard: a.name };
      case 'datetime': return { field: { kind: 'datetime', ...base, placeholder: T.pickDate, ...pick, ...help }, node: from, guard: a.name };
      case 'time': return { field: { kind: 'time', ...base, placeholder: T.pickTime, ...pick, ...help }, node: from, guard: a.name };
      case 'money': return { field: { kind: 'number', ...base, label: P.inUnit(a.title, world.symbol), placeholder: T.example('150000'), min: 0, ...limits, ...enter, ...help, ...start }, node: { from: a.name, as: 'number', ...optional }, guard: a.name };
      case 'quantity': case 'integer': case 'number':
        return { field: { kind: 'number', ...base, placeholder: T.example('1'), ...(a.type === 'integer' ? { integer: true } : {}), ...limits, ...enter, ...help, ...start }, node: { from: a.name, as: 'number', ...optional }, guard: a.name };
      default: {
        const limit = a.maxLength ?? columnOfApi(a)?.length;
        const text = { ...(limit ? { maxLength: limit } : {}), ...enter, ...help, ...start };
        return long(a, columnOfApi(a))
          ? { field: { kind: 'textarea', ...base, placeholder: a.title, autoResize: true, minRows: 2, maxRows: 6, ...text }, node: from, guard: a.name }
          : { field: { kind: 'text', ...base, ariaLabel: a.title, placeholder: a.title, ...text }, node: from, guard: a.name };
      }
    }
  }
  /** What the API holds of a text. */
  function columnOfApi(a) {
    for (const r of world.ir?.resources ?? []) {
      const f = r.fields.find((x) => x.name === a.at);
      if (f?.column?.type === 'varchar') return f.column;
    }
    return undefined;
  }

  /** The fields of one attribute, with what they send; a period is two dates, a list has fields of its own. */
  function controls(a, req) {
    if (a.type === 'period') {
      const [from, until] = [{ ...a, type: 'datetime', name: `${a.name}Start`, title: P.start(a.title) }, { ...a, type: 'datetime', name: `${a.name}End`, title: P.end(a.title) }].map((x) => control(x, false));
      until.field.notBefore = { field: from.field.name, message: T.notBefore(inside(until.field.label), inside(from.field.label)) };
      return [[from.field.name, from], [until.field.name, until]];
    }
    if (a.type !== 'list') return [[a.name, control(a, req)]];
    const noun = inside(a.title);
    const name = `${a.name}Items`;
    const inner = a.of.filter((x) => x.type !== 'list' && !(x.type === 'reference' && !x.targets.some(world.pages)) && !KEPT.has(x.at));
    const made = inner.flatMap((x) => controls(x, !!x.required || inner.length === 1));
    const fields = made.map(([, c]) => c.field);
    const keep = made.map(([, c]) => (c.field.kind === 'ref' ? `${c.field.name}.id` : c.field.name));
    const refs = fields.filter((f) => f.kind === 'ref').map((f) => `${f.name}.id`);
    return [[a.name, {
      field: {
        kind: 'repeatable', name, section: { title: a.title, ...(req ? { required: true } : {}), hint: req ? T.atLeastOne : T.optional }, initialItems: req ? 1 : 0,
        ...(req ? { minItems: { path: keep, message: T.fillOne(noun) } } : { emptyText: T.none(noun) }),
        // the same thing twice says nothing new: its number goes up
        ...(refs.length ? { uniqueBy: refs } : {}),
        item: { title: `${a.title} {n}`, removeLabel: T.remove(noun), canRemove: req ? 'more-than-one' : 'always', ...(fields.length === 2 ? { grid: 2 } : fields.length > 2 ? { grid: 3 } : {}), fields },
        addLabel: T.add(noun),
      },
      node: { array: name, keepWhen: keep, ...(req ? {} : { omitEmpty: true }), item: Object.fromEntries(made.map(([k, c]) => [k, c.node])) },
    }]];
  }

  function formOf(m) {
    const made = m.fields.flatMap((a) => controls(a, m.required(a)));
    const order = { text: 0, ref: 0, enum: 0, number: 0, date: 0, datetime: 0, time: 0, boolean: 1, textarea: 2, repeatable: 3 };
    const fields = made.map(([, c]) => c.field).sort((a, b) => order[a.kind] - order[b.kind]);
    const payload = Object.fromEntries(made.map(([k, c]) => [k, c.node]));
    const guard = made.filter(([, c]) => c.field.required && c.guard).map(([, c]) => ({ required: c.guard, message: T.isRequired(c.field.label) }));
    const edited = new Set(m.edited.flatMap((a) => (a.type === 'period' ? [`${a.name}Start`, `${a.name}End`] : [a.name])));
    const title = titleOf(m);
    return {
      formId: `create-${kebab(m.name)}-form`,
      width: fields.length > 5 || fields.some((f) => f.kind === 'repeatable') ? 'wide' : 'narrow',
      title: createLabel(m),
      description: m.creator?.description ?? T.requiredMark,
      submitLabel: createLabel(m),
      validateOn: 'submit',
      fields,
      guard,
      payload,
      toast: T.created(cap(m.label)),
      ...(m.edited.length ? {
        edit: {
          formId: `edit-${kebab(m.name)}-form`,
          title: T.editOf(title.attributes.length ? title.attributes.map((a) => `{${a.type === 'reference' ? `${a.name}.name` : a.name}}`).join(' ') : m.label),
          description: T.onlyChanges,
          submitLabel: T.save,
          fields: made.filter(([k]) => edited.has(k)).map(([, c]) => c.field.name),
          payload: made.filter(([k]) => edited.has(k)).map(([k]) => k),
          toast: T.updated(cap(m.label)),
          noChanges: T.noChanges,
        },
      } : {}),
    };
  }

  /** A picker over the records of these pages, once for all the fields that choose from them. */
  function lookupFor(targets) {
    const name = targets.map((t) => { const [c, r] = t.split('.'); return c === id ? r : `${c}${cap(r)}`; }).map((n, i) => (i ? cap(n) : n)).join('Or');
    out.lookups[name] ??= {
      noun: targets.map((t) => inside(world.pages(t).title)).join(P.or),
      to: targets.map((t) => (t.startsWith(`${id}.`) ? t.split('.')[1] : t)),
      ref: targets.map(classOf).join('Or'),
    };
    return name;
  }

  // ── steps ──

  function stepOf(m, a) {
    const input = a.input.filter((x) => x !== a.record);
    // why something is done is asked in the words of the question itself
    const reason = input.find((x) => x.name === 'reason' && x.type === 'text');
    const made = input.filter((x) => x !== reason).flatMap((x) => controls(x, !!x.required));
    const from = a.from ?? (a.moves.length ? a.moves : undefined);
    return {
      name: a.short,
      label: a.title,
      icon: { icon: a.icon ?? 'ArrowRight', size: 16 },
      ...(a.tone ? { tone: a.tone } : {}),
      ...(from && m.status ? { from } : {}),
      ...(made.length ? { form: { fields: made.map(([, c]) => c.field), payload: Object.fromEntries(made.map(([k, c]) => [k, c.node])) } } : {}),
      ...(reason ? { reason: { label: reason.title, ...(reason.required ? { required: true } : {}), maxLength: reason.maxLength ?? 1000 } } : {}),
      ...(a.confirm ?? a.description ? { confirm: a.confirm ?? a.description } : {}),
      toast: P.done(a.title),
    };
  }

  // ── its own page ──

  function detailOf(m) {
    const title = titleOf(m);
    const linkOf = (a) => {
      const known = a.targets?.filter(world.pages) ?? [];
      return known.length ? { page: known[0].startsWith(`${id}.`) ? known[0].split('.')[1] : known[0] } : {};
    };
    const plain = m.attributes.filter((a) => a.type !== 'list' && !(title.attributes.length === 1 && title.attributes[0] === a) && a !== m.status && a.name !== 'description');
    const moments = plain.filter(dated);
    const facts = plain.filter((a) => !dated(a) && !(title.attributes.includes(a) && a.type === 'text'));
    const lists = m.attributes.filter((a) => a.type === 'list');
    const icon = { icon: 'ListTree', size: 15 };
    return {
      idPrefix: kebab(m.name),
      tabsAriaLabel: T.sections,
      breadcrumbRoot: m.Plural,
      header: {
        title: title.path,
        ...(title.attributes.length === 1 && title.attributes[0].type === 'text' ? {} : { titleFrom: title.from }),
        // a number says nothing about a record; what it is for does
        ...(m.attributes.some((a) => a.name === 'description') && !isNumber(title.attributes[0] ?? { at: '', name: '' }) ? { description: 'description' }
          : isNumber(title.attributes[0] ?? { at: '', name: '' }) && plain.find((a) => a.type === 'reference' && a.targets.some(world.pages)) ? { description: `${plain.find((a) => a.type === 'reference' && a.targets.some(world.pages)).name}.name` } : {}),
      },
      loadingText: T.loading(m.label),
      notFound: { title: T.notFound(cap(m.label)), alertTitle: T.noSuch(m.label), alertDescription: T.noSuchWhy },
      tabs: [{ key: 'overview', label: T.overview, icon: { icon: 'FileText', size: 15 } }, ...lists.map((a) => ({ key: a.name, label: a.title, icon, count: a.name }))],
      overview: {
        stats: { label: T.summaryOf(cap(m.label)), items: [] },
        main: facts.length ? [{ block: 'key-value', title: T.details, wide: true, items: facts.map((a) => ({ label: a.title, path: a.name, ...('path' in shown(a) ? {} : { value: shown(a) }), ...(a.type === 'reference' ? linkOf(a) : {}) })) }] : [],
        aside: moments.length ? [{ block: 'timeline', title: T.dates, items: moments.map((a) => ({ key: a.name, path: a.name, icon: { icon: 'Clock3', size: 14 }, title: a.title })) }] : [],
      },
      collections: lists.map((a) => {
        const noun = inside(a.title);
        const cells = a.of.filter((x) => x.type !== 'list').map((x) => (x.type === 'reference'
          ? { key: x.name, label: x.title, render: 'ref-stack', ...linkOf(x) }
          : { key: x.name, label: x.title, render: 'primary-plain', empty: 'em-dash', ...('path' in shown(x) ? {} : { value: shown(x) }) }));
        const ref = a.of.find((x) => x.type === 'reference');
        return {
          tab: a.name,
          source: a.name,
          title: a.title,
          count: { one: noun, many: noun },
          search: { label: T.search(noun), placeholder: T.search(noun) },
          defaultView: 'table',
          card: {
            icon: { icon: 'ListTree', size: 18 },
            title: ref ? { pick: [`${ref.name}.name`], empty: `${a.title} {n}` } : { text: `${a.title} {n}` },
            subtitle: { text: a.title },
            fields: a.of.filter((x) => x !== ref && x.type !== 'list').map((x) => ({ label: x.title, value: shown(x) })),
            ...(ref && linkOf(ref).page ? { to: { ...linkOf(ref), at: ref.name } } : {}),
          },
          columns: cells.slice(0, TABLE_COLUMNS),
          ...(cells.length > TABLE_COLUMNS ? { optionalColumns: cells.slice(TABLE_COLUMNS).map((c) => ({ ...c, width: 180 })) } : {}),
        };
      }),
    };
  }
}
