# Alur dan API orchestrator (v1)

Pemilik: tahap 3. Dipakai tahap 4 (pemantauan, daftar tugas) dan tahap 5 (kanvas). Bentuk alur: `flow.schema.json`, contohnya `flow.example.yaml`. Alasan rancangannya: `../03-mesin-alur.md`. Isi aksi dan kejadian yang bisa dipilih: `capabilities.schema.json` (tahap 2).

Alamat relatif terhadap `/<basePath orchestrator>` (bawaan `/api/<id component>/v1`). Contoh JSON di sini dipersingkat; `…` berarti isinya dipotong.

## 1. Arti isi alur

**Jalur** menunjuk sebuah isian. Namanya nama di daftar kemampuan (`capabilities`), bukan nama di spec TMF.

| Jalur | Isinya |
|---|---|
| `start.x` | Yang memulai proses: record dari kejadian, atau isian yang ditanyakan. `start.by` = orang yang membuatnya, bila diketahui |
| `steps.<langkah>.x` | Hasil langkah: `record.x` dan keluaran lain dari aksi; isian record itu sendiri dari `find` (`take: one`) dan `waitEvent`, dan `steps.<langkah>` tanpa isian = record itu; `rows` dari `find` (`take: list`); `outcome`, `by`, `note`, `at` dari persetujuan; `outcome` dari alur lain |
| `item.x` | Baris yang sedang dikerjakan, di dalam `each`, `some`, `every`, dan `none` |
| `event.x` | Kejadian yang sedang dinilai, di `match` dan `when` milik `stop` dan `waitEvent` |
| `run.number`, `run.startedAt`, `now` | Proses ini, dan waktu sekarang |

Melewati daftar berarti semua barisnya. `take` memilih satu: `first`, `last`, `count`, `sum`, `min`, `max`.

**Syarat.** `all` dan `any` boleh berlapis. `some`, `every`, `none` menilai setiap baris daftar dengan `where`; daftar kosong tidak memenuhi `some` maupun `every`.

| Pembanding | Untuk | Arti |
|---|---|---|
| `filled: true` / `false` | semua | Ada isinya atau tidak. Kosong = tidak ada, `null`, hanya spasi, daftar tanpa isi |
| `is`, `isNot`, `in`, `notIn` | pilihan, teks, angka, ya/tidak, referensi | Teks dibanding persis, huruf besar dibedakan. Referensi dibanding id-nya |
| `contains` | teks, daftar | Teks memuat potongan ini; daftar memuat nilai ini |
| `atLeast`, `atMost`, `moreThan`, `lessThan`, `between` | angka, uang, jumlah bersatuan | `between` memasukkan kedua batasnya |
| `before`, `after`, `on` | tanggal, waktu | Bila salah satunya tanggal, yang dibanding tanggalnya di zona waktu aplikasi |

1. Isian yang kosong hanya memenuhi `filled: false`. Ia juga tidak memenuhi `isNot` dan `notIn`.
2. Angka dihitung sebagai desimal tepat: `0.1 + 0.2 + 0.7` sama dengan `1`.
3. Uang dan jumlah dibanding angkanya. Batasnya sebaiknya ditulis dengan satuan: `atLeast: { value: { value: 10000000, unit: IDR } }`. Bila kedua sisi punya satuan dan satuannya berbeda, syaratnya **tidak bisa dinilai**. Begitu juga angka yang bukan angka, waktu yang bukan waktu, dan beberapa nilai tanpa `take`.
4. Semua bagian dinilai. Satu saja tidak bisa dinilai, seluruh syarat tidak bisa dinilai, dan proses berhenti menunggu orang (`unclear`). Mesin tidak menebak.

Aturan ini sama di service dan di browser, dan dijaga `generators/shared/flow/vectors.json`.

## 2. Yang berlaku di semua permintaan

- **Bentuk kesalahan** sama dengan service lain: `{ code, reason, status, message, problem, errors: [{ path, code, params, message }] }`. Kata-kata untuk tiap `problem` dan `code` ada di portal.
- **`Idempotency-Key`** diterima setiap `POST`. Kiriman ulang dengan kunci dan isi yang sama mendapat jawaban yang sama.
- **`ETag` dan `If-Match`** pada draf, proses, dan tugas. Versi yang sudah lama dijawab 412, `problem: changed`. `GET` dengan `If-None-Match` dijawab 304 bila belum berubah, juga untuk `GET /catalog`.
- **Halaman**: `offset`, `limit`, dan kepala `X-Total-Count`. Yang terbaru lebih dulu.
- **Orang** selalu `{ "id", "name" }`. **Record** selalu `{ "resource", "id", "name" }`. Yang ditampilkan `name`, `title`, atau `number`; `id` hanya untuk membuat tautan.
- **Isian** yang ditampilkan berbentuk `{ "title", "type", "value" }`, dengan `type` dari daftar kemampuan. Yang kosong tidak dikirim.

| `type` | `value` |
|---|---|
| `text`, `number`, `integer`, `boolean`, `date`, `time`, `datetime` | Apa adanya |
| `choice` | `{ "value": "acknowledged", "title": "Diterima" }` |
| `money`, `quantity`, `period` | `{ "value", "unit" }`, `{ "amount", "units" }`, `{ "startDateTime", "endDateTime" }` |
| `reference`, `record` | `{ "resource": "party.organization", "id": "org-7", "name": "Toko Maju" }`. `resource: null` = pemiliknya tidak ada di aplikasi ini, jadi tanpa tautan |
| `list` | Daftar baris. Satu baris adalah daftar isian, dengan urutan yang sama di setiap baris (contohnya di bagian 5). Paling banyak 50 baris; sisanya dihitung di `more`, di sebelah `value` |

