# Plan tahap 2: daftar kemampuan component

Status: **rencana, belum ada kode**. Ditulis 2026-12-26, lalu disesuaikan dengan keputusan C5, C6, C7, dan C11 di [00-rencana-induk.md](00-rencana-induk.md) bagian 9 dan dengan [06-eksekusi.md](06-eksekusi.md). Kontrak milik tahap ini:

- [kontrak/capabilities.example.json](kontrak/capabilities.example.json) dan skemanya [kontrak/capabilities.schema.json](kontrak/capabilities.schema.json);
- [kontrak/behavior.example.yaml](kontrak/behavior.example.yaml): perilaku lengkap aplikasi contoh A (stok, pesanan, tagihan).

Singkatan letak file seperti di rencana induk: `G/` = `generators/be-go/`, `T/` = `G/templates/files/`, `S/` = `generators/shared/`, `N/` = `generators/fe-neudela/`.

## 1. Ringkasan untuk pemilik

- Setiap bagian aplikasi (stok, pesanan, tagihan) punya **daftar resmi**: apa yang bisa dilakukan dan kejadian apa yang bisa ditunggu, dengan nama yang dipahami orang. Kanvas menampilkan daftar ini sebagai pilihan.
- Pilihannya **sungguhan**. "Pesan stok" mengurangi stok, "Batalkan pesanan" membatalkan pesanan, "Terbitkan tagihan" membuat tagihan. Hari ini ketiganya hanya dicatat, tidak ada yang berubah.
- Satu aksi berhasil seluruhnya atau tidak mengubah apa pun. Bila dua pesanan berebut barang terakhir, tepat satu yang mendapatkannya.
- Setiap aksi punya cara membatalkannya, atau kalimat yang menjelaskan mengapa tidak bisa dibatalkan.
- Permintaan yang terkirim dua kali hanya dikerjakan sekali, kapan pun kiriman keduanya datang.
- Pesanan bernomor seperti tagihan, misalnya ORD-202612-00012, dan daftarnya bisa disaring menurut pelanggan.
- Aksi baru biasanya cukup ditulis di satu file pengaturan, tanpa program baru.
- Sebelum versi baru dipasang, ada perintah yang menyebut alur mana yang akan rusak.
- Rancangannya sudah dicoba sebagai simulasi untuk stok, pesanan, dan tagihan (bagian 7), belum di aplikasi sungguhan.

## 2. Keadaan sekarang

| # | Fakta | Bukti |
|---|---|---|
| 1 | Aksi hanya ada untuk YAML domain. Dokumen TMF tidak punya `App`, dan `applyApp` langsung selesai | `G/internal/ir/types.go:26-27`, `G/internal/gen/app.go:267-270` |
| 2 | Aksi hanya mengubah kolom record itu sendiri. Jumlah stok berada di tabel lain (`quantity.amount`) | `T/resource/steps.go.tmpl:86-109`, `G/internal/gen/model.go:541-553` |
| 3 | Pola mengubah beberapa record dengan urutan kunci tetap sudah ada, tetapi khusus untuk form | `T/component/publish.go.tmpl:48-63,102-134`, `T/component/leftover.go.tmpl:119-138` |
| 4 | Status hanya dikenali bila bernama `lifecycleStatus`, `state`, atau `status`. TMF687 memakai `productStockStatusType` dan `reserveProductStockState`, jadi event perubahan statusnya **tidak pernah dikirim** walau spec menyebutnya. Sama halnya 9 dari 62 resource di 37 spec yang ada di cache | `G/internal/gen/model.go:630-635`, `T/resource/service.go.tmpl:865-869` |
| 5 | **Pesanan baru tidak punya status.** `ProductOrder_FVO` tidak memuat `state`, service membuang yang tidak ada di sana, dan tidak ada yang mengisinya. Sama halnya 16 dari 144 resource | `T/resource/service.go.tmpl:75,330,433-450`; test Go: `nil` |
| 6 | Kunci pengulangan hanya ingat id record, bukan apa yang diubah, dan hilang setelah 24 jam | `T/platform/idempotency/idempotency.go.static:43-72`, `T/platform/outbox/maintain.go.static:41-42` |
| 7 | Rujukan dikunci `FOR SHARE` saat record dibuat. Bila aksi lalu meminta kunci penuh atas record itu, dua permintaan bisa saling menunggu | `T/platform/database/database.go.static:142-143`, `T/resource/service.go.tmpl:179-198` |
| 8 | Isi JSON tidak bisa dicari. Barang pada stok (`stockedProduct.productOffering`) dan pelanggan pesanan ada di JSON, dan `GET /productOrder?relatedParty.partyOrPartyRole.id=…` diam-diam dijawab dengan **semua** pesanan | `G/internal/gen/helpers.go:218-224`, `T/platform/filter/build.go.static:8-11`; test Go |
| 9 | Nama TMF untuk orang = nama atributnya dipecah menjadi kata Inggris. Label hanya ada di YAML domain | `N/src/attributes.mjs:32-38` |
| 10 | Pola "daftar yang disaring menurut hak" sudah ada (`GET /access`). Sistem dengan API key dikenali sebagai pemanggil tanpa batas data | `T/platform/auth/access.go.static:21-48`, `T/platform/auth/auth.go.static:36-38,133` |

**Yang dikatakan spec**, dan mengoreksi contoh v0:

| Spec | Isi |
|---|---|
| TMF687 v4 | Status stok hanya `reserved`, `available`, `unavailable`, `unknown`; `outOfStock` tidak ada. Pemesanan: `accepted`, `inProgress`, `done`, `terminatedWithError`; tidak ada operasi melepas. Barang yang dijual ada di `stockedProduct.productOffering`. `409` tercantum sebagai jawaban. CTK resminya memesan **tanpa menyebut barang** dan mengharapkan `201` |
| TMF622 v5 | `held`, `inProgress.accepted`, dan `cancelled` ada. `cancelProductOrder` punya status `rejected` dan `done`, dan `409` tercantum. `ProductOrder` tidak punya atribut nama atau nomor; `externalId` berisi nomor dari sistem **lain** |
| TMF678 v5 | Tagihan tidak punya status "batal". `category` menyebut nota kredit. `customerBillOnDemand` tidak memuat jumlah uang |

## 3. Rancangan

### 3.1 Gambaran

```
spec TMF ─┐
behavior ─┼─ generator ─┬─ kode aksi (mesin efek + data aksi) ── POST standar dan alamat aksi
nama ─────┘             └─ capabilities.json ── GET /<basePath>/capabilities ── orchestrator ── kanvas
YAML domain ────────────── keduanya, dari `actions` yang sudah ada
```

Semua ini hanya ada bila component dibuat lewat `solution.yaml` (`doc.Solution` terisi, dari 1.T1). Tanpa itu tidak ada satu template pun yang berubah hasilnya (D10).

### 3.2 `capabilities.json`

| Bagian | Isi |
|---|---|
| `resources` | Nama, sebutan record (`nameField`), field, status (`states.field`) dan perpindahannya (`states.moves`: dari, ke, oleh aksi apa) |
| `events` | Hanya kejadian yang **benar-benar dikirim**: dibuat, berubah, berubah status, dihapus. `informationRequired`, `Batch`, dan `Milestone` dideklarasikan spec tetapi belum ada yang mengirim, jadi tidak masuk |
| `actions` | Nama, isian (`input`), hasil (`output`), akibat (`does`), kejadian yang ditimbulkan (`emits`), penolakan, pembatalan, izin, dan resep panggilannya (`call`) |
| `queries` | Pencarian dan field yang bisa dicari (`filters`). `id` selalu bisa; cara mengirimnya di 3.11 |

**Tipe nilai:** `text`, `number`, `integer`, `boolean`, `date`, `time`, `datetime`, `choice`, `money`, `quantity`, `period`, `reference`, `record`, `list`, `file`. Uang dan jumlah adalah satu nilai, bukan dua. Bila dibandingkan dengan angka, yang dipakai `value` atau `amount`-nya.

**Field yang dibuka.** Sebuah field masuk daftar bila **punya nama** dalam bahasa aplikasi (3.7); yang tidak punya nama tidak ditawarkan. Kedalamannya: atribut record, isi satu baris daftar, dan jalur dalam yang sengaja diberi nama pendek (`at`). JSON bebas tidak pernah dibuka. Pengaturnya penyusun aplikasi, lewat `fields` di `behavior` (`label`, `at`, `hidden`).

**Letak (`at`)** ditulis dengan satu tata bahasa di semua tempat: `a.b`, `daftar[]` (semua baris), `daftar[0]`, `daftar[role=Customer]` (baris pertama yang cocok).

**Resep panggilan.** Isian yang dilihat admin sederhana, sedangkan isi permintaan TMF dalam dan panjang. `input.*.at`, `with`, dan `call.fixed` mengubah yang satu menjadi yang lain. Contoh "Pesan stok":

```
isian      { for: ORD-202612-00012, items: [{ product: off-1, quantity: 2 }] }
permintaan POST /tmf-api/stock/v4/reserveProductStock      Prefer: handling=strict      Idempotency-Key: …
           {"relatedEntity":[{"@referredType":"ProductOrder","id":"ORD-202612-00012","name":"ORD-202612-00012","role":"reservedFor"}],
            "reserveProductStockItem":[{"id":"1","quantityRequested":{"amount":2},"requestedProduct":
             {"productOffering":{"@referredType":"ProductOffering","id":"off-1"}}}]}
```

Tahap 3 tidak menyusun permintaan sendiri: paket `platform/capability` (T8) yang menyusunnya dan membaca jawabannya. **Isinya teks yang tetap:** kunci berurutan di semua tingkat, tanpa spasi (di atas dipotong supaya muat). Teks itulah yang disimpan dan dikirim ulang. Isi yang disusun ulang bisa berbeda, misalnya karena sebuah nama sudah diganti, lalu dijawab `422`.

