// runtime.mjs — the TypeScript of a generated app, importable by the tools: they check the very code
// the app runs, not a copy. Node strips the types; imports get their extension here, and Vite's
// import.meta.env is empty. Only .ts modules (no JSX).
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { registerHooks } from 'node:module';
import { NEUDELA_LAB } from '../../shared/paths.mjs';

const SRC = path.join(NEUDELA_LAB, 'src');
const ROOT = url.pathToFileURL(SRC).href;

// The app writes days and numbers the way the browser's language variant does (format.ts), and Node takes
// that from the computer: en-ID here, en-US there. The checks expect what a browser set to en-US shows.
Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-US', languages: ['en-US'] }, configurable: true, writable: true });

registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith('.') || !context.parentURL?.startsWith(ROOT)) return next(specifier, context);
    const base = path.resolve(path.dirname(url.fileURLToPath(context.parentURL)), specifier);
    const file = [base, `${base}.ts`, path.join(base, 'index.ts')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
    return next(file ? url.pathToFileURL(file).href : specifier, context);
  },
  load(address, context, next) {
    const loaded = next(address, context);
    if (!address.startsWith(ROOT)) return loaded;
    return { ...loaded, source: String(loaded.source).replaceAll('import.meta.env', '({})') };
  },
});

/** A module of the app, by its path under src/: `resource/payload.ts`. */
export const runtime = (file) => import(url.pathToFileURL(path.join(SRC, file)).href);
