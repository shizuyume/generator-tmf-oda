# fe-cra: mesin fe-default, mui, dan mcs-common

Pipeline frontend berdiri di atas engine yang sama (IR, determinism, golden), dan sejak
plan `General Frontend Generator` (F0-F8) berkembang jadi general-purpose: YAML apa pun
yang memenuhi `shared/fe-cra/schema/fe-spec.schema.json` bisa digenerate — TMF adalah salah satu
domain (via `fe-spec`, opsional), bukan satu-satunya cara masuk. Lihat
`specs/fe-default/fe-spec-inventory.yaml` (manajemen inventaris gudang, non-TMF, ditulis tangan)
sebagai bukti.

```
fe-spec (opsional, khusus TMF)   fe-ir              fe-gen scaffold        fe-gen emit
IR TMF -> frontend-spec.yaml  ─┐                                              │
                                ├─> validate+normalize -> FEIR (cache JSON)   ─┤
YAML ditulis tangan (non-TMF) ─┘        │                       │             │
                                         │                kerangka CRA5+Craco │
                                         │                 ke results/<gen>   │
                                         ▼                                    ▼
                                 checkApiRegistry,                  list/form/detail/
                                 checkDashboardSources,              dashboard pages,
                                 pruneAjvErrors+formatErrors          api client + zod +
                                 (pesan actionable, §20)              types.generated.ts,
                                                                       routes/ui/bootstrap
```

## CLI

```
# dari generators/
node shared/cli.mjs fe-ir --spec <fe-spec.yaml>                        # validate + build FEIR
node shared/cli.mjs fe-gen scaffold --spec <fe-spec.yaml> --out <dir> --port <n>
node shared/cli.mjs fe-gen emit --spec <fe-spec.yaml> --out <dir>/<meta.name>

# khusus TMF (opsional): IR BE -> baseline fe-spec.yaml
node shared/cli.mjs fe-spec --component ../documents/tmf736/5.0.0 --out ../specs/fe-default/frontend-spec-tmf736.yaml
```

Contoh nyata: `specs/fe-default/fe-spec-inventory.yaml` (non-TMF lengkap: list+filter, form
tambah dengan payload transform, detail bertab, dashboard) dan
`specs/fe-default/frontend-spec-tmf736-fe-default.yaml` (TMF736, fe-default).

## Kontrak schema (`shared/fe-cra/schema/fe-spec.schema.json`)

Skema tunggal, `x-semantic-vocabulary` (26 semantic type) sebagai satu-satunya sumber
kosakata UI netral-library. Bagian utama:

- **`meta`/`api`/`output`/`ui`/`formEngine`/`layout`/`auth`** — wajib, konfigurasi app.
  `output.type: full-repo | mfe` menentukan mode (§ konvensi CRA5+Craco tim, MFE via
  Webpack Module Federation).
- **`pages[]`** — `view: list | form | detail | dashboard`. Tiap view punya blok sesuai
  namanya (`list`, `form`/`forms`, `detail`, `dashboard`).
- **`apis[]` + `models{}`** (opsional) — registry API bertipe. `apiDef` punya
  `request.body`/`response.shape`; `shapeNode` berdiskriminator `kind` (BUKAN `type` —
  menghindari classifier semantic FE di `buildFEIR.scan()`). Dirujuk lewat `apiRef`
  (`listView`/`formDef.api`/`detailView`) atau `dashboardSource` (`<apiName>.<path>`).
  Tanpa `apis[]`, `api.endpoints` (map ringkas `nama -> 'METHOD /path'`) tetap sah.
- **Field type** (`$defs.fieldType`) — `text, textarea, number, email, password, select,
  toggle, repeatable, date, datetime, checkbox, radio, autocomplete`. Validasi deklaratif
  first-class: `required, minLength, maxLength, min, max, pattern`; `validation[]` bebas
  tetap ada sebagai escape hatch (menang bila rule sama didefinisikan dua kali).
- **Payload transform** — `field: { source: "form.x" | "fields.x" | "item.x", transform:
  <verb> }`. 10 verb tertutup: `id, name, value, string, number, boolean, trim, iso-date,
  array-ids, json`. Diserialisasi jadi `{$src,$tx}` di FEIR, diterapkan runtime oleh
  `applyTransform()` di `StandardFormModal.tsx`. Field yang memakai transform tidak bisa
  di-inverse saat edit (dikosongkan, dengan warning eksplisit saat emit).