Isian yang ditandai `personal` di daftar kemampuan hanya dikirim di tugas, kepada orang yang harus memutuskannya. Di proses bentuknya `{ "title", "type", "personal": true }`, tanpa `value`.

| Izin | Untuk |
|---|---|
| `flow:flow:read` | Melihat alur, versi, dan daftar kemampuan |
| `flow:flow:update` | Membuat alur, menyunting, memeriksa, dan mencoba draf |
| `flow:flow:publish` | Menerbitkan, menjeda, dan melanjutkan alur |
| `flow:run:read` | Melihat proses dan riwayatnya. Tanpa izin ini, ringkasan proses sebuah record tetap terbaca oleh yang boleh membuka record itu (bagian 4) |
| `flow:run:start` | Memulai proses, dan melihat alur yang bisa dimulai (bagian 3) |
| `flow:run:handle` | Mengulang, melewati, membatalkan proses; mengalihkan tugas; menangani kejadian yang gagal |

Daftar tugas tidak butuh izin sendiri: setiap orang hanya melihat dan memutuskan tugasnya. `flow` di depan izin adalah id component orchestrator di `solution.yaml`.

Daftar yang sama untuk generator (`generators/shared/flow/access.json`). Tahap 1 memakainya untuk memeriksa `identity.grants`, tahap 4 untuk baris orchestrator di matriks hak. `rights` diberikan lewat `read` dan `update`, misalnya `read: [flow.run]`; `actions` satu per satu lewat `do`, misalnya `do: [flow.run.handle]`.

```json
{ "resources": [
  { "name": "flow", "title": { "id": "Alur", "en": "Flows" }, "rights": ["read", "update"],
    "actions": [{ "name": "publish", "title": { "id": "Terbitkan alur", "en": "Publish flows" } }] },
  { "name": "run", "title": { "id": "Proses", "en": "Processes" }, "rights": ["read"],
    "actions": [{ "name": "start", "title": { "id": "Mulai proses", "en": "Start processes" } }, { "name": "handle", "title": { "id": "Tangani proses", "en": "Handle processes" } }] } ] }
```

## 3. Alur dan versinya

| Permintaan | Guna |
|---|---|
| `GET /flow` · `GET /flow/{id}` | Daftar alur, atau satu alur. Saringan: `origin=yaml` (alur bawaan aplikasi, yang bisa disalin sebagai contoh), `start=manual`, `event=<nama kejadian>`, dan `q` (kata di judul atau penjelasan) |
| `POST /flow` | Alur baru: `{ title, from }` dengan `from` = `"empty"` atau `{ "flow", "version" }`. 201 |
| `GET /flow/{id}/draft` · `PUT` · `DELETE` | Membaca, menyimpan, dan membuang draf |
| `POST /flow/{id}/draft/check` | Memeriksa. Tanpa isi: draf yang tersimpan. Dengan `{ document }`: yang belum disimpan |
| `POST /flow/{id}/draft/try` | Uji coba tanpa mengubah data |
| `POST /flow/{id}/publish` | Menerbitkan draf, atau kembali ke isi versi lama. 201 |
| `GET /flow/{id}/version` · `GET /flow/{id}/version/{n}` | Riwayat versi; satu versi beserta `document` |
| `GET /flow/{id}/version/{n}/export` | Versi itu sebagai YAML untuk git (`application/yaml`) |
| `POST /flow/{id}/pause` · `/resume` | Menjeda proses baru, dan melanjutkannya |
| `GET /catalog` | Bahan untuk menyusun alur |
| `GET /catalog/used` | Aksi, kejadian, pencarian, dan isian yang dipakai versi yang berlaku atau yang masih dijalankan, untuk `tmfoda capabilities diff --used` |

**`GET /flow`**

```json
[{ "id": "pesanan-sampai-tagihan", "title": "Pesanan sampai tagihan", "description": "Menahan stok, …", "origin": "yaml",
   "state": "active", "start": { "kind": "event", "title": "Pesanan dibuat", "event": "order.productOrder.created", "about": "order.productOrder", "conditional": true, "ask": null },
   "version": { "number": 3, "source": "canvas", "note": "Batas jadi 10 juta", "publishedAt": "2026-12-20T03:00:00Z", "publishedBy": { "id": "usr-sari", "name": "Sari" } },
   "draft": { "basedOn": 3, "changedAt": "2026-12-26T02:10:00Z", "changedBy": { "id": "usr-budi", "name": "Budi" } },
   "offered": { "number": 4 },
   "runs": { "held": 0, "running": 4, "waiting": 12, "attention": 1, "undoing": 0 }, "problems": [] }]
```

| `state` | Arti |
|---|---|
| `draft` | Belum pernah terbit |
| `active` | Menerima proses baru |
| `paused` | Dijeda: kejadian tetap dicatat, prosesnya ditahan (`held`) |
| `broken` | Versi yang berlaku memakai aksi atau kejadian yang sudah tidak ada; `problems` menyebutnya |

`draft: null` = tidak ada draf yang berbeda dari versi yang berlaku. `offered` = versi baru dari YAML yang belum dipakai karena alurnya pernah diubah di kanvas.

**Bagi yang hanya boleh memulai** (`flow:run:start` tanpa `flow:flow:read`), `GET /flow` hanya memuat alur `active`, dan hanya isian ini:

