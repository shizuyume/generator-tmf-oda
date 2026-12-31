# Tahap 4: portal induk dan login bersama

Status: **rencana, belum ada kode**. Ditulis 2026-12-26, dicocokkan dengan `00-rencana-induk.md` (keputusan C1 sampai C12), folder `kontrak/`, dan plan tahap lain.

## 1. Ringkasan untuk pemilik

- Seluruh aplikasi dibuka dari satu alamat, dengan satu kali masuk dan satu menu. Orang tidak perlu tahu ada berapa program di belakangnya.
- Menu, tombol, dan halaman awal mengikuti hak orang itu. Hak untuk semua bagian diatur di satu halaman.
- Halaman awal menampilkan yang perlu dikerjakan sekarang, bukan deretan angka.
- Persetujuan bisa dijawab dari HP tanpa membuka halaman lain. Batas waktu dan akibat tiap jawaban selalu terlihat.
- Proses yang berjalan dibaca sebagai garis waktu dengan kalimat biasa. Akibat Ulangi, Lewati, dan Batalkan terlihat sebelum ditekan.
- Bila satu bagian mati, hanya bagian itu yang tidak bisa dipakai.
- Aplikasi yang sudah ada tidak berubah. Seluruh portal bisa dicoba dengan data contoh.

## 2. Keadaan sekarang

Nomor baris mengacu ke commit `d9ea77a8`, karena template neudela sedang diubah sesi lain. Singkatan: `N/` = `generators/fe-neudela/`, `S/` = `N/template/files/src/`, `G/` = `generators/be-go/`, `T/` = `G/templates/files/`. (Di rencana induk, `S/` berarti `generators/shared/`; di sini tidak.) Angka di P2, P4, dan P6 diukur dengan menjalankan generator di memori untuk kelima API aplikasi contoh A.

| # | Fakta | Bukti |
|---|---|---|
| P1 | Satu portal memakai satu alamat API. Hanya tiga file yang membacanya | `S/service/api.ts:207`, `S/fill/service.ts:15`, `S/service/session.ts:10` |
| P2 | Nama antar-API bentrok, tetapi sedikit: 15 dari 104 tipe ada di lebih dari satu API dan 3 isinya berbeda (`ProductOfferingRef`, `ChannelRef`, `MarketSegmentRef`). Halaman yang bentrok hanya halaman awal dan `hub` | hasil ukur |
| P3 | Rujukan dan tautan hanya dikenal di dalam satu API. API lain dicari lewat alamat di `.env`, tanpa login | `N/src/emitSpec.mjs:135`, `:1278`, `S/service/lookupService.ts:98` |
| P4 | Halaman TMF belum untuk orang biasa: berbahasa Inggris, kolom pertamanya ID, form pesanan punya 150 isian. Di kelima API ada 44 isian JSON, termasuk pelanggan sebuah pesanan | `N/src/emitSpec.mjs:1395`, `:201`, `:375`; hasil ukur |
| P5 | Daftar pesanan tidak bisa disaring menurut pelanggan, karena isian JSON dikecualikan dari filter | `G/internal/gen/helpers.go:221` |
| P6 | Portal katalog yang sudah di-build (gzip): pustaka 161 KB, mesin halaman 98 KB, CSS 32 KB, dan delapan halamannya hanya 33 KB | `results/fe-neudela/product-catalog-portal/dist` |
| P7 | Halaman yang dipasang di app lain kehilangan tautan antar-record. Dialog sesi habis hanya ada di kerangka app | `S/resource/place.ts:87`, `S/App.tsx:198`, `N/README.md:283` |
| P8 | Sesi disimpan di cookie yang tidak terbaca script, dan diperiksa untuk seluruh service. Jadi dalam satu service, satu login sudah berlaku untuk semua component | `T/platform/account/session.go.static:54`, `T/service/app.go.tmpl:482`, `:493` |
| P9 | **Haknya belum.** Matriks dan izin hanya mengenal koleksi component itu sendiri. Component TMF yang satu service dengan component login akan menjawab 403 kepada semua orang | `G/internal/gen/security.go:502`, `T/component/access.go.tmpl:169`, `T/service/app.go.tmpl:268` |
| P10 | Satu proses hanya mengenal satu cara masuk, jadi orchestrator tidak bisa memanggil service yang orangnya masuk dengan kata sandi. Tanda "sistem, bukan orang" sudah ada | `T/service/app.go.tmpl:240`, `T/platform/auth/auth.go.static:38` |
| P11 | Permintaan orang yang belum masuk dibatasi per alamat. Di belakang pintu masuk semuanya terlihat satu alamat, kecuali `TRUSTED_PROXIES` diisi | `T/service/app.go.tmpl:480`, `:432` |
| P12 | Server dev hanya meneruskan `/tmf-api`, padahal domain `procurement` (contoh B) memakai `/api/procurement/v1` | `N/src/emitApp.mjs:176`, `G/internal/domain/testdata/procurement.domain.yaml:6` |
| P13 | Semua file di `template/files` disalin ke setiap app, dan folder itu ditulis ulang dari `neudela-lab` setiap kali dihasilkan. File baru di sana mengubah semua app (dilarang D10), atau hilang | `N/src/scaffold.mjs:38`, `:66`, `N/tools/neudela-yaml-sync.mjs:168`, `:303` |
| P14 | Sudah ada cara mengubah file baku dengan aman: teks yang dicari harus ada tepat satu kali, kalau tidak generator berhenti | `N/src/deploy.mjs:9` |

## 3. Rancangan

### 3.1 Satu app, bukan federasi

| | Satu app | App terpisah yang dipasang bersama |
|---|---|---|
| Yang dimuat | mesin 130 KB satu kali, lalu sekitar 4 KB per halaman (P6) | 130 KB lagi untuk setiap app yang dibuka |
| Tautan antar-component | tautan biasa | teks biasa (P7) |
| Login dan hak | satu keadaan, satu dialog | tiap app bertanya sendiri, tanpa dialog sesi |
| Nama yang bentrok | dipisah dengan nama component | terpisah dengan sendirinya |
| Menghasilkan ulang | satu perintah, satu lock file | satu build per component, versinya harus cocok |
| Merilis satu component sendiri | tidak bisa | bisa |

Jadi saran sesi induk disetujui: satu app sebagai bawaan. Baris terakhir satu-satunya alasan memilih federasi, sehingga federasi menjadi tugas pilihan (T14) untuk tim yang memang merilis terpisah.

### 3.2 Bentuk app

`neudela-fe/v1` tidak berubah. Portal memakai format baru `neudela-fe/v2`: setiap component berisi blok `app` dari v1 tanpa merek, menu, dan lingkungan, sehingga pembuat dan pemeriksa v1 dipakai lagi.

```yaml
apiVersion: neudela-fe/v2
kind: Portal
app:
  meta: { name: penjualan-portal, title: Penjualan, uiLang: id, currency: IDR, timeZone: Asia/Jakarta }   # brand dan environment: seperti v1
  identity: { component: people, session: /session }               # tanpa `session`: orang masuk di gateway perusahaan
  flow: { component: flow }                                        # tidak ada bila aplikasinya tanpa orchestrator
  components:
    order:
      title: Pesanan
      api: { basePath: /tmf-api/productOrdering/v5 }
      short: { customer: { at: "relatedParty[role=Customer].partyOrPartyRole", to: [party.individual, party.organization] } }
      pages: { productOrder: { … } }                               # juga services, lookups, schemas, mock: seperti v1
  navigation:
    - { path: /order-product-order, label: Pesanan, icon: ShoppingCart, page: order.productOrder }
```

- **Nama.** Halaman `<component>.<resource>`, alamat `/<component>-<resource>`, tipe di `src/types/<component>.ts`. Id component tidak memuat tanda hubung, jadi tidak ada alamat ganda. Folder halaman harus sama dengan alamatnya (`S/fill/WorkBlock.tsx:200`).
- **Kata-kata** berasal dari `capabilities.json` (tahap 2 mengambilnya dari `specs/names` dan `behavior`), dalam bahasa aplikasi. Atribut yang tidak ada di sana tidak pernah tampil. Nilainya tetap utuh saat record diubah, karena PATCH hanya mengirim yang berubah (`S/resource/useRecordForm.ts:22`).
- **Form awal** halaman TMF berisi yang wajib, nama, status, tanggal, dan nama pendek; paling banyak 8. Sisanya bisa ditambahkan di layout. Isian JSON dan id tidak pernah dibuat. Status tidak bisa diubah lewat form bila resource-nya punya aksi; tombolnya mengikuti jawaban `GET /<koleksi>/{id}/actions`, seperti app domain sekarang (`S/resource/steps.ts:7`).
- **Satu pembungkus service** (`src/portal/service.ts`), supaya mesin halaman tidak perlu tahu tiga hal: nama pendek dibaca dari dan ditulis ke tempat aslinya; aksi dengan alamat sendiri ("Batalkan pesanan" = `POST /cancelProductOrder`) tampil sebagai tombol record; component yang mati dicatat. `TMF_BASE` dikosongkan dan setiap service memakai alamat lengkapnya, sehingga ketiga file di P1 tidak perlu diubah. Resource yang hanya lahir dari aksi resource lain tidak masuk menu.
- **Layout** memakai `neudela-layout/v2`: isi v1, termasuk menu berkelompok (`N/template/files/tools/layoutSchema.mjs:173`), ditambah blok baru (3.6) dan nama halaman ber-component.
- **Yang tidak dipakai tidak dihasilkan.** Tanpa orchestrator tidak ada halaman persetujuan dan proses. Component `openapi` (sistem lain) tidak punya halaman, hak, atau alamat di pintu masuk. Aplikasi v1 bisa menjadi component tanpa mengubah portalnya yang sekarang.

