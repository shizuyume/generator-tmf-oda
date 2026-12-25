import { fromDay, fromMoment, momentOf } from '../components/form/moments';
import { isList } from '../layout/fields';
import type { AnyField } from '../layout/fields';
import { at } from './expr';
import { summarize } from './summarize';
import type { FieldConfig, FormConfig, PayloadNode, SentAs } from './types';
import { isFilled } from './values';
import type { Values } from './values';

// Between a form's values and the API's attributes, both ways, from the config's payload spec.
// Relations picked from a LOV carry id + name only — href and the rest are set by the backend.
// Key order follows the spec.
//
// An edit never loses what the form does not show: a PATCH replaces a list as a whole, so every
// list element and object is sent back with the attributes it came with.

type Spec = Record<string, PayloadNode>;
/** What is filled in, and how it is sent: of a form, or of a step (ActionConfig). */
type Written = Pick<FormConfig, 'fields' | 'payload'>;

/** Where a form item keeps the list element it was read from; an item added in the form has none. */
export const SOURCE = '__source';

const fieldsIn = (fields: AnyField[], name: string): AnyField[] => {
  const field = fields.find((f) => f.name === name);
  if (!field) return [];
  return isList(field) ? field.item.fields : field.kind === 'group' ? field.fields : [];
};

function sentAs(field: AnyField | undefined): SentAs | undefined {
  if (field?.kind === 'date') return field.dayOnly ? 'day' : undefined;
  return field?.kind === 'datetime' ? 'datetime' : field?.kind === 'time' ? 'hour' : undefined;
}

/** The payload spec, with `as` where the field is a day, an hour or a point in time. */
function typed(spec: Spec, fields: AnyField[]): Spec {
  const nodeOf = (node: PayloadNode, beside: AnyField[]): PayloadNode => {
    if ('from' in node) {
      const as = sentAs(beside.find((f) => f.name === node.from));
      return as ? { ...node, as } : node;
    }
    if ('object' in node) return { ...node, item: typed(node.item, fieldsIn(beside, node.object)) };
    if ('array' in node) {
      const entry = fieldsIn(beside, node.array);
      return 'each' in node ? { ...node, each: nodeOf(node.each, entry) } : { ...node, item: typed(node.item, entry) };
    }
    return 'lovRef' in node && node.with ? { ...node, with: typed(node.with, beside) } : node;
  };
  return Object.fromEntries(Object.entries(spec).map(([key, node]) => [key, nodeOf(node, fields)]));
}
const specOf = ({ fields, payload }: Written) => typed(payload, fields);

const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : v);
const isPlainObject = (v: unknown): v is Values => !!v && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v: unknown) => v === undefined || v === null || v === ''
  || (Array.isArray(v) && v.length === 0) || (isPlainObject(v) && Object.keys(v).length === 0);

/** A form value as the attribute's JSON type: numbers and JSON text are typed as strings, a point in time is one of the user's clock. */
function converted(v: unknown, as?: SentAs): unknown {
  if (typeof v !== 'string' || v === '' || !as || as === 'day' || as === 'hour') return v;
  if (as === 'number') return Number(v);
  if (as === 'datetime') return fromMoment(v)?.toISOString() ?? v;
  try {
    return JSON.parse(v);
  } catch {
    return v; // the field's own rule reports it; never reached after validation
  }
}

/** `written` over what the server had: attributes the spec does not know stay as they were. */
function over(source: unknown, spec: Spec, written: Values): Values {
  if (!isPlainObject(source)) return written;
  const unknown = Object.fromEntries(Object.entries(source).filter(([k]) => !(k in spec)));
  return { ...unknown, ...written };
}

