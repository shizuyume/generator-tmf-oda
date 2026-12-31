# Eksekusi

Berlaku mulai 2026-12-26 malam. Bila berbeda dengan [rencana induk](00-rencana-induk.md) atau plan tahap, dokumen ini yang berlaku.

## 1. Permintaan pemilik, dan yang diputuskan

| # | Permintaan | Keputusan |
|---|---|---|
| E1 | Uji satu aplikasi dulu | **Penjualan** dikerjakan lebih dulu; contoh B (Pengadaan) menyusul 31 Desember. Mesinnya tetap tidak boleh mengenal kata "penjualan" (aturan mesin 1). Migrasi berjalan per component, dan menyebut tabel yang dibuatnya |
| E2 | Tabel TMF dinormalisasi sampai 3NF | Tahap N, bagian 2. Berlaku untuk semua component spec di sebuah solution; hasil yang lama tidak berubah (D10) |
| E3 | BFF untuk logika sederhana yang tidak memerlukan orchestrator | Tahap 6, bagian 3. Pintu masuk di plan tahap 4 menjadi BFF |
| E4 | SSO memakai Keycloak, dipasang terakhir | BFF mengerjakan login OIDC, diuji dengan penyedia tiruan. Berkas Docker-nya disiapkan, tidak dijalankan |
| E5 | RabbitMQ dipasang nanti di Docker | Cukup mengisi `.env`. Malam ini tidak ada yang memasang atau menjalankan RabbitMQ atau Docker |
| E6 | Tampilan profesional, tema baik, dashboard dengan grafik | Beranda memakai blok `metric`, `trend`, `breakdown`, dan `ranking` yang sudah ada di layout, dengan angka dihitung service (bagian 3.2) |
| E7 | Golang tidak meminta izin jaringan lagi | Setiap program dan uji hanya mendengar di `127.0.0.1`, tidak pernah di `:port` atau `0.0.0.0`. Firewall tidak diubah |
| E8 | Cache tidak menyebar | Satu cache Go dan satu folder kerja, `D:\AI\tmp\solution-engine`, dihapus di akhir |
| E9 | Boleh DDL dan DML di database lokal | Hanya database berawalan `se_` dan `penjualan`, lewat `db.mjs`. Database lain tidak disentuh |

**Tentang tabel yang bentrok.** Tabel utamanya memang berbeda di tiap component (`individual`, `product_order`). Yang sama namanya tabel pendukungnya: `time_period` ada di 74 spec, `characteristic` dan `external_identifier` di banyak spec. Awalan component (D11) menyelesaikannya: `party_time_period`, `catalog_time_period`.

## 2. Tahap N: tabel TMF dalam bentuk normal ketiga

Sekarang di kelima component Penjualan ada 108 kolom JSON, misalnya `price.dutyFreeAmount` di pesanan dan `relatedParty.partyOrPartyRole`. Itu belum bentuk normal pertama.

| # | Aturan |
|---|---|
| N1 | Tidak ada kolom JSON atau daftar bila spec menyebut bentuknya |
| N2 | Objek di dalam objek menjadi tabel sendiri, tanpa batas kedalaman |
| N3 | `oneOf` dan `anyOf` (`partyOrPartyRole`, `…RefOrValue`) menjadi satu tabel berisi gabungan atribut semua kemungkinannya, dengan `@type` dan `@referredType` |
| N4 | Berulang langsung (barang pesanan di dalam barang pesanan) memakai tabel yang sama: `root_id`, `parent_id`, `sort_order` |
| N5 | Berulang tidak langsung (A memuat B, B memuat A) disimpan sebagai rujukan. Isi yang lebih dalam ditolak dengan pesan jelas, tidak dibuang diam-diam |
| N6 | Daftar nilai sederhana menjadi tabel anak: `value`, `sort_order` |
| N7 | Setiap kolom bergantung pada kunci barisnya saja. `name` dan `href` sebuah rujukan adalah kutipan saat rujukan itu dibuat (Q7), jadi milik baris rujukannya |
| N8 | Pengecualian hanya untuk nilai yang bentuknya tidak disebut spec. Semuanya terdaftar di hasil perintah dan di dokumen, dengan alasannya |

