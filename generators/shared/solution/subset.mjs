import yaml from 'js-yaml';

/**
 * What is left of an API when only some of its resources are used: the contract, and what is made of it.
 *
 * The tables are not decided here. normalPlans(doc, ir, { only }) chooses their names among those of the
 * whole API, so that choosing another resource later does not give an existing table another name.
 */

/** `#/components/schemas/Thing/properties/x` → `#/components/schemas/Thing`; Swagger 2: `#/definitions/Thing`. */
const component = (ref) => /^#\/(?:components\/[^/]+|definitions|parameters|responses)\/[^/]+/.exec(ref)?.[0];

/** Every component that something refers to, and what those refer to. */
function reachable(doc, roots) {
  const found = new Set();
  const at = (ref) => ref.slice(2).split('/').reduce((node, key) => node?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], doc);
  const add = (ref) => {
    const key = component(ref);
    if (!key || found.has(key)) return;
    found.add(key);
    follow(at(key));
  };
  const follow = (node) => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') add(value);
      else if (key === 'mapping' && node.propertyName) for (const v of Object.values(value)) add(v.startsWith('#') ? v : `#/${doc.components ? 'components/schemas' : 'definitions'}/${v}`);
      else follow(value);
    }
  };
  follow(roots);
  return found;
}

const only = (object, keep) => Object.fromEntries(Object.entries(object ?? {}).filter(([key]) => keep(key)));

/** The contract with the paths of some resources, their events, the hub, and what these refer to. */
function contract(doc, resources, listeners) {
  const own = resources.flatMap((r) => [r.paths.collection, r.paths.item]).filter(Boolean);
  const events = new Set(listeners.map((l) => l.path));
  const paths = only(doc.paths, (p) => /^\/hub(\/|$)/.test(p) || events.has(p) || own.some((o) => p === o || p.startsWith(`${o}/`)));
  const kept = reachable(doc, paths);
  const out = { ...doc, paths };
  if (doc.components) {
    out.components = Object.fromEntries(Object.entries(doc.components)
      .map(([bucket, all]) => [bucket, bucket === 'securitySchemes' ? all : only(all, (name) => kept.has(`#/components/${bucket}/${name}`))])
      .filter(([, all]) => Object.keys(all).length));
  }
  for (const bucket of ['definitions', 'parameters', 'responses']) if (doc[bucket]) out[bucket] = only(doc[bucket], (name) => kept.has(`#/${bucket}/${name}`));
  const tags = new Set(Object.values(paths).flatMap((item) => Object.values(item).flatMap((op) => op?.tags ?? [])));
  if (doc.tags) out.tags = doc.tags.filter((t) => tags.has(t.name));
  return out;
}

/** A contract as the text of a file. */
export const asYaml = (doc) => yaml.dump(doc, { lineWidth: 110, noRefs: true });

/**
 * @param {object} doc the bundled OpenAPI document
 * @param {object} ir  buildIR of the same document
 * @param {string[]} segments the chosen resources, as in their paths: productOffering
 * @returns {{ doc, ir, names: string[], missing: string[] }} names: of the chosen resources in the IR; missing:
 *   segments the API does not have
 */
export function subset(doc, ir, segments) {
  const missing = segments.filter((s) => !ir.resources.some((r) => r.pathSegment === s));
  const resources = ir.resources.filter((r) => segments.includes(r.pathSegment));
  const names = resources.map((r) => r.name);
  if (missing.length || resources.length === ir.resources.length) return { doc, ir, names, missing };
  const others = ir.resources.filter((r) => !names.includes(r.name)).map((r) => r.name);
  const listeners = ir.listeners.filter((l) => names.includes(l.resource));
  return {
    names,
    missing,
    doc: contract(doc, resources, listeners),
    ir: {
      ...ir,
      resources: resources.map((r) => ({ ...r, resourceRefs: r.resourceRefs.filter((x) => names.includes(x.targetResource)) })),
      listeners,
      // what is said about the others is of no interest
      warnings: ir.warnings.filter((w) => !others.some((name) => new RegExp(`\\b${name}(?![A-Za-z])`).test(w)) || names.some((name) => new RegExp(`\\b${name}(?![A-Za-z])`).test(w))),
    },
  };
}
