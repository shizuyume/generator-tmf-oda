# be-go: Dokumen Arsitektur Teknis (Stage 1–2)

**Status:** disetujui (§18) dan diimplementasikan.
- Bukti per stage, improvement, perubahan dari dokumen ini, dan item yang ditunda: [`progress.md`](progress.md).
- Struktur di §6–§7 adalah rancangan awal. Struktur yang berlaku saat ini dijelaskan di README generator dan README service hasil generate.
**Tanggal:** 2026-12-20
**Lingkup:** hanya generator backend. Generator FE dan generator NestJS (`generators/be-nest`) tidak disentuh.

**Dokumen pendamping:**
- [`feature-mapping.md`](feature-mapping.md): pemetaan fitur Nest ke Go, beserta gap dan utang teknis.
- [`research/tmf-research.md`](research/tmf-research.md): riset standar TMF. Setiap fakta diberi URL, dengan label OFFICIAL, SECONDARY, atau UNVERIFIED.
- [`research/go-deps.md`](research/go-deps.md): perbandingan library saat awal dipilih (Go 1.23.3); versi sekarang ada di `go-gin/versions.md`.
- `go-gin/parity.md`: 61 perilaku runtime Nest (B-01..B-61), 30 divergensi (X-01..X-30), dan Q-01. Dokumen ini **melanjutkan** parity sheet tersebut, bukan menggantikannya.

**Konvensi label:**
- **[Fakta]**: dibuktikan dengan sitasi kode atau URL.
- **[Asumsi]**: belum diverifikasi.
- **[Keputusan Dx]**: butuh persetujuan Anda (daftar lengkap di §18).

---

## 1. Analisis repository

| Area | Lokasi | Catatan |
|---|---|---|
| Generator BE NestJS ("tmfgen") | `generators/shared/{ingest,ir}`, `generators/be-nest/{emit,scaffold,inject,ctk,templates}` | Node ESM (`.mjs`), Commander CLI, string-concat codegen |
| Corpus spec TMF | `documents/<tmf>/<ver>/openapi/*.yaml` (+ `userguide/*.md`) | 130 komponen lolos sweep (`shared/tools/check-all.mjs`) |
| Golden BE | `generators/be-nest/golden/{tmf736-v5,tmf673-v4,geo-multi,tmf688-v4,tmf688-v4-pg}` | byte-identical + uji determinisme (`be-nest/tools/golden.mjs`) |
| Gate runtime | `generators/be-nest/tools/{smoke,crud-smoke,filter-smoke,event-smoke,validate-dto}.mjs` | hardcoded ke TMF736 |
| Generator FE | `generators/fe-*`, `generators/shared/fe-cra` | di luar lingkup, tetapi **konsumen kontrak BE** (FE neudela memakai `filter=`, lihat gap G15) |

**Lingkungan [Fakta]:**
- Toolchain: go1.27.5 windows/amd64 (sejak 2026-12-24; sebelumnya 1.23.3). Tidak ada gcc, jadi `-race` tidak bisa jalan. golangci-lint belum terpasang. Docker tidak tersedia/terjangkau.
- Mesin: 6 core, RAM 13,7 GB, tetapi RAM bebas saat analisis hanya sekitar 2,5 GB.

**Implikasi:** gate yang berat (testcontainers, build paralel) harus bisa dimatikan.

## 2. Arsitektur generator NestJS (ringkas)

```
spec OAS2/OAS3 ──loadSpec (SwaggerParser.bundle)──► buildIR ──mergeMarkdown──► IR JSON
                                                                   │
           ┌───────────────────────────────────────────────────────┤
     scaffold (templates + {{TOKEN}})     emit (entityPlan → resolveEntityNames → render*)     ctk (newman kit)
           │                                       │                                  inject (host existing)
           ▼                                       ▼
   <targetRoot>/<svc>/backend           .tmfgen-manifest.json → writeWiring (multi-komponen)
```

**Titik penting yang menentukan desain Go:**
1. **IR adalah kontrak pusat [Fakta].**
   - Bentuk: `{meta, resources[], hub, listeners[], warnings[]}`.
   - Setiap properti diklasifikasikan menjadi `infra | scalar | json | flattenedRef | subResource` (`shared/ir/nesting.mjs:62`).
   - Sub-resource dibatasi 2 level; yang lebih dalam menjadi JSON.
   - Ref ke resource lain dalam komponen yang sama menjadi `resourceRefs` many-to-one (`shared/ir/buildIR.mjs:439-464`).
2. **Emit dua pass [Fakta].**
   - Pass 1 menyusun entity plan dan menyelesaikan nama global: shape yang identik di-merge, batas 63 byte untuk identifier Postgres, deteksi siklus eager, dan peringatan ≥55 join.
   - Pass 2 me-render file.
   - Logika penamaan ini **tidak boleh** diduplikasi secara divergen di Go (lihat D-A).
3. **Multi-komponen per service [Fakta].** Manifest `.tmfgen-manifest.json` memungkinkan beberapa API TMF berbagi satu service. File wiring dibangun ulang dari semua komponen (`be-nest/emit/wiring.mjs`).
4. **File milik user [Fakta].** `*.hooks.ts` dan `*.seed.local.ts` ditulis sekali dan tidak pernah ditimpa. `*.controller.extra.ts` dideteksi otomatis.
5. **Filter TMF630 [Fakta].**
   - Grammar `$[?(expr)]` / `list[?(expr)]` dengan operator `== != < <= > >= =~ /lit/i` (contains, **bukan regex**), plus `&& || ! ( )`.
   - Batas: 2000 karakter, 10 parameter, 30 kondisi, kedalaman 10.
   - Diterjemahkan ke subquery `e.id IN (...)` dengan bind parameter, dan hanya atribut yang ada di allowlist per resource yang bisa difilter (`be-nest/templates/src/common/filter/*`).
6. **Codegen berbasis string** tanpa escaping dan tanpa formatter. Prettier hanya ditiru secara manual (`be-nest/emit/spec/index.mjs:30-37`).