| Jawaban | Arti | Yang dilakukan orchestrator |
|---|---|---|
| 200, 201 | Berhasil. `record` = record sesudahnya, `done` = nomor pelaksanaan (header `X-Action-Id`) | lanjut |
| 4xx yang `problem`-nya, atau `errors[].code`-nya, ada di `refusals` | Ditolak aturan bisnis | cabang penolakan; tidak diulang |
| 4xx lain | Alur salah susun atau haknya kurang | perlu ditangani orang |
| 408, 429, 5xx, tanpa jawaban | Gangguan | ulangi dengan kunci **dan isi** yang sama |

### 3.3 Bahasa `behavior`

Bukan bahasa baru: `actions` milik YAML domain (`G/docs/app-contract.md` 1.4) dengan tambahan di bawah. Bentuk data tetap milik spec, jadi `type`, `required`, dan `enum` tidak ditulis. Kunci bertanda * juga berlaku di YAML domain.

| Kunci | Arti |
|---|---|
| resource: `status` | Atribut yang berisi status, bila namanya bukan yang tiga itu |
| resource: `called` | Isian yang menjadi sebutan record tanpa nama, digabung dengan koma; dua teks berurutan dengan spasi (3.7). Harus punya nama, dan tidak boleh `personal`, karena sebutan ikut tampil di riwayat proses dan di component lain |
| field: `at` | Nama pendek untuk letak yang dalam; hanya untuk dibaca. `at: id` dengan `autoNumber` = id yang menjadi nomor untuk orang (3.7) |
| field: `initial` | Seperti di domain, ditambah `now`, `{ from: <jalur>, or: <nilai> }`, dan letak di dalam daftar |
| resource: `offers: [create]` * | Menawarkan "Buat <nama>" sebagai aksi. Isiannya atribut yang boleh dikirim dan punya nama. Kebalikannya menghapus record itu, bila ada operasi hapus; selain itu `never` |
| field dan isian: `personal: true` * | Data pribadi; disamarkan di riwayat proses |
| rujukan: `external: true` * | Hanya di YAML domain: menunjuk record component lain (`references` di `solution.yaml`), disimpan sebagai `{ id, name, href, @referredType }` |
| aksi: `kind: create` | Berjalan saat record dibuat. Alamatnya `POST` standar bila spec memilikinya (`/reserveProductStock`), selain itu `POST /<koleksi>/<aksi>` (`/customerBill/issue`). Aksi domain `kind: copy` juga masuk daftar sebagai `create` |
| aksi: `about` | Resource tempat aksi ini tampil di kanvas |
| aksi: `ask` | Ditambah `at`, `of` (isi baris), `label`, `min`, `max`, `with`. Isian dengan `type` = isian lepas: bukan atribut record, dipakai efek lewat `ask.<nama>`; tidak boleh pada `POST` standar |
| aksi: `send` | Yang diwajibkan spec tetapi tidak perlu ditanyakan. `{n}` = nomor baris |
| aksi: `failed` | Status record bila gagal, untuk klien TMF biasa (3.6) |
| aksi: `effects` * | Akibat di record lain, berurutan |
| aksi: `refusals` * | Kode penolakan dan kalimatnya |
| aksi: `undo` * | `auto`, nama aksi kebalikannya, atau `{ never: <alasan> }` |
| aksi: `hint`, `example`, `retired` * | Penjelasan; isian contoh untuk uji otomatis dan uji coba di kanvas; sudah pensiun tetapi masih berjalan |

**Jenis efek** adalah daftar (registry). Tiap jenis: satu file di `G/internal/gen/`, satu file di `platform/effect/`, satu potong skema, satu kalimat per bahasa.

| `do` | Mengerjakan | Kebalikan otomatisnya |
|---|---|---|
| `change` | Pindah status dan mengisi nilai record lain (`from`, `to`, `set`, `refuse`) | Nilai lama dikembalikan, bila belum diubah lagi |
| `add`, `subtract` | Menambah atau mengurangi angka, `Quantity`, atau `Money`, dengan `min`, `max`, `refuse`. Satuan yang berbeda ditolak (`unit`) | Angka yang sama dengan arah sebaliknya, dengan batas yang sama |
| `create` | Membuat record lain; `as` memberinya nama untuk efek berikutnya | Dihapus, bila belum diubah dan resource-nya punya operasi hapus. Kalau tidak: `undo` wajib ditulis |
| `append` | Menambah baris pada daftar: catatan, hubungan | Baris itu diambil lagi |

Kunci bersama: `each` (untuk setiap baris), `when` (syarat; bentuk, arti, dan penilainya milik tahap 3: [flow-api.md](kontrak/flow-api.md) bagian 1 dan `G/internal/when`), `record` (record yang diubah), `fill` (isi baris atau record yang meminta, sesudahnya). `record` berupa rujukan (`productOrder`, `item.productStockReserved`) atau pencarian:

```yaml
record: { find: ProductStock, where: { stockedProduct.productOffering.id: { from: item.requestedProduct.productOffering.id },
                                       place.id: { same: place.id }, productStockStatusType: available }, none: no-stock }
```

Di `where`: `from` = harus sama, dan bila kosong tidak ada yang cocok. `same` = hanya membatasi bila terisi, artinya sama dengan di app-contract 1.2. Yang dipilih adalah record pertama menurut id yang jumlahnya cukup. Pencarian memakai penyaring yang sama dengan `GET` (3.11), hanya di component sendiri; record milik component lain ditolak generator (D8).

### 3.4 Cara sebuah aksi dijalankan

Mesinnya bekerja atas **bentuk JSON record**, seperti yang dijawab API, bukan atas kolom tabel. Dengan begitu satu mesin cukup untuk semua spec, normalisasi tabel (Tahap N) tidak mengubahnya, dan setiap penulisan melewati pemeriksaan, riwayat, dan event yang sudah ada. Yang ditulis kembali hanya atribut teratas yang berubah. Sudah diuji: record TMF622 berisi 4 baris yang disimpan ulang dari jawabannya sendiri menghasilkan jawaban yang sama persis.

Satu aksi = satu transaksi:

1. **Catat kuncinya** di jurnal `action_done`. Bila sudah ada, jawab dengan yang tercatat. Kiriman kembar menunggu di sini, sebelum memegang kunci lain.
2. **Baca** record itu dan cari record yang akan diubah, tanpa mengunci.
3. **Kunci** semuanya: tabel menurut abjad, lalu id dari kecil ke besar. Setiap aksi memakai urutan ini, jadi tidak ada yang saling menunggu. Rujukan (fakta 7) dibaca sesudahnya, saat kunci penuhnya sudah dipegang.
4. **Baca ulang dan periksa**: status, batas angka, dan apakah pencariannya masih menemukan record yang sama. Bila tidak, transaksi diulang dari awal, paling banyak 3 kali, lalu `503`.
5. **Tulis** semua perubahan beserta event-nya (outbox) di transaksi yang sama, dengan `X-Correlation-ID` dari permintaan.
6. **Simpan jurnal** dan selesai. Kegagalan di langkah mana pun membatalkan semuanya.
7. **Bila ditolak**, penolakannya dicatat bersama kuncinya di transaksi kedua, baru dijawab. Bila kiriman kembar sudah tercatat lebih dulu, jawaban itulah yang dipakai.

**Satu kunci, satu jawaban.** Tanpa langkah 7, kiriman lama yang terlambat bisa berhasil setelah orchestrator menerima "stok tidak cukup", dan stok tertahan tanpa pemilik. Model kecil atas semua urutan (tiga kiriman, stok berubah di tengah, mati kapan pun) menemukan pelanggaran itu; dengan langkah 7 tidak ada pelanggaran di 475 keadaan. Mencoba lagi setelah ditolak berarti kunci baru.

- Angka dihitung sebagai desimal, bukan biner: 0,1 + 0,2 = 0,3, walau kolomnya `double precision`.
- Semua `from` membaca isi sebelum aksi. Pengecualiannya angka: dua baris untuk barang yang sama dihitung berurutan.
- Nomor otomatis diambil sesudah semua kunci lain dipegang, karena deretnya terkunci sampai transaksi selesai (`T/platform/numbers/numbers.go.static:27-28`).
- Record baru disimpan dulu, lalu efeknya, lalu isian akhirnya. Event `created` dikirim sekali di akhir, berisi keadaan akhirnya.
- Izin aksi mencakup akibatnya. Batas data pemanggil diperiksa pada record yang ia sebut, bukan pada record yang ditemukan efek.

```sql
CREATE TABLE "action_done" (                 -- dipasang hanya bila ada aksi; tidak dihapus berkala
  "id" varchar(100) PRIMARY KEY,             -- nomor pelaksanaan (X-Action-Id)
  "component" varchar(50) NOT NULL, "action" varchar(200) NOT NULL, "record_id" varchar(100),
  "caller" varchar(255) NOT NULL, "key" varchar(200),
  "request_hash" char(64) NOT NULL,          -- sidik isi, sesudah kuncinya diurutkan di semua tingkat
  "changes" jsonb NOT NULL DEFAULT '[]',     -- per record: letak, isi lama, isi baru; untuk angka: selisihnya
  "refused" varchar(100),                    -- kode penolakan; kosong = berhasil
  "correlation_id" varchar(128), "created_at" timestamptz NOT NULL DEFAULT now(), "undone_at" timestamptz,
  UNIQUE ("key", "caller", "component", "action") );
```

Karena kuncinya tinggal di jurnal, kiriman ulang sebuah **aksi** aman kapan pun (F8), dan daftar menyebutnya: `call.keptFor: forever`. Kunci untuk `POST` biasa tetap 24 jam.

