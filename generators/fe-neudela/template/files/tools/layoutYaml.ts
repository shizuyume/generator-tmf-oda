import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CORE_SCHEMA, load } from 'js-yaml';
import type { Plugin } from 'vite';
import { checkLayout } from './checkLayout.mjs';
import type { LayoutNames } from './checkLayout.mjs';

interface RawLayout {
  shell?: { navigation?: string; menu?: { group?: string; pages: string[] }[] };
}

/** Imports spec/layout.yaml as data. A name the app does not have stops dev and build. */
export function layoutYaml(): Plugin {
  let root = process.cwd();
  return {
    name: 'layout-yaml',
    enforce: 'pre',
    configResolved(config) { root = config.root; },
    load(id) {
      const file = id.split('?')[0];
      if (!file.endsWith('/spec/layout.yaml')) return null;
      const read = (name: string) => {
        const path = resolve(root, 'spec', name);
        this.addWatchFile(path);
        return JSON.parse(readFileSync(path, 'utf8'));
      };
      const names: LayoutNames = read('layout.names.json');
      // CORE_SCHEMA: a day (`min: 2026-01-31`) stays the text it is
      const layout = load(readFileSync(file, 'utf8'), { schema: CORE_SCHEMA }) as RawLayout;
      const errors = checkLayout(layout, names, read('layout.schema.json'));
      if (errors.length) this.error(`${file}\n${errors.map((e) => `  - ${e}`).join('\n')}`);

      // the menu names pages; the app routes by path
      const menu = (layout.shell?.menu ?? []).map((g) => ({ group: g.group, paths: g.pages.map((p) => names.menu[p]) }));
      return `export default ${JSON.stringify({ ...layout, shell: { navigation: layout.shell?.navigation ?? 'left', menu } })};`;
    },
  };
}
