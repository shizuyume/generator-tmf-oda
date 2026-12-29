import { readLock } from '../lock.mjs';
import { sourceOf } from '../sources/index.mjs';

/** What was generated before: an id stands for its data, so it is not another word for the same thing. */
export default function lock(solution) {
  const last = readLock(solution.results, solution.data.name);
  if (!last) return;
  const ids = new Set(solution.data.components.map((c) => c.id));
  solution.data.components.forEach((c, i) => {
    if (last.components[c.id]) return;
    const was = Object.entries(last.components).find(([id, x]) => !ids.has(id) && x.source === c[sourceOf(c)]);
    if (was) solution.say(`/components/${i}/id`, `component ini sebelumnya ber-id ${was[0]}, dan datanya memakai nama itu`, `kembalikan id: ${was[0]}; yang dibaca orang adalah title`);
  });
}
