import fs from 'node:fs';
import path from 'node:path';
import { DOCUMENTS } from '../../paths.mjs';
import { loadSpec } from '../../ingest/loadSpec.mjs';
import { buildIR } from '../../ir/buildIR.mjs';
import { resolveComponentInputs } from '../../ir/component.mjs';
import { normalTree } from '../../ir/normal.mjs';
import { meant, namesOf } from '../names.mjs';
import { Refusal } from '../refusal.mjs';

const loaded = new Map();

/** The document and what is made of it. A spec is read once, however many solutions use it. */
async function read(file) {
  const key = `${file} ${fs.statSync(file).mtimeMs}`;
  if (!loaded.has(key)) {
    loaded.set(key, loadSpec(file).then((l) => ({ doc: l.doc, ir: buildIR(l, { databaseType: 'postgres' }) })));
  }
  return loaded.get(key);
}

/** tmf632/5.0.0 is a folder in documents/; ./x or ../x is next to solution.yaml. */
function locate(name, dir) {
  if (name.startsWith('.')) {
    const file = path.resolve(dir, name);
    if (!fs.existsSync(file)) throw new Refusal(`${name} tidak ada`, `alamatnya dihitung dari ${path.basename(dir)}/`, '/spec');
    return file;
  }
  if (!fs.existsSync(DOCUMENTS)) throw new Refusal('folder documents/ tidak ada, jadi spec TM Forum tidak bisa dibaca', 'arahkan TMFGEN_DOCUMENTS ke folder itu', '/spec');
  const [tmf, version] = name.split('/');
  const folder = path.join(DOCUMENTS, tmf);
  if (!fs.existsSync(folder)) throw new Refusal(`${tmf} tidak ada di documents/`, meant(tmf, fs.readdirSync(DOCUMENTS).filter((d) => /^tmf\d+$/.test(d))).slice(0, 120), '/spec');
  if (!fs.existsSync(path.join(folder, version))) throw new Refusal(`${name} tidak ada di documents/`, `versi yang ada: ${fs.readdirSync(folder).join(', ')}`, '/spec');
  return path.join(folder, version);
}

export async function load(component, { dir }) {
  const file = locate(component.spec, dir);
  let doc;
  let ir;
  try {
    const { spec } = fs.statSync(file).isDirectory() ? resolveComponentInputs(file) : { spec: file };
    ({ doc, ir } = await read(spec));
  } catch (err) {
    throw Object.assign(new Refusal(`${component.spec} tidak bisa dibaca: ${String(err.message).split('\n')[0]}`, 'spec-nya rusak; pakai versi lain, atau salinan yang sudah diperbaiki (./…)', '/spec'), { code: 3 });
  }
  const names = namesOf(ir.meta.tmfNumber);
  const resources = new Map(ir.resources.map((r) => [r.pathSegment, {
    type: r.specName ?? r.name,
    may: [r.operations.list || r.operations.retrieve ? 'read' : null, ...['create', 'update', 'delete'].filter((op) => r.operations[op])].filter(Boolean),
    tree: () => normalTree(doc, r.specName ?? r.name),
    own: new Map(r.resourceRefs.map((x) => [x.name, x.targetResource])),
    actions: [],
  }]));
  return {
    kind: 'spec', file, resources, login: false, roles: [], ir,
    title: names.title ?? null, spoken: ir.meta.specTitle, tmf: ir.meta.tmfNumber,
    basePath: `/${ir.meta.basePath.replace(/^\/|\/$/g, '')}`,
  };
}