- **`dashboard`** — `stats[]` (kartu angka), `charts[]` (placeholder v1 — TIDAK
  dirender, tanpa dependency chart baru, tetap satu warning per chart), `tables[]`
  (tabel baca-saja). Sumber data selalu lewat `apis[]` (bukan `api.endpoints`).

## Validasi (`shared/fe-cra/validateFESpec.mjs`)

ajv 2020-12 (`verbose: true`) + `pruneAjvErrors()` (buang derau kombinator `oneOf/anyOf/
allOf/if/then/else` kecuali itu satu-satunya error) + gate tangan:
`checkUiVersion`, `checkHeaders` (secret WAJIB `{{config.*}}`, dilarang `{{env.*}}`),
`checkIcons` (whitelist `lucide-icons.json`, termasuk `dashboard.stats[].icon`),
`checkApiRegistry` (nama `apis[]` unik, `apiRef`/`kind:ref` resolve, deteksi siklus),
`checkDashboardSources` (`dashboardSource` merujuk `apis[].name` yang ada). Semua error
melalui **satu** `formatErrors()` — dipakai validator CLI, `fe-ir`, dan `fe-gen
scaffold/emit` — sehingga formatnya konsisten:

```
Invalid FE Spec: <file>:

pages[0].forms.add.fields[1].type   (line 164)

Unknown field type: "dropdownn"

Supported:
- text
- textarea
- ...
```

## Emitter (`src/fe/emit/`)

Konvensi: file `<kind>.mjs` mengekspor `emit<Kind>s(feir, appDir) -> {written, summary,
warnings}`, **didaftarkan** di `EMITTER_KINDS` (`shared/fe-cra/emit/index.mjs`) — meletakkan file
saja tidak cukup, harus ditambahkan ke array itu juga.

| Kind | Urutan | Fungsi |
|---|---|---|
| `apitype` | 1 (pertama) | `apis[]`/`models{}` -> `src/gen/api/types.generated.ts` (interface TS, dilewati total bila spec tidak punya registry) |
| `page` | 2 | List page + `src/gen/api/<resource>.ts`. `apiFile()` pakai tipe registry untuk payload create/update HANYA bila `forms.*.api.ref` resolve — jalur lama (`Record<string, unknown>`) tetap dipakai bila tidak |
| `form` | 3 | Modal add/edit: `zodSchemas.ts` + `AddForm.tsx`/`EditForm.tsx`. Preflight: setiap field type di-`adapter.resolve()` lebih dulu — field yang UNSUPPORTED untuk library aktif gagal SEBELUM generate, bukan diam-diam jadi input generik |
| `detail` | 4 | Halaman detail: tab diderivasi dari bentuk API (scalar → tab Overview; tiap array-of-object → satu tab) |
| `dashboard` | 5 | `view: dashboard` -> `src/pages/<id>/Dashboard.tsx`: stat card, chart placeholder (TIDAK fetch data), tabel baca-saja |
| `mfe` | 6 | `output.type: mfe`: `craco.config.js` (Module Federation) + `exposes/*.tsx` + `.tmfgen-fe-manifest.json` (idempoten, hash per file) |

Semua emitter memakai teknik yang sama untuk import: sentinel di-`push()` dulu
(`CRUD_IMPORT_SLOT`, `UI_IMPORT_SLOT` di `page.mjs`/`detail.mjs`), diisi SETELAH body
selesai dibangun dengan menyaring simbol yang benar-benar muncul di teks — bukan dari
kondisi yang menyusun body. Ini yang menjamin nol unused-import (§21) walau kombinasi
fitur berubah-ubah antar spec.

## Kontrak adapter library (`shared/fe-cra/ADAPTER.md`)

5 bagian: `components`/`resolve(semantic, props)`, `coverage()`, `theme(tokens,
darkMode)`, `scaffoldDeps()`, `gateCommand()`, plus `libraryWarnings()`. Dua adapter
fe-spec live, **keduanya wajib berbentuk sama** (dijaga gate coverage). Adapter neudela
(Vite) punya pipeline sendiri — lihat "Adapter neudela" di bawah.

| | mui | **fe-default** |
|---|---|---|
| Paket | `@mui/material` v9 | **tidak ada** — komponen lokal `src/components/*`, Tailwind + CSS var token |
| `stat-card` | fallback (rakit Card+Typography) | **covered** (`StatCard.tsx`) |
| `chart` | unsupported (sengaja, v1) | unsupported (sengaja, v1) |
| `radio-group` | covered | covered |
| `typeahead`/`autocomplete` | covered (`Autocomplete`) | unsupported (kombobox sungguhan di luar scope v1) |

