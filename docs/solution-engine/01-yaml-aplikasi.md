# Tahap 1: YAML aplikasi

Status: **rencana, belum ada kode**. Ditulis 2026-12-26 pada commit `d9ea77a8` ditambah perubahan yang belum di-commit, lalu disesuaikan dengan keputusan C1 sampai C4. Pegangannya [00-rencana-induk.md](00-rencana-induk.md), kontraknya [solution.example.yaml](kontrak/solution.example.yaml) dan [solution.schema.json](kontrak/solution.schema.json).

Tanda **[coba]** berarti hasil percobaan pada salinan generator di scratchpad dan database sementara, yang keduanya sudah dihapus. Singkatan alamat: `be-go/` = `generators/be-go/`, `tpl/` = `generators/be-go/templates/files/`, `shared/` = `generators/shared/`.

## 1. Ringkasan untuk pemilik

- Anda menulis satu file: component apa saja yang dipakai, siapa pemilik data yang dirujuk, dan apakah aplikasinya berjalan sebagai satu program atau beberapa.
- Satu perintah memeriksa file itu, satu menghasilkan aplikasinya, satu menjalankannya. Kesalahan ditunjukkan barisnya, beserta cara memperbaikinya.
- Component TM Forum dan component buatan sendiri bisa berada di aplikasi yang sama. Sudah dicoba: lima component TM Forum dan satu buatan sendiri di satu program, dengan 244 tabel, dan uji bawaannya lulus.
- Bentuknya diganti dengan mengubah satu kata. Datanya tidak perlu dipindahkan.
- Aplikasi yang sudah ada bisa dimasukkan bersama datanya. Sudah dicoba dengan katalog produk.
- Aplikasi yang tidak memakai file ini tidak berubah sama sekali.
- Ada tiga hal yang perlu Anda putuskan, di bagian 10.

## 2. Keadaan sekarang

| # | Fakta | Bukti |
|---|---|---|
| K1 | Tabrakan nama tabel adalah hal biasa: 3.671 dari 5.050 pasangan spec (73%, 101 spec) punya tabel yang sama, terbanyak `time_period` di 74 spec. Generator menolaknya | [coba]; `be-go/internal/emit/emit.go:113`, `:218-230` |
| K2 | Nama tabel hanya masuk dari satu tempat, `doc.Names`. Sesudah itu ia ditulis di 88 baris template dan 32 tempat di `internal/gen` | `be-go/internal/gen/model.go:359`; hitungan `grep` |
| K3 | Profile disimpan satu per service, dan profile kedua ditolak. Dari sembilan kemampuannya hanya lima yang dibaca, dan hanya bentuk pesan kesalahan yang sungguh satu per service | `emit.go:109`, `:160`; `tpl/platform/apperr/apperr.go.tmpl:83`; `tpl/component/component.go.tmpl:33,45,62`; `be-go/internal/plan/plan.go:123`; `be-go/internal/cli/cli.go:314` |
| K4 | Paket Go, awalan hak akses, nama component di outbox, dan folder migrasi memakai `tmf<nomor>`, bukan `id` pilihan pengguna | `plan.go:66-71` |
| K5 | **Nama tabel bergantung pada resource apa saja yang ikut.** Bila hanya satu resource yang dibuat, 469 nama tabel berubah di 54 dari 75 spec. Contoh: `organization_external_reference` menjadi `external_identifier` | [coba]; `generators/be-nest/emit/entityPlan.mjs:432-522` |
| K6 | Rujukan tunggal ke resource lain di API yang sama menjadi foreign key (90 relasi di 45 spec). Rujukan ke luar disimpan sebagai baris rujukan sendiri | `shared/ir/buildIR.mjs:430-464` |
| K7 | Penulis migrasi tidak melihat bahwa sebuah relasi berganti tujuan: tabel baru dibuat, foreign key lama tetap | [coba]; `be-go/internal/emit/schema.go:121-210` |
| K8 | Resource yang dilepas meninggalkan `hooks.go`, sehingga kode tidak bisa dikompilasi (`undefined: BaseHooks`) | [coba]; `plan.go:207-208`; `be-go/internal/write/write.go:151-161`, `:184-208` |
| K9 | Outbox, langganan hub, kunci pengulangan, dan riwayat migrasi sudah menyebut component. Nomor otomatis tidak | `tpl/service/platform.up.sql.tmpl:6,24`; `tpl/platform/idempotency/idempotency.go.static:25`; `tpl/platform/migrate/migrate.go.static:115`; `tpl/platform/numbers/numbers.go.static:29-43` |
| K10 | Beberapa proses boleh membaca outbox yang sama. Sebaliknya, pembersih file menghapus isi folder yang tidak tercatat di databasenya, jadi dua database tidak boleh memakai satu folder file | `tpl/platform/outbox/outbox.go.static:109`, `:196-204`; `tpl/platform/files/clean.go.static:38-63` |
| K11 | Di service yang punya login, hak seseorang hanya berlaku untuk component login itu. Component TMF di sebelahnya menjawab 403 | `tpl/component/access.go.tmpl:169`; `tpl/service/app.go.tmpl:265-272` |
| K12 | Satu proses hanya mengenal satu cara masuk, dan yang tidak dikenal dianggap "tanpa pemeriksaan". Pemegang API key boleh melakukan semuanya bila `RBAC_FILE` kosong | `tpl/service/app.go.tmpl:239-262`; `tpl/platform/auth/rbac.go.static:36` |
| K13 | Rujukan di API yang sama diperiksa di dalam transaksi (422, kode `reference`). Rujukan ke API lain tidak diperiksa. Menghapus record yang masih dirujuk tidak dicegah | `tpl/resource/service.go.tmpl:179-198`, `:878`, `:941` |
| K14 | Semua isi `tpl/platform/` disalin ke setiap service, kecuali foldernya terdaftar sebagai bagian opsional | `plan.go:62`, `:126-134` |
| K15 | `results/be-go` tidak sama dengan keluaran generator sekarang (17, 89, dan 64 file berbeda) dan tidak ada gate-nya, jadi tidak bisa menjadi pembanding untuk D10 | [coba] `tmfoda emit --dry-run` |
| K16 | Service checklist yang sedang berjalan memakai 60 MB, satu koneksi PostgreSQL 5 sampai 7 MB, server pengembangan portal 213 MB. RAM bebas saat diukur 1,1 GB | diukur di komputer ini |

## 3. Rancangan

### 3.1 Jawaban singkat

| Pertanyaan | Jawaban | Bagian |
|---|---|---|
| 1. Memisahkan tabel | Awalan `id` component: `party_time_period` | 3.4 |
| 2. Mencampur TMF dan domain | Profile menjadi milik component; bentuk pesan kesalahan dipilih dari alamatnya | 3.5 |
| 3. Memilih sebagian resource | Spec dipangkas sebelum dibaca; nama tabel tetap dihitung dari API lengkap | 3.6 |
| 4. Relasi ke component lain | Service yang menyimpan bertanya kepada pemiliknya lewat API, dengan cara yang sama di kedua bentuk | 3.7 |
| 5. Perintah | `tmfgen solution check, plan, generate, run, stop` | 3.8 |
| 6. Perubahan kemudian hari | Data milik component, bukan milik service; hasil terakhir dicatat | 3.10 |
| 7. Letak hasil dan penerapan | `results/solutions/<nama>/` | 3.9 |
| 8. Aplikasi yang sudah ada | Dipakai dari YAML-nya; `adopt` bila datanya ikut | 3.11 |
| 9. Jaminan D10 | Membandingkan generator lama dan baru, byte demi byte | 7 |
| 10. Memori | Satu program, `--split`, dan batas per proses | 3.12 |

### 3.2 Keputusan utama: satu kode, satu program, beberapa service

Sebuah solution menghasilkan **satu modul Go dan satu program**. Sebuah service adalah program itu yang dijalankan dengan daftar component-nya:

```
SERVICE_NAME=penjualan-gudang  COMPONENTS=stock  PORT=4802  penjualan serve
```

`topology` hanya menentukan berapa proses dijalankan dan component apa di tiap proses. Kode hasil generate sama persis di semua bentuk, jadi "hasilnya sama di kedua bentuk" berlaku karena susunannya. Grafana Loki dan Mimir memakai pola yang sama (`-target`).

| Pilihan yang ditolak | Alasan |
|---|---|
| Satu folder dan modul Go per service | Memindahkan component berarti memindahkan `hooks.go` milik pengguna dan mengganti alamat import di dalamnya. Paket platform juga dikompilasi ulang untuk setiap service |
| Susunan service ditanam di kode | Setiap bentuk harus dihasilkan dan dikompilasi sendiri, sehingga kesamaannya harus dibuktikan terus-menerus |

Akibatnya: satu image berisi kode semua component (72 MB sebelum dipadatkan, untuk enam component), dan satu component yang gagal dikompilasi menahan semuanya. Tiap service tetap bisa memakai versi image sendiri.

### 3.3 Format

Contoh lengkap dengan penjelasan tiap kunci: [solution.example.yaml](kontrak/solution.example.yaml). Contoh kedua, yang mencampur TMF dan domain:

```yaml
apiVersion: oda-solution/v1
kind: Solution
name: pengadaan
title: Pengadaan
port: 4820
components:
  - { id: supplier, title: Pemasok, spec: tmf632/5.0.0, resources: [organization] }
  - { id: procurement, domain: procurement.domain.yaml }
  - { id: inspection, domain: inspection.domain.yaml }        # di sini orang masuk
  - { id: flow, builtin: orchestrator }
references:
  - { from: procurement.supplier.organization, to: supplier.organization }
topology:
  mode: custom
  services:
    - { name: pengadaan-kantor, components: [supplier, procurement, flow] }
    - { name: pengadaan-lapangan, components: [inspection] }
identity: { provider: inspection }
```

