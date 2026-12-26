# BFF, login, dan angka untuk grafik (v1)

Pemilik: tahap 6. Dipakai tahap 4 (portal, dashboard) dan tahap 1 (`run`, berkas penerapan). Alasan rancangannya: `../04-portal-induk.md` 3.4 dan 3.5, dan `../06-eksekusi.md` bagian 3. Bentuk `bff/v1`: `bff.schema.json`, contohnya `bff.example.yaml`. Bentuk kesalahan dan `GET /access`: `access.example.json`.

Portal hanya mengenal satu alamat. Semua permintaan memakai cookie yang dipasang server; **browser tidak pernah menerima token**.

## 1. Alamat

| Alamat | Isi |
|---|---|
| `/`, dan alamat lain yang bukan di bawah ini | Portal (`PORTAL_DIR`). Alamat halaman dijawab `index.html`; berkas `/assets/…` yang tidak ada dijawab 404 |
| `/<basePath>/…` | Component pemiliknya, di proses ini atau di service lain |
| `GET /bff/sign-in` | Cara orang masuk. Tidak perlu masuk dulu. Bagian 2 |
| `GET /bff/login`, `GET /bff/callback`, `POST /bff/logout` | Login lewat Keycloak. Bagian 2 |
| `GET /bff/view/<nama>` | Tampilan gabungan. Bagian 3 |
| `POST /bff/do/<nama>` | Aksi sederhana. Bagian 3 |
| `/live`, `/ready`, `/health`, `/api/docs/<component>/openapi.yaml` | Seperti service biasa |

Penolakan yang bisa datang dari alamat mana pun: 401 `session`, 403 `password-change`, 403 `cross-site`, 503 `component-down` dengan `component`.

## 2. Masuk dan keluar

`GET /bff/sign-in` → `{ "signIn": "password" }` atau `{ "signIn": "oidc", "start": "/bff/login" }`.

| | Kata sandi | Keycloak |
|---|---|---|
| Masuk | `POST /<basePath orang>/session` `{ login, password }`, seperti sekarang | Browser membuka `/bff/login?to=/alamat-halaman` (tautan biasa, bukan `fetch`), lalu kembali ke `to` dalam keadaan sudah masuk |
| `GET /access` | `signIn: "password"` | `signIn: "oidc"`; tidak ada ganti kata sandi |
| Sesi habis | 401 `session`, dialog di tempat | 401 `session`; tombolnya membuka `/bff/login?to=<alamat sekarang>`. Selama Keycloak masih mengenal orangnya, ia kembali tanpa mengetik apa pun |
| Keluar | `DELETE /<basePath orang>/session` | `POST /bff/logout` → 204; sesinya di Keycloak ikut ditutup |

- `to` hanya alamat di aplikasi ini (`/…`); selain itu dibuka halaman awal. `again=1` meminta Keycloak menanyakan akunnya lagi.
- Yang tidak bisa masuk tetap di server ini dan membaca halaman kecil dalam bahasa aplikasi, dengan tombol untuk mencoba lagi: belum terdaftar, akun nonaktif, dibatalkan, terlalu lama, atau Keycloak tidak menjawab.
- Peran dari Keycloak berlaku di samping peran yang diberikan di aplikasi. Nama yang sama = peran yang sama, kecuali dipetakan di `identity.sso.roles`.

## 3. Tampilan gabungan dan aksi sederhana

**`GET /bff/view/order-summary?order=ORD-1`** → 200:

```json
{ "order": { "id": "ORD-1", "state": "acknowledged", … },
  "bills": [ { "id": "…", "billNo": "INV-202612-00001", … } ],
  "runs": null,
  "missing": [ { "name": "runs", "problem": "component-down", "component": "flow" } ] }
```

- Satu kunci per nama di `read`. Isinya record dengan nama isian dari daftar kemampuan (`customer`, `total`), beserta `id`. `find` = daftar, `get` = satu record atau `null`.
- Bagian yang tidak bisa dibaca menjadi `null` dan disebut di `missing`, dengan `problem`: `component-down`, atau `rights` bila orangnya tidak berhak. Bagian lain tetap terisi. Bila yang tidak ada adalah bagian yang wajib (`required: true`), jawabannya 404 atau 503.
- Rujukan di alamat ditulis `customer=org-7`, atau `customer=party.organization/org-7` bila jenisnya sudah diketahui.
- Isian yang salah atau tidak dikenal: 400 `input` dengan `errors` per isian.

**`POST /bff/do/place-order`** `{ "customer": { "id": "par-1" }, "items": [{ "product": { "id": "off-1" }, "quantity": 2 }] }` dengan `Idempotency-Key` → 201:

```json
{ "record": { "resource": "order.productOrder", "id": "ORD-202612-00012", "name": "ORD-202612-00012" }, "computed": { "total": { "value": 700000, "unit": "IDR" } } }
```

