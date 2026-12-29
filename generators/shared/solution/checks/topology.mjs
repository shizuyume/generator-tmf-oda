/** Every component in one service, and events that arrive. */
export default function topology(solution) {
  const { mode = 'single', database = 'shared', services = [] } = solution.data.topology ?? {};
  const ids = solution.data.components.map((c) => c.id);
  if (mode === 'custom') {
    const at = new Map();
    const names = new Set();
    services.forEach((s, i) => {
      if (names.has(s.name)) solution.say(`/topology/services/${i}/name`, `ada dua service bernama ${s.name}`, 'beri nama lain');
      names.add(s.name);
      s.components.forEach((id, j) => {
        const pointer = `/topology/services/${i}/components/${j}`;
        if (!solution.component(id, pointer)) return;
        if (at.has(id)) solution.say(pointer, `${id} sudah ada di service ${at.get(id)}`, 'satu component berjalan di satu service');
        else at.set(id, s.name);
      });
    });
    for (const id of ids) if (!services.some((s) => s.components.includes(id))) solution.say('/topology/services', `component ${id} belum ditempatkan di service mana pun`, `tambahkan ${id} ke salah satu components`);
  }
  const several = mode === 'custom' ? services.length > 1 : mode === 'per-component' && ids.length > 1;
  if (several && database === 'per-service' && solution.data.messaging?.broker === 'none') {
    solution.say('/messaging/broker', 'service dengan database sendiri-sendiri butuh RabbitMQ supaya kejadian sampai', 'tulis auto, atau pakai database: shared');
  }
}