Aturan yang tidak terlihat dari skema:

- `id` hanya huruf kecil dan angka. Ia menjadi awalan tabel, paket Go, folder migrasi, awalan hak akses (`stock:reserveProductStock:create`), nama kejadian, dan nama component di outbox. Karena tidak mengandung `_`, awalan dua component tidak pernah tertukar.
- Orang tidak pernah melihat `id`. Mengganti nama berarti mengganti `title`.
- Paling banyak satu orchestrator, dan `id`-nya selalu `flow`, karena tabelnya bernama `flow_*`.
- Hanya satu component yang boleh punya `access.login` (batas yang sudah ada, `emit.go:146`). `identity.provider: sso` bersama component seperti itu berarti orang masuk di gateway perusahaan, dan haknya tetap diatur di component itu.
- `identity.grants` memberi hak awal tiap peran atas component lain (R1.2). `read: [order]` berarti semua resource yang dipilih di `order`; `do` menyebut aksi satu per satu.
- `messaging.broker: auto` memakai RabbitMQ bila ada lebih dari satu service, jadi bagian lain tidak perlu disentuh saat bentuknya berubah. Contohnya sudah diperiksa dengan `mode` diganti ke ketiga nilainya. `none` untuk beberapa service hanya diterima bila databasenya `shared`: kejadian lalu diteruskan lewat outbox bersama (tahap 3).
- Jalur `references.from` ditulis seperti di `behavior/v1`. Di dalam daftar ia berlaku untuk semua baris, atau hanya untuk yang cocok: `relatedParty[role=Customer]`. Di TMF v5 rujukannya ada di `relatedParty.partyOrPartyRole`, bukan di `relatedParty`; contoh v0 sudah diperbaiki.
- Versi format naik dengan `oda-solution/v2` dan pengubah `shared/solution/upgrade/v1-v2.mjs`. File v1 tetap dibaca selama satu versi, dengan peringatan.

### 3.4 Memisahkan tabel

| | **Awalan** (dipilih) | Schema PostgreSQL per component | `search_path` per component |
|---|---|---|---|
| Kode yang berubah | satu tempat di `emit` | 88 baris di 18 template, 32 tempat di `gen`, 5 baris file statis; hampir semuanya milik tahap 2 | `app.go` dan migrasi |
| GORM | nama tabel biasa | mengenal `schema.tabel`, tetapi SQL yang ditulis sendiri harus diubah satu per satu | satu kumpulan koneksi per component |
| Tabel platform | dipakai bersama | dipakai bersama | bisa tertutup tabel component yang bernama sama |
| Migrasi | satu folder dan satu tabel riwayat per component, seperti sekarang | schema harus dibuat sebelum riwayatnya | sama |
| Memindahkan component | `pg_dump -t 'party_*'` | `pg_dump -n party` | sama |

**[coba]** TMF632, 620, 622, 687, 678, dan domain `inspection` di satu service: terkompilasi dalam 43 detik (pustakanya sudah ada di cache); migrasi maju, mundur, lalu maju lagi berhasil; 14 kelompok uji integrasi bawaan lulus, termasuk 20 permintaan bersamaan per resource. (Sepuluh uji kecil domain dilewati oleh uji itu sendiri, karena butuh record lain lebih dulu.) Component `party` disalin ke database lain dalam 0,7 detik: 30 tabel, 76 indeks, 44 foreign key, dan riwayat migrasinya.

- **Foreign key** hanya ada di dalam satu component. Antar-component tidak pernah ada (D8).
- **Nama indeks** memuat nama tabel, jadi ikut unik. Nama di atas 63 huruf dipendekkan dengan cara yang sudah ada (`model.go:730-738`). Dengan awalan delapan huruf itu terjadi pada 34 dari 2.835 tabel.
- **`overrides`** berlaku dulu, lalu diberi awalan. Kuncinya tetap nama entity, jadi tidak ada yang perlu ditulis ulang.
- **Outbox, inbox, kunci pengulangan, dan langganan hub** satu per database, dipakai bersama semua service di database itu. Barisnya sudah menyebut component (K9).
- **Nomor otomatis** dengan pola yang sama di dua component berbagi urutan. `check` memperingatkannya.

### 3.5 Mencampur TMF dan domain

| Yang sekarang di tingkat service | Menjadi |
|---|---|
| Profile di manifest dan penolakannya (`emit.go:109`, `:176`) | `profile` per component. `spec` memakai `tmf-openapi`, `domain` memakai `enterprise`, `builtin` menentukannya sendiri |
| Kemampuan `hub` dan `listener` | Template component menerima kemampuan component itu. Templatenya tidak berubah |
| Bentuk pesan kesalahan (`apperr.go.tmpl:83`) | Dipilih dari awalan alamat permintaan, sehingga alamat yang tidak dikenal pun mendapat bentuk yang benar |
| Berkas ODA (`plan.go:123`) | Satu per component di `deploy/oda/`, hanya bila profilenya `oda` |
| Bagian `access`, `files`, `forms`, `leftover` di `app.go.tmpl` | Kodenya ada bila salah satu component membutuhkannya, dan dijalankan hanya di proses yang memuat component itu |
| Bawaan `AUTH_MODE` | Tidak ada bawaan. Hanya `password` (proses yang memuat component login), `jwt` (orang masuk di gateway perusahaan), atau `entry` (selain itu). Nilai lain, termasuk `none` dan `apikey`, menghentikan program |
| Satu cara masuk per proses, dan API key yang boleh semua (K12) | `API_KEY`, bila diisi, diterima di samping cara masuk itu. Ia hanya untuk sistem luar, dan haknya hanya dari `RBAC_FILE`; tanpa file itu jawabannya 403 |

**[coba]** Di satu proses, `/tmf-api/stock/v4/productStock/x` menjawab dengan `@type: Error` dan `/tmf-api/siteInspection/v1/region/x` tanpa itu. Ketiga golden yang ada tetap lulus.

Hak orang atas component TMF (K11) ditambahkan 4.T6. Sebelum itu component TMF hanya bisa dipanggil sebagai sistem luar, dan begitulah uji tahap 1 memanggilnya.

### 3.6 Memilih sebagian resource

1. Dokumen spec **dipangkas** sebelum dibaca: yang tersisa hanya alamat resource yang dipilih, kejadiannya, dan bagian yang masih terjangkau dari sana. Hasil pangkasan yang sama dipakai untuk model data, `openapi.yaml`, dan CTK, jadi ketiganya selalu cocok. `buildIR.mjs` dan `entityPlan.mjs` tidak berubah.
2. **Nama tabel dan kelas dihitung dari API lengkap**, ditambah semua baris rujukan yang mungkin ada, lalu diambil yang terpakai. Menambah resource tidak pernah mengganti nama tabel yang sudah ada (memperbaiki K5).
3. Relasi ke resource yang **tidak dipilih** disimpan sebagai baris rujukan `{ id, href, name, @referredType }`. Bentuk JSON-nya tetap. Contoh: `productOffering.productSpecification` masuk ke tabel `catalog_product_specification_ref`.
4. Bila resource itu **dipilih belakangan**, relasinya tetap berupa rujukan, karena baris lama tidak punya pasangan di tabel baru. Pilihannya dicatat di manifest (`external`), dan rujukan baru diperiksa dengan cara 3.7.
5. **Melepas** resource ditolak selama ia masih dirujuk lewat foreign key atau dipakai file `behavior`, dengan nama relasi atau aksinya.
6. CTK hanya menguji resource yang dipilih, dan README menyebutkan bahwa sebagian resource bukan kelulusan konformansi penuh.

**[coba]** Pada TMF620, 632, 678, dan 687: OpenAPI pangkasan sah menurut `swagger-parser`, dan TMF620 menyusut dari 78 ke 57 tabel.

### 3.7 Relasi ke record milik component lain

Service yang menyimpan memeriksa `references` sebelum transaksi database dimulai, dengan bertanya kepada pemiliknya: `GET <alamat pemilik>?id=a,b,c&fields=id`, sampai 30 id per permintaan (batas `FILTER_MAX_CONDITIONS`). Pemilik tanpa operasi daftar dibaca satu per satu. Bila pemiliknya di proses yang sama, permintaan itu langsung masuk ke router-nya tanpa jaringan. Bila di proses lain, lewat HTTP. Kliennya sama, dan setiap permintaan membawa bukti atas nama pemanggilnya, jadi hak akses, batas data, dan jawabannya sama. **[coba]** Ini berjalan dari dalam permintaan lain di proses yang sama.

- **Orang dan orchestrator:** di proses yang sama, bukti dari permintaan aslinya diteruskan. Ke proses lain, buktinya ditandatangani `ENTRY_SECRET` (C2; paketnya dari 4.T5). Sebelum paket itu ada, bukti asli juga diteruskan ke proses lain, dan itu cukup untuk uji tahap 1.
- **Sistem luar:** `API_KEY`-nya diteruskan. Semua proses memakai `.env` yang sama, jadi semuanya mengenalnya.

| Keadaan | Perilaku, sama di kedua bentuk |
|---|---|
| Record ada dan boleh dilihat pemanggil | Disimpan |
| Tidak ada, sudah dihapus, atau tidak boleh dilihat pemanggil | 422, kode `reference`, di atribut itu. Sama dengan rujukan di dalam satu API (K13) |
| Pemilik mati, sibuk, atau tidak menjawab dalam 3 detik (dua percobaan) | 503 dengan `Retry-After`, `problem: component-down`, dan `component: party`, supaya portal bisa menyebut bagian yang mati (R1.5). Tidak ada yang disimpan, jadi aman diulang |
| Mengubah record tanpa mengganti rujukannya | Rujukan lama tidak diperiksa ulang, jadi tetap bisa disimpan walau pemiliknya mati atau recordnya sudah dihapus |
| Record yang dirujuk dihapus kemudian | Tidak dicegah. Rujukan tetap ada dengan nama terakhirnya. Alur bisa menanggapi kejadian `…deleted` |
| Permintaan yang sama diulang dengan `Idempotency-Key` | Mendapat jawaban pertama, walau rujukannya sudah dihapus sejak itu |

