#!/usr/bin/env node
/**
 * Run every gate the generator has, in one command.
 *
 *   node shared/tools/check-all.mjs            static gates only (fast, no install needed)
 *   node shared/tools/check-all.mjs --runtime  also build and exercise the live service
 *
 * The runtime gates need a built service with dependencies installed, so they are
 * opt-in: `--runtime <serviceBackendDir>` points at one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CLI, DOCUMENTS, FE_CRA, FE_CRA_KINDS, FE_NEUDELA, GENERATORS as root, REPO as ws, SPECS, WORK } from '../paths.mjs';
import { execFileSync, spawnSync } from 'node:child_process';


/**
 * FE guardrails (todo 12, static — no install needed). We grep the PERSISTED
 * golden app trees (<generator FE>/golden/<case>/), so guardrails run without
 * a live scaffold; they must all be zero hits. Patterns mirror MUST-NOT gates:
 *   - common_remote         (self-contained MFE, no shared remote)
 *   - @mui/x-data-grid-pro  (community only, no paid)
 *   - @mui/x-charts         (no page consumer in v1)
 *   - zustand               (state: context|none only)
 *   - extension .tsx import (CRA5 convention = extensionless)
 *   - secret value in REACT_APP_ (secrets only via runtime gen.config, never build-env)
 */
const FE_FORBID = [
  { label: 'common_remote', re: /common_remote/ },
  { label: '@mui/x-data-grid-pro', re: /@mui\/x-data-grid-pro/ },
  { label: '@mui/x-charts', re: /@mui\/x-charts/ },
  { label: 'zustand', re: /\bzustand\b/i },
  { label: 'extension .tsx import', re: /from\s+['"][^'"]+\.(tsx)['"]/ },
  { label: 'secret value in REACT_APP_', re: /REACT_APP_[A-Z0-9_]+\s*[=:]\s*['"]?(sk-|key|token|secret|AKIA[0-9A-Z])/i },
];
const SKIP_DIRS = new Set(['node_modules', '.yarn', 'dist', '.git', 'build']);

// mcs-common golden case(s) DELIBERATELY contain common_remote (they federate it on
// purpose, see emit/mcs-common/*) — excluded from the negative FE_FORBID walk below and
// checked by the separate POSITIVE assertion gate instead (must contain it, not must not).
const MCS_COMMON_GOLDEN_DIRS = new Set(['mcs-common-tmf736']);

function feWalk(dir, base = dir, out = [], skipDirNames = SKIP_DIRS) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (skipDirNames.has(e.name)) continue;
      feWalk(path.join(dir, e.name), base, out, skipDirNames);
    } else {
      out.push(path.join(dir, e.name));
    }
  }
  return out;
}

/** Walk a set of roots (golden app trees + current spec yamls) and report guardrail hits. */
function guardrailReport(roots, { skipDirNames = SKIP_DIRS, forbid = FE_FORBID } = {}) {
  const files = [];
  for (const r of roots) {
    if (fs.existsSync(r) && fs.statSync(r).isDirectory()) files.push(...feWalk(r, r, [], skipDirNames));
    else if (fs.existsSync(r)) files.push(r);
  }
  const hits = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const { label, re } of forbid) {
      const m = text.match(re);
      if (m) hits.push(`${label} : ${path.relative(root, f)} : ${JSON.stringify(m[0].split(/\s/)[0])}`);
    }
  }
  return hits;
}

/**
 * Minimum LINE coverage the emitted Jest suite must reach on a generated
 * service, in percent. Raise it, never lower it: if a change drops below this,
 * the fix is more assertions (or a narrowed collectCoverageFrom, said out loud),
 * not a smaller number. Only read under --runtime.
 */
const COVERAGE_MIN = 90;

const runtimeIdx = process.argv.indexOf('--runtime');
const runtimeBackend = runtimeIdx > -1 ? process.argv[runtimeIdx + 1] : null;