**Tiga lapis file**, supaya aplikasi lama tidak berubah satu byte pun (P13, D16):
1. `N/template/files`: mesin bersama. Tidak disentuh, termasuk `App.tsx`: menu, jumlah tugas, pencarian, dan bilah HP masuk lewat `src/app/shell.tsx` dan CSS yang memang dihasilkan per app. Perbaikan kerangka dari sesi lain langsung ikut.
2. `N/template/parts/portal`: file baru milik portal (`src/portal/**`, `mock/portal.ts`, `mock/runs.ts`, `tools/portalBlocks.mjs`), di samping `N/template/parts/flow` milik tahap 5. Disalin hanya ke portal.
3. `N/src/portal/joints.mjs`: **sambungan**, yaitu potongan kecil dari file lapis 1 yang diganti saat portal dihasilkan, dengan cara P14. Semua teks yang dicari sudah dipastikan ada tepat satu kali, di 10 file: `S/bootstrap.tsx:15` (pemberitahuan di atas app); `S/service/access.ts:88`, `:99` (hak per component); `S/session/ProfilePage.tsx:44`, `:71`, `:85` (alamat `/me`); `S/pages/overview/HomePage.tsx:26`, `:37` (blok baru); `S/resource/ResourceDetailPage.tsx:220`, `:363` (baris proses); `S/components/OpenLink.tsx:26` (rujukan ke beberapa jenis record); `S/text/id.ts:289` dan `S/text/en.ts:313` (kalimat bentrok yang tetap benar bila yang mengubah adalah proses); `N/template/files/tools/layoutRegistry.mjs:43` dan `N/template/files/tools/layoutSchema.mjs:166`, `:169` (blok dan versi layout).

### 3.3 Tautan dan pencarian antar-component

- **Pemilik rujukan** diambil dari `references` di `solution.yaml`, lalu dari nama kelas yang sama (`ProductOfferingRef` ke component yang punya `ProductOffering`). Rujukan tanpa pemilik di aplikasi ini hanya dibaca, dan disebut di hasil perintah.
- **Di form:** satu pemilih yang mencari langsung ke component pemiliknya, dengan hak orang itu. Rujukan ke beberapa jenis record tetap satu pemilih. Baris kedua tiap pilihan selalu diisi jenisnya ("Perusahaan"), karena bawaannya menampilkan id (`S/components/form/LookupPicker.tsx:301`).
- **Saat disimpan**, service bertanya kepada pemiliknya. Bila recordnya sudah tidak ada, pesannya tampil di isian itu. Bila pemiliknya mati, form tetap terisi dan bisa dikirim lagi (R1.5, bagian 4.2).
- **Di record:** nama yang dirujuk menjadi tautan bila halamannya boleh dibuka, selain itu teks biasa. Arah sebaliknya menjadi tab: halaman pelanggan punya tab Pesanan dan Tagihan (R2.1).
- **Cari** (`/search`): satu kotak untuk halaman yang dipilih di `shell.search`, hasilnya dikelompokkan per jenis. Component yang mati menjadi satu baris keterangan; hasil lainnya tetap tampil.

### 3.4 Login bersama dan pintu masuk

Tahap 1 menghasilkan satu program yang dijalankan sebagai satu atau beberapa service. **Pintu masuk adalah bagian dari program itu** (`T/platform/entry`), bukan program kedua. Pada satu service ia ikut di proses yang sama. Pada beberapa service ia berjalan sendiri (`<nama> entry`), tanpa database. Di kedua bentuk ia mendengar di `port` dan menyajikan portal, jadi nginx dan Node tidak dibutuhkan saat aplikasi berjalan. Saat portal dikembangkan, server dev meneruskan alamat semua component ke sana (P12).

| Bentuk | Orang masuk di | Yang ada di browser | Bukti yang diterima service |
|---|---|---|---|
| Satu service | component orang masuk (component domain mana pun yang punya `access.login`) | cookie sesi | cookie yang sama (P8) |
| Beberapa service | component orang masuk | cookie sesi | service yang memuatnya: cookie itu. Service lain: token dari pintu masuk |
| SSO, dan ada component orang masuk | gateway perusahaan | cookie gateway perusahaan | seperti dua baris di atas, dengan token SSO sebagai ganti cookie |
| SSO saja | gateway perusahaan | cookie gateway perusahaan | token SSO di semua service; perannya dipetakan satu `rbac.yaml` |

Pintu masuk memenuhi enam aturan:
1. Menyajikan portal hasil build, dengan header keamanan yang sama dengan `N/template/files/deploy/nginx.conf:28`.
2. Meneruskan `/<basePath>/…` ke component pemiliknya lewat `peer` (tahap 1): langsung bila di proses yang sama, lewat HTTP bila tidak. `Authorization` dan `X-Forwarded-*` dari luar dibuang, lalu alamat pengirimnya ditulis di `X-Forwarded-For` (P11). Dengan SSO, `Authorization` hanya dipercaya dari gateway perusahaan. Pada satu service, `/live`, `/ready`, `/health`, dan `/api/docs/…` ikut diteruskan, karena port-nya sama (C1).
3. Menolak perubahan yang dikirim halaman situs lain (403 `cross-site`) untuk semua component, dengan pemeriksa yang sama dengan `T/platform/account/account.go.static:63`.
4. Untuk component di service lain: bertanya `GET /access` ke component orang masuk dengan cookie orang itu, mengingat jawabannya 5 detik, lalu menyertakan token berisi id, nama, id peran, dan hak orang itu. Umurnya paling lama 60 detik. Browser tidak pernah menerimanya.
5. Sesi habis: 401 `session`. Kata sandi sementara: 403 `password-change`. Component orang masuk tidak menjawab: jawaban terakhirnya dipakai paling lama 60 detik, setelah itu 503, bukan 401 (alasannya di `T/platform/auth/auth.go.static:74`).
6. Component yang mati: 503 `component-down` dalam 1 detik.

- **Token** ditandatangani dengan `ENTRY_SECRET`, satu rahasia di `.env` aplikasi (C2); yang lama tetap diterima selama masa pergantian. Pintu masuk membuatnya untuk permintaan dari browser. Tiap service juga membuatnya saat memanggil service lain, misalnya untuk memeriksa rujukan, selalu atas nama pemanggil aslinya. Di component orang masuk, token orang hanya bisa membaca: akun, kata sandi, dan matriks hanya berubah dengan cookie atau token SSO.
- **Orchestrator** masuk sebagai sistem bernama `flow`, juga ke service yang orangnya masuk dengan kata sandi (P10). Di proses yang sama, identitasnya dibawa di `context`, yang tidak bisa diisi dari luar. Di proses lain, ia memakai token `system: true`. Haknya hanya aksi dan pencarian di daftar kemampuan component itu.
- **Sistem luar** yang memanggil aplikasi memakai `X-API-Key` (C2). Pintu masuk meneruskannya apa adanya, dan tiap service mengenalinya sendiri. Haknya hanya dari `RBAC_FILE`, bukan dari matriks; tanpa file itu jawabannya 403 (`01-yaml-aplikasi.md` 3.5).
- **Hak yang dicabut** langsung berlaku di service orang masuk (`G/docs/app-contract.md:335`), dan paling lama 5 detik kemudian di service lain. `ACCESS_CACHE=0` membuat pintu masuk bertanya setiap kali.

### 3.5 Hak akses di satu tempat

- Tempatnya matriks peran di component orang masuk, layar yang sudah ada (`S/access/MatrixPanel.tsx:17`). Barisnya ditambah fitur semua component, termasuk TMF dan orchestrator, dikelompokkan per component.
- **Satu halaman di menu = satu fitur**, dengan kolom Lihat, Buat, Ubah, Hapus. Setiap aksi ("Batalkan pesanan", "Tangani proses") adalah tombol yang diizinkan satu per satu. Generator menghitungnya dari daftar kemampuan, jadi tidak ada yang ditulis tangan. Menjawab tugas tidak butuh hak: tugas hanya sampai ke orang yang ditunjuk alurnya.
- Fitur yang belum ada di database ditambahkan saat service menyala. Karena tidak ada yang boleh mengubah haknya sendiri (`T/component/matrix.go.tmpl:284`), fitur baru langsung diberikan ke peran yang memegang semua fitur wajib (`keep`, `G/docs/app-contract.md:101`), dan dicatat di audit. Tanpa itu, admin tunggal tidak akan pernah bisa membukanya.
- **Hak awal** peran lain boleh ditulis di `solution.yaml`, supaya aplikasi langsung bisa dipakai: misalnya `identity.grants: { manajer-penjualan: { read: [order, party, stock, flow.run], do: [order.productOrder.cancel] } }` (juga `create`, `update`, `delete`, `all`). Ia hanya dipakai saat fiturnya pertama kali ditambahkan; sesudah itu admin yang mengatur. YAML domain tidak berubah.
- Matriks memberi tahu hak yang janggal: "Peran ini bisa membuat Pesanan, tetapi tidak bisa mencari Pelanggan."
- Service selalu memeriksa setiap permintaan; portal hanya menyembunyikan. Batas data (lokasi, milik sendiri) tetap hanya ada di component orang masuk.

### 3.6 Halaman

Kiri layar lebar, kanan HP 390 px. Semua nama berasal dari data dan daftar kemampuan; tidak ada kata seperti "pesanan" di kode portal.