```json
[{ "id": "periksa-barang", "title": "Pemeriksaan barang", "description": null, "state": "active",
   "start": { "kind": "manual", "title": null, "event": null, "about": "procurement.purchaseOrder", "conditional": false,
     "ask": [{ "name": "order", "type": "reference", "to": "procurement.purchaseOrder", "title": "Pesanan", "required": true }, { "name": "sku", "type": "text", "title": "Kode barang", "required": true }] } }]
```

- `ask` = yang ditanyakan, menurut urutannya di form. Untuk memulai dari sebuah record, isi lebih dulu isian yang `to`-nya resource record itu.
- Alur yang berjalan menurut jadwal: `{ "kind": "schedule", …, "schedule": { "every": "week", "on": ["mon"], "at": "07:00" }, "nextAt": "2027-01-04T00:00:00Z" }`. `nextAt: null` = dijeda.
- `conditional: true` = ada syarat mulai (`start.when`), jadi tidak setiap record mendapat proses. Portal tidak menyebut "prosesnya belum dimulai" untuk alur seperti ini.

**`GET /flow/{id}/draft`** → 200, `ETag: "7"`. Alur tanpa draf menjawab isi versi yang berlaku dengan `ETag: "0"`, jadi penyimpanan pertama memakai `If-Match: "0"`.

```json
{ "document": { "apiVersion": "flow/v1", "kind": "Flow", "name": "pesanan-sampai-tagihan", "steps": [ … ], "view": { "straight": { "big-order": "otherwise" } } },
  "basedOn": 3, "newest": 3, "changedAt": "2026-12-26T02:10:00Z", "changedBy": { "id": "usr-budi", "name": "Budi" } }
```

**`PUT /flow/{id}/draft`** dengan `{ "document": { … } }` → 200 `{ "differs": true, "problems": [ … ] }` dan `ETag` baru. Draf yang belum lengkap tetap disimpan; hanya yang tidak sesuai skema yang ditolak (400 `shape`). Perubahan yang hanya di `view` tersimpan tanpa membuat draf baru (`differs: false`).

**`POST /flow/{id}/draft/check`**

```json
{ "ok": false, "problems": [
  { "step": "make-bill", "field": "input.customer", "code": "input-required", "level": "error", "params": { "title": "Pelanggan" } },
  { "step": "big-order", "field": "branches.0.when", "code": "maybe-empty", "level": "warning", "params": { "title": "Nilai pesanan" } } ] }
```

`step: null` = tentang alurnya. `field` = letaknya di dalam langkah. Kodenya di bagian 6. Hanya `error` yang menghalangi penerbitan.

**`POST /flow/{id}/draft/try`**. Dengan `document`, yang dicoba adalah isi yang belum disimpan. Contoh awal dikirim klien, jadi service tidak membaca record apa pun. `answers` menjawab yang tidak bisa diketahui: hasil aksi, keputusan orang, dan kejadian yang ditunggu. Yang tidak dijawab memakai contoh dari daftar kemampuan dan dianggap berhasil.

```json
{ "start": { "id": "ord-1", "state": "acknowledged", "orderTotalPrice": [ … ] },
  "answers": { "reserve": { "refused": "not-enough" }, "approve": { "outcome": "approved" }, "arrive": { "event": { "status": "received" } }, "revised": { "overdue": true } } }
```

```json
{ "end": { "step": "held", "title": "Pesanan ditahan", "as": "stopped" }, "problems": [],
  "steps": [
    { "step": "reserve", "title": "Pesan stok", "type": "action", "result": "refused", "refused": { "code": "not-enough", "title": "Stok tidak cukup" },
      "input": [{ "title": "Barang", "type": "list", "value": [ … ] }], "after": "PT0S", "next": "hold-order" },
    { "step": "hold-order", "title": "Tahan pesanan karena stok kurang", "type": "action", "result": "done", "input": [ … ], "output": [ … ], "after": "PT0S", "next": "held" } ] }
```

`after` = waktu sejak proses dimulai (misalnya `P1D` setelah persetujuan yang tidak dijawab). Pada syarat ada `chose`, sama seperti di `GET /run/{id}`. Bila sebuah langkah tidak bisa dijalankan, `end` bernilai `null` dan `problems` menyebut sebabnya.

- `start` = record seperti dijawab API component-nya, bukan dengan nama di daftar kemampuan. Untuk alur yang dimulai orang: jawaban atas `ask`.
- Langkah selesai (`end`) tidak ada di `steps`; ia disebut di `end.step`. `end.as: undone` dengan `end.step: null` = semuanya dikembalikan, dan alurnya tidak menuju ke mana pun sesudah itu.
- Pada persetujuan ada `outcome: { "id", "title" }`, di dalam `each` ada `row`, dan `kind: undo` = langkah itu dikembalikan, dengan judul pembatalannya.
- `problems` memuat kode bagian 6, atau kode bagian 8 bila prosesnya akan menunggu orang (`no-answer`, `chosen`).

**`POST /flow/{id}/publish`** dengan `If-Match` draf, dan `{ "note": "Batas jadi 10 juta" }` → 201 berisi versi. `{ "version": 2, "note": "…" }` menerbitkan lagi isi versi 2 sebagai versi baru; draf yang sedang disusun tetap ada. Bila ada versi yang lebih baru daripada yang disunting, 409 `behind`; kirim `"over": 4` untuk tetap menerbitkan di atas versi 4. Proses yang sedang berjalan tetap memakai versinya.

```json
{ "number": 4, "source": "canvas", "note": "Batas jadi 10 juta", "publishedAt": "2026-12-26T03:00:00Z", "publishedBy": { "id": "usr-sari", "name": "Sari" }, "runs": 0, "warnings": [ … ] }
```

