// portalRecord.mjs — what the checks of the portal keep of an application (golden/portal/<name>), from what `tmfgen
// solution generate` knows of it: the model, what each component can do, and of each API what the portal reads. So the
// pages, the mock data and their tests are those of the application that really runs, and nobody writes them by hand.
// Only identity.grants stays as it is there: what each role of the examples may do is for the tests to say.
import fs from 'node:fs';
import path from 'node:path';
import { GOLDEN } from './portalKit.mjs';

const pick = (o, ...keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
const json = (value) => `${JSON.stringify(value, null, 1)}\n`;
const has = (name) => fs.existsSync(path.join(GOLDEN, name, 'model.json'));
const text = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

const refOf = (f) => ({ ...pick(f, 'name', 'targetRef'), columns: (f.columns ?? []).map((c) => pick(c, 'name', 'sourceProp')) });
const listOf = (s) => ({ ...pick(s, 'propertyName', 'itemRef', 'requiredFields'), flattenedRefs: (s.flattenedRefs ?? []).map(refOf) });
/** The part of the model of an API that src/portal reads (component.mjs, mock.mjs). */
const apiOf = (ir) => ({ resources: ir.resources.map((r) => ({
  ...pick(r, 'name', 'specName', 'pathSegment'),
  paths: pick(r.paths, 'collection', 'item'),
  fields: r.fields.map((f) => ({ name: f.name, ...(f.column ? { column: pick(f.column, 'type', 'length') } : {}) })),
  flattenedRefs: (r.flattenedRefs ?? []).map(refOf),
  subResources: (r.subResources ?? []).map(listOf),
  ...(r.createShape ? { createShape: pick(r.createShape, 'required', 'properties') } : {}),
  ...(r.updateShape ? { updateShape: pick(r.updateShape, 'required', 'properties') } : {}),
  operations: Object.fromEntries(Object.entries(r.operations).map(([k, v]) => [k, !!v])),
})) });

/** @returns {Map<string, string>} the files of golden/portal/<name>, without those portal-check.mjs makes from them */
export function recorded(model, capabilities) {
  const files = new Map();
  const kept = has(model.name) ? JSON.parse(text(path.join(GOLDEN, model.name, 'model.json'))).identity : null;
  files.set('model.json', json({
    $schema: model.apiVersion, ...pick(model, 'name', 'title', 'language', 'timeZone', 'currency', 'port', 'broker'),
    components: model.components.map((c) => pick(c, 'id', 'title', 'kind', 'source', 'builtin', 'resources', 'basePath')),
    ...pick(model, 'references', 'services', 'entry'),
    identity: { ...model.identity, grants: kept?.grants ?? model.identity.grants },
    flows: model.flows.map((f) => path.basename(f.path).replace(/\.flow\.yaml$/, '')),
    portal: { layout: null },
  }));
  for (const c of model.components) {
    if (capabilities[c.id]) files.set(`${c.id}.capabilities.json`, json({ ...capabilities[c.id], revision: '0' }));
    if (c.kind === 'spec') files.set(`${c.id}.api.json`, json(apiOf(c.ir)));
    if (c.kind === 'domain') files.set(`${c.id}.domain.yaml`, text(c.file));
  }
  return files;
}

/** The files that are not as they are kept; none when the application is not one of the examples of the portal. */
export function differing(name, files) {
  if (!has(name)) return [];
  const dir = path.join(GOLDEN, name);
  const mine = (f) => /^model\.json$|\.(capabilities|api)\.json$|\.domain\.yaml$/.test(f);
  return [...new Set([...files.keys(), ...fs.readdirSync(dir).filter(mine)])].filter((f) => !fs.existsSync(path.join(dir, f)) || text(path.join(dir, f)) !== files.get(f));
}
/** Writes them, and takes away what is no longer there. */
export function keep(name, files) {
  if (!has(name)) return;
  for (const f of differing(name, files)) {
    const file = path.join(GOLDEN, name, f);
    if (files.has(f)) fs.writeFileSync(file, files.get(f));
    else fs.rmSync(file);
  }
}
