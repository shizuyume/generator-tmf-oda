import fs from 'node:fs';
import path from 'node:path';

/** The files that other parts of the application are made from. What is in them is checked by those parts. */
export default function files(solution) {
  const { orchestration, bff = [], portal } = solution.data;
  const there = (file, pointer) => {
    if (!fs.existsSync(path.resolve(solution.dir, file))) solution.say(pointer, `file ${file} tidak ada`, `alamatnya dihitung dari ${path.basename(solution.dir)}/`);
  };
  (orchestration?.flows ?? []).forEach((f, i) => there(f, `/orchestration/flows/${i}`));
  bff.forEach((f, i) => there(f, `/bff/${i}`));
  if (orchestration && ![...solution.components.values()].some((c) => c.written.builtin === 'orchestrator')) {
    solution.say('/orchestration', 'alur butuh component orchestrator', 'tambahkan { id: flow, builtin: orchestrator } ke components');
  }
  // the first portal writes its own layout, so this one may still be missing
  if (portal && !fs.existsSync(path.dirname(path.resolve(solution.dir, portal.layout)))) there(portal.layout, '/portal/layout');
  // a component whose pages come from an app of its own is still one of this application
  for (const [id, { pages = {} }] of Object.entries(portal?.remotes ?? {})) {
    const at = `/portal/remotes/${id}`;
    const component = solution.component(id, at);
    if (component?.written.builtin) solution.say(at, `halaman ${id} milik portal ini sendiri`, 'hapus baris ini; yang bisa datang dari app lain hanya halaman component dengan spec atau domain');
    else if (component) for (const name of Object.keys(pages)) solution.resource(`${id}.${name}`, `${at}/pages/${name}`);
  }
}
