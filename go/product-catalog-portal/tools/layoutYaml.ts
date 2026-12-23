import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { load } from 'js-yaml';
import type { Plugin } from 'vite';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Problems of a layout: first its JSON Schema, then every name it uses against the frontend spec. */
export function checkLayout(layout: any, spec: any, schema: object): string[] {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile<any>(schema);
  if (!validate(layout)) return validate.errors!.map((e) => `${e.instancePath || '/'}: ${e.message}`);

  const errors: string[] = [];
  const known = (names: string[], used: string[], where: string) => {
    for (const n of used) if (!names.includes(n)) errors.push(`${where}: "${n}" is not in the spec (known: ${names.join(', ')})`);
  };
  const once = (used: string[], where: string) => {
    for (const n of new Set(used.filter((x, i) => used.indexOf(x) !== i))) errors.push(`${where}: "${n}" is placed more than once`);
  };
  const keys = (list: any[]) => list.map((x) => x.key as string);

  const { pages } = spec.app;
  const menu = (layout.shell?.menu ?? []).flatMap((g: any) => g.pages);
  known(Object.keys(pages), menu, 'shell.menu');
  once(menu, 'shell.menu');

  for (const [key, page] of Object.entries<any>(layout.pages ?? {})) {
    const config = pages[key]?.config;
    if (!config) {
      errors.push(`pages: "${key}" is not a resource page of the spec`);
      continue;
    }
    const { list, form, detail } = config;
    if (page.statusField) known(Object.keys(list.rowFrom), [page.statusField], `${key}.statusField`);
    if (page.list?.columns) {
      known(keys(list.columns), page.list.columns, `${key}.list.columns`);
      const flexible = list.columns.filter((c: any) => c.width === undefined && page.list.columns.includes(c.key)).length;
      if (flexible !== 1) errors.push(`${key}.list.columns: keep exactly one column without a fixed width, found ${flexible}`);
    }
    if (page.list?.filters) known(keys(list.filterFields), page.list.filters, `${key}.list.filters`);

    if (page.form && !form) errors.push(`${key}.form: the resource has no create form`);
    else if (page.form) {
      const names = form.fields.map((f: any) => f.name);
      const hidden: string[] = page.form.hidden ?? [];
      const placed: string[] = page.form.sections.flatMap((s: any) => s.fields.map((f: any) => f.field ?? f));
      known(names, [...placed, ...hidden], `${key}.form`);
      once([...placed, ...hidden], `${key}.form`);
      once(keys(page.form.sections), `${key}.form.sections`);
      for (const f of form.fields) {
        if (hidden.includes(f.name) && (f.required || f.section?.required)) errors.push(`${key}.form.hidden: "${f.name}" is required`);
      }
      const left = names.filter((n: string) => !placed.includes(n) && !hidden.includes(n));
      if (left.length && (page.form.unplaced ?? layout.defaults?.form?.unplaced) === 'error') errors.push(`${key}.form: not placed: ${left.join(', ')}`);
    }

    if (page.detail && !detail) errors.push(`${key}.detail: the resource has no record page`);
    else if (page.detail) {
      const collections = detail.collections.map((c: any) => c.tab);
      const attributes = [...detail.overview.main, ...detail.overview.aside]
        .filter((b: any) => b.block === 'key-value').flatMap((b: any) => b.items.map((i: any) => i.path));
      for (const [area, blocks] of Object.entries<any[]>(page.detail.areas ?? {})) {
        for (const b of blocks) {
          const where = `${key}.detail.areas.${area}.${b.block}`;
          if (b.block === 'stats' && b.items) known(keys(detail.overview.stats.items), b.items, where);
          if (b.block === 'key-value') known(attributes, b.items, where);
          if (b.block === 'entity-rows') known(collections, [b.source], where);
        }
      }
      const shown = (page.detail.tabs ?? []).flatMap((t: any) => t.show);
      known(collections, shown, `${key}.detail.tabs`);
      once(shown, `${key}.detail.tabs`);
      once([...keys(page.detail.tabs ?? []), 'overview'], `${key}.detail.tabs`);
    }
  }
  return errors;
}

/** Imports `*.layout.yaml` as data, checked against its schema and the spec; a problem stops dev and build. */
export function layoutYaml(options: { spec: string; schema: string }): Plugin {
  let root = process.cwd();
  return {
    name: 'layout-yaml',
    enforce: 'pre',
    configResolved(config) { root = config.root; },
    load(id) {
      const file = id.split('?')[0];
      if (!file.endsWith('.layout.yaml')) return null;
      const specFile = resolve(root, options.spec);
      const schemaFile = resolve(root, options.schema);
      this.addWatchFile(specFile);
      this.addWatchFile(schemaFile);

      const spec = load(readFileSync(specFile, 'utf8')) as any;
      const layout = load(readFileSync(file, 'utf8')) as any;
      const errors = checkLayout(layout, spec, JSON.parse(readFileSync(schemaFile, 'utf8')));
      if (errors.length) this.error(`${file}\n${errors.map((e) => `  - ${e}`).join('\n')}`);

      // the menu names pages; the app routes by path
      const pathOf = (page: string) => spec.app.navigation.find((n: any) => n.page === page)?.path;
      const menu = (layout.shell?.menu ?? []).map((g: any) => ({ group: g.group, paths: g.pages.map(pathOf) }));
      return `export default ${JSON.stringify({ ...layout, shell: { navigation: layout.shell?.navigation ?? 'left', menu } })};`;
    },
  };
}