Pemeriksaan berjalan sebagai penjaga di depan rute component, sesudah pemeriksaan identitas, untuk `POST` dan `PATCH` termasuk alamat aksi. Ia dilewati bila pemanggil tidak punya hak (rutenya sendiri yang menolak), untuk pembatalan aksi (`…/undo`), untuk data contoh, dan pada `MISSING_REFERENCES=omit` untuk CTK. Karena berupa penjaga, template resource milik tahap 2 tidak tersentuh.

| Pilihan yang ditolak | Alasan |
|---|---|
| Membaca tabel component lain langsung | Hanya berhasil selama satu database, dan melewati hak akses |
| Menyimpan dulu, memeriksa kemudian | Record yang salah sudah terlanjur menjalankan alur |
| Memeriksa di dalam transaksi | Panggilan ke proses yang sama butuh koneksi kedua. Bila semua koneksi sedang memegang transaksi, semuanya saling menunggu |

### 3.8 Perintah

`<app>` = nama folder di `specs/solutions/`, atau alamat file.

| Perintah | Yang dilakukan |
|---|---|
| `tmfgen solution check <app>` | Memeriksa bentuk dan arti. Tidak butuh Go, tidak menulis apa pun |
| `tmfgen solution plan <app> [--json]` | Menunjukkan yang akan dibuat, dihapus, dan dipindah, tabel dan migrasinya, port, dan keputusan yang dibutuhkan |
| `tmfgen solution generate <app> [--force]` | `check`, lalu `plan`, lalu menulis. Bila ada satu saja file yang bentrok, **tidak ada** yang ditulis |
| `tmfgen solution run <app> [--split <id,…>] [--broker none] [--seed] [--create-database]` | Mengompilasi bila perlu, menjalankan migrasi, lalu semua proses sampai Ctrl+C. Yang memuat orchestrator dan component login lebih dulu, pintu masuk paling akhir |
| `tmfgen solution stop <app>` | Menghentikan yang dijalankan `run`, dari terminal lain |

Kode keluar mengikuti yang ada (`be-go/internal/cli/cli.go:27-35`): 2 YAML salah, 3 spec tidak bisa dibaca, 7 file bentrok, 9 butuh keputusan. Contoh pesan, dari purwarupa yang sudah berjalan:

```
solution.yaml:23  tmf620/5.0.0 tidak punya resource "productOfering"
    Perbaikan: mungkin maksudnya productOffering
solution.yaml:50  order.productOrder.relatedParty: relatedParty adalah daftar, bukan rujukan
    Perbaikan: rujukannya di dalam barisnya: relatedParty.partyOrPartyRole
```

Nomor baris diambil dari `js-yaml` yang sudah terpasang (opsi `listener`), jadi tidak ada pustaka baru. Purwarupa menerima 6 bentuk yang benar dan menolak 25 dari 25 file yang sengaja dirusak, semuanya dengan nomor baris. Kesalahan turunan tidak diulang: bila sebuah resource salah eja, rujukan ke resource itu tidak ikut dilaporkan.

Yang diperiksa selain skema: `id` kembar atau kata cadangan (`be-go/internal/naming/naming.go:103-111`), sumber dan versinya ada, resource ada, `unique` menunjuk atribut teks, alamat API tidak kembar (TMF640 dan TMF924 memakai alamat yang sama), jalur dan tujuan `references`, tiap component tepat di satu service, broker cocok dengan bentuknya, `identity.provider` punya login, nama component, resource, dan aksi di `identity.grants` ada dan memang bisa dilakukan (TMF678 tidak punya operasi buat untuk `customerBill`), file yang disebut ada, port tidak bertabrakan dengan solution lain, dan perbandingan dengan hasil terakhir (3.10).

### 3.9 Letak hasil dan penerapan

```
specs/solutions/penjualan/            ditulis pengguna: solution.yaml, behaviors/, flows/, *.domain.yaml
results/solutions/penjualan/
  solution.lock.json                  hasil terakhir: component, port, letak data, sidik file
  .env.example                        hanya yang harus diisi, tanpa rahasia
  backend/                            modul Go; susunannya sama dengan service sekarang
    internal/<id>/  migrations/<id>/  api/<id>/  internal/platform/  internal/app/
  portal/                             tahap 4
  deploy/
    Dockerfile  compose.yaml          satu image: program dan portal/dist
    local/<service>.env  docker/<service>.env     port, COMPONENTS, PEERS, AUTH_MODE; tanpa rahasia
    k8s/<service>.yaml  k8s/migrate.yaml
  .run/                               log dan program saat dijalankan; tidak masuk git
```

- **Port:** satu service hanya memakai `port`: pintu masuk, portal, dan component satu proses (C1). Bila ada beberapa service, `port` milik pintu masuk dan service memakai yang berikutnya menurut urutan. `/metrics` selalu di port tersendiri, karena `port` terbuka untuk umum (`app.go.tmpl:488-490`). Port yang sudah dibagikan disimpan di lock, jadi menambah component tidak menggeser yang lain. Rentang 4930 sampai 5029 ditolak Windows di komputer ini, jadi `check` melewatinya.
- **Database:** satu, bernama `penjualan`. Dengan `database: per-service`, namanya `penjualan_gudang` dan seterusnya, diturunkan dari alamat yang sama di `.env`, jadi pengguna tetap mengisi satu alamat. Folder file selalu satu per database (K10).
- **`.env`** untuk seluruh solution. Selalu dipakai: `DATABASE_URL` dan `ENTRY_SECRET`, tanda tangan antar-service; bila kosong, `run` membuatnya sendiri untuk pengembangan. Boleh kosong: `API_KEY` dan `RBAC_FILE` untuk sistem luar, `JWT_*` untuk SSO, `WEBHOOK_SECRET`, dan `RABBITMQ_URL`. Pakai satu virtual host RabbitMQ per solution, supaya exchange `stock.events` milik dua solution tidak bercampur.
- **Docker dan Kubernetes:** satu `Deployment` dan `Service` per proses, memakai image yang sama dengan `COMPONENTS` berbeda. Pintu masuk menjadi proses sendiri hanya bila ada beberapa service, dan ia tidak memakai database. Migrasi satu `Job` per database, yang juga menjalankan `flows queues` milik tahap 3. Pengaturan keamanannya disalin dari `tpl/service/k8s-deployment.yaml.tmpl`.
- File di `deploy/` mengikuti aturan kepemilikan yang sama dengan kode: yang diubah tangan dilaporkan dan tidak ditimpa.

### 3.10 Perubahan di kemudian hari

Dasarnya: **data milik component, bukan milik service.** Nama tabel dan riwayat migrasi tidak menyebut service. `solution.lock.json` menyimpan, per component: sumber dan sidiknya, alamat API, resource, `external`, awalan tabel, service, dan database; per service: port; dan sidik file di `deploy/`. Perbandingan di bawah memakai catatan itu.

| Perubahan | Yang terjadi |
|---|---|
| Mengganti bentuk, atau memindahkan component ke service lain | Hanya `deploy/` berubah. Dengan database bersama tidak ada data yang dipindah. Dengan `per-service`, `plan` berhenti (kode 9) dan memberi perintah penyalinannya (T12) |
| Menambah component | Tabel baru; yang lain tidak tersentuh |
| Menghapus component | Ditolak selama masih disebut `references`, alur, atau `identity`, dengan nomor barisnya. Sesudah itu kodenya dihapus, dan file milik pengguna pindah ke `backend/_parked/<id>/`, yang diabaikan Go. Tabel dan `migrations/<id>` tetap. Bila ditambahkan lagi, semuanya kembali |
| Mengganti `id` | Ditolak bila `id` lama hilang dan sumbernya sama: "yang dibaca orang adalah `title`". Yang benar-benar menginginkannya menghapus lalu menambah |
| Menaikkan versi spec | Migrasi baru ditulis. Langkah yang bisa menghilangkan data ditulis sebagai `MANUAL`, dan `run` menolak berjalan selama tulisan itu masih ada, dengan nama file dan barisnya. `plan` menyebutkan alamat API yang berubah |
| Relasi berganti tujuan | Dicatat di manifest dan masuk migrasi sebagai langkah `MANUAL` (memperbaiki K7) |
| Menghasilkan ulang | `hooks.go`, `seed_local.go`, dan migrasi tidak ditimpa. File hasil generate yang diubah tangan dilaporkan, dan tidak ada yang ditulis sampai diputuskan |

### 3.11 Aplikasi yang sudah ada

- **Data baru:** cukup `{ id: checklist, domain: ../../be/operational-checklist.domain.yaml }`. YAML-nya tidak berubah.
- **Data lama ikut:** tambah `adopt: ../../../results/be-go/operational-checklist-service`. `id` harus sama dengan nama paket yang lama (`checklist`, `tmf620`, `jahra`), karena hak akses dan riwayat migrasinya memakai nama itu; `check` menyebutkan nama yang benar. Pada `generate` pertama, `migrations/<id>`, `hooks.go`, `seed_local.go`, dan catatan skema disalin ke solution. Tabelnya tetap tanpa awalan, dan nama exchange-nya tetap. Atribut `unique` dibaca dari catatan lama; `check` menyebutkannya bila belum ada di YAML. Service lama tidak diubah.
- Saat pengembangan, portal katalog yang sekarang memanggil dengan API key (`results/fe-neudela/product-catalog-portal/vite.config.ts:62`). Di solution ia tetap jalan sebagai sistem luar: `API_KEY` yang sama, dan `RBAC_FILE` yang memberinya hak.
- `.env` solution menunjuk ke database lama. Dua aplikasi dengan dua database berbeda butuh `database: per-service`, atau salah satunya disalin dulu.
- Checklist dan JAHRA sama-sama punya login, jadi belum bisa di satu solution (3.3).

