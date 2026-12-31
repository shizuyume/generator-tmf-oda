import { meant } from '../names.mjs';

/** Something that stands for a record: it has an id, and says so by its name or by @referredType. */
const isReference = (node) => {
  const has = (wire) => node.values.some((v) => v.wire === wire);
  return has('id') && (has('@referredType') || node.names.some((n) => /Ref$|Ref[A-Z]|RefOrValue$/.test(n ?? '')));
};
const attributes = (node) => [...node.objects, ...node.lists, ...node.values, ...node.mixed].map((x) => x.wire);

/**
 * Follows a path through the attributes of a record.
 *
 * @returns {{ what: string, fix: string } | null} what is wrong with it
 */
export function wrongPath(tree, path) {
  const steps = path.match(/[^.[\]]+(\[[^\]]*\])?/g);
  let node = tree;
  const been = [];
  for (const step of steps) {
    const [, name, , filter] = /^([^[]+)(\[([^\]]*)\])?$/.exec(step);
    been.push(name);
    const list = node.lists.find((l) => l.wire === name);
    const next = list ?? node.objects.find((o) => o.wire === name);
    if (!next?.node) {
      return attributes(node).includes(name)
        ? { what: `${name} bukan rujukan`, fix: 'yang diperiksa hanya rujukan ke sebuah record: yang punya id' }
        : { what: `tidak ada atribut "${name}"`, fix: meant(name, [...node.objects, ...node.lists].map((x) => x.wire)) };
    }
    if (filter) {
      const [key] = filter.split('=');
      if (!list) return { what: `${name} bukan daftar, jadi [${filter}] tidak berarti`, fix: `tulis ${name} saja` };
      if (!next.node.values.some((v) => v.wire === key)) return { what: `baris ${name} tidak punya atribut "${key}"`, fix: meant(key, next.node.values.map((v) => v.wire)) };
    }
    node = next.node;
    if (list && step === steps.at(-1) && !isReference(node)) {
      const inside = node.objects.filter((o) => isReference(o.node)).map((o) => `${been.join('.')}.${o.wire}`);
      return { what: `${name} adalah daftar, bukan rujukan`, fix: inside.length ? `rujukannya di dalam barisnya: ${inside.join(' atau ')}` : 'pilih rujukan di dalam barisnya' };
    }
  }
  return isReference(node) ? null : { what: `${been.at(-1)} bukan rujukan`, fix: 'yang diperiksa hanya rujukan ke sebuah record: yang punya id' };
}

/** `references`: an attribute that is there, and records that somebody has. */
export default function references(solution) {
  const seen = new Map();
  (solution.data.references ?? []).forEach((r, i) => {
    const pointer = `/references/${i}`;
    const [id, name, ...rest] = r.from.split('.');
    const path = rest.join('.');
    const plain = r.from.replaceAll('[]', '');
    if (seen.has(plain)) solution.say(`${pointer}/from`, `${r.from} ditulis dua kali`, `gabungkan dengan baris ${solution.line(`/references/${seen.get(plain)}`)}`);
    seen.set(plain, i);
    const from = solution.resource(`${id}.${name}`, `${pointer}/from`);
    [r.to].flat().forEach((target, j) => {
      const to = solution.resource(target, Array.isArray(r.to) ? `${pointer}/to/${j}` : `${pointer}/to`);
      if (from && to?.component.id === id && !from.resource.own.has(path)) solution.say(`${pointer}/to`, `${r.from} menunjuk ke ${target} di component yang sama`, 'yang ditulis di sini hanya relasi ke component lain');
    });
    if (!from) return;
    if (!from.resource.tree) {
      solution.say(`${pointer}/from`, `${id}.${name} tidak punya rujukan`, 'hanya component dari spec dan domain yang punya');
      return;
    }
    const own = from.resource.own.get(path);
    const wrong = own ? { what: `${path} menunjuk ke ${own} di component yang sama`, fix: 'relasi ini sudah dijaga service sendiri; hapus baris ini' } : wrongPath(from.resource.tree(), path);
    if (wrong) solution.say(`${pointer}/from`, `${id}.${name}.${path}: ${wrong.what}`, wrong.fix);
  });
  for (const c of solution.components.values()) {
    for (const [name, r] of c.resources) {
      for (const path of r.external ?? []) {
        if (!seen.has(`${c.id}.${name}.${path}`)) solution.say(c.pointer, `${c.id}.${name}.${path} menunjuk record component lain, dan belum ada yang menyebut component mana`, `tambahkan ke references: { from: ${c.id}.${name}.${path}, to: <component>.<resource> }`);
      }
    }
  }
}
