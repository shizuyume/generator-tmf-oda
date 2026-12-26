import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { CORE_SCHEMA, load } from 'js-yaml';
import type { Plugin } from 'vite';
import { arranges, checkLayout, withTheme } from './checkLayout.mjs';
import type { LayoutNames } from './checkLayout.mjs';
import { contrastProblems, fontSheet, paintedFor, recoloured, themeCss, themedPage } from './theme.mjs';
import type { NamedTheme, Theme } from './theme.mjs';

interface RawLayout {
  shell?: { navigation?: string; width?: string; menu?: { group?: string; pages: string[] }[]; aboutApi?: boolean; account?: { signOut: string }; hidden?: string[] };
  theme?: Theme;
  themes?: NamedTheme[];
}

const NEUDELA_CSS = /\/neudela\/dist\/style\.css$/;

/**
 * Imports spec/layout.yaml as data, its `theme` as a stylesheet (`spec/layout.yaml?theme.css`), and its
 * `themes` as a list of stylesheets to choose from (`spec/layout.yaml?themes`) with the layouts that go
 * with them (`spec/layout.yaml?layouts`). A name the app does not have stops dev and build.
 */
export function layoutYaml(): Plugin {
  let root = process.cwd();
  const layoutFile = () => resolve(root, 'spec', 'layout.yaml');
  const customFolder = () => resolve(root, 'src', 'custom');
  // CORE_SCHEMA: a day (`min: 2026-01-31`) stays the text it is
  const readLayout = () => load(readFileSync(layoutFile(), 'utf8'), { schema: CORE_SCHEMA }) as RawLayout;
  /** The theme, or all to choose from; a mistake in the YAML is told by the load of the YAML itself. */
  const readThemes = (): (Theme | undefined)[] => {
    try {
      const { theme, themes = [theme] } = readLayout();
      themes.forEach((t) => themeCss(t));
      return themes;
    } catch {
      return [undefined];
    }
  };
  let shownThemes = '';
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
      const whole = readLayout();
      const { theme, themes, ...layout } = whole;
      const errors = checkLayout(whole, names);
      if (errors.length) this.error(`${file}\n${errors.map((e) => `  - ${e}`).join('\n')}`);
      shownThemes = JSON.stringify(themes ?? [theme]);
      // of several, src/layout/themes.ts puts on the one that is chosen
      if (part === 'theme.css') return themes ? '' : themeCss(theme);
      if (part === 'themes') return `export default ${JSON.stringify((themes ?? []).map((t) => ({ name: t.name, css: themeCss(t), font: fontSheet(t) })))};`;

      // the menu names pages; the app routes by path
      const routed = (arranged: RawLayout) => {
        const { navigation = 'left', width = 'full', menu = [], aboutApi = true, account, hidden = [] } = arranged.shell ?? {};
        return { ...arranged, shell: { navigation, width, menu: menu.map((g) => ({ group: g.group, paths: g.pages.map((p) => names.menu[p]) })), aboutApi, account, hidden: hidden.map((p) => names.menu[p]) } };
      };
      if (part === 'layouts') {
        const own = (themes ?? []).some(arranges) ? themes! : [];
        const app = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).name;
        return `export const app = ${JSON.stringify(app)};\nexport const layouts = ${JSON.stringify(own.map((t) => ({ name: t.name, layout: routed(withTheme(layout, t)) })))};`;
      }
      return `export default ${JSON.stringify(routed(layout))};`;
    },
    transform(code, id) {
      if (!NEUDELA_CSS.test(id.split('?')[0])) return null;
      const themes = readThemes();
      for (const [i, theme] of themes.entries()) {
        if (!theme?.tokens) continue;
        // colours made from the main one can always be read; those the developer picks may not
        const before = contrastProblems([code, themeCss({ ...theme, tokens: undefined })]);
        for (const p of contrastProblems([code, themeCss(theme)])) if (!before.includes(p)) this.warn(`${themes.length > 1 ? `themes[${i}]` : 'theme'}.tokens: ${p}`);
      }
      const css = recoloured(code, themes.length > 1 ? paintedFor(themes as Theme[]) : themes[0]);
      return css === code ? null : css;
    },
    transformIndexHtml(html) {
      const icon = resolve(root, 'public', 'favicon.svg');
      return themedPage(html, readThemes()[0], existsSync(icon) ? readFileSync(icon, 'utf8') : '');
    },
    // another theme changes neudela's stylesheet and index.html too
    handleHotUpdate({ file, server }) {
      if (resolve(file) !== layoutFile() || JSON.stringify(readThemes()) === shownThemes) return undefined;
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