**Beranda** (contoh: manajer penjualan)
```
┌──────────────────────────────────────────────────────────────────┐  ┌───────────────────────────────┐
│ P Penjualan                                      Budi Santoso ▾  │  │ P Penjualan               (BS)│
│ Beranda       │ Selamat siang, Budi                              │  │ Menunggu keputusan Anda (3)   │
│ Tugas saya  3 │ Menunggu keputusan Anda (3)         Lihat semua  │  │  Persetujuan manajer          │
│ Cari          │  Persetujuan manajer · Pesanan PT Maju Jaya      │  │  Pesanan PT Maju Jaya         │
│ Penjualan     │  Rp 12.500.000 · ◷ hari ini 17.00     [Periksa]  │  │  Rp 12.500.000                │
│  Pesanan      │                                                  │  │  ◷ Hari ini 17.00   [Periksa] │
│  Pelanggan    │ Perlu ditangani (1)                              │  │ Lihat semua                   │
│ Barang        │  ! Pesanan CV Sinar                              │  │ Perlu ditangani (1)           │
│  Stok         │  Berhenti di “Terbitkan tagihan”      [Tangani]  │  │  ! Pesanan CV Sinar berhenti  │
│ Keuangan      │                                                  │  │  di “Terbitkan tagihan”       │
│  Tagihan      │ Pesanan ditahan (2)                 Lihat semua  │  │                     [Tangani] │
│ Proses        │  UD Tani, hari ini 09.12 · Stok tidak cukup      │  │ ───────────────────────────── │
│  Semua proses │ Buat baru    [+ Pesanan]   [+ Pelanggan]         │  │ Beranda  Tugas 3  Cari  Menu  │
└──────────────────────────────────────────────────────────────────┘  └───────────────────────────────┘
```
- Yang tampil ditentukan **hak**, bukan nama peran. Peran dibuat admin saat aplikasi berjalan, jadi peran baru pun langsung mendapat halaman awal yang benar.
- Blok baru: `tasks` (menunggu keputusan), `attention` (proses yang perlu ditangani), dan `todo` (record pada status yang perlu tindakan: `page`, `where`, `title`). Setiap baris punya satu tombol tindakan. Blok yang kosong hilang.
- Di HP ada bilah bawah berisi empat tujuan; Menu membuka seluruh menu berkelompok. Di halaman yang punya tombol keputusan, bilah itu diganti tombolnya.

**Tugas saya**
```
┌──────────────────────────────────────────────────────────────────┐  ┌───────────────────────────────┐
│ Tugas saya                                   [Saya berhalangan…] │  │ ‹ Tugas saya                  │
│ Menunggu Anda (3)    │ Persetujuan manajer                       │  │ Persetujuan manajer           │
│ ▸ PT Maju Jaya       │ Pesanan PT Maju Jaya, 26 Des 14.02        │  │ Pesanan PT Maju Jaya          │
│   Rp 12.500.000      │ ◷ Paling lambat hari ini 17.00, 3 jam lagi│  │ ◷ Hari ini 17.00, 3 jam lagi  │
│   ◷ Hari ini 17.00   │ Pelanggan      PT Maju Jaya               │  │ Pelanggan      PT Maju Jaya   │
│   Toko Abadi         │ Nilai pesanan  Rp 12.500.000              │  │ Nilai pesanan  Rp 12.500.000  │
│   Rp 10.200.000      │ Barang         Modem Fiber X1    3 buah   │  │ Barang    Modem Fiber X1 (3)  │
│   ◷ Besok 09.00      │                Pasang baru       1 kali   │  │           Pasang baru (1)     │
│   CV Angkasa …       │ Diajukan       Rina, hari ini 14.02       │  │ Diajukan  Rina, 14.02         │
│ Pekerjaan Anda (0)   │ Disetujui: pesanan diterima, lalu tagihan │  │ Disetujui: tagihan terbit.    │
│ Terakhir diputuskan  │ diterbitkan. Ditolak atau lewat batas:    │  │ Ditolak atau lewat batas:     │
│                      │ stok dilepas dan pesanan dibatalkan.      │  │ stok dilepas, pesanan batal.  │
│                      │ [Tolak…]                      [Setujui]   │  │ [ Tolak… ]    [   Setujui   ] │
└──────────────────────────────────────────────────────────────────┘  └───────────────────────────────┘
```
- Isi dan urutannya dari `GET /task?mine=true`: yang paling dekat batasnya paling atas. Faktanya dari `show`, jadi terbaca walau orangnya tidak berhak membuka recordnya. Jumlahnya tampil di menu dan di judul tab browser.
- Tombolnya mengikuti `outcomes`. Dua jawaban berdampingan; lebih dari dua, yang pertama menjadi tombol utama dan sisanya di bawahnya. Jawaban yang wajib beralasan berakhiran "…". Pembatalan yang harus dikerjakan orang punya satu tombol: "Sudah dikerjakan".
- Jawaban ditanyakan sekali lagi dengan kalimat akibatnya, lalu dikirim dengan `If-Match` dan `Idempotency-Key`. Ketukan ganda tetap satu jawaban.
- Dibaca ulang setiap 30 detik selama halaman terlihat, dan saat orang kembali ke tab. Tugas yang sudah dijawab orang lain tidak hilang tiba-tiba: kartunya menjadi keterangan siapa dan kapan.
- "Saya berhalangan…" menunjuk pengganti dari daftar nama, beserta tanggalnya (`/absence`). Tugas yang dijawab sebagai pengganti menyebutnya: "Anda menggantikan Sari."
- Pekerjaan mengisi form dan tinjauan akses (blok `work` yang sudah ada, `S/pages/overview/HomePage.tsx:24`) tampil di halaman yang sama.

**Semua proses**
```
┌──────────────────────────────────────────────────────────────────┐  ┌───────────────────────────────┐
│ Semua proses                                     [Mulai proses…] │  │ Semua proses         [Mulai…] │
│ ! Bagian Tagihan tidak menjawab sejak 13.05. 14 proses menunggu. │  │ ! Tagihan tidak menjawab.     │
│ [Aktif 170] [Perlu ditangani 1] [Berjalan 128] [Menunggu 41]     │  │   14 proses menunggu.         │
│ Cari nomor atau nama…        [Alur: semua ▾]  [Tanggal: semua ▾] │  │ [Aktif 170] [Perlu ditangani… │
│ Proses                      Sekarang              Status         │  │ Cari…                [Filter] │
│ 1042 Pesanan CV Sinar       Terbitkan tagihan     ! Perlu        │  │ ! Perlu ditangani             │
│ Pesanan sampai tagihan      sejak 14.05             ditangani    │  │ 1042 Pesanan CV Sinar         │
│ 1047 Pesanan PT Maju Jaya   Persetujuan manajer   ◷ Menunggu     │  │ Berhenti di “Terbitkan        │
│ Pesanan sampai tagihan      s.d. hari ini 17.00                  │  │ tagihan” sejak 14.05       ›  │
│ 1–25 dari 170                                    ‹ 1 2 3 … 7 ›   │  │ ◷ 1047 Pesanan PT Maju Jaya › │
└──────────────────────────────────────────────────────────────────┘  └───────────────────────────────┘
```
- Saringan dan jumlah dikerjakan service; portal memuat 25 baris. Saringannya khusus proses (`status`, `flow`, `q`, tanggal), jadi halaman ini punya file sendiri yang memakai tabel yang sudah ada (`S/resource/ResourceListPage.tsx:352`).
- Status selalu ikon dan kata: Ditunda (`held`), Berjalan, Menunggu, Perlu ditangani, Sedang dibatalkan, Selesai, Berhenti (`ended.as: stopped`, dengan judulnya), Dibatalkan (`undone`, yang sudah dikerjakan dikembalikan), Dihentikan (`cancelled`, tanpa mengembalikan apa pun).
- Bagi yang berhak menangani, baris paling atas menyebut bagian yang mati dan berapa proses yang menunggunya (`GET /engine`), supaya 14 proses tidak terbaca sebagai 14 masalah. Kejadian yang gagal diproses dibuka dari sana juga: Proses lagi, atau Buang dengan alasan.
- "Mulai proses…" menampilkan alur yang boleh dimulai orang. Pertanyaannya (`ask`) menjadi form biasa dengan pemilih, dengan cara dialog aksi yang sudah ada (`S/resource/StepDialog.tsx:33`).