/** A TMF *Ref picked from a LOV: id + name (dropped when empty) + the relation's own attributes. */
function pickedRef(node: Extract<PayloadNode, { lovRef: string }>, values: Values, source: unknown) {
  const picked = at(values, node.lovRef) as { id?: string; name?: string } | undefined;
  const id = String(picked?.id ?? '').trim();
  // a value of its own, without an id, that was left alone
  if (!id) return picked?.name && isPlainObject(source) && !source.id ? source : undefined;
  const attributes = node.with ? build(node.with, values, source) : {};
  // still the same record: everything the reference came with
  if (isPlainObject(source) && String(source.id) === id) return over(source, node.with ?? {}, attributes);
  const name = node.idOnly ? '' : String(picked?.name ?? '').trim();
  return { id, ...(name ? { name } : {}), '@type': node.type, '@referredType': node.referredType, ...attributes };
}

/** Is there anything in this form item? One the server had always counts: the form may not show what it holds. */
const isKept = (node: Extract<PayloadNode, { array: string }>, item: Values) => item[SOURCE] !== undefined
  || node.keepWhen.some((p) => isFilled(item, p));

/** [value, omit-when-empty] of one payload node; `source` = the attribute as the server had it. */
function nodeValue(node: PayloadNode, values: Values, source?: unknown): [unknown, boolean] {
  if ('const' in node) return [node.const, false];
  if ('now' in node) return [new Date().toISOString(), false];
  if ('from' in node) {
    const entered = trimmed(at(values, node.from));
    const v = converted(entered, node.as);
    // untouched: as the service wrote it ("10" for 10, a space at the end, the seconds the form does not show)
    const untouched = (typeof source === 'string' || typeof source === 'number')
      && (String(source).trim() === String(v ?? '') || (typeof entered === 'string' && entered !== '' && formValue(source, node.as) === entered));
    return [untouched ? source : v, !!node.omitEmpty];
  }
  if ('object' in node) {
    const written = build(node.item, (at(values, node.object) as Values | undefined) ?? {}, source);
    const shown = Object.keys(node.item).filter((k) => !('const' in node.item[k]));
    if (shown.some((k) => k in written)) return [over(source, node.item, written), true];
    // empty in the form: cleared by the user, unless it held nothing the form shows
    const cleared = !isPlainObject(source) || shown.some((k) => !isEmpty(source[k]));
    return [cleared ? undefined : source, true];
  }
  if ('array' in node) {
    const items = ((at(values, node.array) as Values[] | undefined) ?? []).filter((item) => isKept(node, item));
    return [items.map((item) => ('each' in node
      ? nodeValue(node.each, item, item[SOURCE])[0]
      : over(item[SOURCE], node.item, build(node.item, item, item[SOURCE])))), !!node.omitEmpty];
  }
  return [pickedRef(node, values, source), true];
}

function build(spec: Spec, values: Values, source?: unknown): Values {
  const out: Values = {};
  const had = isPlainObject(source) ? source : undefined;
  for (const [key, node] of Object.entries(spec)) {
    if (had && 'const' in node) {
      // its own @type may be a subtype of the one a new element gets
      if (key in had) out[key] = had[key];
      continue;
    }
    const [v, omitEmpty] = nodeValue(node, values, had?.[key]);
    if (omitEmpty && isEmpty(v)) continue;
    out[key] = v;
  }
  return out;
}

export function buildPayload(form: Written, values: Values): Values {
  return build(specOf(form), values);
}

// ── edit (PATCH) ──

