import { flattenSchema, refName, resolveRef } from '../ingest/schemaUtils.mjs';
import { pascal, camel } from './naming.mjs';
import { mapScalar, jsonColumn } from './typeMap.mjs';

/**
 * A resource as rows in third normal form (option normal: 'full'; off by default, and then nothing
 * here runs). The rules are N1 to N8 of docs/solution-engine/06-eksekusi.md:
 *
 *   object                      -> a row of its own, at any depth
 *   list of objects             -> child rows
 *   list of plain values        -> child rows with `value`
 *   oneOf / anyOf / subtypes    -> one row with the attributes of every form
 *   a list of itself            -> rows of the same table (root, parent)
 *   itself again, through others-> a reference; what is deeper is refused, not dropped
 *   a value of several kinds    -> one column per kind; its list form as child rows
 *   no shape in the spec        -> JSON, and named as an exception
 *
 * This file turns schemas into a tree of nodes; be-nest/emit/entityPlan.mjs makes tables of it.
 */

const SCALARS = ['string', 'integer', 'number', 'boolean'];
const TRAILER = new Set(['@type', '@baseType', '@schemaLocation']);
const REFERENCE = ['id', 'href', 'name', '@referredType'];
/** The kinds of a value that is not always of the same one, in the order of their columns. */
const KINDS = ['text', 'number', 'boolean', 'object'];
export const FREE = 'an object the spec gives no attributes';
const NESTED = 'lists in lists (coordinates): only the whole says anything';
const WHOLE = 'an object in one form, something else in another';
const isInputVariant = name => /_(FVO|MVO)$/.test(name ?? '');

/** Follows references to what is really there; `name` is the last schema name on the way. */
function resolve(doc, schema) {
  let name = null;
  let s = schema;
  for (let i = 0; s?.$ref && i < 10; i++) {
    const t = resolveRef(doc, s.$ref);
    if (!t) return { name: refName(s.$ref), schema: null };
    name = t.name;
    s = t.schema;
  }
  return { name, schema: s ?? null };
}

/**
 * The concrete forms an object can take: itself, the members of oneOf / anyOf, and the subtypes its
 * discriminator names. Each is { name, properties, required }.
 */
function formsOf(doc, schema, seen = new Set()) {
  const { name, schema: s } = resolve(doc, schema);
  if (!s || (name && seen.has(name))) return [];
  if (name) seen.add(name);
  const flat = flattenSchema(doc, s);
  const out = Object.keys(flat.properties).length ? [{ name, properties: flat.properties, required: flat.required, description: flat.description }] : [];
  const subtypes = Object.values(s.discriminator?.mapping ?? {})
    .filter(ref => !isInputVariant(refName(ref)))
    .map(ref => ({ $ref: ref.startsWith('#') ? ref : `#/${doc.components ? 'components/schemas' : 'definitions'}/${ref}` }));
  for (const other of [...(s.oneOf ?? []), ...(s.anyOf ?? []), ...subtypes]) out.push(...formsOf(doc, other, seen));
  return out;
}

const signature = schema => JSON.stringify(schema, (k, v) => (k === 'description' || k === 'example' ? undefined : v));

/** The attributes of all forms together: wire name -> the different ways it is declared. */
function together(forms) {
  const attributes = new Map();
  for (const form of forms) {
    for (const [wire, schema] of Object.entries(form.properties)) {
      const ways = attributes.get(wire) ?? [];
      if (!ways.some(w => signature(w) === signature(schema))) ways.push(schema);
      attributes.set(wire, ways);
    }
  }
  const required = forms.length ? forms.map(f => f.required).reduce((a, b) => a.filter(x => b.includes(x))) : [];
  return { attributes, required };
}

/**
 * What a declared value is:
 *   { is: 'scalar', schema }                     text, number or boolean
 *   { is: 'object', of: [schemas], names }       has attributes
 *   { is: 'list', item, minItems }
 *   { is: 'mixed', kinds: Set, item }            several of text, number, boolean, object (free), list
 *   { is: 'json', json, reason }                 cannot be told apart in columns
 */
function kindOf(doc, declared) {
  const { name, schema } = resolve(doc, declared);
  const description = declared?.description || schema?.description || '';
  if (!schema) return { ...anything(), description };
  const type = Array.isArray(schema.type) ? schema.type.find(t => t !== 'null') : schema.type;
  const structured = schema.properties || schema.allOf || schema.oneOf || schema.anyOf;
  if (!structured && (SCALARS.includes(type) || (type === undefined && schema.enum?.every(v => typeof v === 'string')))) {
    return { is: 'scalar', schema: { ...schema, type: type ?? 'string' }, description };
  }
  if (type === 'array') {
    const item = kindOf(doc, schema.items ?? {});
    return { is: 'list', item, minItems: schema.minItems ?? null, description };
  }
  if (structured && formsOf(doc, declared).length) return { is: 'object', of: [declared], names: [name], description };
  if (type === 'object' || structured) return { is: 'mixed', kinds: new Set(['object']), description };
  return { ...anything(), description };
}