**`POST /flow/{id}/resume`** dengan `{ "held": "start" }` memulai semua yang ditahan; `{ "held": "drop", "reason": "…" }` membuangnya, juga jadwal yang terlewat selama dijeda. Tanpa isi: `start`.

**`GET /catalog`** → `ETag`. `components` berisi file `capabilities/v1`, dikurangi yang tidak boleh dijalankan orchestrator dan yang tidak boleh dilihat pemanggil.

```json
{ "components": [ { "component": "stock", "title": "Stok", … } ],
  "flows": [ { "id": "periksa-barang", "title": "Pemeriksaan barang", "ask": [{ "name": "order", "type": "reference", … }] } ],
  "roles": [ { "id": "manajer-penjualan", "title": "Manajer penjualan" } ],
  "steps": [ { "type": "wait", "title": "Tunggu waktu", "hint": "Berhenti selama waktu tertentu.", "icon": "Hourglass", "group": "wait",
    "parts": [{ "at": "for", "kind": "span", "title": "Berapa lama", "required": true }], "exits": [{ "at": "next", "main": true }], "says": "Tunggu {for}" } ],
  "limits": { "steps": 100, "rows": 200, "retry": "30d", "wait": "365d" } }
```

`steps` menjelaskan setiap jenis langkah sebagai data, supaya kanvas bisa menggambar jenis baru tanpa kode. `parts[].kind`: `text`, `value`, `rows`, `when`, `branches`, `outcomes`, `who`, `span`, `event`, `action`, `find`, `flow`, `choice`, `switch`.

## 4. Proses

| Permintaan | Guna |
|---|---|
| `GET /run` | Daftar. Saringan: `flow`, `status` (boleh beberapa, dipisah koma), `about=<component>.<resource>/<id>`, `mine=true`, `q` (nomor atau nama), `from`, `until`. Proses yang selesai membawa `ended`, seperti di `GET /run/{id}` |
| `POST /run` | Memulai. 201 |
| `GET /run/{id}` | Satu proses lengkap |
| `GET /run/{id}/log` | Riwayat: siapa atau apa melakukan apa, kapan |
| `POST /run/{id}/retry` · `/skip` · `/cancel` | Menangani proses. Jawabannya sama dengan `GET /run/{id}` |

| `status` | Arti |
|---|---|
| `held` | Ditahan: alurnya dijeda, atau proses yang berjalan sudah terlalu banyak |
| `running` | Ada langkah yang sedang dikerjakan mesin |
| `waiting` | Menunggu orang, waktu, atau kejadian |
| `attention` | Berhenti dan perlu ditangani orang |
| `undoing` | Sedang membatalkan |
| `completed` | Selesai. `ended.as: stopped` bila berakhir di langkah selesai yang berarti berhenti |
| `undone` | Dibatalkan; yang sudah dikerjakan dikembalikan. `ended.left` menyebut yang tidak bisa dikembalikan |
| `cancelled` | Dihentikan orang tanpa mengembalikan apa pun |

**`GET /run`**

```json
[{ "id": "0197f1c2-6b1e-7c40-9d55-0a1b2c3d4e5f", "number": 1042, "flow": { "id": "pesanan-sampai-tagihan", "title": "Pesanan sampai tagihan", "version": 3 },
   "about": { "resource": "order.productOrder", "id": "ord-1", "name": "Toko Maju" }, "status": "attention",
   "now": [{ "step": "make-bill", "title": "Terbitkan tagihan", "state": "stuck" }],
   "attention": { "step": "make-bill", "code": "no-answer", "since": "2026-12-26T04:05:00Z", "params": { "component": "Tagihan", "for": "1h", "unsure": true } },
   "startedAt": "2026-12-26T03:00:00Z", "changedAt": "2026-12-26T04:05:00Z", "endedAt": null },
 { "id": "0197f1c2-7a00-7d11-8e20-1b2c3d4e5f60", "number": 1047, "flow": { … }, "about": { "resource": "order.productOrder", "id": "ord-2", "name": "PT Maju Jaya" }, "status": "waiting",
   "now": [{ "step": "approve", "title": "Persetujuan manajer", "state": "waiting",
     "waits": { "kind": "person", "who": [{ "role": { "id": "manajer-penjualan", "title": "Manajer penjualan" } }], "title": null, "due": "2026-12-26T10:00:00Z" } }],
   "attention": null, "startedAt": "2026-12-26T07:02:00Z", "changedAt": "2026-12-26T07:02:05Z", "endedAt": null }]
```

`mine=true` = hanya proses dari alur yang `owner`-nya pemanggil. Alur tanpa `owner` dihitung milik semua pemegang `flow:run:handle`, supaya tidak ada proses bermasalah yang luput. Ini hanya saringan: haknya tetap `flow:run:read`. Blok "Perlu ditangani" memakai `?mine=true&status=attention`.

**Ringkasan untuk halaman record.** `GET /run?about=order.productOrder/ord-2` juga dijawab untuk orang tanpa `flow:run:read`, asalkan ia boleh membaca record itu. Yang diterimanya hanya ini:

```json
[{ "number": 1047, "flow": { "id": "pesanan-sampai-tagihan", "title": "Pesanan sampai tagihan" }, "status": "waiting",
   "now": [{ "title": "Persetujuan manajer", "state": "waiting", "waits": { "kind": "person", "title": null, "due": "2026-12-26T10:00:00Z" } }],
   "startedAt": "2026-12-26T07:02:00Z", "changedAt": "2026-12-26T07:02:05Z", "endedAt": null, "ended": null }]
```

