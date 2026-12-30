/**
 * What is wrong with the layout file of a portal, as every other file of an application is reported: its line, what,
 * and how to make it right. The rules are those of the portal itself (fe-neudela/template/files/tools/checkLayout.mjs),
 * which names a place in words: `themes[1] (Papan): order.productOrder.list.columns: "nomor" does not exist (known: …)`.
 */
import { part, readYaml } from './lines.mjs';
import { meant } from './names.mjs';

const pointer = (...keys) => keys.map((k) => `/${part(k)}`).join('');
const at = (data, keys) => keys.reduce((v, k) => v?.[k], data);

/** Where a key or a value is, below a place: the first one, in the order of the file. */
function find(value, name, keys) {
  if (value === null || typeof value !== 'object') return String(value) === name ? keys : null;
  for (const [k, v] of Object.entries(value)) {
    if (k === name && !Array.isArray(value)) return [...keys, k];
    const found = find(v, name, [...keys, Array.isArray(value) ? Number(k) : k]);
    if (found) return found;
  }
  return null;
}

/** `order.productOrder.list.columns` below a layout or one of its themes → its keys, as far as they are there. */
function placeOf(data, base, said) {
  const pages = at(data, [...base, 'pages']) ?? {};
  const page = Object.keys(pages).filter((p) => said === p || said.startsWith(`${p}.`)).sort((a, b) => b.length - a.length)[0];
  const [start, rest] = page ? [[...base, 'pages', page], said.slice(page.length + 1)] : [base, said];
  const keys = [...start];
  for (const k of rest.split(/[.[\]"]+/).filter(Boolean)) {
    const next = at(data, [...keys, k]);
    if (next === undefined) break;
    keys.push(k);
  }
  return keys;
}

/** What the rules say, in the words of `tmfgen solution`; the rest is said as it is. */
function inWords(message) {
  const [, of = '', name, known] = /^(\S+: )?"([^"]*)" (?:does not exist|is not a resource page) \(known: (.*)\)$/.exec(message) ?? [];
  if (name !== undefined) return { what: `${of}tidak ada "${name}"`, fix: known === 'none' ? 'hapus baris itu' : meant(name, known.split(', ')) };
  const [, twice] = /^"([^"]*)" is (?:placed|there) more than once$/.exec(message) ?? [];
  if (twice !== undefined) return { what: `"${twice}" tertulis lebih dari satu kali`, fix: 'sisakan satu' };
  const [, both] = /^"([^"]*)" is in shell\.menu as well$/.exec(message) ?? [];
  if (both !== undefined) return { what: `"${both}" juga ada di shell.menu`, fix: 'hapus dari hidden, atau dari menu' };
  const [, key] = /^must NOT have additional properties \((.*)\)$/.exec(message) ?? [];
  if (key !== undefined) return { what: `kunci "${key}" tidak dikenal`, fix: 'hapus, atau betulkan namanya' };
  const [, allowed] = /^must be equal to (?:one of the allowed values|constant) \((.*)\)$/.exec(message) ?? [];
  if (allowed !== undefined) return { what: 'nilainya tidak dikenal', fix: `yang boleh: ${allowed}` };
  return { what: message, fix: 'betulkan di baris itu; arti setiap kunci ada di spec/layout.schema.json milik portal' };
}

/**
 * @param {string} text of the layout file
 * @param {string[]} messages of checkPortalLayout
 * @returns {{ line: number, what: string, fix: string }[]}
 */
export function layoutProblems(text, messages) {
  if (!messages.length) return [];
  let read;
  try {
    read = readYaml(text);
  } catch (err) {
    return [{ line: (err.mark?.line ?? 0) + 1, what: 'YAML tidak bisa dibaca', fix: err.reason ?? err.message }];
  }
  const { data, line } = read;
  const out = [];
  for (const whole of messages) {
    const [, theme, inTheme] = /^themes\[(\d+)\] \([^)]*\): (.*)$/s.exec(whole) ?? [];
    const base = theme === undefined ? [] : ['themes', Number(theme)];
    const [, said, message] = /^([^\s:]*): (.*)$/s.exec(inTheme ?? whole) ?? [undefined, '', whole];
    // the shape of the YAML is told by a JSON pointer already
    const extra = /^must NOT have additional properties \((.*)\)$/.exec(message)?.[1];
    let place = said.startsWith('/') ? `${said === '/' ? '' : said}${extra === undefined ? '' : `/${part(extra)}`}` : null;
    if (place === null) {
      const keys = placeOf(data, base, said);
      const name = /"([^"]*)"/.exec(message)?.[1];
      place = pointer(...((name !== undefined && find(at(data, keys), name, keys)) || keys));
    }
    const found = { line: line(place), ...inWords(message) };
    // "must match one of" and the like say again what another message says better
    if (!out.some((x) => x.line === found.line && x.what === found.what)) out.push({ ...found, what: `${said && !said.startsWith('/') ? `${said}: ` : ''}${found.what}` });
  }
  return out;
}
