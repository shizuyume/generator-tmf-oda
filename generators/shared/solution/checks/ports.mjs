import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { isReserved, portsOf } from '../ports.mjs';
import { serviceNames } from '../model.mjs';

/** The ports a solution.yaml takes: the front door, and one for each of several services. */
function portsIn(data) {
  const port = data.port ?? 4800;
  return [port, ...Object.values(portsOf(port, serviceNames(data)))];
}

/** The port of the application, and those of its services: free on this computer, and in no other solution. */
export default function ports(solution) {
  const { port = 4800 } = solution.data;
  if (isReserved(port)) solution.say('/port', `port ${port} dipakai Windows sendiri, jadi tidak ada yang bisa mendengar di sana`, `pakai port lain, misalnya ${next(port)}`);
  const mine = new Set(portsIn(solution.data));
  const around = path.dirname(solution.dir); // specs/solutions
  for (const name of fs.readdirSync(around, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    const file = path.join(around, name, 'solution.yaml');
    if (path.join(around, name) === solution.dir || !fs.existsSync(file)) continue;
    let other;
    try {
      other = yaml.load(fs.readFileSync(file, 'utf8'));
      if (portsIn(other).some((p) => mine.has(p))) solution.say('/port', `port ${port} juga dipakai solution ${other.name}`, `pilih port lain, misalnya ${next(Math.max(...portsIn(other)))}`);
    } catch { /* what is wrong with that one shows when it is checked */ }
  }
}

function next(port) {
  let p = Math.ceil((port + 1) / 20) * 20;
  while (isReserved(p)) p += 20;
  return p;
}