| Ikut | Tidak ikut |
|---|---|
| `number`, `flow.id`, `flow.title`, `status` | `id` proses, `about`, `flow.version` |
| `now[]`: `title`, `state`, dan `waits` berisi `kind`, `title`, `due` | `now[].step`, `waits.who` |
| `startedAt`, `changedAt`, `endedAt` | `startedBy`, `parent`, `children`, `may` |
| `ended`: `as`, `title` | `ended.by`, `ended.reason`, `ended.left`, `attention` beserta `params` dan kalimat penolakannya |
| | `steps`, isian, hasil, `document`, dan riwayat |

- **Aturannya:** yang ikut hanya tulisan penyusun alur, status, dan waktu. Tidak ada nama orang dan tidak ada nilai dari record mana pun. Isian baru di bentuk lengkap tidak otomatis masuk ke sini.
- **Yang menentukan hak bacanya adalah pemilik record itu**, bukan orchestrator. Orchestrator meminta record itu ke component pemiliknya atas nama pemanggil, bukan atas namanya sendiri, sehingga batas data (lokasi, milik sendiri) ikut berlaku. Nama izin saja tidak cukup: pemegang hak baca pemeriksaan di Gedung A tidak boleh melihat proses pemeriksaan di Gedung B.
- Record yang tidak ada dan yang tidak boleh dibaca dijawab sama: 404. Pemiliknya tidak menjawab dalam 3 detik: 503 `component-down`. Jawaban pemilik diingat paling lama 5 detik.
- Tanpa `flow:run:read` dan tanpa `about`: 403. Begitu juga `GET /run/{id}` dan riwayatnya.

**`POST /run`** `{ "flow": "periksa-barang", "start": { "order": { "id": "po-7" }, "sku": "A-1" } }`, atau `{ "flow": "pesanan-sampai-tagihan", "about": "order.productOrder/ord-1" }` untuk record yang kejadiannya terlewat.

- Record di `about` dan setiap referensi di `start` harus boleh dibaca pemanggil, diperiksa dengan cara yang sama. Mesin bekerja dengan hak sistem, jadi tanpa ini orang bisa menyuruhnya mengerjakan record yang tidak boleh ia lihat. `about`: 404. Referensi: 422, `code: reference`, di isian itu.
- `start.when` tetap dinilai. Tidak terpenuhi: 409 `not-met`.
- Jawabannya ringkasan di atas, atau bentuk lengkap bila pemanggil punya `flow:run:read`.

**`GET /run/{id}`** → isi `GET /run` ditambah:

```json
{ "startedBy": { "kind": "event", "title": "Pesanan dibuat", "who": null }, "ended": null,
  "steps": [
    { "step": "reserve", "visit": 1, "row": null, "title": "Pesan stok", "type": "action", "state": "done", "startedAt": "…", "endedAt": "…", "attempts": 2,
      "input": [{ "title": "Barang", "type": "list", "value": [ … ] }], "output": [{ "title": "Pemesanan stok", "type": "record", "value": { "resource": "stock.reserveProductStock", "id": "…", "name": "26 Des 2026" } }],
      "undo": { "state": "possible", "title": "Lepas stok" } },
    { "step": "big-order", "visit": 1, "row": null, "title": "Pesanan besar?", "type": "decision", "state": "done",
      "chose": { "branch": 0, "title": "Di atas 10 juta", "because": [{ "title": "Nilai pesanan", "type": "money", "value": { "value": 12000000, "unit": "IDR" }, "is": "atLeast", "than": 10000000, "holds": true }] } },
    { "step": "approve", "visit": 1, "row": null, "title": "Persetujuan manajer", "type": "approval", "state": "done",
      "decided": { "outcome": "approved", "title": "Setujui", "by": { "id": "usr-sari", "name": "Sari" }, "insteadOf": null, "note": null, "at": "…" } },
    { "step": "make-bill", "visit": 1, "row": null, "title": "Terbitkan tagihan", "type": "action", "state": "stuck", "attempts": 14, "problem": { "code": "no-answer", "params": { … } } } ],
  "parent": null, "children": [], "may": ["retry", "skip", "cancel"], "document": { "apiVersion": "flow/v1", … } }
```

- `state` langkah: `ready`, `working`, `waiting`, `done`, `refused`, `stuck`, `skipped`, `stopped` (tidak jadi dikerjakan), `undone`.
- `visit` = kunjungan ke berapa pada langkah yang sama. `row` = nomor baris di dalam `each`, mulai 1.
- `undo.state`: `possible`, `never` (dengan `why`), `manual`, `working`, `done`, `failed`.
- `document` = alur menurut versi proses ini, dengan `view`, untuk digambar.
- `ended` = `{ "as", "title", "by", "reason", "left" }`: judul langkah selesai atau `stop` yang mengakhirinya, orang dan alasannya bila dihentikan orang, dan yang tidak bisa dikembalikan.
- `may` = yang bisa dilakukan pemanggil sekarang.

| Tambahan pada langkah | Kapan |
|---|---|
| `waits: { "kind": "person" \| "time" \| "event" \| "flow", "who": [ … ], "title", "due" }` | `state: waiting` |
| `lastAt`, `nextAt` | Aksi yang sedang diulang |
| `refused: { "code", "title" }` | `state: refused`, bila component menyebut sebabnya |
| `rows: { "total": 20, "done": 12, "stuck": 1 }` | Langkah `each` |
| `skipped: { "by", "reason", "at" }` | Dilewati orang |
| `undo.at`, `undo.why` | Sudah dikembalikan; tidak bisa dikembalikan |