Bukti: untuk setiap resource Penjualan, isi lengkap yang dikirim lewat API kembali **sama persis**, dan tidak ada kolom `jsonb` di luar daftar pengecualian.

## 3. Tahap 6: BFF, login, dan Keycloak

Menggantikan 4.T5, 4.T6, dan 4.T7. Rancangannya tetap di `04-portal-induk.md` 3.4 dan 3.5, dengan tambahan di bawah.

### 3.1 BFF atau orchestrator

| Memakai BFF | Memakai orchestrator |
|---|---|
| Membaca dari beberapa component sekaligus | Mengubah lebih dari satu component |
| Menghitung lalu **satu** penulisan, dan orangnya menunggu jawabannya | Menunggu orang, waktu, atau kejadian |
| Bila gagal, orangnya cukup menekan lagi | Harus diulang atau dibatalkan sendiri |

BFF menolak definisi dengan lebih dari satu penulisan, dan menyarankan alur. BFF tidak menyimpan keadaan proses.

### 3.2 Isinya

- **`T/platform/entry`**: bukti orang dan sistem (4.T5). **`T/platform/bff`**: portal, sesi, penerusan ke component (4.T7), tampilan gabungan, dan aksi sederhana. Perintahnya `<nama> bff`.
- **`bff/v1`** di `specs/solutions/<nama>/bff/*.yaml`, disebut dari `solution.yaml` (`bff: [bff/penjualan.bff.yaml]`):

```yaml
apiVersion: bff/v1
views:                                      # GET /bff/view/<name>
  - name: customer-summary
    ask: { customer: { type: reference, to: [party.individual, party.organization], required: true } }
    read:
      orders: { find: order.productOrder, where: { customer: { from: ask.customer } }, limit: 5 }
      bills: { find: bill.customerBill, where: { customer: { from: ask.customer } }, limit: 5 }
actions:                                    # POST /bff/do/<name>
  - name: place-order
    title: Buat pesanan
    ask: { customer: { … }, items: { type: list, of: { product: { … }, quantity: { … } } } }
    read:
      prices: { each: ask.items, get: catalog.productOffering, id: { from: item.product } }
    compute:                                # times, plus, minus, sum; desimal tepat
      total: { sum: ask.items, of: { times: [item.quantity, { from: prices.price }] } }
    write: { action: order.productOrder.create, input: { … } }    # tepat satu
```

  Isian, syarat, dan pemetaan memakai paket yang sama dengan alur (`internal/when`, `internal/flow` bagian nilai, `platform/capability`). Tidak ada bahasa kedua.
- **Angka untuk grafik** dihitung component: `GET /<koleksi>/stats?by=<atribut>&per=day|week|month&date=<atribut>&sum=<atribut>&where…`, hanya atribut yang ada di daftar kemampuan, dengan hak dan batas data pemanggil. BFF meneruskannya. Dengan begitu grafik benar untuk data sebanyak apa pun.
- **Keycloak (OIDC)**: alur kode dengan PKCE, token disimpan di server, browser hanya memegang cookie. `identity: { provider: people, sso: { kind: oidc } }` dan `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` di `.env`. Bila kosong, orang masuk dengan kata sandi. Diuji dengan penyedia tiruan yang menandatangani token sungguhan.
- **`deploy/infra/`**: `compose.yaml` (RabbitMQ dan Keycloak), realm Keycloak hasil generate dari peran di aplikasi, dan langkah menjalankannya. Kata sandi dari `.env`, tidak ditulis di berkas.

## 4. Jalur kerja

Trunk: cabang `solution-engine`. Tiap sesi bekerja di worktree dan cabangnya sendiri, lalu memasukkan setiap tugas yang selesai ke trunk. Trunk selalu dalam keadaan lulus.