- Yang dihitung (`compute`) selalu dihitung server dari data component, tidak pernah diambil dari isi permintaan. `POST /bff/do/place-order?try=1` menghitung tanpa menulis apa pun → 200 `{ "computed": … }`, untuk menampilkan total sebelum dikirim.
- Kiriman ulang dengan `Idempotency-Key` dan isi yang sama mendapat record yang sama. Bila harganya berubah di antara dua kiriman, jawabannya 409 `already-sent`: yang pertama sudah tersimpan, jadi portal menyarankan membuka daftarnya.
- Rujukan yang dikirim browser hanya dipercaya id-nya. Namanya dibaca dari pemiliknya; yang tidak ada dijawab 422 `input` dengan `code: reference` di isian itu.
- Syarat yang tidak terpenuhi (`need`): 422 `need`, dengan kalimatnya. Angka yang tidak bisa dihitung, misalnya dua mata uang: 422 `unclear`. Tanpa `Idempotency-Key`: 400 `key`.
- Penolakan component diteruskan apa adanya (`problem`, `errors`), dengan `errors[].path` = nama isian di `ask` (`items[1].product`).

Portal mendapat definisinya saat generate: `bff.json` di model berisi `views[]` dan `actions[]` dengan `ask` yang sudah lengkap (jenis, judul, tujuan), berbentuk sama dengan isian aksi di `capabilities/v1`.

## 4. Angka untuk grafik

`GET /<basePath>/<koleksi>/stats`, di setiap koleksi yang punya daftar. Haknya sama dengan membaca daftarnya (`<component>:<koleksi>:list`), dan batas data orangnya ikut berlaku.

| Parameter | Arti |
|---|---|
| saringan | Sama dengan daftarnya: `state=acknowledged,held`, `filter=…`, `q=…`. Nama yang tidak dikenal ditolak, tidak diabaikan |
| `sum=<isian>` | Jumlahkan isian ini: angka, uang, atau jumlah bersatuan |
| `unit=<satuan>` | Satuan yang dijumlahkan. Bawaan: mata uang aplikasi untuk uang; untuk yang lain, satuan yang paling sering dipakai |
| `by=<isian>` | Kelompokkan menurut pilihan, teks, ya/tidak, atau rujukan |
| `limit=<n>` | Jumlah kelompok, bawaan 10, paling banyak 100 |
| `per=day\|week\|month` | Pisahkan menurut waktu, di zona waktu aplikasi. Minggu dimulai hari Senin |
| `date=<isian>` | Isian tanggal yang dipakai `per` |
| `last=<n>` | Jumlah periode, bawaan 14 hari, 12 minggu, atau 12 bulan; paling banyak 366, 106, 60 |
| `until=today\|latest\|2026-12-31` | Periode terakhir: hari ini (bawaan), periode record terbaru, atau tanggal ini |

Nama isian = nama di daftar kemampuan (`total`, `customer`), juga di dalam satu daftar (`productOrderItem.productOffering`). `by` dan `per` tidak dipakai bersama.

```json
{ "count": 128, "sum": 45500000, "unit": "IDR", "otherUnits": 0,
  "groups": [ { "value": "acknowledged", "count": 40, "sum": 12000000 }, { "value": "completed", "count": 85, "sum": 33000000 } ],
  "rest": { "count": 3, "sum": 500000 }, "empty": { "count": 0, "sum": 0 } }
```

```json
{ "count": 12, "sum": 9000000, "unit": "IDR", "otherUnits": 0,
  "periods": [ { "from": "2026-11-01", "until": "2026-11-30", "count": 0, "sum": 0 }, { "from": "2026-12-01", "until": "2026-12-31", "count": 12, "sum": 9000000 } ],
  "before": { "from": "2026-09-01", "until": "2026-10-26", "count": 9, "sum": 7500000 } }
```

- `count` dan `sum` di tingkat atas = semua record yang cocok; dengan `per`, hanya yang ada di periode itu.
- `groups` diurutkan dari `sum` terbesar, atau dari `count` bila tanpa `sum`. `rest` = kelompok yang tidak muat, `empty` = record tanpa isian itu. Jumlah ketiganya selalu sama dengan `count` (kecuali `by` di dalam daftar, karena satu record bisa masuk beberapa kelompok).
- Kelompok menurut rujukan juga berisi `name` dan `type` (`@referredType`), untuk tautan: `{ "value": "org-7", "name": "PT Maju Jaya", "type": "Organization", "count": 9, "sum": … }`.
- `periods` selalu lengkap, termasuk yang kosong, dari yang paling lama. `before` = rentang yang sama panjang tepat sebelumnya, **sampai saat yang sama** (tanggal 26 dibanding tanggal 26), supaya bulan yang belum selesai tidak tampak turun.
- `sum` ditulis sebagai angka desimal tepat. `otherUnits` = record yang satuannya lain, jadi tidak ikut dijumlahkan.
- Salah tulis: 400 `input`, dengan `errors[].path` = nama parameternya.

| Blok | Permintaan |
|---|---|
| `metric` | `?state=held` → `count`; `?sum=total` → `sum`; dengan pembanding: `?sum=total&date=creationDate&per=month&last=1` → `sum` dan `before.sum` |
| `trend` | `?date=creationDate&per=month&sum=total` |
| `breakdown` | `?by=state` |
| `ranking` | `?by=customer&sum=total&limit=5`; barang terlaris: `?by=productOrderItem.productOffering&sum=productOrderItem.quantity` |