Batas antara generator, template, dan mesin, supaya T3 dan T4 bisa dikerjakan terpisah:

```go
type Doc = map[string]any // representasi record; angka sebagai json.Number
type Records interface {  // satu koleksi, dibuat template resource/records.go.tmpl
	Find(ctx context.Context, tx *gorm.DB, where map[string]any) ([]string, error)  // id berurutan, tanpa kunci
	Hold(ctx context.Context, tx *gorm.DB, ids []string) error                      // FOR UPDATE menurut id
	Read(ctx context.Context, tx *gorm.DB, id string) (Doc, error)                  // nil = tidak ada
	Make(ctx context.Context, tx *gorm.DB, doc Doc) error                           // record baru, belum mengirim event
	Save(ctx context.Context, tx *gorm.DB, id string, was, is Doc, w Why) (Doc, error) // yang berubah, riwayat, audit, event
	Tell(ctx context.Context, tx *gorm.DB, kind, id string, doc Doc) error          // event created, di akhir
	Drop(ctx context.Context, tx *gorm.DB, id string) error                         // membatalkan record buatan
}
func (e *Engine) Do(ctx context.Context, db *gorm.DB, a Action, c Call) (Answer, error) // Call: ID, Body, Key, Match, Strict
func (e *Engine) Undo(ctx context.Context, db *gorm.DB, a Action, id, done, key string) (Answer, error)
func Known(ctx context.Context, db *gorm.DB, component, caller, key string) (bool, error) // kunci ini sudah pernah dijawab?
```

### 3.5 Pembatalan

| `undo` | Artinya | Di daftar |
|---|---|---|
| `auto` (bawaan untuk aksi pada record yang ada) | Mesin mengembalikan yang dicatat jurnal. Ditolak `changed-since` bila isinya sudah diubah lagi. Angka boleh sudah berubah, karena yang dikembalikan selisihnya; batasnya tetap diperiksa | aksi tersembunyi `undo<Aksi>`: `POST /<koleksi>/{id}/<aksi>/undo` dengan `done` |
| `<aksi>` | Aksi biasa dengan arti bisnisnya sendiri: pesan ↔ lepas, terbitkan ↔ nota kredit | `undo.action` dan `undo.input` |
| `{ never: … }` | Tidak bisa dibatalkan | `undo.never`: kalimat untuk pengguna |

- Untuk tahap 3 bentuknya selalu sama: jalankan `undo.action` dengan `undo.input`, atau berhenti karena `never`. Setiap aksi harus punya salah satunya; untuk `kind: create`, `undo` wajib ditulis.
- Yang dilihat pengguna: di kanvas, kalimat `never` tampil saat langkah itu dipilih, sebelum alur diterbitkan. Saat berjalan, penolakan pembatalan ("Tagihan sudah dibayar") membuat prosesnya menunggu orang.
- Dua aksi atas record yang sama dibatalkan dari yang terakhir. Membatalkan yang lebih dulu selagi yang kemudian masih berlaku ditolak.
- Pembatalan yang sama dikirim dua kali dijawab sama dan tidak berbuat apa-apa lagi.

### 3.6 Kepatuhan pada kontrak TMF

1. **Dua cara menjawab penolakan.** Dengan `Prefer: handling=strict` (RFC 7240), yang dikirim orchestrator: `409` dengan `problem`, dan tidak ada yang tersimpan. Tanpa itu, yang dikirim klien TMF dan CTK: `201`, dan recordnya berstatus `failed` (`terminatedWithError`, `rejected`); ia disimpan di transaksi baru, sesudah yang pertama dibatalkan. Alamat tambahan selalu cara pertama.
2. Bentuk permintaan dan jawaban tidak ditambah satu atribut pun. Nomor pelaksanaan ada di header.
3. Generator menolak `behavior` yang memakai atribut, tipe, atau pilihan di luar spec, dan `managed` pada atribut yang wajib dikirim menurut spec.
4. Yang ditulis `fill` dan `managed` dibuang dari kiriman klien, sesuai konformansi ("generated by the server").
5. `PATCH` tetap seperti spec, termasuk atas status. Aturan domain "status harus `managed`" (`G/internal/gen/app.go:670-672`) tidak berlaku untuk TMF. Efek hanya berjalan lewat aksi.
6. Alamat tambahan hanya `/<koleksi>/<aksi>`, `/<koleksi>/{id}/<aksi>`, `…/undo`, dan `/capabilities`. Bila spec sudah memakainya, generate berhenti dengan pesan.

### 3.7 Nama untuk manusia

Urutannya: `behavior` atau YAML domain → `specs/names/<spec>.yaml` → `specs/names/common.yaml` (`name`, `description`, `creationDate`, …).

```yaml
apiVersion: names/v1
spec: tmf687
resources:
  ProductStock:
    title: { id: Stok barang, en: Product stock }
    fields: { productStockLevel: { id: Jumlah tersedia, en: Available quantity } }
```

- **Yang menulis:** pemelihara generator, sekali per API, dua bahasa. `tmfoda capabilities names <spec>` mencetak kerangka yang belum terisi. Letaknya di `specs/`, bukan di generator, karena berisi kata seperti "stok" (aturan mesin 1).
- **Bila belum ada:** field tidak ditampilkan. Nama resource, aksi, isian wajib, dan nilai status tidak bisa disembunyikan, jadi generate berhenti dan menyebut semuanya sekaligus. Nama teknis tidak pernah tampil.
- Kalimat kejadian, pencarian, dan `does` disusun generator dari nama itu ("Status pesanan berubah").
- Ukurannya wajar: ke-11 resource contoh A punya 149 nama field berbeda di tingkat atas, 30 di antaranya dipakai bersama.

**Sebutan record.** Record tanpa nama disebut dengan `called`-nya. Bila sebutan itu satu teks, seperti nomor, rujukan di jawaban membawanya sebagai `name`, dan permintaan ikut mengirimnya. Jadi pemesanan stok tampil sebagai "ORD-202612-00012, 26 Des 2026 10.15" tanpa bertanya ke component pesanan. **Nomor pesanan ditaruh di `id`**, dengan `autoNumber` seperti `billNo`:

- `externalId` bukan tempatnya. Menurut spec isinya nomor dari sistem lain, bentuknya daftar, dan `PATCH` bisa menghapusnya. Atribut nama atau nomor tidak ada di `ProductOrder`, dan contoh di spec sendiri memakai id pendek (`"30001"`).
- Nomor diberikan hanya bila pengirim tidak memilih `id` sendiri, jadi klien TMF tidak terganggu. Nomor yang sudah terpakai dilewati, dan polanya harus sah sebagai bagian alamat. Di portal dan kanvas ia bernama "Nomor pesanan".

### 3.8 Dibuat, disimpan, dibaca

- **Dibuat** setiap generate, dari data yang sama dengan kodenya. Hasilnya tetap untuk masukan yang sama; `revision` = sidik isinya.
- **Disimpan** di `api/<component>/capabilities.json`, di sebelah kontrak OpenAPI-nya, dan ditanam ke program. Dalam satu aplikasi semua daftar sudah ada di sana, jadi orchestrator tidak perlu bertanya saat berjalan.
- **Dibaca** di `GET /<basePath>/capabilities`, dengan `ETag`. Pemanggil harus dikenal. Aksi tampil bila ia punya izinnya; resource, kejadian, dan pencarian bila ia boleh membacanya.

### 3.9 Bila kemampuan berubah

| Golongan | Contoh |
|---|---|
| merusak | aksi, kejadian, pencarian, field, nilai pilihan, atau hasil hilang; tipe berubah; isian wajib baru; batas menyempit |
| perlu dilihat | `undo` menjadi `never`; penolakan atau pilihan baru; `from`, `does`, atau izin berubah |
| aman | tambahan lain; judul |

- `tmfoda capabilities diff <lama> <baru> [--used <file>]`: masing-masing berupa file atau alamat service yang sedang berjalan. `--used` berisi nama yang dipakai alur yang berlaku (dibuat tahap 3), jadi yang tampil hanya yang benar-benar berakibat. Kode keluar 8 bila ada yang merusak.
- Generate membandingkan dengan file yang ada di folder hasil, dan berhenti (kode 8) bila merusak, kecuali `--accept-breaking`.
- Cara menghapus dengan aman: tandai `retired: { since, instead }`, pindahkan alurnya, lalu hapus pada versi berikutnya.

### 3.10 Sumber lain: API biasa

Bentuk yang sama sudah menampungnya. Bedanya hanya `source.openapi`, `server` (nama pengaturan, bukan nilainya), nama header kunci, dan cara mengenali penolakan:

```json
"call": { "method": "POST", "path": "/charges", "idempotent": true, "keyHeader": "X-Request-Key", "fixed": { "capture": true } },
"input": { "amount": { "type": "number", "title": "Jumlah", "required": true, "at": "amount" }, "card": { "type": "text", "title": "Kartu", "at": "source.token" } },
"refusals": [{ "code": "no-funds", "title": "Saldo tidak cukup", "match": { "status": 422, "at": "error.code", "is": "insufficient_funds" } }]
```

`idempotent: false` berarti langkah yang hasilnya tidak diketahui harus ditangani orang, tidak diulang. File `behavior`-nya kelak memakai `ask`, `send`, `refusals`, dan `undo` yang sama, ditambah `call: POST /charges`; belum dikerjakan di tahap ini.

### 3.11 Mencari lewat rujukan yang dalam

Di dalam solution, tabel TMF dinormalisasi (Tahap N, [06-eksekusi.md](06-eksekusi.md) bagian 2). Pelanggan pesanan dan tagihan (`relatedParty.partyOrPartyRole`) serta barang pada stok (`stockedProduct.productOffering`) menjadi baris tabel rujukan, bukan JSON lagi. Jadi `filters` memuat ketiganya, untuk `GET /<koleksi>` biasa oleh siapa pun, dan juga untuk pencarian efek.