function setAt(target: Values, path: string, value: unknown): void {
  const keys = path.split('.');
  let cur = target;
  for (const k of keys.slice(0, -1)) {
    cur[k] = cur[k] && typeof cur[k] === 'object' ? cur[k] : {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}

/** What a picker holds for a reference. Where the API also takes a value (a price written into an offering), one without an id goes by its name or by what it says. */
const refValue = (r: unknown) => {
  const ref = (r ?? {}) as { id?: string; name?: string };
  return { id: ref.id ?? '', name: ref.name ?? (ref.id ? '' : summarize(r)) };
};

/** An attribute value as the form holds it: numbers as text, JSON pretty-printed, a point in time by the user's clock. */
function formValue(v: unknown, as?: SentAs): unknown {
  if (v === undefined || v === null) return '';
  if (as === 'number') return String(v);
  if (as === 'json') return typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  if (as === 'day') return /^\d{4}-\d{2}-\d{2}/.exec(String(v))?.[0] ?? v;
  if (as === 'hour') return /^\d{2}:\d{2}/.exec(String(v))?.[0] ?? v;
  if (as !== 'datetime') return v;
  // a day alone is no moment of another time zone
  const moment = fromDay(String(v)) ?? new Date(String(v));
  return Number.isNaN(moment.getTime()) ? v : momentOf(moment);
}

/** The form values of one list element, by the payload node that writes it. */
function elementValues(node: PayloadNode, el: unknown): Values {
  if ('lovRef' in node) return { [node.lovRef]: refValue(el), ...(node.with ? unbuild(node.with, (el ?? {}) as Values) : {}) };
  if ('from' in node) return { [node.from]: formValue(el, node.as) };
  return {};
}

/** Inverse of build(): the form values that produce `record` (used to prefill the edit form). */
function unbuild(spec: Spec, record: Values): Values {
  const out: Values = {};
  for (const [key, node] of Object.entries(spec)) {
    const v = record?.[key];
    if ('const' in node || 'now' in node) continue;
    if ('from' in node) setAt(out, node.from, formValue(v, node.as));
    else if ('lovRef' in node) {
      setAt(out, node.lovRef, refValue(v));
      if (node.with) Object.assign(out, unbuild(node.with, (v ?? {}) as Values));
    } else if ('object' in node) setAt(out, node.object, unbuild(node.item, isPlainObject(v) ? v : {}));
    else {
      const list = Array.isArray(v) ? v : [];
      setAt(out, node.array, list.map((el) => ({
        ...('each' in node ? elementValues(node.each, el) : unbuild(node.item, el as Values)),
        [SOURCE]: el,
      })));
    }
  }
  return out;
}

export function valuesFromRecord(form: Written, record: Values): Values {
  return unbuild(specOf(form), record);
}

/**
 * The PATCH body: the update schema's attributes whose value differs from what the form was
 * opened with. A cleared attribute is sent as null (a cleared list as []), so the server drops it.
 * Attributes the app fills in itself (the time of the change) only go along with a change.
 */
export function buildPatch(form: FormConfig, record: Values, initial: Values, values: Values): Values {
  const allowed = new Set(form.edit?.payload ?? []);
  const spec = specOf(form);
  const before = build(spec, initial, record);
  const after = build(spec, values, record);
  const keys = Object.keys(form.payload).filter((k) => allowed.has(k));
  const automatic = keys.filter((k) => 'now' in form.payload[k]);
  const out: Values = {};
  for (const key of keys) {
    if (automatic.includes(key) || JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (key in after) out[key] = after[key];
    else out[key] = 'array' in form.payload[key] ? [] : null;
  }
  if (Object.keys(out).length > 0) for (const key of automatic) out[key] = after[key];
  return out;
}

// ── from an attribute back to the form ──

/** The attribute a one-value field of the form is written to. */
export const attributeOf = (form: FormConfig, field: string): string | undefined => Object.keys(form.payload)
  .find((key) => (form.payload[key] as { from?: string }).from === field);

/** The form field a top-level attribute is written from. */
function fieldOf(form: Written, attribute: string): FieldConfig | undefined {
  const node = form.payload[attribute] as Partial<Record<'from' | 'array' | 'lovRef' | 'object', string>> | undefined;
  const name = node && (node.from ?? node.array ?? node.lovRef ?? node.object);
  return form.fields.find((f) => f.name === name);
}

/** What the form calls an attribute, e.g. `productSpecification` → "Product specification". */
export function attributeLabel(form: Written, attribute: string): string {
  const field = fieldOf(form, attribute);
  if (!field) return attribute;
  return field.kind === 'repeatable' ? field.section.title : field.label;
}

/**
 * Attribute path in the request → path of the form field it was written from, e.g.
 * `policy[1].id` → `policyItems.2.policy.id` when the second item was left empty (and not sent).
 */
export function fieldPaths(form: Written, values: Values): Map<string, string> {
  const out = new Map<string, string>();

  const ofNode = (node: PayloadNode, scope: Values, attribute: string, prefix: string) => {
    if ('from' in node) out.set(attribute, `${prefix}${node.from}`);
    else if ('lovRef' in node) {
      out.set(attribute, `${prefix}${node.lovRef}.id`);
      if (node.with) ofSpec(node.with, scope, `${attribute}.`, prefix);
    } else if ('object' in node) {
      ofSpec(node.item, (at(scope, node.object) as Values | undefined) ?? {}, `${attribute}.`, `${prefix}${node.object}.`, attribute);
    } else if ('array' in node) {
      const list = `${prefix}${node.array}`;
      out.set(attribute, `${list}.root`);
      let sent = 0;
      ((at(scope, node.array) as Values[] | undefined) ?? []).forEach((item, i) => {
        if (!isKept(node, item)) return;
        const element = `${attribute}[${sent}]`;
        if ('each' in node) ofNode(node.each, item, element, `${list}.${i}.`);
        else ofSpec(node.item, item, `${element}.`, `${list}.${i}.`, element);
        sent += 1;
      });
    }
  };
  /** `whole` = the attribute that holds these: an error about it goes to its first field. */
  const ofSpec = (spec: Spec, scope: Values, attributes: string, prefix: string, whole?: string) => {
    for (const [key, node] of Object.entries(spec)) {
      ofNode(node, scope, `${attributes}${key}`, prefix);
      if (whole && !out.has(whole) && out.has(`${attributes}${key}`)) out.set(whole, out.get(`${attributes}${key}`)!);
    }
  };

  ofSpec(form.payload, values, '', '');
  return out;
}

// ── what the server made of it ──

/** Two texts, numbers or moments that mean the same: `1.50` and `1.5`, `…:00.000Z` and `…:00Z`. */
function sameScalar(a: unknown, b: unknown): boolean {
  if (String(a) === String(b)) return true;
  if (typeof a === 'number') return a === Number(b);
  return typeof a === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(a) && Date.parse(a) === Date.parse(String(b));
}

/** Attributes the user filled in that the saved record does not have, or has otherwise (a list: with fewer elements). */
export function notKept(form: FormConfig, sent: Values, saved: unknown): string[] {
  if (!isPlainObject(saved)) return [];
  const lost = (v: unknown, now: unknown) => {
    if (isEmpty(v) || v === false) return false;
    if (isEmpty(now)) return true;
    if (Array.isArray(v)) return !Array.isArray(now) || now.length < v.length;
    if (isPlainObject(v)) return v.id !== undefined && isPlainObject(now) && String(now.id) !== String(v.id);
    return !sameScalar(v, now);
  };
  return Object.keys(sent).filter((key) => {
    const node = form.payload[key];
    return node && !('const' in node) && !('now' in node) && lost(sent[key], saved[key]);
  });
}

/** Same content, whatever the order of the keys. */
function sameValue(a: unknown, b: unknown): boolean {
  const ordered = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(ordered);
    return isPlainObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v;
  };
  return JSON.stringify(ordered(a) ?? null) === JSON.stringify(ordered(b) ?? null);
}

/** Which attributes of `patch` someone else changed since `record` was read. */
export function changedMeanwhile(form: FormConfig, patch: Values, record: Values, latest: Values): string[] {
  return Object.keys(patch).filter((key) => !('now' in form.payload[key]) && !sameValue(record[key], latest[key]));
}

/** The config's last check before the request; the message of the first failing rule. `skip` = fields an edit left as they were. */
export function guardError(form: FormConfig, values: Values, skip: (path: string) => boolean = () => false): string | null {
  for (const g of form.guard) {
    if (skip('required' in g ? g.required : g.anyItem)) continue;
    if ('required' in g && !isFilled(values, g.required)) return g.message;
    if ('anyItem' in g) {
      const items = (at(values, g.anyItem) as Values[] | undefined) ?? [];
      if (!items.some((item) => isFilled(item, g.path))) return g.message;
    }
  }
  return null;
}
