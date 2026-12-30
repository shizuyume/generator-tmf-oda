import { createHash } from 'node:crypto';
import { identifier, pascal, snake, words } from '../../shared/ir/naming.mjs';
import { ID_COLUMN_LENGTH, jsonColumn } from '../../shared/ir/typeMap.mjs';
import { FREE, normalTree } from '../../shared/ir/normal.mjs';
import { GENERIC_REF_NAMES, UNUSABLE_NAMES, PG_IDENTIFIER_LIMIT, tmfTrailer, softDeleteColumns, auditColumns, withoutNameCollisions } from './entityPlan.mjs';

/**
 * The tables of an API in third normal form (option normal: 'full'), in the shape buildEntityPlan
 * and resolveEntityNames give theirs, with what only these have:
 *
 *   column.variant       { of, kind }: the column of an attribute whose kind of value differs
 *   column.json, .reason the kind of JSON (object, array), and why it is no column
 *   entity.list          a row is one value of a list; it has no attributes of its own
 *   relation.wire        the name in JSON, where it is no identifier
 *   relation.reference   what is only referred to here, because the spec repeats itself, and
 *                        .refused: its attributes that are only kept with the record itself
 *   relation.checks      the resource of this API that a reference is about; it has to be there
 *   relation 'self-many' rows of the same table that are inside of this one, with 'self-parent' and
 *                        'self-root' (the one all of them are in)
 *
 * A reference is a row of its own also when it is about a resource of the same API: its name, version
 * and href are what they were when it was made (N7), and nothing a client sends about it gets lost.
 */

const PK = { type: 'varchar', length: ID_COLUMN_LENGTH };
const TRAILER = new Set(['@type', '@baseType', '@schemaLocation']);

/** Names within one table: what the spec declares comes first, ours give way. */
class Names {
  constructor() { this.taken = new Set(); }
  take(...candidates) {
    const free = c => !this.taken.has(snake(c));
    let name = candidates.find(free);
    for (let i = 2; !name; i++) name = [`${candidates[0]}${i}`].find(free);
    this.taken.add(snake(name));
    return name;
  }
}

const nullable = column => ({ ...column, nullable: true });

/** The columns of an attribute whose kind of value differs: `value`, `valueNumber`, … */
function variantColumns(names, name, kinds, wire, reason) {
  const types = {
    text: { tsType: 'string', column: { type: 'text' } },
    number: { tsType: 'number', column: { type: 'numeric' } },
    boolean: { tsType: 'boolean', column: { type: 'boolean' } },
    object: { tsType: 'Record<string, any>', column: jsonColumn('postgres'), json: 'object', reason },
  };
  return kinds.map((kind, i) => ({
    ...types[kind],
    name: names.take(i === 0 ? name : `${name}${pascal(kind)}`),
    column: nullable(types[kind].column),
    optional: true,
    variant: { of: wire, kind },
  }));
}

function ownColumns(node, kind, names, requiredSet) {
  const columns = [];
  for (const v of node.values) {
    if (TRAILER.has(v.wire)) continue;
    if (kind === 'root' && ['id', 'href', '@referredType'].includes(v.wire)) continue;
    const required = requiredSet.has(v.wire);
    const special = { id: 'refId', '@referredType': 'referredType' }[v.wire];
    const name = names.take(special ?? v.name, `${v.name}Value`);
    columns.push({
      name,
      tsType: v.tsType,
      column: v.wire === 'id' ? nullable({ ...PK }) : required && kind === 'root' ? { ...v.column } : nullable(v.column),
      optional: !required,
      description: v.description,
      enumValues: v.enumValues ?? null,
      ...(special ? { sourceProp: v.wire } : name === v.wire ? {} : { expose: v.wire }),
      isVersion: kind === 'root' && v.wire === 'version',
      ...(v.json ? { json: v.json, reason: v.reason } : {}),
    });
  }
  return columns;
}

const cutOff = node => (node?.reference ? { reference: node.reference, refused: node.refused } : {});