**`POST /run/{id}/retry`** `{ "step": "make-bill" }`. Aksi component sendiri selalu bisa diulang dengan aman. Untuk sistem luar yang tidak bisa mengenali kiriman ulang, atau yang kuncinya sudah kedaluwarsa, jawabannya 409 `unsure` bila tidak diketahui apakah aksinya sudah terjadi. Setelah orang memeriksanya di sistem itu: `{ "step": "make-bill", "sure": "not-done" }` untuk mengulang, atau `skip` bila ternyata sudah terjadi.

**`POST /run/{id}/skip`** `{ "step": "make-bill", "reason": "Tagihan dibuat manual", "output": { "record": { "id": "bill-7" } } }`. Hasil langkah yang dipakai langkah lain wajib ikut dikirim; kalau tidak, 409 `needs-output` dengan `errors` per isian; `params: { title, type, to }` menyebut apa yang diminta, supaya orangnya bisa memilih recordnya.

**`POST /run/{id}/cancel`** `{ "reason": "…", "undo": true }`. `undo: false` menghentikan tanpa mengembalikan apa pun.

**`GET /run/{id}/log`**

```json
[{ "at": "2026-12-26T03:00:00Z", "code": "started", "step": null, "title": null, "who": null, "params": { "event": "Pesanan dibuat" } },
 { "at": "2026-12-26T03:00:03Z", "code": "retry", "step": "reserve", "title": "Pesan stok", "who": null, "params": { "code": "busy", "attempt": 1 } },
 { "at": "2026-12-26T03:20:11Z", "code": "decided", "step": "approve", "title": "Persetujuan manajer", "who": { "id": "usr-sari", "name": "Sari" }, "params": { "outcome": "Setujui" } }]
```

Kode riwayat: `held`, `started`, `chose`, `asked`, `reminded`, `decided`, `overdue`, `handed-over`, `event`, `sent`, `retry`, `done`, `refused`, `stuck`, `retried`, `skipped`, `cancelled`, `stopped`, `undoing`, `undone`, `undo-failed`, `ended`.

## 5. Tugas persetujuan

| Permintaan | Guna |
|---|---|
| `GET /task?mine=true&status=open` | Yang menunggu pemanggil, yang paling dekat batasnya lebih dulu. `status`: `open`, `decided` (yang ia putuskan), `closed`. Tanpa `mine`: semuanya, dengan izin `flow:run:read` |
| `GET /task/{id}` · `POST /task/{id}/decide` | Membaca, dan memutuskan |
| `POST /task/{id}/handOver` | `{ "to": { "person": "usr-rina" }, "reason": "…" }`. Izin `flow:run:handle` |
| `GET /absence?mine=true` · `POST /absence` · `DELETE /absence/{id}` | Pengganti saat berhalangan: `{ "substitute": "usr-budi", "from", "until", "reason" }`, untuk diri sendiri, paling lama 60 hari |

**`GET /task/{id}`** → `ETag`. Di daftar bentuknya sama, tanpa `then`.

```json
{ "id": "tsk-88", "title": "Persetujuan manajer", "kind": "approval", "state": "open",
  "flow": { "id": "pesanan-sampai-tagihan", "title": "Pesanan sampai tagihan" }, "run": { "id": "0197…", "number": 1047 },
  "about": { "resource": "order.productOrder", "id": "ord-2", "name": "PT Maju Jaya" }, "aboutChangedAt": null,
  "submitted": { "by": { "id": "usr-rina", "name": "Rina" }, "at": "2026-12-26T07:02:00Z" },
  "show": [
    { "title": "Pelanggan", "type": "reference", "value": { "resource": "party.organization", "id": "org-7", "name": "PT Maju Jaya" } },
    { "title": "Nilai pesanan", "type": "money", "value": { "value": 12500000, "unit": "IDR" } },
    { "title": "Barang", "type": "list", "more": 0, "value": [
      [{ "title": "Barang", "type": "reference", "value": { "resource": "catalog.productOffering", "id": "off-1", "name": "Modem Fiber X1" } }, { "title": "Jumlah", "type": "number", "value": 3 }],
      [{ "title": "Barang", "type": "reference", "value": { "resource": "catalog.productOffering", "id": "off-2", "name": "Pasang baru" } }, { "title": "Jumlah", "type": "number", "value": 1 }] ] } ],
  "outcomes": [
    { "id": "approved", "title": "Setujui", "note": "optional",
      "then": [{ "kind": "do", "title": "Terima pesanan" }, { "kind": "do", "title": "Terbitkan tagihan" }, { "kind": "end", "title": "Selesai", "as": "completed" }] },
    { "id": "rejected", "title": "Tolak", "note": "required",
      "then": [{ "kind": "undo", "title": "Lepas stok" }, { "kind": "do", "title": "Batalkan pesanan" }, { "kind": "end", "title": "Pesanan tidak disetujui", "as": "stopped" }] } ],
  "due": "2026-12-26T10:00:00Z", "late": false,
  "overdue": { "then": [{ "kind": "undo", "title": "Lepas stok" }, { "kind": "do", "title": "Batalkan pesanan" }, { "kind": "end", "title": "Pesanan tidak disetujui", "as": "stopped" }] },
  "who": [{ "role": { "id": "manajer-penjualan", "title": "Manajer penjualan" } }], "insteadOf": null,
  "askedAt": "2026-12-26T07:02:05Z", "decided": null, "closed": null, "may": true, "why": null }
```

**`then`** = yang terjadi sesudah jawaban itu bila semuanya berhasil, berurutan. Ia berhenti begitu proses menunggu, masuk ke cabang bersamaan, baris, atau alur lain, sampai di syarat yang belum bisa dinilai, atau berakhir. Isinya dihitung dari keadaan proses saat dibaca, jadi termasuk yang akan dikembalikan. Hanya judul: penyetuju tidak perlu hak melihat prosesnya.