**[coba]** Katalog produk: database dibuat service lama, lalu dibuka program gabungan TMF620 dan TMF632. Migrasi lama dianggap selesai (versi 2 dari 2), hanya tabel `party_*` yang dibuat, dan data lamanya tetap ada.

### 3.12 Menjalankan di komputer dengan sisa memori 2 GB

| | Satu service | Tujuh service dan pintu masuk |
|---|---|---|
| Proses Go, 60 MB masing-masing (K16) | 1 proses, 60 MB | 8 proses, 480 MB |
| Koneksi PostgreSQL, 6 MB masing-masing | 18 MB | 84 MB |
| Perkiraan jumlah, tanpa RabbitMQ | sekitar 80 MB | sekitar 0,6 GB |

- Kompilasi satu kali untuk semua service, dengan `-p=2` dan `GOMEMLIMIT=700MiB`, **sebelum** proses dijalankan. Enam component terkompilasi saat RAM bebas 1,0 GB.
- Pengaturan di `deploy/local/`: `DB_MAX_OPEN=5`, `DB_MAX_IDLE=1`, `GOMEMLIMIT=96MiB`, `METRICS_ENABLED=false`.
- Portal disajikan program itu sendiri (tahap 4), jadi server Vite (213 MB) hanya perlu saat mengubah portalnya.
- `--split stock` menjalankan `stock` sendiri dan sisanya bersama, tanpa mengubah YAML: tiga proses, termasuk pintu masuk. Itu cukup untuk menguji "satu component mati".
- RabbitMQ belum terpasang di sini (F13). `--broker none` menjalankan beberapa service tanpa RabbitMQ, lewat database bersama.
- `run` memeriksa memori bebas lebih dulu (90 MB per proses ditambah 250 MB). Bila kurang, ia berhenti dan menyarankan `--split` atau bentuk satu service.
- Tidak ada proses yatim: tiap proses berhenti sendiri bila `run` berakhir, karena ia menunggu masukan standarnya tertutup. `stop` meminta `run` berhenti lewat file `.run/stop`, jadi tidak pernah mematikan proses menurut nomornya.

## 4. Kontrak

### 4.1 Yang diberikan ke tahap lain

**Model.** `solution.yaml` yang sudah diperiksa dan dilengkapi. Di Node berupa objek, dengan `ir` di tiap component. Untuk Go dan `plan --json` berupa JSON. `entry.inside` kosong (`null`) bila pintu masuk berjalan sendiri:

```json
{ "apiVersion": "oda-solution-model/v1", "name": "penjualan", "title": "Penjualan", "language": "id", "timeZone": "Asia/Jakarta", "currency": "IDR", "port": 4800, "broker": "none",
  "components": [{ "id": "catalog", "title": "Katalog", "kind": "spec", "file": "…/documents/tmf620/5.0.0", "profile": "tmf-openapi",
    "resources": ["category", "productOffering", "productOfferingPrice"], "external": ["productOffering.productSpecification"], "unique": { "productOffering": ["name"] },
    "basePath": "tmf-api/productCatalogManagement/v5", "exchange": "catalog.events", "tables": "catalog_", "behavior": null, "service": "penjualan" }],
  "references": [{ "component": "order", "resource": "productOrder", "path": "productOrderItem.productOffering", "to": [{ "component": "catalog", "resource": "productOffering", "type": "ProductOffering" }] }],
  "services": [{ "name": "penjualan", "port": 4800, "auth": "password", "database": "penjualan", "components": ["party", "catalog", "order", "stock", "bill", "people", "flow"] }],
  "entry": { "port": 4800, "inside": "penjualan" },
  "identity": { "provider": "people", "login": "people", "grants": { "manajer-penjualan": { "read": ["order", "party", "stock", "flow.run"], "do": ["order.productOrder.cancel"] } } },
  "flows": ["…"], "portal": { "layout": "…" } }
```

**Daftar yang bisa ditambah** (`shared/solution/`): `sources/` (dari mana component berasal), `checks/` (pemeriksaan file milik tahap lain), dan `steps/` (yang dihasilkan). Sebuah langkah: `{ name, after, dryRun(model, given), write(model, given), start?(model, given), processes?(model) }`. `given.capabilities` berisi `api/<id>/capabilities.json` semua component, juga saat `dryRun` (R1.1). `start` menyiapkan sesuatu sebelum proses dinyalakan, misalnya membangun `portal/dist`. `processes` menambah proses `{ name, args, port, after, database }`, dipakai bersama oleh `run` dan berkas penerapan; pintu masuk masuk lewat sini (R1.4). Tahap 2 mendaftarkan pemeriksaan `behavior`, tahap 3 pemeriksaan alur, tahap 4 langkah `portal`. Tabel alamat ke service untuk pintu masuk disusun dari `components[].basePath` dan `services[]`.

**Component di dalam program Go.** Paket `internal/<id>` memberi `Register` dan `Seed` seperti sekarang. Yang berikut boleh tidak ada. Selain `Direct`, semuanya hanya dipanggil di proses yang memuat component itu:

```go
func Run(ctx context.Context, d runtime.Deps) error                      // pekerjaan latar; semua salinan proses memanggilnya
func Command(ctx context.Context, d runtime.Deps, args []string) error   // perintah tambahan: penjualan flows …
func Direct(db *gorm.DB) broker.Publisher                                // hanya orchestrator: penerus kejadian bila broker none.
                                                                         // Dipasang di SEMUA proses, karena outbox-nya satu per database
```

**Component bawaan** berisi `tpl/builtin/<nama>/` dan didaftarkan dengan `RegisterBuiltin`. Ia menerima daftar `capabilities.json` semua component dan file alurnya; isi file alur diberi nomor urut di manifest setiap kali berubah.

**Jalan ke component lain** (`internal/platform/peer`), dipakai pemeriksa relasi dan tahap 3 untuk D7:

```go
// To memberi klien HTTP dan alamat dasar sebuah component. Bila ia ada di proses ini, permintaannya
// langsung masuk ke router; context-nya ikut. Batas waktu diambil dari context.
func (d *Directory) To(component string) (*http.Client, string, error)
// Klien itu memanggil d.Proof di setiap permintaan, untuk menaruh bukti pemanggilnya. Bawaannya meneruskan bukti
// dari permintaan yang sedang berjalan; untuk proses lain, 4.T5 menggantinya dengan entry.Sign.
// Untuk component openapi ia tidak pernah dipanggil, supaya token aplikasi tidak sampai ke sistem luar.
var ErrAway = errors.New("peer: the request was not sent")               // pasti belum sampai
var ErrUnanswered = errors.New("peer: the request was sent, no answer")  // mungkin sudah dikerjakan

// Paket refs: dari beberapa id sebuah resource, mana yang ada dan boleh dibaca pemanggil di ctx.
// Pemilik yang tidak menjawab menghasilkan 503 yang sama dengan di 3.7.
func Readable(ctx context.Context, d *peer.Directory, component, resource string, ids []string) (map[string]bool, error)
```

**Jangan memanggilnya di dalam transaksi** (3.7). Pengaturan yang baru: `COMPONENTS` (kosong = semua), `PEERS` (`stock=http://…,bill=http://…`), `RUN_WITH_PARENT`, `ENTRY_SECRET` dan `ENTRY_SECRET_PREVIOUS`, `ACCESS_CACHE`, dan `PORTAL_DIR` (letak `portal/dist`; kosong = tanpa portal). Exchange sebuah component: `<id>.events`, sama dengan contoh tahap 2.

### 4.2 Yang dibutuhkan

Hanya dua tugas yang butuh hasil tahap lain: T6 membaca daftar izin orchestrator dari 3.T1 (gelombang 0), dan T11 dikerjakan sesudah tahap 1 dan 2 digabung. Permintaan yang tertulis di plan lain diterima, dan masuk ke sini:

| Permintaan | Masuk ke |
|---|---|
| Tahap 2 nomor 1 dan 2; tahap 3: `platform/when` sebagai bagian opsional | T1, T2 |
| Tahap 2 nomor 3; R1.2 (`identity.grants`) | T6 |
| Tahap 2 nomor 4; R1.5 (`component-down`); tahap 3: dua kesalahan `peer`, `refs.Readable`, dan `Proof` yang tidak dipanggil untuk `openapi` | T4 |
| R1.1 (isi daftar kemampuan) | T2, T7 |
| R1.3 (`entry`); tahap 3: `Direct` dan perintah `flows` | T3 menyiapkan tempatnya; 4.T5, 4.T7, dan tahap 3 mengisinya (bagian 11) |
| R1.4 (pintu masuk); tahap 3: `flows queues` | T8, T9 |
| Tahap 5: `currency` | Sudah ada di skema, contoh, dan model |

## 5. Kejadian sulit

Nomor di dalam kurung menunjuk daftar di bagian 7 rencana induk.