**Satu proses**
```
┌──────────────────────────────────────────────────────────────────┐  ┌───────────────────────────────┐
│ ‹ Semua proses                                                   │  │ ‹ Semua proses                │
│ 1042 Pesanan CV Sinar                          ! Perlu ditangani │  │ 1042 Pesanan CV Sinar         │
│ Pesanan sampai tagihan, versi 3 · mulai hari ini 13.02           │  │ ! Perlu ditangani             │
│                                                                  │  │ Berhenti di “Terbitkan        │
│ Berhenti di “Terbitkan tagihan”                                  │  │ tagihan”. Bagian Tagihan      │
│ Bagian Tagihan tidak menjawab selama 1 jam, 14 kali dicoba.      │  │ tidak menjawab selama 1 jam.  │
│ Aman diulang: tagihannya tidak akan terbit dua kali.             │  │ Aman diulang.                 │
│ [Ulangi sekarang]   [Lewati…]                 [Batalkan proses…] │  │ [      Ulangi sekarang      ] │
│ Langkah │ Gambar alur │ Riwayat                                  │  │ [ Lewati… ]     [ Batalkan… ] │
│ ✓ Pesan stok          13.02  3 Modem Fiber X1                    │  │ ✓ 13.02 Pesan stok            │
│ ✓ Pesanan besar?      13.02  Lainnya: nilai pesanan Rp 8.000.000 │  │ ✓ 13.02 Pesanan besar?        │
│ ✓ Terima pesanan      13.02                                      │  │ ✓ 13.02 Terima pesanan        │
│ ! Terbitkan tagihan   13.05  14 percobaan, terakhir 14.05        │  │ ! 13.05 Terbitkan tagihan     │
└──────────────────────────────────────────────────────────────────┘  └───────────────────────────────┘
```
- Tombolnya mengikuti `may` dan penyebabnya (`flow-api.md` bagian 8). Dialog **Ulangi** menyebut langkah yang diulang, **Lewati** menyebut langkah berikutnya, dan **Batalkan** menyebut yang dikembalikan serta yang tidak bisa dikembalikan beserta sebabnya, dari `undo` tiap langkah. Dua yang terakhir meminta alasan.
- Langkah di component sendiri selalu aman diulang, dan layarnya mengatakan itu. Untuk sistem lain yang jawabannya hilang (`unsure`), orang memeriksa di sana dulu, lalu memilih "Belum terjadi, ulangi" atau "Sudah terjadi, lanjutkan".
- Bila hasil langkah yang dilewati dipakai langkah lain (`needs-output`), orang memilih recordnya dari daftar, misalnya tagihan yang dibuat sendiri.
- Cabang bersamaan tampil di bawah judulnya masing-masing, langkah per baris dilipat ("Periksa setiap barang: 2 dari 5"), alur lain menjadi tautan ke prosesnya, dan syarat menyebut sebab pilihannya. Isian pribadi hanya disebut namanya (`personal`). Tugas yang tidak punya pemutus mendapat tombol "Alihkan…".
- Dibaca ulang tiap 10 detik selama prosesnya belum selesai. **Tempat gambar tahap 5:** tab "Gambar alur" berisi `RunPicture`; memilih langkah di gambar membuka rincian yang sama dengan garis waktu. Tanpa `src/flow`, garis waktunya tetap lengkap.

**Proses di halaman record**
```
┌──────────────────────────────────────────────────────────────────┐  ┌───────────────────────────────┐
│ Pesanan › PT Maju Jaya, 26 Des 14.02                             │  │ ‹ Pesanan                     │
│ PT Maju Jaya  ● Diterima                        [Ubah]  [Aksi ▾] │  │ PT Maju Jaya  ● Diterima      │
│                                                                  │  │ [Ubah]                    […] │
│ ◷ Menunggu persetujuan manajer, paling lambat hari ini 17.00     │  │ ◷ Menunggu persetujuan        │
│ Proses 1047, Pesanan sampai tagihan                 Lihat proses │  │ manajer, s.d. hari ini 17.00  │
│ Ringkasan │ Barang 2 │ Proses 1                                  │  │ Ringkasan │ Barang 2 │ Prose… │
└──────────────────────────────────────────────────────────────────┘  └───────────────────────────────┘
```
- Barisnya di atas tab, juga di atas form ubah, hanya untuk proses yang belum selesai. Bila lebih dari satu, yang perlu ditangani tampil dan sisanya "1 proses lain". Tab Proses memuat semuanya. "Lihat proses" hanya tampil bagi yang berhak membukanya.
- Saat prosesnya maju, record dibaca ulang tanpa memindahkan layar.
- Menu Aksi juga menawarkan alur yang bisa dimulai dari record itu, dengan isiannya sudah terisi.

**Isi tiap keadaan**

| Halaman | Kosong | Memuat | Gagal | Penuh | Tidak berhak |
|---|---|---|---|---|---|
| Beranda | "Tidak ada yang menunggu Anda." dan pintasan | tiap blok sendiri; yang siap tampil dulu | hanya blok itu: "Bagian Stok sedang tidak bisa dihubungi. Dicoba lagi sendiri." | 3 baris per blok, lalu "Lihat semua (48)" | blok tidak tampil; tanpa hak apa pun: "Anda belum diberi peran. Hubungi admin aplikasi ini." |
| Tugas saya | "Tidak ada yang menunggu keputusan Anda." dan yang terakhir diputuskan | tiga kartu kerangka | "Tugas tidak bisa dimuat. Dicoba lagi sendiri." Daftar terakhir tetap tampil | 20 per muat, "Tampilkan 20 lagi" | tautan tugas orang lain: "Tugas ini bukan untuk Anda." |
| Semua proses | "Belum ada proses. Proses dimulai sendiri, misalnya saat pesanan dibuat." | baris kerangka | pesan dan "Coba lagi"; daftar terakhir tetap tampil | halaman bernomor; jumlahnya dari service | tidak ada di menu; lewat alamat: "Anda tidak punya izin untuk melihat proses." |
| Satu proses | "Baru dimulai, belum ada langkah yang selesai." | judul dan empat baris kerangka | "Tidak ada proses di alamat ini. Tautannya mungkin tidak lengkap." | lebih dari 50 langkah: bagian tengahnya dilipat | tanpa hak menangani: garis waktu tampil tanpa tombol |
| Di record | baris tidak ada; di tab: "Belum ada proses untuk pesanan ini." | baris tipis | "Proses tidak bisa ditampilkan sekarang. Data pesanan tetap bisa dipakai." | "1 proses lain" | baris dan tab tidak ada |

**Contoh kalimat**

| Saat | Yang tampil |
|---|---|
| Menyetujui | "Setujui pesanan PT Maju Jaya senilai Rp 12.500.000? Pesanan diterima, lalu tagihan diterbitkan." |
| Pengajuan sendiri | "Anda yang mengajukan pesanan ini, jadi orang lain yang memutuskan." |
| Record berubah sesudah diminta | "Pesanan ini diubah pukul 14.30, sesudah persetujuan diminta. Buka pesanannya dulu sebelum memutuskan." |
| Koneksi putus saat menjawab | "Belum terkirim. Jawaban Anda masih di sini. Tekan lagi setelah tersambung." |
| Sistem lain tidak menjawab | "Jasa kirim tidak sempat menjawab, jadi pengirimannya mungkin sudah tercatat. Periksa di sana dulu supaya tidak terkirim dua kali." |
| Lewati | "Terbitkan tagihan dianggap selesai, lalu prosesnya berakhir. Pilih tagihan yang Anda buat sendiri." |
| Batalkan | "Proses berhenti. Yang dikembalikan: Lepas stok. Yang tidak bisa dikembalikan: tagihan yang sudah dikirim." |
| Mengubah record yang sedang diproses | "Pesanan ini sedang diproses (Pesanan sampai tagihan). Perubahan Anda bisa memengaruhi langkah berikutnya." |

### 3.7 Mencoba seluruh portal tanpa service

- `npm run dev:mock` menjalankan satu program saja, tanpa service, PostgreSQL, atau RabbitMQ. Tiap component memakai API tiruan yang sudah ada; ia dipasang per alamat, jadi beberapa bisa berjalan bersama (`N/template/files/mock/mockApi.ts:585`). `mock/portal.ts` di depannya memberi satu login dan hak dari matriks contoh.
- `mock/runs.ts` berisi proses dan tugas contoh untuk setiap status, dibuat dari alur di aplikasi itu. Menyetujui sebuah tugas memajukan prosesnya.
- Panel **Keadaan contoh**, yang tidak ada di hasil build: ganti orang, matikan satu bagian, akhiri sesi, cabut hak, perlambat koneksi, isi 5.000 proses, dan jawaban orang lain. Uji otomatis memakai keadaan yang sama lewat alamat (`?keadaan=`).

### 3.8 Pilihan yang ditolak

| Pilihan | Alasan |
|---|---|
| Menambah titik sambung di mesin bersama | lebih rapi, tetapi mengubah byte setiap app (D10, P13) |
| Menyalin file mesin untuk portal | cepat tertinggal; `App.tsx` diubah sesi lain pada hari plan ini ditulis |
| Program gateway tersendiri, atau nginx | program kedua yang harus dikompilasi, dirilis, dan dijaga; nginx tidak bisa membuat token atau menyebut bagian mana yang mati |
| Setiap service membaca tabel sesi | tidak bisa bila `database: per-service`, dan mengikat semua service pada tabel satu component |
| Pasangan kunci (ES256) untuk token | lebih aman bila tiap service dijalankan tim berbeda, tetapi menambah empat pengaturan. Di sini semua service satu program dengan satu `.env`; bisa diganti kemudian tanpa mengubah portal |
| Siaran langsung ke browser untuk tugas dan proses | satu sambungan per orang yang harus dijaga; membaca ulang tiap 30 detik cukup untuk batas waktu berjam-jam |

## 4. Kontrak

### 4.1 Yang diberikan

**Langkah `portal`** untuk `shared/solution/steps/` (tahap 1). `write` menulis `results/solutions/<nama>/portal/`. `start` membangun `portal/dist` bila sumbernya berubah, sebelum proses dijalankan. `processes` menambah proses pintu masuk bila ada beberapa service. Isinya tiga fungsi yang deterministik dan tidak menulis file sendiri, di `N/src/portal/index.mjs`:
```js
portalSpec(model, capabilities)   // → { spec, text, warnings }   neudela-fe/v2
portalFiles(spec, { layout })     // → Map<path, isi>             seluruh app
starterPortalLayout(spec)         // → teks                       neudela-layout/v2, hanya bila file layout belum ada
```

**Paket `T/platform/entry`** untuk tahap 1 (pintu masuk dan pemeriksa bukti) dan tahap 3 (identitas sistem). `AUTH_MODE` tiap proses: `password` bila memuat component orang masuk, `entry` untuk yang lain. Dengan SSO, `jwt` menggantikan `password`; tanpa component orang masuk, `jwt` di semua proses.
```go
func New(cfg Config, peers *peer.Directory) http.Handler       // pintu masuk
func Verifier(inner auth.Verifier, cfg Config) auth.Verifier   // sistem di dalam proses, lalu cara masuk yang ada, lalu token
func Inside(ctx context.Context) context.Context               // orchestrator memanggil component di proses yang sama
func Sign(r *http.Request, cfg Config) error                   // memanggil proses lain, atas nama siapa pun di context-nya: orang, orchestrator, atau sistem luar
```