/** One table and all that hang on it, owners before what they own. */
function plan(node, at, out) {
  const { key, kind, requiredSet = new Set(node.required) } = at;
  const names = new Names();
  names.take('id');
  const columns = ownColumns(node, kind, names, requiredSet);
  const relations = [];
  const below = [];

  for (const m of node.mixed) {
    columns.push(...variantColumns(names, m.name, m.kinds, m.wire, m.reason).map((c, i) => (i ? c : { ...c, description: m.description })));
    if (!m.list) continue;
    const property = names.take(`${m.name}List`);
    relations.push({ kind: 'one-to-many', property, wire: m.wire, variant: m.wire, targetKey: `${key}.${m.name}`, minItems: null });
    below.push(() => list({ kinds: m.list, reason: m.reason }, { key: `${key}.${m.name}`, owner: key, field: m.name }, out));
  }
  for (const o of node.objects) {
    const target = `${key}.${o.name}`;
    const joinColumn = snake(names.take(`${o.name}Id`, `${o.name}RowId`));
    const checks = o.node.values.some(v => v.wire === 'id') ? at.checks?.[o.wire] : null; // some only have an address
    relations.push({ kind: 'many-to-one-ref', property: o.name, wire: o.wire, targetKey: target, joinColumn, nullable: true, ...cutOff(o.node), ...checks });
    below.push(() => plan(o.node, { key: target, kind: 'ref', owner: key, field: o.name, overrides: at.overrides }, out));
  }
  for (const l of node.lists) {
    const target = `${key}.${l.name}`;
    relations.push({ kind: 'one-to-many', property: l.name, wire: l.wire, targetKey: target, minItems: l.minItems, ...cutOff(l.node) });
    below.push(() => (l.node
      ? plan(l.node, { key: target, kind: 'child', owner: key, field: l.name, minItems: l.minItems, overrides: at.overrides }, out)
      : list(l.item, { key: target, owner: key, field: l.name }, out)));
  }

  const first = [{ name: 'id', tsType: 'string', primary: true, column: { ...PK } }];
  if (kind === 'child' || node.nest) {
    // the place in the list; a list has an order, rows have none
    first.push({ name: names.take('sortOrder', 'rowOrder'), tsType: 'number', optional: true, housekeeping: true, column: { type: 'int', nullable: true } });
  }
  if (kind === 'child') {
    // inside of a row of its own table it belongs to that one instead
    relations.push({ kind: 'many-to-one-owner', property: 'owner', targetKey: at.owner, joinColumn: snake(names.take('ownerId', 'ownerRowId')), nullable: !!node.nest });
  }
  if (node.nest) {
    const { wire, name, minItems } = node.nest;
    relations.push(
      { kind: 'self-many', property: name, wire, targetKey: key, minItems },
      { kind: 'self-parent', property: 'parent', targetKey: key, joinColumn: snake(names.take('parentId', 'parentRowId')) },
      { kind: 'self-root', property: 'root', targetKey: key, joinColumn: snake(names.take('rootId', 'rootRowId')) },
    );
  }
  const own = [...first, ...columns];
  const root = kind === 'root';
  out.push({
    key,
    kind,
    names: node.names,
    // what the spec calls a reference: the class may have had to take another name
    targetRef: root ? undefined : node.names.find(n => /Ref(OrValue)?$/.test(n ?? '')),
    ownerKey: at.owner,
    ownerField: at.field,
    description: node.description,
    columns: [
      ...own,
      ...(root ? [...withoutNameCollisions(own, softDeleteColumns()), ...withoutNameCollisions(own, auditColumns())] : []),
      ...tmfTrailer(root, root ? at.type : null),
    ],
    relations,
    refLike: kind === 'child' && node.values.some(v => v.wire === '@referredType'),
    softDelete: root,
    audit: root,
    minItems: at.minItems ?? null,
    requiredFields: kind === 'child' || root ? node.required : [],
    tableNameOverride: at.tableName ?? at.overrides?.[key]?.tableName,
    classNameOverride: at.overrides?.[key]?.className,
    correlationColumn: root ? 'id' : 'refId',
    correlationWireKey: 'id',
  });
  for (const go of below) go();
}

/** A list of plain values: a row each. */
function list(item, at, out) {
  const names = new Names();
  names.take('id');
  names.take('sortOrder');
  names.take('ownerId');
  const columns = item.kinds
    ? variantColumns(names, 'value', item.kinds, 'value', item.reason ?? FREE).map(c => (item.kinds.length > 1 ? c : { ...c, variant: undefined }))
    : [{ name: names.take('value'), tsType: item.tsType, column: nullable(item.column), optional: true, enumValues: item.enumValues ?? null }];
  out.push({
    key: at.key,
    kind: 'child',
    list: true,
    names: [null],
    ownerKey: at.owner,
    ownerField: at.field,
    description: '',
    columns: [
      { name: 'id', tsType: 'string', primary: true, column: { ...PK } },
      { name: 'sortOrder', tsType: 'number', optional: true, housekeeping: true, column: { type: 'int', nullable: true } },
      ...columns,
    ],
    relations: [{ kind: 'many-to-one-owner', property: 'owner', targetKey: at.owner, joinColumn: 'owner_id', nullable: false }],
    requiredFields: [],
  });
}