Inventaris rinci beserta sitasi `file:baris` ada di `feature-mapping.md` §A–§F.

## 3. Inventaris fitur yang ada

Ringkasan berikut dirinci di `feature-mapping.md`:

**CLI**
- Perintah: `ir`, `scaffold`, `emit`, `inject`, `ctk`.
- Opsi: `--db sqlite|postgres`, `--ref-strategy table|flatten`, `--soft-delete roots|all`, `--nested-routes`, overrides tabel/kelas di `tmfgen.config.json`.
- Alokasi port memakai port identitas `3<tmf>`.

**Runtime**
- CRUD sesuai operasi yang dideklarasikan spec.
- Paging `offset/limit` dengan header `X-Total-Count`/`X-Result-Count`, `fields=`, `sort`, filter atribut, dan filter JSONPath.
- Soft delete, bump `version` pada ref.
- Event Create, AttributeValueChange, StateChange, dan Delete, dikirim ke EventEmitter, event_log, RabbitMQ, dan webhook.
- Hub dan listener stub, seed dari contoh di spec, auth API key, error body TMF, dan `/health`.

**Gate kualitas**
- Golden 5 kasus beserta uji determinisme.
- Sweep 130 komponen.
- Smoke runtime: CRUD, filter, event, DTO.
- Suite Jest yang di-emit dengan coverage ≥90%.

## 4. Pemetaan kepatuhan TMF ODA

Pemisahan yang diminta prompt §4 diterapkan di sini. **Tidak ada klaim "compliant"** sampai CTK benar-benar dijalankan.

### 4.1 TMF Open API (per API, misalnya TMF736 v5)

| Persyaratan | Sumber | Nest hari ini | Rencana Go |
|---|---|---|---|
| Base path `tmf-api/<api>/v<major>` | OAS v5/v4 [Fakta, research §5] | diturunkan dari judul (OAS3) atau `basePath` | sama, dibaca dari IR `meta.basePath` |
| List: `offset`, `limit`, `fields`, header `X-Total-Count`/`X-Result-Count` | OAS TMF620 v4/v5 [OFFICIAL] | ya | ya |
| 200 vs 206 untuk list bertahap | **UNVERIFIED** (hanya sumber sekunder) | selalu 200 | default 200 (sesuai status yang dideklarasikan OAS), **bisa dikonfigurasi** `LIST_PARTIAL_206=true` |
| `sort`, filter atribut (`.gt/.lt`), koma = OR | **UNVERIFIED** (teks normatif TMF630 butuh login) | ya (gaya tmfgen) | ya, perilakunya sama dengan Nest; ditandai sebagai asumsi |
| `filter=` JSONPath (TMF630 Part 6) | bagian Part 6 terkonfirmasi, subset **UNVERIFIED** | subset tmfgen | subset yang sama (parity dengan FE neudela) |
| PATCH `application/merge-patch+json` | OAS v5 [OFFICIAL] | diparse sebagai JSON | ya (X-13) |
| PATCH `json-patch+json` / `json-patch-query+json` | **dideklarasikan** di OAS v5 [OFFICIAL]; apakah wajib **UNVERIFIED** | tidak | **Q-03**: 415 bila spec tidak mendeklarasikannya; bila dideklarasikan → Stage 5b |
| Error `{code, reason, message, status, referenceError, @type}` (v5: `@type` wajib) | OAS v5 [OFFICIAL] | ya (hanya HttpException) | ya, untuk **semua** error (X-26) |
| Polimorfisme `@type/@baseType/@schemaLocation`, `allOf` + discriminator, `RefOrValue = oneOf` | OAS v5 [OFFICIAL] | `oneOf/anyOf` **tidak** ditangani (menjadi JSON) | Stage 5b: diskriminator di root dan `RefOrValue` (butuh perubahan IR, lihat Risiko R3) |
| Hub `POST /hub` 201, `DELETE /hub/{id}` 204 | OAS [OFFICIAL] | ya | ya |
| Listener → **204** | OAS v5 [OFFICIAL] | **201** (B-49) | **Q-02**: ikuti spec (204) |
| Event envelope `eventId, eventTime, eventType, event{}` | OAS [OFFICIAL] | tidak (envelope buatan sendiri) | ya (X-18) |
| Conformance Profile (resource/operasi/atribut wajib) | research §4 | tidak dibaca | CTK payload dari field wajib; profile PDF tidak tersedia otomatis → [Asumsi] |

### 4.2 ODA Component (opsional, profile `oda`)

| Persyaratan | Sumber | Rencana |
|---|---|---|
| CRD `oda.tmforum.org/v1` (`Component`): `coreFunction.exposedAPIs/dependentAPIs`, `securityFunction`, `managementFunction`, `eventNotification` | research §3 [OFFICIAL] | Stage 8: generate `deploy/oda/component.yaml` dari IR |
| Canvas operator (TMFOP001–012) | research §3 | tidak di-generate; hanya didokumentasikan |
| Wajib TMF669/TMF672/TMF688/TMF701 untuk setiap komponen | **UNVERIFIED** | tidak diasumsikan; menjadi opsi profile |
| ODA Component CTK (L1/L2) | research §4 | hanya bisa jalan di Canvas → **di luar gate** sampai Canvas tersedia |

### 4.3 Kebutuhan enterprise generik (bukan TMF)

Kebutuhan ini **tidak** dilabeli TMF: OIDC/RBAC, rate limit, outbox, Kafka, Redis, OTel, multi-tenant. Profile `enterprise` memakai konvensi REST yang sama (error, paging), tetapi **tidak** memakai base path, `@type`, atau hub TMF, kecuali diaktifkan.

## 5. Arsitektur Go yang diusulkan

### 5.1 Tiga konsep (prompt §5)

