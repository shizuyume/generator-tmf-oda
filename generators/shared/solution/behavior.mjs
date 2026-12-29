import fs from 'node:fs';
import path from 'node:path';
import { GENERATORS } from '../paths.mjs';
import { readYaml } from './lines.mjs';
import { shapeProblems } from './shape.mjs';

/** The schema of the Go generator: it reads the same file. */
const SCHEMA = path.join(GENERATORS, 'be-go', 'internal', 'domain', 'behavior.schema.json');

/**
 * What a behavior file adds to a component of TM Forum. Its own mistakes are reported in it.
 *
 * @returns {{ title, actions: { resource: string, name: string }[], resources: string[] } | null} names are those
 *   of the spec, and an action belongs to the resource people find it with (`about`)
 */
export function readBehavior(file, report, spec) {
  let yaml;
  try {
    yaml = readYaml(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    report.of(file, () => (err.mark?.line ?? 0) + 1).say('', 'YAML tidak bisa dibaca', err.reason ?? err.message);
    return null;
  }
  const { say } = report.of(file, yaml.line);
  const wrong = shapeProblems(SCHEMA, yaml.data);
  for (const { at, what, fix } of wrong) say(at, what, fix);
  if (wrong.length) return null;
  const { data } = yaml;
  if (/^tmf/.test(spec) && data.spec !== spec) say('/spec', `file ini untuk ${data.spec}, component-nya memakai ${spec}`, `sesuaikan menjadi ${spec}, lalu periksa aksinya`);
  return {
    title: data.title ?? null,
    resources: data.resources.map((r) => r.name),
    actions: data.resources.flatMap((r) => (r.actions ?? []).map((a) => ({ resource: a.about ?? r.name, name: a.name }))),
  };
}
