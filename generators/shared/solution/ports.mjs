import { execFileSync } from 'node:child_process';

let reserved;
/** Ports Windows keeps for itself (Hyper-V, containers): nothing can listen there, though nothing does. */
function reservedPorts() {
  if (reserved) return reserved;
  reserved = [];
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('netsh', ['int', 'ipv4', 'show', 'excludedportrange', 'protocol=tcp'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
      for (const m of out.matchAll(/^\s*(\d+)\s+(\d+)/gm)) reserved.push([Number(m[1]), Number(m[2])]);
    } catch { /* then a port that is taken shows when something starts */ }
  }
  return reserved;
}

/** Whether nothing can listen at a port on this computer. */
export const isReserved = (port, ranges = reservedPorts()) => ranges.some(([from, to]) => port >= from && port <= to);

/**
 * The ports of the services: the front door has `port`. With one service that is all there is; each
 * of several gets the next one, and keeps the one it had.
 *
 * @param {string[]} names of the services
 * @param {Record<string, number>} had the ports of the last time, by service
 */
export function portsOf(port, names, had = {}, ranges = reservedPorts()) {
  if (names.length === 1) return { [names[0]]: port };
  const out = {};
  const taken = new Set([port]);
  for (const name of names) {
    if (had[name] && !taken.has(had[name]) && had[name] > port && !isReserved(had[name], ranges)) {
      out[name] = had[name];
      taken.add(had[name]);
    }
  }
  let next = port + 1;
  for (const name of names) {
    if (out[name]) continue;
    while (taken.has(next) || isReserved(next, ranges)) next++;
    out[name] = next;
    taken.add(next);
  }
  return out;
}