| Kejadian | Perilaku | Cara menguji |
|---|---|---|
| Semua lancar (1) | Jawaban kedua bentuk sama setelah id dan waktu disamarkan | T11, cerita yang sama di dua bentuk |
| Satu component mati, lalu hidup (4) | Membuat pesanan yang merujuknya: 503 `component-down`, tidak tersimpan. Pesanan lama tetap bisa dibuka dan diubah. Kejadian yang sudah tercatat tetap terkirim oleh proses lain di database yang sama | T4 dengan pemilik tiruan yang mati; T11 dengan `--split` |
| RabbitMQ mati (5) | Service tetap menyala dan `/ready` tetap baik; kejadian menunggu. `run` memberi tahu bahwa RabbitMQ belum menjawab | T9; sambungan sungguhan diuji tahap 3 |
| Proses dimatikan paksa (8) | Tidak ada record setengah jadi, karena pemeriksaan selesai sebelum transaksi | T4 |
| Dua proses menjalankan migrasi bersamaan | Yang kedua menunggu; kuncinya per folder dan database | T3 |
| `COMPONENTS`, `PEERS`, atau `AUTH_MODE` salah atau kurang; `ENTRY_SECRET` kosong padahal ada service lain | Program berhenti saat mulai, dan menyebut nama atau nilai yang dikenal | T3 |
| Sistem luar memakai `API_KEY` tanpa `RBAC_FILE` | 403 di semua alamat; `run` memperingatkannya saat mulai | T3, T9 |
| `run` ditutup paksa | Semua proses berhenti sendiri | T9, dengan mematikan `run` |
| Port terpakai, `.env` belum diisi, database belum ada | Berhenti sebelum ada yang dijalankan. Untuk database: perintah pembuatannya, atau `--create-database` | T9 |
| `generate` terputus di tengah | Tiap file utuh (`write.go:225-248`), dan perintah yang sama melanjutkan tanpa bentrok | T2 |
| Alamat folder berisi spasi, file ber-CRLF | Berjalan biasa | T6, T9 |
| Spec rusak (TMF685) | Kode 3, dengan baris `spec:` di solution dan sebabnya | T6 |
| Service lama dan solution memakai database yang sama bersamaan | Aman untuk outbox dan pembersihan (K10), tetapi `run` memperingatkan bila port service lama masih menjawab | T10 |

## 6. Tugas

Semua uji Go memakai `GOTOOLCHAIN=local GOFLAGS=-p=2`. Tiap tugas berakhir dengan `make verify`, `make same-output`, dan uji tugas itu dalam keadaan lulus, lalu bisa di-commit. Fungsi di kode hasil generate tetap di bawah batas kerumitan 15 (`be-go/internal/emit/complexity_test.go`).

**Menyiapkan worktree.** `git -c core.autocrlf=false worktree add …`, supaya filenya ber-LF (sudah dicoba). Tanpa itu gate byte demi byte gagal. Lalu `npm ci` di `generators/` (24 MB), dan `TMFGEN_DOCUMENTS` ke folder `documents` di checkout utama. Jangan memakai junction, karena menghapus worktree bisa ikut menghapus isinya. Uji database membaca `SOLUTION_TEST_DATABASE_URL`, yang nama databasenya harus berakhiran `_test`.

Gelombangnya mengikuti bagian 8 rencana induk; bila [06-eksekusi.md](06-eksekusi.md) menulis urutan lain, urutan itu yang berlaku. Di gelombang 1 tahap 1 hanya punya satu jalur, karena jalur lain dipakai tahap 2. Kolom terakhir tabel kedua berguna bila ada jalur kosong.

| Gelombang | Tugas, menurut urutan | Sesudahnya |
|---|---|---|
| 0 | T0, T1 | Ada bukti aplikasi lama tidak berubah |
| 1, jalur A | T2, T5, T6, T7, T3, T4, T9, T8, T10 | Sejak T7 satu perintah menghasilkan aplikasi; sejak T9 satu perintah menjalankannya |
| 1, sesudah kedua jalur digabung | T11, bersama 2.T12 | Kedua contoh berjalan sebagai satu dan beberapa service |
| Boleh ditunda | T12 | |

| Tugas | Isi | Menunggu | Bisa bersamaan dengan |
|---|---|---|---|
| T0 | Pembanding D10 | - | - |
| T1 | Nama component, awalan, dan titik sambung | T0 | - |
| T2 | Menghasilkan satu solution (Go) | T1 | T5, T6 |
| T3 | Proses yang memuat sebagian component | T2 | T5, T6, T7 |
| T4 | Relasi antar-component | T3 | T7 |
| T5 | Memilih resource | T1 | T2, T3, T6 |
| T6 | Membaca dan memeriksa YAML | T0, 3.T1 | T2 sampai T5 |
| T7 | `check`, `plan`, `generate` | T2, T5, T6 | T3, T4 |
| T8, T9, T10 | Berkas penerapan; `run` dan `stop`; `adopt` | T3, T7 | satu sama lain |
| T11 | Dua contoh, dua bentuk | tahap 1 dan 2 digabung | - |
| T12 | Menyalin data antar-database | T11 | - |

**T0. Pembanding D10.** File: `be-go/scripts/same-output.{sh,base}`, target `same-output` di `be-go/Makefile`, `shared/paths.mjs` (`DOCUMENTS` boleh diganti `TMFGEN_DOCUMENTS`). Isi: mengambil `generators/` dari commit dasar dengan `git archive` (`node_modules` disalin dari pohon kerja), mengompilasi kedua generator, lalu menghasilkan delapan masukan dengan keduanya (TMF620, 622, 632, 687, 736; domain `procurement`, `inspection`, dan checklist). `diff -r` harus kosong, termasuk manifestnya. Commit dasar hanya dinaikkan oleh perubahan template yang disengaja. Uji: lulus pada pohon yang tidak berubah; gagal bila satu spasi ditambahkan ke sebuah template.

**T1. Nama component, awalan, dan titik sambung.**
- File: `be-go/internal/ir/types.go` (`Meta.Component`, `Document.Solution { Language, Currency, References }`, `Document.OpenAPI`), `internal/plan/plan.go`, `internal/emit/{names,emit}.go`, `internal/cli/cli.go`, `internal/config/`, `tpl/platform/apperr/apperr.go.tmpl`.
- Isi: `ComponentPackage` memakai `Meta.Component` bila ada, sehingga paket Go, hak akses, dan outbox ikut (`model.go:248`). Awalan, pemendekan 63 huruf, exchange, dan alamat diganti sebelum `gen.Build`. Bagian opsional (`plan.go:62,117,168`, `emit.go:69`) menjadi satu daftar `plan.Parts { nama, paket platform, folder migrasi, file per component }`, dan perintah tambahan satu daftar, sehingga tahap 2 dan 3 menambah baris, bukan cabang. Konfigurasi mengenal kunci `names`.
- Uji: spec TMF736 dari `internal/ir/testdata` dihasilkan dua kali dengan dua `id` di satu folder, tanpa tabrakan dan bisa dikompilasi. Bentuk kesalahan diuji per awalan alamat, termasuk alamat yang tidak dikenal.

**T2. Menghasilkan satu solution (Go).**
- File: `internal/emit/{solution,parked,builtin,schema}.go`, `internal/plan/solution.go`, `internal/cli/solution.go`, `internal/write/write.go`, `tpl/service/{components,migrations}.go.tmpl`, `tpl/builtin/echo/` (hanya untuk uji).
- Isi: `tmfoda solution --model <json> --out <dir> [--dry-run --json] [--force]` menulis semua component dalam satu kali jalan, sesudah percobaan kering. Hasil `--dry-run --json` memuat file, bentrok, migrasi, dan isi `capabilities.json` tiap component (R1.1). Manifest menyimpan `profile`, `external`, tujuan relasi, nomor urut alur, dan yang diparkir, hanya untuk solution. Ada daftar pemeriksaan sebelum menulis (untuk pembanding kemampuan tahap 2). `schema.go` mengenal tujuan relasi dan indeks atas letak di JSON.
- Uji: golden `solution.sha256` (TMF736 dua kali, `procurement`, `inspection`, `echo`); dijalankan dua kali tidak mengubah apa pun; melepas lalu menambah lagi mengembalikan semuanya, dan `go vet` lulus di setiap keadaan; satu file yang diubah tangan membuat tidak ada yang tertulis; relasi yang berganti tujuan muncul sebagai `MANUAL`.

**T3. Proses yang memuat sebagian component.**
- File: `tpl/service/app.go.tmpl` (baris 52, 64-79, 104-138, 201-222, 239-283, 297, 380-385, 488-494; semuanya di dalam `{{if .Solution}}`), `tpl/platform/{config,runtime}/`, `be-go/scripts/solution.sh` (uji di database).
- Isi: `COMPONENTS`, migrasi hanya untuk component yang dimuat, `Run` dan `Command` per component, `Direct` di semua proses bila broker `none`, `RUN_WITH_PARENT`, dan perintah `database create` dan `ready` (untuk pemeriksaan di compose, karena image-nya tanpa shell). `AUTH_MODE` hanya `password`, `jwt`, atau `entry`, dan `API_KEY` diterima di sampingnya (3.5). Sampai 4.T5 ada, `entry` hanya mengenal `API_KEY`. `/metrics` tidak pernah didaftarkan di `port`.
- Hak sistem luar: bila `RBAC_FILE` kosong, pakai `auth.OwnPermissions()`, jangan `LoadRBAC("")`, karena yang kedua membolehkan semuanya (K12). Bila solution punya component login, dari file itu hanya peran `api-key` yang berlaku, supaya hak orang tetap hanya dari matriks. `tpl/platform/auth` tidak diubah, karena disalin ke setiap aplikasi (K14).
- Tempat untuk pintu masuk: pemeriksa identitas disusun di satu fungsi yang hasilnya bisa dibungkus, pengaturannya sudah dibaca (4.1), dan `config.Load` menerima nama perintah. Sekarang setiap perintah meminta `DATABASE_URL` (`config.go.tmpl:204`), padahal `entry` tidak memakainya.
- Uji (database): `migrate up` dari dua proses bersamaan; `AUTH_MODE` kosong, `none`, `apikey`, atau `password` tanpa component login menghentikan program; `API_KEY` tanpa `RBAC_FILE` mendapat 403, dengan file itu hanya mendapat yang tertulis; peran di file itu yang namanya sama dengan peran orang tidak menambah hak orang itu; nama component yang tidak dikenal menghentikan program; pekerjaan `leftover` hanya berjalan di proses yang memuatnya.

