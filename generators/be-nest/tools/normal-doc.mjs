/**
 * docs/solution-engine/07-normalisasi-daftar.md: the tables of five APIs as trees, and for every spec how many
 * tables it has in third normal form and which columns stay JSON. normal-check.mjs writes and checks it.
 */
export const FIVE = { 'tmf632/5.0.0': 'Pelanggan', 'tmf620/5.0.0': 'Katalog', 'tmf622/5.0.0': 'Pesanan', 'tmf687/4.0.0': 'Stok', 'tmf678/5.0.0': 'Tagihan' };
const REASON = {
  'an object the spec gives no attributes': 'objek yang atributnya tidak disebut spec',
  'an object in one form, something else in another': 'objek di satu bentuk, bukan objek di bentuk lain',
  'lists in lists (coordinates): only the whole says anything': 'daftar di dalam daftar (koordinat): hanya bermakna sebagai satu kesatuan',
};

/** The tables below a record, each with what it is to the one above; what was drawn before is not drawn again. */
function treeOf({ plans, names }) {
  const byKey = new Map(plans.flatMap(p => p.entities).map(e => [e.key, e]));
  const table = key => names.get(key).tableName;
  const lines = [];
  const drawn = new Set();
  const draw = (key, prefix) => {
    const e = byKey.get(key);
    const below = e.relations.filter(r => ['many-to-one-ref', 'one-to-many', 'self-many'].includes(r.kind));
    below.forEach((r, i) => {
      const last = i === below.length - 1;
      const name = table(r.targetKey);
      const many = r.kind === 'many-to-one-ref' ? '' : ' [n]';
      const again = r.kind === 'self-many' ? ' (tabel yang sama)' : drawn.has(name) && byKey.get(r.targetKey).relations.some(x => !x.kind.startsWith('many-to-one-owner')) ? ' (isinya di atas)' : '';
      const note = r.refused?.length ? ' (hanya rujukan)' : r.checks ? ' (diperiksa ada)' : '';
      lines.push(`${prefix}${last ? '└─' : '├─'} ${r.wire ?? r.property}${many}: ${name}${again}${note}`);
      if (r.kind === 'self-many' || drawn.has(name)) return;
      drawn.add(name);
      draw(r.targetKey, `${prefix}${last ? '   ' : '│  '}`);
    });
  };
  for (const p of plans) {
    const root = p.entities[0].key;
    lines.push(table(root));
    drawn.add(table(root));
    draw(root, '');
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

/** @param specs every spec: { at, tables, plans, names, exceptions, references }, or { at, error } */
export function listOfTables(specs) {
  const rows = [];
  const trees = {};
  const readable = specs.filter(s => !s.error);
  const total = of => readable.reduce((sum, s) => sum + of(s), 0);
  for (const { at, error, tables, exceptions, references, ...planned } of specs) {
    if (error) {
      rows.push(`| ${at} | – | – | tidak bisa dibaca: ${error.split('\n')[0].slice(0, 60)} | |`);
      continue;
    }
    // value and the values of its list are one attribute
    const attributes = new Map(exceptions.map(e => [e.path.replace(/\.value\.value$/, '.value').split('.').slice(-2).join('.'), REASON[e.reason] ?? e.reason]));
    const usual = REASON['an object the spec gives no attributes'];
    const free = [...attributes].filter(([, r]) => r === usual).map(([n]) => `\`${n}\``);
    const other = [...attributes].filter(([, r]) => r !== usual).map(([n, r]) => `\`${n}\` (${r})`);
    rows.push(`| ${at} | ${tables} | ${exceptions.length} | ${[...free, ...other].join(', ') || 'tidak ada'} | ${[...new Set(references.map(r => `\`${r.path}\``))].join(', ')} |`);
    if (FIVE[at]) trees[at] = [tables, treeOf(planned)];
  }
  return page(trees, rows, { specs: readable.length, tables: total(s => s.tables), json: total(s => s.exceptions.length) });
}

const page = (trees, rows, totals) => `# Daftar tabel dalam bentuk normal ketiga

Dibuat oleh \`node generators/be-nest/tools/normal-check.mjs --update\`; jangan diedit. Aturannya ada di [07-normalisasi.md](07-normalisasi.md).

## 1. Tabel kelima component Penjualan

Cara membaca: \`atribut: tabel\`. \`[n]\` = daftar, jadi barisnya menunjuk ke pemiliknya (\`owner_id\`); tanpa \`[n]\` = objek, jadi pemiliknya menunjuk ke barisnya (\`<atribut>_id\`). Di aplikasi, nama tabel diawali id component: \`order_product_order\`.

${Object.entries(FIVE).map(([at, title]) => `<details><summary><b>${title}</b> (${at}): ${trees[at][0]} tabel</summary>

\`\`\`text
${trees[at][1]}
\`\`\`

</details>`).join('\n\n')}

## 2. Semua spec: ${totals.specs} spec, ${totals.tables} tabel, ${totals.json} kolom JSON

Kolom JSON hanya untuk ${REASON['an object the spec gives no attributes']}, kecuali disebut lain. Nilai yang bukan objek (teks, angka, ya/tidak, dan daftarnya) selalu punya kolom dan baris sendiri.

| Spec | Tabel | Kolom JSON | Atribut yang bisa berisi JSON | Hanya rujukan, karena spec berulang di sana |
|---|---|---|---|---|
${rows.join('\n')}
`;