- **Penyaring.** Untuk pelanggan, yang ada sekarang sudah cukup. Barang pada stok berada dua rujukan jauhnya, sedangkan penyaring baru mengenal satu (`T/platform/filter/build.go.static:107-123`). `Ref` mendapat `Refs`, dan `filter_schema.go.tmpl` menulisnya bertingkat. File penyaring itu disalin ke semua service, jadi ia menjadi template, dan tambahannya hanya ada di dalam solution (D10).
- **Indeks** atas `ref_id` tabel rujukan yang dipakai `filters` atau `where`: `G/internal/gen/search.go` (baru), lewat `LookUps` yang sudah dikenal migrasi. Ujinya di T2, T4 (bagian 5), dan T7.
- **Cara mengirimnya hanya satu**, untuk orchestrator, BFF, portal, dan tiruan API: `filter=` (TMF630), satu per lingkup, misalnya `$[?(@.state=='held')]` dan `relatedParty[?(@.role=='Customer' && @.partyOrPartyRole.id=='par-1')]`. Gaya `?state=held` tidak dipakai: nama yang tidak dikenal diabaikan diam-diam, dan nilai yang memuat koma dipecah. Isi `daftar[0]` tidak bisa dicari, jadi tidak masuk `filters`.

### 3.12 Pilihan yang ditolak

| Pilihan | Mengapa tidak |
|---|---|
| Alamat khusus orchestrator dengan isi sederhana | Dua jalan untuk hal yang sama, `POST` standar tetap tidak berefek, dan API luar tetap butuh resep |
| Kode Go yang dibuat per efek | Bentuk TMF terlalu beragam; tiap jenis efek dikali tiap bentuk harus diuji sendiri |
| Service membaca YAML `behavior` saat menyala | Salah tulis baru ketahuan saat berjalan. Sekarang ditolak saat generate |
| Selalu `409`, atau selalu `201` | Yang pertama menggagalkan CTK TMF687, yang kedua membuat orchestrator tidak tahu alasannya |
| Status baru di luar spec, misalnya tagihan `cancelled` | Jawabannya tidak lagi sesuai skema TMF |
| Kolom turunan atas isi JSON (`GENERATED ALWAYS AS ("kolom" ->> 'id') STORED`) | Tidak dibutuhkan sesudah normalisasi. Sudah dicoba dan cocok dengan penyaring yang ada, jadi menjadi cadangan bila sebuah rujukan terpaksa tetap JSON (N8) |
| Menyimpan "status sebelumnya" di satu kolom | Salah begitu dua aksi dibatalkan berurutan; jurnal per pelaksanaan benar |
| `UPDATE … SET amount = amount - n` tanpa mengunci recordnya | `PATCH` mengganti baris `quantity` dengan yang baru (`T/resource/service.go.tmpl:653-668`), jadi perubahannya bisa hilang |

## 4. Kontrak

**Diberikan**

| Ke tahap | Isi |
|---|---|
| 3 | `capabilities/v1`, `GET /<basePath>/capabilities`, paket Go `platform/capability` (T8): `Request(aksi atau pencarian, isian)` menghasilkan `{ Method, Path, Headers, Body }`, dengan `Path` dan `Body` sebagai teks tetap (kunci, identitas, dan `X-Correlation-ID` ditambahkan pemanggil); `Read(aksi, jawaban)`; `Filter(daftar, hak)`; `Diff(lama, baru)` (T9) |
| 5 | Contoh dan skemanya; `S/capabilities/vectors.json`: isian → permintaan, pencarian → `filter=`, dan jawaban → hasil, dipakai mesin Go **dan** tiruan API di kanvas |
| 4 | Nama dari `specs/names`; `emits` dan `states` untuk pemantauan; aksi per record di `GET /<koleksi>/{id}/actions` juga untuk TMF |
| 1 | `domain.LoadBehavior(file, doc)`, `capability.Commands()`, bagian baru `actions` |

**Aturan yang mengikat:**

- Pada `kind: change`, isian `record` adalah record yang diubah. Hasil selalu punya `record`; setiap aksi yang ditawarkan juga punya `done`.
- Nilai sebuah `reference` = `{ id, name, "@referredType" }`. `name` ikut dikirim bila ada. Yang ketiga diambil dari `@type` recordnya, dan wajib bila `to` berisi beberapa resource.
- Kunci pengulangan sama = isi permintaan sama, dan jawabannya sama: berhasil tetap berhasil, ditolak tetap ditolak. Isi yang berbeda dengan kunci yang sama dijawab `422`.
- Event dari service di dalam solution menyebut pelakunya: `by: { id, name }` di samping `correlationId`. Pelanggan hub ikut menerimanya.

**Dibutuhkan:** `id` component, bahasa, dan `references` (`Document.Solution`, 1.T1); penilai syarat dan angka desimal (3.T1, 3.T2); tabel ternormalisasi (N.2); identitas sistem bernama `flow` (6.1).

## 5. Kejadian sulit

Nomor dalam kurung = daftar di rencana induk bagian 7.

| Kejadian | Perilaku | Cara mengujinya |
|---|---|---|
| Berjalan lancar (1) | Stok berkurang, pesanan pindah status, tagihan terbit; event di transaksi yang sama | T10 pada ketiga component |
| Stok tidak cukup (2), juga bila hanya baris kedua yang kurang | `409 not-enough`; baris pertama pun tidak berubah | T10: isi seluruh component sama sebelum dan sesudah |
| Dua pesanan memperebutkan barang terakhir (7) | Yang kedua menunggu kunci, membaca ulang, lalu ditolak. Bila menunggu terlalu lama: `503`, diulang | T10: dua permintaan serentak, 50 putaran, tepat satu berhasil, stok tidak pernah kurang dari nol |
| Dua aksi menyentuh record yang sama dari arah berbeda | Urutan kunci tetap; tidak saling menunggu | T4: pesan dan lepas serentak atas dua stok; `pg_stat_database.deadlocks` tidak bertambah |
| Orchestrator mati sesudah mengirim (8), component mati lalu hidup (4) | Kiriman ulang dengan kunci yang sama mendapat jawaban yang sama, kapan pun | T10: kirim ulang setelah `created_at` jurnal dimundurkan 30 hari |
| Kiriman kembar datang bersamaan, atau kiriman lama datang sesudah penolakan (4, 8) | Semuanya mendapat jawaban yang tercatat pertama | T3: modelnya menjadi test. T10: tolak, tambah stok, kirim ulang kunci lama: tetap ditolak |
| Pesanan dibatalkan di tengah (3) | Langkah yang selesai dibatalkan dari yang terakhir | T10: aksi, aksi, batal, batal |
| Daftar pesanan disaring menurut pelanggan | Hanya pesanan yang `Customer`-nya pihak itu; pihak yang sama sebagai penjual tidak ikut. `filter=` yang tidak dikenal dijawab `400`, tidak pernah dengan semua record | T4: dua pelanggan, dua peran, `PATCH` yang mengganti pelanggan, stok menurut barang (dua rujukan), dan `EXPLAIN` memakai indeksnya |
| Banyak pesanan dibuat bersamaan, sebagian dengan `id` pilihan klien | Tidak ada nomor yang dobel; `id` pilihan klien dipakai apa adanya | T4: 20 permintaan serentak |
| Recordnya diubah orang sebelum dibatalkan (11) | `409 changed-since`; tidak ada yang tertimpa | T10: `PATCH` di antaranya |
| Pembatalan juga gagal (11): tagihan sudah dibayar, stok asalnya dihapus | Penolakan dengan kalimatnya; proses menunggu orang | T10 dan T11 |
| Alur memicu dirinya sendiri (12) | `emits` memperlihatkan lingkarannya sebelum diterbitkan | Diperiksa tahap 3; T7 menguji `emits` = event yang benar-benar masuk outbox |
| Kemampuan hilang saat alur masih memakainya (9) | Generate berhenti; `diff --used` menyebut alurnya | T9 |
| Klien TMF biasa memesan barang yang tidak ada | `201`, `terminatedWithError`, stok tetap | T10 dan CTK di T11 |
| RabbitMQ mati (5) | Tidak berpengaruh: event menunggu di outbox | sudah diuji di `T/platform/outbox/outbox_integration_test.go.static` |

## 6. Tugas

Worktree disiapkan seperti di `01-yaml-aplikasi.md` bagian 6; `.env` tidak dibutuhkan. Uji generator memakai spec kecil buatan sendiri (`parts`), jadi tidak bergantung pada `documents/`. Uji PostgreSQL lewat `db.mjs` di database `se_s2_test`. Setiap tugas berakhir dengan `make verify` dan `make same-output` (1.T0) lulus, dan ketiga golden lama tidak berubah. `1.T1` = tahap 1, tugas T1.

