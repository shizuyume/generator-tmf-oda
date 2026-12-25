// domain.mjs — a domain definition (YAML) as the IR that buildIR makes of a TMF spec, plus `app`: what such
// a definition says beyond its data (be-go/docs/app-contract.md, 1).
//
// The Go generator reads the same file (be-go/internal/domain/domain.go, internal/gen/app.go). Both readings
// have to agree on what can be sent, what is answered and what can be done: tools/neudela-domain-check.mjs of
// fe-neudela compares them. The Go one also checks what every value means; here the names are looked up that
// a page is made from.
import fs from 'node:fs';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import yaml from 'js-yaml';
import { GENERATORS } from '../paths.mjs';
import { camel, kebab, pascal, words } from './naming.mjs';

/** The schema of the Go generator. A copy of the Node generators alone has none, and leaves the shape to the other side. */
const SCHEMA = path.join(GENERATORS, 'be-go', 'internal', 'domain', 'domain.schema.json');
const OPERATIONS = ['list', 'create', 'retrieve', 'update', 'delete'];
const EVENTS = ['Create', 'AttributeValueChange', 'StateChange', 'Delete'];
const STATUS = ['lifecycleStatus', 'state', 'status'];

const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** A definition that cannot be used; `problems` say where and why. */
export class DomainError extends Error {
  constructor(problems) {
    super(problems.join('\n'));
    this.problems = problems;
  }
}

// ── shape ──

/** `/resources/3/fields/0` → `resources.Person.fields.name`. */
function placeOf(definition, pointer) {
  let at = definition;
  return pointer.split('/').filter(Boolean).map((key) => {
    at = at?.[key.replaceAll('~1', '/').replaceAll('~0', '~')];
    return /^\d+$/.test(key) ? at?.name ?? key : key;
  }).join('.') || 'the file';
}

let validate;
function shapeProblems(definition) {
  if (!fs.existsSync(SCHEMA)) return [];
  validate ??= new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(fs.readFileSync(SCHEMA, 'utf8')));
  if (validate(definition)) return [];
  return [...new Set(validate.errors.filter((e) => e.keyword !== 'oneOf').map(({ instancePath, message, params }) => {
    const more = params.additionalProperty ?? params.allowedValues?.join(', ') ?? params.allowedValue;
    return `${placeOf(definition, instancePath)}: ${message}${more === undefined ? '' : ` (${more})`}`;
  }))];
}

// ── names ──

const listOf = (v) => (v === undefined ? [] : [v].flat());
/** `ask` in its short form (a name) and its long one ({ name, optional }). */
export const asks = (ask) => listOf(ask).map((a) => (typeof a === 'string' ? { name: a, optional: false } : { optional: false, ...a }));

/** The names pages are made from: resources, their attributes, references and collections. */
function nameProblems({ resources, access, audit, forms = [] }) {
  const problems = [];
  const byName = new Map(resources.map((r) => [r.name, r]));
  const say = (where, message) => { problems.push(`${where}: ${message}`); };
  const find = (where, name) => byName.get(name) ?? say(where, `there is no resource ${name}`);
  /** Looks up `names` in one part of the resource a block is about. */
  const inside = (where, block, part, ...names) => {
    const r = block && find(`${where}.resource`, block.resource ?? block.record);
    if (!r) return;
    const known = { attribute: [...r.fields, ...(r.references ?? [])], reference: r.references ?? [], collection: r.collections ?? [] }[part].map((x) => x.name);
    for (const key of names) for (const name of listOf(block[key])) if (!known.includes(name)) say(`${where}.${key}`, `${r.name} has no ${part} ${name}`);
  };

  const twice = resources.map((r) => r.name).filter((n, i, all) => all.indexOf(n) !== i);
  for (const n of twice) say(`resources.${n}`, 'it is there twice');
  for (const r of resources) {
    const at = `resources.${r.name}`;
    for (const ref of r.references ?? []) find(`${at}.references.${ref.name}`, ref.resource);
    for (const a of r.actions ?? []) inside(`${at}.actions.${a.name}`, { resource: r.name, ask: asks(a.ask).map((q) => q.name) }, 'attribute', 'ask');
    inside(`${at}.history`, r.history, 'reference', 'of', 'by');
  }
  if (access) {
    inside('access.login', access.login, 'attribute', 'name', 'display', 'photo');
    inside('access.role', access.role, 'attribute', 'reach');
    inside('access.grant', access.grant, 'reference', 'user', 'role');
    inside('access.matrix', access.matrix, 'reference', 'role', 'feature');
    inside('access.narrow', access.narrow, 'reference', 'grant', 'to');
    inside('access.place', access.place, 'attribute');
    inside('access.review.period', access.review?.period, 'reference', 'reviewer', 'second');
    inside('access.review.item', access.review?.item, 'reference', 'period', 'grant', 'reviewer');
  }
  inside('audit', audit, 'reference', 'by');
  for (const form of forms) {
    const at = `forms.${form.name}`;
    const { definition, round, answer, photo, signature, decision } = form;
    inside(at, form, 'reference', 'who', 'place');
    inside(at, form, 'attribute', 'opens', 'due', 'closes');
    inside(`${at}.checkers.plan`, form.checkers?.plan, 'reference', 'of', 'place');
    inside(`${at}.checkers.plan`, form.checkers?.plan, 'attribute', 'until');
    inside(`${at}.definition`, { resource: form.record, by: definition.by }, 'reference', 'by');
    inside(`${at}.definition.lists`, { resource: definition.resource, ...definition.lists }, 'collection', ...Object.keys(definition.lists));
    inside(`${at}.definition.publish`, { resource: definition.resource, needs: definition.publish.needs, ask: asks(definition.publish.ask).map((q) => q.name) }, 'attribute', 'needs', 'ask');
    for (const [name, block] of Object.entries({ round, answer, photo, signature, decision })) inside(`${at}.${name}`, block, 'reference', 'of', 'by');
  }
  return problems;
}

