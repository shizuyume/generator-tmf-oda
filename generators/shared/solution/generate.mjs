import fs from 'node:fs';
import path from 'node:path';
import { combined } from './bff.mjs';
import { readYaml } from './lines.mjs';
import { lockOf, readLock, writeLock } from './lock.mjs';
import { meant } from './names.mjs';
import { STEPS } from './steps/index.mjs';

/** The steps, each after those it needs. */
export function ordered(steps) {
  const out = [];
  const add = (step) => {
    if (out.includes(step)) return;
    for (const name of step.after) {
      const needed = steps.find((s) => s.name === name);
      if (needed) add(needed);
    }
    out.push(step);
  };
  steps.forEach(add);
  return out;
}

/** Actions in identity.grants that no component offers: only the lists of what they can do know all of them. */
function grantsOfNothing(model, capabilities) {
  const out = [];
  let line = null;
  for (const [role, grant] of Object.entries(model.identity.grants)) {
    (grant.do ?? []).forEach((text, i) => {
      const [id] = text.split('.');
      const actions = capabilities[id]?.actions;
      if (!actions || text in actions) return;
      line ??= readYaml(fs.readFileSync(model.file, 'utf8')).line;
      out.push({ file: path.basename(model.file), line: line(`/identity/grants/${role}/do/${i}`), what: `tidak ada aksi ${text}`, fix: meant(text, Object.keys(actions)) });
    });
  }
  return out;
}

/** Components whose data is in another database than before, and does not come along by itself. */
function moved(model, lock, confirmed) {
  return Object.entries(lock?.components ?? {}).flatMap(([id, was]) => {
    const c = model.components.find((x) => x.id === id);
    const now = c && model.services.find((s) => s.name === c.service).database;
    return now && was.database && was.database !== now && !confirmed.includes(id) ? [{ id, from: was.database, to: now, tables: c.tables }] : [];
  });
}

/**
 * What generating a solution would do. Nothing is written.
 *
 * @param {object} model
 * @param {{ results: string, force?: boolean, acceptBreaking?: boolean, moved?: string[] }} options moved: components whose
 *   data was copied; acceptBreaking: what the components can do may break what they could do before (otherwise code 8)
 */
export async function planned(model, { results, force = false, acceptBreaking = false, moved: confirmed = [], steps = STEPS }) {
  const out = path.join(results, model.name);
  const lock = readLock(results, model.name);
  const given = { out, force, acceptBreaking, lock, known: null, capabilities: {}, results: {}, steps: ordered(steps) };
  const problems = [];
  for (const step of ordered(steps)) {
    given.known = lock?.steps?.[step.name] ?? {};
    given.results[step.name] = await step.dryRun(model, given);
    problems.push(...(given.results[step.name].problems ?? []));
    if (step.name !== 'backend') continue;
    problems.push(...grantsOfNothing(model, given.capabilities));
    // what the front door carries out can only be checked with what the components can do
    const bff = combined(model, given.capabilities);
    problems.push(...bff.problems);
    if (bff.definitions) {
      model.definitions = bff.definitions;
      given.results[step.name] = await step.dryRun(model, given);
    }
  }
  // a step may own a file beside its folder: deploy/../README.md is README.md
  const conflicts = Object.entries(given.results).flatMap(([name, r]) => r.conflicts.map((f) => path.posix.join(name, f)));
  return { model, given, problems, conflicts, decisions: moved(model, lock, confirmed), steps: ordered(steps) };
}

/** Writes what was planned: all steps, or none of them. */
export async function generated(plan) {
  const { model, given, steps } = plan;
  const known = {};
  for (const step of steps) {
    given.known = given.lock?.steps?.[step.name] ?? {};
    const remember = await step.write(model, given);
    if (remember) known[step.name] = remember;
  }
  const lock = lockOf(model);
  writeLock(given.out, { ...lock, steps: known });
}
