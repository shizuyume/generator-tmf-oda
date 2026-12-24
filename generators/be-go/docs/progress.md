# Progres per stage

Setiap entri mencatat hal yang **sudah dijalankan**, beserta buktinya. Hal yang belum diuji ditulis "belum diuji". Daftar improvement terhadap generator NestJS dan perubahan dari dokumen arsitektur ada di bagian terakhir.

## Stage 1–2: analisis dan arsitektur (2026-12-20)

`docs/architecture.md`, `docs/feature-mapping.md`, `docs/research/*`. Keputusan user tercatat di architecture.md §18.

## Stage 3: core generator (2026-12-20)

**Isi:** CLI, config + JSON Schema, bridge Node (IR + entity plan tmfgen), validasi IR, naming, profile, renderer, writer + manifest. Rinciannya ada di README.

## Stage 4–8: generator lengkap (2026-12-20)

### Yang dibuat

| Area | Isi |
|---|---|
| Model builder (`internal/gen`) | Satu model Go per kelas hasil resolusi tmfgen; peran kolom (PK, wire id, `@type`, audit, soft delete, `sort_order`, `row_version`); FK owner/ref/resource; preload berurutan; urutan seed mengikuti referensi; payload contoh yang valid |
| Emitter (`internal/emit`) | Render per scope (service/component/resource), salin file statis, salin spec, manifest multi-komponen, deteksi bentrok tabel antar-komponen, **migrasi diff** |
| Platform service hasil generate (`internal/platform/*`) | `config`, `apperr`, `jsonx` (absent/null/set), `httpx` (paging, fields, header count), `filter` (TMF630 attribute + JSONPath → SQL berparameter, allowlist), `database` (pool, `statement_timeout`, tx), `migrate` (golang-migrate, history table per direktori), `tmf` (href, versi ref, envelope event, Decimal), `outbox` (transactional outbox + dispatcher `SKIP LOCKED`), `broker` (+ `rabbitmq`, `kafka`: publish/consume, retry, DLQ/DLT), `inbox` (dedupe consumer), `webhook` (hub + listener + delivery dengan retry), `auth` (none/apikey/JWT-JWKS, RBAC), `httpsec` (secure headers, CORS, body limit, rate limit), `ssrf` (validasi URL + blokir IP saat dial), `observability` (slog, request/correlation id, recover, Prometheus, OpenTelemetry OTLP/HTTP + span GORM), `health` (`/health`, `/live`, `/ready`), `runtime` |
| Per resource | `model`, `dto` (decode + validasi), `mapper`, `filter_schema`, `repository`, `service` (CRUD transaksional + outbox + optimistic lock), `handler`, `routes` (RBAC per aksi), `hooks_base` + `hooks.go` (milik user), `seed` + `seed_local.go` (milik user), test mapper + handler |
| Per komponen | `component.go` (rute, hub, listener, seed), migrasi `0001_init` (ditulis sekali), `api/<c>/openapi.yaml`, kit CTK (`ctk/<c>`), test integrasi CRUD |
| Per service | `cmd/<svc>` (`serve`, `migrate up/down`, `seed`), wiring app + graceful shutdown, `go.mod`/`go.sum` yang dikunci, `.env.example`, README, Makefile, `.golangci.yml`, `sonar-project.properties`, RBAC contoh, Dockerfile, manifest k8s, `deploy/oda/component.yaml` (profile `oda`) |
| Profile `enterprise` | Input berupa domain YAML (`--domain`, dengan skema JSON) → dokumen IR yang sama; contoh `internal/domain/testdata/procurement.domain.yaml` |
| Gate generator | Unit test semua paket, golden hash (`golden/*.sha256`), uji idempotensi (emit kedua tidak mengubah apa pun), deteksi edit tangan, `scripts/render-sweep.sh`, `scripts/build-sweep.sh` |

### Bukti yang dijalankan

Semua dijalankan dengan `GOTOOLCHAIN=local`, `GOFLAGS=-p=2`.

**Generator:**
- `go vet ./...` bersih, `gofmt -l` kosong.
- `go test ./...`: semua paket lulus (bridge, cli, config, domain, emit, gen, ir, naming, plan, profile, render, write).

