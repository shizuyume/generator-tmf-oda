// paths.mjs — satu-satunya tempat yang tahu letak folder di repo ini.
// Kode generator dan tool mengimpor dari sini; jangan menghitung `../..` sendiri.
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const here = path.dirname(url.fileURLToPath(import.meta.url));

export const GENERATORS = path.resolve(here, '..');
export const REPO = path.resolve(GENERATORS, '..');
/** Spec TM Forum, tidak masuk git. TMFGEN_DOCUMENTS menunjuk ke folder yang sudah ada, misalnya dari worktree lain. */
export const DOCUMENTS = process.env.TMFGEN_DOCUMENTS ? path.resolve(process.env.TMFGEN_DOCUMENTS) : path.join(REPO, 'documents');
export const SPECS = path.join(REPO, 'specs');
export const RESULTS = path.join(REPO, 'results');

export const CLI = path.join(here, 'cli.mjs');
export const CONFIG_FILE = path.join(GENERATORS, 'tmfgen.config.json');
export const IR_CACHE = path.join(here, 'ir-cache');
/** FEIR yang dibangun ulang dari YAML; aman dihapus. */
export const FEIR_CACHE = path.join(GENERATORS, '.cache', 'feir');
/** Folder kerja sementara milik tool (golden, sweep, build). */
export const WORK = path.join(GENERATORS, '.work');

export const BE_NEST = path.join(GENERATORS, 'be-nest');
export const FE_CRA = path.join(here, 'fe-cra');
export const FE_NEUDELA = path.join(GENERATORS, 'fe-neudela');
/** Generator FE yang berbagi mesin fe-cra: adapter, template/, dan golden/ ada di folder ini. */
export const FE_CRA_KINDS = {
  'fe-default': path.join(GENERATORS, 'fe-default'),
  mui: path.join(GENERATORS, 'fe-lainnya', 'mui'),
  'mcs-common': path.join(GENERATORS, 'fe-lainnya', 'mcs-common'),
};

/** Aplikasi acuan neudela: harus sama persis dengan output generator (dijaga gate). */
export const NEUDELA_LAB = path.join(RESULTS, 'fe-neudela', 'neudela-lab');

/** tmfgen.config.json dengan `targets` yang sudah absolut (di file: relatif terhadap config). */
export function loadConfig() {
  const config = fs.existsSync(CONFIG_FILE) ? JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) : {};
  const targets = {};
  for (const [kind, dir] of Object.entries(config.targets ?? {})) targets[kind] = path.resolve(GENERATORS, dir);
  return { ...config, targets };
}