/* ── names ───────────────────────────────────────────────────────────── */

/** Longer ones are not readable any more, and a service may put the name of its component in front. */
const NAME_LIMIT = PG_IDENTIFIER_LIMIT - 8;

/** A schema name as an exported class: `linearRing` and `5GSlice` are none. */
const classFor = (name) => {
  const id = identifier(/^\w+$/.test(name) ? name : pascal(name));
  return id[0].toUpperCase() + id.slice(1);
};
const usable = name => name && !GENERIC_REF_NAMES.has(name) && !UNUSABLE_NAMES.has(name);

/** `ProductOrderItem` + `itemPrice` -> `ProductOrderItemPrice`: what both say is said once. */
export function joinNames(owner, field) {
  const a = words(owner);
  const b = words(field);
  for (let n = Math.min(a.length, b.length - 1); n > 0; n--) {
    if (a.slice(-n).join() === b.slice(0, n).join()) return owner + pascal(b.slice(n).join(' '));
  }
  return owner + pascal(field);
}

/**
 * Classes and tables for the entities of all resources. In this order: the name the spec has for it,
 * what it is to its owner, and the first of them with a number. Shallow entities choose first, and an
 * owner before what it owns, so a list is told apart by the table it hangs on. References to the same
 * thing share a table when everything below them is the same as well.
 */
export function resolveNormalNames(plans) {
  const entities = plans.flatMap(p => p.entities);
  const byKey = new Map(entities.map(e => [e.key, e]));
  const shape = shapes(byKey);
  const depth = e => (e.ownerKey ? 1 + depth(byKey.get(e.ownerKey)) : 0);
  const ordered = entities.map((e, i) => ({ e, i, d: depth(e) })).sort((a, b) => a.d - b.d || a.i - b.i).map(x => x.e);
  const resources = new Set(entities.filter(e => e.kind === 'root').map(e => e.key));

  const names = new Map();
  const classes = new Map(); // class name -> { what it stands for, key of the first }
  const tables = new Map();  // table name -> key
  const same = new Map();    // what a reference is about, and its shape -> class name
  const merged = [];
  const errors = [];
  for (const e of ordered) {
    const owner = names.get(e.ownerKey)?.className;
    // rows of a list belong to one table; what is referred to can be shared
    const what = e.kind === 'ref' ? `ref ${shape(e)}` : e.kind === 'child' ? `child ${owner}.${e.ownerField}` : `root ${e.key}`;
    const twin = `${e.names} ${what}`;
    const free = c => !classes.has(c) || classes.get(c).what === what;
    const candidates = e.classNameOverride ? [e.classNameOverride] : candidatesFor(e, owner, byKey, resources);
    let className = (e.kind === 'ref' && !e.classNameOverride && same.get(twin)) || candidates.find(free);
    for (let i = 2; !className; i++) className = [`${candidates[0]}${i}`].find(free);
    if (classes.has(className)) {
      names.set(e.key, names.get(classes.get(className).key));
      merged.push(`${e.key} -> reuses ${className}`);
      continue;
    }
    let tableName = e.tableNameOverride ?? snake(className);
    for (let i = 2; !e.tableNameOverride && tables.has(tableName); i++) tableName = `${snake(className)}_${i}`;
    if (tables.has(tableName)) errors.push(`table "${tableName}" is asked for twice, by ${tables.get(tableName)} and ${e.key}; change one of the overrides`);
    if (tableName.length > PG_IDENTIFIER_LIMIT) {
      errors.push(`table name "${tableName}" is ${tableName.length} chars, over PostgreSQL's ${PG_IDENTIFIER_LIMIT}-byte identifier limit (entity ${e.key})`);
    }
    classes.set(className, { what, key: e.key });
    tables.set(tableName, e.key);
    if (e.kind === 'ref') same.set(twin, className);
    names.set(e.key, { className, tableName });
  }
  return { names, merged, errors, collisions: [] };
}