// ── attributes ──

/** What the database holds, as buildIR says it; a day, an hour and a file are kinds a TMF spec does not have. */
function typed({ type, maxLength, precision = 18, scale = 2 }) {
  switch (type) {
    case 'string': return { tsType: 'string', column: { type: 'varchar', length: maxLength ?? 255 } };
    case 'text': return { tsType: 'string', column: { type: 'text' } };
    case 'integer': return { tsType: 'number', column: { type: 'int' } };
    case 'number': return { tsType: 'number', column: { type: 'float' } };
    case 'decimal': return { tsType: 'number', column: { type: 'numeric', precision, scale } };
    case 'boolean': return { tsType: 'boolean', column: { type: 'boolean' } };
    case 'datetime': return { tsType: 'Date', column: { type: 'datetime' } };
    case 'date': return { tsType: 'Day', column: { type: 'varchar', length: 10 } };
    case 'time': return { tsType: 'Time', column: { type: 'varchar', length: 5 } };
    case 'file': return { tsType: 'File', column: { type: 'varchar', length: 100 } };
    default: return { kind: 'json', tsType: type === 'array' ? 'Record<string, any>[]' : 'Record<string, any>', column: { type: 'simple-json' } };
  }
}

/** Nobody can send it: the service writes a number of its own by itself, and a file has an address of its own. */
const isManaged = (f) => !!(f.managed || f.autoNumber || f.type === 'file');

const fieldOf = (f) => ({
  kind: 'scalar',
  name: f.name,
  ...typed(f),
  enumValues: f.enum ?? null,
  description: f.description ?? '',
  ...(f.label ? { label: f.label } : {}),
  ...(f.labels ? { labels: f.labels } : {}),
  managed: isManaged(f),
  ...(f.autoNumber ? { numbered: f.autoNumber.replace(/[{}]/g, '').length } : {}), // characters
  ...(f.unique ? { unique: true } : {}),
  ...(f.initial === undefined ? {} : { initial: f.initial }),
  ...(f.type === 'file' ? { file: { accept: f.accept, ...(f.maxSizeKb ? { maxSizeKb: f.maxSizeKb } : {}) } } : {}),
});

// ── resources ──

const OPERATION = { list: ['List', '200'], create: ['Create', '201'], retrieve: ['Retrieve', '200'], update: ['Update', '200'], delete: ['Delete', '204'] };

