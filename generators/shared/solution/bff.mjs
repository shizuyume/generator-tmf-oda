/**
 * The combined views and simple actions of an application (`bff` in solution.yaml): every file checked against
 * what the components can do, and together what the front door carries out (platform/bff, Definitions).
 */
import fs from 'node:fs';
import path from 'node:path';
import { define } from '../bff/define.mjs';
import { readYaml } from './lines.mjs';

/** actions[0].write.input → /actions/0/write/input, as readYaml knows the lines. */
const pointer = (at) => (at === 'file' ? '' : `/${at.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).join('/')}`);

/**
 * @param {object} model with bff: [{ path, file }] and language
 * @param {Record<string, object>} capabilities by component, as the Go generator reported them
 * @returns {{ definitions: { views: object[], actions: object[] } | null, problems: { file: string, line: number, what: string, fix?: string }[] }}
 *   definitions: null when the application has none, or something is wrong
 */
export function combined(model, capabilities) {
  if (!model.bff?.length) return { definitions: null, problems: [] };
  const views = [], actions = [], problems = [];
  const seen = new Map(); // name → where it was first
  for (const { path: name, file } of model.bff) {
    if (!fs.existsSync(file)) {
      problems.push({ file: path.basename(model.file), line: 1, what: `file bff ${name} tidak ada`, fix: `buat ${name}, atau hapus dari bff` });
      continue;
    }
    const { data, line } = readYaml(fs.readFileSync(file, 'utf8'));
    const made = define(data, { language: model.language, capabilities });
    for (const p of made.problems) problems.push({ file: path.basename(file), line: line(pointer(p.at)), what: p.message, ...(p.fix ? { fix: p.fix } : {}) });
    for (const [kind, list, out] of [['views', made.views, views], ['actions', made.actions, actions]]) {
      list.forEach((one, i) => {
        const at = `${kind}/${one.name}`;
        if (seen.has(at)) problems.push({ file: path.basename(file), line: line(`/${kind}/${i}`), what: `${one.name} sudah ada di ${seen.get(at)}`, fix: 'beri nama lain' });
        else seen.set(at, path.basename(file));
        out.push(one);
      });
    }
  }
  return { definitions: problems.length ? null : { views, actions }, problems };
}
