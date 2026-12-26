import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS } from '../paths.mjs';
import { readBehavior } from './behavior.mjs';
import { CHECKS } from './checks/index.mjs';
import { readYaml } from './lines.mjs';
import { modelOf } from './model.mjs';
import { inLanguage, meant, nearest } from './names.mjs';
import { Refusal } from './refusal.mjs';
import { Report } from './report.mjs';
import { shapeProblems } from './shape.mjs';
import { SOURCES, sourceOf } from './sources/index.mjs';

export const SCHEMA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'solution.schema.json');

const listed = (keys) => (keys.length > 1 ? `${keys.slice(0, -1).join(', ')}, atau ${keys.at(-1)}` : keys[0]);

/** What the schema cannot say in words: what a component is made from, and what goes with it. */
function explained(e) {
  if (/^\/components\/\d+$/.test(e.instancePath)) {
    if (e.keyword === 'oneOf') return { what: `component harus punya tepat satu dari ${listed(Object.keys(SOURCES))}`, fix: '' };
    if (e.keyword === 'not') {
      const source = sourceOf(e.data);
      const key = e.schema.anyOf.map((x) => x.required[0]).find((k) => k in e.data);
      return { what: `${key} tidak berlaku untuk component dari ${source}`, fix: 'hapus kunci ini', at: `${e.instancePath}/${key}` };
    }
    if (e.keyword === 'required' && e.schemaPath.includes('oneOf')) return null;
  }
  if (e.propertyName !== undefined) return { what: `"${e.propertyName}" tidak bisa menjadi nama di sini`, fix: e.parentSchema.description ?? '', at: `${e.instancePath}/${e.propertyName}` };
  return undefined;
}

/** A solution.yaml while it is being looked at. */
class Solution {
  constructor(file, data, line, report, results) {
    // results: the folder solutions are generated into, for what is there from the last time
    Object.assign(this, { file, data, line, report, results, dir: path.dirname(file) }, report.of(file, line));
    this.language = data.language ?? 'id';
    /** id → what the component has: its source (sources/), what is chosen of it, its behavior, its title. */
    this.components = new Map();
    this.unusable = new Set(); // reported already
  }

  /** The component somebody wrote down, or null; that there is none is said here. */
  component(id, pointer) {
    if (this.components.has(id)) return this.components.get(id);
    if (!this.unusable.has(id)) this.say(pointer, `tidak ada component "${id}"`, meant(id, this.data.components.map((c) => c.id)));
    return null;
  }

  /** catalog.productOffering as { component, name, resource }, or null. */
  resource(text, pointer) {
    const [id, name] = text.split('.');
    const component = this.component(id, pointer);
    if (!component) return null;
    if (component.resources.has(name)) return { component, name, resource: component.resources.get(name) };
    if (component.misspelled.has(name)) return null; // it was meant to be chosen, and that is said there
    if (component.all.has(name)) {
      this.say(pointer, `${id}.${name} tidak dipilih`, `tambahkan ${name} ke resources milik ${id} (baris ${this.line(`${component.pointer}/resources`)})`);
    } else {
      this.say(pointer, `${id} tidak punya resource "${name}"`, meant(name, component.resources.keys()));
    }
    return null;
  }

  async load() {
    const loaded = await Promise.all(this.data.components.map(async (c, i) => {
      try {
        return await SOURCES[sourceOf(c)].load(c, { dir: this.dir });
      } catch (err) {
        if (!(err instanceof Refusal)) throw err;
        this.unusable.add(c.id);
        this.say(`/components/${i}${err.at}`, err.what, err.fix);
        this.code = err.code ?? this.code;
        return null;
      }
    }));
    loaded.forEach((source, i) => {
      const written = this.data.components[i];
      if (!source || this.components.has(written.id)) return;
      const chosen = written.resources ?? [...source.resources.keys()];
      this.components.set(written.id, {
        ...source, id: written.id, written, pointer: `/components/${i}`,
        misspelled: new Set(chosen.filter((name) => !source.resources.has(name)).map((name) => nearest(name, source.resources.keys()))),
        all: source.resources, resources: new Map([...source.resources].filter(([name]) => chosen.includes(name))),
        basePath: written.basePath ? `/${written.basePath}` : source.basePath,
        behavior: null, actionsKnown: !written.behavior, title: inLanguage(written.title, this.language) ?? inLanguage(source.title, this.language) ?? source.spoken,
      });
    });
    for (const c of this.components.values()) if (c.written.behavior) this.behavior(c);
  }

  behavior(c) {
    const file = path.resolve(this.dir, c.written.behavior);
    const pointer = `${c.pointer}/behavior`;
    if (!fs.existsSync(file)) {
      this.say(pointer, `file ${c.written.behavior} tidak ada`, `alamatnya dihitung dari ${path.basename(this.dir)}/`);
      return;
    }
    const behavior = readBehavior(file, this.report, c.written.spec);
    if (!behavior) return;
    c.behavior = file;
    c.actionsKnown = true;
    if (!c.written.title && behavior.title) c.title = inLanguage(behavior.title, this.language);
    const named = (type) => [...c.all].find(([, r]) => r.type === type)?.[0];
    for (const type of behavior.resources) {
      const name = named(type);
      if (!name) this.say(pointer, `${c.written.behavior} memakai ${type}, dan ${c.written.spec} tidak punya itu`, meant(type, [...c.all.values()].map((r) => r.type)));
      else if (!c.resources.has(name)) this.say(`${c.pointer}/resources`, `${name} tidak dipilih, tetapi ${c.written.behavior} memakainya`, `tambahkan ${name} ke resources`);
    }
    for (const { resource, name } of behavior.actions) c.resources.get(named(resource))?.actions.push(name);
  }
}

/**
 * Reads and checks a solution.yaml.
 *
 * @returns {Promise<{ problems: object[], warnings: object[], model: object | null, code: number }>} each problem is
 *   { file, line, what, fix }. The model (model.mjs) is only there without problems. code is what a command ends with.
 */
export async function checkSolution(file, { results = path.join(RESULTS, 'solutions') } = {}) {
  const report = new Report(path.dirname(path.resolve(file)));
  const done = (model = null, code = 2) => ({ problems: report.problems, warnings: report.warnings, model, code: report.problems.length ? code : 0 });
  let yaml;
  try {
    yaml = readYaml(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    const { say } = report.of(path.resolve(file), () => (err.mark?.line ?? 0) + 1);
    if (err.code === 'ENOENT') say('', 'file ini tidak ada');
    else say('', 'YAML tidak bisa dibaca', err.reason ?? err.message);
    return done();
  }
  const solution = new Solution(path.resolve(file), yaml.data ?? {}, yaml.line, report, results);
  for (const { at, what, fix } of shapeProblems(SCHEMA, yaml.data ?? null, explained)) solution.say(at, what, fix);
  if (report.problems.length) return done(); // what it means is only looked at when it has the right shape
  await solution.load();
  for (const check of CHECKS) await check(solution);
  return done(report.problems.length ? null : modelOf(solution), solution.code);
}