**Jawaban component orang masuk dan pintu masuk, serta isi token:** [access.example.json](kontrak/access.example.json), untuk tahap 1, 3, dan 5. Isinya `GET /access`, `/access/role`, `/access/person`, token orang, token orchestrator, dan penolakan `session`, `password-change`, `cross-site`, serta `component-down`. Bentuknya mengikuti service yang sekarang (`T/component/session.go.tmpl:141`, `T/platform/apperr/apperr.go.tmpl:90`, `T/platform/account/gate.go.static:27`). Yang baru di `GET /access` hanya `roleIds` dan `components`.

**Layar untuk tahap 5.** Alamat `/flow` memuat `src/flow/index.tsx`, dengan menu hanya bagi pemegang `flow:flow:read`. Isi `template/parts/flow` ikut bila aplikasinya punya orchestrator. `src/portal/service.ts` memberi `apiAt(component)`, dan `src/portal/components.ts` memberi `CURRENCY` dan `TIME_ZONE`.

**Proses yang berjalan** (C9). Tahap 4 membuat panel sebab, panel tindakan, riwayat, dan semua kalimatnya, di `src/portal/runs/words.ts`. `RunPicture` dari tahap 5 menerima kalimat tiap langkah lewat `say`, jadi `src/flow` dan `src/portal` tidak saling mengimpor:
```tsx
<RunPicture run={run} say={stepSentence} picked={step} onPick={setStep} />
```

**Dua API tiruan di satu alamat dasar** (C10). Orchestrator punya satu alamat dasar (`/api/flow/v1`), dan dua plugin Vite yang menjawabnya:

| | `flowMock` di `mock/flow.ts` (tahap 5) | `runsMock` di `mock/runs.ts` (tahap 4) |
|---|---|---|
| Kata pertama yang dijawab | `flow`, `catalog` | `run`, `task`, `absence`, `event`, `engine` |
| Yang dibutuhkan dari yang lain | jumlah proses per alur, lewat `runs: runs.count` | isi alur, lewat `GET /flow/{id}/version/{n}` di alamat yang sama |
| Bila yang lain tidak ada | jumlahnya dari data contoh | alurnya dari data contoh |

- Yang dibandingkan adalah **kata pertama sesudah alamat dasar, secara utuh**. Yang bukan miliknya diteruskan dengan `next()`. Jadi urutan keduanya tidak berpengaruh, masing-masing bisa dipakai sendiri, dan tidak ada file yang mengimpor file tahap lain. Siapa pemanggilnya ditanyakan ke `GET /access` dengan cookie yang sama.
- `vite.config.ts` memasang semuanya berurutan: penjaga dari `mock/portal.ts` (sesi, hak, component mati, koneksi lambat), API tiruan tiap component, `flowMock`, `runsMock`, lalu 404 dari `mock/portal.ts`. Tanpa 404 itu, Vite menjawab alamat yang salah dengan halaman portal.
- Component orchestrator tidak memakai `mockApi`, karena `mockApi` menjawab 404 untuk semua yang tidak dikenalnya (`N/template/files/mock/mockApi.ts:616`), sehingga plugin sesudahnya tertutup.

### 4.2 Yang dibutuhkan

Semuanya sudah disepakati di rencana induk bagian 9. Nomor `R` di bawah adalah yang disebut di sana.

- **Tahap 1** (C1 sampai C4): model `oda-solution-model/v1`, `peer`, dan daftar langkah. R1.1: langkah `backend` meneruskan isi `capabilities.json`, juga saat `dryRun`. R1.2: `identity.grants` (sudah ada di skema). R1.3: 1.T3 menyiapkan tempatnya, lalu T5 dan T7 mengisinya. R1.4: `run` dan berkas penerapan menyalakan pintu masuk di `port` sesudah component orang masuk siap, menyertakan `portal/dist`, dan membuat `ENTRY_SECRET` sendiri saat pengembangan. R1.5: 503 `component-down` dengan `component` bila pemilik rujukan tidak menjawab.
- **Tahap 2** (C5, C6): `capabilities/v1` dan `GET /<koleksi>/{id}/actions`. R2.1: `filters` pesanan dan tagihan memuat `customer`. R2.3: pesanan punya sebutan yang bisa dibedakan orang.
- **Tahap 3** (C8): `flow-api.md` v1, yang sudah memuat akibat tiap jawaban (R3.1, `then`), ringkasan proses bagi pembaca record (R3.2, `GET /run?about=<component>.<resource>/<id>`), alur yang bisa dimulai (R3.3), isian tugas dan proses yang tadinya kurang (R3.4), dan `mine=true` (R3.5).
- **Tahap 5** (C9, C10): `FlowPage`, `RunPicture`, dan `flowMock`.

## 5. Kejadian sulit

Angka dalam kurung = nomor di bagian 7 rencana induk. `E` = uji browser dengan data tiruan, `G` = uji Go pintu masuk (T5, T7), `L` = uji dengan service sungguhan (T13).

| Kejadian | Perilaku portal | Uji |
|---|---|---|
| Semua lancar (1) | baris proses muncul di pesanan, tugas muncul di manajer, disetujui dari HP, tagihannya terlihat di halaman pelanggan | L |
| Stok tidak cukup, atau rebutan stok terakhir (2, 7) | sebab penolakan tampil dengan kalimat dari daftar kemampuan; pesanan yang ditahan masuk blok `todo` | E, L |
| Dibatalkan di tengah proses (3) | "Sedang dibatalkan"; tugasnya tertutup dengan "Tidak perlu diputuskan lagi: Pesanan dibatalkan" | E, L |
| Satu component mati, lalu hidup (4) | menunya tetap ada, halamannya memberi tahu dan mencoba lagi sendiri tiap 15 detik; blok, tab, dan pemilih lain tetap jalan; form yang gagal disimpan tetap terisi | G, E, L |
| RabbitMQ mati (5) | pesanan tersimpan; setelah 30 detik: "Prosesnya belum dimulai. Pesanan ini sudah tersimpan, jadi tidak perlu dibuat lagi." Yang berhak bisa menekan "Mulai prosesnya". Tidak ditampilkan untuk alur yang punya syarat mulai (`conditional`), karena memang belum tentu ada prosesnya | E |
| Orchestrator mati (8) | hanya Tugas, Proses, dan baris proses yang berhenti; jawaban yang belum terkirim tetap di layar dengan kunci yang sama | G, E, L |
| Persetujuan lewat batas (10) | tugas tertutup sendiri; jawaban sesudahnya: "Batas waktunya lewat pukul 17.00, jadi tugas ini sudah ditutup." | E, L |
| Pembatalan juga gagal (11) | "Perlu ditangani", dengan cara menyelesaikannya sendiri lalu "Lewati" | E, L |
| Versi alur baru saat proses lama berjalan (9); alur salah susun (12) | proses menampilkan langkah dan nomor versinya sendiri; `unclear`, `input`, dan `too-long` menjadi kalimat yang menyebut isian atau langkahnya | E |
| Dua orang menjawab tugas yang sama | yang kedua membaca "Sudah disetujui Sari 2 menit lalu. Jawaban Anda tidak dikirim." | E, L |
| Sesi habis saat mengisi form | dialog masuk di tempat (`S/session/SessionEnd.tsx:60`), isian tetap ada; bila orang lain yang masuk, app dimuat dari awal | E |
| Hak dicabut | hilang dari menu setelah penolakan pertama; isian yang terbuka tetap terbaca | G, E |
| Proses mengubah data yang sedang diubah orang | atribut yang berbeda tersimpan berdampingan; atribut yang sama: dialog "Data ini baru saja berubah" dengan kedua nilainya (`S/resource/ConflictDialog.tsx:11`) | E |
| Component orang masuk mati | yang sudah masuk tetap bekerja sampai 60 detik; halaman masuk menyebut sebabnya dan mencoba lagi | G, E |
| Koneksi lambat atau putus | kerangka, lalu daftar terakhir tetap tampil; jawaban tidak pernah dikirim diam-diam kemudian | E |
| Ribuan proses | 25 baris per halaman; halaman pertama tampil di bawah 1 detik dengan 5.000 proses | E, L |
| Layar 390 px | tidak ada geseran mendatar, area sentuh paling sedikit 44 px, tombol keputusan selalu terlihat | E |

## 6. Tugas

Setiap tugas berakhir dengan keadaan yang bisa di-commit: sumber dulu, lalu hasil generate. Di setiap tugas, golden v1, kedua portal lama, golden Go, dan `make same-output` (1.T0) harus tetap sama; perubahan di `T/` selalu di dalam `{{if .Solution}}` atau di paket opsional. `1.T2` = tahap 1, tugas T2. Urutannya mengikuti rencana induk bagian 8, satu tugas sekaligus di jalur ini:

| Gelombang | Urutan | Bersamaan dengan | Yang menunggunya |
|---|---|---|---|
| 2 | **T5** → T1 → T2 → T3 → T4 → T6 → T7 → T8 | tahap 3: T3 sampai T11, dan T13 | 3.T6 menunggu T5; 5.T12 menunggu T3 |
| 3 | T9 → T10 → T11 → T12 | tahap 5: T1 sampai T12 | gelombang 4 |
| 4 | T13, sesudah 3.T14 | tidak ada | 5.T13 |
| sesudahnya | T14 | | |

Hanya T13 yang membutuhkan mesin alur. T1 sampai T12 memakai kontrak yang sudah dibekukan dan data tiruan, jadi tetap bisa berjalan bila tahap 3 terlambat.

