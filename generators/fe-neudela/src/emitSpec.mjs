// emitSpec.mjs — `tmfgen fe-spec --ui neudela`: the IR of a TMF component, or of a domain definition,
// → neudela-fe/v1 spec (the `app` block). What only a domain says is in domainPages.mjs.
//
// Derives every page from the IR with the patterns the neudela template already has (list card,
// LOV-only relations, create + edit dialog, record page with one tab per embedded list, event hub,
// Overview). Form controls: text / textarea, checkbox, date, enum, number, JSON, a LOV picker per
// relation (lists and single refs, with their own attributes such as `role`), a group per object
// (TimePeriod, Money, larger ones collapsed), and one level of nested list inside a list item.
// Anything else (deeper lists, a list the OAS gives no schema) is NOT given an invented input: it
// is left out of the form and reported as a warning, and a resource whose REQUIRED attributes
// cannot all be entered gets no create button. The record page shows every attribute of the
// response (tools/neudela-coverage.mjs measures both). Domain copy that needs a human
// (hero text, special overview blocks, seed data) comes from an overrides file, deep-merged on
// top: objects merge key by key, arrays and scalars replace, `null` deletes (see mergeOverrides).
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import crypto from 'node:crypto';
import yaml from 'js-yaml';
import { identifierOf, looseField } from '../../shared/ir/domain.mjs';
import { FIELDS } from '../template/files/tools/layoutRegistry.mjs';
import {
  AUTOMATIC, BOOL, DATE, DAY, DOMAIN, EDITABLE, ENUM, FORMABLE, INTEGER, JSONF, LONG, MANAGED, NUMBER, RAW_ID, STRING, T, TECHNICAL, TIME,
  attributeFact, cap, inside, jsonTypeOf, kebab, labelOf, labelled, lastWord, listNames, lowerFirst, lowerWords, namesOf, pluralPhrase, pluralWord, shownAs, speakOf,
  spoken, titleCase, typedId, typedIdHelp, valueLabel, valueLabels, wire, words,
} from './attributes.mjs';
import { actionsOf, apartBy, builderLists, domainDetail, domainIcon, domainList, relatedOf, rowActions, screensOf, takesSteps, titleOf, withWords } from './domainPages.mjs';
import { pageIcon } from './layout.mjs';
import { an } from './words.mjs';
import { yamlLiteral } from './yamlLiteral.mjs';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REGISTRY = yaml.load(fs.readFileSync(path.join(here, '..', 'registry', 'ref-registry.yaml'), 'utf8'));
export const DEFAULT_FIELD_POLICY = path.join(here, '..', 'registry', 'field-policy.yaml');

const refKey = (cls) => lowerFirst(cls.replace(/Ref$/, ''));
const HUMAN_EVENT = { AttributeValueChange: 'Attribute value change', Create: 'Create', Delete: 'Delete', StateChange: 'State change' };
/** Descriptions of the OAS that say nothing about the thing itself. */
const GENERIC_DESC = /^Base (entity|extensible) schema|^REST resource|^A managed .* resource$|^This resource is used to/i;

// dialog layout: what the record is called, then short fields (they pair up in two columns), then
// checkboxes, then text areas; repeatable lists stay last. The payload keeps the OAS order.
const FIELD_RANK = { text: 0, url: 0, enum: 0, date: 0, datetime: 0, time: 0, number: 0, ref: 0, boolean: 1, textarea: 2, json: 2, group: 2, repeatable: 3 };
/** In a domain form what the record belongs to comes right after its name. */
const formRank = (f) => (f.name === 'name' ? -1 : DOMAIN && f.kind === 'ref' && f.required ? -0.5 : FIELD_RANK[f.kind]);