| Jalur | Sesi | Tugas, berurutan. Tebal = wajib malam ini |
|---|---|---|
| `s1` | Tahap 1 | **1.T0, 1.T1, 1.T2, 1.T3, 1.T6, 1.T5, 1.T7, 1.T4, 1.T9, 1.T8**, 1.T11 (contoh A), 1.T10 |
| `sn` | Tahap N (baru) | **N.1** perencana tabel, **N.2** kode Go, **N.3** bukti pergi-pulang di database, N.4 semua spec |
| `s2` | Tahap 2 | **2.T1, 2.T8, 2.T6, 2.T3, 2.T2, 2.T4, 2.T7, 2.T11 (contoh A), 2.T10**, 2.T9, 2.T5, 2.T12 |
| `s3` | Tahap 3 | **3.T1, 3.T2, 3.T4, 3.T3, 3.T5, 3.T8, 3.T9, 3.T10, 3.T6, 3.T7, 3.T11, 3.T13**, 3.T12 (tanpa broker), 3.T14, 3.T15 |
| `s6` | Tahap 6 (baru) | **6.1** bukti dan identitas (4.T5), **6.2** angka grafik, **6.3** hak (4.T6), **6.4** BFF server (4.T7), **6.5** `bff/v1`, **6.6** Keycloak, 6.7 `deploy/infra` |
| `s4` | Tahap 4 | **4.T1, 4.T2, 4.T3, 4.T4, 4.T8 dengan dashboard, 4.T9, 4.T10, 4.T11, 4.T12** |
| `s5` | Tahap 5 | **5.T1, 5.T4, 5.T3, 5.T2, 5.T5, 5.T6, 5.T7, 5.T8, 5.T9, 5.T10, 5.T12**, 5.T11 |

**Yang ditunggu** (lainnya boleh langsung):

| Tugas | Menunggu |
|---|---|
| 1.T5 | N.1 (keduanya mengubah bridge) |
| 2.T2, 2.T4 | N.2, 1.T1 |
| 2.T3 | 3.T2 |
| 3.T5 | 1.T2 |
| 3.T6 | 1.T4, 2.T8, 6.1 |
| 5.T1, 5.T4 | 3.T1 |
| 5.T12 | 4.T3 |
| 6.1 | 1.T1 |
| 6.2 | N.2 |
| 6.3 | 1.T2, 2.T7 |
| 6.4 | 1.T3, 1.T4 |
| 6.5 | 3.T2, 2.T8, 6.4 |
| 4.T13, 5.T13, uji utuh | sesi induk, sesudah semua yang tebal |

## 5. Aturan setiap jalur

1. **Tempat.** Masuk ke worktree jalur (`.claude/worktrees/se-<jalur>`, cabang `se/<jalur>`) dan bekerja hanya di sana. Folder utama tidak diubah, dan cabangnya tidak dipindah.
2. **Alat bersama** di `/d/AI/tmp/solution-engine/bin`, dan `source …/bin/env.sh` di setiap perintah:
   - `heavy.sh <perintah>` untuk **setiap** kompilasi, uji Go, `tsc`, build, dan browser. Paling banyak dua berjalan bersamaan di seluruh komputer. Yang lebih dari dua menit dijalankan di latar belakang.
   - `land.sh` sesudah commit: mengambil trunk, memeriksa, lalu memajukan trunk. Bila bentrok: selesaikan dengan memahami kedua sisi, jangan membuang pekerjaan jalur lain.
   - `done.sh <tugas> "<catatan>"` sesudah `land.sh` berhasil. `wait.sh <tugas>…` di latar belakang untuk menunggu tugas jalur lain; kerjakan tugas lain yang bebas selama menunggu.
   - `node db.mjs run <database> -- <perintah>` untuk uji database. Database tiap jalur: `se_<jalur>_test`. Kata sandi tidak pernah ditampilkan atau ditulis ke berkas.
3. **Commit** kecil per tugas, LF (`git -c core.autocrlf=false`), pesan seperti commit yang ada, tanpa push.
4. **D10** dijaga `make same-output` (atau perintah di dalamnya) sejak 1.T0 masuk trunk.
5. **Jaringan:** E7. Uji memakai `httptest` atau `127.0.0.1:0`. Tidak mengubah firewall, tidak memasang program, tidak menjalankan Docker. Paket npm atau modul Go baru hanya bila benar-benar perlu, dengan alasan di commit; utamakan yang sudah ada.
6. **Kejujuran.** Uji yang gagal, dilewati, atau belum ada disebut apa adanya di `done.sh` dan laporan. Uji tidak dilemahkan supaya lulus.
7. **Bila tersangkut** lebih dari tiga percobaan pada hal yang sama: ambil cara yang lebih sederhana yang tetap benar, catat di plan bagian "Perubahan saat eksekusi", dan lanjut. Pemilik sedang tidur, jadi tidak ada pertanyaan; pakai saran di plan.
8. **Urutan kepentingan:** aplikasi Penjualan yang berjalan utuh lebih penting daripada kelengkapan satu tahap. Tugas yang tidak tebal dikerjakan hanya bila semua yang tebal di jalur itu sudah masuk trunk.
9. Setiap jalur menambah satu baris hasil di bagian 6.