**T4. Relasi antar-component.** File: `tpl/platform/{peer,refs}/` (terdaftar di `plan.Parts`; tanpa itu D10 dilanggar, K14), `tpl/service/references.go.tmpl`, `tpl/platform/apperr/apperr.go.tmpl` (atribut `component` di jawaban, hanya di solution; R1.5, bentuknya di [access.example.json](kontrak/access.example.json)). Isi: seluruh tabel di 3.7, `Proof` dengan bawaannya, dan `refs.Readable`. Karena yang terakhir dipakai tahap 3 untuk record apa pun, daftar alamat koleksinya memuat semua resource, bukan hanya yang ada di `references`. Untuk `PATCH`, id yang sudah ada dibaca dulu dari recordnya sendiri. Sebelum menolak, penjaga melihat apakah `Idempotency-Key` itu sudah pernah berhasil. Uji: tiap baris tabel itu dijalankan dua kali, dengan pemilik di router yang sama dan di balik `httptest`, dan jawabannya dibandingkan. Ditambah 30 dan 31 id, id yang mengandung koma, `relatedParty[role=Customer]`, dua kemungkinan pemilik (`@referredType`), 20 permintaan bersamaan dengan `DB_MAX_OPEN=2`, dan `Readable` dengan id yang ada, yang tidak ada, dan yang tidak boleh dibaca.

**T5. Memilih resource.** File: `shared/solution/subset.mjs`, `be-go/internal/bridge/{bridge.go,export-plan.mjs}` (`--resources`, `--external`). Isi: 3.6. Tanpa opsi baru, keluaran bridge tidak berubah. Uji: `shared/solution/tools/subset-check.mjs` memilih tiap resource sendirian di semua spec: tidak ada nama tabel yang berubah, OpenAPI sah, CTK hanya berisi yang dipilih. Tanpa `documents/`, uji ini dilewati dan disebutkan.

**T6. Membaca dan memeriksa YAML.** File: `shared/solution/{load,lines,check,names,model,lock}.mjs`, `shared/solution/sources/{spec,domain,builtin,openapi}.mjs`, `shared/solution/solution.schema.json` (dari `kontrak/`), `shared/solution/fixtures/`. Isi: `solution.yaml` menjadi model, atau daftar kesalahan dan peringatan `{ baris, apa, perbaikan }`. Untuk `identity.grants`, resource dan operasinya diambil dari spec atau YAML domain, aksinya dari file `behavior` atau `actions`, dan milik orchestrator dari `shared/flow/access.json` (3.T1). Sumber yang dikenal tetapi belum bisa dihasilkan (`orchestrator` sebelum tahap 3, `openapi`) hanya diperingatkan `check`, dan menghentikan `generate`. Id peran yang tidak ada di `examples` component login hanya diperingatkan, karena perannya bisa sudah ada di database. Uji: `tools/check-test.mjs` membandingkan pesan untuk sedikitnya 35 file yang salah, termasuk 25 yang sudah dicoba; contoh di `kontrak/` lolos; daftar kata cadangan sama dengan `naming.go`; tidak ada kata aplikasi contoh di kode generator (aturan mesin 1).

**T7. `check`, `plan`, `generate`.** File: `shared/solution/{cli,generate}.mjs`, `shared/solution/steps/{backend,portal}.mjs`, satu baris di `shared/cli.mjs`, `targets.solution` di `generators/tmfgen.config.json`. Isi: `tmfoda` dikompilasi ke `generators/.cache/tmfoda/<sidik sumber>/` bila belum ada. Isi `capabilities.json` diteruskan ke langkah berikutnya, juga saat percobaan kering, dan nama aksi di `identity.grants` dicocokkan sekali lagi dengannya (keduanya kosong sampai 2.T7 digabung). Langkah `portal` memberi tahu bila tahap 4 belum ada. Uji: `tools/solution-golden.mjs`: dua kali hasil sama, dan `backend/` untuk `single`, `per-component`, dan `custom` sama persis; hanya `deploy/` dan lock yang berbeda. Masuk ke `check-all.mjs`.

**T8. Berkas penerapan.** File: `shared/solution/steps/deploy.mjs`, `shared/solution/templates/`. Isi: 3.9. Prosesnya dari daftar yang sama dengan `run`, jadi pintu masuk ikut tanpa mengubah tugas ini. `AUTH_MODE` tiap proses: `password` bila memuat component login, atau `jwt` bila orang masuk lewat SSO; selain itu `entry`. Tanpa component login dan dengan SSO: `jwt` di semua proses. `portal/dist` dibangun di tahap Node pada Dockerfile bila ada portalnya. Uji statis: setiap nama pengaturan dikenal `config.go.tmpl`; tidak ada nilai rahasia; satu service hanya membuka satu port; port, `COMPONENTS`, dan `PEERS` cocok dengan model; tiap component ada di tepat satu service; `METRICS_PORT` selalu berbeda dari `port`.

**T9. `run` dan `stop`.** File: `shared/solution/{run,env,processes}.mjs`. `env.mjs` membaca `.env` seperti `neudela-go-live.mjs:57-69` dan menyamarkan rahasia di semua keluaran. Proses dinyalakan menurut `after`: orchestrator dan component login dulu, pintu masuk sesudahnya. `ENTRY_SECRET` yang kosong dibuat acak untuk satu kali jalan. Uji (database `_test`): satu service mendengar hanya di `port`; dua service hidup di port berikutnya; `stop` dari terminal lain; `run` dimatikan paksa lalu tidak ada proses tersisa; port terpakai; memori kurang (nilainya ditiru).

**T10. `adopt`.** File: `internal/emit/adopt.go`, `shared/solution/checks/adopt.mjs`. Uji: katalog produk dan checklist, dengan database yang dibuat service lamanya. Tidak ada migrasi baru untuk component itu, jumlah barisnya sama, dan kedua portal lama tetap berjalan terhadap program baru: checklist dengan kata sandi, katalog dengan API key.

**T11. Dua contoh, dua bentuk.** File: `specs/solutions/{penjualan,pengadaan}/solution.yaml`, `shared/solution/tools/solution-live.mjs`, `shared/solution/golden/`. Hasil generate contoh tidak di-commit, hanya sidiknya. Baris `flow`, `orchestration`, `portal`, `people`, dan `identity` di contoh penjualan ditambahkan tahap 3 dan 4, saat bagiannya ada. Isi: satu cerita per contoh, dipanggil sebagai sistem luar, dijalankan di kedua bentuk dari commit yang sama: membuat pelanggan, barang, dan pesanan; rujukan yang salah; pemilik mati lalu hidup; menghapus pelanggan; menghasilkan ulang dengan data yang sudah ada. Uji: jawaban, isi tabel, dan kejadian di outbox kedua bentuk sama setelah id dan waktu disamarkan.

**T12. Menyalin data antar-database** (boleh ditunda; hanya untuk `database: per-service`). File: `shared/solution/move.mjs`, perintah `tmfgen solution move <app> <id>`. Isi: tabel component, riwayat migrasinya, dan barisnya di tabel platform disalin ke database baru. Sumbernya tidak dihapus. Ditolak selama service berjalan atau outbox component itu belum kosong. Uji: jumlah baris per tabel sama, dan nomor otomatis berlanjut.

## 7. Pengujian

```bash
cd generators/be-go && make verify && make same-output                    # tanpa database
node generators/shared/tools/check-all.mjs                                # ditambah gate solution
SOLUTION_TEST_DATABASE_URL=… bash generators/be-go/scripts/solution.sh    # T3, T4
SOLUTION_TEST_DATABASE_URL=… node generators/shared/solution/tools/solution-live.mjs penjualan
```

**D10 dibuktikan tiga gate:** `same-output` (delapan masukan nyata, byte demi byte, terhadap commit dasar), golden Go yang ada (`be-go/internal/emit/golden_test.go:31-35`), dan golden portal di `check-all.mjs`. Yang pertama perlu karena `results/be-go` sekarang bukan pembanding yang sah (K15).

**Gate baru di `check-all.mjs`:** pemeriksaan YAML, golden solution, pilihan resource (dilewati tanpa `documents/`), dan kata aplikasi contoh. Bila sebuah gate lebih dari satu menit, `check-all` menjalankan sebagian kecilnya dan sisanya punya perintah sendiri.

**Belum bisa diuji di komputer ini:** membuat dan menjalankan image, Kubernetes, RabbitMQ sungguhan, dan beberapa komputer. Untuk itu yang diuji hanya isi berkasnya.

## 8. Cara menambah kemampuan

Contoh nyata: component bawaan `notifier`, yang mengirim surel saat persetujuan mendekati batasnya.

1. Tulis `tpl/builtin/notifier/` dan daftarkan dengan `RegisterBuiltin("notifier", …)`. Paketnya memberi `Register`, `Seed`, dan `Run` (4.1).
2. Tambahkan namanya di `shared/solution/sources/builtin.mjs`, beserta pengaturan yang dibutuhkannya. Skema tidak berubah, karena `builtin` menerima nama apa pun yang terdaftar.
3. Tambahkan satu file contoh yang benar dan satu yang salah di `shared/solution/fixtures/`.