/** Stable UUID-shaped id (same as the template's mock). */
function seedId(kind, index) {
  const h = crypto.createHash('sha1').update(`${kind}-${index}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** What an item of a list in the spec is called: a form field, a tab, a menu page, a mock resource… */
const itemId = (x) => x?.name ?? x?.key ?? x?.tab ?? x?.page ?? x?.path ?? x?.title ?? x?.block;

/**
 * Deep merge: objects key by key, arrays/scalars replace, null deletes. An object over a list
 * changes single items by name — `fields: { status: { label: State } }` — and keeps the others.
 */
export function mergeOverrides(base, over) {
  if (over === undefined) return base;
  if (over === null) return undefined;
  if (Array.isArray(base) && typeof over === 'object' && !Array.isArray(over)) {
    const unknown = Object.keys(over).filter((k) => !base.some((x) => itemId(x) === k));
    if (unknown.length) throw new Error(`overrides: no item ${unknown.map((k) => `"${k}"`).join(', ')} (known: ${base.map(itemId).join(', ')})`);
    return base.map((x) => mergeOverrides(x, over[itemId(x)])).filter((x) => x !== undefined);
  }
  if (Array.isArray(over) || typeof over !== 'object' || base === null || typeof base !== 'object' || Array.isArray(base)) return over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const m = mergeOverrides(base[k], v);
    if (m === undefined) delete out[k];
    else out[k] = m;
  }
  return out;
}

/** The overrides that turn `base` into `target` (inverse of mergeOverrides). */
export function diffOverrides(base, target) {
  if (JSON.stringify(base) === JSON.stringify(target)) return undefined;
  if (Array.isArray(target) || typeof target !== 'object' || target === null || typeof base !== 'object' || base === null || Array.isArray(base)) return target;
  const out = {};
  for (const k of Object.keys(base)) if (!(k in target)) out[k] = null;
  for (const [k, v] of Object.entries(target)) {
    const d = diffOverrides(base[k], v);
    if (d !== undefined) out[k] = d;
  }
  return Object.keys(out).length ? out : undefined;
}

// ── resource model ──

function resourceModel(ir, r, warnings) {
  const { label, plural, Title, Plural } = namesOf(r);
  const scalars = r.fields.filter((f) => f.kind === 'scalar');
  const has = (n) => scalars.some((f) => f.name === n);
  const subs = (r.subResources ?? []).filter((s) => !builderLists(r).includes(s.propertyName));
  const createProps = new Set(r.createShape?.properties ?? []);
  const required = new Set(r.createShape?.required ?? []);
  for (const f of r.fields.filter((x) => !MANAGED(x) && !AUTOMATIC(x))) {
    if (f.kind === 'scalar' && createProps.has(f.name) && RAW_ID.test(f.name)) {
      if (typedId(r.name, f, required.has(f.name))) {
        if (!DOMAIN) warnings.push(`${r.name}.${f.name}: an id without a *Ref schema (no LOV possible) — typed by hand, per the field policy`);
      } else {
        warnings.push(`${r.name}.${f.name}: an id without a *Ref schema — no LOV can back it, and the field policy keeps it out of the create form${required.has(f.name) ? ' (REQUIRED by the OAS: allow it in the field policy or creating will fail)' : ''}`);
      }
    } else if (!FORMABLE(f, r.name, required.has(f.name)) && createProps.has(f.name)) {
      warnings.push(`${r.name}.${f.name}: ${f.enumValues ? 'enum' : f.tsType ?? f.kind} field has no form control in the neudela template yet — left out of the create form${required.has(f.name) ? ' (REQUIRED by the OAS: creating will fail until it is designed)' : ''}`);
    }
  }
  for (const fr of plainObjects(r)) {
    if (createProps.has(fr.name) && !objectColumns(fr, required.has(fr.name)).length) {
      warnings.push(`${r.name}.${fr.name}: ${fr.targetRef} has no attribute a user could fill in — left out of the create form`);
    }
  }
  const references = [
    ...refObjects(r).map((fr) => ({ name: fr.name, targetRef: fr.targetRef, named: fr.columns.some((c) => c.sourceProp === 'name') })),
    ...ownReferences(r).map((fr) => ({ ...fr, named: ir.resources.find((x) => x.name === r.resourceRefs.find((y) => y.name === fr.name).targetResource)?.fields.some((f) => f.name === 'name') ?? false })),
  ];
  return { r, label, plural, Title, Plural, scalars, has, subs, required, createProps, references, objects: plainObjects(r), editable: editable(r), title: DOMAIN ? titleOf(ir, r) : has('name') ? ['name'] : [] };
}

/** A class that only points at a record (the OAS name says so): *Ref / *RefOrValue. */
const REF_TARGET = (cls) => /Ref$|RefOrValue$/.test(cls ?? '');
const refClassOf = (cls) => cls.replace(/OrValue$/, '');
const refObjects = (owner) => (owner.flattenedRefs ?? []).filter((fr) => REF_TARGET(fr.targetRef));
const plainObjects = (owner) => (owner.flattenedRefs ?? []).filter((fr) => !REF_TARGET(fr.targetRef));

/**
 * Who answers for a referenced class. One that points at a resource of this very API
 * (ProductSpecificationRef, BundledProductOffering, ProductOfferingRelationship, AlarmRefOrValue)
 * is looked up there, with the app's own connection; others come from registry/ref-registry.yaml.
 */
function relationsOf(ir) {
  const own = new Map(ir.resources.filter((r) => r.operations.list && !r.nested).map((r) => [r.specName ?? r.name, r]));
  const used = new Map();
  const target = (cls) => {
    const bare = cls.replace(/Ref(OrValue)?$/, '');
    const names = [bare, bare.replace(/Relationship$/, ''), bare.replace(/^Bundled/, ''), bare.replace(/^Bundled|Relationship$/g, '')];
    return names.map((n) => own.get(n)).find(Boolean) ?? null;
  };
  return {
    /** Lookup key → { cls, own }, in order of first use. */
    used,
    /** The resource of this API behind a class, or null. */
    target,
    known: (cls) => !!target(cls) || !!REGISTRY.refs[refClassOf(cls)],
    /** Notes that a form picks this class (only the records that are like `where`); returns its lookup key and the payload node of a pick. */
    use(name, cls, where = {}) {
      const type = refClassOf(cls);
      const resource = target(cls);
      const narrowed = Object.entries(where).flat().map((x) => words(String(x)).map(cap).join('').replace(/\W/g, '')).join('');
      const key = `${resource ? resource.camelName : refKey(type)}${narrowed}`;
      if (!used.has(key)) used.set(key, { cls: type, own: resource, where });
      return {
        lookup: key,
        node: {
          lovRef: name,
          type,
          referredType: resource ? resource.specName ?? resource.name : type.replace(/Ref$/, ''),
          // the picker shows some other text for a record that has no name: that is not its name
          ...(resource && !resource.fields.some((f) => f.name === 'name') ? { idOnly: true } : {}),
        },
      };
    },
  };
}

/** The single relations the IR resolved to a resource of this API, shaped like the other references. */
const ownReferences = (r) => (r.resourceRefs ?? []).map(({ name, targetResource, refSchema, label, where, choice }) => ({
  name, targetRef: refSchema ?? `${targetResource}Ref`, own: true, ...(label ? { label } : {}), ...(where ? { where } : {}), ...(choice ? { choice: choiceConfig(r, choice) } : {}),
}));

/** What the service is asked for when a relation is chosen; those to choose before it go by their labels. */
function choiceConfig(r, { with: others, first }) {
  const named = first.map((name) => ({ name, label: spoken(r.resourceRefs.find((x) => x.name === name)) }));
  const kept = others.filter((name) => isMine(r, name));
  return { of: r.pathSegment, with: others, ...(named.length ? { first: named } : {}), ...(kept.length ? { kept } : {}) };
}

/** What a record is called in a picker: its name, else its description, else its first texts. */
function labelFields(r) {
  const texts = r.fields.filter((f) => STRING(f) && !RAW_ID.test(f.name)).map((f) => f.name);
  const best = ['name', 'description'].find((n) => texts.includes(n));
  return best ? [best] : texts.slice(0, 3);
}

/** A list of references (the IR sees no attributes behind some *Ref classes). */
const isReference = (s) => s.refLike || (/Ref$/.test(s.itemRef) && !s.fields.length);
/** A list whose elements are picked, not typed: references, and *RefOrValue when someone answers for it. */
const isRefList = (s, relations) => isReference(s) || (/RefOrValue$/.test(s.itemRef) && relations.known(s.itemRef));
/** What every reference has; anything else on it (role, relationshipType, validFor) is an attribute of the relation. */
const REF_PARTS = new Set(['id', 'refId', 'href', 'name', 'version', 'referredType']);
const relationAttributes = (s) => (s.refLike ? s.fields.filter((f) => !REF_PARTS.has(f.name) && !TECHNICAL(f)) : []);

const entryScalars = (sub) => sub.fields.filter((f) => EDITABLE(f, sub.className, (sub.requiredFields ?? []).includes(f.name)));

// ── page configs ──

function listConfig(ir, m, opts) {
  const { r, label, plural, Title, Plural } = m;
  const columns = [{ key: 'id', label: 'ID', width: 170, sortable: true, render: 'id-link' }];
  const rowFrom = { id: { path: 'id' } };
  if (m.has('name')) {
    columns.push({ key: 'name', label: 'Name', width: 200, sortable: true, render: 'primary' });
    rowFrom.name = { path: 'name' };
  }
  const flexible = m.has('description') ? 'description' : (!m.has('name') && labelFields(r)[0]) || m.scalars.find((f) => STRING(f) && f.name !== 'name')?.name;
  if (flexible) {
    columns.push({ key: flexible, label: cap(lowerWords(flexible)), sortable: true, render: 'ellipsis' });
    rowFrom[flexible] = { path: flexible };
  }
  const badgeSub = m.subs.find((s) => s.refLike) ?? m.subs[0];
  let badgeKey;
  if (badgeSub) {
    badgeKey = `${badgeSub.propertyName}Count`;
    const noun = lowerWords(badgeSub.propertyName);
    columns.push({ key: badgeKey, label: titleCase(pluralPhrase(noun)), width: 120, render: 'count-badge', badge: { icon: 'ScrollText', one: noun, many: pluralPhrase(noun) } });
    rowFrom[badgeKey] = { count: badgeSub.propertyName };
  }
  const updated = opts.timestamps || m.has('lastUpdate');
  if (updated) {
    columns.push({ key: 'lastUpdate', label: 'Last Update', width: 190, sortable: true, render: 'datetime-stack' });
    rowFrom.lastUpdate = { path: 'lastUpdate' };
  }
  // fixed table layout needs exactly one flexible column: the name, else the id
  if (!flexible) delete (columns.find((c) => c.key === 'name') ?? columns[0]).width;

  const sortOptions = columns.filter((c) => c.sortable && c.key !== 'id').map((c) => ({ key: c.key, label: c.label }));
  sortOptions.push({ key: 'id', label: 'ID' });
  const filterFields = [{ key: 'id', label: 'ID', type: 'text' }];
  for (const f of m.scalars.filter(STRING)) filterFields.push({ key: f.name, label: labelOf(f.name), type: 'text' });
  for (const s of m.subs.filter((x) => x.refLike)) {
    filterFields.push({ key: s.propertyName, label: titleCase(pluralPhrase(lowerWords(s.propertyName))), type: 'text', list: s.propertyName, param: 'name', placeholder: T.nameOf(cap(lowerWords(s.propertyName))) });
  }
  for (const fr of m.references.filter((x) => x.named && (!x.own || opts.backend === 'go'))) {
    filterFields.push({ key: fr.name, label: labelOf(fr.name), type: 'text', param: `${fr.name}.name`, placeholder: T.nameOf(labelOf(fr.name)) });
  }
  for (const f of m.scalars.filter(DATE)) filterFields.push({ key: f.name, label: titleCase(lowerWords(f.name)), type: 'date' });
  if (opts.timestamps && !m.has('lastUpdate')) filterFields.push({ key: 'lastUpdate', label: 'Last Update', type: 'date' });

  // not shown unless a layout picks them (spec/layout.yaml of the app)
  const optionalColumns = [
    ...m.scalars.filter((f) => !(f.name in rowFrom) && /^[a-z]\w*$/.test(f.name) && f.name !== 'href').map((f) => ({
      key: f.name,
      label: labelOf(f.name),
      sortable: true,
      ...(DATE(f) ? { width: 190, render: 'datetime-stack', from: { path: f.name } }
        : BOOL(f) ? { width: 110, render: 'primary-plain', empty: 'em-dash', from: { yesNo: f.name } }
          : ENUM(f) ? { width: 150, render: 'primary-plain', empty: 'em-dash', from: { path: f.name }, value: { oneOf: f.name, labels: valueLabels(f) } }
            : f.name === 'version' || NUMBER(f) ? { width: 110, render: 'mono-plain', empty: 'em-dash', from: { path: f.name } }
              : { width: 160, render: 'ellipsis', empty: 'em-dash', from: { path: f.name } }),
    })),
    ...m.references.map((fr) => ({ key: fr.name, label: labelOf(fr.name), width: 180, render: 'ellipsis', empty: 'em-dash', from: { pick: [`${fr.name}.name`, `${fr.name}.id`] } })),
    ...m.objects.filter((fr) => objectColumns(fr, false).length).map((fr) => ({ key: fr.name, label: labelOf(fr.name), width: 200, render: 'ellipsis', empty: 'em-dash', from: { summary: fr.name } })),
    ...m.subs.filter((s) => s.refLike).map((s) => ({
      key: s.propertyName,
      label: titleCase(pluralPhrase(lowerWords(s.propertyName))),
      width: 180,
      render: 'ellipsis',
      empty: 'em-dash',
      from: { join: s.propertyName, pick: ['name', 'id'], sep: ', ' },
    })),
  ];

  const nameKey = m.has('name') ? 'name' : 'id';
  const creatable = r.operations.create && !m.missing?.length;
  return {
    breadcrumb: [ir.meta.specTitle, Plural],
    title: Plural,
    subtitle: T.canDo({ create: creatable, edit: m.editable, remove: !!r.operations.delete }, plural),
    card: {
      title: Plural,
      description: !r.description || GENERIC_DESC.test(r.description) ? undefined : r.description,
      noun: [label, plural],
      minTableWidth: columns.length >= 5 ? 1000 : 860,
      buttonActionVariant: 'menu',
      rowLabel: nameKey,
      searchPlaceholder: T.searchBy(plural, nameKey === 'name' ? 'name' : 'ID'),
      searchParam: nameKey === 'name' ? 'name' : 'id',
      emptyTitle: T.noneYet(plural),
      emptyBody: creatable ? T.createFirst(T.newOne(Title)) : T.appearHere(cap(plural)),
      ...(creatable ? { primaryAction: { label: T.newOne(Title), icon: { icon: 'Plus', size: 16 } } } : {}),
      refresh: true,
      rowClick: 'open-detail',
    },
    rowFrom,
    columns,
    ...(optionalColumns.length ? { optionalColumns } : {}),
    sortOptions,
    filterFields,
    rowActions: rowActions(m, nameKey),
    mobileCard: {
      id: 'id',
      title: nameKey === 'name' ? 'name' : flexible ?? 'id',
      ...(badgeKey ? { badge: badgeKey } : {}),
      ...(flexible && nameKey === 'name' ? { subtitle: { path: flexible } } : {}),
      ...(updated ? { meta: { format: 'Updated {0}', args: [{ dateTime: 'lastUpdate', empty: '—' }] } } : {}),
    },
    ...(r.operations.delete ? {
      delete: {
        title: T.deleteTitle(label),
        strong: nameKey,
        text: T.deleteText,
        confirmLabel: T.delete,
        toast: T.deleted(cap(label)),
      },
    } : {}),
  };
}

/** PATCH is offered when the API has an update operation with an _MVO request schema. */
const isMine = (r, name) => !!r.resourceRefs?.some((x) => x.mine && x.name === name);
const editable = (r) => !!(r.operations.update && r.createShape && r.updateShape && !(DOMAIN && r.updateShape.properties.every((name) => isMine(r, name))));

/** The form fields an edit shows: those read by the payload attributes a PATCH may carry. */
function editFields(form) {
  const reads = (node) => node.from ?? node.array ?? node.lovRef ?? node.object;
  const owned = new Set(form.edit.payload.map((k) => reads(form.payload[k] ?? {})));
  return form.fields.map((f) => f.name).filter((n) => owned.has(n));
}

/** The edit block: the create form's payload attributes that the _MVO allows. */
function editConfig(m, fields, payload) {
  const { r, label, title } = m;
  const mvo = new Set(r.updateShape.properties);
  const attrs = Object.keys(payload).filter((k) => !('const' in payload[k]) && mvo.has(k));
  return {
    formId: `edit-${kebab(r.name)}-form`,
    title: T.editOf(title.map((path) => `{${path}}`).join(' · ') || label),
    description: T.onlyChanges,
    submitLabel: T.save,
    fields: editFields({ fields, payload, edit: { payload: attrs } }),
    payload: attrs,
    toast: T.updated(cap(label)),
    noChanges: T.noChanges,
  };
}

/** A label in the middle of a generated sentence. */
const within = (label) => (DOMAIN ? inside(label) : lowerFirst(label));

/**
 * The control + payload node of one scalar attribute (top level, group or list item):
 * checkbox, date, time, enum, number, JSON or text. `label` and `placeholder` default from the name.
 * Returns { field, node, guard? } — guard only for required ones a dialog checks before sending.
 */
function scalarControl(f, { req, label = labelled(f), owner, text = 'text', textareaHint }) {
  const opt = req ? {} : { omitEmpty: true };
  // of a domain definition: the first value the service would give, and what it says about the attribute
  const start = f.initial === undefined ? {} : { default: f.initial };
  const more = { ...start, ...(DOMAIN && f.description ? { helperText: f.description } : {}) };
  if (BOOL(f)) {
    // the description under the checkbox at the top level only: in a list item's grid it crowds the row
    return { field: { kind: 'boolean', name: f.name, label, ...(req ? { required: true } : {}), ...start, ...(f.description && owner ? { description: f.description } : {}) }, node: { from: f.name, ...opt } };
  }
  // "due at" is no thing to select
  const select = req ? { required: { message: DOMAIN && !f.label && !ENUM(f) ? T.isRequired(label) : T.pickOne(spoken(f)) } } : {};
  if (DATE(f) && DOMAIN) return { field: { kind: 'datetime', name: f.name, label, placeholder: T.pickDate, ...select, ...more }, node: { from: f.name, ...opt }, required: req };
  if (DATE(f)) return { field: { kind: 'date', name: f.name, label, placeholder: T.pickDate, ...select }, node: { from: f.name, ...opt }, required: req };
  if (DAY(f)) return { field: { kind: 'date', name: f.name, dayOnly: true, label, placeholder: T.pickDate, ...select, ...more }, node: { from: f.name, ...opt }, required: req };
  if (TIME(f)) return { field: { kind: 'time', name: f.name, label, placeholder: T.pickTime, ...select, ...more }, node: { from: f.name, ...opt }, required: req };
  if (ENUM(f)) {
    return {
      field: { kind: 'enum', name: f.name, label, placeholder: T.pick(spoken(f)), options: f.enumValues.map((v) => ({ value: String(v), label: valueLabel(f, v) })), ...select, ...more },
      node: { from: f.name, ...opt },
      required: req,
    };
  }
  const enter = req ? { required: { message: T.enter(within(label)) } } : {};
  if (NUMBER(f)) {
    return { field: { kind: 'number', name: f.name, label, placeholder: T.example(INTEGER(f) ? '1' : '1.5'), ...(INTEGER(f) ? { integer: true } : {}), ...enter, ...more }, node: { from: f.name, as: 'number', ...opt }, required: req };
  }
  if (JSONF(f)) {
    const jsonType = jsonTypeOf(f);
    return {
      field: { kind: 'json', name: f.name, label, placeholder: jsonType === 'array' ? '["…"]' : '{ "key": "value" }', jsonType, ...enter, helperText: `JSON ${jsonType === 'array' ? 'list' : 'object'}${f.description ? ` — ${f.description}` : ''}` },
      node: { from: f.name, as: 'json', ...opt },
      required: req,
    };
  }
  if (text === 'textarea' && (f.name === 'description' || LONG(f))) {
    return { field: { kind: 'textarea', name: f.name, label, placeholder: textareaHint ?? label, autoResize: true, minRows: 2, maxRows: 6, ...enter, ...textLimit(f), ...more }, node: { from: f.name, ...opt }, required: req };
  }
  const help = typedIdHelp(label);
  const manual = RAW_ID.test(f.name) ? { ...(help ? { helperText: help } : {}), manualId: true } : {};
  const own = f.unique && owner ? { unique: 'error' } : {};
  return { field: { kind: 'text', name: f.name, label, ariaLabel: label, placeholder: label, ...enter, ...textLimit(f), ...own, ...manual, ...more }, node: { from: f.name, ...opt }, required: req && !!owner };
}

/** What the column of a text attribute holds: the services answer a longer one with a database error (docs/neudela-be-gap.md, G23). */
const textLimit = (f) => (f.column?.type === 'varchar' && f.column.length ? { maxLength: f.column.length } : {});

/**
 * Dates that are the start and the end of one thing (startDateTime / endDateTime, requestedStartDate /
 * requestedCompletionDate): the end is not before the start, and comes after it in the form.
 */
function withPeriods(fields) {
  const dates = new Map(fields.filter((f) => ['date', 'datetime'].includes(f.kind)).map((f) => [f.name, f]));
  const out = [...fields];
  for (const start of dates.values()) {
    const ends = [['start', 'end'], ['Start', 'End'], ['start', 'completion'], ['Start', 'Completion']].map(([a, b]) => start.name.replace(a, b));
    const end = ends.filter((n) => n !== start.name).map((n) => dates.get(n)).find(Boolean);
    if (end?.kind !== start.kind) continue;
    out[out.findIndex((f) => f.name === end.name)] = { ...end, notBefore: { field: start.name, message: T.notBefore(within(end.label), within(start.label)) } };
    const at = (n) => out.findIndex((f) => f.name === n);
    if (at(start.name) > at(end.name)) out.splice(at(end.name), 0, ...out.splice(at(start.name), 1));
  }
  return out;
}

/** The same relation with the same attributes twice says nothing new. */
const distinct = (fields) => ({ uniqueBy: fields.map((f) => (f.kind === 'ref' ? `${f.name}.id` : f.name)) });

const META = new Set(['@type', '@baseType', '@schemaLocation']);
/** Up to this many attributes an object is shown open, side by side; a larger one is collapsed. */
const SMALL_OBJECT = 6;

/** The attributes of an object a user fills in. Its own id only when there is nothing else to say what it is. */
function objectColumns(fr, required) {
  const columns = (fr.columns ?? []).filter((c) => !META.has(c.sourceProp));
  const own = columns.filter((c) => !['id', 'href'].includes(c.sourceProp));
  return own.length || !required ? own : columns.filter((c) => c.sourceProp === 'id');
}

/** One object (TimePeriod, Money, TestCaseDefinition…) → a group of fields, or null when it has none. */
function objectGroup(fr, req) {
  const columns = objectColumns(fr, req);
  if (!columns.length) return null;
  const label = labelOf(fr.name);
  const item = (fr.columns ?? []).some((c) => c.sourceProp === '@type') ? { '@type': { const: fr.targetRef } } : {};
  const fields = columns.map((c) => {
    const plain = ['string', 'number', 'boolean', 'Date'].includes(c.tsType);
    const attribute = { kind: plain ? 'scalar' : 'json', name: c.sourceProp, tsType: c.tsType, column: c.column };
    const control = scalarControl(attribute, { req: false, label: labelOf(c.sourceProp) });
    item[c.sourceProp] = control.node;
    return c.sourceProp === 'id' ? { ...control.field, manualId: true } : control.field;
  });
  const large = columns.length > SMALL_OBJECT || fields.some((f) => f.kind === 'json');
  return {
    field: {
      kind: 'group',
      name: fr.name,
      label,
      hint: req ? T.required : T.optional,
      ...(req ? { required: { message: `Fill in at least one field of ${an(lowerFirst(label))}.` } } : {}),
      ...(large && !req ? { collapsed: true } : {}),
      fields: withPeriods(fields),
    },
    node: { object: fr.name, omitEmpty: true, item },
    keep: fields.map((f) => `${fr.name}.${f.name}`),
  };
}

/** A single relation (top level or in an entry): *Ref / *RefOrValue → LOV over the Ref. */
function refField(fr, req, relations) {
  const { lookup, node } = relations.use(fr.name, fr.targetRef, fr.where);
  // "granted by": one selects a person
  const noun = DOMAIN && !fr.label ? namesOf(relations.target(fr.targetRef)).label : spoken(fr);
  const required = req ? { required: { message: T.pickOne(noun) } } : {};
  return {
    field: { kind: 'ref', name: fr.name, lookup, label: labelled(fr, cap(lowerWords(fr.name))), placeholder: T.pick(DOMAIN ? noun : lastWord(fr.name)), ...required, ...(fr.choice ? { choice: fr.choice } : {}) },
    node,
  };
}

/** One element of a list of references: the picker, then the attributes the relation itself has. */
function refItem(s, relations, picker) {
  const { lookup, node } = relations.use(s.propertyName, s.itemRef);
  const req = new Set(s.requiredFields ?? []);
  // in a "product offering relationship" the user picks a product offering
  const target = relations.target(s.itemRef);
  const noun = lowerWords(target ? target.specName ?? target.name : s.propertyName);
  const extras = [
    ...relationAttributes(s).filter((f) => FORMABLE(f, s.className, req.has(f.name))).map((f) => ({ name: f.name, ...scalarControl(f, { req: req.has(f.name) }) })),
    ...(s.refLike ? refObjects(s) : []).map((fr) => ({ name: fr.name, ...refField(fr, req.has(fr.name), relations) })),
    ...(s.refLike ? plainObjects(s) : []).map((fr) => ({ name: fr.name, ...objectGroup(fr, false) })).filter((x) => x.field),
  ];
  return {
    fields: [
      { kind: 'ref', name: s.propertyName, lookup, label: cap(noun), placeholder: T.pick(noun), required: { message: T.pickOne(noun) }, ...picker },
      ...extras.map((x) => x.field),
    ],
    each: { ...node, ...(extras.length ? { with: Object.fromEntries(extras.map((x) => [x.name, x.node])) } : {}) },
  };
}

/** Two or three short fields of a list item share a row. */
const itemGrid = (fields) => {
  const short = fields.filter((f) => !['list', 'group'].includes(f.kind)).length;
  return short >= 3 ? { grid: 3 } : short === 2 ? { grid: 2 } : {};
};

/** The item fields + payload item of one embedded entry (list element), one list level deep. */
function entryItem(s, relations, warnings, owner, depth) {
  const Noun = cap(listNames(s).one);
  const req = new Set(s.requiredFields ?? []);
  const refs = refObjects(s);
  const strings = entryScalars(s);
  const typed = s.fields.filter((f) => !STRING(f) && FORMABLE(f, s.className, req.has(f.name)) && (!AUTOMATIC(f) || req.has(f.name)));
  // an entry that is little more than its references (a rule variable) makes no sense without them
  const link = strings.length <= 1 && !typed.length;
  const fields = [];
  const item = DOMAIN ? {} : { '@type': { const: s.className } };
  const keep = [];
  // payload item order: @type, scalars (OAS order), refs, lists — matches the OAS entry shape
  for (const f of s.fields) {
    if (strings.includes(f)) {
      keep.push(f.name);
      item[f.name] = { from: f.name, omitEmpty: true };
    } else if (typed.includes(f)) {
      const c = scalarControl(f, { req: req.has(f.name) });
      keep.push(f.name);
      item[f.name] = c.node;
    }
  }
  for (const fr of refs) {
    const c = refField(fr, link || req.has(fr.name), relations);
    fields.push(c.field);
    keep.push(`${fr.name}.id`);
    item[fr.name] = c.node;
  }
  // a lone text attribute is the entry's value (required); with several, only those the OAS (or the definition) requires
  const mustFill = new Set((strings.length === 1 && !DOMAIN ? strings : strings.filter((f) => req.has(f.name))).map((f) => f.name));
  for (const sc of strings) {
    if (mustFill.has(sc.name) && !(DOMAIN && LONG(sc))) {
      const label = labelled(sc);
      fields.push({ kind: 'value', name: sc.name, ...(sc.name === 'value' && !sc.label ? {} : { label }), ariaLabel: T.ofEntry(Noun, within(label)), placeholder: label, required: { message: T.enter(within(label)) }, ...textLimit(sc), ...(RAW_ID.test(sc.name) ? { manualId: true } : {}) });
    } else {
      fields.push(scalarControl(sc, { req: mustFill.has(sc.name), ...(DOMAIN ? { text: 'textarea' } : {}) }).field);
    }
  }
  for (const f of typed) fields.push(scalarControl(f, { req: req.has(f.name) }).field);
  for (const fr of plainObjects(s)) {
    const group = objectGroup(fr, req.has(fr.name));
    if (!group) continue;
    fields.push(group.field);
    keep.push(...group.keep);
    item[fr.name] = group.node;
  }
  for (const c of s.children ?? []) {
    if (depth >= 2) {
      warnings.push(`${owner}.${s.propertyName}.${c.propertyName}: a list nested more than one level is shown, not edited (an edit keeps it as it is)`);
      continue;
    }
    const { one: childNoun, many: childNouns, Many: Children } = listNames(c);
    const listName = `${c.propertyName}Items`;
    let sub;
    if (isRefList(c, relations)) {
      const picked = refItem(c, relations);
      sub = { fields: picked.fields, limits: distinct(picked.fields), node: { array: listName, keepWhen: [`${c.propertyName}.id`], omitEmpty: true, each: picked.each } };
    } else {
      const inner = entryItem(c, relations, warnings, `${owner}.${s.propertyName}`, depth + 1);
      if (!inner) continue;
      sub = { fields: inner.fields, node: { array: listName, keepWhen: inner.keep, omitEmpty: true, item: inner.item } };
    }
    fields.push({
      kind: 'list',
      name: listName,
      title: Children,
      emptyText: T.none(childNouns),
      addLabel: T.add(childNoun),
      ...sub.limits,
      item: { title: `${cap(childNoun)} {n}`, removeLabel: T.remove(childNoun), ...itemGrid(sub.fields), fields: sub.fields },
    });
    keep.push(listName);
    item[c.propertyName] = sub.node;
  }
  if (!fields.length) return null;
  return { fields: withPeriods(fields), item, keep };
}

/** A domain form with more fields than this has them side by side. */
const NARROW_FIELDS = 5;

function formConfig(ir, m, relations, warnings) {
  const { r, label } = m;
  const fields = [];
  const payload = DOMAIN ? {} : { '@type': { const: r.name } };
  const guard = [];
  // attributes in OAS order: scalars, JSON values, then single relations and objects
  for (const f of r.fields) {
    if (!m.createProps.has(f.name)) continue;
    if (AUTOMATIC(f)) {
      payload[f.name] = { now: true };
      continue;
    }
    if (MANAGED(f)) {
      // the service refuses a request without it, then stores its own
      if (m.required.has(f.name)) payload[f.name] = { const: '1.0' };
      continue;
    }
    if (!FORMABLE(f, r.name, m.required.has(f.name))) continue;
    const req = m.required.has(f.name);
    const c = scalarControl(f, { req, owner: r.name, text: 'textarea', textareaHint: DOMAIN && f.name !== 'description' ? undefined : T.whatFor(label) });
    fields.push(c.field);
    payload[f.name] = c.node;
    if (c.required) guard.push({ required: f.name, message: T.isRequired(labelled(f)) });
  }
  for (const fr of [...(r.flattenedRefs ?? []), ...ownReferences(r)]) {
    if (!m.createProps.has(fr.name) || isMine(r, fr.name)) continue; // whoever makes the record: the service knows
    const req = m.required.has(fr.name);
    if (fr.own && !relations.known(fr.targetRef)) {
      warnings.push(`${r.name}.${fr.name}: ${fr.targetRef} cannot be listed by any API — no picker, left out of the create form`);
      continue;
    }
    if (fr.own || REF_TARGET(fr.targetRef)) {
      const c = refField(fr, req, relations);
      fields.push(c.field);
      payload[fr.name] = c.node;
      if (req) guard.push({ required: `${fr.name}.id`, message: T.isRequired(labelled(fr, cap(lowerWords(fr.name)))) });
      continue;
    }
    const group = objectGroup(fr, req);
    if (!group) continue; // reported by resourceModel
    fields.push(group.field);
    payload[fr.name] = group.node;
  }
  for (const s of m.subs.filter((x) => m.createProps.has(x.propertyName))) {
    const { one: noun, many: nouns, Many: title } = listNames(s);
    const name = `${s.propertyName}Items`;
    const min = (s.minItems ?? 0) >= 1;
    // the API wants a required list to be there, even when it may be empty
    const omit = min || m.required.has(s.propertyName) ? {} : { omitEmpty: true };
    const list = {
      kind: 'repeatable',
      name,
      section: { title, ...(min ? { required: true } : {}), hint: T.optional },
      initialItems: min ? 1 : 0,
    };
    const itemText = { title: `${cap(noun)} {n}`, removeLabel: T.remove(noun), canRemove: min ? 'more-than-one' : 'always' };
    if (isRefList(s, relations)) {
      const picked = refItem(s, relations, min ? { groupRuleOnFirst: true } : {});
      fields.push({
        ...list,
        section: { ...list.section, hint: min ? `At least one, from the ${noun} catalogue` : T.optional },
        ...(min ? { minItems: { path: `${s.propertyName}.id`, message: `Select at least one ${noun}.` } } : { emptyText: T.none(nouns) }),
        ...distinct(picked.fields),
        item: { ...itemText, ...itemGrid(picked.fields), fields: picked.fields },
        addLabel: T.add(noun),
      });
      payload[s.propertyName] = { array: name, keepWhen: [`${s.propertyName}.id`], ...omit, each: picked.each };
      if (min) guard.push({ anyItem: name, path: `${s.propertyName}.id`, message: `At least one ${noun} with an ID is required` });
    } else {
      const entry = entryItem(s, relations, warnings, r.name, 1);
      if (!entry) continue;
      fields.push({
        ...list,
        section: { ...list.section, hint: min ? T.atLeastOne : T.optional },
        ...(min ? { minItems: { path: entry.keep, message: T.fillOne(noun) } } : { emptyText: T.none(nouns) }),
        // the same day twice in a list of days says nothing new
        ...(DOMAIN && entry.fields.length === 1 ? distinct(entry.fields) : {}),
        item: { ...itemText, ...itemGrid(entry.fields), fields: entry.fields },
        addLabel: T.add(noun),
      });
      payload[s.propertyName] = { array: name, keepWhen: entry.keep, ...omit, item: entry.item };
    }
  }
  m.missing = [...m.required].filter((k) => !(k in payload));
  if (m.missing.length) {
    warnings.push(`${r.name}: no create button — the API requires ${m.missing.join(', ')}, which no form control can enter`);
  }
  fields.sort((a, b) => formRank(a) - formRank(b));
  return {
    formId: `create-${kebab(r.name)}-form`,
    width: m.subs.length || fields.some((f) => f.kind === 'group') || (DOMAIN && fields.length > NARROW_FIELDS) ? 'wide' : 'narrow',
    title: T.create(label),
    description: T.requiredMark,
    submitLabel: T.create(label),
    validateOn: 'submit',
    fields: withPeriods(fields),
    guard,
    payload,
    toast: T.created(cap(label)),
    ...(m.editable ? { edit: editConfig(m, fields, payload) } : {}),
  };
}

function refCardFields(hasVersion) {
  return [
    { label: 'ID', value: { path: 'id' }, mono: true },
    ...(hasVersion ? [{ label: 'Version', value: { path: 'version' }, mono: true }] : []),
    { label: 'Type', value: { path: '@type' }, mono: true },
    { label: 'Base type', value: { path: '@baseType' }, mono: true },
    { label: 'Schema', value: { path: '@schemaLocation' }, mono: true },
    { label: 'Href', value: { path: 'href' }, mono: true },
  ];
}

/** Columns of an embedded list's table; more attributes than this start in the card view. */
const TABLE_COLUMNS = 6;

const objectFact = (fr) => ({ label: labelOf(fr.name), value: { summary: fr.name } });
const listFacts = (s) => (s.children ?? []).map((c) => ({ label: cap(pluralPhrase(lowerWords(c.propertyName))), value: { summary: c.propertyName } }));
const factColumn = (f) => {
  const value = shownAs(f);
  return { key: wire(f), label: labelOf(wire(f)), render: JSONF(f) ? 'ellipsis' : 'primary-plain', empty: 'em-dash', ...('path' in value ? {} : { value }) };
};
const summaryColumn = (name, label) => ({ key: name, label, render: 'ellipsis', empty: 'em-dash', value: { summary: name } });
/** Columns a layout may pick for the table of an embedded list, besides the ones it has by itself. */
const moreColumns = (s, columns, all) => {
  const more = [
    ...all,
    ...(s.children ?? []).map((c) => summaryColumn(c.propertyName, cap(pluralPhrase(lowerWords(c.propertyName))))),
    { key: 'id', label: 'ID', render: 'mono', empty: 'em-dash' },
    { key: s.refLike ? '@referredType' : '@type', label: 'Type', render: 'mono', empty: 'em-dash' },
  ].filter((c) => !columns.some((x) => x.key === c.key)).map(({ key, label, ...c }) => ({ key, label, width: 180, ...c }));
  return more.length ? { optionalColumns: more } : {};
};

function detailConfig(ir, m, opts) {
  const { r, label } = m;
  // what the page is called: the name, else what stands in for one (the page falls back to the id)
  const title = labelFields(r)[0] ?? 'id';
  const tabs = [{ key: 'overview', label: T.overview, icon: { icon: 'FileText', size: 15 } }];
  const collections = [];
  const stats = [];
  for (const s of m.subs) {
    const noun = lowerWords(s.propertyName);
    const nounPlural = pluralPhrase(noun);
    const icon = s.refLike ? 'ScrollText' : 'ListTree';
    tabs.push({ key: s.propertyName, label: titleCase(nounPlural), icon: { icon, size: 15 }, count: s.propertyName });
    stats.push({
      key: s.propertyName,
      label: cap(nounPlural),
      icon: { icon, size: 14 },
      value: { count: s.propertyName },
      hint: s.refLike
        ? { join: s.propertyName, pick: ['name', 'id'], sep: ', ', empty: 'None referenced' }
        : { ifAny: s.propertyName, then: T.recorded, else: `No ${nounPlural}` },
      goTo: s.propertyName,
      ariaLabel: { format: T.openTab(titleCase(nounPlural)), args: [{ plural: { count: s.propertyName }, one: noun, many: nounPlural }] },
    });
    if (isReference(s)) {
      const hasVersion = s.fields.some((f) => f.name === 'version');
      const extras = [
        ...relationAttributes(s).map(attributeFact),
        ...refObjects(s).map((fr) => ({ label: labelOf(fr.name), value: { pick: [`${fr.name}.name`, `${fr.name}.id`] } })),
        ...plainObjects(s).map(objectFact),
        ...listFacts(s),
      ];
      const page = opts.pageOf(s.itemRef);
      const columns = [
        { key: 'name', label: 'Name', render: 'primary', value: { pick: ['name', 'id'] }, ...page },
        { key: 'id', label: 'ID', width: 200, render: 'mono-muted' },
        ...(hasVersion ? [{ key: 'version', label: 'Version', width: 110, render: 'mono-plain', empty: 'em-dash' }] : []),
        ...relationAttributes(s).slice(0, 2).map((f) => ({ ...factColumn(f), width: 160 })),
      ];
      collections.push({
        tab: s.propertyName,
        source: s.propertyName,
        title: titleCase(nounPlural),
        count: { one: noun, many: nounPlural },
        search: { label: T.search(nounPlural), placeholder: T.search(nounPlural) },
        defaultView: 'card',
        card: { icon: { icon, size: 18 }, title: { pick: ['name', 'id'] }, subtitle: { pick: ['@referredType'], empty: cap(lowerWords(s.itemRef.replace(/Ref$/, ''))) }, fields: [...extras, ...refCardFields(hasVersion)], ...(page ? { to: page } : {}) },
        columns,
        ...moreColumns(s, columns, [
          ...relationAttributes(s).map(factColumn),
          ...refObjects(s).map((fr) => ({ key: fr.name, label: labelOf(fr.name), render: 'ref-stack', ...opts.pageOf(fr.targetRef) })),
          ...plainObjects(s).map((fr) => summaryColumn(fr.name, labelOf(fr.name))),
        ]),
      });
    } else {
      const refs = refObjects(s);
      const scal = entryScalars(s);
      const others = s.fields.filter((f) => !scal.includes(f) && !['refId', 'href', 'referredType'].includes(f.name));
      const objects = plainObjects(s);
      const first = refs[0];
      const named = scal.some((x) => x.name === 'name');
      // a rule variable is its reference; an order item only has some of its references filled in
      const link = first && scal.length <= 1 && !others.length;
      // an entry that is, or can be, a reference; else the one reference it is about
      const itself = REF_TARGET(s.itemRef) ? opts.pageOf(s.itemRef) : undefined;
      const inside = link && opts.pageOf(first.targetRef);
      const to = itself ?? (inside && { ...inside, at: first.name });
      const fields = [
        ...scal.map((sc) => ({ label: cap(lowerWords(sc.name)), value: { path: sc.name } })),
        ...others.map(attributeFact),
        ...objects.map(objectFact),
        ...listFacts(s),
        { label: 'Entry ID', value: { path: 'id' }, mono: true },
        { label: 'Entry type', value: { path: '@type' }, mono: true },
      ];
      refs.forEach((fr, i) => {
        if (i > 0) fields.push({ label: titleCase(lastWord(fr.name)), value: { path: `${fr.name}.name` } });
        fields.push({ refOf: fr.name, role: titleCase(lastWord(fr.name)) });
      });
      fields.push({ label: 'Entry href', value: { path: 'href' }, mono: true }, { label: 'Base type', value: { path: '@baseType' }, mono: true }, { label: 'Schema', value: { path: '@schemaLocation' }, mono: true });
      // a table stays readable up to a handful of columns; the card shows every attribute
      const all = [
        ...scal.map((sc) => ({ key: sc.name, label: cap(lowerWords(sc.name)), render: 'primary-plain', empty: 'em-dash', ...(sc.name === 'name' ? itself : {}) })),
        ...others.map(factColumn),
        ...objects.map((fr) => summaryColumn(fr.name, labelOf(fr.name))),
        ...refs.map((fr) => ({ key: fr.name, label: titleCase(lowerWords(fr.name)), render: 'ref-stack', ...opts.pageOf(fr.targetRef) })),
      ];
      const shown = [...all.filter((c) => c.key === 'name'), ...all.filter((c) => c.key !== 'name')].slice(0, TABLE_COLUMNS);
      const columns = all.length > TABLE_COLUMNS ? shown : all;
      const complete = columns.length === all.length && !(s.children ?? []).length;
      collections.push({
        tab: s.propertyName,
        source: s.propertyName,
        title: cap(nounPlural),
        count: { one: noun, many: nounPlural },
        search: { label: T.search(nounPlural), placeholder: T.search(nounPlural) },
        defaultView: complete && columns.length ? 'table' : 'card',
        card: {
          icon: { icon, size: 18 },
          title: link ? { pick: [`${first.name}.name`, `${first.name}.id`], empty: `${cap(noun)} {n}` }
            : named || first ? { pick: [...(named ? ['name'] : []), ...refs.map((fr) => `${fr.name}.name`)], empty: `${cap(noun)} {n}` } : { text: `${cap(noun)} {n}` },
          subtitle: { text: link ? cap(lowerWords(first.name)) : cap(noun) },
          fields,
          ...(to ? { to } : {}),
        },
        columns: columns.length
          ? columns.map((c, i) => (i === 0 && scal.length ? { key: c.key, label: c.label, width: 140, ...c } : c))
          : [{ key: 'id', label: 'ID', render: 'mono' }],
        ...moreColumns(s, columns.length ? columns : [{ key: 'id' }], all),
      });
    }
  }
  const updated = opts.timestamps || m.has('lastUpdate');
  if (updated) {
    stats.push({ key: 'updated', label: 'Last update', icon: { icon: 'Clock3', size: 14 }, value: { relativeTime: 'lastUpdate', empty: '—' }, hint: { dateTime: 'lastUpdate', empty: 'Not provided' } });
  }
  const refSub = m.subs.find((s) => s.refLike);
  // what the record says comes first; what it is to the API is in the side column
  const facts = [
    ...r.fields.filter((f) => !STRING(f) || !['name', 'description'].includes(f.name)).filter((f) => !(updated && f.name === 'lastUpdate')).map((f) => ({ ...attributeFact(f), path: f.name })),
    ...m.references.map((fr) => ({ label: labelOf(fr.name), path: fr.name, value: { pick: [`${fr.name}.name`, `${fr.name}.id`] }, ...opts.pageOf(fr.targetRef) })),
    ...m.objects.map((fr) => ({ ...objectFact(fr), path: fr.name })),
  ].map(({ label: text, path: from, value, ...page }) => ({ label: text, path: from, ...('path' in value ? {} : { value }), ...page }));
  const main = facts.length ? [{ block: 'key-value', title: T.details, wide: true, items: facts }] : [];
  if (refSub) main.push({
    block: 'entity-rows',
    title: titleCase(pluralPhrase(lowerWords(refSub.propertyName))),
    source: refSub.propertyName,
    viewAll: { label: `View all ${pluralPhrase(lowerWords(refSub.propertyName))}`, goTo: refSub.propertyName },
    emptyText: `No ${pluralPhrase(lowerWords(refSub.propertyName))}.`,
    icon: { icon: 'ScrollText', size: 16 },
    itemTitle: { pick: ['name', 'id'] },
    subtitle: { parts: [{ expr: { path: 'version' }, format: 'Version {0}' }, { expr: { pick: ['@referredType', '@type'] } }], sep: ' · ' },
    meta: 'id',
    ...(opts.pageOf(refSub.itemRef) ? { to: opts.pageOf(refSub.itemRef) } : {}),
  });
  const aside = [];
  if (updated) {
    aside.push({ block: 'timeline', title: 'Timeline', items: [
      { key: 'updated', path: 'lastUpdate', icon: { icon: 'History', size: 14 }, title: 'Last updated' },
      ...(opts.timestamps ? [{ key: 'created', path: 'createdDate', icon: { icon: 'CalendarPlus', size: 14 }, title: 'Created' }] : []),
    ] });
  }
  aside.push({ block: 'key-value', title: 'Record', items: [
    { label: 'ID', path: 'id', mono: true },
    { label: 'Type', path: '@type', mono: true },
    { label: 'Base type', path: '@baseType', mono: true },
    { label: 'Schema', path: '@schemaLocation', mono: true },
    { label: 'API href', path: 'href', mono: true, link: true },
  ] });
  return {
    idPrefix: kebab(lastWord(r.name)),
    tabsAriaLabel: T.sections,
    breadcrumbRoot: m.Plural,
    header: { title, recordId: 'id', ...(m.has('description') && title !== 'description' ? { description: 'description' } : {}) },
    loadingText: T.loading(label),
    notFound: { title: T.notFound(cap(label)), alertTitle: `There is no ${label} with the ID {id}`, alertDescription: 'It may have been deleted, or the link is incomplete.' },
    tabs,
    overview: { stats: { label: T.summaryOf(cap(label)), items: stats }, main, aside },
    collections,
  };
}

/** The generated NestJS service also answers GET /hub/{id}; the Go one only lists subscriptions, and the list has all there is to them. */
function hubConfig(ir, primary, opts) {
  const n = ir.meta.tmfNumber;
  const opens = opts.backend !== 'go';
  return {
    list: {
      breadcrumb: [ir.meta.specTitle, 'Event Hub'],
      title: 'Event Hub Subscriptions',
      subtitle: 'Other systems that are told when something changes here.',
      card: {
        title: 'Subscriptions',
        description: undefined,
        noun: ['subscription', 'subscriptions'],
        minTableWidth: 860,
        buttonActionVariant: 'menu',
        rowLabel: 'callback',
        searchPlaceholder: 'Search by callback URL',
        searchParam: 'callback',
        emptyTitle: 'No event subscriptions yet',
        emptyBody: `Add a listener with “New Subscription” to receive TMF${n} events.`,
        primaryAction: { label: 'New Subscription', icon: { icon: 'Plus', size: 16 } },
        refresh: true,
        rowClick: opens ? 'open-detail' : 'none',
      },
      rowFrom: { id: { path: 'id' }, callback: { path: 'callback' }, query: { path: 'query' } },
      columns: [
        { key: 'id', label: 'ID', width: 170, sortable: true, render: 'mono-muted' },
        { key: 'callback', label: 'Callback URL', sortable: true, render: 'primary' },
        { key: 'query', label: 'Query Filter', width: 320, render: 'mono', empty: { text: 'All events' } },
      ],
      sortOptions: [{ key: 'callback', label: 'Callback URL' }, { key: 'id', label: 'ID' }],
      filterFields: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'callback', label: 'Callback URL', type: 'text' },
        { key: 'query', label: 'Query Filter', type: 'text', placeholder: 'e.g. CreateEvent' },
      ],
      rowActions: [
        ...(opens ? [{ key: 'view', label: 'View details', ariaLabel: 'View subscription {callback}', icon: { icon: 'Eye', size: 16 }, tone: 'brand', action: 'open-detail' }] : []),
        { key: 'remove', label: 'Remove', ariaLabel: 'Remove subscription {callback}', icon: { icon: 'Trash2', size: 16 }, tone: 'danger', action: 'confirm-delete' },
      ],
      mobileCard: { id: 'id', title: 'callback', subtitle: { path: 'query', empty: 'All events' } },
      delete: { title: 'Remove subscription?', strong: 'callback', strongClassName: 'lab-break', text: 'will stop receiving events.', confirmLabel: 'Remove', toast: 'Subscription removed' },
    },
    form: {
      formId: 'create-hub-form',
      width: 'narrow',
      title: 'Create event subscription',
      description: `The callback URL receives a POST for every matching TMF${n} event.`,
      submitLabel: 'Subscribe',
      validateOn: 'touched',
      fields: [
        { kind: 'url', name: 'callback', label: 'Callback URL', ariaLabel: 'Callback URL', placeholder: 'https://your-server.com/webhook', required: { message: 'Callback URL is required.' }, maxLength: 1000, pattern: { message: 'Enter a full http(s) URL, e.g. https://your-server.com/webhook' } },
        { kind: 'textarea', name: 'query', label: 'Query Filter', placeholder: 'eventType=<EventName>', minRows: 3, helperText: `e.g. eventType=${primary.name}CreateEvent. Empty = all events.` },
      ],
      guard: [],
      // Hub_FVO is Extensible: @type is required
      payload: { '@type': { const: 'Hub' }, callback: { from: 'callback' }, query: { from: 'query', omitEmpty: true } },
      toast: 'Subscription created',
    },
    ...(opens ? { detail: hubDetail(ir) } : {}),
  };
}

/** The record page of one subscription (GET /hub/{id}): what was registered, and how it is notified. */
function hubDetail(ir) {
  return {
    idPrefix: 'hub',
    tabsAriaLabel: 'Subscription sections',
    breadcrumbRoot: 'Event Hub',
    header: { title: 'callback', recordId: 'id', description: 'query' },
    loadingText: 'Loading subscription…',
    notFound: {
      title: 'Subscription not found',
      alertTitle: 'Subscription not found',
      alertDescription: 'No event subscription with id {id} exists, or it was removed.',
    },
    tabs: [{ key: 'overview', label: 'Overview', icon: { icon: 'FileText', size: 16 } }],
    overview: {
      stats: {
        label: 'Subscription summary',
        items: [
          { key: 'events', label: 'Events', icon: { icon: 'BellRing', size: 14 }, value: { ifAny: 'query', then: 'Filtered', else: 'All events' }, hint: { path: 'query', empty: 'No query filter' } },
          { key: 'delivery', label: 'Delivery', icon: { icon: 'Send', size: 14 }, value: { text: 'POST' }, hint: { path: 'callback' } },
        ],
      },
      main: [
        {
          block: 'key-value',
          title: 'Subscription',
          items: [
            { label: 'ID', path: 'id', mono: true },
            { label: 'Callback URL', path: 'callback', link: true },
            { label: 'Query filter', path: 'query', mono: true, value: { path: 'query', empty: 'All events' } },
            { label: 'Type', path: '@type', mono: true },
          ],
        },
      ],
      aside: [
        {
          block: 'key-value',
          title: 'Notification',
          items: [
            { label: 'Method', path: 'callback', value: { text: 'POST to the callback URL' } },
            { label: 'Body', path: 'callback', value: { text: `TMF${ir.meta.tmfNumber} event (JSON)` } },
            { label: 'API href', path: 'href', mono: true, link: true },
          ],
        },
      ],
    },
    collections: [],
  };
}

// ── schemas (types) ──

/** What every object of a TMF API has besides its attributes, and one of a domain does not. */
const INFRA = { '@type': { type: 'string' }, '@baseType': { type: 'string' }, '@schemaLocation': { type: 'string' } };
const infra = (more = INFRA) => (DOMAIN ? {} : more);

/** `app.schemas` type of an attribute (→ src/types). */
const typeOf = (f) => ({
  type: JSONF(f) ? (jsonTypeOf(f) === 'array' ? 'list' : 'object') : DATE(f) ? 'date-time' : BOOL(f) ? 'boolean' : f.tsType === 'number' ? 'number' : 'string',
  ...(ENUM(f) ? { enum: f.enumValues.map(String) } : {}),
});

function schemasFrom(ir, models, opts) {
  const refs = new Map();
  const entries = {};
  const noteRef = (cls, extra = {}) => {
    if (!refs.has(cls)) refs.set(cls, { kind: 'ref', properties: { id: { type: 'string', required: true }, href: { type: 'string', serverManaged: true }, name: { type: 'string' }, ...extra, ...infra(), '@referredType': { type: 'string' } } });
  };
  const resources = {};
  for (const m of models) {
    const props = { id: { type: 'string', serverManaged: true }, href: { type: 'string', serverManaged: true } };
    for (const f of m.r.fields) props[f.name] = { ...typeOf(f), ...(m.required.has(f.name) ? { requiredInFVO: true } : {}) };
    if (opts.timestamps) {
      props.createdDate = { type: 'date-time', serverManaged: true, extension: 'backend' };
      props.lastUpdate = { type: 'date-time', serverManaged: true, extension: 'backend' };
    }
    for (const fr of m.references) {
      const cls = refClassOf(fr.targetRef);
      props[fr.name] = { ref: cls, ...(m.required.has(fr.name) ? { requiredInFVO: true } : {}) };
      noteRef(cls);
    }
    for (const fr of m.objects) props[fr.name] = { type: 'object', ...(m.required.has(fr.name) ? { requiredInFVO: true } : {}) };
    for (const s of m.r.subResources ?? []) {
      props[s.propertyName] = { array: s.className === s.itemRef ? s.itemRef : s.className, ...(s.minItems ? { minItems: s.minItems } : {}) };
      if (isReference(s)) {
        noteRef(s.itemRef, {
          ...(s.fields.some((f) => f.name === 'version') ? { version: { type: 'string' } } : {}),
          ...Object.fromEntries([...relationAttributes(s).map((f) => [f.name, typeOf(f)]), ...plainObjects(s).map((fr) => [fr.name, { type: 'object' }])]),
        });
      } else {
        const ep = { id: { type: 'string', serverManaged: true }, href: { type: 'string', serverManaged: true } };
        for (const sc of entryScalars(s)) ep[sc.name] = { type: 'string' };
        for (const f of s.fields) if (!(f.name in ep) && !REF_PARTS.has(f.name)) ep[wire(f)] = typeOf(f);
        for (const fr of refObjects(s)) {
          ep[fr.name] = { ref: fr.targetRef };
          noteRef(fr.targetRef);
        }
        for (const x of [...plainObjects(s).map((fr) => ({ name: fr.name, type: 'object' })), ...(s.children ?? []).map((c) => ({ name: c.propertyName, type: 'objects' }))]) ep[x.name] = { type: x.type };
        Object.assign(ep, infra({ ...INFRA, '@type': { type: 'string', requiredInFVO: true } }));
        entries[s.className] = { kind: 'entry', properties: ep };
      }
    }
    Object.assign(props, infra({ ...INFRA, '@type': { type: 'string', requiredInFVO: true } }));
    if (DOMAIN) {
      resources[m.r.name] = { kind: 'resource', properties: props, shapes: { ...(m.r.operations.create ? { FVO: m.r.createShape.properties } : {}), ...(m.r.operations.update ? { MVO: m.r.updateShape.properties } : {}) } };
      continue;
    }
    const fvo = [...m.r.fields.filter((f) => FORMABLE(f, m.r.name, m.required.has(f.name)) && m.createProps.has(f.name)).map((f) => f.name), ...[...m.references, ...m.objects].map((x) => x.name).filter((n) => m.createProps.has(n)), ...m.subs.filter((s) => m.createProps.has(s.propertyName)).map((s) => s.propertyName), '@type'];
    resources[m.r.name] = { kind: 'resource', properties: props, shapes: { FVO: fvo, MVO: fvo } };
  }
  const out = { ...Object.fromEntries(refs), ...entries, ...resources };
  if (ir.hub?.present) {
    out.Hub = { kind: 'hub', properties: { id: { type: 'string', serverManaged: true }, href: { type: 'string', serverManaged: true }, callback: { type: 'string', format: 'uri', required: true }, query: { type: 'string' }, '@type': { type: 'string' } }, shapes: { FVO: ['callback', 'query', '@type'] } };
  }
  out.Error = { kind: 'error', properties: { code: { type: 'string', required: true }, reason: { type: 'string', required: true }, message: { type: 'string' }, status: { type: 'string' }, referenceError: { type: 'string' }, '@type': { type: 'string' } } };
  return out;
}

// ── lookups ──

function lookupsFrom(ir, relations, warnings) {
  const apis = {};
  const items = {};
  const d = REGISTRY.defaults;
  const limits = { queryParam: d.queryParam, limit: d.limit, labelField: d.labelField, valueField: d.valueField };
  for (const [key, { cls, own, where }] of relations.used) {
    const reg = REGISTRY.refs[cls];
    if (own) {
      apis.own ??= { service: ir.meta.specTitle, own: true, limit: d.limit };
      const item = { api: 'own', path: own.paths.collection, noun: DOMAIN ? namesOf(own).plural : pluralPhrase(lowerWords(own.specName ?? own.name)), ref: `${own.specName ?? own.name}Ref` };
      items[key] = DOMAIN
        ? { ...item, labelFields: titleOf(ir, own), detail: apartBy(ir, own) ?? '', ...(Object.keys(where).length ? { where } : {}) }
        : { ...item, labelFields: labelFields(own) };
    } else if (reg) {
      const a = REGISTRY.apis[reg.api];
      apis[reg.api] ??= { service: a.service, baseUrlEnv: a.baseUrlEnv, basePath: a.basePath, ...limits };
      items[key] = { api: reg.api, path: reg.path, noun: pluralPhrase(lowerWords(cls.replace(/Ref$/, ''))), ref: cls };
    } else {
      const apiKey = `${key}Api`;
      warnings.push(`${cls}: not in fe-neudela/registry/ref-registry.yaml — its lookup is generated unresolved; set app.lookups.apis.${apiKey} (base path, env) in the overrides`);
      apis[apiKey] = { service: `${titleCase(lowerWords(cls.replace(/Ref$/, '')))} API`, baseUrlEnv: `VITE_${key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()}_API_BASE_URL`, basePath: '/tmf-api/unresolved', ...limits, unresolved: true };
      items[key] = { api: apiKey, path: `/${key}`, noun: pluralPhrase(lowerWords(cls.replace(/Ref$/, ''))), ref: cls };
    }
  }
  return { apis, items };
}

// ── mock seed ──

function stripServer(v) {
  if (Array.isArray(v)) return v.map(stripServer);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'href').map(([k, x]) => [k, stripServer(x)]));
  return v;
}

/** The mock API of a domain app: the examples of the definition, and the definition itself, which says what else the service does. */
function domainMock(ir, relations) {
  const resources = ir.resources.map((r) => ({
    path: r.paths.collection,
    label: r.name,
    items: r.seedExamples.map(({ value }) => ({ ...value, href: `/${ir.meta.basePath}${r.paths.collection}/${value.id}` })),
    rules: mockRules({ r, required: new Set(r.required), subs: r.subResources }, { backend: 'go' }),
    references: r.resourceRefs.map((x) => ({ field: x.name, path: relations.target(x.refSchema)?.paths.collection ?? `/${x.name}`, ...(x.required ? { required: true } : {}) })),
    create: r.operations.create ? ['id', ...r.createShape.properties] : [],
    update: r.operations.update ? r.updateShape.properties : [],
    lists: r.subResources.map((s) => s.propertyName),
    patch: !!r.operations.update,
    timestamps: false,
  }));
  return { backend: 'go', latencyMs: 250, lookups: {}, resources, domain: DOMAIN.definition };
}

/** What the backend checks on create, with the messages it answers. */
function mockRules(m, opts) {
  if (opts.backend === 'go') {
    return [
      ...[...m.required].map((name) => ({ field: name, kind: 'required', message: `${name} is required` })),
      ...m.r.fields.filter(ENUM).map((f) => ({ field: f.name, kind: 'oneOf', values: f.enumValues.map(String), message: `${f.name} must be one of: ${f.enumValues.join(', ')}` })),
      ...m.subs.filter((s) => (s.minItems ?? 0) >= 1).map((s) => ({ field: s.propertyName, kind: 'nonEmptyArray', message: `${s.propertyName} must contain at least ${s.minItems} item(s)` })),
    ];
  }
  return [
    ...m.scalars.filter((f) => STRING(f) && m.required.has(f.name)).map((f) => ({ field: f.name, kind: 'string', message: `${f.name} is required` })),
    ...m.subs.filter((s) => (s.minItems ?? 0) >= 1).map((s) => ({ field: s.propertyName, kind: 'nonEmptyArray', message: `${s.propertyName} must contain at least 1 element` })),
  ];
}

const SEEDED = Date.parse('2026-09-01T08:00:00Z');
const seededAt = (i) => new Date(SEEDED + i * 36e5 * 26).toISOString();

/** A record with the required scalars filled in, so a picker over a resource without examples has something to offer. */
function sampleRecord(r, i) {
  const noun = lowerWords(r.specName ?? r.name);
  const required = new Set(r.createShape?.required ?? []);
  const scalar = (f) => (ENUM(f) ? f.enumValues[i % f.enumValues.length] : DATE(f) ? seededAt(i) : BOOL(f) ? false : NUMBER(f) ? 1 : /status|state/i.test(f.name) ? 'Active' : `Sample ${noun} ${i + 1}`);
  return {
    ...Object.fromEntries(r.fields.filter((f) => f.kind === 'scalar' && (required.has(f.name) || labelFields(r).includes(f.name))).map((f) => [f.name, scalar(f)])),
    '@type': r.specName ?? r.name,
  };
}

function mockFrom(ir, models, relations, lookups, opts, nestedModels = []) {
  const resources = models.map((m) => {
    const base = `/${ir.meta.basePath}`;
    const items = (m.r.seedExamples ?? []).map((ex, i) => {
      const id = seedId(m.r.camelName, i);
      const value = stripServer(ex.value ?? {});
      delete value.id;
      const at = seededAt(i);
      return { ...value, id, href: `${base}${m.r.paths.collection}/${id}`, ...(opts.timestamps ? { createdDate: at, lastUpdate: at } : {}) };
    });
    const references = opts.backend === 'go' ? ownReferences(m.r).flatMap((x) => {
      const target = relations.target(x.targetRef);
      return target ? [{ field: x.name, path: target.paths.collection, ...(m.required.has(x.name) ? { required: true } : {}) }] : [];
    }) : [];
    return {
      path: m.r.paths.collection,
      label: m.r.name,
      items,
      rules: mockRules(m, opts),
      ...(references.length ? { references } : {}),
      ...(opts.backend === 'go' ? {
        create: m.r.createShape?.properties ?? [],
        update: (m.r.updateShape?.properties ?? []).filter((k) => k !== 'id'),
        lists: m.subs.map((s) => s.propertyName),
        ...(m.r.fields.some(MANAGED) ? { managed: Object.fromEntries(m.r.fields.filter(MANAGED).map((f) => [f.name, '1.0'])) } : {}),
      } : {}),
      patch: !!m.r.operations.update,
      timestamps: opts.timestamps,
    };
  });
  // pickers over this API's own resources read these stores
  for (const { own } of relations.used.values()) {
    const store = own && resources.find((r) => r.path === own.paths.collection);
    if (!store) continue;
    for (let i = store.items.length; i < 5; i += 1) {
      const id = seedId(own.camelName, i);
      store.items.push({ ...sampleRecord(own, i), id, href: `/${ir.meta.basePath}${own.paths.collection}/${id}`, ...(opts.timestamps ? { createdDate: seededAt(i), lastUpdate: seededAt(i) } : {}) });
    }
  }
  // a nested collection: items carry their parent record (__parent, mock-only); when the parent
  // embeds the same list its entries are the seed, so the two views agree
  for (const m of nestedModels) {
    const base = `/${ir.meta.basePath}`;
    const parentPath = `/${m.r.paths.collection.split('/')[1]}`;
    const parentStore = resources.find((r) => r.path === parentPath);
    const under = (parentId) => m.r.paths.collection.replace(/\{[^}]+\}/, parentId);
    const fromParents = (parentStore?.items ?? []).flatMap((p) => (Array.isArray(p[m.r.pathSegment]) ? p[m.r.pathSegment] : []).map((sub, i) => {
      const id = sub.id ?? seedId(`${m.r.camelName}-${p.id}`, i);
      return { ...stripServer(sub), id, href: `${base}${under(p.id)}/${id}`, __parent: p.id };
    }));
    const firstParent = parentStore?.items?.[0]?.id;
    const fromExamples = firstParent ? (m.r.seedExamples ?? []).map((ex, i) => {
      const value = stripServer(ex.value ?? {});
      delete value.id;
      const id = seedId(m.r.camelName, i);
      return { ...value, id, href: `${base}${under(firstParent)}/${id}`, __parent: firstParent };
    }) : [];
    resources.push({
      path: m.r.paths.collection,
      label: m.r.name,
      items: fromParents.length ? fromParents : fromExamples,
      rules: opts.backend === 'go' ? mockRules(m, opts) : m.scalars.filter((f) => STRING(f) && m.required.has(f.name)).map((f) => ({ field: f.name, kind: 'string', message: `${f.name} is required` })),
      patch: !!m.r.operations.update,
      timestamps: opts.timestamps,
    });
  }
  if (ir.hub?.present) {
    resources.push({ path: '/hub', label: 'Hub', items: [], rules: [{ field: 'callback', kind: 'string', message: 'callback is required' }], patch: false, timestamps: false, createFields: ['callback', 'query'], type: 'Hub', ...(opts.backend === 'go' ? { retrieve: false } : {}) });
  }
  const external = Object.keys(lookups.items).filter((k) => !lookups.apis[lookups.items[k].api].own);
  const mockLookups = Object.fromEntries(external.map((k) => [k, Array.from({ length: 5 }, (_, i) => ({ id: `${k}-${String(i + 1).padStart(3, '0')}`, name: `Sample ${lowerWords(k)} ${i + 1}` }))]));
  return { ...(opts.backend === 'go' ? { backend: 'go' } : {}), latencyMs: 250, lookups: mockLookups, resources };
}

// ── main ──

/** Some specs are called "ProductOrdering". */
const spaced = (title) => (/^([A-Z][a-z]+){2,}$/.test(title) ? title.replace(/([a-z])([A-Z])/g, '$1 $2') : title);

/** The Go service has no nested routes: what the OAS puts under /graph/{graphId}/vertex is served at /vertex. */
function withFlatRoutes(ir, warnings) {
  const taken = new Set(ir.resources.filter((r) => !r.nested).map((r) => r.pathSegment));
  if (ir.hub?.present) taken.add('hub');
  const resources = ir.resources.flatMap((r) => {
    if (!r.nested) return [r];
    if (taken.has(r.pathSegment)) {
      warnings.push(`${r.name}: ${r.paths.collection} has no page — /${r.pathSegment} already is another resource`);
      return [];
    }
    return [{ ...r, nested: false, paths: { ...r.paths, collection: `/${r.pathSegment}`, item: `/${r.pathSegment}/{id}` } }];
  });
  return { ...ir, resources };
}

/** What the pages of a domain have besides a list, a form and a record page. */
function domainExtras(ir, m, relations, pages) {
  const { r } = m;
  const controlOf = (name, req, asked = {}) => {
    if (asked.type) return scalarControl(looseField(asked), { req });
    const ref = ownReferences(r).find((x) => x.name === name);
    // the first value of a new record is no answer to what is asked now
    return ref ? refField(ref, req, relations) : scalarControl({ ...r.fields.find((f) => f.name === name), initial: undefined }, { req, text: 'textarea' });
  };
  const related = relatedOf(ir, m, pages);
  return { ...(takesSteps(r) ? { ...(r.statusField ? { status: r.statusField } : {}), actions: actionsOf(ir, r, controlOf) } : {}), ...(related.length ? { related } : {}), ...screensOf(ir, r) };
}

/** Where the service listens unless told otherwise: 3000 and the number of the API, as both service generators do. */
const servicePort = (number) => 3000 + (/^\d+$/.test(number) ? Number(number) % 1000 : 26);

/**
 * @param {object} ir the IR of a TMF spec (shared/ir/component.mjs), or of a domain definition (shared/ir/domain.mjs)
 * @param {{ overrides?: object, backend?: 'go' | 'nest', fieldPolicy?: object, apiPort?: number }} options backend = which
 *   generated service answers: the NestJS one is expected to add createdDate / lastUpdate to every record, the Go one
 *   returns what the OpenAPI spec declares and answers errors in its own words (dev:mock imitates it)
 * @returns {{ spec: object, text: string, warnings: string[] }}
 */
export function emitNeudelaSpec(ir, { overrides, backend = 'go', fieldPolicy, apiPort } = {}) {
  speakOf(ir, fieldPolicy ?? yaml.load(fs.readFileSync(DEFAULT_FIELD_POLICY, 'utf8')));
  const warnings = [];
  ir = withWords({ ...ir, meta: { ...ir.meta, specTitle: spaced(ir.meta.specTitle) } });
  if (backend === 'go') ir = withFlatRoutes(ir, warnings);
  const crud = ir.resources.filter((r) => r.operations.list && r.operations.retrieve && !r.nested);
  for (const r of ir.resources.filter((x) => !crud.includes(x) && !x.nested)) {
    warnings.push(`${r.name}: no list + retrieve operation — no page generated`);
  }
  for (const r of DOMAIN ? [] : crud) {
    if (!r.operations.create) warnings.push(`${r.name}: no create operation — read-only page (no create button, no form)`);
    if (!r.operations.delete) warnings.push(`${r.name}: no delete operation — no delete action`);
  }
  if (!crud.length) throw new Error('no resource with list + retrieve operations in the IR — nothing to generate');
  const models = crud.map((r) => resourceModel(ir, r, warnings));
  const primary = models.find((m) => m.r.name === DOMAIN?.form?.record) ?? models[0];
  const n = ir.meta.tmfNumber;
  const basePath = `/${ir.meta.basePath}`;
  const apiAddress = `http://localhost:${apiPort ?? servicePort(n)}`;
  /** An attribute is named as in the API; a service and a file need an identifier. */
  const serviceOf = (r) => `${identifierOf(r.camelName)}Service`;
  if (DOMAIN && !basePath.startsWith('/tmf-api/')) warnings.push(`basePath ${basePath}: the app only passes /tmf-api/ on to the service (vite.config.ts, deploy/nginx.conf)`);
  const relations = relationsOf(ir);
  const opts = {
    backend,
    timestamps: backend !== 'go',
    /** The page of the records a referenced class stands for, when this app has one. */
    pageOf(cls) {
      const resource = relations.target(cls);
      return crud.includes(resource) ? { page: resource.camelName, ...(/OrValue$/.test(cls) ? { orValue: true } : {}) } : undefined;
    },
  };

  const pages = {};
  const navigation = [{ path: '/', label: T.home, icon: 'LayoutDashboard', page: 'home' }];
  const services = [];
  for (const m of models) {
    const key = m.r.camelName;
    // first: it decides about the create button
    const form = m.r.operations.create || (DOMAIN && m.editable) ? formConfig(ir, m, relations, warnings) : null;
    const [list, detail] = DOMAIN
      ? [domainList(ir, m), domainDetail(ir, m, opts.pageOf)]
      : [listConfig(ir, m, opts), detailConfig(ir, m, opts)];
    const config = { list, ...(form ? { form } : {}), detail, ...(DOMAIN ? domainExtras(ir, m, relations, crud) : {}) };
    const file = DOMAIN ? words(key).map(cap).join('') : m.r.name;
    pages[key] = {
      kind: 'resource',
      dir: m.r.kebabName,
      component: `${file}Page`,
      comment: DOMAIN ? `${m.Plural}: list, form and record page, from config.ts.` : `TMF${n} ${m.r.name}: list, create dialog and record page, from config.ts.`,
      expose: { key: `./${file}`, file, pageName: file },
      service: serviceOf(m.r),
      lookups: false,
      config,
    };
    navigation.push({ path: `/${m.r.kebabName}`, label: m.Plural, icon: DOMAIN ? domainIcon(ir, m.r) : pageIcon(key), page: key });
    services.push({
      name: serviceOf(m.r), path: m.r.paths.collection, type: m.r.name,
      ...(!DOMAIN || m.r.operations.create ? { create: `${m.r.name}_FVO` } : {}),
      ...(!DOMAIN || m.r.operations.update ? { update: `${m.r.name}_MVO` } : {}),
    });
  }
  const usesRef = (...forms) => JSON.stringify(forms.map((f) => f?.fields ?? [])).includes('"kind":"ref"');
  for (const page of Object.values(pages)) page.lookups = usesRef(page.config.form, ...(page.config.actions ?? []).map((a) => a.form));

  // resources nested under a page's resource (OAS /parent/{id}/child): a tab of the parent's
  // record page lists them live from their own path; a row opens their record page
  const nestedModels = [];
  for (const r of ir.resources.filter((x) => x.nested)) {
    const parentPath = `/${r.paths.collection.split('/')[1]}`;
    const parent = models.find((m) => m.r.paths.collection === parentPath);
    if (!(r.operations.list && r.operations.retrieve)) {
      warnings.push(`${r.name}: nested, but no list + retrieve operation — no tab generated`);
      continue;
    }
    if (!parent) {
      warnings.push(`${r.name}: nested under ${parentPath}, which has no page — no tab generated`);
      continue;
    }
    const m = resourceModel(ir, r, warnings);
    nestedModels.push(m);
    const svc = `${r.camelName}Service`;
    services.push({ name: svc, path: r.paths.collection, type: r.name, create: `${r.name}_FVO`, update: `${r.name}_MVO`, nested: true });
    const form = r.operations.create ? formConfig(ir, m, relations, warnings) : null;
    const pdetail = pages[parent.r.camelName].config.detail;
    // the parent embeds the same list (TMF673 geographicSubAddress): the nested tab takes its place
    const embedded = pdetail.collections.find((c) => c.source === r.pathSegment);
    const tab = embedded?.tab ?? r.camelName;
    if (embedded) pdetail.collections = pdetail.collections.filter((c) => c !== embedded);
    else pdetail.tabs.push({ key: tab, label: titleCase(m.plural), icon: { icon: 'Layers', size: 16 } });
    pdetail.nested = [...(pdetail.nested ?? []), {
      tab,
      service: svc,
      lookups: usesRef(form),
      list: listConfig(ir, m, opts),
      ...(form ? { form } : {}),
      detail: detailConfig(ir, m, opts),
    }];
    if (usesRef(form)) pages[parent.r.camelName].lookups = true;
  }
  if (ir.hub?.present) {
    pages.hub = {
      kind: 'resource', dir: 'hub', component: 'HubPage',
      comment: `TMF${n} event hub subscriptions (Hub): list, create dialog, remove — from config.ts.`,
      expose: { key: './Hub', file: 'Hub', pageName: 'Hub' },
      service: 'hubService', lookups: false, config: hubConfig(ir, primary.r, opts),
    };
    navigation.push({ path: '/hub', label: 'Event Hub', icon: 'BellRing', page: 'hub' });
    services.push({ name: 'hubService', path: '/hub', type: 'Hub', create: 'Hub_FVO' });
  }
  const lookups = lookupsFrom(ir, relations, warnings);

  const statuses2xx = (op) => (op.statuses ?? []).filter((s) => /^2/.test(s));
  const operations = [];
  for (const m of [...models, ...nestedModels]) {
    const { collection, item } = m.r.paths;
    const ops = m.r.operations;
    const add = (method, p, op) => op && operations.push({ method, path: p, operationId: op.operationId, summary: op.summary, success: statuses2xx(op) });
    add('GET', collection, ops.list);
    add('POST', collection, ops.create);
    add('GET', item, ops.retrieve);
    add('PATCH', item, ops.update);
    add('DELETE', item, ops.delete);
  }
  if (ir.hub?.present) {
    if (ir.hub.specMethods?.post) operations.push({ method: 'POST', path: '/hub', operationId: 'createHub', summary: 'Create a subscription (hub) to receive Events', success: ['201'] });
    if (ir.hub.specMethods?.delete) operations.push({ method: 'DELETE', path: '/hub/{id}', operationId: 'hubDelete', summary: 'Remove a subscription (hub) to receive Events', success: ['204'] });
    // not in most OAS, but served by the generated backend: the Event Hub page lists them, and opens one where it can
    if (!ir.hub.specMethods?.get) operations.push({ method: 'GET', path: '/hub', operationId: 'listHub', summary: 'List event subscriptions (Event Hub page)', success: ['200'], notInSpec: true });
    if (opts.backend !== 'go' && !ir.hub.specMethods?.retrieve) operations.push({ method: 'GET', path: '/hub/{id}', operationId: 'retrieveHub', summary: 'Retrieve an event subscription (hub record page)', success: ['200'], notInSpec: true });
  }
  const listenerOf = (ev) => (ir.listeners ?? []).find((l) => l.eventName === ev.eventName)?.path ?? `/listener/${ev.eventName}`;
  const events = models.flatMap((m) => (m.r.notificationEvents ?? []).map((ev) => ({ name: ev.eventName, kind: HUMAN_EVENT[ev.eventKind] ?? ev.eventKind, listenerPath: listenerOf(ev) })));

  const appName = `${(ir.meta.serviceNameSuggestion ?? `tmf${n}`).replace(/-service$/, '')}-portal`;
  const lookupEnvs = [...new Set(Object.values(lookups.apis).filter((a) => !a.own).map((a) => a.baseUrlEnv))];
  const title = ir.meta.specTitle;
  /** The API in the words of its developers. */
  const api = DOMAIN ? title : `TMF${n} ${title}`;
  const app = {
    meta: {
      name: appName,
      packageName: `@mcs/${appName}`,
      version: '0.1.0',
      uiLang: DOMAIN?.language ?? 'en',
      title: DOMAIN ? title : `${title} Portal`,
      description: DOMAIN ? T.portal(title) : `${api} UI on the neudela design system`,
      packageDescription: `${api} frontend (neudela, Vite, MFE-ready) generated by tmfgen fe-gen.`,
      favicon: { href: '/favicon.svg', type: 'image/svg+xml' },
      typesFile: identifierOf(primary.r.camelName),
    },
    ...(DOMAIN ? {} : { tmf: { number: n, specTitle: title, specVersion: ir.meta.specVersion, description: `${title} API (TMF${n} v${ir.meta.specVersion}).` } }),
    brand: { logoLetter: title.charAt(0).toUpperCase(), title, caption: DOMAIN ? T.caption : api },
    api: { basePath, authHeader: 'X-API-Key', ...(opts.backend === 'go' ? { access: '/access' } : {}), ...(DOMAIN?.access ? { session: '/session' } : {}) },
    environment: {
      port: (apiPort ?? servicePort(n)) + 1000,
      apiProxyTargetDefault: apiAddress,
      ...(DOMAIN?.access ? { service: ir.meta.serviceNameSuggestion } : {}),
      lookupMockBase: '/mock-lookup-api',
      variables: [
        { name: 'VITE_API_BASE_URL', value: '', comment: 'Base URL prepended to /tmf-api/... calls. Empty = same origin, which the Vite\ndev server proxies to API_PROXY_TARGET.' },
        { name: 'API_PROXY_TARGET', value: apiAddress, comment: `Where \`npm run dev\` proxies /tmf-api (${DOMAIN ? ir.meta.serviceNameSuggestion : `the TMF${n} backend`}). Read by vite.config.ts only.` },
        { name: 'API_KEY', value: '', comment: `Key of the backend, when it wants one. The dev server adds it to what it proxies, so it never\nreaches the browser. ${DOMAIN?.access ? 'People sign in with a password, so usually there is none.' : 'In production people sign in at the gateway and there is no key here.'}` },
        ...lookupEnvs.map((env) => ({ name: env, value: '', comment: `${Object.values(lookups.apis).find((a) => a.baseUrlEnv === env).service} service backing the relation pickers. Unset = pickers explain that it is not connected.` })),
      ],
      mock: lookupEnvs.map((env) => ({ name: env, value: '/mock-lookup-api' })),
    },
    navigation,
    services,
    lookups,
    schemas: schemasFrom(ir, [...models, ...nestedModels], opts),
    pages: {
      home: {
        kind: 'overview',
        summary: {
          apiInfo: { tmfNumber: DOMAIN ? '' : n, title, version: ir.meta.specVersion, description: DOMAIN ? `${title} API v${ir.meta.specVersion}.` : `${title} API (TMF${n} v${ir.meta.specVersion}).`, basePath, authHeader: 'X-API-Key' },
          resources: models.map((m) => ({
            name: m.r.name,
            description: GENERIC_DESC.test(m.r.description ?? '') || !m.r.description ? `${cap(m.plural)} of the ${title} API.` : m.r.description,
            route: `/${m.r.kebabName}`,
            pageLabel: m.Plural,
            collectionPath: m.r.paths.collection,
            itemPath: m.r.paths.item,
            requiredOnCreate: [...m.required].sort((a, b) => (a.startsWith('@') === b.startsWith('@') ? 0 : a.startsWith('@') ? 1 : -1)),
            subResources: m.subs.map((s) => ({ name: s.propertyName, kind: s.refLike ? 'ref' : 'entry', ...(s.minItems ? { minItems: s.minItems } : {}) })),
          })),
          operations,
          events,
          primaryResourceNoun: DOMAIN ? primary.Plural : titleCase(pluralWord(lastWord(primary.r.name))),
          countService: serviceOf(primary.r),
        },
      },
      ...pages,
    },
    mock: DOMAIN ? domainMock(ir, relations) : mockFrom(ir, models, relations, lookups, opts, nestedModels),
  };

  const merged = mergeOverrides({ app }, overrides ?? {});
  // overrides may rename the app and form fields, or give one another kind: the breadcrumbs, the
  // edit's field list and the derived limits follow what it is in the end
  for (const page of Object.values(merged.app.pages)) {
    const form = page.config?.form;
    if (form?.edit) form.edit.fields = editFields(form);
    // the way up is called what the app is called
    const crumbs = page.config?.list.breadcrumb;
    if (crumbs?.[0] === ir.meta.specTitle) crumbs[0] = merged.app.brand.title;
    for (const f of form?.fields ?? []) if (!FIELDS[f.kind]?.rules.includes('maxLength')) delete f.maxLength;
  }
  const spec = { apiVersion: 'neudela-fe/v1', kind: 'FrontendApp', ...merged };
  const source = DOMAIN
    ? `# neudela-fe/v1 spec — ${title}, generated from ${path.basename(ir.meta.sourceSpec)} by tmfgen fe-spec --domain.\n# Change that file, or give --overrides: this one is written again.\n`
    : `# neudela-fe/v1 spec — TMF${n} ${title} (generated by tmfgen fe-spec --ui neudela)\n`;
  const header = `${source}# Template / generation come from generators/fe-neudela/template/template.yaml.\n`;
  return { spec, text: `${header}${yamlLiteral(spec)}`, warnings };
}