function resourceOf(r) {
  const segment = r.path ?? lowerFirst(r.name);
  const operations = r.operations ?? OPERATIONS;
  const fields = r.fields.map(fieldOf);
  const references = r.references ?? [];
  const lists = r.collections ?? [];
  const required = [...r.fields, ...references].filter((x) => x.required && !isManaged(x)).map((x) => x.name);
  const taken = [...[...r.fields, ...references].filter((x) => !isManaged(x)), ...lists].map((x) => x.name);
  // what an action asks for is given when a record is made, and after that only that way
  const asked = (r.actions ?? []).filter((a) => a.kind !== 'copy').flatMap((a) => asks(a.ask)).map((q) => q.name);
  const spoken = words(r.name).join(' ');
  return {
    name: r.name,
    specName: r.name,
    camelName: segment,
    kebabName: kebab(segment),
    pathSegment: segment,
    nested: false,
    ...(r.label ? { label: r.label } : {}),
    ...(r.plural ? { plural: r.plural } : {}),
    description: r.description ?? '',
    required,
    fields,
    flattenedRefs: [],
    resourceRefs: references.map((x) => ({
      name: x.name,
      targetResource: x.resource,
      refSchema: `${x.resource}Ref`,
      required: !!x.required && !x.managed,
      ...(x.label ? { label: x.label } : {}),
      ...(x.where ? { where: x.where } : {}),
      managed: !!x.managed,
    })),
    subResources: lists.map((c) => ({
      className: `${r.name}${pascal(c.name)}`,
      itemRef: `${r.name}${pascal(c.name)}`,
      propertyName: c.name,
      ...(c.label ? { label: c.label } : {}),
      description: c.description ?? '',
      refLike: false,
      minItems: c.minItems ?? null,
      requiredFields: c.fields.filter((f) => f.required).map((f) => f.name),
      fields: c.fields.map(fieldOf),
      flattenedRefs: [],
      children: [],
    })),
    createShape: { schemaName: `${r.name}_FVO`, required, properties: taken },
    updateShape: { schemaName: `${r.name}_MVO`, required, properties: taken.filter((n) => !asked.includes(n)) },
    operations: Object.fromEntries(OPERATIONS.map((op) => [op, operations.includes(op)
      ? { operationId: `${op}${r.name}`, summary: `${OPERATION[op][0]} ${spoken}`, statuses: [OPERATION[op][1]] }
      : null])),
    paths: { collection: `/${segment}`, item: `/${segment}/{id}` },
    notificationEvents: (r.events ?? EVENTS).map((eventKind) => ({ eventKind, eventName: `${lowerFirst(r.name)}${eventKind}Event` })),
    // an example without an id gets one that stays the same
    seedExamples: (r.examples ?? []).map((ex, i) => ({ value: { id: `${segment}-${i + 1}`, ...ex } })),
    statusField: r.fields.find((f) => STATUS.includes(f.name) && ['string', 'text'].includes(f.type))?.name ?? null,
    actions: r.actions ?? [],
    unique: r.unique ?? [],
    history: r.history ?? null,
  };
}

/** The definition without what is only there to read or to start with, for the mock API. */
function bare(definition) {
  const fields = (list) => list.map((f) => without(f, 'description'));
  return {
    ...definition,
    resources: definition.resources.map((r) => ({
      ...without(r, 'examples', 'description'),
      fields: fields(r.fields),
      ...(r.collections ? { collections: r.collections.map((c) => ({ ...without(c, 'description'), fields: fields(c.fields) })) } : {}),
    })),
  };
}

/** @returns the IR of a parsed definition. Throws a DomainError that says what is wrong with it, and where. */
export function buildDomainIR(definition, source = '') {
  const shape = shapeProblems(definition);
  if (shape.length) throw new DomainError(shape);
  const names = nameProblems(definition);
  if (names.length) throw new DomainError(names);

  const { domain, version, language = 'en', access = null, audit = null, forms = [] } = definition;
  const resources = definition.resources.map(resourceOf);
  // `site`, a reference to a Site ("Lokasi"), is called the same unless the definition says otherwise
  for (const ref of resources.flatMap((r) => r.resourceRefs)) {
    const target = resources.find((r) => r.name === ref.targetResource);
    if (!ref.label && target.label && [target.pathSegment, lowerFirst(target.name)].includes(ref.name)) ref.label = target.label;
  }
  // where the service keeps what is sent with a form: an address of a file, though nobody can change it here
  for (const { resource, url } of forms.flatMap((f) => [f.photo, f.signature]).filter(Boolean)) {
    const field = resources.find((r) => r.name === resource).fields.find((f) => f.name === url);
    if (field) Object.assign(field, { tsType: 'File', managed: true, file: { accept: ['image/jpeg', 'image/png'], fixed: true } });
  }
  return {
    meta: {
      tmfNumber: definition.number ?? domain.replaceAll('-', ''),
      specTitle: definition.title ?? cap(domain.replaceAll('-', ' ')),
      specVersion: version,
      versionMajor: version.split('.')[0],
      dialect: 'domain',
      basePath: definition.basePath.replace(/^\/|\/$/g, ''),
      basePathSource: 'domain definition',
      serviceNameSuggestion: `${domain}-service`,
      sourceSpec: source.replaceAll('\\', '/'),
    },
    resources,
    hub: { present: false, specMethods: {} },
    listeners: resources.flatMap((r) => r.notificationEvents.map((e) => ({ path: `/listener/${e.eventName}`, resource: r.name, ...e }))),
    warnings: [],
    app: { language, access, audit, form: forms[0] ?? null, definition: bare(definition) },
  };
}

export function loadDomain(file) {
  let definition;
  try {
    // CORE_SCHEMA: a day without quotes stays the text it is
    definition = yaml.load(fs.readFileSync(file, 'utf8'), { schema: yaml.CORE_SCHEMA });
  } catch (err) {
    throw new DomainError([err.code === 'ENOENT' ? 'there is no such file' : `not valid YAML: ${err.message}`]);
  }
  if (!definition || typeof definition !== 'object') throw new DomainError(['it is empty']);
  return buildDomainIR(definition, file);
}

/** A path segment as an identifier: `access-review` → `accessReview`. */
export const identifierOf = (segment) => (segment.includes('-') ? camel(segment) : segment);