**Gelombang 2: portal, login, dan hak**
- **T5. Bukti orang dan sistem.** Token, `entry.Verifier`, `entry.Sign`, dan identitas orchestrator. Paling dulu, karena 3.T6 memakainya. *Menunggu:* 1.T3, 1.T4.
  - File: `T/platform/entry/{token,verifier,sign}.go.static` beserta test, `G/scripts/entry-test.sh` (menyalin paketnya ke modul sementara, lalu `go test`). Dipasang di tempat yang disiapkan 1.T3: satu baris di `plan.Parts` (`G/internal/plan/plan.go:62`), pembungkus `verifier` (`T/service/app.go.tmpl:239`), dan `Proof` milik `peer`.
  - Uji: isi token sama dengan `access.example.json`; rahasia, umur, dan penerbit yang salah ditolak; rahasia lama masih diterima; token orang tidak bisa mengubah apa pun di component orang masuk; sistem hanya bisa yang ada di daftar kemampuan; `Sign` membawa orang, orchestrator, dan kunci sistem luar dengan benar; tidak ada header yang bisa meniru panggilan dari dalam.
- **T1. Format `neudela-fe/v2`.** Dibaca, dan tiap component diperiksa dengan aturan v1. Juga ditolak: isian JSON, id yang diketik, halaman yang tidak ada. *Menunggu:* gelombang 0.
  - File: `N/schema/neudela-fe.v2.schema.json`, `N/src/portal/{load,validate}.mjs`, contoh `N/golden/portal/{penjualan,pengadaan}.yaml`.
  - Uji: `N/tools/portal-check.mjs`: kedua contoh lolos, dan 12 kesalahan ditolak dengan menyebut tempatnya.
- **T2. Dari model ke spec portal.** `portalSpec` dan `starterPortalLayout`, dengan menu berkelompok. *Menunggu:* T1, 2.T7.
  - File: `N/src/portal/{index,fromModel,names,references,starter}.mjs`; model dan daftar kemampuan kedua contoh direkam dari hasil gelombang 1 ke `N/golden/portal/`, supaya pemeriksaannya tidak butuh Go atau `documents/`.
  - Uji: `portal-check`: dua kali jalan sama persis; semua `references` menjadi pemilih; tidak ada teks yang memuat id, JSON, nama endpoint, atau istilah TMF, dan semuanya dalam bahasa aplikasi.
- **T3. App portal.** `portalFiles`: banyak component, tautan, pencarian, bilah HP, dan tempat untuk tahap 5 (4.1). *Menunggu:* T2, 1.T7.
  - File: `N/src/portal/{files,joints}.mjs`, isi `shared/solution/steps/portal.mjs`; `N/template/parts/portal/src/portal/{service,components,availability}.ts` dan `{Notices,Part,SearchPage,MenuPage}.tsx`; fungsi di `N/src/emitApp.mjs` dibuka untuk dipakai bersama; `N/tools/neudela-typecheck.mjs`; `N/README.md`.
  - Uji: `N/golden/portal/*.sha256`; setiap sambungan ditemukan tepat satu kali; `neudela-typecheck.mjs --portal`.
- **T4. Data tiruan seluruh portal.** Satu login, hak lintas component, panel Keadaan contoh, urutan pemasangan di 4.1, dan kerangka uji browser. *Menunggu:* T3.
  - File: `N/template/parts/portal/mock/{portal,panel}.ts`, `N/src/portal/mock.mjs`, `N/tools/portal-e2e.mjs` (satu file per `--part` di `N/tools/portal-e2e/`).
  - Uji: `N/tools/portal-mock-check.mjs`, tanpa browser: 401, 403, component mati, dan matriks, dengan bentuk jawaban dari `access.example.json`.
- **T6. Hak seluruh component di satu matriks.** Satu fitur per halaman menu (`<component>-<resource>`), satu tombol per aksi (`permission`-nya di daftar kemampuan); `/access` baru, `/access/role`, `/access/person`, `grants`, dan fitur baru saat service menyala. `Principal` ikut membawa id peran; sekarang hanya namanya (`T/component/access.go.tmpl:163`). *Menunggu:* 1.T2, 2.T7.
  - File: `G/internal/rights/` (baru), `G/internal/gen/security.go`, `T/component/{access,session,matrix}.go.tmpl`, `specs/solutions/penjualan/people.domain.yaml` (component orang masuk beserta peran yang dipakai alurnya; bisa disalin untuk aplikasi baru).
  - Uji: `G/scenarios/solution/access_test.go` dengan PostgreSQL: satu service berisi component orang masuk dan TMF622. Orang tanpa hak mendapat 403; hak yang diberikan atau dicabut berlaku di permintaan berikutnya; admin tunggal mendapat fitur baru.
- **T7. Pintu masuk.** Keenam aturan di 3.4, di dalam proses dan sebagai proses sendiri. *Menunggu:* T5, T6, 1.T3, 1.T4.
  - File: `T/platform/entry/{server,portal,forward}.go.static` beserta test, perintah `entry` di `T/service/app.go.tmpl`, `processes` di `shared/solution/steps/portal.mjs`, `N/tools/portal-live.mjs`.
  - Uji: `entry-test.sh` dengan component tiruan: tiap aturan; bukti palsu dari luar tidak pernah sampai ke service; `X-API-Key` sampai apa adanya; hak dicabut berlaku dalam 5 detik; component mati dijawab di bawah 1 detik; kirim file 6 MB; header sama dengan `nginx.conf`; tidak ada token di jawaban maupun log. `portal-live.mjs` (satu service) dan `--split`, dengan PostgreSQL, dari masuk sampai keluar.
- **T8. Beranda dan keadaan sulit.** Beranda menurut hak; component mati, sesi habis, hak dicabut, dan data berubah tampil seperti di 3.6 dan 5. *Menunggu:* T4.
  - File: `N/template/parts/portal/src/portal/{blocks.tsx,Todo.tsx,text.ts,portal.css}`, `N/template/parts/portal/tools/portalBlocks.mjs`.
  - Uji: `portal-e2e.mjs --part dasar` untuk contoh A dan B pada 1440, 768, dan 390 px, terang dan gelap, termasuk aplikasi tanpa orchestrator.

**Gelombang 3: layar proses, dengan data tiruan.** Letaknya di `N/template/parts/portal/src/portal/`.
- **T9. Tugas saya, dan proses tiruan.** Halaman, jumlah di menu, pengganti, dan `runsMock` (4.1) dengan `/run`, `/task`, dan `/absence`: proses contoh di setiap status, yang maju bila tugasnya dijawab. *Menunggu:* T4.
  - File: `tasks/*`, `N/template/parts/portal/mock/runs.ts`.
  - Uji: `--part tugas`: menjawab dari HP, ketukan ganda, sudah dijawab orang lain, lewat batas, pengajuan sendiri, pembatalan manual, dan koneksi putus. `portal-mock-check`: tiap alamat di `flow-api.md` dijawab tepat satu plugin, dan alamat yang tidak dikenal dijawab 404. Dua kata milik `flowMock` diperiksa sesudah kedua jalur digabung.
- **T10. Melihat proses, dan kalimatnya.** Daftar, garis waktu, riwayat, panel sebab, dan tempat `RunPicture`. `runSentence` dan `stepSentence` dipakai juga oleh tugas, Beranda, halaman record, dan kartu di gambar. *Menunggu:* T9.
  - File: `runs/{RunsPage,RunPage,Timeline,Cause}.tsx`, `runs/words.ts`.
  - Uji: `--part proses`: semua status, kesebelas jenis langkah, 5.000 proses, tanpa hak, dengan pengganti `RunPicture` dan tanpa `src/flow`. `portal-check`: setiap kode di `flow-api.md` bagian 4, 7, dan 8 punya kalimat dalam kedua bahasa, kecuali enam yang hanya dijawab `/flow` (`shape`, `rights`, `exists`, `problems`, `unchanged`, `behind`; milik tahap 5).
- **T11. Menangani proses.** Panel tindakan (Ulangi, Lewati, Batalkan, Alihkan, Mulai) beserta akibatnya, kejadian gagal, dan keadaan mesin; `runsMock` ditambah `/event` dan `/engine`. *Menunggu:* T10.
  - File: `runs/{Act,Start,Engine}.tsx`, `N/template/parts/portal/mock/runs.ts`.
  - Uji: `--part tangani`: setiap penyebab di `flow-api.md` bagian 8, `unsure`, `needs-output`, proses yang sudah berjalan untuk hal yang sama, dan kejadian gagal. Selama `flowMock` belum ada, `GET /flow` dijawab pengganti kecil milik ujinya; sesudah digabung, uji yang sama dijalankan lagi dengan `flowMock`.
- **T12. Proses di record dan Beranda.** Baris proses, tab Proses, peringatan di form ubah, blok `tasks` dan `attention`. *Menunggu:* T8, T11.
  - File: `RecordTop.tsx`, `RunBlocks.tsx`.
  - Uji: `--part record`: proses maju saat halaman terbuka, orchestrator mati, dan proses yang belum mulai.

**Gelombang 4, dan yang ditunda**
- **T13. Kedua aplikasi dengan service sungguhan.** Selisih antara data tiruan dan mesin alur ditemukan dan diperbaiki. *Menunggu:* T7, T12, 3.T14.
  - File: `N/tools/portal-live.mjs`, `N/tools/portal-story-e2e.mjs`.
  - Uji: cerita A dan B, masing-masing satu service dan beberapa service, dengan semua baris bertanda `L` di bagian 5.
