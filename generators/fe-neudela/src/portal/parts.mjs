// parts.mjs — the files only a portal has: template/parts/portal, and parts/flow (the canvas) when the application
// has processes. What is there decides which screens the menu can lead to.
import fs from 'node:fs';
import path from 'node:path';
import { NEUDELA_TEMPLATE_DIR } from '../loadSpec.mjs';
import { readFile } from '../scaffold.mjs';

const PARTS = path.join(NEUDELA_TEMPLATE_DIR, 'parts');

function partFiles(part) {
  const root = path.join(PARTS, part);
  if (!fs.existsSync(root)) return [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  return walk(root).map((file) => [path.relative(root, file).split(path.sep).join('/'), readFile(file)]).sort(([a], [b]) => (a < b ? -1 : 1));
}

/** What an application without processes does not get. */
const OF_PROCESSES = /^(src\/portal\/(tasks|runs)\/|mock\/runs)/;

/** The files of this portal that are the same in every one of its kind. */
export const partsOf = (spec) => new Map([...partFiles('portal').filter(([rel]) => (spec.app.flow || !OF_PROCESSES.test(rel)) && (rel !== 'src/portal/remote.tsx' || Object.values(spec.app.components).some((c) => c.remote))), ...(spec.app.flow ? partFiles('flow') : [])]);

/** Screens that are not made from records: the component of each, and where it is imported from by src/app. */
export const SCREEN_FILES = {
  task: ['TasksPage', '../portal/tasks/TasksPage'], run: ['RunsPage', '../portal/runs/RunsPage'], flow: ['FlowPage', '../flow'],
  search: ['SearchPage', '../portal/SearchPage'], menu: ['MenuPage', '../portal/MenuPage'],
};

/** The entries of the menu this portal has a screen for. */
export function screensOf(spec, parts = partsOf(spec)) {
  const there = (from) => ['.tsx', '/index.tsx'].some((end) => parts.has(`src/${from.slice(3)}${end}`));
  return spec.app.navigation.filter((n) => n.page in SCREEN_FILES && there(SCREEN_FILES[n.page][1]));
}