/** The spec only says that there is a value. */
const anything = () => ({ is: 'mixed', kinds: new Set(['text', 'number', 'boolean', 'object', 'list']), item: { is: 'mixed', kinds: new Set(['text', 'number', 'boolean', 'object']) } });

const scalarKind = schema => (schema.type === 'boolean' ? 'boolean' : schema.type === 'string' ? 'text' : 'number');

/** The kinds of value something can be, as in a mixed one. A list that is no plain list stays JSON. */
function kindsIn(kind) {
  switch (kind.is) {
    case 'scalar': return { kinds: [scalarKind(kind.schema)] };
    case 'mixed': return { kinds: [...kind.kinds], item: kind.item, reason: kind.kinds.has('object') ? FREE : null };
    case 'list': {
      const inner = kindsIn(kind.item);
      const plain = !inner.kinds.includes('list');
      return plain ? { kinds: ['list'], item: { is: 'mixed', kinds: new Set(inner.kinds) } } : { kinds: ['object'], reason: NESTED };
    }
    default: return { kinds: ['object'], reason: WHOLE };
  }
}

/** One kind for an attribute that several forms declare differently. */
function merge(doc, ways) {
  const kinds = ways.map(w => kindOf(doc, w));
  if (kinds.length === 1) return kinds[0];
  const description = kinds.find(k => k.description)?.description ?? '';
  if (kinds.every(k => k.is === 'scalar') && new Set(kinds.map(k => scalarKind(k.schema))).size === 1) {
    const schemas = kinds.map(k => k.schema);
    const same = key => (new Set(schemas.map(s => JSON.stringify(s[key]))).size === 1 ? schemas[0][key] : undefined);
    const type = same('type') ?? (scalarKind(schemas[0]) === 'number' ? 'number' : schemas[0].type);
    const all = schemas.every(s => Array.isArray(s.enum));
    return { is: 'scalar', description, schema: { type, format: same('format'), enum: all ? [...new Set(schemas.flatMap(s => s.enum))] : undefined } };
  }
  if (kinds.every(k => k.is === 'object')) {
    return { is: 'object', of: kinds.flatMap(k => k.of), names: [...new Set(kinds.flatMap(k => k.names))], description };
  }
  if (kinds.every(k => k.is === 'list') && kinds.every(k => k.item.is === 'object')) {
    const minItems = kinds.every(k => k.minItems) ? Math.min(...kinds.map(k => k.minItems)) : null;
    const of = kinds.flatMap(k => k.item.of);
    return { is: 'list', minItems, description, item: { is: 'object', of, names: [...new Set(kinds.flatMap(k => k.item.names))] } };
  }
  const each = kinds.map(kindsIn);
  const items = each.filter(e => e.item).flatMap(e => [...e.item.kinds]);
  const all = new Set(each.flatMap(e => e.kinds));
  if (all.size === 1 && all.has('list')) return { is: 'list', minItems: null, description, item: single(new Set(items)) };
  const reason = [...new Set(each.map(e => e.reason).filter(Boolean))].join('; ') || null;
  return { is: 'mixed', kinds: all, item: items.length ? { is: 'mixed', kinds: new Set(items) } : null, description, reason };
}

/** A set with one plain kind is that kind. */
function single(kinds) {
  const [only] = kinds;
  if (kinds.size === 1 && only !== 'object') return { is: 'scalar', schema: { type: { text: 'string', number: 'number', boolean: 'boolean' }[only] } };
  return { is: 'mixed', kinds };
}

/* ── the tree ────────────────────────────────────────────────────────── */

const legal = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
/** An attribute as an identifier: `@foo` and `NB-IoT` are legal in JSON only. */
export const memberName = wire => (wire.startsWith('@') ? `at${pascal(wire)}` : legal.test(wire) ? wire : camel(wire));

const identity = names => names.map(n => n ?? '?').sort().join('|');

/**
 * The tree of one resource.
 *
 * node: { names, forms, path, description, required, values, mixed, objects, lists, nest, refused, reference }
 *   values   plain attributes, and those the spec gives no shape (json)
 *   mixed    attributes whose kind of value differs
 *   objects  { wire, name, node }
 *   lists    { wire, name, minItems, node } or { …, item } for a list of plain values
 *   nest     { wire, name, minItems }: the rows of this node that are inside of another one
 *   refused  attributes the spec has here, but that are only kept with the record itself
 */
export function normalTree(doc, name, { dbTarget = 'postgres', resources = [name] } = {}) {
  const at = `#/${doc.components ? 'components/schemas' : 'definitions'}/${name}`;
  return new Tree(doc, dbTarget, resources).node([{ $ref: at }], [name], name, []);
}

class Tree {
  constructor(doc, dbTarget, resources) {
    this.doc = doc;
    this.dbTarget = dbTarget;
    this.schemas = doc.components?.schemas ?? doc.definitions ?? {};
    this.resources = new Set(resources);
  }

  /** above: the identities of the nodes this one is in, the nearest last. */
  node(schemas, names, path, above) {
    const forms = schemas.flatMap(s => formsOf(this.doc, s, new Set()));
    const { attributes, required } = together(forms);
    return this.fill({ names, path, required, description: forms[0]?.description ?? '' }, attributes, [...above, identity(names)]);
  }