## 6. Kemajuan

| Tugas | Hasil |
|---|---|
| N.1 sampai N.4 | [07-normalisasi.md](07-normalisasi.md): tabel TMF dalam bentuk normal ketiga, sebagai pilihan `--normal full`. Kelima API Penjualan: 341 tabel, dan ke-20 resource-nya kembali sama persis dari PostgreSQL. 25 pesanan seperti contoh resmi: 28 query, 34 ms. `compile-sweep --normal full` atas semua spec: 130 dari 131 lulus; yang gagal hanya `tmf685/3.0.0`, spec yang tidak bisa dibaca |
| Uji database, 29 Desember (laptop baru, satu per satu) | PostgreSQL 17 lokal, database `se_<jalur>_test`. `scripts/solution.sh`: 16 skenario lulus (pintu depan, dua proses, restart bergilir, migrasi sekaligus). `scripts/flow-scenario.sh`: 41 lulus; 28 kali dimatikan acak dengan setiap akibat tepat satu, 5000 proses pada 960 langkah per detik. Contoh lima component (5 TMF + domain): 794 lulus, 14 dilewati sesuai rancangan. `scripts/parts.sh` (baru): deadlock, penyaring lewat rujukan, dan nomor serentak lulus. `scripts/scenario.sh` (inspection) lulus. Yang ditemukan dan diperbaiki: aplikasi dari `tmfgen solution generate` gagal menyala karena `bff` dikirim sebagai daftar file; alur anak tidak pernah dibatalkan; putaran pertama mesin efek bisa menolak karena membaca stok yang sedang diganti; uji pohon tidak menghormati `unique`; angka grafik lambat karena collation Windows |
| Tahap 1: T8, T9, T11 | Aplikasi Penjualan dari satu `solution.yaml` berjalan utuh, dari pesanan sampai tagihan, dan sama hasilnya dalam satu proses dan terpisah (tanpa RabbitMQ). `tmfgen solution run` dan `stop` menjalankan setiap proses aplikasi dari satu daftar, dan `deploy/` (Docker, compose, Kubernetes) dibuat dari daftar yang sama. Uji `run` dan `stop` di PostgreSQL: 67 pemeriksaan, tanpa proses yang tertinggal. Berkas `deploy/` baru diperiksa isinya, belum dijalankan. Rinciannya di [01-yaml-aplikasi.md](01-yaml-aplikasi.md) bagian 12 |
| Tahap 2: T5, T7, T9, T10, T11, T12 | Semua tugas tebal tahap 2 ada di trunk. Uji tiap aksi tanpa ditulis tangan (`scripts/actions.sh`, `TestEveryAction` di setiap solution): di `parts`, pada stok, pesanan, dan tagihan Penjualan, dan pada aksi domain demo semua lulus di PostgreSQL, dan kerusakan yang disengaja ketemu. Daftar kemampuan dijawab di `GET /<basePath>/capabilities`, tersaring untuk tiap pemanggil, sama dalam setiap bentuk topologi; generate berhenti bila daftar baru merusak yang lama (kode 8) atau nama yang perlu belum ada (kode 9). CTK Penjualan sama dengan dan tanpa behavior. Aksi domain kini punya jurnal, `X-Action-Id`, dan pembatalan. Belum: `effects` dan `offers: [create]` domain lewat mesin (T5). Rinciannya di [02-daftar-kemampuan.md](02-daftar-kemampuan.md) bagian 12 |
| Tahap 4: T9 sampai T12 | Tugas saya, daftar dan garis waktu proses, tindakan atas proses, dan proses di halaman record serta Beranda. Uji browser portal 145 dari 145, dengan data tiruan; dengan mesin sungguhan menyusul di T13. Rinciannya di [04-portal-induk.md](04-portal-induk.md) bagian 12 |
| 6.3 (4.T6) | Hak orang atas semua component di satu matriks, dengan hak awal dari `identity.grants`. Diuji di PostgreSQL dalam satu proses dan terpisah. Rinciannya di [04-portal-induk.md](04-portal-induk.md) bagian 12 |
| 4.T3, 4.T7, 4.T13 (Penjualan) | Portal ikut dihasilkan, dijalankan, dan masuk image. Diuji di browser dengan service sungguhan dalam satu proses dan terpisah. Rinciannya di [04-portal-induk.md](04-portal-induk.md) bagian 12 |
| 5.T12, 5.T13 (Penjualan) | Kanvas di portal hasil generate, terhadap mesin alur sungguhan di PostgreSQL, dalam satu proses dan terpisah. Rinciannya di [05-kanvas.md](05-kanvas.md) bagian 12 |
| 2.T5, bagian terakhir | Aksi di YAML domain bisa berakibat pada record lain (menerima barang menambah stok), dan membuat record bisa menjadi aksi yang bisa dibatalkan. Diuji di PostgreSQL dalam satu dan tiga proses. Rinciannya di [02-daftar-kemampuan.md](02-daftar-kemampuan.md) bagian 12 |
| 1.T10 | `adopt`: katalog produk dan checklist yang sudah ada menjadi component sebuah aplikasi, dengan datanya. Diuji dengan database yang dibuat service lamanya sendiri; kedua portal lama tetap berjalan. Rinciannya di [01-yaml-aplikasi.md](01-yaml-aplikasi.md) bagian 12 |
| Contoh B (1.T11, 2.T11, 4.T13, 5.T13) | Aplikasi Pengadaan: persetujuan bertingkat, langkah bersamaan, menunggu waktu, dan pekerjaan lapangan, dari pengajuan sampai barang diperiksa. Ceritanya sama dalam satu proses dan terpisah, dan diuji di browser. Rinciannya di bagian 12 dokumen 01, 02, dan 04 |
| 3.T13, 3.T15 | Batas ukuran dan metrik mesin alur dilengkapi. Alur bisa berjalan menurut jadwal; yang terlewat selama service mati dijalankan sekali. Rinciannya di [03-mesin-alur.md](03-mesin-alur.md) bagian 12 |
| 1.T12 | `tmfgen solution move`: data sebuah component disalin ke database lain, yang lama tidak diubah. Rinciannya di [01-yaml-aplikasi.md](01-yaml-aplikasi.md) bagian 12 |
| 4.T14 | Halaman sebuah component bisa datang dari app yang dirilis timnya sendiri, dengan login, hak, dan alamat portal. Rinciannya di [04-portal-induk.md](04-portal-induk.md) bagian 12 |
| 4.T13 (Penjualan) dan uji penutup | Portal di service sungguhan: 136 pemeriksaan dalam satu proses, 153 terpisah. Keenam hal di bagian 7 terbukti di Penjualan |