function candidatesFor(e, owner, byKey, resources) {
  if (e.kind === 'root') return [identifier(e.key)];
  const [spec] = e.names.length === 1 ? e.names : [null];
  const natural = usable(spec) ? [classFor(spec)] : [];
  // `searchCriteria: ProductStock` is a stock as such, not one of the records
  if (e.kind === 'ref' && resources.has(natural[0])) natural.push(`${natural[0]}Value`);
  const joined = joinNames(owner, e.ownerField);
  const own = e.kind === 'ref' && /Ref$/.test(spec ?? '') && !/Ref$/.test(joined) ? `${joined}Ref` : joined;
  if (snake(own).length <= NAME_LIMIT) return [...natural, own];
  // too long: what the spec calls it, or its owner, with a number
  const [above] = byKey.get(e.ownerKey).names;
  return natural.length ? natural : [joinNames(usable(above) ? classFor(above) : owner, e.ownerField)];
}

/** A fingerprint of a table and everything that hangs on it. */
function shapes(byKey) {
  const memo = new Map();
  const shape = (e) => {
    if (memo.has(e.key)) return memo.get(e.key);
    const relations = e.relations.filter(r => r.kind !== 'many-to-one-owner').map(r => {
      const below = ['many-to-one-ref', 'one-to-many'].includes(r.kind) ? shape(byKey.get(r.targetKey)) : null;
      return [r.kind, r.property, r.wire ?? null, r.minItems ?? null, r.checks ?? null, r.refused ?? null, below];
    });
    const columns = e.columns.map(c => [c.name, c.column ?? null, c.expose ?? c.sourceProp ?? null, c.enumValues ?? null, c.variant ?? null]);
    const text = JSON.stringify([e.kind, !!e.list, columns, relations, e.requiredFields]);
    const hash = createHash('sha1').update(text).digest('hex');
    memo.set(e.key, hash);
    return hash;
  };
  return shape;
}

/* ── all of it ───────────────────────────────────────────────────────── */

/**
 * The tables of all resources of an API, or of `only` some: names are chosen among all of them, so
 * another choice never gives an existing table another name.
 *
 * @param doc the bundled OpenAPI document
 * @param ir  buildIR of the same document
 * @returns {{ plans, names, merged, errors, collisions }} plans: { resource, entities } each
 */
export function normalPlans(doc, ir, { overrides = {}, only = null } = {}) {
  const plans = [];
  for (const resource of ir.resources) {
    const tree = normalTree(doc, resource.specName ?? resource.name, { resources: ir.resources.map(r => r.specName ?? r.name) });
    const checks = {};
    const needed = new Set([...(resource.required ?? []), ...(resource.createShape?.required ?? [])]);
    for (const r of resource.resourceRefs) {
      // `searchCriteria: ProductStock` is a stock as such, not a reference to one
      const there = !only || only.includes(r.targetResource);
      if (there && /Ref$/.test(r.refSchema ?? '')) checks[r.name] = { checks: r.targetResource, required: needed.has(r.name) };
    }
    const entities = [];
    plan(tree, {
      key: resource.name,
      kind: 'root',
      type: resource.name,
      tableName: resource.tableName,
      checks,
      overrides,
      requiredSet: needed,
    }, entities);
    entities[0].requiredFields = resource.required ?? [];
    plans.push({ resource: resource.name, entities });
  }
  const named = resolveNormalNames(plans);
  if (!only) return { plans, ...named };
  const chosen = plans.filter(p => only.includes(p.resource));
  const keys = new Set(chosen.flatMap(p => p.entities.map(e => e.key)));
  return { plans: chosen, ...named, names: new Map([...named.names].filter(([key]) => keys.has(key))) };
}

/**
 * What a reader of the plan has to know:
 *   exceptions  columns that stay JSON: { table, column, path, reason }
 *   references  where the spec repeats itself, so that only a reference is kept: { path, table, to, refused }
 */
export function normalReport(plans, names) {
  const exceptions = new Map();
  const references = new Map();
  for (const e of plans.flatMap(p => p.entities)) {
    const { tableName } = names.get(e.key);
    for (const c of e.columns.filter(x => x.json)) {
      const at = `${tableName}.${snake(c.name)}`;
      if (!exceptions.has(at)) exceptions.set(at, { table: tableName, column: snake(c.name), path: `${e.key}.${c.variant?.of ?? c.expose ?? c.name}`, reason: c.reason });
    }
    for (const r of e.relations.filter(x => x.refused?.length)) {
      const at = `${tableName}.${r.property}`;
      if (!references.has(at)) references.set(at, { path: r.targetKey, table: names.get(r.targetKey).tableName, to: r.reference, refused: r.refused });
    }
  }
  return { exceptions: [...exceptions.values()], references: [...references.values()] };
}
