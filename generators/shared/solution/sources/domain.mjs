import fs from 'node:fs';
import path from 'node:path';
import { DomainError, loadDomain } from '../../ir/domain.mjs';
import { Refusal } from '../refusal.mjs';

/** The attributes of a record of a domain, in the form normalTree has for a spec. */
function treeOf(resource) {
  const wires = (...names) => names.map((wire) => ({ wire, tsType: 'string' }));
  const node = (fields, references, others = []) => ({
    names: [], mixed: [], nest: null,
    values: fields.map((f) => ({ wire: f.name, tsType: f.tsType })),
    objects: references.map((r) => ({ wire: r.name, names: [r.refSchema], node: { names: [r.refSchema], values: [{ wire: 'id' }, { wire: 'name' }], objects: [], lists: [], mixed: [] } }))
      .concat(others.map((r) => ({ wire: r.name, names: [r.targetRef], node: { names: [r.targetRef], values: wires('id', 'name', 'href', '@referredType'), objects: [], lists: [], mixed: [] } }))),
    lists: [],
  });
  const tree = node(resource.fields, resource.resourceRefs, resource.flattenedRefs);
  tree.lists = resource.subResources.map((s) => ({ wire: s.propertyName, names: [s.className], node: node(s.fields, []) }));
  return tree;
}

export async function load(component, { dir }) {
  const file = path.resolve(dir, component.domain);
  if (!fs.existsSync(file)) throw new Refusal(`file ${component.domain} tidak ada`, `alamatnya dihitung dari ${path.basename(dir)}/`, '/domain');
  let ir;
  try {
    ir = loadDomain(file);
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    throw new Refusal(`${component.domain}: ${err.problems.slice(0, 5).join('; ')}`, 'perbaiki YAML domainnya', '/domain');
  }
  const { access } = ir.app;
  const role = access?.role?.resource;
  const written = ir.app.definition;
  return {
    kind: 'domain', file, ir,
    title: null, spoken: written.title ?? ir.meta.specTitle, basePath: `/${ir.meta.basePath}`,
    login: !!access?.login,
    roles: role ? ir.resources.find((r) => r.name === role)?.seedExamples.map((e) => e.value.id) ?? [] : [],
    resources: new Map(ir.resources.map((r) => [r.pathSegment, {
      type: r.name,
      may: [r.operations.list || r.operations.retrieve ? 'read' : null, ...['create', 'update', 'delete'].filter((op) => r.operations[op])].filter(Boolean),
      tree: () => treeOf(r),
      own: new Map(r.resourceRefs.map((x) => [x.name, x.targetResource])),
      // to a record of another component: references in solution.yaml have to say of which
      external: r.flattenedRefs.map((x) => x.name),
      actions: (r.actions ?? []).map((a) => a.name),
    }])),
  };
}