| Tugas | File | Hasil | Uji yang membuktikannya | Menunggu |
|---|---|---|---|---|
| **T1** Bahasa dan pembacanya | `G/internal/domain/behavior.go`, `behavior.schema.json`, `domain.schema.json` dan `domain.go` (kunci bertanda *), `S/ir/domain.mjs` (`external`), `G/internal/ir/app.go`, `G/internal/ir/testdata/parts.bridge.json` beserta `parts.oas.yaml`, `G/internal/domain/testdata/parts.behavior.yaml` | `LoadBehavior` mengisi `doc.App` untuk dokumen TMF. `ir.App.Domain` membedakan keduanya, karena `C.Language` sekarang berarti "ini domain" (`T/resource/dto.go.tmpl:49,65`) | `go test ./internal/domain`: ketiga dokumen `behavior.example.yaml` diterima; kunci asing ditolak dengan tempatnya; tanpa behavior, `App` tetap `nil`; rujukan `external` dibaca sama oleh Go dan Node (`neudela-domain-check.mjs`) | gelombang 0 (`Document.Solution` dari 1.T1) |
| **T2** Arti dan pemeriksaan | `G/internal/gen/app.go`, `model.go`, `helpers.go`; baru: `path.go`, `search.go` (3.11), `effect.go` dan `effect_*.go` (registry) | `status`, `called`, `initial` baru, nomor di `id`, dan indeks pencarian; jalur, nilai, dan syarat (`G/internal/when`) dicocokkan ke model; `managed` dan pembatasan `PATCH` hanya untuk domain; urutan kunci dan `emits` dihitung | `go test ./internal/gen`: 17 kesalahan sengaja di bagian 7 ditolak dengan nama tempatnya; tanpa `Solution` tidak ada indeks baru | T1, T6 (hanya yang bernama masuk `filters`), N.2 |
| **T3** Mesin efek | `T/platform/effect/{path,engine,journal,undo}.go.static` beserta test, `T/service/action.{up,down}.sql.tmpl` | `Do`, `Undo`, dan `Known` lengkap untuk kelima jenis efek, dan satu kunci satu jawaban. Syarat dan angka desimal memakai `T/platform/when` | Test tanpa database, `Records` di memori: seluruh skenario bagian 7, dua pembatalan berurutan, desimal. Test integrasi: kiriman kembar, urutan kunci | gelombang 0 (3.T2) |
| **T4** Penghubung | Baru: `T/resource/records.go.tmpl`, `T/component/actions.go.tmpl`. Bersyarat: `T/resource/service.go.tmpl` (nilai awal, nomor di `id`, `by` di event), `mapper.go.tmpl` (sebutan di rujukan), `routes.go.tmpl` (`POST` diserahkan ke mesin), `filter_schema.go.tmpl` dan `T/platform/filter/build.go.static` (3.11), `T/component/component.go.tmpl` | Service dari `parts` + behavior berjalan: `POST` standar berefek, alamat aksi, `GET /<koleksi>/{id}/actions`, dua cara menjawab, `X-Action-Id`. Sampai `tmfoda solution` (1.T2) ada, uji memanggil `emit.Run` dengan `Solution` terisi | Golden baru `parts`; `complexity_test.go` mencakup file baru; `go build` dan `go vet` hasilnya; uji di PostgreSQL untuk deadlock, penyaring, dan nomor (bagian 5) | T2, T3, N.2 |
| **T5** Aksi YAML domain (selesai 31 Desember, lihat bagian 12) | `T/resource/actions.go.tmpl`, `steps.go.tmpl` (bersyarat) | Aksi domain yang ada tetap di jalurnya, ditambah jurnal, `X-Action-Id`, dan `undo`. Yang punya `effects`, dan `offers: [create]`, lewat mesin | `scripts/scenario.sh` tetap lulus; skenario baru: tetapkan petugas lalu kembalikan, batalkan pemeriksaan lalu kembalikan, riwayat mencatat keduanya | T4 |
| **T6** Nama | `specs/names/{common,tmf620,tmf622,tmf632,tmf678,tmf687}.yaml`, `G/internal/names/` (baru) beserta skemanya | Semua yang tampil di contoh A bernama, dalam dua bahasa | `go test ./internal/names`: tidak ada nama kosong atau dobel, dan semuanya menunjuk atribut yang ada (bagian ini dilewati bila `documents/` tidak ada) | gelombang 0 |
| **T7** Pembuat daftar (`GET /capabilities` selesai 30 Desember, lihat bagian 12) | `G/internal/capability/{build,words}.go`, `schema.json` (salinan kontrak), `T/component/capabilities.go.tmpl` | File di folder hasil dan `GET /capabilities` yang tersaring. Bisa juga tanpa menulis, untuk percobaan kering (1.T2) | Keluaran untuk stok **sama persis** dengan `kontrak/capabilities.example.json`; setiap `filters` diterima penyaring component-nya; pemanggil tanpa izin tidak melihat aksinya; nama yang kurang menghentikan generate | T2, T6; satu barisnya di `component.go.tmpl` sesudah T4 |
| **T8** Paket pemanggil | `T/platform/capability/*.go.static`, `S/capabilities/{vectors.json,check.mjs}` | `Request` untuk aksi dan pencarian, `Read`, `Filter` | Vektor yang sama dibaca Go dan Node, dan teks permintaannya sama huruf demi huruf (`SetEscapeHTML(false)`; U+2028 dan U+2029 ditulis sebagai `\u2028` dan `\u2029` di keduanya); tiap permintaan contoh diperiksa terhadap OpenAPI aslinya | gelombang 0 |
| **T9** Membandingkan versi (selesai 30 Desember, lihat bagian 12) | `G/internal/capability/{diff,command}.go`; `diff.go` disalin apa adanya ke `T/platform/capability/`, dijaga test | `capabilities diff`, `names`, `check`; generate berhenti bila merusak | Test tabel untuk tiap baris 3.9; kode keluar | T7 |
| **T10** Uji otomatis tiap aksi (selesai 30 Desember, lihat bagian 12) | `T/service/solution/test/integration/actions_test.go.tmpl`, `G/internal/gen/behavior_writes.go`, `G/scripts/actions.sh` | Lihat di bawah | `parts` lulus; efek yang sengaja dirusak (tanda dibalik, `fill` dihapus) membuatnya gagal | T4, T7, T8; component domain sesudah T5 |
| **T11** Aplikasi contoh (A selesai 30 Desember, B 31 Desember, lihat bagian 12) | Contoh A: `specs/solutions/penjualan/behaviors/{stock,order,bill}.yaml`. Contoh B: `specs/solutions/pengadaan/procurement.domain.yaml` dan `inspection.domain.yaml` (salinan data uji ditambah label, `offers: [create]`, pemasok sebagai rujukan `external` ke `supplier.organization`, dan aksi `approve`, `send`, `receive`, `close`, `cancel` pada pembelian) | Contoh A dan B punya semua aksi yang dipakai alur dan BFF-nya | `scripts/actions.sh` (T10) untuk TMF687, 622, 678, dan kedua domain; `make ctk` pada ketiga service: hasilnya sama dengan dan tanpa `behavior` | T7 |
| **T12** Sambungan dan dokumen | `G/docs/app-contract.md` (1.7 behavior, 5 jurnal dan `undo`, 10 daftar kemampuan), `G/README.md`; `effect.Known` disambungkan ke penjaga relasi (1.T4) | `tmfgen solution` menghasilkan semuanya | Satu component dalam dua bentuk topologi: `capabilities.json` sama persis; kiriman ulang aksi yang sudah berhasil tidak ditolak penjaga, walau rujukannya sudah dihapus | tahap 1 dan 2 digabung, bersama 1.T11 |

**Urutan** menurut `06-eksekusi.md` bagian 4, jalur `s2`: T1, T8, T6, T3, T2, T4, T7, T11 (contoh A), T10, lalu T9, T5, T12. T3 menunggu 3.T2; T2 dan T4 menunggu N.2 dan 1.T1. Yang menunggu kami: 3.T6 dan 6.5 (T8), 6.3 (T7). `G/internal/gen/security.go` dan `T/component/{access,session,matrix}.go.tmpl` tidak kami ubah; 6.3 (dulu 4.T6) yang mengerjakannya.

**Yang dikerjakan uji di T10**, untuk setiap aksi di daftar, tanpa menulis test sendiri:

1. Isi database dengan `examples`, lalu simpan jawaban API untuk **semua** record component.
2. Untuk setiap status di `from`: jalankan aksi dari daftar dengan `example`-nya. Yang berubah hanya field yang ditulis aksi itu, dan event yang masuk outbox hanya yang ada di `emits`.
3. Kirim ulang dengan kunci yang sama: jawaban sama, tidak ada yang berubah lagi.
4. Jalankan pembatalannya. Record yang sudah ada sebelumnya harus **sama persis** dengan langkah 1, kecuali `lastUpdate`. Yang dibuat aksi boleh tinggal, dan hanya di resource yang memang ia buat.
5. Batalkan sekali lagi: jawaban sama.
6. Status di luar `from`, dan angka yang kurang: penolakannya sesuai, tidak ada yang berubah.
7. Untuk `subtract`: dua permintaan serentak atas jumlah terakhir.

Aksi yang isiannya tidak bisa dibuat sendiri oleh generator dan tidak punya `example` menghentikan generate.

## 7. Pengujian

**Sudah dijalankan untuk plan ini** (purwarupa sekali pakai, sudah dihapus):

| Yang diperiksa | Hasil |
|---|---|
| Setiap letak field dan nilai pilihan di `behavior.example.yaml` terhadap OpenAPI TMF687, 622, 678 | 163 letak dan 49 nilai, 0 salah. 17 kesalahan yang disengaja (`outOfStock`, tagihan `cancelled`, menjumlahkan status, data pribadi di sebutan, …) semuanya ketemu |
| Simulasi di memori: buat pesanan; pesan lalu lepas; tahan lalu kembalikan; setujui, tahan, kembalikan keduanya; batal; terbitkan lalu nota kredit; kiriman ulang; penolakan; kiriman CTK | Data kembali sama persis. Semua permintaan dan jawaban sesuai skema aslinya |
| Ke-36 pencarian dari `filters` ketiga daftar, lewat mesin penyaring Go yang ada sekarang | Hari ini tiga belum bisa: kedua `customer` dan barang pada stok. Dalam bentuk ternormalisasi kedua `customer` langsung bisa, dan barang pada stok bisa dengan sekitar 25 baris tambahan; uji penyaring yang ada tetap lulus. Nilai berisi koma dan tanda kutip aman. SQL-nya **belum dijalankan di PostgreSQL** (T4) |
| Teks permintaan yang disusun Go dan Node | Sama persis, juga bila urutan isiannya dibalik. Bedanya hanya dua karakter langka (T8) |
| Model "satu kunci, satu jawaban" (3.4) | Tanpa mengingat penolakan: ketemu pelanggaran. Dengan mengingatnya: 475 keadaan, tidak ada |
| `capabilities.example.json` terhadap skemanya, dengan ajv **dan** pustaka yang dipakai generator Go | Lolos. 14 kerusakan ditolak. Skema yang sama menerima daftar dari domain `inspection` dan API pembayaran biasa |
| Alur pertama di `flow.example.yaml` (tahap 3) terhadap daftar ketiga component | 11 langkah: semua aksi, isian, penolakan, dan field-nya ada |
| Go: record TMF622 disimpan ulang dari jawabannya sendiri; rute tambahan di gin 1.12 | Sama persis (7.689 byte, 4 baris); tidak ada rute yang bentrok |