| `then[].kind` | Arti |
|---|---|
| `do` | Langkah yang dikerjakan |
| `undo` | Yang dikembalikan, dengan judul pembatalannya. `manual: true` = dikerjakan orang |
| `keep` | Yang tidak bisa dikembalikan, dengan `why` |
| `wait` | Menunggu orang, waktu, atau kejadian |
| `depends` | Tergantung syarat ini |
| `attention` | Menunggu ditangani orang |
| `end` | Berakhir, dengan `as` |

- `kind` tugas: `approval`, atau `undo` untuk pembatalan yang harus dikerjakan orang (satu pilihan, `done`).
- `submitted` = yang mengajukan dan kapan. `by: null` bila tidak diketahui.
- `aboutChangedAt` = kapan record itu terakhir diubah **sesudah** tugas dibuat, selain oleh proses ini sendiri. `null` = belum.
- `overdue: null` = tidak ada batas waktu, atau lewat batas tidak mengubah apa pun.
- `insteadOf` = orang yang digantikan pemanggil. `may: false` dengan `why`: `own-work`, `not-yours`, `decided`, atau `closed`.
- Tugas yang ditutup sendiri: `"closed": { "why": "stop", "title": "Pesanan dibatalkan", "at": "…" }`. `why`: `overdue` (lewat batas), `stop` (kejadian di `title`), `cancelled` (prosesnya dihentikan orang), atau `undone` (langkah lain gagal, jadi prosesnya dibatalkan).

**`POST /task/{id}/decide`** `{ "outcome": "rejected", "note": "Melebihi anggaran" }` → 200, tugas dengan `state: decided` dan `decided` seperti di `GET /run/{id}`.

## 6. Kode pemeriksaan alur

`params.title` = nama isian atau langkah yang dimaksud.

| `code`, semuanya `error` | Arti |
|---|---|
| `shape` | Bentuknya tidak sesuai skema |
| `start-missing` | Belum ada yang memulai, atau belum ada langkah pertama |
| `id-taken` | Dua langkah dengan id yang sama |
| `next-missing`, `step-missing` | Belum disambung; disambung ke langkah yang tidak ada |
| `branch-missing`, `outcome-missing` | Kurang dari dua cabang; persetujuan tanpa pilihan jawaban |
| `unreachable` | Tidak pernah tercapai |
| `no-end` | Dari sini proses tidak pernah bisa selesai |
| `loop` | Putaran tanpa langkah yang menunggu orang, waktu, atau kejadian. `params.steps` |
| `outside-branch`, `end-in-branch`, `no-join` | Cabang melompat ke luar; selesai di dalam cabang; cabang tidak pernah bertemu |
| `action-missing`, `event-missing`, `find-missing`, `flow-missing` | Belum dipilih |
| `action-gone`, `event-gone`, `find-gone`, `flow-gone` | Sudah tidak ada di aplikasi |
| `input-required`, `input-unknown` | Isian wajib kosong; isian yang tidak dikenal aksinya |
| `input-type`, `operator-type` | Jenis datanya tidak cocok dengan isian; dengan pembandingnya |
| `field-unknown` | Isian yang ditunjuk tidak ada |
| `field-later` | Memakai hasil langkah yang belum tentu sudah dijalankan. `params.step` |
| `many-values` | Isian di dalam daftar, belum dipilih yang mana (`take`) |
| `match-missing` | Belum jelas kejadian milik proses yang mana |
| `undo-open` | Langkah yang tidak bisa dibatalkan, sesudahnya masih bisa gagal, dan belum diputuskan: `undo: none` atau diserahkan ke orang. `params.why` |
| `who-missing`, `who-unknown` | Belum ada yang menyetujui; perannya tidak ada |
| `too-many`, `too-long` | Melebihi batas jumlah; `retry` atau `wait` melebihi batasnya |

| `code`, semuanya `warning` | Arti |
|---|---|
| `title-missing` | Tanpa judul |
| `maybe-empty` | Isian yang dibandingkan boleh kosong; bila kosong, prosesnya ke "Lainnya" |
| `refusal-open` | Penolakan yang dikenal belum diatur; prosesnya akan dibatalkan. `params.refusals` |
| `due-open`, `overdue-open` | Persetujuan atau tunggu kejadian tanpa batas waktu; ada batasnya tetapi tidak ada tindakan |
| `submitter-unknown` | Pengaju tidak diketahui, jadi mesin tidak bisa mencegahnya menyetujui sendiri |
| `unit-open` | Uang dibanding angka tanpa mata uang |
| `action-unsafe` | Sistem luar ini tidak mengenali kiriman ulang: bila jawabannya hilang, orang harus memeriksanya |
| `undo-blocked` | Pembatalan langkah ini akan ditolak, karena record yang sama diubah lagi sesudahnya: oleh langkah yang tidak dikembalikan mesin, atau oleh yang memicu `stop`. `params.step` |
| `starts-itself` | Aksi di alur ini menimbulkan kejadian yang memulai alur ini juga. `params.action` |
| `retired` | Aksinya masih berjalan, tetapi sudah ada penggantinya |
| `about-open` | Alur yang dimulai orang menanyakan beberapa referensi, tetapi `start.about` belum dipilih: prosesnya tidak tampil di halaman record mana pun |

## 7. Kesalahan permintaan

