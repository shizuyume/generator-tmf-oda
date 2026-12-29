import fs from 'node:fs';
import path from 'node:path';
import { GENERATORS } from '../../paths.mjs';
import { meant } from '../names.mjs';
import { Refusal } from '../refusal.mjs';

const TEMPLATES = path.join(GENERATORS, 'be-go', 'templates', 'files', 'builtin');

/** Built-in components: be-go/templates/files/builtin/<name>/ and emit.RegisterBuiltin have the code. */
const BUILTINS = {
  orchestrator: {
    id: 'flow',
    title: { id: 'Alur', en: 'Flows' },
    basePath: '/api/flow/v1',
    // what people can be allowed to do with it
    rights: path.join(GENERATORS, 'shared', 'flow', 'access.json'),
  },
};

export async function load(component) {
  const b = BUILTINS[component.builtin];
  if (!b) throw new Refusal(`tidak ada component bawaan "${component.builtin}"`, meant(component.builtin, Object.keys(BUILTINS)), '/builtin');
  if (b.id && component.id !== b.id) throw new Refusal(`id component ${component.builtin} selalu ${b.id}, karena tabelnya bernama ${b.id}_…`, `tulis id: ${b.id}`, '/id');
  const { resources } = JSON.parse(fs.readFileSync(b.rights, 'utf8'));
  return {
    kind: 'builtin', file: null, title: b.title, spoken: component.builtin, basePath: b.basePath, login: false, roles: [], ir: null,
    resources: new Map(resources.map((r) => [r.name, { type: null, may: r.rights, tree: null, own: new Map(), actions: r.actions.map((a) => a.name) }])),
    notYet: fs.existsSync(path.join(TEMPLATES, component.builtin)) ? null : `component bawaan ${component.builtin} belum ada di generator`,
  };
}