Memeriksa ulang contoh kontrak, dari root repo:

```powershell
node -e "const f=require('fs'),A=require('./generators/node_modules/ajv/dist/2020.js').default,r=p=>JSON.parse(f.readFileSync('docs/solution-engine/kontrak/'+p)),v=new A({strict:false}).compile(r('capabilities.schema.json'));console.log(v(r('capabilities.example.json'))||v.errors)"
```

**Gate saat eksekusi.** Tetap: `make verify`, `make same-output`, dan `node generators/shared/tools/check-all.mjs`. Bertambah: golden `parts`, `scripts/actions.sh <folder>` (butuh `TEST_DATABASE_URL` ke database yang boleh dihapus), dan `node generators/shared/capabilities/check.mjs`. Jalankan satu per satu karena memorinya terbatas.

**Belum bisa diuji di komputer ini:** CTK resmi (butuh Docker; penggantinya CTK buatan generator) dan event lewat RabbitMQ sungguhan (F13).

## 8. Cara menambah kemampuan

**Aksi baru, tanpa kode.** "Sesuaikan stok" setelah hitung ulang, ditambahkan ke `behaviors/stock.yaml`. Sudah dicoba di purwarupa: 3,3 kg dikurangi 1 menjadi 2,3 kg, dan dikurangi 9 ditolak.

```yaml
- name: AdjustProductStock
  called: [creationDate]
  fields: [{ name: state, initial: inProgress, managed: true }, { name: creationDate, initial: now, managed: true }]
  actions:
    - name: adjust
      kind: create
      about: ProductStock
      label: Sesuaikan stok
      ask:
        - { name: items, label: Yang disesuaikan, at: adjustProductStockItem, of: [
            { name: stock, label: Stok barang, at: productStockTarget },
            { name: quantity, label: Tambahannya (boleh kurang dari nol), at: adjustProductStockQuantity.amount } ] }
        - { name: reason, label: Alasan, at: adjustReason }
      send: { "adjustProductStockItem[].id": "{n}" }
      to: done
      failed: { to: terminatedWithError, set: { "adjustProductStockItem[].state": terminatedWithError } }
      effects:
        - { do: add, each: adjustProductStockItem, record: item.productStockTarget, none: stock-gone, field: productStockLevel,
            amount: { from: item.adjustProductStockQuantity }, min: 0, refuse: below-zero, fill: { state: done } }
      refusals: { below-zero: Stok tidak boleh kurang dari nol, stock-gone: Catatan stoknya sudah dihapus }
      undo: { never: Buat penyesuaian baru dengan angka kebalikannya. }
```

Generate, dan aksinya muncul di daftar, di kanvas, dan di uji otomatis.

**Jenis efek baru**, misalnya `sum` untuk menjumlahkan biaya yang belum ditagih: `G/internal/gen/effect_sum.go` (arti dan pemeriksaan), `T/platform/effect/sum.go.static` (menjalankan dan membalik), satu potong `behavior.schema.json`, dua kalimat di `G/internal/capability/words.go`, dan satu aksi di `parts.behavior.yaml` supaya T10 mengujinya. Tidak ada cabang `if` di mesinnya.

## 9. Di luar lingkup

- Menjalankan alur, menampilkan daftar, dan menyimpan alur yang dipakai (tahap 3 dan 5).
- Memecah satu baris pesanan ke beberapa stok; tagihan dari biaya yang belum ditagih lewat `customerBillOnDemand` (butuh efek `sum`); melepas pemesanan yang kedaluwarsa dengan sendirinya (cukup alur berwaktu yang memanggil "Lepas stok").
- Efek ke component lain dalam satu transaksi (D8), dan membaca OpenAPI sistem luar; hanya bentuknya yang disiapkan.
- Aksi pengisian form (`start`, `fill`, `submit`, `approve`, `revise`), kata sandi, dan matriks akses: milik orang, bukan orchestrator. Alur menunggu kejadian statusnya.
- Mengubah record lewat `PATCH` sebagai langkah alur. Yang perlu diubah ditulis sebagai aksi, supaya bernama dan bisa dibatalkan.

## 10. Risiko dan pertanyaan untuk pemilik

| Risiko | Penanganan |
|---|---|
| Menulis lewat bentuk JSON membuat ulang baris daftar yang berubah; lambat untuk daftar yang sangat panjang | Batas 1.000 baris per daftar sudah ada (`T/platform/jsonx/jsonx.go.static:211-212`). T10 mencatat waktu untuk 1.000 baris; bila lebih dari 1 detik, angka ditulis langsung ke barisnya |
| Arti yang kami beri pada status TMF (misalnya `accepted` = sedang ditahan) bisa berbeda dari sistem lain | Tertulis di `behavior`, mengikuti contoh di dokumen TMF, dan bisa diubah tanpa kode |
| Nomor pesanan bisa ditebak, dan memperlihatkan jumlah pesanan | Yang menjaga isinya hak akses, bukan `id`. Polanya satu baris di `behavior` |
| `action_done` tumbuh terus | Satu baris kecil per aksi. Pembersihan ditambahkan bila perlu, tidak pernah lebih pendek dari proses terlama |
| Rujukan yang bukan `EntityRef` kehilangan `@referredType` saat disimpan (`relatedEntity` di TMF687; `S/ir/nesting.mjs:24,290`) | Tujuannya diketahui dari `references` di `solution.yaml` |

1. **Tagihan yang dibatalkan: ditutup dengan nota kredit, atau dihapus selama belum dikirim?** (Q4) Saran: selalu nota kredit. Nomornya tidak hilang dan jejaknya lengkap; contoh dibuat begitu.
2. **Bila satu dari beberapa barang kurang stoknya, apakah yang ada tetap ditahan?** (Q5) Saran: tidak. Semua atau tidak sama sekali, dan alur yang menentukan kelanjutannya.
3. **Siapa yang memeriksa nama berbahasa Indonesia?** (Q15) Saran: kami menulis drafnya, Anda memeriksa satu halaman per bagian aplikasi sebelum dipakai. Setelah itu nama hanya berubah bila Anda memintanya.

## 11. Permintaan ke tahap lain

**Tahap 1.** Nomor 1 sampai 4 sudah diterima (`01-yaml-aplikasi.md` 4.2): (1) `doc.Solution` terisi, `domain.LoadBehavior` dipanggil, dan component `openapi` ditolak sampai 3.10 dikerjakan; (2) satu baris `actions` di `plan.Parts` (paket `effect` dan `capability`, migrasi `action`, file per component), `capability.Compare` sebelum menulis, `capability.Commands()` dengan kode keluar 8, dan `names`; (3) resource yang dipakai `behavior` tidak bisa dilepas; (4) relasi diperiksa sebelum transaksi aksi dibuka, dan tidak diulang saat membatalkan. Yang baru:

5. Indeks atas letak di JSON (T2 Anda) **tidak jadi dibutuhkan**: di solution rujukan tidak lagi berupa JSON (Tahap N), dan indeksnya lewat `LookUps`, yang sudah dikenal `schema.go`.
6. Penjaga relasi (T4 Anda) sebaiknya meluluskan setiap kunci yang sudah pernah **dijawab**, juga yang ditolak. Untuk aksi, kunci itu ada di `action_done`, bukan di `idempotency_key`. Sediakan satu fungsi yang bisa diisi; kami mengisinya dengan `effect.Known` di T12, atau di T4 bila 1.T4 sudah masuk trunk. Tanpa itu, "Pesan stok" yang sudah berhasil dijawab `422` saat dikirim ulang bila barangnya sudah dihapus dari katalog, dan stoknya tertahan.
7. `T/service/action.{up,down}.sql.tmpl` (T3) dan `G/scripts/actions.sh` (T10) berada di folder Anda; isinya kami yang menulis.

**Tahap 3.** Keenam permintaan pertama sudah masuk. Yang baru:

1. Efek memakai `when/number.go` untuk menambah, mengurangi, dan membandingkan desimal. Bila pengurangan belum ada di T2 Anda, tolong disertakan.
2. `find` disusun lewat `Request` juga, dan `filters`-nya hanya mengenal "sama dengan", seperti `where` di skema Anda.
3. Pesanan sekarang bernomor. Di contoh alur, `subject` pada `make-bill` lebih jelas memakai `{start.number}` daripada `{start.customer}`, karena satu pelanggan bisa punya banyak pesanan.

**Tahap 4.** Keempat permintaan pertama sudah masuk. Yang baru:

1. Penyaring daftar di portal belum mengenal syarat tetap di dalam lingkupnya (`N/template/files/src/components/list-table/filters.ts:61-73`). `customer` membutuhkannya: `@.role=='Customer' && …` (3.11).
2. Nomor pesanan adalah `id`-nya. Uji "tidak ada teks yang memuat id" di `portal-check` perlu melewati field yang `at`-nya `id`.