  fill(base, attributes, here) {
    const node = { ...base, values: [], mixed: [], objects: [], lists: [], nest: null, refused: [] };
    const self = here[here.length - 1];
    for (const [wire, ways] of attributes) {
      const kind = merge(this.doc, ways);
      const attribute = { wire, name: memberName(wire), description: kind.description ?? '' };
      if (kind.is === 'scalar') {
        node.values.push({ ...attribute, ...this.scalar(wire, kind.schema) });
      } else if (kind.is === 'object') {
        node.objects.push({ ...attribute, names: kind.names, node: this.below(kind, `${node.path}.${wire}`, here) });
      } else if (kind.is === 'mixed') {
        this.mixed(node, attribute, kind);
      } else if (kind.item.is === 'object') {
        const list = { ...attribute, names: kind.item.names, minItems: kind.minItems };
        // a resource is never a row inside of another one: its copies get a table of their own
        if (identity(kind.item.names) === self && here.length > 1 && !node.nest) node.nest = list;
        else node.lists.push({ ...list, node: this.below(kind.item, `${node.path}.${wire}`, here) });
      } else if (kind.item.is === 'list' || (kind.item.is === 'mixed' && kind.item.kinds.has('list'))) {
        node.values.push({ ...attribute, tsType: 'any[]', column: jsonColumn(this.dbTarget), json: 'array', reason: NESTED });
      } else {
        node.lists.push({ ...attribute, minItems: kind.minItems, item: this.item(wire, kind.item) });
      }
    }
    return node;
  }

  /** An object or an element of a list: in full, or as a reference where it repeats. */
  below(kind, path, here) {
    const id = identity(kind.names);
    const again = here.indexOf(id);
    // the resource itself directly in itself: here[0] is its table, which only has records
    if (again < 0 || (again === 0 && here.length === 1)) return this.node(kind.of, kind.names, path, here);
    const forms = kind.of.flatMap(s => formsOf(this.doc, s, new Set()));
    const { attributes } = together(forms);
    // what only says how two things are related is kept once more; what it leads to is the reference
    const twice = here.indexOf(id, again + 1) > 0;
    if (!twice && !this.canBeReferredTo(kind, forms, attributes)) return this.node(kind.of, kind.names, path, here);
    return this.reference(kind, forms, attributes, path, here);
  }

  /** Whether there is something like a reference to it: a resource, or what the spec has one for. */
  canBeReferredTo(kind, forms, attributes) {
    return attributes.has('id') && (attributes.has('@referredType') || forms.some(f => /Ref$/.test(f.name ?? ''))
      || kind.names.some(n => this.resources.has(n) || this.schemas[`${String(n).replace(/(Ref)?(OrValue)?$/, '')}Ref`]));
  }

  /** What the spec itself has for a reference to it, else id, href and name. */
  reference(kind, forms, attributes, path, here) {
    const own = forms.filter(f => /Ref$/.test(f.name ?? ''));
    const kept = own.length ? together(own).attributes : new Map([...attributes].filter(([wire]) => REFERENCE.includes(wire) || TRAILER.has(wire)));
    const plain = new Map([...kept].filter(([, ways]) => merge(this.doc, ways).is === 'scalar'));
    const names = own.length ? [own.map(f => f.name).join('Or')] : [`${String(kind.names[0]).replace(/(Ref)?(OrValue)?$/, '')}Ref`];
    const node = this.fill({ names, path, required: [], description: '', reference: identity(kind.names) }, plain, [...here, `ref:${identity(kind.names)}`]);
    node.refused = [...attributes.keys()].filter(wire => !plain.has(wire));
    return node;
  }

  scalar(wire, schema) {
    const mapped = mapScalar(wire, schema, this.dbTarget);
    // the content of a file is as long as the file
    const long = schema.type === 'string' && ['base64', 'byte', 'binary'].includes(schema.format);
    return { tsType: mapped.tsType, column: long ? { type: 'text' } : mapped.column, enumValues: mapped.enumValues };
  }

  /** An element of a list of plain values. */
  item(wire, kind) {
    if (kind.is === 'scalar') return this.scalar(wire, kind.schema);
    return { kinds: kind.kinds.size > 1 && kind.kinds.has('object') ? KINDS : KINDS.filter(k => kind.kinds.has(k)) };
  }

  mixed(node, attribute, kind) {
    if (kind.kinds.size === 1 && kind.kinds.has('object')) {
      node.values.push({ ...attribute, tsType: 'Record<string, any>', column: jsonColumn(this.dbTarget), json: 'object', reason: FREE });
      return;
    }
    // "A text, a number, an object, …" means: whatever fits. A spec that forgets one of them (the
    // Boolean characteristic, in several) does not get another table for it.
    const open = kind.kinds.has('object') || kind.kinds.has('list');
    node.mixed.push({ ...attribute, kinds: open ? KINDS : KINDS.filter(k => kind.kinds.has(k)), list: open ? KINDS : null, reason: kind.reason ?? FREE });
  }
}