```
┌───────────────────────── Generator Core (Go) ─────────────────────────┐
│ CLI (cobra) · config + jsonschema · IR loader/validator · planner      │
│ (naming, tables, migrations) · renderer (text/template + go/format)    │
│ · writer (manifest, file kepemilikan, determinisme)                    │
└──────────────┬───────────────────────────────┬────────────────────────┘
       Profiles│ (memilih fitur dan konvensi)  │ Technology adapters (template set)
  tmf-openapi · oda · enterprise · custom      │ http/gin · persistence/gorm-postgres
                                               │ broker/rabbitmq · broker/kafka
                                               │ cache/redis · otel · auth/{apikey,jwt}
```

- **Profile** = kumpulan *capability* (`tmfEnvelope`, `hub`, `atType`, `basePathTmf`, `odaComponent`, `crud`, `events`, …), dideklarasikan dalam YAML yang di-embed. Profile kustom bisa ditambahkan lewat `--profile-dir` tanpa mengubah core.
- **Adapter** = direktori template, ditambah satu tabel kontribusi: file yang ditulis, import, dan blok wiring. Memilih adapter **tidak** mengubah template resource/use case. Contoh: event selalu ditulis ke outbox, lalu adapter broker yang mengirimnya.

### 5.2 Prinsip penerapan Clean/Hexagonal secara pragmatis

Port (interface) **hanya** dibuat di titik yang benar-benar bisa diganti atau perlu di-fake dalam test:

| Port | Implementasi | Alasan port ada |
|---|---|---|
| `outbox.Publisher` | rabbitmq, kafka, noop | pergantian broker tanpa menyentuh service (acceptance criterion) |
| `webhook.Sender` | http (dengan pengaman SSRF) | test tanpa jaringan |
| `auth.Verifier` | apikey, jwt/jwks, none | mode auth bisa dikonfigurasi |
| `cache.Store` (opsional) | redis, noop | caching opt-in |
| `<resource>.Repository` | GORM/Postgres | unit test service dengan fake; query spesifik domain tetap di sini |

Port **tidak** dibuat untuk DB driver, logger (`log/slog` sudah berupa interface), atau clock. Generic repository tidak dipakai: setiap resource mendapat repository yang di-generate, dengan bantuan fungsi utilitas `platform/database` (paginate, applyFilter, softDelete, withTx).

**Model domain dan model persistence (keputusan D-E):**
- Profile `tmf-openapi`: struct GORM + DTO + mapper. **Tidak ada** entitas domain terpisah, karena resource TMF *adalah* bentuk datanya. Lapisan ketiga hanya akan menggandakan mapper tanpa ada aturan bisnis yang dibawanya.
- Profile `enterprise`: lapisan `domain/` diaktifkan, karena di sana aturan bisnis memang hidup.
- Dengan begitu tidak ada folder kosong dan tidak ada abstraksi tanpa manfaat (prompt §6, §20).

## 6. Struktur folder generator

```
be-go/
├── go.mod                      # module tmfoda, go 1.26.0
├── cmd/tmfoda/main.go          # CLI
├── internal/
│   ├── cli/                    # perintah cobra: init, scaffold, emit, migrate-gen, openapi, ctk, verify
│   ├── config/                 # model config + jsonschema (embed) + validasi
│   ├── ir/                     # tipe IR Go + loader + validator versi IR + adaptor IR enterprise
│   ├── profile/                # profile bawaan (embed YAML) + loader profile kustom
│   ├── plan/                   # planner: nama paket, tabel, kolom, FK, indeks, filter schema, migrasi
│   ├── render/                 # text/template + funcmap + go/format + escaping literal
│   ├── write/                  # manifest .tmfoda-manifest.json, kepemilikan file, dry-run, diff
│   └── adapters/               # registry adapter → template set
├── templates/                  # embed.FS: platform/, resource/, wiring/, migrations/, deploy/, ctk/
│   ├── platform/…              # file statis (filter, apperr, httpx, outbox, …)
│   └── resource/…              # per-resource *.go.tmpl
├── schemas/                    # config.schema.json, ir.schema.json, domain.schema.json
├── golden/                     # output golden Go (tmf736-v5, tmf673-v4, geo-multi, enterprise-sample)
├── testdata/                   # IR fixture, vektor uji filter bersama Nest
├── docs/                       # dokumen ini + panduan
└── Makefile                    # gen-golden, test, verify (tanpa Docker)
```