Cara register lib baru: bagian "Cara register lib baru" di `shared/fe-cra/ADAPTER.md`. Setiap
semantic WAJIB punya entri `covered`/`fallback`/`unsupported` **bernote** — gap diam
(tanpa note, tanpa masuk `libraryWarnings()`) digagalkan gate coverage.

## Template (`templates/fe-{mui,fe-default}/`)

`fe-default` adalah target pengembangan utama saat ini: CRA5+Craco+Tailwind, nol
dependency UI eksternal, ~35 komponen lokal (`src/components/*`) + runtime `src/gen/*`
(`useCrudPage`, `StandardList`, `StandardFormModal`, `uiwrappers.tsx`). Server-mode murni
(pagination/sort/search/filter semua lewat query param, tidak ada re-slice/re-sort
client-side). `fe-mui` distabilkan lebih dulu (M0-M6 lama) dan saat ini
**tidak dikembangkan lebih lanjut** kecuali perubahan yang genuinely dibagi lewat emitter
bersama (`page.mjs`/`form.mjs`/`detail.mjs`) — diketahui gagal `npm install`
bersih (`typescript ^5.9.0` vs peer `react-scripts@5` yang minta `^3.2.1 || ^4`; belum
diperbaiki, di luar scope saat ini).

## Gates

- **`shared/fe-cra/tools/fe-coverage.mjs`** — 2 adapter × `x-semantic-vocabulary`: coverage lengkap, 0
  gap diam, `resolve()` fail-closed untuk semantic tak dikenal, setiap adapter
  mengekspor kontrak lengkap (termasuk `libraryWarnings`).
- **`shared/fe-cra/tools/fe-golden.mjs`** — determinism (generate 2x, byte-identik) + golden match.
  Matrix `golden/fe/` (6 app case, port dipin supaya byte-stable):
  `mui-indigo-full` (5012), `mui-indigo-mfe` (5013),
  `fe-default-full` (5015), `fe-default-dashboard` (5016), `fe-default-mfe` (5017).
  Spec hilang = **FAIL** (bukan `BLOCKED` yang tetap lolos — pernah membuat gate hijau
  padahal separuh matrix tidak menguji apa pun, lihat §21). `--update` untuk rekam ulang,
  `--case <nama>` untuk satu case, `--diff` untuk hunk lengkap saat gagal.
- **`shared/fe-cra/tools/fe-negative.mjs`** — 5 fixture invalid (`shared/fe-cra/golden/invalid/*.yaml`) di-
  byte-compare ke `.expected.txt`: format error (§20) tidak boleh regresi diam-diam.
- **`shared/fe-cra/tools/fe-build-verify.mjs`** — **di luar** `check-all` (sengaja): `npm install` ->
  `tsc --noEmit` -> `craco build` (eslint ikut di build CRA) pada app hasil generate
  NYATA. Gate akhir tiap milestone, bukan tiap commit (statis+golden sudah cukup cepat
  untuk itu). `--spec <yaml> --port <n>` atau `--app <dir>` (app yang sudah terinstal).
- **`shared/tools/check-all.mjs`** (statis, hitungan detik) — golden matrix, schema-validate
  9 spec, coverage, negative-fixture, grep guardrail (0 hit: `common_remote`,
  `@mui/x-data-grid-pro`, `@mui/x-charts`, `zustand`, import `.tsx`, secret di
  `REACT_APP_*`).

## Boundary hybrid

Determinism/golden berlaku pada file *emitted* (`src/pages`, `src/gen/api|ui|routes`,
zod, craco, fe-spec YAML). Runtime `src/gen/{useCrudPage,StandardList,
StandardFormModal,uiwrappers}.tsx` adalah lapisan template yang di-scaffold sekali dan
diuji terpisah (`fe-build-verify`) — perubahan di sana selalu memicu rebaseline golden
untuk app case yang memakai library itu.

Referensi implementasi: `shared/fe-cra/buildFEIR.mjs`, `shared/fe-cra/scaffoldApp.mjs`,
`shared/fe-cra/emit/index.mjs` (+ `apitype.mjs`, `page.mjs`, `form.mjs`, `detail.mjs`,
`dashboard.mjs`, `mfe.mjs`), `shared/fe-cra/allocateFePort.mjs`, `shared/fe-cra/emitFESpec.mjs`
(jalur IR-TMF -> `frontend-spec.yaml`, opsional).