const gates = [
  {
    name: 'corpus sweep (every component emits without crashing)',
    cmd: ['be-nest/tools/sweep-emit.mjs'],
    documents: true,
    // the 3 over-limit table names are known and reported, not a regression
    ok: out => /emit crashes\s*:\s*0/.test(out) && /components emitted OK\s*:\s*130/.test(out),
    summary: out => (out.match(/components emitted OK.*|entities rendered.*|spec files emitted.*|table collisions.*|emit crashes.*/g) ?? []).join(' | '),
  },
  {
    name: 'golden snapshots + double-run determinism',
    cmd: ['be-nest/tools/golden.mjs'],
    documents: true,
    ok: out => /all golden checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'tables in third normal form (option normal: full; the rules, every spec, golden of five)',
    cmd: ['be-nest/tools/normal-check.mjs'],
    ok: out => /all normal-form checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks' + (/^SKIP/m.test(out) ? ', without documents/' : ''),
  },
  {
    name: 'CTK (npm takes the packages of a generated kit together)',
    cmd: ['be-nest/tools/ctk-install-check.mjs'],
    ok: out => /^(PASS|SKIP)/m.test(out),
    summary: out => (out.match(/^(PASS|SKIP|FAIL).*$/m) ?? ['—'])[0],
  },
  /* ---- FE section (todo 12, static — no install) ---- */
  {
    name: 'FE fe-gen golden matrix + determinism (6 cases: mui full/mfe + fe-default full/dashboard/mfe + mcs-common)',
    cmd: ['shared/fe-cra/tools/fe-golden.mjs'],
    ok: out => /all fe golden checks passed/.test(out) && !/failure\(s\)$/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'FE schema validate (current spec yamls + golden fe-spec)',
    run: () => {
      const checkDir = path.join(WORK, 'feir-check');
      fs.rmSync(checkDir, { recursive: true, force: true });
      const specs = [
        path.join(SPECS, 'fe-lainnya', 'frontend-spec-tmf736-full.yaml'),
        path.join(SPECS, 'fe-lainnya', 'frontend-spec-tmf736-mfe.yaml'),
        path.join(SPECS, 'fe-lainnya', 'frontend-spec-tmf736-mcs-common.yaml'),
        path.join(SPECS, 'fe-default', 'frontend-spec-tmf736-fe-default.yaml'),
        path.join(SPECS, 'fe-default', 'frontend-spec-fe-default-dashboard-demo.yaml'),
        path.join(SPECS, 'fe-default', 'fe-spec-inventory.yaml'),
        path.join(SPECS, 'fe-default', 'fe-spec-retail-admin-console.yaml'),
        path.join(FE_CRA, 'golden', 'fe-spec-tmf736.yaml'),
        path.join(FE_CRA, 'golden', 'fe-spec-tmf673.yaml'),
      ];
      const out = [];
      for (const s of specs) {
        if (!fs.existsSync(s)) { out.push(`MISSING ${path.relative(ws, s)}`); continue; }
        try {
          const r = execFileSync(process.execPath, [CLI, 'fe-ir', '--spec', s, '--out', path.join(checkDir, path.basename(s, '.yaml') + '.feir.json')], {
            cwd: root, encoding: 'utf8', stdio: 'pipe', maxBuffer: 32 * 1024 * 1024,
          });
          out.push(`OK ${path.basename(s)}: ` + (r.match(/FE IR.*/)?.[0] ?? 'valid').split('\n')[0]);
        } catch (err) {
          out.push(`FAIL ${path.basename(s)}: ${String(err.stdout ?? err.message).split('\n').filter(l => /error|pointer|line/i.test(l)).slice(-4).join(' | ') || 'validation failed'}`);
        }
      }
      fs.rmSync(checkDir, { recursive: true, force: true });
      return out.join('\n');
    },
    ok: out => /^FAIL/m.test(out) === false && /^MISSING/m.test(out) === false,
    summary: out => (out.match(/^OK/gm) ?? []).length + ' specs valid' + ((out.match(/^FAIL|^MISSING/gm) ?? []).length ? ' + ' + (out.match(/^FAIL|^MISSING/gm) ?? []).length + ' bad' : ''),
  },
  {
    name: 'FE adapter coverage vs x-semantic-vocabulary (0 gap diam, tiap gap tertulis)',
    cmd: ['shared/fe-cra/tools/fe-coverage.mjs'],
    ok: out => /all adapter coverage checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' adapters',
  },
  {
    name: 'FE negative-fixture (error pipeline format, F2)',
    cmd: ['shared/fe-cra/tools/fe-negative.mjs'],
    ok: out => /all negative-fixture checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL|MISSING).*$/gm) ?? []).length + ' fixtures',
  },
  {
    name: 'FE guardrails grep (golden app trees: common_remote, pro, x-charts, zustand, .tsx import, secret in REACT_APP_)',
    run: () => {
      const roots = [...Object.values(FE_CRA_KINDS).map(dir => path.join(dir, 'golden')), path.join(FE_NEUDELA, 'golden', 'app')];
      // mcs-common case(s) deliberately federate common_remote - excluded here, checked
      // by the positive-assertion gate below instead.
      const hits = guardrailReport(roots, { skipDirNames: new Set([...SKIP_DIRS, ...MCS_COMMON_GOLDEN_DIRS, 'input']) });
      return hits.length ? hits.join('\n') : 'no guardrail hits';
    },
    ok: out => /no guardrail hits/.test(out),
    summary: out => /no guardrail hits/.test(out) ? '0 hits' : out.split('\n').length + ' hit(s)',
  },
  {
    name: 'FE mcs-common golden: common_remote federation REQUIRED (inverse guardrail)',
    run: () => {
      const missing = [];
      for (const name of MCS_COMMON_GOLDEN_DIRS) {
        const dir = path.join(FE_CRA_KINDS['mcs-common'], 'golden', name);
        if (!fs.existsSync(dir)) { missing.push(`${name}: golden case not present yet`); continue; }
        const cracoPath = path.join(dir, 'craco.config.js');
        if (!fs.existsSync(cracoPath)) { missing.push(`${name}: craco.config.js not found`); continue; }
        // Strip `//` comment lines first - the file's own explanatory comment mentions
        // the OLD self-contained `remotes:{}` shape by name, which would otherwise
        // false-positive both checks below.
        const code = fs.readFileSync(cracoPath, 'utf8')
          .split('\n')
          .filter((line) => !line.trim().startsWith('//'))
          .join('\n');
        if (!/common_remote/.test(code)) missing.push(`${name}: craco.config.js has no common_remote reference (outside comments)`);
        if (/remotes:\s*\{\s*\}/.test(code)) missing.push(`${name}: remotes is empty {} - not actually federated`);
      }
      return missing.length ? missing.join('\n') : 'common_remote present in all mcs-common golden cases';
    },
    ok: out => /^common_remote present/.test(out),
    summary: out => /^common_remote present/.test(out) ? `${MCS_COMMON_GOLDEN_DIRS.size} case(s) OK` : out.split('\n').length + ' problem(s)',
  },
  {
    name: 'IR cache == documents/ (the OpenAPI specs themselves)',
    cmd: ['shared/tools/ir-cache.mjs'],
    ok: out => /^OK /m.test(out),
    summary: out => out.split('\n')[0].replace(/^OK\s+/, ''),
  },
  {
    name: 'flows (flow/v1 schema and examples, and the rules that services and browser share: shared/flow/vectors.json)',
    cmd: ['shared/tools/flow-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  {
    name: 'infra (RabbitMQ and Keycloak in Docker: what is in the files, without starting them)',
    cmd: ['shared/tools/infra-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  {
    name: 'bff (bff/v1 schema and example, and what cannot work is refused: shared/bff)',
    cmd: ['shared/tools/bff-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  {
    name: 'capabilities (capabilities/v1 schema and example, and the rules that services and browser share: shared/capabilities/vectors.json)',
    cmd: ['shared/capabilities/check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  /* ---- solutions: applications of several components ---- */
  {
    name: 'solution.yaml (a right one is accepted, and every mistake is reported at its line with what to do)',
    cmd: ['shared/solution/tools/solution-check-test.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.match(/^PASS.*$/m)?.[0].slice(6) + (/^SKIP/m.test(out) ? ' (without documents/)' : ''),
  },
  {
    name: 'solution resources (some resources of an API: tables keep their names, the contract and its kit have only those)',
    cmd: ['shared/solution/tools/subset-check.mjs'],
    ok: out => /^(PASS|SKIP)/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.match(/^(PASS|SKIP).*$/m)?.[0].slice(6) ?? '',
  },
  {
    name: 'solution generate (the same twice, the same backend/ in every topology, files changed by hand kept)',
    cmd: ['shared/solution/tools/solution-golden.mjs'],
    ok: out => /^(PASS|SKIP)/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.match(/^(PASS|SKIP).*$/m)?.[0].slice(6) ?? '',
  },
  {
    name: 'solution examples (specs/solutions: every generated file as shared/solution/golden/ has it, and a second time nothing)',
    cmd: ['shared/solution/tools/solution-example.mjs'],
    ok: out => /^(PASS|SKIP)/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.match(/^(PASS|SKIP).*$/m)?.[0].slice(6) ?? '',
  },
  {
    name: 'solution portal (the step portal: written once, files changed by hand kept, mistakes in the layout at their line)',
    cmd: ['shared/solution/tools/portal-step-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.match(/^PASS.*$/m)?.[0].slice(6) ?? '',
  },
  {
    name: 'solution deploy (deploy/: settings the program knows, nothing secret, one public port each, ports and components as in the model)',
    cmd: ['shared/solution/tools/deploy-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.match(/^PASS.*$/m)?.[0].slice(6) ?? '',
  },
  /* ---- FE neudela adapter (Vite, neudela-fe/v1 spec) ---- */
  {
    name: 'FE neudela template ⇄ results/fe-neudela/neudela-lab (styles, tokens, template package, emitApp)',
    cmd: ['fe-neudela/tools/neudela-yaml-sync.mjs'],
    ok: out => /OK {2}neudela-fe template in sync with the lab/.test(out),
    summary: out => (out.match(/^template:.*$/m)?.[0] ?? '') + ' | ' + (out.match(/^styles:.*$/m)?.[0] ?? (out.match(/^FAIL.*$/gm) ?? []).length + ' failure(s)'),
  },
  {
    name: 'FE neudela golden (fe-spec --ui neudela + fe-gen scaffold determinism, golden == neudela-lab)',
    cmd: ['fe-neudela/tools/fe-neudela-golden.mjs'],
    ok: out => /all neudela golden checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'FE neudela coverage (every resource can be created, every response attribute is shown)',
    cmd: ['fe-neudela/tools/neudela-coverage.mjs'],
    ok: out => /^coverage OK$/m.test(out),
    summary: out => out.split('\n').slice(0, 2).map((l) => l.replace(/\s+/g, ' ')).join(' | '),
  },
  {
    name: 'FE neudela domain (the portal of a domain YAML agrees with its Go service: inspection.api.json)',
    cmd: ['fe-neudela/tools/neudela-domain-check.mjs'],
    ok: out => /^domain OK$/m.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'FE neudela runtime (requests, edits that lose nothing, refusals back to their fields)',
    cmd: ['fe-neudela/tools/neudela-runtime-check.mjs'],
    ok: out => /all neudela runtime checks passed/.test(out),
    summary: out => out.split('\n').find((l) => /checks passed/.test(l)) ?? '',
  },
  {
    name: 'FE neudela dynamic forms (the portal decides as the Go service does: shared/forms/vectors.json)',
    cmd: ['fe-neudela/tools/neudela-forms-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  {
    name: 'FE neudela flows (the canvas: arranged, changed, checked and put into words; conditions as in shared/flow/vectors.json)',
    cmd: ['fe-neudela/tools/neudela-flow-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  {
    name: 'FE neudela mock API (sign-in, rights, steps, forms and files as the contract with the Go service says)',
    cmd: ['fe-neudela/tools/neudela-mock-check.mjs'],
    ok: out => /^PASS/m.test(out) && !/^FAIL/m.test(out),
    summary: out => out.split('\n').find((l) => /^PASS/.test(l))?.slice(6) ?? '',
  },
  {
    name: 'FE neudela upgrade (fe-gen emit into an app that is there: new runtime in, own edits kept)',
    cmd: ['fe-neudela/tools/neudela-upgrade-check.mjs'],
    ok: out => /all neudela upgrade checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'FE neudela layout (starter layouts, checker, ownership, product-catalog-portal == generated)',
    cmd: ['fe-neudela/tools/neudela-layout-check.mjs'],
    ok: out => /all neudela layout checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'FE portal (one app over the components of a solution: spec, files, joints, wrong documents)',
    cmd: ['fe-neudela/tools/portal-check.mjs'],
    ok: out => /all portal checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
  {
    name: 'FE portal mock API (rights over all components, a component that is down, steps, numbers for charts)',
    cmd: ['fe-neudela/tools/portal-mock-check.mjs'],
    ok: out => /all portal mock checks passed|^SKIP/m.test(out),
    summary: out => out.match(/^SKIP.*$/m)?.[0] ?? (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  },
];

// opt-in: generated neudela apps build (tsc + vite) for TMF736 + a sweep, and the TMF736 one
// passes the lab's E2E pixel-identical. Needs results/fe-neudela/neudela-lab/node_modules installed.
if (process.argv.includes('--neudela-build')) {
  gates.push({
    name: 'FE neudela type check (the app of every TMF spec, and a read-only one)',
    cmd: ['fe-neudela/tools/neudela-typecheck.mjs'],
    ok: out => /all \d+ apps compile/.test(out),
    summary: out => (out.match(/all \d+ apps compile/) ?? ['—'])[0],
  });
  gates.push({
    name: 'FE portal type check',
    cmd: ['fe-neudela/tools/neudela-typecheck.mjs', '--portal'],
    ok: out => /all \d+ apps compile/.test(out),
    summary: out => (out.match(/all \d+ apps compile/) ?? ['—'])[0],
  });
  gates.push({
    name: 'FE portal in a browser (every part of tools/portal-e2e, on its mock API)',
    cmd: ['fe-neudela/tools/portal-e2e.mjs'],
    ok: out => /all portal browser checks passed|^SKIP/m.test(out),
    summary: out => out.match(/^SKIP.*$/m)?.[0] ?? (out.match(/^\d+\/\d+ passed$/m) ?? ['—'])[0],
  });
  gates.push({
    name: 'FE neudela on nginx (security policy, own fonts, sub-path, a new version while the app is open)',
    cmd: ['fe-neudela/tools/neudela-nginx-e2e.mjs'],
    ok: out => /all neudela nginx checks passed|^SKIP/m.test(out),
    summary: out => out.match(/^SKIP.*$/m)?.[0] ?? (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  });
  gates.push({
    name: 'FE neudela build + E2E (tmf736 golden + tmf673/620/642 sweep + layout, screenshots == lab)',
    cmd: ['fe-neudela/tools/fe-neudela-build.mjs', '--e2e'],
    ok: out => /all neudela build checks passed/.test(out),
    summary: out => (out.match(/^(PASS|FAIL).*$/gm) ?? []).length + ' checks',
  });
}

if (runtimeBackend) {
  gates.push(
    {
      // Runtime gates exercise dist/, so a stale build silently tests old code -
      // which is how a green suite once hid a controller that no longer compiled.
      // Building here makes staleness impossible.
      name: 'build (tsc) — runtime gates test dist/, so it must be current',
      cmd: null,
      run: () => {
        // `npx nest build` from the backend dir fails on yarn's workspace hoisting
        // (it looks for @nestjs/cli under a scoped path that does not exist), so the
        // build runs through the service-root workspace script, which is how the
        // repo's other services are built too.
        const serviceRoot = path.dirname(path.resolve(runtimeBackend));
        const tsc = execFileSync('npx', ['tsc', '--noEmit', '-p', 'tsconfig.build.json'], {
          cwd: runtimeBackend, encoding: 'utf8', stdio: 'pipe', shell: true,
        });
        const build = execFileSync('corepack', ['yarn', 'build'], {
          cwd: serviceRoot, encoding: 'utf8', stdio: 'pipe', shell: true,
        });
        return tsc + build;
      },
      ok: out => /Done in|Successfully compiled/.test(out),
      summary: () => 'typecheck clean, dist rebuilt',
    },
    {
      name: 'boot + hub smoke',
      cmd: ['be-nest/tools/smoke.mjs', runtimeBackend, '--port', '3941'],
      ok: out => /(\d+)\/\1 checks passed/.test(out),
      summary: out => out.match(/\d+\/\d+ checks passed/)?.[0] ?? '',
    },
    // BASELINE, so the next reader does not mistake it for a regression:
    // the four gates below (CRUD round trip, list filters, event pipeline, DTO validators)
    // hardcode the rev-sharing component's base path, resource and DTO. Against
    // a rev-sharing service they pass; against ANY OTHER service all four fail
    // because that service has no partyRevSharingAlgorithm resource - so
    // `--runtime <some-other-backend>` ends at AT LEAST 6 failed gates, not 2,
    // and 4 of those say nothing about the service under test.
    // ('boot + hub smoke' above is not resource-specific, but it gives the boot
    // 20s (40 x 500ms in be-nest/tools/smoke.mjs) and a large component - TMF642, ~80
    // entities - can still be running TypeORM synchronize when that runs out,
    // which is a 7th failure and equally not a regression.)
    // Parameterising these four from the backend's own manifest is a separate
    // follow-up; do not "fix" these failures in the emitters.
    {
      name: 'CRUD round trip',
      cmd: ['be-nest/tools/crud-smoke.mjs', runtimeBackend,
        'tmf-api/revenueSharingAlgorithmManagement/v5', 'partyRevSharingAlgorithm', '--port', '3942'],
      ok: out => /(\d+)\/\1 checks passed/.test(out),
      summary: out => out.match(/\d+\/\d+ checks passed/)?.[0] ?? '',
    },
    {
      // same rev-sharing baseline as the three gates around it (see above)
      name: 'TMF630 list filters (attribute + JSONPath, same-element arrays, 400s, injection)',
      cmd: ['be-nest/tools/filter-smoke.mjs', runtimeBackend, '--port', '3944'],
      ok: out => /(\d+)\/\1 checks passed/.test(out),
      summary: out => out.match(/\d+\/\d+ checks passed/)?.[0] ?? '',
    },
    {
      name: 'event pipeline',
      cmd: ['be-nest/tools/event-smoke.mjs', runtimeBackend,
        'tmf-api/revenueSharingAlgorithmManagement/v5', 'partyRevSharingAlgorithm', '--port', '3943'],
      ok: out => /(\d+)\/\1 checks passed/.test(out),
      summary: out => out.match(/\d+\/\d+ checks passed/)?.[0] ?? '',
    },
    {
      name: 'DTO validators',
      cmd: ['be-nest/tools/validate-dto.mjs', runtimeBackend, 'party-rev-sharing-algorithm', 'create'],
      ok: out => /(\d+)\/\1 expectations met/.test(out),
      summary: out => out.match(/\d+\/\d+ expectations met/)?.[0] ?? '',
    },
    {
      // The emitted Jest suite. Golden proves the specs are byte-stable; only
      // RUNNING them proves they pass and reach the coverage the emitter exists
      // to deliver. Two assertions, in order, and the first one gates the second:
      //   1. the suite exits 0,
      //   2. line coverage >= COVERAGE_MIN.
      // A suite that dies before writing coverage/lcov.info must never read as a
      // pass, so lcov.info is deleted up front (a stale file from an earlier green
      // run would otherwise certify a broken one) and a missing/unparseable file
      // is itself a failure, not a skip.
      name: `emitted suite: green + line coverage >= ${COVERAGE_MIN}%`,
      run: () => {
        const backend = path.resolve(runtimeBackend);
        const lcovPath = path.join(backend, 'coverage', 'lcov.info');
        const lines = [];

        // Yarn's workspace hoisting puts jest in the SERVICE ROOT's node_modules,
        // where `npx jest` from backend/ cannot find it (it looks under a scoped
        // path that does not exist - same breakage the build gate documents). So
        // resolve jest's own bin by walking up, and run it with this node.
        let jestBin = null;
        for (let dir = backend; ;) {
          const cand = path.join(dir, 'node_modules', 'jest', 'bin', 'jest.js');
          if (fs.existsSync(cand)) { jestBin = cand; break; }
          const up = path.dirname(dir);
          if (up === dir) break;
          dir = up;
        }
        if (!jestBin) return 'SUITE FAILED: jest not installed under ' + backend + ' (run yarn install first)';

        fs.rmSync(lcovPath, { force: true });

        // spawnSync, not execFileSync: Jest writes its pass/fail summary to
        // STDERR even on success, and execFileSync's return value is stdout
        // alone - so the suite's own counts would be invisible here.
        const res = spawnSync(process.execPath, [jestBin, '--coverage', '--ci'], {
          cwd: backend, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024,
        });
        const suiteOut = String(res.stdout ?? '') + String(res.stderr ?? '');
        const suiteOk = res.status === 0;
        const counts = suiteOut.match(/^(Test Suites|Tests):.*$/gm) ?? [];
        lines.push(`suite: exit ${res.status === null ? `signal ${res.signal}` : res.status}${counts.length ? ' | ' + counts.map(c => c.replace(/\s+/g, ' ').trim()).join(' | ') : ''}`);
        if (!suiteOk) {
          lines.push(...(suiteOut.split('\n').filter(l => /●|✕|FAIL |Cannot find|Error:/.test(l)).slice(0, 8)));
          lines.push('SUITE FAILED: the emitted suite did not exit 0 - coverage not read');
          return lines.join('\n');
        }

        // Coverage comes from lcov.info, not the text summary: the summary's
        // format is Jest's to change, lcov's LF/LH is a stable contract.
        // LF = lines found, LH = lines hit, one pair per SF: file entry.
        let lcov;
        try { lcov = fs.readFileSync(lcovPath, 'utf8'); } catch (err) {
          lines.push(`COVERAGE GATE FAIL: cannot read ${path.relative(backend, lcovPath)} (${err.code ?? err.message}) - the suite exited 0 but produced no lcov report`);
          return lines.join('\n');
        }
        const sum = (re) => (lcov.match(re) ?? []).reduce((a, l) => a + Number(l.split(':')[1]), 0);
        const found = sum(/^LF:\d+$/gm);
        const hit = sum(/^LH:\d+$/gm);
        const files = (lcov.match(/^SF:/gm) ?? []).length;
        if (!found) {
          lines.push(`COVERAGE GATE FAIL: ${path.relative(backend, lcovPath)} has no LF: records (${files} file entries) - nothing was measured`);
          return lines.join('\n');
        }
        const pct = (hit / found) * 100;
        // Both numbers, pass or fail: a gate that only says "failed" without
        // saying how far short it fell wastes the run it took to produce.
        lines.push(`coverage: lines ${hit}/${found} = ${pct.toFixed(2)}% over ${files} file(s), threshold ${COVERAGE_MIN}%`);
        lines.push(pct >= COVERAGE_MIN
          ? `COVERAGE GATE OK: ${pct.toFixed(2)}% >= ${COVERAGE_MIN}%`
          : `COVERAGE GATE FAIL: ${pct.toFixed(2)}% < ${COVERAGE_MIN}% - short by ${(COVERAGE_MIN - pct).toFixed(2)} points (${Math.ceil((COVERAGE_MIN / 100) * found) - hit} more covered line(s) needed)`);
        return lines.join('\n');
      },
      ok: out => /^COVERAGE GATE OK:/m.test(out),
      summary: out => [
        out.match(/^coverage: .*$/m)?.[0],
        out.match(/^(COVERAGE GATE (?:OK|FAIL)|SUITE FAILED):.*$/m)?.[0],
      ].filter(Boolean).join(' | ') || 'gate produced no verdict',
    },
  );
}

let failed = 0;
let skipped = 0;
for (const g of gates) {
  process.stdout.write(`\n── ${g.name}\n`);
  if (g.documents && !fs.existsSync(DOCUMENTS)) { // the specs of TM Forum are not in git
    skipped++;
    console.log('   SKIP  needs documents/');
    continue;
  }
  let out = '';
  let threw = false;
  try {
    out = g.run
      ? g.run()
      : execFileSync(process.execPath, g.cmd.map((a, i) => (i === 0 ? path.join(root, a) : a)), {
        cwd: root, encoding: 'utf8', stdio: 'pipe', maxBuffer: 32 * 1024 * 1024,
      });
  } catch (err) {
    out = String(err.stdout ?? '') + String(err.stderr ?? '');
    threw = true;
  }
  const pass = !threw && g.ok(out);
  if (!pass) failed++;
  console.log(`   ${pass ? 'PASS' : 'FAIL'}  ${g.summary(out) || (threw ? 'command failed' : 'assertion failed')}`);
  if (!pass) console.log(out.split('\n').slice(-14).map(l => `      ${l}`).join('\n'));
}

console.log(failed ? `\n${failed} gate(s) failed` : `\nall gates passed${skipped ? ` (${skipped} skipped: no documents/)` : ''}`);
process.exit(failed ? 1 : 0);