- **T14. Component dari app terpisah** (selesai 31 Desember, bagian 12). Halamannya dimuat dari app lain dengan login dan hak yang sama; tautannya ke component lain masih teks biasa. *Menunggu:* T13, dan hanya bila ada tim yang merilis sendiri.
  - File: `N/src/portal/remotes.mjs` dan `components.<id>.remote: { entry }` di v2. Uji: `--part remote`, dengan cara `results/fe-neudela/neudela-lab/e2e/mfe-host.mjs`.

## 7. Pengujian

```powershell
node generators/fe-neudela/tools/portal-check.mjs              # statis, seperti portal-mock-check.mjs; --update merekam golden
node generators/fe-neudela/tools/neudela-typecheck.mjs --portal
node generators/fe-neudela/tools/portal-e2e.mjs --part tugas   # browser, data tiruan
bash generators/be-go/scripts/entry-test.sh <folder>           # bukti dan pintu masuk, tanpa database
node generators/fe-neudela/tools/portal-live.mjs --split       # service sungguhan dan PostgreSQL
```

- **Gate baru** di `shared/tools/check-all.mjs`: `portal-check` dan `portal-mock-check` selalu berjalan; typecheck dan E2E portal hanya dengan `--neudela-build`.
- **Gate yang tidak boleh berubah hasilnya:** `fe-neudela-golden`, `neudela-layout-check`, `neudela-upgrade-check`, screenshot `neudela-lab` per piksel, `make verify`, dan `make same-output`.
- **Beban:** satu pemeriksaan tipe memerlukan sekitar 1 GB, jadi typecheck, E2E, dan `portal-live` tidak dijalankan bersamaan.
- **Worktree:** disiapkan seperti di `01-yaml-aplikasi.md` bagian 6, ditambah `npm ci` di `results/fe-neudela/neudela-lab`. `.env` untuk `portal-live` dibuat dari contohnya, dengan database berakhiran `_test`.
- **Belum bisa diuji di komputer ini:** SSO perusahaan sungguhan (hanya tiruan `N/tools/ssoGateway.mjs`), RabbitMQ (F13), Kubernetes, dan race detector Go tanpa WSL.

## 8. Cara menambah kemampuan

Contoh: menambah component **Keluhan** (TMF621) ke aplikasi penjualan.

1. Tambahkan `{ id: complaint, spec: tmf621/5.0.0 }` dan rujukannya ke pelanggan di `solution.yaml`, lalu jalankan `tmfgen solution generate`.
2. Halaman, menu, pemilih pelanggan, tab Keluhan di halaman pelanggan, baris di matriks, jalan dari pintu masuk, dan data tiruannya ikut terbentuk. Tidak ada kode portal yang diubah.
3. Admin memberi haknya di halaman Peran, lalu menunya muncul bagi yang berhak.

Blok halaman baru, misalnya kalender, berarti satu entri di `tools/portalBlocks.mjs` (nama dan pilihannya) dan satu komponen di `src/portal/blocks.tsx`. Sambungannya tidak bertambah.

## 9. Di luar lingkup

Kanvas dan uji coba alur (tahap 5), pemberitahuan lewat email atau WhatsApp, aplikasi HP terpasang, bekerja tanpa koneksi, laporan dan grafik, serta batas data per lokasi di luar component orang masuk.

## 10. Risiko dan pertanyaan untuk pemilik

- **Mesin bersama berubah dan sambungan tidak cocok lagi:** generator berhenti dan menyebut sambungannya; `portal-check` menemukannya dalam satu menit.
- **Pintu masuk menjadi satu titik mati:** ia tidak menyimpan apa pun, jadi bisa dijalankan dua salinan.
- **Rahasia pintu masuk bocor:** penyerang bisa menyamar di component lain, tetapi tidak bisa mengubah akun atau hak. Rahasianya bisa diganti tanpa menghentikan aplikasi.
- **Data tiruan berbeda dari mesin alur:** bentuknya diperiksa terhadap contoh kontrak yang sama, lalu T13.

1. **Perlukah pemberitahuan di luar portal pada versi pertama?** (Q13) Persetujuan hanya terlihat bila orangnya membuka portal, padahal ada batas waktunya. *Saran:* mulai dari portal saja. Email menjadi tambahan pertama, karena mesin alur sudah mengirim kejadian pemberitahuannya.
2. **Siapa yang boleh melihat proses?** (Q9) Isi sebuah proses bisa memuat nama dan nilai dari bagian lain. *Saran:* yang bisa membuka sebuah pesanan melihat keadaan prosesnya secara ringkas di halaman itu. Semua proses, isi tiap langkah, dan tombol penanganan hanya untuk peran yang diberi hak.
3. **Bolehkah form standar dimulai dari yang penting saja?** (Q11) Form pesanan punya 150 isian. *Saran:* ya, paling banyak 8. Sisanya bisa ditambahkan di file layout, dan data yang tidak tampil tidak pernah hilang.

## 11. Permintaan ke tahap lain

Permintaan pertama sudah diputuskan di rencana induk bagian 9, dan yang disepakati ada di 4.2. Yang muncul saat keputusan itu diterapkan:

- **Tahap 1:** ketiga penyesuaian di bagian 11 plan Anda diterima dan sudah masuk ke sini: T5 dan T7 mengisi tempat yang disiapkan 1.T3, pintu masuk meneruskan `X-API-Key`, dan `Sign` menandatangani siapa pun yang ada di context.
- **Tahap 3:** jumlah pemegang peran tidak cukup untuk `nobody` bila satu-satunya pemegangnya adalah yang mengajukan. `GET /access/person?role=<id>` menyebut orangnya, jadi `except` bisa ikut dihitung. Tanpa itu, tugasnya menunggu sampai batas waktu tanpa ada yang bisa menjawab.
- **Sesi induk:** tabel pemilik file belum memuat semua yang disentuh tahap 4. Usul tambahan: `N/tools/portal-*`, `N/tools/neudela-typecheck.mjs`, `N/golden/portal/`, `N/README.md`, `G/scripts/entry-test.sh`, `G/scenarios/solution/`, `specs/solutions/penjualan/people.domain.yaml`, dan isi `generators/shared/solution/steps/portal.mjs`.

## 12. Perubahan saat eksekusi

**T9 sampai T12 (30 Desember).** Uji browser `portal-e2e.mjs` lulus 145 dari 145 dengan data tiruan; `neudela-flow-e2e.mjs` tetap 131 dari 131. Yang diputuskan selama mengerjakan:

- **Proses tiruan (`mock/runs.ts`)** adalah mesin alur kecil: langkahnya memanggil API tiruan component sehingga status record ikut berubah, tugas dibuat untuk pemutusnya, dan perubahan record di portal menjadi kejadian. Contohnya dibuat dari `examples.yaml` dalam setiap status. `mock/processes.ts` dibuat generator dari alur dan daftar kemampuan, supaya tidak ada yang ditebak. `/__mock/runs` menyiapkan keadaan untuk uji.
- **Daftar tugas saya** di data tiruan hanya memuat tugas yang bisa diputuskan pemanggil. Mesin juga menyebut tugas yang tidak bisa diputuskan pengganti; diselaraskan di T13.
- **`needs-output`:** data tiruan menambah `params { title, type, to }` supaya portal bisa menawarkan pemilih record. Usul: mesin menambah yang sama.
- **Yang hanya boleh memulai** mendapat daftar alur terbatas dari `GET /flow` di API tiruan kanvas, seperti flow-api.md 3.
- **Alihkan** muncul untuk sebab `nobody` dan `chosen`, lewat `GET /task?status=open` lalu `POST /task/{id}/handOver`.
- **Proses di record:** jenis record yang disebut alur aplikasi (`PROCESSED`) selalu punya baris dan tab Proses, dibaca ulang setiap 10 detik; jenis lain hanya bila ada proses tentangnya.
- **Prosesnya belum dimulai** dihitung 30 detik dari tanggal record, hanya untuk alur tanpa syarat mulai.
- **Pemilik alur Penjualan** adalah `pengelola-proses`, bukan `admin-penjualan` seperti di contoh kontrak: blok "Perlu ditangani" harus sampai ke orang yang boleh menangani proses.
- **Kata-kata proses** ada di `runs/codes.ts` dalam dua bahasa; `portal-check` memastikan setiap kode di flow-api.md 4, 7, dan 8 punya kalimat, dan tidak ada yang lebih.
- **Belum:** uji dengan mesin sungguhan (T13), dan memulai alur manual dari halaman record.
- **Uji lama yang gagal, di luar portal: diperbaiki 31 Desember.** `neudela-controls-e2e.mjs` (tmf642): ujinya yang keliru. Aplikasi menulis tanggal menurut negara di browser (`1 Oct 2026` di `en-GB`), sedangkan uji menganggap `en-US`; kini bahasanya ditetapkan, dan kedua cara menulis diperiksa. `neudela-fill-e2e.mjs`: tenggat di tahun lain memang ditulis dengan tahunnya, dan pola ujinya kini mengenalnya. Tanggal hari ini yang tidak bisa ditekan di 390px adalah **kesalahan aplikasi**: kalender di isian terakhir sebuah halaman terbuka ke belakang bilah tombol, dan halamannya sudah habis digulir, jadi minggu terakhir di kalender itu tidak pernah bisa dipilih. Sekarang halaman memanjang selama kalender atau daftar itu terbuka (`N/template/files/src/components/popover.ts`), dan bilah menu di bawah serta kepala halaman isian ikut dihitung. Uji memeriksa setiap tombol kalender, jadi tidak bergantung pada tanggal; dijalankan juga pada tanggal lain. `neudela-forms-e2e.mjs` yang gagal di tempat berganti-ganti ("a scale" dan lainnya) juga kesalahan uji: ia mengganti layout selagi aplikasinya terbuka, dan halaman yang disuruh server Vite memuat ulang kembali ke alamat lamanya, sesudah uji membuka alamat baru. Kini aplikasinya ditutup dulu, dan baru dibuka sesudah server memberikan berkas yang baru.

