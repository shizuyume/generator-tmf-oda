import { meant, platformNames, RESERVED } from '../names.mjs';

/** What each component is by itself, and what two of them cannot share. */
export default function components(solution) {
  const seen = new Map();
  solution.data.components.forEach(({ id }, i) => {
    if (seen.has(id)) solution.say(`/components/${i}/id`, `id ${id} dipakai dua kali`, `yang pertama di baris ${solution.line(`/components/${seen.get(id)}/id`)}`);
    else if (RESERVED.has(id) || platformNames().has(id)) solution.say(`/components/${i}/id`, `"${id}" tidak bisa menjadi id component, karena dipakai kode hasil generate`, 'pakai kata lain; yang dibaca orang adalah title');
    seen.set(id, i);
  });

  const address = new Map();
  let signIn = null;
  for (const c of solution.components.values()) {
    chosen(solution, c);
    unique(solution, c);
    if (c.notYet) solution.warn(c.pointer, c.notYet, 'component ini diperiksa, tetapi generate berhenti di sini');
    if (c.basePath) {
      const other = address.get(c.basePath);
      if (other) solution.say(`${c.pointer}/${c.written.basePath ? 'basePath' : 'spec'}`, `${other} dan ${c.id} memakai alamat yang sama, ${c.basePath}`, `beri ${c.id} basePath sendiri, misalnya api/${c.id}/v1`);
      address.set(c.basePath, c.id);
    }
    if (c.login && signIn) solution.say(`${c.pointer}/domain`, `${signIn} dan ${c.id} sama-sama punya access.login`, 'aplikasi punya satu tempat orang masuk');
    else if (c.login) signIn = c.id;
  }
}

function chosen(solution, c) {
  (c.written.resources ?? []).forEach((name, i) => {
    if (!c.all.has(name)) solution.say(`${c.pointer}/resources/${i}`, `${c.written.spec} tidak punya resource "${name}"`, meant(name, c.all.keys()));
  });
}

function unique(solution, c) {
  for (const [name, attributes] of Object.entries(c.written.unique ?? {})) {
    const at = `${c.pointer}/unique/${name}`;
    const found = solution.resource(`${c.id}.${name}`, at);
    if (!found) continue;
    const texts = found.resource.tree().values.filter((v) => v.tsType === 'string' && !v.wire.startsWith('@')).map((v) => v.wire);
    for (const a of attributes) if (!texts.includes(a)) solution.say(at, `${c.id}.${name} tidak punya atribut teks "${a}"`, meant(a, texts));
  }
}