| `problem` | Status | Kapan |
|---|---|---|
| `shape` | 400 | Isi alur tidak sesuai skema. `errors` per letak |
| `input` | 400, 422 | Isian saat memulai proses belum benar. `errors` per isian. 422 = rujukannya tidak ada atau tidak boleh dibaca pemanggil (`code: reference`) |
| `reason`, `note` | 400 | Alasan wajib diisi |
| `rights` | 403 | Menerbitkan alur dengan aksi yang pemanggilnya sendiri tidak boleh lakukan. `errors` per langkah |
| `own-work` | 403 | Menyetujui pengajuan sendiri, atau termasuk `except` |
| `not-yours` | 403 | Tugas ini untuk orang atau peran lain |
| `exists` | 409 | Nama alur sudah dipakai |
| `problems` | 409 | Draf masih punya kesalahan. `errors[]` sama dengan `problems` di bagian 3 |
| `unchanged` | 409 | Draf sama dengan versi yang berlaku |
| `behind` | 409 | Ada versi yang lebih baru daripada yang disunting. `errors[0].params`: `newest`, `by`, `at` |
| `not-published`, `paused` | 409 | Memulai alur yang belum terbit, atau sedang dijeda |
| `not-met` | 409 | Syarat mulainya tidak terpenuhi untuk record ini |
| `running` | 409 | Sudah ada proses berjalan untuk hal yang sama. `errors[0].params`: `run`, `number` |
| `ended` | 409 | Prosesnya sudah berakhir |
| `status` | 409 | Tidak bisa pada keadaan sekarang, misalnya mengulang langkah yang tidak bermasalah |
| `unsure` | 409 | Tidak diketahui apakah aksinya sudah terjadi; orang harus memeriksanya dulu |
| `needs-output` | 409 | Melewati langkah yang hasilnya dipakai langkah lain. `errors` per isian |
| `decided` | 409 | Tugas sudah diputuskan orang lain. `errors[0].params`: `outcome`, `by`, `at` |
| `closed` | 409 | Tugas sudah ditutup. `errors[0].params`: `why`, `title`, `at`, seperti di bagian 5 |
| `changed` | 412 | Sudah diubah orang lain sejak dibaca |
| `component-down` | 503 | Pemilik record tidak menjawab, jadi hak bacanya tidak bisa dipastikan. `component` menyebutnya, seperti di `access.example.json` |

404 = tidak ada, atau tidak boleh dibaca. Keduanya sengaja tidak dibedakan.

## 8. Mengapa sebuah proses perlu ditangani

`attention.code`, dengan `params` di sebelahnya. Bila ada `params.message`, itu kalimat dari component yang menolak.

| `code` | Arti | Yang bisa dilakukan |
|---|---|---|
| `no-answer` | Component tidak menjawab sampai batas pengulangan. `unsure: true` = mungkin sudah terjadi | ulangi, lewati, batalkan |
| `refused` | Ditolak dengan sebab yang tidak dikenal alur ini | perbaiki sebabnya lalu ulangi, lewati, batalkan |
| `not-allowed` | Orchestrator tidak punya izin di component itu | beri izin lalu ulangi |
| `input` | Isian wajib kosong saat dijalankan. `title` | lewati, batalkan |
| `unclear` | Syarat tidak bisa dinilai. `title` | lewati dengan memilih cabang (`output: { "branch": 0 }`), batalkan |
| `gone` | Aksi atau kejadiannya sudah tidak ada | lewati, batalkan |
| `chosen` | Alur ini memang menunggu orang di titik ini | ulangi, lewati, batalkan |
| `nobody` | Tidak ada orang yang boleh menyetujui | alihkan tugasnya, batalkan |
| `undo-failed` | Pembatalan ditolak atau tidak dijawab | ulangi, atau lewati setelah ditangani sendiri |
| `too-long` | Batas jumlah langkah tercapai | batalkan |
| `internal` | Kesalahan di mesin; rinciannya di log service | ulangi, batalkan |

## 9. Keadaan mesin

Izin `flow:run:handle`. Untuk halaman pemantauan; angka yang sama ada di `/metrics`.

| Permintaan | Guna |
|---|---|
| `GET /engine` | Keadaan sekarang. `by`: `direct` = langsung dari database, atau `rabbitmq` |
| `GET /event?status=failed` | Kejadian yang tidak bisa diproses |
| `POST /event/{id}/retry` · `/drop` | Memproses lagi; membuang dengan `{ "reason" }` |

```json
{ "lagSeconds": 0, "due": 3,
  "sources": [{ "component": "stock", "title": "Stok", "by": "rabbitmq", "connected": true, "lastEventAt": "2026-12-26T04:00:00Z" }, { "component": "order", "title": "Pesanan", "by": "direct", "connected": true, "lastEventAt": "…" }],
  "targets": [{ "component": "bill", "title": "Tagihan", "state": "down", "since": "2026-12-26T03:05:00Z", "waiting": 14 }],
  "events": { "waiting": 0, "failed": 1 } }
```

```json
[{ "id": "evt-9", "name": "order.productOrder.created", "title": "Pesanan dibuat", "about": { "resource": "order.productOrder", "id": "ord-3", "name": null }, "at": "…", "attempts": 10, "problem": { "code": "unclear", "params": { "title": "Status" } } }]
```

## 10. Kejadian yang dikirim orchestrator

Bentuknya sama dengan kejadian component lain, exchange `<id component>.events`. Isinya nomor, judul, status, dan record yang dimaksud, tanpa isian proses.

| Kejadian | Untuk |
|---|---|
| `flow.run.created`, `flow.run.stateChanged` | Pemantauan; alur lain yang menunggu |
| `flow.task.created`, `flow.task.changed` | Daftar tugas |
| `flow.task.informationRequired` | Pemberitahuan: tugas baru, pengingat, dan proses yang perlu ditangani (`reason`: `asked`, `reminder`, `attention`), dengan `who` |