Sesudah itu `{ id: mail, builtin: notifier }` berlaku di solution mana pun, dan ikut `topology`, awalan tabel, `run`, dan berkas penerapan tanpa perubahan lain. Sumber component yang sama sekali baru butuh satu kunci di skema dan satu file di `sources/`.

## 9. Di luar lingkup

- Isi aksi dan alur, login, hak akses lintas component, dan tampilan (tahap 2 sampai 5).
- Mencegah penghapusan record yang masih dirujuk component lain, dan memperbarui nama di rujukan lama.
- Dua component dengan login di satu solution.
- Mengganti `id` component yang sudah punya data, dan memindahkan data tanpa berhenti.
- Backend NestJS, Kafka, dan operator Kubernetes.

## 10. Risiko dan pertanyaan untuk pemilik

| Risiko | Penanganan |
|---|---|
| `app.go.tmpl` menampung dua mode dan menjadi sulit dibaca | Cabangnya hanya di baris yang disebut T3. Bila lebih dari 15 cabang, bagian solution dipindah ke file sendiri |
| Template baru dari tahap lain menulis nama tabel tanpa awalan | Golden solution memuat dua component yang tabelnya sama, sehingga kesalahan itu gagal di uji database |
| Lebih dari 100 koneksi PostgreSQL saat banyak service | `plan` menghitung `DB_MAX_OPEN` kali jumlah proses, dan memperingatkan di atas 80 |
| Pekerjaan sesi lain belum di-commit | T0 dimulai sesudahnya, supaya commit dasarnya benar |

1. **Satu database untuk semua service, atau satu per service?** (Q2 di rencana induk) Saran: satu. Mengganti bentuk tidak memindahkan data, dan tiap service tetap hanya menyentuh tabel component-nya. Bisa dipisah nanti dengan satu kunci (`database: per-service`) dan T12.
2. **Bila pemilik data sedang mati, apakah pesanan baru yang merujuknya ditolak?** (Q6) Saran: ya, dengan pesan "coba lagi". Menyimpannya dulu berarti kadang ada pesanan untuk pelanggan yang ternyata tidak ada.
3. **Bila pelanggan dihapus padahal masih dirujuk pesanan?** (Q7) Saran: biarkan, dan pesanannya tetap menyebut nama terakhirnya. Ini sama dengan perilaku sekarang di dalam satu component.

## 11. Permintaan ke tahap lain

**Penyesuaian C1 sampai C4.** Menurut kode, tiga hal tidak bisa diterapkan apa adanya. Penggantinya sudah diterima tahap 4 dan tertulis di plannya:

1. **R1.3: tahap 1 memasang `entry.Verifier`.** Paketnya baru ada di gelombang 2 (4.T5), dan kode yang mengimpornya tidak bisa dikompilasi di gelombang 1. Gantinya: T3 menyiapkan tempatnya. 4.T5 memasang pemeriksa identitas dan mengisi `Proof`; 4.T7 memasang perintah `entry` dan mendaftarkan prosesnya lewat `processes` (4.1). Bila paketnya lebih dulu ada, seperti 6.1 di [06-eksekusi.md](06-eksekusi.md), T3 dan T4 sendiri yang memasangnya. Jadi yang selesai belakangan yang menyambungkan.
2. **C1 dan C2 di pintu masuk.** Pada satu service semua permintaan lewat pintu masuk. Karena itu ia meneruskan `X-API-Key`, serta `/live`, `/ready`, `/health`, dan `/api/docs/…`.
3. **C2 untuk orang.** Proses yang memuat component login mengenali orang dari cookie, yang tidak dikenal proses lain. Karena itu `entry.Sign` menandatangani siapa pun yang ada di context, bukan hanya orchestrator.

**Sesi induk:** menambah perintah baru ke `AGENTS.md` butuh izin pemilik. Permintaan terakhir tahap 3 (`refs.Readable`, daftar izin orchestrator, dan `Proof` untuk `openapi`) sudah masuk ke 4.1, T4, dan T6. Untuk tahap 2 sampai 5 tidak ada permintaan yang tersisa.

## 12. Perubahan saat eksekusi

