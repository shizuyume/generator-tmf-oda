# Feature mapping: generator NestJS (tmfgen) → generator Go (generators/be-go)

**Status:** diimplementasikan (Stage 4–8, 2026-12-20). Kolom "Go" sekarang menggambarkan perilaku generator. Pengecualian yang ditunda dan alasannya ada di `progress.md` §C. Ada dua perbedaan dari rencana awal:
- Model GORM disimpan dalam satu paket per komponen (`internal/<c>/model`).
- Profile `enterprise` memakai layout per-fitur.

**Sumber dan konvensi:**
- Sitasi `file:baris` relatif terhadap `generators/`.
- Perilaku runtime hasil generate dirinci di `generators/be-go/docs/go-gin/parity.md` (B-01..B-61, X-01..X-30). Dokumen ini hanya merujuknya.

**Arti status:**
- **Replikasi**: perilakunya sama.
- **Idiom Go**: hasilnya sama, bentuknya disesuaikan dengan idiom Go.
- **Perbaikan**: menyimpang dengan sengaja untuk memperbaiki bug/utang teknis.
- **Baru**: tidak ada di Nest.
- **Ditunda** / **Tidak di-port**: masing-masing diberi alasan.

## A. CLI dan konfigurasi

| Fitur | NestJS (bukti) | Go | Status |
|---|---|---|---|
| `ir`: tulis IR + ringkasan | `shared/cli.mjs:179-208` | Go **mengonsumsi** IR (`--ir file.json` atau menjalankan `tmfgen ir` sendiri); tidak membuat ulang | Idiom Go (D-A) |
| `scaffold`: service baru, port, `--db` | `shared/cli.mjs:210-261`, `be-nest/scaffold/newService.mjs:316-384` | `tmfoda scaffold`; Postgres saja | Replikasi; `--db` tidak di-port |
| `emit`: resource ke service | `shared/cli.mjs:263-323` | `tmfoda emit` | Replikasi |
| `inject` ke host yang sudah ada | `shared/cli.mjs:325-448`, `be-nest/inject/*` | belum | **Ditunda**: Nest sendiri belum memeriksa dependency host (utang teknis #5); Go baru meng-inject ke service hasil `tmfoda` |
| `ctk` | `shared/cli.mjs:776-822`, `be-nest/ctk/*` | `tmfoda ctk` (format `config.json` sama) | Replikasi + Perbaikan payload |
| Target posisional (folder atau spec) | `shared/cli.mjs:161-177` | sama | Replikasi |
| `tmfgen.config.json` (`targetRoot`, `portRange`, `overrides`, `refStrategy`, `softDelete`, `nestedRoutes`) | `shared/cli.mjs:32-35` | `tmfoda.yaml` + JSON Schema; membaca `overrides` yang sama agar nama tabel identik | Idiom Go + validasi |
| Kode keluar 2..9 | `shared/cli.mjs` (beberapa baris) | kode keluar yang sama | Replikasi |
| Port identitas `3<tmf>` + rentang | `be-nest/scaffold/allocatePort.mjs` | sama, dan regex mendukung port 5 digit | Perbaikan (#16) |
| Flag database tidak konsisten (`--database` diabaikan oleh scaffold/emit) | `shared/cli.mjs:136,222,291` | satu sumber konfigurasi | Perbaikan (#1) |
| Profile, adapter, `--profile-dir`, domain YAML | – | baru | Baru |
| `--dry-run`, diff plan | parsial (scaffold) | semua perintah | Baru |

## B. IR dan pemodelan

| Fitur | NestJS | Go | Status |
|---|---|---|---|
| Load OAS2/OAS3 (bundle, `$ref` tetap) | `shared/ingest/loadSpec.mjs:18-26` | lewat IR | Idiom Go (D-A) |
| Flatten `allOf`, batas siklus/kedalaman 12 | `shared/ingest/schemaUtils.mjs:36-71` | lewat IR | – |
| `oneOf`/`anyOf`, diskriminator root | **tidak ada** (menjadi JSON) | perluasan IR **aditif** + golden Nest tetap identik | Ditunda ke 5b (G-2) |
| Klasifikasi properti (5 jenis), sub-resource ≤2 level | `shared/ir/nesting.mjs:62-207,274-349` | lewat IR | – |
| `resourceRefs` many-to-one | `shared/ir/buildIR.mjs:439-464` | FK + Preload | Replikasi |
| Pemetaan tipe (decimal, int64, date, enum, aturan nama) | `shared/ir/typeMap.mjs:111-151` | tabel pemetaan Go. Usulan: `numeric(p,s)` → `string` + validasi format desimal (tanpa dependency baru); int64 → `int64` (Nest memakai string) | Idiom Go; **perlu diputuskan saat Stage 4** |
| Enrichment markdown (deskripsi, field wajib) | `shared/ir/mergeMarkdown.mjs` | lewat IR | – |
| Base path + exchange | `shared/ir/buildIR.mjs:268-304` | dari `meta` | Replikasi |
| Contoh seed dari spec | `shared/ir/buildIR.mjs:124-132` | `seed` subcommand | Replikasi + validasi (X-24) |
| Field IR yang dihitung tetapi tidak dipakai (`houseFilters`, `hub.specMethods`, `businessRules`) | utang teknis #9 | `hub.specMethods` dipakai untuk memutuskan route hub | Perbaikan |
| `shared/ir-cache/` basi | utang teknis #9 | tidak pernah dibaca; IR selalu dibuat baru + `irVersion` | Perbaikan |

## C. Pipeline emit

| Fitur | NestJS | Go | Status |
|---|---|---|---|
| Entity plan (PK, audit, soft delete, trailer `@type`) | `be-nest/emit/entityPlan.mjs:113-165,334-337` | `internal/plan` | Replikasi |
| `refStrategy table|flatten` | `be-nest/emit/entityPlan.mjs:168-229` | `table` di Stage 4, `flatten` di 5b | Replikasi bertahap |
| Resolusi nama global, merge shape, batas 63 byte, override | `be-nest/emit/entityPlan.mjs:432-522` | **port 1:1** (harus menghasilkan nama tabel identik agar DB bisa dipakai bersama) | Replikasi; tabrakan root-vs-root kini terdeteksi (#11) |
| Deteksi siklus eager, peringatan ≥55 join | `be-nest/emit/eagerJoins.mjs` | tidak relevan: Go memakai Preload eksplisit tanpa cascade; yang tetap dipakai: deteksi siklus FK untuk urutan migrasi | Idiom Go |
| Penamaan modul yang menghindari direktori platform | `be-nest/emit/moduleNaming.mjs:24-48` | nama paket Go yang menghindari `platform`, `app`, kata kunci Go | Idiom Go |
| Entity TypeORM | `be-nest/emit/entity.mjs` | `model.go` GORM + SQL migrasi | Idiom Go |
| DTO + class-validator | `be-nest/emit/dto.mjs` | `dto.go` + tag `binding`; **enum `oneof`**, int64, date-time hanya berdasarkan format (bukan nama) | Perbaikan (#8) |
| Filter schema | `be-nest/emit/filterSchema.mjs` | `filter_schema.go`; `resourceRefs` + path flatten yang benar | Perbaikan (#3, #4) |
| Service (toResponse, builder, event, version bump) | `be-nest/emit/service.mjs` | `service.go` + `mapper.go` | Replikasi + X-08/X-10/X-16/X-17 |
| Controller (hanya operasi yang dideklarasikan, Location, guard) | `be-nest/emit/controller.mjs:48-219` | `handler.go` + `routes.go` | Replikasi |
| `*.controller.extra.ts` | `be-nest/emit/controller.mjs:212-219` | `routes_extra.go` milik user, dideteksi lewat fungsi `RegisterExtra` | Idiom Go |
| Hooks (`beforeCreate`, `beforeUpdate`, `afterFindOne`) ditulis sekali | `be-nest/emit/controller.mjs:262-299` | `hooks.go` milik user | Replikasi (X-12 untuk urutan) |
| Nested routes (opt-in) | `be-nest/emit/nestedRoutes.mjs:27-60` | Stage 5b; parent key varchar(100) | Replikasi + Perbaikan (#7) |
| Seed + seed.local + urutan berdasarkan referensi | `be-nest/emit/seed.mjs` | `cmd seed` + `seed_local.go` | Replikasi |
| Manifest multi-komponen + wiring dibuat ulang | `be-nest/emit/wiring.mjs` | `.tmfoda-manifest.json` + `internal/app` dibuat ulang | Replikasi |
| Exchange per komponen | **satu exchange untuk semua komponen** (#6) | exchange per komponen | Perbaikan |
| Suite test yang di-emit (Jest, 2260 baris generator) | `be-nest/emit/spec/*` | `*_test.go` dari template; test parity diberi ID | Idiom Go |
| Formatting | Prettier ditiru manual | `go/format` | Perbaikan (#13) |
| Escaping literal | tidak ada (#14) | `strconv.Quote` di funcmap template | Perbaikan |
| Migrasi DB | sqlite `synchronize`; postgres hanya bila `=true` | SQL versioned up/down + diff | Baru |
| OpenAPI | Swagger UI dari dekorator | `api/openapi.yaml` dari IR, divalidasi | Idiom Go (X-25) |

## D. Filter TMF630 (template `src/common/filter/*`)

**Grammar yang di-port 1:1** (`filter-parser.ts:15-23,133-254`):
```
filter := '$' '[' '?(' expr ')' ']' | NAME '[' '?(' expr ')' ']'
expr   := and ('||' and)* ;  and := unary ('&&' unary)*
unary  := '!' unary | '(' expr ')' | cond            (kedalaman ≤10)
cond   := '@' ['.'] seg ('.' seg)* op value
op     := == | = | != | < | <= | > | >= | =~
value  := 'str' | "str" | number | true | false | null | /literal/[i]  (hanya setelah =~, berarti contains)
```

| Fitur | NestJS | Go | Status |
|---|---|---|---|
| Batas 2000 karakter / 10 param / 30 kondisi / kedalaman 10 | `filter-parser.ts:26-35` | sama, bisa dikonfigurasi lewat env | Replikasi |
| Filter atribut `key[.eq\|ne\|gt\|gte\|lt\|lte]=v`, `a=x,y` = OR | `filter-parser.ts:263-274` | sama | Replikasi |
| Sort `-a,b`, `+a`, `a:desc`, hanya root + timestamp | `filter-parser.ts:277-286`, `filter-typeorm.ts:222-227` | sama + default `created_at,id` (X-02) | Replikasi |
| Subquery `e.id IN (...)` per scope, semantik *same-element* untuk array | `filter-typeorm.ts:125-139` | sama (GORM subquery) | Replikasi |
| Back-reference array di-hardcode `.owner` | `filter-typeorm.ts:135` (#2) | dari schema | Perbaikan |
| `!=` mencakup NULL; `== null` → `IS NULL` | `filter-typeorm.ts` | sama | Replikasi |
| contains: `LOWER LIKE … ESCAPE`, `strpos` | `filter-typeorm.ts:82-99` | sama (Postgres) | Replikasi |
| Kunci yang tidak dikenal di filter atribut diabaikan; path tidak dikenal di `filter=` → 400 | `filter-typeorm.ts` | sama | Replikasi |
| House filter `name`, `q` | `filter-typeorm.ts:198-209` | sama | Replikasi |
| Filter hub (`id`, `callback`, `query`, `createdDate`) | `subscription.filter.ts` | sama | Replikasi |
| Pencocokan `query` subscription memakai substring | B-44 | evaluasi AST filter in-memory | Perbaikan |
| `statement_timeout` | tidak ada | `SET LOCAL` | Baru |

## E. Runtime hasil generate

Lihat `parity.md`. Tambahan dari Stage 2:
- **Q-02:** listener mengembalikan 204 sesuai OAS v5, bukan 201 (B-49).
- **Q-03:** dukungan json-patch.

| Area | Status |
|---|---|
| List/paging/fields/sort (B-01..B-09) | Replikasi + X-01..X-06 |
| Create/Retrieve/PATCH/Delete (B-10..B-32) | Replikasi + X-07..X-15 |
| Mapping respons (B-33..B-37) | Replikasi |
| Event, hub, listener (B-38..B-49) | Replikasi + X-16..X-23; outbox (Baru) |
| Seed, health, docs, base path (B-50..B-54) | Replikasi + `/ready`, `/live` (Baru) |
| Error, auth, nested, HTTP (B-55..B-61) | Replikasi + X-26..X-30; JWT/RBAC (Baru) |
| RabbitMQ | Replikasi exchange/routing key; jaminan pengiriman lewat outbox (X-20) |
| Kafka, Redis, OTel, rate limit, SSRF guard, multi-tenant | Baru |

## F. Gate kualitas

| Gate Nest | Bukti | Padanan Go |
|---|---|---|
| `golden.mjs` (5 kasus, byte-identical, determinisme) | `be-nest/tools/golden.mjs:29-38` | `go test ./golden/...` (4 kasus Go) + **golden Nest tetap dijalankan** untuk membuktikan Nest tidak berubah |
| `sweep-emit.mjs` (130 komponen; meng-implementasi ulang emit) | utang teknis #13 | sweep memanggil **planner + renderer yang sama** dengan `emit` |
| `smoke`/`crud-smoke`/`filter-smoke`/`event-smoke` (hardcoded TMF736) | `shared/tools/check-all.mjs:255-262` | test integrasi yang di-generate per resource dari IR (generik) |
| `validate-dto.mjs` | | unit test binding dari IR |
| Coverage Jest ≥90% | `check-all --runtime` | ≥80% pada paket platform kritikal (prompt §12), dengan unit test per resource tetap di-generate |

## G. Utang teknis generator Nest dan sikap Go

| # | Masalah (sitasi) | Sikap di Go |
|---|---|---|
| 1 | Flag postgres terpecah; `.env.example` golden `tmf688-v4-pg` bertuliskan sqlite (`be-nest/golden/tmf688-v4-pg/backend/.env.example:14`) | Postgres saja, satu sumber konfigurasi. **Bug Nest dilaporkan, tidak diperbaiki** (aturan: Nest tidak diubah) |
| 2 | Array filter hardcode `.owner` (`filter-typeorm.ts:135` vs `entityPlan.mjs:125-132`) | diperbaiki di Go; dilaporkan untuk Nest |
| 3 | Kunci filter mode flatten salah (`filterSchema.mjs:18-22,42`) | diperbaiki |
| 4 | `resourceRefs` dan anak level 2 tidak bisa difilter | diperbaiki |
| 5 | `inject` tidak memeriksa dependency host | inject ditunda |
| 6 | Satu exchange untuk multi-komponen (`golden/geo-multi/.../event-emitter.service.ts:6,31`) | exchange per komponen |
| 7 | Lebar ID 36 vs 100 | 100 di semua tabel |
| 8 | Validasi DTO: tanpa enum/number, `/date/i` berdasarkan nama, tanpa whitelist | diperbaiki (§9 arsitektur) |
| 9 | Field IR tidak dipakai; `ir-cache` basi + file sampah | IR selalu baru + `irVersion` |
| 10 | `oneOf`/`anyOf` tidak ditangani | Stage 5b, perubahan IR aditif |
| 11 | Tabrakan tabel root-vs-root tidak terdeteksi (`entityPlan.mjs:388,497`) | dideteksi; error yang menyarankan override |
| 12 | Kode mati/duplikat (`newService.mjs:34-197`, dll.) | tidak di-port |
| 13 | Sweep meng-implementasi ulang emit; gate hardcoded TMF736/130 | jalur kode tunggal; gate generik |
| 14 | Codegen string tanpa escaping | template + `strconv.Quote` + `go/format` |
| 15 | Envelope webhook bukan TMF; listener stub; error non-HTTP tidak berbentuk TMF | X-18, X-26, Q-02 |
| 16 | Scan port hanya 4 digit; teks milestone M1–M6; versi hardcoded 0.1.0 | versi dari build info |

> Bug #1, #2, #6, dan #7 juga memengaruhi **output Nest**. Bug tersebut dicatat di sini dan tidak diperbaiki di `generators/be-nest`, sesuai aturan "jangan ubah generator NestJS". Jika Anda ingin memperbaikinya, kerjakan sebagai tugas terpisah dengan rebaseline golden.
