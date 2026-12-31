#!/usr/bin/env node
/**
 * The packages of a generated CTK go together, for the npm on this computer (`make ctk` begins with `npm install`).
 * npm only works out what it would install: nothing is unpacked or run. It needs the registry, or its cache.
 *
 *   node be-nest/tools/ctk-install-check.mjs
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCtk } from '../ctk/buildCtk.mjs';

const { files } = buildCtk({ meta: { specTitle: 'Nothing', specVersion: '1.0.0', tmfNumber: '000', basePath: 'nothing/v1' }, resources: [] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctk-install-'));
try {
  fs.writeFileSync(path.join(dir, 'package.json'), files.find((f) => f.path === 'ctk/package.json').text);
  const r = spawnSync('npm install --package-lock-only --ignore-scripts --prefer-offline --no-audit --no-fund', { cwd: dir, shell: true, encoding: 'utf8', timeout: 120_000 });
  const said = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.status === 0) {
    const { packages } = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
    console.log(`PASS  the packages of a CTK go together: newman ${packages['node_modules/newman'].version}, newman-reporter-html ${packages['node_modules/newman-reporter-html'].version}`);
  } else if (/ERESOLVE/.test(said)) {
    console.log(`FAIL  npm refuses the packages of a CTK:\n${said.split('\n').slice(0, 12).join('\n')}`);
    process.exitCode = 1;
  } else if (r.error || /ENOTFOUND|ENOTCACHED|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_SOCKET_TIMEOUT/.test(said)) {
    console.log(`SKIP  npm cannot reach the registry: ${(said.match(/E[A-Z_]{5,}/) ?? [r.error?.message])[0]}`);
  } else {
    console.log(`FAIL  npm install --package-lock-only:\n${said.slice(0, 1500)}`);
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