- **T4 (30 Desember).** `platform/refs` (bagian khusus solution, D10 terjaga): penjaga di depan rute setiap component, `Asker` yang bertanya kepada pemilik lewat `peers` (router sendiri, atau HTTP yang ditandatangani `entry.Sign` atas nama pemanggil), dan `Readable`. Tabelnya ditulis generator ke `internal/app/references.go` dari `references` di `solution.yaml`. Atribut `component` ada di jawaban kesalahan, hanya di solution. Uji: `refs_test.go` menjalankan setiap baris tabel 3.7 dalam kedua bentuk dan membandingkan jawabannya, ditambah 30 dan 31 id, id berkoma, `relatedParty[role=Customer]`, `@referredType`, pemilik yang mati atau sibuk, `PATCH`, `Idempotency-Key`, dan `Readable`. `scripts/references.sh` membuat aplikasi tiga API (pelanggan, katalog, pesanan) dan menjalankan skenarionya di PostgreSQL dalam kedua bentuk, juga 20 pesanan serentak dengan `DB_MAX_OPEN=2`.
- **Alamat aksi ikut dijaga (31 Desember).** Tagihan bisa terbit untuk pelanggan yang sudah dihapus, karena `refs.Guard` hanya mengenali `POST /<koleksi>` dan `PATCH /<koleksi>/{id}`; alamat aksi dilewati dengan anggapan isinya bukan record. Padahal yang dikirim ke aksi terletak di tempat recordnya (`at`), jadi aturan yang sama berlaku tanpa pemetaan. Sekarang `POST /<koleksi>/<aksi>` dan `POST /<koleksi>/{id}/<aksi>` diperiksa dengan hak aksinya, dan jawabannya sama dengan `POST` biasa; aksi atas record yang sudah ada hanya menanyakan yang belum disebut record itu, seperti `PATCH`. `…/undo` tidak menyebut apa pun, jadi dilewati. Kiriman ulang dikenali dari kunci di **alamat itu** saja: di jurnal menurut nama aksinya (`effect.Known`), dan di `idempotency_key` menurut scope-nya (di sana hanya `POST` biasa dan langkah isian form yang menyimpan kunci), supaya kunci yang pernah dipakai di alamat lain tidak meloloskan. Isi yang terlalu besar tetap dijawab `413` oleh rutenya. Uji: `refs_test.go`; `scripts/references.sh` kini juga menerbitkan dan membatalkan tagihan, dalam satu proses dan terpisah; `solution-live.mjs penjualan`.
- **Restart bergilir tanpa permintaan yang hilang (31 Desember).** `TestRollingRestart` gagal 2 sampai 4 kali dari 5. Sebabnya di service: saat satu salinan mengambil beban salinan yang berhenti, `/ready` ikut menunggu koneksi database baru 1 sampai 2 detik, lalu menjawab "database down" padahal ribuan permintaan per detik terjawab, sehingga salinan yang sibuk ikut dikeluarkan dari giliran. Sekarang database yang lambat tetap dianggap ada selama ia menjawab dalam 3 detik terakhir; yang menolak langsung `503`, dan yang diam mengeluarkan salinannya dalam 5 detik pada irama `deploy/` (tiap 2 detik). Permintaan berhenti yang datang selagi database ditanya juga langsung terjawab. Ujinya sendiri menanyai salinan satu per satu, jadi yang lambat menutupi yang sedang berhenti; kini tiap salinan ditanyai sendiri, seperti load balancer. Pintu masuk yang menjadi proses sendiri tadinya berhenti seketika; kini ia juga menunggu `SHUTDOWN_DELAY`, dan `/live`-nya tetap baik selama itu. Uji: `health_test.go`, `TestNotReadyWithoutTheDatabase` (jalur ke PostgreSQL diputus, atau dibuat diam), `TestDoorStopsInTime`.
- **Yang belum dari T4:** `Readable` belum dipakai orchestrator untuk `GET /run?about=` dan `POST /run` (tahap 3).
- **Skrip uji tidak lagi menelan kegagalan.** `go vet A && go vet B` di bawah `set -e` membiarkan kegagalan lewat, dan uji unit disaring dengan `|| true`; `solution.sh`, `parts.sh`, dan `scenario.sh` sekarang berhenti di keduanya.
- **T9 (30 Desember).** `tmfgen solution run` dan `stop` di `shared/solution/{run,env,processes}.mjs`. `processes.mjs` satu-satunya daftar proses, dipakai `run` dan `deploy/`: service dari model (atau `--split`), pintu masuk (`bff`) sendiri bila ada beberapa service, dan proses dari `processes` milik langkah; orchestrator dan component login dulu, pintu masuk terakhir. Pintu masuk bernama aplikasi itu, atau `<nama>-entry` bila sebuah service sudah bernama begitu; `AUTH_MODE`-nya `jwt` bila orang masuk lewat SSO, selain itu `entry`. Sebelum menjalankan apa pun `run` berhenti bila `.env` belum diisi, ada baris `-- MANUAL:`, `RABBITMQ_URL` kosong padahal brokernya RabbitMQ, memori kurang (`TMFGEN_FREE_MEMORY_MB` meniru nilainya), atau port terpakai; database yang belum ada dikenali dari `migrate up` program itu sendiri (SQLSTATE 3D000), jadi sesudah kompilasi. Program dikompilasi ke `.run/` hanya bila sidik sumbernya berubah. `DATABASE_URL` dan pengaturan lain di shell tidak ikut; urutannya `deploy/local/`, `.env`, lalu yang milik proses itu. `stop` menulis `.run/stop`, tidak pernah menghentikan proses menurut nomornya; `state.json` disentuh tiap 2 detik. Di Windows proses anak ikut mati saat `run` dibunuh paksa; di sistem lain lewat `RUN_WITH_PARENT`. `TMFGEN_SOLUTION_RESULTS` mengganti folder hasil. Uji: `tools/solution-run-test.mjs` (67 pemeriksaan, database `_test`).
- **T8 (30 Desember).** Langkah `deploy` (`steps/deploy.mjs`, `templates/{docker,k8s,readme}.mjs`) dari daftar proses yang sama. Di samping `deploy/` ia memiliki `.env.example`, `README.md`, dan `.gitignore`. `deploy/infra/` (6.7) kini ditulis langkah ini. Rahasia compose dari `deploy/.env` (dari container, database ada di `host.docker.internal`); database per service memakai `DATABASE_URL_<DATABASE>`; hanya pintu masuk yang dibuka. Service Kubernetes memakai port prosesnya, supaya `PEERS` sama bentuknya di Docker dan Kubernetes; Secret `<nama>-env`, `<database>-database`, `<database>-migrate`. `flows queues` di Job database yang memuat orchestrator, hanya dengan RabbitMQ. Satu volume file per database (`k8s/files.yaml`). Uji: `tools/deploy-check.mjs` di `check-all` (815 pemeriksaan, empat bentuk; delapan kerusakan yang disengaja ketemu).
- **Yang belum dari T8 dan T9:** `--create-database` yang sungguh membuat database tidak diuji; image, compose, dan Kubernetes belum pernah dijalankan (tidak ada Docker); `RBAC_FILE` di Docker dan Kubernetes dipasang sendiri; `TRUSTED_PROXIES` di belakang pintu masuk hanya untuk `run`; proses yang berhenti sendiri tidak dinyalakan ulang; tahap Node di Dockerfile menunggu langkah `portal`.
- **T11 (30 Desember), contoh A.** `specs/solutions/penjualan/` lengkap: ketujuh component, alur, bff, relasi, hak awal, dan baris `portal`. `shared/solution/tools/solution-live.mjs` (ceritanya di `tools/live/penjualan.mjs`) menceritakan satu cerita dalam satu proses, dan dengan `party` dan `stock` terpisah di belakang pintu masuk: 38 jawaban, 361 tabel, dan 115 kejadian sama di kedua bentuk. Sidik hasilnya (714 file) dijaga `tools/solution-example.mjs` di `check-all`.
- **Yang ditemukan dan diperbaiki T11:** orchestrator belum tersambung ke component lain, jadi setiap langkah alur menunggu selamanya; id peran tidak ikut orang yang masuk, jadi tugasnya tidak pernah tampil (kini `roleIds` di `/access`); component yang bertanya lagi untuk orchestrator di proses lain tidak bisa menandatangani (`503`); orchestrator tidak bertanya atas nama pemanggilnya; kejadian sebelum alur pertama kali dibaca hilang (kini menunggu di outbox); pintu masuk terpisah menolak API key di `/bff/view` dan `/bff/do`; `run` gagal mengganti program yang masih dipegang Windows; checkout ber-CRLF menaikkan nomor versi alur; contoh `bff/v1` memakai `productOfferingPrice` tanpa `.this`.
- **Yang belum dari T11:** hak orang atas component lain. `identity.grants` dibaca tetapi belum dipakai template mana pun, `/access` belum punya `components`, dan `/access/role` serta `/access/person` belum ada (6.3): orang yang masuk bisa memutuskan tugas, tetapi belum bisa membaca pesanan. Dengan `--seed`, contoh pesanan ORD-1 memulai alur yang berhenti di `attention`, karena `off-1` tidak ada di contoh katalog. RabbitMQ, topologi `custom` dan `per-component` untuk Penjualan, dan contoh B belum dicoba.
- **Portal di `generate`, `run`, dan `deploy/` (31 Desember).** `run --no-portal` menjalankan tanpa portal; paket portal tidak diunduh sendiri, `run` menyebut perintahnya. Tahap Node di Dockerfile kini terisi. `GET /<koleksi>/stats` tersambung di semua component solution, dengan hak dan batas data yang sama seperti daftarnya.
- **Data contoh (31 Desember).** `run --seed` memasukkan `examples.yaml` (`seed: { as, steps }`) lewat pintu masuk sebagai orang yang disebut `as`, jadi setiap aturan berlaku, dan mengulanginya tidak menggandakan apa pun. `--seed people` hanya memasukkan orang yang bisa masuk. Contoh dari spec TMF dilewati bila `seed` ada. Butuh `SEED_PASSWORD`, dan tidak bekerja bila orang masuk lewat OIDC. `ORD-1` kini `pending`, jadi tidak memulai proses.
- **T10 (31 Desember): `adopt`.** Component dengan `adopt: <folder service lama>` meneruskan datanya: tabel tanpa awalan, exchange lama, dan riwayat migrasi yang sama. Pada `generate` pertama, `migrations/<id>` dan semua yang ditulis orang di `internal/<id>` (`hooks.go`, `seed_local.go`, paket sendiri) disalin, dengan nama modul Go di import-nya diganti (`G/internal/emit/adopt.go`). Service lama tidak diubah, dan sesudah itu foldernya boleh pergi: yang perlu diingat ada di `solution.lock.json`. Yang diputuskan:
  - Tabel component yang di-adopt tidak dinormalisasi (Tahap N), karena itu mengubah tabelnya. Nama tabel bentuk lama bergantung pada seluruh spec, jadi `resources` tidak bisa dipilih sebagian; `check` mengatakannya.
  - `id` yang salah, folder yang bukan service, dan atribut `unique` yang belum ditulis menghentikan `check`, dengan baris yang tinggal disalin. Menghapus baris `adopt` sesudahnya juga ditolak: tanpa itu component mendapat tabel baru yang kosong.
  - `run` memperingatkan bila service lama masih menjawab di port-nya.
  - Dua service lama dengan dua database: `topology.database: per-service`, dan alamat yang namanya lain ditulis di `.env` sebagai `DATABASE_URL_<DATABASE>`, sama dengan di Docker. Migrasinya berjalan di alamat itu juga; akun khususnya, bila ada, `MIGRATE_DATABASE_URL_<DATABASE>`.
  - Aksi domain yang meminta isian tanpa `example` tidak lagi menghentikan generate, supaya YAML lama tidak perlu diubah: ia diperingatkan, dan uji tiap aksi melewatinya. Aksi ber-`effects` tetap wajib punya contoh.
  - `specs/names/tmf620.yaml` kini menamai seluruh TMF620 (katalog, ekspor, dan impor).
- **Ujinya:** `shared/solution/tools/solution-adopt-test.mjs [--browser]`. Program lama sendiri yang membuat databasenya (143 tabel); katalognya diberi `hooks.go` buatan orang. Sesudah di-adopt: tidak ada migrasi baru, tidak satu baris pun berbeda di 129 tabel, hook-nya tetap bekerja, dan kedua portal lama berjalan tanpa diubah terhadap program baru, katalog dengan API key dan checklist dengan kata sandi. Yang bertambah hanya halaman katalog di matriks hak checklist (6.3).
- **T11, contoh B: Pengadaan (31 Desember).** `specs/solutions/pengadaan/`: pemasok (TMF632), domain `procurement` dan `inspection` (di sini orang masuk), dua alur, bff, hak awal, data contoh, dan susunan portal. Ceritanya di `tools/live/pengadaan.mjs`: barang diajukan, dikirim balik lalu diperbaiki, disetujui kepala bagian dan (di atas 50 juta) direktur, diterima sehingga jumlah di gudang bertambah, diperiksa petugas lalu orang lain, dan ditutup sesudah masa keluhan; juga yang ditolak, yang dibatalkan, dan yang tidak dijawab siapa pun. Bentuk terpisahnya memisahkan `supplier` dan `inspection`.
  - Berbeda dari contoh di 3.3: rujukannya `procurement.purchaseOrder.supplier`, karena `procurement` tidak menyimpan salinan pemasok; dan `topology.mode` `single`, supaya perintah pertamanya sama dengan Penjualan.
  - `solution-live.mjs` menerima aplikasi mana pun yang punya cerita. Waktu yang ditunggu alur dimajukan lewat `t.comes(<langkah>)`.
- **Yang belum dari contoh B:** RabbitMQ, dan dua service dengan dua database.
- **T12 (31 Desember): `tmfgen solution move <app> <id>`.** Dijalankan sesudah `topology` diubah dan sebelum `generate --moved <id>`; `plan` menyebut perintahnya. Tabel component dan riwayat migrasinya disalin dengan `pg_dump`, lalu barisnya di tabel bersama, dalam satu transaksi di database baru. Yang lama tidak diubah.
  - Ditolak bila: aplikasinya berjalan, port lamanya menjawab, ada program lain yang tersambung ke salah satu database (pgAdmin, psql, dan sejenisnya tidak dihitung), masih ada kejadian atau pemberitahuan yang belum terkirim, atau tabelnya sudah ada di sana.
  - Baris bersama: `outbox`, `hub_subscription`, `webhook_delivery`, `action_done`, dan `stored_file` hanya yang milik component itu; kata sandi dan sesi hanya bila orang masuk di component itu. `number_series`, `idempotency_key`, dan `inbox` tidak menyebut pemiliknya, jadi disalin semua; nomor terakhir yang terbesar yang berlaku.
  - File yang dikirim orang ikut disalin, karena folder filenya per database.
  - Butuh `psql` dan `pg_dump`.
  - Uji: `tools/solution-move-test.mjs` memindahkan keempat component Pengadaan: 106 tabel sama persis, database lama tidak berubah, dan aplikasinya jalan di atas salinan itu dengan kata sandi dan nomor yang berlanjut.
