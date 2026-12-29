// neudela-flow-runtime.mjs — the TypeScript of the flow part (template/parts/flow), importable by the tools:
// they check the very code the app runs. What it takes from the app itself comes from the lab, as in
// runtime.mjs, except what differs from app to app: the language, and what src/portal says about the app.
// Every language is a copy of the modules of its own. Only .ts modules (no JSX).
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { registerHooks } from 'node:module';
import { FE_NEUDELA, NEUDELA_LAB } from '../../shared/paths.mjs';

/** The part, laid out as in an app: src/flow, mock. */
export const PART = path.join(FE_NEUDELA, 'template', 'parts', 'flow');
const ROOTS = [PART, NEUDELA_LAB];
const HREFS = ROOTS.map((r) => `${url.pathToFileURL(r).href}/`);
const rootOf = (href) => ROOTS[HREFS.findIndex((h) => href?.startsWith(h))];

/** Modules an app has of its own: here only what the part reads of them. */
const OWN = {
  'src/app/env': (lang) => `export const LANG = '${lang}', TMF_BASE = '', ACCESS = undefined, SESSION = undefined;`,
  'src/portal/components': () => "export const FLOW = 'flow', CURRENCY = 'IDR', TIME_ZONE = 'Asia/Jakarta';",
  'src/portal/service': () => 'export const apiAt = (component) => `/api/${component}/v1`;',
};
const OWN_URL = 'flow-own:';

// Days and numbers as a browser set to en-US writes them, whatever the computer is set to (see runtime.mjs).
Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-US', languages: ['en-US'] }, configurable: true, writable: true });

registerHooks({
  resolve(specifier, context, next) {
    const root = rootOf(context.parentURL);
    if (!specifier.startsWith('.') || !root) return next(specifier, context);
    const query = new URL(context.parentURL).search;
    const base = path.resolve(path.dirname(url.fileURLToPath(context.parentURL)), specifier);
    const rel = path.relative(root, base).replaceAll('\\', '/');
    if (OWN[rel]) return { url: `${OWN_URL}${rel}${query}`, format: 'module', shortCircuit: true };
    for (const r of ROOTS) {
      const at = path.join(r, rel);
      const file = [at, `${at}.ts`, path.join(at, 'index.ts')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (file) return next(`${url.pathToFileURL(file).href}${query}`, context);
    }
    return next(specifier, context);
  },
  load(address, context, next) {
    if (address.startsWith(OWN_URL)) {
      const { pathname, searchParams } = new URL(address);
      return { format: 'module', source: OWN[pathname](searchParams.get('lang') ?? 'id'), shortCircuit: true };
    }
    const loaded = next(address, context);
    if (!rootOf(address)) return loaded;
    return { ...loaded, source: String(loaded.source).replaceAll('import.meta.env', '({})') };
  },
});

/** A module by its path, of the part or else of the app: `flow/arrange.ts`, `../mock/flow.ts`, `service/api.ts`. */
export const runtime = (file, lang = 'id') => import(`${url.pathToFileURL(ROOTS.map((r) => path.join(r, 'src', file)).find((f) => fs.existsSync(f)) ?? file).href}?lang=${lang}`);
