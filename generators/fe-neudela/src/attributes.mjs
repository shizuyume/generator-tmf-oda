// attributes.mjs — what the attributes of an IR are, whether a user may type them, and what they are called:
// for a TMF spec the names in words, for a domain definition the labels in it.
import { WORDS, speakBySound } from './words.mjs';

/** Of the emitNeudelaSpec() call that is under way (speakOf). */
export let T = WORDS.en;
/** The field policy: fe-neudela/registry/field-policy.yaml, or --field-policy. */
let POLICY = null;
/** What a domain definition says beyond a TMF spec (`ir.app` of shared/ir/domain.mjs); null for a TMF spec. */
export let DOMAIN = null;

export function speakOf({ app = null }, { domain, ...policy }) {
  DOMAIN = app;
  T = WORDS[app?.language ?? 'en'];
  speakBySound(!!app);
  POLICY = app ? { ...policy, serverManaged: [], automatic: {}, ...domain } : policy;
}

// ── naming ──

export const words = (s) => s.replace(/^@/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean).map((w) => w.toLowerCase());
export const lowerWords = (s) => words(s).join(' ');
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const titleCase = (s) => s.split(' ').map(cap).join(' ');
export const pluralWord = (w) => (/[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : `${w}s`);
export const pluralPhrase = (p) => { const ws = p.split(' '); ws[ws.length - 1] = pluralWord(ws[ws.length - 1]); return ws.join(' '); };
export const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
export const kebab = (s) => words(s).join('-');
export const lastWord = (s) => words(s).slice(-1)[0];

/** "Source system id" → "Source system ID" */
export const labelOf = (name) => cap(lowerWords(name).replace(/\b(id|url|uri|uuid)\b/g, (w) => w.toUpperCase()));
const enumLabel = (v) => cap(lowerWords(String(v)));
/** A label inside a sentence: "Start date" → "start date"; "PIC" and "E-mail" stay. */
export const inside = (label) => (/^[A-Z][a-z]/.test(label) ? lowerFirst(label) : label);

/** The label the definition gives a thing, else what a TMF spec makes of its name. */
export const labelled = (x, otherwise = labelOf(x.name)) => x.label ?? otherwise;
/** The same inside a sentence. */
export const spoken = (x, otherwise = lowerWords(x.name)) => (x.label || DOMAIN ? inside(labelled(x)) : otherwise);

/**
 * What one record of a resource is called and what several are, in a sentence and as a title. A label has the
 * spelling its author gave it; Indonesian has no plural of its own.
 */
export function namesOf(r) {
  const own = lowerWords(r.name);
  const many = DOMAIN?.language === 'id' ? (x) => x : pluralPhrase;
  const title = DOMAIN?.language === 'id' ? cap : titleCase;
  const label = r.label ? inside(r.label) : own;
  const plural = r.plural ? inside(r.plural) : many(label);
  return { label, plural, Title: r.label ?? title(own), Plural: r.plural ?? (r.label ? cap(many(r.label)) : title(plural)) };
}

/** The same for a list in a record: one of its entries, several, and its title. */
export function listNames(s) {
  const { label, plural, Plural } = namesOf({ name: s.propertyName, label: s.label });
  return { one: label, many: plural, Many: DOMAIN && !s.label ? cap(plural) : Plural };
}

/** An identifier in words; a value that reads as something already ("Not Started", "N-01", "Asia/Jakarta") stays. */
const readable = (v) => (/^[a-z][a-z0-9]*([_-][a-z0-9]+|[A-Z][a-z0-9]*)*$/.test(v) ? enumLabel(v) : v);
export const valueLabel = (f, v) => f.labels?.[v] ?? (DOMAIN ? readable(String(v)) : enumLabel(v));
export const valueLabels = (f) => Object.fromEntries(f.enumValues.map((v) => [String(v), valueLabel(f, v)]));

// ── kinds ──

export const STRING = (f) => f.kind === 'scalar' && f.tsType === 'string' && !f.enumValues;
/** A moment. A domain definition also has days and hours by themselves. */
export const DATE = (f) => f.kind === 'scalar' && f.tsType === 'Date';
export const DAY = (f) => f.tsType === 'Day';
export const TIME = (f) => f.tsType === 'Time';
export const FILE = (f) => f.tsType === 'File';
export const BOOL = (f) => f.kind === 'scalar' && f.tsType === 'boolean';
export const ENUM = (f) => f.kind === 'scalar' && Array.isArray(f.enumValues) && f.enumValues.length > 0;
export const NUMBER = (f) => f.kind === 'scalar' && f.tsType === 'number';
/** OAS integer (the IR's column type), else any number. */
export const INTEGER = (f) => /^(int|integer|bigint|smallint)$/.test(f.column?.type ?? '');
/** A free-form object / array attribute (no scalar props in the OAS): JSON text in the form. */
export const JSONF = (f) => f.kind === 'json';
export const jsonTypeOf = (f) => (/\[\]$/.test(f.tsType ?? '') ? 'array' : 'object');
/** A text of more than a line. */
export const LONG = (f) => f.column?.type === 'text' || (!!DOMAIN && f.column?.length >= 500);

// ── who fills it in ──

/** Same rule as the validator: a typed field is never an id / UUID / href. */
export const RAW_ID = /^(id|uuid|href)$|(Id|ID|Uuid|UUID|Href)$/;
const OWN_ID = /^(id|uuid|href)$/;

/**
 * May the user type this id-looking string attribute? Only an identifier with no *Ref schema
 * (no LOV possible), and only as the field policy says: allow / deny per "Owner.attribute",
 * else the default (required → when the OAS requires it, all, none). Never the own id / href.
 */
export function typedId(owner, f, required) {
  if (!STRING(f) || OWN_ID.test(f.name)) return false;
  const key = `${owner}.${f.name}`;
  const ext = POLICY?.externalIds ?? {};
  if ((ext.deny ?? []).includes(key)) return false;
  if ((ext.allow ?? []).includes(key)) return true;
  if (ext.default === 'all') return true;
  if (ext.default === 'none') return false;
  return required;
}
/** What the policy says under a typed id. */
export const typedIdHelp = (label) => (POLICY?.externalIds?.helperText ?? '').replace('{label}', label);

/** The attribute's name in the API; the IR renames `@valueSchemaLocation` to a plain identifier. */
export const wire = (f) => f.expose ?? f.name;
/** Schema bookkeeping (`@…`): shown on the record page, never asked for. */
export const TECHNICAL = (f) => wire(f).startsWith('@');
/** Set by the service, whatever a request says (field policy `serverManaged`, `managed` of a definition): shown, never asked for. */
export const MANAGED = (f) => !!f.managed || (POLICY?.serverManaged ?? []).includes(f.name);
/** Dates the app fills in itself on every save (field policy `automatic.now`). */
export const AUTOMATIC = (f) => DATE(f) && (POLICY?.automatic?.now ?? []).includes(f.name);
/** A string attribute the form may show as a text input (ids only through the field policy). */
export const EDITABLE = (f, owner, required) => STRING(f) && !TECHNICAL(f) && !MANAGED(f) && (!RAW_ID.test(f.name) || typedId(owner, f, required));
/** Attributes the template has a form control for: text/textarea, date picker, checkbox, enum dropdown, number, JSON. */
export const FORMABLE = (f, owner, required) => !TECHNICAL(f) && !MANAGED(f)
  && (RAW_ID.test(f.name) ? EDITABLE(f, owner, required) : [STRING, DATE, DAY, TIME, BOOL, ENUM, NUMBER, JSONF].some((is) => is(f)));

// ── what it reads as on a page ──

/** Yes / No, a date, an enum label, an amount with its separators, else as it is. */
export function shownAs(f) {
  if (BOOL(f)) return { yesNo: f.name };
  if (DATE(f)) return { dateTime: f.name };
  if (DAY(f)) return { day: f.name };
  if (ENUM(f)) return { oneOf: f.name, labels: valueLabels(f) };
  if (f.decimal) return { number: f.name };
  return JSONF(f) ? { summary: f.name } : { path: wire(f) };
}
export const attributeFact = (f) => ({ label: labelled(f, labelOf(wire(f))), value: shownAs(f) });