## 7. Selesai bila pemilik bisa

1. Menjalankan satu perintah, lalu membuka satu alamat dan masuk.
2. Melihat dashboard dengan grafik dari data sungguhan di PostgreSQL.
3. Membuat pelanggan, barang, stok, dan pesanan tanpa mengetik id.
4. Melihat pesanan itu berjalan sendiri: stok ditahan, disetujui bila besar, tagihan terbit; dan dibatalkan dengan benar bila stok kurang atau ditolak.
5. Mengubah batas persetujuan di kanvas, mencobanya, menerbitkannya, dan melihat akibatnya pada pesanan berikutnya.
6. Memeriksa tabelnya di PostgreSQL: berawalan component, tanpa JSON di luar pengecualian.

**Terbukti di Penjualan, 31 Desember,** di PostgreSQL tanpa RabbitMQ: 1 sampai 4 lewat `portal-live.mjs`, 5 lewat `flow-live.mjs`. Untuk 6, dari database kosong `run --seed` memasukkan 14 pesanan: 9 sampai tagihan, 3 menunggu persetujuan, 2 ditahan karena stok kurang. Tabel kelima component TMF berawalan namanya, dan ke-28 kolom `jsonb`-nya hanya `value_object`, pengecualian N8. Pengadaan menyusul di hari yang sama, dengan alat yang sama. Belum terbukti: RabbitMQ, Docker, dan Keycloak sungguhan.
