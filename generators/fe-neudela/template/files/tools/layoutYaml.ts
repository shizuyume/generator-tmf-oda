import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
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
      const layout = load(readFileSync(file, 'utf8')) as RawLayout;
      const errors = checkLayout(layout, names, read('layout.schema.json'));
      if (errors.length) this.error(`${file}\n${errors.map((e) => `  - ${e}`).join('\n')}`);

      // the menu names pages; the app routes by path
      const menu = (layout.shell?.menu ?? []).map((g) => ({ group: g.group, paths: g.pages.map((p) => names.menu[p]) }));
      return `export default ${JSON.stringify({ ...layout, shell: { navigation: layout.shell?.navigation ?? 'left', menu } })};`;
    },
  };
}