**Render sweep:**
- 130 dari 131 komponen di `documents/` lolos (render semua template + parse/format Go).
- Satu-satunya yang gagal adalah tmf685 3.0.0, yang memang spec-nya rusak (`$ref` "int" tidak ada); tmfgen juga gagal di sini.

**Build sweep** (generate, lalu `go build`, `go vet`, `go vet -tags integration`, unit test). Sampel:
- TMF620 v5, 622 v5, 673 v4 (read-only), 688 v4 (resource `Event` dan `Hub`), 684 (decimal), 672 (nama tabel dipendekkan), 641, 637 v5, 921, 632.
- Service multi-komponen TMF673+674+675.
- Contoh enterprise `procurement`.
- Hasil putaran terakhir ada di catatan sweep di bawah.

**Service TMF736 dari awal:**
- `go mod tidy` (go.mod tetap `go 1.23.3`, tanpa baris `toolchain`), `go build`, `go vet` (termasuk tag integration), `gofmt`, dan unit test semua paket lulus.

### Belum diuji (perlu Anda jalankan manual)

- **Test integrasi** dengan PostgreSQL sungguhan: `TEST_DATABASE_URL=... make test-integration`. Mencakup migrasi up → down → up, seed, CRUD per resource, filter, dan 404 setelah delete.
- **Broker sungguhan:** `go test -tags integration ./internal/platform/broker/...` dengan `RABBITMQ_URL` / `KAFKA_BROKERS`.
- **CTK:** `make ctk` terhadap service yang sedang berjalan.
- **Alat yang belum terpasang:** golangci-lint, govulncheck, `-race` (butuh gcc), dan SonarQube (server tidak bisa dihubungi).

### Catatan sweep

Putaran final `scripts/build-sweep.sh` (2026-12-20): **12/12 OK**, yaitu c620, c622, c673, c688, c684, c672, c641, c637, c921, c632, geo (TMF673+674+675), dan proc (enterprise).

Bug yang ditemukan dan diperbaiki oleh sweep:
- TMF688 mewajibkan `id` di skema resource, padahal saat create `id` diisi server.
- Resource `Hub` milik TMF688 bentrok dengan rute `/hub` milik platform.
- Payload contoh TMF675 tidak memenuhi `minItems: 2`.

## Go 1.27 dan dependency terbaru (2026-12-24)

- Go 1.23.3 diganti 1.27.5; `go.mod` generator dan service memakai `go 1.26.0`. Daftar versi dan cara menaikkannya ada di `go-gin/versions.md`.
- Bukti: semua paket generator lulus, `build-sweep.sh` 12/12 OK, dan **test integrasi TMF620 untuk pertama kali dijalankan di PostgreSQL 17** (migrasi up, down, up, seed, CRUD): lulus.
- `govulncheck`: nol temuan di service TMF620 dan di generator.

## Improvement dan perubahan keputusan

### A. Improvement terhadap perilaku generator NestJS

Generator NestJS sendiri tidak diubah.