**Tahap N.** Gabungan seperti `partyOrPartyRole` sebaiknya menjadi `Ref` biasa di `gen.Model`, supaya penyaring, mapper, dan mesin efek memperlakukannya seperti rujukan lain. Bila N.2 sudah membuat penyaring mengenal rujukan bertingkat, T4 kami memakainya.

**Tahap 6.** `order.productOrder.create` untuk BFF ada di `behavior.example.yaml`, dengan isian `customer`, `items` (`product`, `quantity`), dan `total`.

**Tahap 5** tidak punya permintaan yang tersisa. **Sesi induk:** `S/ir/domain.mjs` (kunci `external`, T1) belum ada di tabel pemilik file, begitu juga `specs/solutions/penjualan/behaviors/` dan `specs/solutions/pengadaan/*.domain.yaml` (T11).

## 12. Perubahan saat eksekusi

- **Uji PostgreSQL T4 (29 Desember): `scripts/parts.sh`.** Uji deadlock, penyaring, dan nomor dari bagian 5 ditulis sebagai skenario `scenarios/parts/records_test.go` di atas golden `parts`: 20 pesanan dan 20 pelepasan serentak atas dua stok dengan urutan barang terbalik (`pg_stat_database.deadlocks` tetap, stok berakhir 980), pelanggan pesanan dan barang di rak yang dua rujukan jauhnya (termasuk `PATCH` yang mengganti pelanggan, `filter=` yang tidak dikenal dijawab `400`, dan `EXPLAIN` memakai indeks rujukannya), serta 20 nomor serentak dengan sebagian `id` pilihan klien.
- **Putaran pertama mesin efek tidak lagi menolak.** Uji itu menemukan pesanan yang ditolak `too-few` padahal stoknya 1000. Putaran pertama `carryOut` membaca tanpa kunci, dan di bentuk normal ketiga satu record dibaca dengan beberapa query, sehingga ia bisa melihat stok yang sedang diganti orang lain sebagai 0. Sekarang putaran itu hanya menebak (`Work.Guess`): bila menemui penolakan, semua record yang sudah dibacanya ikut dikunci, dan hanya putaran kedua, saat semuanya sudah dikunci, yang boleh menolak.
- **T10 (30 Desember): uji tiap aksi tanpa ditulis tangan.** Ujinya satu file untuk seluruh solution, `test/integration/actions_test.go` (`TestEveryAction`), bukan satu per component: ia memakai `setup` bersama dan semua component sekaligus. Dari daftar kemampuan ia mengambil contoh, permintaan, `emits`, dan pembatalnya; dari generator (`Component.Writes`) ia mendapat atribut teratas yang boleh diubah per resource, resource yang boleh bertambah record, status awal yang boleh, kolom statusnya, dan jumlah yang dikurangi beserta batas bawahnya. Setiap aksi mulai dari contoh, lalu diperiksa: hanya yang ditulis yang berubah dan hanya event di `emits` yang masuk outbox; kiriman ulang, kiriman kembar serentak, dan kiriman ulang setelah jurnal dimundurkan 30 hari mendapat jawaban pertama tanpa mengubah apa pun; pembatalan mengembalikan record yang sudah ada (juga aksi, aksi, batal, batal), dan pembatalan kedua mendapat jawaban yang sama; status di luar `from` ditolak, dan permintaan yang sama tetap ditolak setelah statusnya dikembalikan; record yang diubah orang sesudah aksi tidak dibatalkan (`changed-since`); jumlah terlalu besar ditolak dan tidak mengubah apa pun, juga bila hanya baris terakhir yang kebesaran; dua permintaan serentak untuk sisa terakhir, 50 putaran, tepat satu berhasil dan stok tidak pernah di bawah batasnya. Di `parts` 6 aksi diuji penuh, `release` dan `withdraw` sebagai pembatal `book` dan `issue`. Sembilan kerusakan yang disengaja semuanya ketemu: `approve` menulis `category`, `book` menambah alih-alih mengurangi, daftar `close` melupakan satu event, `release` tidak mengembalikan apa-apa, pembatalan tanpa memeriksa perubahan, penolakan tidak diingat, jurnal dilupakan setelah seminggu, record tidak dikunci, dan dua kiriman berkunci sama tidak pernah bertemu. Generate berhenti untuk aksi yang meminta lebih dari recordnya tanpa `example`, kecuali ia pembatal aksi lain; karena itu `cancel` di fixture `shop` diberi contoh. Belum: jalan lancar pada ketiga component Penjualan dan klien TMF yang memesan barang yang tidak ada (T11), aksi component domain (sesudah T5).
- **T7 (30 Desember): `GET /<basePath>/capabilities` yang tersaring.** Rutenya ada di app solution (`T/service/solution/internal/app/capabilities.go.tmpl`, satu handler untuk semua component yang dilayani proses itu), bukan satu template per component: tidak ada yang ditambah per component, dan rutenya di balik penjaga yang sama, sehingga pemanggil tak dikenal mendapat `401`. Isinya `capability.List.Serve`: daftar disaring dengan hak pemanggil, `ETag` dari isi yang tersisa, `Cache-Control: private, no-cache`, dan `If-None-Match` yang sama dijawab `304`. Aturan pencarian diubah: pencarian ditawarkan bila pemanggil boleh membaca resource-nya **dan** punya hak pencarian itu, karena yang ditemukan diceritakan dalam field resource itu (3.8); Go dan `rules.mjs` diubah bersama, contoh bersamanya kini 44. Di solution, resource beralamat `/capabilities` ditolak saat generate. Diuji di `parts` (`scenarios/parts/capabilities_test.go`): kunci dengan semua hak melihat semuanya dan tag-nya sendiri mendapat `304`; orang yang hanya boleh membaca rak dan memesan melihat persis `book` dan `release`, raknya, empat event, dan pencariannya; yang tanpa hak tidak melihat apa pun. Demo tidak punya daftar, jadi tanpa rute ini. Belum: keluaran stok yang sama persis dengan contoh kontrak (sesudah T11).
- **T11 (30 Desember): behavior Penjualan.** `specs/solutions/penjualan/behaviors/{stock,order,bill}.yaml`, dipisah dari `kontrak/behavior.example.yaml`. `scripts/actions.sh --penjualan` membuat stok, pesanan, dan tagihan (TMF687, 622, 678) dengan tmfgen, lalu menjalankan uji tiap aksi di PostgreSQL: `reserve`, `create`, `hold`, `approve`, `cancel`, dan `issue` lulus; `release` dan `withdraw` diuji sebagai pembatalnya. Uji itu menemukan bahwa record dan baris yang dibuat efek tidak diberi `@type`, padahal TMF v5 mewajibkannya: `hold` (baris `note`) dan `issue` (`AppliedCustomerBillingRate`) ditolak `400`. Sekarang efek `create` memberi record nama resource-nya, dan `append` memberi baris kelasnya bila spec mewajibkannya, seperti permintaan dari daftar kemampuan. Uji tiap aksi bertambah satu langkah: klien TMF yang meminta terlalu banyak tanpa `Prefer: handling=strict` mendapat `201` dengan record berstatus gagal (`terminatedWithError` di stok), dan selain itu tidak ada yang berubah; status gagal yang sengaja dikeliru ketemu. `scripts/ctk-same.sh` menjalankan CTK ketiga component terhadap service dengan dan tanpa behavior: kode jawaban dan assertion yang lulus atau gagal sama persis (order 36, stock 90, bill 39 assertion). Bedanya hanya id: dengan behavior pesanan bernomor `ORD-…`. Delapan assertion order gagal di kedua jalan, karena payload CTK untuk `CancelProductOrder` merujuk pesanan yang tidak ada (`422`). `npm install` CTK buatan generator gagal di npm 7 ke atas, karena `newman-reporter-html` masih meminta newman 4; diperbaiki 31 Desember dengan `overrides` di `ctk/package.json` (dibaca npm 8.3 ke atas), satu-satunya file yang berubah untuk semua service yang punya CTK. Dijaga `be-nest/tools/ctk-install-check.mjs` di `check-all`, dan `ctk-same.sh` kini memasang newman dari `package.json` CTK itu sendiri. Contoh B (pengadaan) tetap ditunda (E1).
- **T9 (30 Desember): membandingkan versi.** `capability.Diff(lama, baru)` di `G/internal/capability/diff.go`, disalin apa adanya ke `T/platform/capability/` beserta test-nya, jadi tahap 3 juga bisa memakainya. Yang tidak disebut tabel 3.9 diputuskan begini. **Merusak** juga: isian, penolakan, atau saringan pencarian yang hilang; `kind` aksi yang berubah; rujukan yang menuju resource lain; `states` yang hilang; isian yang menjadi wajib, atau kehilangan `default` padahal wajib; isian yang tidak lagi menerima nilai di luar pilihannya; component yang dilepas; aksi `retired` yang dihapus (alur yang masih memakainya tetap rusak, jadi langkah terakhir 3.9 memakai `--accept-breaking` setelah `diff --used` menunjukkan tidak ada yang memakainya). **Perlu dilihat** juga: `to`, `emits`, `call`, `basePath`, `eventType`, `exchange`, `at`, `nameField`, `personal`, `hidden` atau `retired` yang baru, `states.field`, teks yang menjadi pilihan terbuka atau sebaliknya, dan anggota yang tidak dikenal. **Aman** juga: batas yang melonggar, isian yang tidak wajib lagi, `never` yang menjadi bisa dibatalkan. `states.moves` tidak dibandingkan sendiri karena turunan `from`, `to`, dan `does`. Perintahnya di `G/internal/cli/capabilities.go`, bukan di paket yang disalin ke service: `tmfoda capabilities diff <lama> <baru> [--used f] [--json] [--key-env API_KEY]` (file, atau alamat service beserta basePath-nya; kode keluar 8 bila ada yang merusak), `check` (skema dan nama yang saling menunjuk di dalam daftar; kode 9), dan `names <spec>` (yang kurang, sebagai names/v1). `--used` memakai bentuk jawaban `GET /catalog/used`, ditambah `flows` per alur supaya perubahan bisa menyebut alurnya; yang tampil hanya perubahan atas yang dipakai. Generate (`tmfoda solution`, `tmfgen solution plan|generate`) membandingkan setiap daftar baru dengan yang ada di folder hasil sebelum menulis apa pun, juga saat percobaan kering, dan berhenti dengan kode 8 kecuali `--accept-breaking`. Nama yang tidak bisa disembunyikan menghentikan generate dengan kode 9, disebut sekaligus: resource, status dan setiap nilainya (kecuali disembunyikan dengan `hidden`), dan nilai pilihan isian wajib; component domain menyusul T5. Demo, `refs`, `parts`, dan stok, pesanan, serta tagihan Penjualan tetap ter-generate, dan ketiga daftar Penjualan lolos `capabilities check`. Bila seluruh TMF620 dipakai, `ExportJob`, `ImportJob`, dan `ProductCatalog` harus diberi nama lebih dulu (`tmfoda capabilities names` mencetaknya). Belum: `tmfgen` belum menampilkan peringatan backend (yang perlu dilihat hanya tampil di keluaran `tmfoda solution` dan `--json`).
- **T12, bagian pertama (30 Desember): kunci aksi di penjaga relasi, dan dua bentuk topologi.** Penjaga relasi (1.T4) hanya mengenali kunci `POST` biasa di `idempotency_key`; `POST` yang menjadi aksi (misalnya pesanan dengan behavior Penjualan) menyimpan kuncinya di jurnal, jadi kirimannya yang diulang sesudah pelanggannya dihapus ditolak `422`. Sekarang `keysKept` (`T/service/solution/internal/app/references.go.tmpl`) juga bertanya `effect.Known` dengan pemanggil yang sama, bila solution punya aksi. `scripts/references.sh` kini memberi component order behavior Penjualan, sehingga skenario lama "kiriman yang sama sesudah record yang disebutnya hilang" menguji jalur aksi; tanpa perbaikan ini ia gagal di kedua bentuk. Skrip yang sama membuat solution yang sama dengan `topology: per-component` dan memeriksa bahwa setiap `capabilities.json` sama persis di kedua bentuk. Sisa T12: `app-contract.md` (1.7, 5, 10) dan README sesudah T5, dan uji utuh bersama 1.T11.
- **T5 (30 Desember): aksi YAML domain.** Di dalam solution aksi domain tetap di jalurnya (`T/resource/actions.go.tmpl`), tetapi mencatat ke `action_done` alih-alih kunci 24 jam: satu kunci satu jawaban selamanya, penolakan `409` yang ber-`problem` diingat bersama kuncinya, dan jawaban membawa `X-Action-Id` (`T/platform/effect/journal.go.static`: `NewStep`, `Claim`, `Done`, `Refused`, `Take`, `Later`). Pembatalan `auto` = `POST /<koleksi>/{id}/<aksi>/undo` dengan `done`: atribut teratas yang diubah (`effect.Changes`) dikembalikan lewat `Given`/`Apply` aksi itu sendiri, jadi riwayat, audit (`undo<Aksi>`), dan event mencatatnya; `Records.Save` mesin tidak bisa menulis atribut `managed`. Ditolak `changed-since` bila sudah diubah lagi, atau bila aksi atas record itu yang selesai kemudian masih berlaku (urutannya `clock_timestamp()` saat `Done`). `kind: copy` dan aksi yang mengubah record lain (pekerjaan yang dilepas, tinjauan akses) bawaannya `never`. YAML domain kini menerima `undo`, `hint`, `refusals`, `example`, dan `retired` pada aksi. Aksi yang hanya mengubah recordnya sendiri dan bukan soal hak akses masuk daftar kemampuan (`gen.Doing.Step`; copy sebagai `create`), dan nama field domain = label atau nama atributnya, jadi tidak ada yang dikarang. Jurnal menjadi bagian `journal` (paket effect, nomor, migrasi `action`). Demo golden kini punya daftar kedua domainnya, dan uji tiap aksi menguji `assign`, `cancel`, dan `newVersion`; dua kerusakan sengaja (penolakan tidak diingat, pembatalan tanpa `changed-since`) ketemu. Skenario baru `scenarios/solution/steps_test.go`, dalam satu dan tiga proses: tetapkan petugas lalu kembalikan, batalkan pemeriksaan lalu kembalikan, riwayat dan audit mencatat keempatnya, kunci yang sama, kunci dengan isi lain (`422`), urutan pembatalan, pembatalan dua kali, `changed-since`. Belum: `effects` dan `offers: [create]` lewat mesin (perlu kunci itu di skema domain, tampilan `ir.Behavior` dari domain, dan `records.go` cabang domain yang menulis atribut `managed` lewat `Given`/`Apply`); ditemukan juga bahwa `runSeed` membuka pool database yang tidak ditutup, sehingga satu jalan penuh `solution.sh` memakai hampir semua koneksi PostgreSQL.
- **T12, uji utuh (30 Desember).** Di aplikasi Penjualan (1.T11), pesanan dan pemesanan stok yang dikirim ulang sesudah pelanggan dan barangnya dihapus dijawab seperti pertama kali dan tidak mengubah tabel apa pun, dalam satu proses maupun terpisah. Dengan ini T12 selesai. Sejak 31 Desember penjaga itu juga memeriksa alamat aksi, dan `effect.Known` membedakan kunci menurut aksinya (01-yaml-aplikasi.md bagian 12).
- **T5, bagian terakhir (31 Desember): `effects` dan `offers: [create]` di YAML domain.** Aksi domain yang punya `effects`, dan "Buat <nama>" dari `offers: [create]`, dijalankan mesin efek (`G/internal/gen/steps_effect.go`); aksi domain lain tetap di jalurnya. Keterangannya diperiksa kode yang sama dengan `behavior`. Cara menulisnya ke record berbeda: `records.go` domain menulis lewat `Apply` milik aksi, jadi atribut `managed`, riwayat, audit, dan event ikut, termasuk baris daftar. Mengapa sebuah record ditulis (nama aksi, alasan) sampai ke sana lewat `effect.WhyOf`; record lain yang ikut berubah dicatat sebagai `update` atau `create`. Yang diputuskan:
  - `ask` domain boleh punya `type` (dengan `label`, `help`, `min`, `max`, `maxLength`): isian lepas, bukan atribut, hanya untuk `effects` sebagai `ask.<nama>`. Portal menampilkannya sebagai isian biasa.
  - `offers: [create]` meminta setiap atribut yang boleh dikirim, kecuali file dan JSON bebas. Contohnya diambil dari contoh pertama; teks yang `unique` diberi akhiran `-2`. Pembatalnya `POST /<koleksi>/{id}/create/undo`, yang menghapus record itu bila belum diubah orang dan menjawab `{ id, href }`. Tanpa operasi hapus: `never`.
  - Hak atas aksi mencakup akibatnya. Batas data pemanggil (`visible`) diperiksa pada record yang ia sebut: di luar jangkauannya dijawab `404`.
  - Efek tidak boleh menulis record hak akses, tinjauan akses, riwayat, audit, dan record yang perubahannya melepas pekerjaan orang. `kind: copy` tidak bisa punya `effects`. Service sendiri dengan `effects` ditolak saat generate, tidak diabaikan.
  - Rujukan domain dibandingkan menurut id-nya saat dibatalkan, karena namanya dibaca dari record tujuannya dan bisa sudah berganti.
  - Di luar `each`, `item` berarti atribut bernama `item` bila ada.
