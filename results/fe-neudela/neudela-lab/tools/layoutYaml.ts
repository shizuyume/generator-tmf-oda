import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { CORE_SCHEMA, load } from 'js-yaml';
import type { Plugin } from 'vite';
import { checkLayout } from './checkLayout.mjs';
import type { LayoutNames } from './checkLayout.mjs';
import { contrastProblems, recoloured, themeCss, themedPage } from './theme.mjs';
import type { Theme } from './theme.mjs';

interface RawLayout {
  shell?: { navigation?: string; menu?: { group?: string; pages: string[] }[]; aboutApi?: boolean; account?: { signOut: string }; hidden?: string[] };
  theme?: Theme;
}

const NEUDELA_CSS = /\/neudela\/dist\/style\.css$/;

/**
 * Imports spec/layout.yaml as data, and its `theme` as a stylesheet (`spec/layout.yaml?theme.css`). A
 * name the app does not have stops dev and build.
 */
export function layoutYaml(): Plugin {
  let root = process.cwd();
  const layoutFile = () => resolve(root, 'spec', 'layout.yaml');
  const customFolder = () => resolve(root, 'src', 'custom');
  // CORE_SCHEMA: a day (`min: 2026-01-31`) stays the text it is
  const readLayout = () => load(readFileSync(layoutFile(), 'utf8'), { schema: CORE_SCHEMA }) as RawLayout;
  /** The theme, where a mistake in the YAML is told by the load of the YAML itself. */
  const readTheme = () => {
    try {
      const { theme } = readLayout();
      themeCss(theme);
      return theme;
    } catch {
      return undefined;
    }
  };
  let shownTheme = '';
  return {
    name: 'layout-yaml',
    enforce: 'pre',
    configResolved(config) { root = config.root; },
    load(id) {
      const [file, part] = id.split('?');
      if (!file.endsWith('/spec/layout.yaml')) return null;
      const namesFile = resolve(root, 'spec', 'layout.names.json');
      this.addWatchFile(namesFile);
      const names: LayoutNames = JSON.parse(readFileSync(namesFile, 'utf8'));
      const custom = existsSync(customFolder()) ? readdirSync(customFolder()) : [];
      names.custom = custom.filter((f) => f.endsWith('.tsx')).map((f) => f.slice(0, -'.tsx'.length));
      const { theme, ...layout } = readLayout();
      const errors = checkLayout({ ...layout, theme }, names);
      if (errors.length) this.error(`${file}\n${errors.map((e) => `  - ${e}`).join('\n')}`);
      shownTheme = JSON.stringify(theme);
      if (part === 'theme.css') return themeCss(theme);

      // the menu names pages; the app routes by path
      const menu = (layout.shell?.menu ?? []).map((g) => ({ group: g.group, paths: g.pages.map((p) => names.menu[p]) }));
      const { navigation = 'left', aboutApi = true, account, hidden = [] } = layout.shell ?? {};
      return `export default ${JSON.stringify({ ...layout, shell: { navigation, menu, aboutApi, account, hidden: hidden.map((p) => names.menu[p]) } })};`;
    },
    transform(code, id) {
      if (!NEUDELA_CSS.test(id.split('?')[0])) return null;
      const theme = readTheme();
      if (theme?.tokens) {
        // colours made from the main one can always be read; those the developer picks may not
        const before = contrastProblems([code, themeCss({ ...theme, tokens: undefined })]);
        for (const p of contrastProblems([code, themeCss(theme)])) if (!before.includes(p)) this.warn(`theme.tokens: ${p}`);
      }
      const css = recoloured(code, theme);
      return css === code ? null : css;
    },
    transformIndexHtml(html) {
      const icon = resolve(root, 'public', 'favicon.svg');
      return themedPage(html, readTheme(), existsSync(icon) ? readFileSync(icon, 'utf8') : '');
    },
    // another theme changes neudela's stylesheet and index.html too
    handleHotUpdate({ file, server }) {
      if (resolve(file) !== layoutFile() || JSON.stringify(readTheme()) === shownTheme) return undefined;
      for (const m of server.moduleGraph.idToModuleMap.values()) if (NEUDELA_CSS.test(m.file ?? '')) server.moduleGraph.invalidateModule(m);
      server.ws.send({ type: 'full-reload' });
      return [];
    },
    // a component that appears in src/custom, or goes, decides whether the layout is right
    configureServer(server) {
      const recheck = (file: string) => {
        if (!resolve(file).startsWith(customFolder())) return;
        for (const m of server.moduleGraph.getModulesByFile(resolve(root, 'spec', 'layout.yaml').replaceAll('\\', '/')) ?? []) server.moduleGraph.invalidateModule(m);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', recheck).on('unlink', recheck);
    },
  };
}
