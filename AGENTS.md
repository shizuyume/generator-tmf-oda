# oh-my-tmf-agent-workspace

Kumpulan generator kode deterministik (tanpa LLM saat generate) untuk komponen TM Forum ODA: backend NestJS dan Go, serta frontend React. Fokus kerja saat ini adalah Go.

## Struktur

| Folder | Isi |
|---|---|
| `generators/be-go` | Generator backend Go (Gin, GORM, PostgreSQL), CLI `tmfoda` |
| `generators/be-nest` | Generator backend NestJS + TypeORM |
| `generators/fe-neudela` | Generator frontend Neudela (Vite), spec `neudela-fe/v1` |
| `generators/fe-default` | Generator frontend Tailwind (CRA) |
| `generators/fe-lainnya/{mui,mcs-common}` | Generator frontend MUI, dan MUI dengan federasi `common_remote` |
| `generators/shared` | Dipakai bersama: CLI `tmfgen`, ingest, IR, dan `fe-cra` (mesin fe-default, mui, mcs-common) |
| `results/<generator>` | Hasil generate |
| `specs/{be,fe-neudela,fe-default,fe-lainnya}` | YAML input yang ditulis atau disimpan sendiri |
| `documents` | Spec resmi TM Forum (tidak masuk git) |
| `docs` | Rancangan dan rencana lama |

## Perintah

```bash
# Node: sekali di awal
cd generators && npm install

# dari root (di cmd/PowerShell: tmfgen)
./tmfgen ir documents/tmf736/5.0.0
./tmfgen --help

# gate semua generator Node (statis, sekitar 1 menit)
node generators/shared/tools/check-all.mjs
node generators/shared/tools/check-all.mjs --neudela-build   # plus build + E2E neudela

# frontend neudela terhadap backend Go + PostgreSQL (isi dulu results/be-go/product-catalog-service/.env)
node generators/fe-neudela/tools/neudela-go-live.mjs

# aplikasi checklist: service dan portal dari satu YAML domain (isi dulu results/be-go/operational-checklist-service/.env)
node generators/fe-neudela/tools/neudela-go-live.mjs --checklist           # uji di database <nama>_test, termasuk browser
node generators/fe-neudela/tools/neudela-go-live.mjs --checklist --serve   # buka http://localhost:4720; tambah --lan untuk HP

# Go
cd generators/be-go
make build && bin/tmfoda emit ../../documents/tmf620/5.0.0 -n product-catalog-service --dry-run
bin/tmfoda --profile enterprise emit --domain ../../specs/be/operational-checklist.domain.yaml -n operational-checklist-service -p 3720 --dry-run
make verify
```

## Aturan

- **Path:** semua lokasi folder untuk kode Node ada di `generators/shared/paths.mjs`. Jangan menghitung `../..` sendiri. Folder tujuan hasil diatur di `generators/tmfgen.config.json` dan `generators/be-go/tmfoda.yaml`.
- **Golden:** tiap generator punya `golden/` sendiri. Perubahan pada output harus disengaja: rekam ulang dengan `--update` (Node) atau `make golden-update` (Go), lalu periksa diff-nya.
- **`results/fe-neudela/neudela-lab` adalah acuan**, bukan contoh biasa. Isinya harus sama persis dengan output generator neudela, dan dijaga oleh gate.
- **`results/fe-neudela/product-catalog-portal` dan `operational-checklist-portal` adalah hasil generate**, dijaga gate. Jangan mengedit isinya; ubah file di `specs/`, lalu jalankan `node generators/fe-neudela/tools/neudela-layout-check.mjs --update`. Begitu juga kedua service di `results/be-go`: jalankan `tmfoda emit` lagi.
- **Aplikasi dari YAML domain** (login, hak akses, aksi, form dinamis, file) mengikuti kontrak `generators/be-go/docs/app-contract.md`. Perubahan kontrak menyentuh template Go beserta `scenarios/`, app acuan beserta API tiruannya (`mock/domain.ts`), dan bila tentang aturan form, contoh bersama `generators/shared/forms/vectors.json`.
- **Generator Go bergantung pada generator Node:** bridge-nya mengimpor `generators/shared` dan `generators/be-nest`. Setelah mengubah `ingest`, `ir`, `emit/entityPlan`, `emit/nestedRoutes`, atau `ctk`, jalankan juga `make verify` di `be-go`.
- **Cache IR** (`generators/shared/ir-cache`) harus sama dengan `documents/`, dijaga gate. Setelah mengubah `ingest` atau `ir`, jalankan `node generators/shared/tools/ir-cache.mjs --update`.
- **Cache FEIR** ada di `generators/.cache/feir` dan dipakai lebih dulu daripada YAML. Setelah mengubah YAML spec FE (fe-default, mui, mcs-common), hapus cache itu atau jalankan `fe-ir` ulang.
- Go: pakai `GOTOOLCHAIN=local GOFLAGS=-p=2` (Makefile sudah mengaturnya).