- **Ujinya.** Domain contoh baru `depot.domain.yaml` (barang, kiriman, pengambilan, keluar masuk) menjadi component keenam di golden demo, dan pemeriksaan di demo mendapat aksi `replace` yang membuat pemeriksaan baru. `scenarios/solution/effects_test.go`, dalam satu dan tiga proses: terima lalu kembalikan, ambil semua baris atau tidak satu pun, dua orang berebut sisa terakhir, buat record lalu batalkan, jangkauan hak, riwayat dan audit. `scripts/actions.sh --demo` menjalankan uji tiap aksi atas kedua domain: sepuluh aksi lulus. Uji itu menemukan dua kekurangan generator yang juga berlaku untuk TMF: daftar yang boleh diubah sebuah aksi melupakan atribut yang ditanyakannya, dan melupakan `fill` pada efek `create` dan `append`.
- **Yang belum:** API tiruan portal (`dev:mock`) tidak menjalankan `effects` domain, hanya perubahan recordnya sendiri; uji "terlalu banyak" dilewati bila jumlahnya ada di record dan bukan di isian (skenario depot mengujinya).
- **T11, contoh B (31 Desember), dan yang ditambahkan ke YAML domain untuknya:**
  - `references: { external: true }`: rujukan ke record component lain. Yang menyebut miliknya siapa adalah `references` di `solution.yaml`, dan `check` menolak bila belum ditulis. Diperiksa penjaga relasi seperti rujukan TMF; di portal dipilih dengan namanya, menjadi tautan, dan memberi tab di halaman pemiliknya.
  - `editable: [<status>]`: `PATCH` dan `DELETE` hanya dalam status itu, selain itu `409` `status`, dan tombolnya tidak ditawarkan. Dipakai pembelian, yang sesudah diajukan hanya boleh diubah bila diminta diperbaiki.
  - `initial: now` untuk waktu yang diisi service.
  - Record yang dibuat lewat `offers: [create]` diperiksa seperti aksi, juga pada `POST` biasa. Sebelumnya pembelian tanpa barang diterima.
- `scripts/actions.sh --app <nama>` menjalankan uji tiap aksi atas aplikasi contoh yang utuh.