**T6 / 6.3 (30 Desember).** Hak atas semua component ada di satu matriks, dihitung `G/internal/rights` dari hak yang diminta rute dan daftar kemampuan: satu fitur per koleksi (bukan per halaman menu), satu tombol per aksi, dan setiap izin di satu tempat saja. Uji: `scenarios/solution/access_test.go`, dan cerita Penjualan (Budi membaca dan membatalkan pesanan, Nita tanpa peran mendapat 403) dalam kedua bentuk.

- Fitur baru ditambahkan saat menyala dan sesudah `seed`, bergiliran antar-proses, dicatat di audit, dan diberikan ke peran yang memegang semua `keep`. `identity.grants` dipakai sekali, saat fiturnya baru; `all` = keempat kolom, tanpa tombol; hak atas component orang masuk sendiri ditolak. Selama belum ada peran, semuanya menunggu.
- Hak berlaku di permintaan berikutnya, atau paling lama 5 detik di balik pintu masuk terpisah (60 detik selama component orang masuk mati). Hak atas component lain mencakup semua recordnya, sesempit apa pun pemberian perannya.
- `hub` dan `listener` tidak ada di matriks. `/access/person?role=` hanya untuk orchestrator; `?id=` ditambahkan di luar kontrak beku. Baris matriks punya `needs` untuk hak yang janggal.
- `serve` kini berhenti bila tabel component orang masuk belum ada, jadi di Kubernetes pod diulang sampai Job migrasi selesai. `seed` dan `serve` sebuah solution menutup pool databasenya.
- **Keputusan untuk pemilik:** yang boleh mereset kata sandi bisa masuk sebagai orang itu dan memakai haknya atas component lain; yang dilindungi tetap hanya hak `keep`, seperti di aplikasi domain.
- **Belum:** tombol baru pada fitur lama tidak diberikan ke siapa pun, jadi admin tunggal butuh admin kedua; nama fitur tidak ikut berubah bila judul component diganti; data tiruan masih menggabungkan koleksi kedua ke baris halamannya.

**T3, T7, dan bagian Penjualan dari T13 (31 Desember).** Langkah `portal` (`S/solution/steps/portal.mjs`) menulis `portal/` dengan aturan kepemilikan yang sama; kesalahan layout dilaporkan dengan baris dan perbaikannya. `run` membangun `portal/dist` hanya bila sumbernya berubah. `N/tools/portal-live.mjs` memeriksa Penjualan di browser dengan service sungguhan: 46 pemeriksaan dalam satu proses, 48 dengan `--split`.

- **Yang ditemukan dan diperbaiki:** `GET /<koleksi>/stats` punya mesin tetapi tidak punya rute, jadi semua angka Beranda `404`; daftar berisi rujukan tampil "—"; pencarian mencari teks di dalam tanggal (`400`); portal meminta daftar alur tanpa hak (`403`); pesanan baru memperingatkan isinya tidak tersimpan; domain dengan atribut JSON opsional tidak bisa punya portal.
- **Data tiruan** kini direkam dari aplikasinya sendiri. Sesudah perubahan yang disengaja: `solution-example.mjs --update`, lalu `portal-check.mjs --update`.
- Isian JSON opsional di YAML domain tidak ditanyakan di portal. Harga tidak tampil di daftar dan pemilih barang, karena service menyimpannya sebagai rujukan.
- **Belum** (saat itu; aplikasi B ada di bawah): kejadian sulit di bagian 5 selain component yang mati; memasang harga ke barang; membuat pesanan lewat `/bff/do/place-order`, jadi nilai pesanan masih diketik.

**T13, Penjualan (31 Desember).** `portal-live.mjs` kini tujuh bagian (`contoh, masuk, jual, putuskan, batal, tangani, sesi`; `--part`, `--split`, `--port`): 136 pemeriksaan dalam satu proses, 153 dengan pelanggan, stok, dan alur terpisah, termasuk orchestrator yang berhenti dan 5.000 proses. Tiga hal yang ditinggalkan T9 sampai T12 diselesaikan di mesin: "Tugas saya" hanya memuat yang boleh dijawab, juga untuk pengganti; `needs-output` membawa `params`; daftar proses dan tugas membawa `ended` dan pilihan jawaban.

- **Pesanan** dibuat lewat `/bff/do/place-order`: nilainya dihitung dan tampil selama mengisi, harga tampil di pemilih barang, dan harga bisa dipasang ke barang. Form sebuah halaman menjadi milik aksi BFF yang menulis `create` halaman itu.
- **Yang juga ditemukan dan diperbaiki:** tugas yang tidak bisa dijawab siapa pun tertutup sehingga tidak bisa dialihkan (kini siapa pun yang mendapat perannya kemudian bisa menjawab); penolakan atas sebuah daftar tidak tampil; `undo-failed` tidak menyebut sebabnya; harga diminta tanpa hak melihatnya.
- Alur manual bisa dimulai dari tab Proses sebuah record. Alur yang mulai dari kejadian hanya ditawarkan bila record itu belum pernah punya proses.
- **Permintaan yang diputus browser** tidak lagi tercatat sebagai 500. Sebabnya: begitu pemanggil pergi, `database/sql` membatalkan transaksinya sendiri, dan perintah berikutnya (biasanya `COMMIT`) hanya mendengar `transaction has already been committed or rolled back`, yang disangka kerusakan. Itu hanya soal log: di transaksi database tidak ada pekerjaan yang setengah jadi. `TestWhoAskedLeavesInTheMiddle` (`scripts/references.sh`) memutus ratusan permintaan di saat acak: record, kunci, jurnal, dan event-nya selalu ada semua atau tidak ada sama sekali, dan kiriman ulang dengan kunci yang sama berakhir pada satu record. Yang bisa terjadi: `COMMIT` sudah berangkat saat browser pergi, jadi pekerjaannya selesai tanpa ada yang mendengar jawabannya. Sekarang `WithTx` dan `ReadTx` (`T/platform/database`) menyebut sebab sebenarnya: 499 bila pemanggil pergi, 503 bila waktunya habis. Berlaku untuk semua service, juga yang tanpa solution.
- **Untuk pemilik:** pesanan contoh semuanya bertanggal hari ini, karena tanggal pesanan milik service, jadi grafik di Beranda baru berisi satu hari.

**Aplikasi B, Pengadaan (31 Desember).** `portal-live.mjs --app pengadaan` (`contoh, masuk, beli, periksa`): 50 pemeriksaan. Yang dipakai bersama kedua aplikasi pindah ke `portal-live/pages.mjs`, dan `portalLiveKit.mjs` membaca port dan component dari `solution.yaml`.

- **Record baru di halaman domain bisa dibuat aksi BFF** (`form.making`): form barunya milik aksi itu dan menanyakan lebih sedikit, form ubahnya tetap milik domain. Sebelumnya hanya untuk halaman TMF.
- Record domain yang bernomor sendiri tampil dengan isinya lebih dulu ("Kursi ruang rapat", lalu nomornya), di Beranda dan pemilih. Angka `decimal` tampil dengan pemisah ribuan.
- Pencarian juga mencari di halaman domain, dan `portal.layout.yaml` boleh mengelompokkan angka menurut rujukan domain.
- **Belum:** API tiruan (`dev:mock`) tidak menjalankan `effects` dan `editable`.

**T14 (31 Desember): component dari app terpisah.** Di `solution.yaml`: `portal.remotes: { procurement: { entry: https://pembelian.example.com/remoteEntry.js } }`. App itu app neudela biasa (`fe-gen scaffold`), dibangun dan dirilis timnya sendiri; service, hak, dan rujukannya tetap di aplikasi ini. Yang diputuskan:

- **Hanya halamannya yang datang dari sana.** Menu, pencarian, angka di Beranda, pemilih, dan tab di halaman lain tetap dibuat portal, jadi tidak ikut hilang bila app itu mati. Halamannya sendiri lalu menawarkan "Coba lagi".
- **Serah terimanya satu properti**, `host` (`src/federation/host.ts`): siapa yang masuk, haknya atas component itu, dan tempatnya di halaman. Karena itu alamatnya alamat portal: segarkan, Kembali, dan tautan ke satu record tetap bekerja. App tanpa properti itu bertanya sendiri, seperti sebelumnya.
- Nama halaman di app itu bawaannya nama resource (`PurchaseOrder`); yang lain ditulis di `pages`.
- Portal tanpa `remotes` tidak berubah: plugin federasi dan `src/portal/remote.tsx` hanya ikut bila dipakai.
- Pintu masuk hanya mengizinkan skrip dari situs yang disebut (`PORTAL_REMOTES`, diisi `run` dan `deploy/` dari `entry`). Situs itu harus mengizinkan CORS, dan app-nya dibangun dengan `BASE_PATH` berisi alamat lengkapnya.
- Susunan (`portal.layout.yaml`) tidak berlaku untuk halaman itu; app-nya punya susunan sendiri. Versi neudela dan React keduanya harus sama.
- **Ujinya:** `tools/portal-remote.mjs` membangun app pembelian tersendiri di alamat lain dan membukanya di portal Pengadaan, dengan service sungguhan: 16 pemeriksaan, termasuk hak, alamat, membatalkan pembelian dari sana, dan app yang mati lalu kembali.
- **Belum:** tautan dari halaman itu ke component lain (teks biasa, sesuai rencana), dan `dev:mock` tidak meniru app lain.
