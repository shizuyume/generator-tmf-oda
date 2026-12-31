// portalKit.mjs — the portals the tools check: made in memory from golden/portal/<name>, which has the model of an
// application and what its components can do as the other generators gave them (portalRecord.mjs; kept up to date by
// shared/solution/tools/solution-example.mjs --update). Neither Go nor documents/ is needed.
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { define } from '../../shared/bff/define.mjs';
import { loadDomain } from '../../shared/ir/domain.mjs';
import { FE_NEUDELA, GENERATORS, NEUDELA_LAB, SPECS, WORK } from '../../shared/paths.mjs';
import { completed, portalFiles, portalSpec, starterPortalLayout } from '../src/portal/index.mjs';
import { readFile, writeFile } from '../src/scaffold.mjs';

export const GOLDEN = path.join(FE_NEUDELA, 'golden', 'portal');
/** Every folder with a model. */
export const CASES = fs.readdirSync(GOLDEN, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(GOLDEN, e.name, 'model.json'))).map((e) => e.name).sort();

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const text = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : undefined);

/** The model as the solution step gives it, with the models of its APIs. */
export function inputOf(name) {
  const at = (file) => path.join(GOLDEN, name, file);
  const model = json(at('model.json'));
  const capabilities = {};
  for (const c of model.components) {
    if (fs.existsSync(at(`${c.id}.capabilities.json`))) capabilities[c.id] = json(at(`${c.id}.capabilities.json`)); // the orchestrator has no list
    if (fs.existsSync(at(`${c.id}.api.json`))) c.ir = json(at(`${c.id}.api.json`));
    if (fs.existsSync(at(`${c.id}.domain.yaml`))) c.ir = loadDomain(at(`${c.id}.domain.yaml`));
  }
  const own = (file) => path.join(SPECS, 'solutions', name, file);
  const examples = text(own('examples.yaml'));
  return { model, capabilities, layout: text(own('portal.layout.yaml')), examples: examples && yaml.load(examples, { schema: yaml.CORE_SCHEMA }), documents: flowsOf(model, own('flows')), doors: doorsOf(own('bff'), model.language, capabilities) };
}

/** What the front door of an application does itself. */
function doorsOf(dir, language, capabilities) {
  const all = (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.bff.yaml')).sort() : []).map((f) => define(yaml.load(text(path.join(dir, f)), { schema: yaml.CORE_SCHEMA }), { language, capabilities }));
  const problems = all.flatMap((d) => d.problems);
  if (problems.length) throw new Error(`${dir}: ${problems.map((p) => `${p.at}: ${p.message}`).join('; ')}`);
  return { views: all.flatMap((d) => d.views), actions: all.flatMap((d) => d.actions) };
}

/** The flow files of an application; those of the contract where it has none of its own yet. */
function flowsOf(model, dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.flow.yaml')).sort().map((f) => path.join(dir, f)) : [path.join(GENERATORS, 'shared', 'flow', 'testdata', 'examples.flow.yaml')];
  const all = files.flatMap((f) => yaml.loadAll(text(f)));
  return (model.flows ?? []).map((name) => all.find((d) => d.name === name)).filter(Boolean);
}

/** `starter` = arranged by the generator, although the application has a layout of its own. */
export function portalOf(name, { starter = false } = {}) {
  const { model, capabilities, layout, examples, documents, doors } = inputOf(name);
  const made = portalSpec(model, capabilities, doors);
  const spec = completed(made.spec);
  return { ...made, spec, layout: starter || !layout ? starterPortalLayout(spec) : layout, files: portalFiles(spec, { ...(starter || !layout ? {} : { layout }), examples, doors, flows: { capabilities, documents } }) };
}

/** Writes what is different, takes away what is no longer there, and lends the app the packages of the lab. */
export function writePortal(files, dir) {
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (['node_modules', 'dist', '.vite'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
  for (const file of walk(dir)) if (!files.has(path.relative(dir, file).split(path.sep).join('/'))) fs.rmSync(file);
  for (const [rel, content] of files) {
    const file = path.join(dir, rel);
    if (!fs.existsSync(file) || readFile(file) !== content) writeFile(file, content);
  }
  const packages = path.join(dir, 'node_modules');
  if (!fs.existsSync(packages)) fs.symlinkSync(path.join(NEUDELA_LAB, 'node_modules'), packages, 'junction');
  return dir;
}
export const workDir = (name) => path.join(WORK, 'portal', name);