1. Nama tabel lebih dari 63 byte dipendekkan otomatis secara deterministik (54 byte + hash 8 karakter) dan dilaporkan sebagai peringatan. Di Nest, 12 komponen gagal di sini kecuali diberi override manual.
2. Semua kolom ID berukuran `varchar(100)`. Nest mencampur 36 dan 100 (utang teknis #7).
3. Integer tanpa format disimpan sebagai `bigint` dan dikirim sebagai angka. Nest memakai `int` (32-bit), dan int64 dikirim sebagai string.
4. Desimal memakai tipe `tmf.Decimal` (numeric, tanpa pembulatan float) dan ditolak bila dikirim sebagai string.
5. Validasi enum, format date-time, bentuk object/array JSON, dan `minItems` (juga saat PATCH, Q-01). Pesan error memakai path properti yang tepat, misalnya `policy[1].id must be a string`.
6. Create dengan id yang sudah ada → 409. Create, PATCH, delete, dan event berada dalam satu transaksi (X-07, X-08).
7. PATCH dilindungi lock baris dan `row_version` (X-11), mempertahankan urutan koleksi (X-10), hook berjalan setelah cek 404 (X-12), dan nilai null pada properti wajib → 400 (X-14).
8. Event hanya dikirim bila ada perubahan nyata (X-16, X-17). Envelope mengikuti format TMF (`eventId`, `eventTime`, `eventType`, `event`). `eventType` berbentuk Pascal sesuai TMF, misalnya `PartyRevSharingAlgorithmCreateEvent`.
9. Transactional outbox: event tidak hilang bila broker mati. Pengiriman at-least-once dengan retry dan dead-letter, `MessageId = eventId`.
10. Pencocokan `query` langganan hub memakai query-string TMF atau filter JSONPath. Nest hanya mencocokkan substring `eventType`.
11. Callback hub divalidasi terhadap SSRF, baik saat subscribe maupun saat koneksi (tahan DNS rebinding). Pengiriman memakai retry dan backoff.
12. Listener menjawab 204 sesuai OAS (Q-02). Nest menjawab 201.
13. Filter: back-reference koleksi tidak di-hardcode `owner`, `resourceRefs` bisa difilter, tanggal tervalidasi, dan `statement_timeout` di server.
14. Semua error, termasuk error DB dan panic, memakai bentuk error TMF. Status 500 tidak pernah membocorkan detail internal.
15. Tidak ada API key default (Nest: `dev-key-123`) dan tidak ada `SKIP_AUTH`. Mode auth `none`/`apikey`/`jwt` + RBAC per aksi.
16. Satu exchange per komponen (Nest: semua komponen mengirim ke exchange komponen pertama).
17. Spec yang mendefinisikan resource di path `/hub` atau `/listener` tidak lagi bentrok dengan endpoint platform. Resource milik spec yang menang, dan ini dilaporkan sebagai peringatan.
18. Properti wajib selalu diterima walaupun spec lupa mencantumkannya di skema payload (TMF688 mewajibkan `id` tetapi tidak mencantumkannya).
19. Migrasi bersifat versioned dan ditulis sekali. Perubahan skema menjadi migrasi diff baru (`NNNN_update`); perubahan yang destruktif hanya dicatat sebagai langkah MANUAL, tidak pernah DROP otomatis. Nest memakai `synchronize`.
20. Payload CTK memakai payload contoh Go yang tervalidasi oleh test. Payload tmfgen punya bug: int64 dikirim sebagai string, dan tanggal Postgres tidak valid.
21. Output deterministik dan rapi menurut gofmt (`go/format`), dan semua teks dari spec di-escape (`strconv.Quote`). Nest membangun kode dengan string concat tanpa escaping.

### B. Perubahan dari dokumen arsitektur

Semua perubahan ini mengikuti prinsip best practice.

1. **D-D/D-E:** profile `enterprise` memakai layout per-fitur yang sama dengan TMF, bukan layout `layered`. Satu cara memelihara kode lebih sederhana, dan aturan domain punya tempat di `hooks.go`. Capability `domainLayer` tetap ada di skema profile untuk profile kustom.
2. **Input enterprise:** domain YAML diubah di Go langsung menjadi dokumen IR yang sama. Core generator tidak berubah, dan Node tidak dibutuhkan untuk input ini.
3. **Model GORM** satu paket per komponen (`internal/<c>/model`), bukan per resource, karena kelas ref yang di-merge tmfgen dipakai lintas resource.
4. **`api/openapi.yaml`** adalah salinan spec TMF sumber (kontrak resmi), bukan dokumen yang dibuat ulang. Validasi dengan kin-openapi tidak dipakai karena spec v4 berformat Swagger 2.
5. **`go.mod`/`go.sum`** dibekukan dari satu `go mod tidy` yang terverifikasi, sehingga semua service memakai graf dependency yang sama dan teruji.

### C. Ditunda (dengan alasan)

| Item | Alasan |
|---|---|
| Polimorfisme `oneOf`/diskriminator | IR tmfgen belum memodelkannya; mengubah generator Node di luar lingkup |
| JSON Patch / JSON Patch Query (Q-03) | IR tidak mencatat media type PATCH yang dideklarasikan spec; saat ini selalu 415 |
| Nested routes | Ditolak dengan pesan jelas; resource dilayani flat (sama dengan default tmfgen) |
| `refStrategy: flatten` | Ditolak dengan pesan jelas |
| `inject` ke host yang sudah ada | Masih utang di Nest; Go hanya meng-emit service miliknya |
| Redis | Opsional di prompt; tidak ada kebutuhan konkret (cache tanpa strategi invalidasi bertentangan dengan prompt §16). Rate limit memakai memori per instance |
| Multi-tenancy | Tidak di-generate (D-H) |
