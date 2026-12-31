import fs from 'node:fs';
import path from 'node:path';
import { oldService, sameOf, uniqueOf } from '../adopt.mjs';
import { readLock } from '../lock.mjs';

/**
 * Components that go on with the data of a service generated before (adopt). c.adopted is what stays as it was there:
 * { dir, exchange }. Once the solution was generated its lock knows that, and the old folder may go.
 */
export default function adopt(solution) {
  const last = readLock(solution.results, solution.data.name);
  const adopted = [];
  for (const c of solution.components.values()) {
    const was = last?.components[c.id];
    const at = `${c.pointer}/adopt`;
    if (!c.written.adopt) {
      if (was?.adopted) solution.say(c.pointer, `${c.id} memakai data service lama, dan baris adopt-nya hilang`, `kembalikan adopt: ${was.adopted.from}; tanpa itu ${c.id} mendapat tabel baru yang kosong`);
      continue;
    }
    const dir = path.resolve(solution.dir, c.written.adopt);
    if (was && !was.adopted) {
      solution.say(at, `${c.id} sudah punya data sendiri di aplikasi ini, jadi tidak bisa memakai data service lama`, 'hapus baris adopt, atau beri component itu id lain');
      continue;
    }
    if (was?.adopted) c.adopted = { dir, exchange: was.adopted.exchange };
    else first(solution, c, dir, at);
    if (c.adopted) adopted.push(c);
  }
  const { database = 'shared' } = solution.data.topology ?? {};
  if (adopted.length > 1 && database === 'shared') {
    solution.warn(`${adopted[1].pointer}/adopt`, `${adopted.map((c) => c.id).join(' dan ')} memakai satu database, sedangkan service lamanya mungkin masing-masing punya sendiri`,
      'satukan dulu datanya di satu database, atau tulis topology.database: per-service');
  }
}

/** The first time everything comes from the folder of the old service. */
function first(solution, c, dir, at) {
  const service = fs.existsSync(dir) ? oldService(dir) : null;
  if (!service) {
    solution.say(at, `${c.written.adopt} bukan folder service hasil generate`, `alamatnya dihitung dari ${path.basename(solution.dir)}/, dan di dalamnya ada .tmfoda-manifest.json`);
    return;
  }
  const old = sameOf(service, c);
  if (!old) {
    solution.say(at, `service itu tidak dibuat dari ${c.written.spec ?? c.written.domain}`, `yang ada di sana: ${Object.values(service.components).map((x) => x.specTitle).join(', ')}`);
    return;
  }
  if (old.package !== c.id) {
    solution.say(`${c.pointer}/id`, `di service lama component ini bernama ${old.package}; hak akses dan riwayat migrasinya memakai nama itu`, `ganti id menjadi ${old.package}; yang dibaca orang adalah title`);
    return;
  }
  if (c.kind === 'spec') {
    const lost = Object.entries(uniqueOf(old, c)).flatMap(([name, attributes]) => attributes.filter((a) => !c.written.unique?.[name]?.includes(a)).map((a) => [name, a]));
    if (lost.length) {
      const all = lost.reduce((out, [name, a]) => ({ ...out, [name]: [...(out[name] ?? c.written.unique?.[name] ?? []), a] }), { ...c.written.unique });
      solution.say(c.written.unique ? `${c.pointer}/unique` : c.pointer, `di service lama ${lost.map(([name, a]) => `${name}.${a}`).join(' dan ')} tidak boleh kembar, dan di sini belum disebut`,
        `tambahkan unique: { ${Object.entries(all).map(([name, list]) => `${name}: [${list.join(', ')}]`).join(', ')} }`);
    }
    // what a table is called depends on everything the spec has, unless it is in third normal form
    if (c.written.resources) solution.say(`${c.pointer}/resources`, 'component yang memakai data service lama membawa semua resource-nya', 'hapus kunci resources; yang tidak dipakai cukup tidak ditampilkan di portal');
  }
  c.adopted = { dir, exchange: old.exchange };
}