**Alasan teknologi generator:**
- Generator ditulis dalam Go supaya satu binary dan satu toolchain dengan outputnya, serta `go/format` menjamin output gofmt dan deterministik.
- `text/template` dipilih karena kode Go sensitif terhadap import dan formatting. Template + `go/format` + `golang.org/x/tools/imports` (opsional) lebih aman daripada concat string ala Nest (utang teknis #14).

## 7. Struktur backend yang dihasilkan

Struktur baseline dari prompt §6 **disesuaikan**. Alasannya ada per folder.

```
<svc>/
├── go.mod                              # go 1.26.0; versi dikunci, lihat go-gin/versions.md
├── cmd/<svc>/main.go                   # subcommand: serve | migrate up/down | seed [--force] | outbox-dispatch
├── internal/
│   ├── platform/                       # ditulis scaffold, sama untuk semua komponen
│   │   ├── config/                     # env (caarlos0/env), validasi saat start
│   │   ├── httpx/                      # bind, paging, fields, sort, header count, WriteList
│   │   ├── apperr/                     # error TMF (dan profile enterprise), mapping error → status
│   │   ├── filter/                     # parser TMF630 (AST murni, tanpa DB)
│   │   ├── filter/gormsql/             # translator AST → GORM clause (allowlist, bind param)
│   │   ├── database/                   # pool, WithTx, statement_timeout, softdelete, optimistic lock
│   │   ├── outbox/                     # tabel outbox + dispatcher (SKIP LOCKED) + port Publisher
│   │   ├── broker/rabbitmq/            # adapter (hanya bila dipilih)
│   │   ├── broker/kafka/               # adapter (hanya bila dipilih)
│   │   ├── inbox/                      # dedupe consumer (hanya bila ada consumer)
│   │   ├── webhook/                    # hub handler + sender (retry, SSRF guard)
│   │   ├── auth/                       # none | apikey | jwt(JWKS); RBAC/scope per operasi
│   │   ├── middleware/                 # request-id, correlation-id, recover, CORS, secure headers, body limit, rate limit
│   │   ├── observability/              # slog, OTel tracer/meter, /metrics
│   │   └── tmf/                        # href, @type, version bump, envelope event
│   ├── <component>/                    # per API TMF, misalnya tmf736
│   │   ├── <resource>/
│   │   │   ├── model.go                # struct GORM (DO NOT EDIT)
│   │   │   ├── dto.go                  # Create/Update/Response + Optional[T] untuk PATCH
│   │   │   ├── mapper.go               # model ⇄ DTO (urutan key sesuai B-33)
│   │   │   ├── filter_schema.go        # allowlist filter/sort
│   │   │   ├── repository.go           # query GORM eksplisit (Preload berurutan, tanpa N+1)
│   │   │   ├── service.go              # aturan CRUD, transaksi, outbox, hook
│   │   │   ├── handler.go, routes.go   # Gin
│   │   │   ├── events.go               # nama event dari IR
│   │   │   ├── hooks.go                # MILIK USER, ditulis sekali
│   │   │   └── seed_local.go           # MILIK USER, ditulis sekali
│   │   └── listener.go
│   └── app/                            # wiring: router, DI eksplisit (konstruktor), lifecycle
├── migrations/NNNN_<desc>.{up,down}.sql   # di-generate dari plan, di-embed (golang-migrate)
├── api/openapi.yaml                    # dari IR, konsisten dengan route yang benar-benar ada
├── ctk/                                # kit newman (format config.json sama dengan CTK resmi)
├── test/integration/                   # build tag `integration`, butuh TEST_DATABASE_URL
├── deploy/                             # Dockerfile (+ compose, k8s, oda/component.yaml sesuai profile)
├── .golangci.yml, sonar-project.properties, Makefile, .env.example, README.md
```

**Perbedaan dari baseline prompt beserta alasannya:**
- **`domain/application/infrastructure/interfaces` tidak dipisah secara horizontal untuk TMF.** Untuk Go, package-by-feature (`<component>/<resource>`) lebih idiomatis. Impor siklik dicegah oleh aturan arah dependensi: `platform` tidak pernah mengimpor `<component>`, dan antar-resource hanya lewat interface yang di-generate. Profile `enterprise` memakai layout `domain/ application/ adapters/`.
- **`deployments/kubernetes`, `.github/workflows`, dan `tests/contract|conformance` hanya ditulis bila diaktifkan.** Tidak ada folder kosong.
- **Unit test berada di samping kode (`*_test.go`)**, sesuai idiom Go. Hanya test integrasi yang dipisah karena butuh DB.

## 8. Teknologi dan dependency

**Versi di tabel ini adalah pilihan awal (Go 1.23.3).** Versi yang berlaku sekarang ada di `go-gin/versions.md`; alasan pilihannya tetap sama.

| Fungsi | Pilihan | Versi | Alasan |
|---|---|---|---|
| HTTP | gin | v1.10.1 | v1.11 menarik quic-go/http3 (`versions.md` catatan 1) |
| ORM | gorm + driver/postgres | v1.31.2 / v1.6.0 | sudah di-spike |
| Migrasi | golang-migrate (pgx5, iofs) | v4.19.0 | SQL versioned, up/down, tanpa AutoMigrate |
| RabbitMQ | amqp091-go | v1.15.0 | publisher confirms |
| Kafka | franz-go + kadm | v1.18.1 / v1.16.0 | API modern, tanpa cgo; v1.19 butuh go 1.23.8 |
| JWT/JWKS | golang-jwt v5 + MicahParks/keyfunc v3 | v5.3.1 / v3.8.0 | menyatu dengan jwt v5; **jangan upgrade jwkset** (v0.13 butuh go 1.27) |
| OIDC discovery | coreos/go-oidc v3 | v3.15.0 | hanya bila `AUTH_OIDC_ISSUER` dipakai untuk discovery |
| Redis | go-redis v9 | v9.18.0 | opsional |
| OTel | sdk, otlptracegrpc, otelgin | v1.38.0 / v0.63.0 | pasangan rilis yang sama |
| GORM tracing | **callback buatan sendiri (~60 baris)** | – | plugin resmi menarik driver mysql/sqlite/clickhouse ke go.sum |
| Metrics | prometheus client_golang | v1.23.2 | |
| Config | caarlos0/env v11 | v11.4.1 | tanpa dependency |
| Validasi | go-playground/validator (via gin) | v10.27.0 | |
| OpenAPI check | kin-openapi | v0.135.0 | dipakai di **test generator**, bukan di runtime |
| Test | testify, goleak; testcontainers v0.38.0 **opsional** | | testcontainers di belakang build tag `containers` (D18, RAM) |
| Generator | cobra v1.10.2, santhosh-tekuri/jsonschema v6.0.3, go.yaml.in/yaml/v3 v3.0.6 | | yaml.v3 lama sudah diarsipkan |
| Log | `log/slog` (stdlib) | | |

**Parser JSONPath (keputusan D-F):** parser ditulis tangan untuk grammar tmfgen, bukan memakai `theory/jsonpath` (RFC 9535). Alasannya:
- FE neudela sudah bergantung pada grammar Nest, termasuk `=~ /lit/i` yang berarti *contains*, bukan regex.
- RFC 9535 menerima ekspresi (fungsi, slice, descendant `..`) yang tidak bisa diterjemahkan ke SQL dengan aman.
- Parser yang lebih sempit mudah di-whitelist.

**Toolchain:** Go 1.23 sudah tidak didukung, jadi pada 2026-12-24 generator dan service naik ke Go 1.27.5 beserta semua dependency-nya (keputusan D-G). Cara menaikkan versi berikutnya ada di `go-gin/versions.md`.

## 9. Arsitektur keamanan

| Lapisan | Desain | Rujukan |
|---|---|---|
| Authn | `AUTH_MODE=none\|apikey\|jwt`. apikey: `API_KEY` wajib saat start, perbandingan constant-time. jwt: JWKS (keyfunc, refresh + rate-limit refresh), validasi `iss`, `aud`, `exp/nbf` (leeway kecil), algoritma di-allowlist (RS256/ES256; `none` dan HS ditolak kecuali dikonfigurasi) | X-28, OWASP API2 |
| Authz | Permission per operasi `<component>.<resource>:<list\|read\|create\|update\|delete>`. Pemetaan klaim (`scope`, `roles`, atau klaim kustom) ke permission ada di `configs/rbac.yaml`. Default: semua permission butuh autentikasi, tanpa role khusus. **Tenant isolation:** kolom `tenant_id` + scope query otomatis, **hanya bila diaktifkan** (D-H) | OWASP API1/API5 |
| BOLA | Repository menerima `Scope` (tenant/owner) dari context dan tidak pernah dari body | API1 |
| Input | Validator dari IR: required, enum (`oneof`, **memperbaiki** Nest yang tidak memvalidasi enum), format date-time, minItems. Field tak dikenal **ditolak** (400) di profile enterprise; di profile tmf diabaikan seperti Nest (B-16), dapat dikonfigurasi | API3/API6 |
| Injection | Filter, sort, dan fields hanya lewat allowlist, dengan bind parameter. Tidak ada `fmt.Sprintf` ke SQL. Escape LIKE (X-05/X-06) | API8 |
| Resource limits | `limit` maksimum (X-01), batas body (X-30), batas filter (2000/10/30/10), `statement_timeout` per request, rate limit token bucket per principal/IP (`x/time/rate`; Redis bila multi-instance) | API4 |
| SSRF | Callback hub: hanya `https` (`http` hanya di mode dev). Saat **resolve dan saat kirim**, IP private, loopback, link-local, dan metadata (169.254.169.254) ditolak. Redirect tidak diikuti. Allowlist domain bisa dikonfigurasi | API7 (callback hub adalah vektor SSRF yang nyata) |
| Error | Semua error dirender dalam bentuk profile. Status 500 memakai pesan generik, detailnya hanya masuk log beserta request-id (X-26) | API8 |
| Header/CORS/TLS | Secure headers (`X-Content-Type-Options`, `Cache-Control: no-store` untuk respons yang diautentikasi), CORS dengan allowlist eksplisit (X-29), TLS via terminasi di ingress atau `TLS_CERT_FILE` | |
| Secrets | Hanya dari env/file mount. `.env.example` tanpa nilai rahasia. Masking log untuk `authorization`, `x-api-key`, `password`, `token` | |
| Audit | `createdBy/updatedBy/deletedBy` dari principal (X-15). Event audit lewat outbox | |
| Supply chain | `govulncheck` di `make verify`. Versi dikunci. `go mod verify` | |

## 10. Arsitektur database

- **Hanya PostgreSQL.** SQLite yang dipakai Nest untuk dev tidak di-port; dev memakai Postgres lokal lewat `DATABASE_URL`.
- **Migrasi di-generate dari plan:**
  - `0001_init.up.sql`/`down.sql` per komponen.
  - Emit berikutnya menghasilkan migrasi **diff** (`NNNN_<component>_<change>.sql`) dengan membandingkan plan sekarang dan snapshot plan di manifest.
  - Perubahan yang destruktif (drop kolom) hanya ditulis dengan `--allow-destructive`.
  - `AutoMigrate` tidak pernah dipakai.
- **Normalisasi (3NF untuk model transaksional):**
  - root → tabel; sub-resource → tabel anak dengan FK `owner_id` + `ON DELETE CASCADE` + `sort_order`
  - single ref → tabel ref (strategi `table`, default Nest) dengan FK
  - `resourceRefs` → FK ke tabel resource sibling
  - properti di kedalaman >2 dan objek free-form → `jsonb`. Ini **denormalisasi sadar**, dengan alasan dan cara menjaga konsistensinya (seluruh dokumen diganti saat PATCH) dicatat di README yang di-generate.
- **Constraint dan indeks:**
  - PK `id varchar(100)` di **semua** tabel, memperbaiki ketidakkonsistenan 36 vs 100 (utang teknis #7)
  - indeks FK di setiap kolom `*_id`
  - indeks parsial `WHERE deleted_at IS NULL` pada root
  - CHECK untuk enum, bisa dikonfigurasi karena enum TMF bisa bertambah
  - `version bigint` untuk optimistic lock pada root (X-11)
  - `created_at/updated_at timestamptz`
- **GORM:**
  - `*gorm.DB` diinjeksi lewat konstruktor, bukan variabel global.
  - `db.WithContext(ctx)` di setiap query.
  - `Preload` eksplisit dan berurutan (tanpa eager cascade seperti TypeORM).
  - `Select` kolom saat `fields=` dipakai (X-03).
  - `WithTx` membungkus create, patch, delete, dan baris outbox (X-08).
- **Fungsi reusable** (`platform/database`): `Paginate`, `ApplySort`, `ApplyFilter`, `SoftDelete`, `WithTx`, `OptimisticUpdate`, `BulkInsert` (CreateInBatches).
- **Pool:** `DB_MAX_OPEN`, `DB_MAX_IDLE`, `DB_CONN_MAX_LIFETIME`, `DB_STATEMENT_TIMEOUT`.

## 11. Mesin filter JSONPath

```
query string ──► filter.Parse (AST, batas ukuran) ──► filter.Validate(schema) ──► gormsql.Translate ──► *gorm.DB
                        ▲ murni, tanpa DB                 ▲ allowlist dari filter_schema.go   ▲ clause + bind param
```

- **Grammar:** sama persis dengan Nest (`feature-mapping.md` §D). Batasnya juga sama, dan bisa dikonfigurasi lewat env.
- **Perbaikan terhadap Nest:**
  - Back-reference anak diambil dari schema, tidak di-hardcode `owner` (utang teknis #2).
  - Kunci kolom yang di-flatten memakai path wire penuh, misalnya `validFor.endDateTime` (#3).
  - `resourceRefs` bisa difilter (#4).
  - Anak bertingkat 2 bisa difilter lewat semantik *same-element* bersarang.
- **Keamanan:**
  - Error 400 diberikan untuk path di luar allowlist, operator yang tidak didukung untuk tipe tersebut, dan nilai yang gagal dikonversi.
  - `SET LOCAL statement_timeout` di dalam transaksi read.
  - Jumlah subquery dibatasi, sesuai batas kondisi.
- **Paket `filter` tidak mengimpor GORM**, sehingga bisa dipakai ulang oleh adapter persistence lain atau untuk evaluasi in-memory (misalnya untuk mencocokkan `query` subscription hub). Ini juga memperbaiki pencocokan *substring* di Nest (B-44).
- **Vektor uji bersama:** kasus dari `be-nest/templates/test/common/filter.spec.ts` dan `be-nest/tools/filter-smoke.mjs` diekspor ke `testdata/filter-vectors.json`. Go menjalankan vektor yang sama, sehingga parity Nest–Go bisa dibuktikan secara mekanis.

## 12. Arsitektur messaging

```
service (Tx) ──insert──► outbox(id, event_id, event_type, routing_key, payload, status, attempts, next_at)
                               │ dispatcher: SELECT … FOR UPDATE SKIP LOCKED LIMIT n
                               ├──► Publisher (rabbitmq | kafka | noop)  → mark sent / backoff / dead
                               └──► webhook fan-out (satu baris delivery per subscription yang cocok)
```

- **Port yang stabil:**
  - `Publisher.Publish(ctx, Envelope) error`, dengan `Envelope{ID, Type, Key, Headers, Body, OccurredAt}`.
  - Konsep "topik" dipetakan oleh adapter: RabbitMQ memakai exchange topic `<api>.events` + routing key `eventType`, sama dengan B-43; Kafka memakai topik `<api>.events` + key `resourceId`, sehingga urutan per resource terjaga.
  - Use case tidak tahu broker mana yang dipakai.
- **Consumer:** `Consumer.Run(ctx, handler)` dengan ack setelah handler sukses. Retry memakai backoff yang dibatasi:
  - RabbitMQ: DLX `<queue>.dlq`.
  - Kafka: topik `<topic>.dlt`.
  - **Inbox** (`message_id` unik) membuat consumer idempoten.
- **Semantik pengiriman: at-least-once.** Exactly-once **tidak dijanjikan**. Idempotensi didokumentasikan: `MessageId = eventId`, dan consumer wajib dedupe.
- **Header:** `message-id`, `correlation-id`, `traceparent` (propagasi OTel), dan `schema-version` (`v1`). Evolusi skema hanya bersifat aditif; perubahan yang breaking memakai `eventType` baru.
- **Recovery dan shutdown:**
  - RabbitMQ: satu goroutine reconnect yang mendengarkan `NotifyClose`.
  - Kafka: ditangani client franz-go.
  - Graceful shutdown memakai `context` + `errgroup`. Worker pool dibatasi dan channel selalu ber-buffer terbatas.
- **Lingkup awal:**
  - RabbitMQ: Stage 6a.
  - Kafka: Stage 6b.
  - Pengujian broker sungguhan **membutuhkan broker yang hidup**. Sesuai D17, ini tidak menjadi gate default; gate default memakai fake Publisher dan test outbox terhadap Postgres.

## 13. Strategi CTK

| Jenis | Apa | Rencana |
|---|---|---|
| Open API CTK (kit generator) | Kit newman dari `tmfgen ctk`, dengan format `config.json` (`url`, `headers`, `payloads.<R>.POST.payload`) yang **sama dengan CTK resmi** | Di-port: `tmfoda ctk` menulis `ctk/` + `make ctk` (Node ada di mesin). Laporan JSON/HTML dikumpulkan ke `ctk/reports/<timestamp>/` |
| Open API CTK resmi | Image Docker `tmforumorg/tmf<N>-…-ctk` (research §4) | Skrip `ctk/run-official.sh` ditulis, tetapi **tidak** menjadi gate selama D18 (tanpa Docker) berlaku |
| ODA Component CTK | L1/L2 di Canvas (research §4) | Hanya dokumentasi + `component.yaml`. Gate setelah Canvas tersedia |
| Auth | `config.json.headers` membawa `x-api-key`/`Authorization`. Token diambil dari env, tidak pernah di-commit | |
| Data uji | payload dari field wajib (seperti `ctk/payload.mjs`), **diperbaiki** untuk enum, date-time, dan int64 | |

Klaim "lulus CTK" hanya ditulis bersama laporan yang benar-benar dihasilkan dari run tersebut.

## 14. Strategi test dan SonarQube

**Test generator (Go):**
- Unit test untuk planner, renderer, dan config/IR validation.
- **Golden** byte-identical untuk 4 kasus (`tmf736-v5`, `tmf673-v4`, `geo-multi`, `enterprise-sample`), dengan uji determinisme dua kali run.
- Sweep IR untuk 130 komponen (render saja, tanpa build).
- Validasi `api/openapi.yaml` dengan kin-openapi.

**Test output yang di-generate:**
- Unit (`go test ./...`, tanpa DB): filter parser/translator (vektor bersama), apperr, httpx (paging, fields, sort), mapper (urutan key B-33, stripEmpty B-34), handler via `httptest` dengan fake service, middleware, dan auth (JWKS lokal dari kunci uji).
- Integrasi (`-tags integration`, `TEST_DATABASE_URL`): migrasi up → down → up, CRUD + PATCH transaksional, constraint, outbox + dispatcher dengan fake publisher, filter end-to-end, dan soft delete.
- Kontrak: respons diuji terhadap `api/openapi.yaml` (kin-openapi `openapi3filter`) di test integrasi.
- Setiap test parity memakai ID di namanya (`TestB18_…`), sesuai parity sheet.

**Gate `make verify`:**
- `gofmt -l` kosong, `go vet`, `go build`, unit test, `govulncheck` (bila terpasang).
- **Opsional** (aktif saat alatnya ada): `golangci-lint`, `-race` (butuh gcc, D14), integrasi (butuh `TEST_DATABASE_URL`).

**Coverage dan Sonar:**
- Coverage ≥80% untuk `platform/{filter,apperr,httpx,database,outbox,auth}`.
- `sonar-project.properties` dibuat dengan `sonar.go.coverage.reportPaths=coverage.out`.
- Server SonarQube saat ini tidak bisa dihubungi (Docker mati), sehingga analisis Sonar menjadi gate tertunda dan tidak diklaim.

## 15. Analisis gap

Rincian per fitur ada di `feature-mapping.md` §G. Gap terbesar:

| # | Gap | Dampak | Tahap |
|---|---|---|---|
| G-1 | Go butuh IR; IR hanya dihasilkan Node `buildIR` | dependency lintas bahasa | D-A |
| G-2 | `oneOf`/`anyOf`/discriminator root tidak ada di IR | polimorfisme v5 tidak lengkap di **kedua** generator | Stage 5b (perubahan IR, aditif) |
| G-3 | PATCH json-patch/json-patch-query dideklarasikan OAS v5 | konformitas PATCH bila CTK mengujinya | Q-03 |
| G-4 | Listener 201 vs spec 204 | ketidaksesuaian kontrak | Q-02 |
| G-5 | Filter JSONPath Go belum ada (G15 di `neudela-be-gap.md`) | FE neudela gagal terhadap BE Go | Stage 5 (prioritas) |
| G-6 | Profile enterprise belum punya sumber metadata | butuh format domain YAML baru | Stage 3 (`schemas/domain.schema.json` → IR) |
| G-7 | Gate runtime Nest hardcoded TMF736 | parity hanya terbukti untuk 1 API | Go: gate runtime dibuat **generik** dari IR |
| G-8 | Spike DB Tahap 0 belum jalan | risiko GORM/jsonb/SKIP LOCKED belum terbukti | butuh `TEST_DATABASE_URL` |

## 16. Penilaian risiko

| ID | Risiko | Kemungkinan / Dampak | Mitigasi |
|---|---|---|---|
| R1 | Scope prompt (Kafka, Redis, OIDC, multi-tenant, K8s, ODA, CTK) jauh melebihi kapasitas satu iterasi | Tinggi / Tinggi | Roadmap bertahap dengan gate. Fitur enterprise di Stage 6+ dan bisa ditunda per item |
| R2 | Toolchain ketinggalan: versi Go hanya didukung sampai dua rilis berikutnya | Tinggi / Sedang | Selesai untuk 1.23 (naik ke 1.27.5); ulangi tiap rilis Go, dengan `govulncheck` |
| R3 | Perubahan IR untuk polimorfisme bisa mengubah output Nest | Sedang / Tinggi | Perubahan IR **hanya aditif**; golden Nest harus tetap byte-identical (aturan §31) |
| R4 | Tanpa Docker: tidak ada Postgres atau broker untuk gate | Tinggi / Sedang | `TEST_DATABASE_URL` ke Postgres lokal/remote; fake publisher; broker sungguhan menjadi gate manual |
| R5 | RAM bebas ~2,5 GB: build/test paralel bisa OOM | Sedang / Rendah | `GOFLAGS=-p=2`, golden dibuild bergiliran, testcontainers dimatikan |
| R6 | Standar TMF630 normatif tidak bisa dibaca (perlu login) | Tinggi / Sedang | Semua aturan yang **UNVERIFIED** dibuat bisa dikonfigurasi dan diberi label; diverifikasi bila Anda punya akses TM Forum |
| R7 | Divergensi antara IR yang dikonsumsi Go dan versi `buildIR` | Sedang / Sedang | IR diberi `irVersion` + JSON Schema. Go menolak versi yang tidak dikenal. IR selalu dibuat baru (tidak memakai `shared/ir-cache/` yang basi) |
| R8 | Migrasi diff otomatis salah menebak rename | Sedang / Tinggi | Rename dianggap drop+add, diblokir tanpa `--allow-destructive`, dan perlu ditinjau manual |
| R9 | SSRF lewat callback hub | Sedang / Tinggi | Guard IP saat dial (§9) |
| R10 | Pemisahan arsitektur berlebihan memperlambat developer | Sedang / Sedang | Port hanya di 5 titik (§5.2) |

## 17. Roadmap implementasi

Setiap stage berhenti di gatenya. Stage berikutnya tidak dimulai tanpa bukti build dan test.

| Stage | Isi | Gate (bukti) |
|---|---|---|
| **0** (sudah ada) | parity sheet, versi dependency, spike | parity disetujui; **Q-01..Q-03 dijawab**; spike DB dijalankan dengan `TEST_DATABASE_URL` |
| **3. Core** | go.mod, CLI cobra, config + schema, loader/validator IR (`irVersion`), profile registry, renderer + go/format, writer + manifest + file milik user | unit test core; `tmfoda emit --dry-run` untuk TMF736 menampilkan rencana file; tidak ada perubahan di `generators/be-nest` (`git diff --stat generators/be-nest generators/shared` kosong) |
| **4. Runtime dasar** | platform: config, httpx, apperr, database, middleware, health/ready; resource: model, DTO, mapper, repository, service, handler; migrasi init; seed | output TMF736 lolos `go build` + `go vet` + `gofmt`; unit test lolos; integrasi CRUD dengan `TEST_DATABASE_URL`; golden + determinisme |
| **5. TMF** | fields/sort/paging penuh, filter JSONPath + vektor bersama, hub/listener, event + outbox (noop publisher), OpenAPI | vektor filter Nest = Go 100%; kin-openapi valid; parity B-01..B-61 lolos per ID; FE neudela-lab lawan BE Go (smoke filter) |
| **5b. TMF lanjutan** | polimorfisme (IR aditif), json-patch (bila Q-03 = ya), nested routes, multi-komponen | golden Nest tetap identik; golden `geo-multi` Go |
| **6a. Enterprise inti** | RabbitMQ adapter, webhook sender + SSRF guard, auth apikey/jwt + RBAC, rate limit, OTel + metrics | unit test dengan fake; test JWKS lokal; RabbitMQ manual (D17) |
| **6b. Enterprise opsional** | Kafka, Redis, inbox consumer, multi-tenant | per item, hanya jika disetujui |
| **7. QA** | port CTK, golangci config, Sonar properties, coverage, govulncheck | `make ctk` lolos lawan service lokal + laporan tersimpan; coverage ≥80% paket kritikal |
| **8. Dokumentasi dan profile** | README dan panduan yang di-generate, profile enterprise (contoh procurement), ODA `component.yaml`, Dockerfile/k8s | sampel enterprise build + test; acceptance review |

## 18. Keputusan (disetujui user 2026-12-20)

Jawaban user:
1. Node boleh dipakai saat generate saja.
2. Abaikan FE (neudela atau FE lain); fokus ke backend.
3. Untuk sisanya, ikuti best practice.
4. Pengujian (DB, broker, CTK) dilakukan manual oleh user, tanpa Docker untuk saat ini.

Akibatnya:
- **Semua rekomendasi di bawah berlaku.**
- **D-A** diwujudkan sebagai *bridge*: `internal/bridge/export-plan.mjs` di-embed ke binary dan mengimpor `generators/shared` dan `generators/be-nest` secara read-only. Bridge tidak hanya mengembalikan IR, tetapi juga **entity plan + nama tabel yang sudah di-resolve** tmfgen, sehingga Go tidak menduplikasi `resolveEntityNames`.
- **D-F:** alasan "kompatibel dengan FE neudela" dihapus. Parser filter tetap ditulis sendiri karena alasan keamanan (allowlist, tanpa SQL mentah) dan agar perilakunya setara dengan BE Nest.
- **Gate:** saya menjalankan `go build`, `go vet`, `gofmt`, dan unit test. Uji integrasi DB, broker, dan CTK disiapkan sebagai skrip/target `make` untuk dijalankan user.

| ID | Keputusan | Ketetapan |
|---|---|---|
| D-A | Sumber metadata TMF | Go membaca **IR JSON dari tmfgen** (`tmfgen ir`, diberi versi). Port `buildIR` ke Go **ditunda**. Alasan: penamaan, nesting, dan klasifikasi tipe sudah teruji di 130 komponen; duplikasi akan menyimpang. Konsekuensi: Node tetap dibutuhkan saat generate (tidak di runtime). |
| D-B | Bahasa generator | Go (`text/template` + `go/format`), CLI `tmfoda` |
| D-C | Profile awal | `tmf-openapi` dan `enterprise`; `oda` di Stage 8; `custom` lewat `--profile-dir` |
| D-D | Struktur output | package-by-feature untuk TMF (§7), berlapis untuk enterprise |
| D-E | Model domain terpisah | tidak untuk TMF, ya untuk enterprise |
| D-F | Parser JSONPath | ditulis tangan, grammar sama dengan Nest |
| D-G | Toolchain | Go 1.27.5 sejak 2026-12-24 (sebelumnya 1.23.3) |
| D-H | Multi-tenant | tidak di-generate default; opsi di Stage 6b |
| Q-01 | PATCH `minItems` | Enforce (usulan parity sheet) |
| Q-02 | Listener 201 (Nest) vs 204 (spec) | 204 |
| Q-03 | json-patch / json-patch-query | 415 jika spec tidak mendeklarasikan; implementasi di Stage 5b jika dideklarasikan |
| K-1 | Docker/Testcontainers (prompt) vs D18 | Dockerfile/compose di-generate sebagai artefak; gate tetap tanpa Docker |
| K-2 | `-race` dan golangci-lint | gate opsional sampai gcc/linter terpasang |
| K-3 | Kafka, Redis, OIDC penuh, K8s | urutan RabbitMQ → auth → OTel → Kafka → Redis; K8s manifest minimal |

## 19. Pemetaan acceptance criteria (prompt §18)

| Kriteria | Dibuktikan oleh | Stage | Status |
|---|---|---|---|
| Generator Go ada di `be-go/` | struktur §6 + `go build ./...` | 3 | belum |
| Generator NestJS tidak berubah | `git diff --stat generators/be-nest generators/shared` kosong + golden Nest lolos | semua | dijaga |
| Feature mapping tersedia | `feature-mapping.md` | 2 | **draft** |
| Service hasil generate bisa di-build | `go build` pada golden | 4 | belum |
| Service hasil generate bisa dijalankan | smoke `serve` + `/health` | 4 | belum |
| Integrasi PostgreSQL | test integrasi `TEST_DATABASE_URL` | 4 | butuh DB |
| Migrasi up/down | test up → down → up | 4 | butuh DB |
| Gin + GORM terintegrasi | test CRUD integrasi | 4 | belum |
| RabbitMQ default | test adapter + uji manual | 6a | manual (D17) |
| Kafka via config | test adapter + uji manual | 6b | belum |
| Ganti broker tanpa mengubah logika | diff output dua config: hanya `app/` dan `platform/broker` yang berbeda | 6b | belum |
| Filter JSONPath | vektor bersama + test integrasi | 5 | belum |
| OpenAPI valid | kin-openapi di test generator | 5 | belum |
| Middleware keamanan | unit test auth/rate/SSRF | 6a | belum |
| Unit dan integration test | `make verify` | 4–7 | belum |
| SonarQube | `sonar-project.properties` + coverage; analisis **tertunda server** | 7 | tertunda |
| Lingkungan CTK + hasilnya | `make ctk` + laporan | 7 | belum |
| Dokumentasi | README dan panduan yang di-generate | 8 | belum |
| Health checks | `/health`, `/ready`, `/live` | 4 | belum |
| Tanpa kredensial hardcoded | grep gate + Sonar S2068 | 4 | belum |
| Tanpa dependensi siklik | `go build` (Go menolak import cycle) + aturan arah package | 4 | belum |
| Tanpa abstraksi yang tidak perlu | review §5.2 (5 port) | 8 | belum |
| Domain baru tanpa mengubah core | sampel enterprise dari domain YAML saja | 8 | belum |
