# Rencana induk: generator yang menghasilkan aplikasi dari component TMF ODA

Status: **kelima plan selesai ditulis dan dicocokkan, belum ada kode**. Ditulis 2026-12-26. Dokumen ini pegangan bersama: bila sebuah plan bertentangan dengannya, dokumen ini yang berlaku.

| Tahap | Plan | Contoh |
|---|---|---|
| 1. YAML aplikasi | [01-yaml-aplikasi.md](01-yaml-aplikasi.md) | [solution.example.yaml](kontrak/solution.example.yaml) |
| 2. Daftar kemampuan | [02-daftar-kemampuan.md](02-daftar-kemampuan.md) | [behavior.example.yaml](kontrak/behavior.example.yaml) |
| 3. Mesin alur | [03-mesin-alur.md](03-mesin-alur.md) | [flow.example.yaml](kontrak/flow.example.yaml) |
| 4. Portal induk | [04-portal-induk.md](04-portal-induk.md) | sketsa layar di plan-nya |
| 5. Kanvas | [05-kanvas.md](05-kanvas.md) | [05-kanvas-mockup.html](05-kanvas-mockup.html), buka di browser |

## 1. Tujuan

Yang dibangun adalah **mesin pembuat aplikasi**, bukan satu aplikasi. Dari beberapa file YAML, generator menghasilkan aplikasi lengkap yang terdiri dari component TMF ODA, component buatan sendiri, orchestrator, dan portal. Aplikasi contoh hanya alat uji.

- **Satu YAML, dua bentuk.** Aplikasi yang sama berjalan sebagai satu service atau beberapa service, hanya dengan mengubah `topology`.
- **Terhubung.** Component saling memberi tahu lewat event (RabbitMQ), dan orchestrator menjalankan proses bisnisnya.
- **Mudah.** Admin bisnis mengatur proses di kanvas visual tanpa mengenal API, JSON, atau id.
- **Tumbuh.** Kemampuan baru ditambahkan ke mesin lewat titik tambah yang jelas, tanpa merusak aplikasi yang sudah ada.

## 2. Keadaan sekarang (sudah diperiksa 2026-12-26)

| # | Fakta | Tahap |
|---|---|---|
| F1 | Component TMF yang umum **tidak bisa digabung dalam satu service**: nama tabelnya sama. 73% pasangan spec bentrok | 1 |
| F2 | Satu service tidak boleh mencampur component TMF dan component dari YAML domain | 1 |
| F3 | Resource "tugas" TMF **hanya disimpan, tidak berefek**. `ReserveProductStock` tidak mengurangi stok, `CancelProductOrder` tidak membatalkan order | 2 |
| F4 | `CustomerBill` (TMF678) tidak punya operasi buat | 2 |
| F5 | Component dari YAML domain sudah punya aksi yang berefek (`actions`) | 2 |
| F6 | Pengirim event sudah aman. Penerima RabbitMQ hanya pustaka: tidak dipakai service mana pun dan tidak menyambung ulang sendiri | 3 |
| F7 | `/listener/<event>` hanya mencatat di log | 3 |
| F8 | `correlationId` permintaan ikut ke event. Kunci `Idempotency-Key` dihapus setelah 24 jam | 3 |
| F9 | Satu portal hanya mengenal satu API | 4 |
| F10 | Service TMF tidak punya login; login dengan kata sandi hanya ada di component domain | 4 |
| F11 | Referensi ke record milik API lain disimpan tanpa diperiksa | 1 |
| F12 | Belum ada kanvas | 5 |
| F13 | RabbitMQ belum terpasang di komputer ini dan sambungan sungguhan belum pernah diuji | 3 |
| F14 | **Pesanan TMF622 yang baru dibuat tidak punya status**, dan perubahan status stok TMF687 tidak pernah dikirim sebagai event | 2 |
| F15 | Satu proses hanya mengenal satu cara masuk, dan hak akses hanya berlaku untuk component tempat orang masuk. Component TMF di sebelahnya menjawab 403 | 4 |
| F16 | Semua file di `fe-neudela/template/files` masuk ke setiap aplikasi, dan folder itu ditulis ulang dari `neudela-lab`. File baru di sana mengubah semua aplikasi, atau hilang | 4, 5 |
| F17 | `results/be-go` tertinggal dari generatornya, jadi bukan pembanding yang sah untuk D10 | 1 |

## 3. Keputusan

| # | Keputusan | Alasan |
|---|---|---|
| D1 | Kanvas untuk **admin bisnis**, bukan programmer | Tujuan orchestrator adalah logika yang mudah diatur |
| D2 | Mesin alur **dibuat sendiri**: Go dan PostgreSQL | Outbox, inbox, dan kunci pengulangan sudah ada; tidak menambah server |
| D3 | Component **dipilih di YAML** saat generate; alurnya diatur di kanvas saat aplikasi berjalan | Memasang component berarti menghasilkan kode dan tabel |
| D4 | **Orchestrator adalah component**, jadi bisa berada di service yang sama atau di service sendiri | Satu mekanisme untuk semua bentuk |
| D5 | Sebuah solution menghasilkan **satu program**. Sebuah service adalah program itu yang dijalankan dengan sebagian component-nya, dan `topology` yang membaginya | Kode kedua bentuk sama persis, jadi hasilnya juga sama |
| D6 | Event lewat **RabbitMQ** antar-service (`broker: auto`). Tanpa RabbitMQ boleh untuk satu service, atau beberapa service dengan satu database | Bisa dicoba di komputer pengembang tanpa memasang apa pun |
| D7 | Perintah orchestrator ke component memakai **API component itu**, dengan kunci pengulangan; langsung ke router bila satu proses | Validasi dan hak akses tidak dilewati, jawaban langsung diterima |
| D8 | Bila satu langkah gagal, langkah sebelumnya **dibatalkan dengan aksi kebalikannya**. Tidak ada transaksi database lintas component | Tetap benar walau component dipisah |
| D9 | Alur bawaan ditulis di YAML. Alur yang diubah di kanvas **tidak pernah ditimpa** generate ulang | Sama dengan `layout.yaml` |
| D10 | Tanpa `solution.yaml`, output generator **tidak berubah satu byte pun** | Golden dan aplikasi yang ada tetap aman |
| D11 | Tabel diberi awalan `id` component (`party_time_period`), di satu database bersama | Mengganti bentuk tidak memindahkan data |
| D12 | **Satu kunci, satu jawaban**: aksi yang ditolak tetap ditolak bila kunci yang sama dikirim lagi | Tanpa ini, stok bisa tertahan tanpa pemilik |
| D13 | Mesin yang tidak yakin **berhenti dan memanggil orang**; ia tidak menebak | Terutama soal uang |
| D14 | Portal = satu app untuk semua component. Orang masuk sekali, lewat pintu masuk yang ikut di program D5 | Tautan antar-component dan satu sesi |
| D15 | Gambar alur selalu tertata sendiri. Menyeret kartu memindahkan urutan, bukan letak. Kanvas dibuat sendiri, tanpa paket baru | Tetap rapi pada 100 langkah, dan sama di HP |
| D16 | Bagian portal dan kanvas berada di folder template terpisah yang ikut hanya bila dipakai | Cara memenuhi D10 (F16) |

## 4. Aturan mesin

1. **Tidak ada nama aplikasi contoh di kode generator atau template.** Kata seperti "penjualan" atau "stok" hanya boleh ada di `specs/`, dokumentasi, dan data uji. Dijaga pemeriksaan otomatis.
2. **Tiap format punya `apiVersion`** dan cara menaikkan versinya.
3. **Titik tambah berupa daftar (registry)**, bukan cabang `if`: sumber component, efek aksi, jenis langkah alur, penghubung ke sistem luar, dan blok halaman.
4. **Hasil deterministik.** Input sama menghasilkan file yang sama persis. Tidak ada LLM saat generate.
5. **File milik pengguna tidak ditimpa.**
6. **Pengguna tidak pernah melihat** id, JSON, nama endpoint, atau istilah TMF. Status tidak pernah dibedakan oleh warna saja.
7. **Setiap kemampuan dibuktikan** dengan dua aplikasi contoh yang berbeda, masing-masing dalam dua bentuk (bagian 7).

## 5. Pemilik file

`G/` = `generators/be-go/`, `T/` = `G/templates/files/`, `N/` = `generators/fe-neudela/`, `S/` = `generators/shared/`.

| Tahap | Folder yang boleh diubah |
|---|---|
| 1 | `S/solution/`, `S/cli.mjs`, `S/paths.mjs`, `generators/tmfgen.config.json`, `G/internal/{emit,plan,profile,write,cli,config,bridge}`, `G/scripts/`, `T/service/*`, `T/platform/{apperr,config,runtime,peer,refs}` |
| 2 | `G/internal/{gen,domain,ir,capability,names}`, `T/resource/*`, `T/component/*`, `T/platform/{effect,capability}`, `S/capabilities/`, `specs/names/` |
| 3 | `G/internal/{flow,when}`, `T/platform/{flow,when,broker,inbox}`, `T/builtin/orchestrator/`, `S/flow/`, `G/scenarios/flow/` |
| 4 | `N/src/*`, `N/schema/*`, `N/template/parts/portal/`, `T/platform/entry`, `G/internal/rights` |
| 5 | `N/template/parts/flow/`, `N/testdata/flow/`, `N/tools/neudela-flow-*` |

File yang disentuh lebih dari satu tahap, dengan urutannya:

- `T/service/app.go.tmpl`: tahap 1 (T3), sesudahnya tahap 4 (T5, T7), selalu di dalam `{{if .Solution}}`.
- `G/internal/gen/security.go` dan `T/component/{access,session,matrix}.go.tmpl`: tahap 2 selesai dulu, sesudahnya tahap 4 (T6).
- `G/internal/ir/types.go`: `Document.Solution` ditambahkan tahap 1 (T1); sesudahnya milik tahap 2.
- `S/tools/check-all.mjs` dan daftar bagian opsional (`plan.Parts`): tiap tahap menambah barisnya sendiri.

## 6. Kontrak bersama

| File di `kontrak/` | Pemilik | Dipakai |
|---|---|---|
| `solution.example.yaml`, `solution.schema.json` | 1 | semua |
| `capabilities.example.json`, `capabilities.schema.json`, `behavior.example.yaml` | 2 | 3, 4, 5 |
| `flow.example.yaml`, `flow.schema.json`, `flow-api.md` | 3 | 4, 5 |
| `access.example.json` | 4 | 1, 3, 5 |

**Penamaan.** `<component>` = `id` di `solution.yaml`.

- Kejadian: `<component>.<resource>.<created | changed | stateChanged | deleted>`. Hanya orchestrator yang juga mengirim `informationRequired`.
- Aksi: `<component>.<resource>.<aksi>`
- Pencarian: `<component>.<resource>.find`

**Aturan pesan dan panggilan (K5).**

- Bentuk event memakai yang sudah ada: `{eventId, eventTime, eventType, correlationId, event: {<resource>: …}}`, ditambah `by` (pelakunya) di dalam solution. Exchange per component, routing key = `eventType`.
- Pengiriman minimal sekali, jadi setiap penerima mengabaikan `eventId` yang sudah diproses, di transaksi yang sama dengan akibatnya.
- `correlationId` = nomor proses. Orchestrator mengirimnya di setiap panggilan, dan component meneruskannya ke event yang dihasilkan.
- Kunci dan isi sebuah langkah tetap sama di setiap pengulangan, dan jawabannya juga: berhasil tetap berhasil, ditolak tetap ditolak (D12).
- Perubahan angka (stok, saldo) selalu lewat aksi component, tidak pernah "baca, hitung, tulis" oleh orchestrator.
- Orchestrator bertindak sebagai sistem bernama `flow`. Orang yang menyetujui dicatat di riwayat proses.

## 7. Aplikasi contoh untuk pembuktian

| | A. Penjualan | B. Pengadaan |
|---|---|---|
| Component | TMF632 pelanggan, TMF620 katalog, TMF622 order, TMF687 stok, TMF678 tagihan | domain `procurement` dan `inspection` (data uji yang sudah ada) + TMF632 pemasok |
| Yang diuji | aksi berefek, pembatalan berurutan, rebutan stok terakhir | mencampur TMF dan domain, persetujuan bertingkat, batas waktu, pekerjaan lapangan |
| Bentuk | satu service; beberapa service | satu service; beberapa service |

Kedua contoh harus lolos dari commit generator yang sama. Kejadian yang wajib diuji:

1. Semua berjalan lancar.
2. Stok tidak cukup.
3. Order dibatalkan di tengah proses.
4. Satu component mati 10 menit, lalu hidup lagi.
5. RabbitMQ mati, lalu hidup lagi.
6. Event yang sama datang dua kali, atau datang tidak berurutan.
7. Dua order memperebutkan stok terakhir.
8. Orchestrator dimatikan paksa di tengah langkah.
9. Versi alur baru diterbitkan saat proses lama masih berjalan.
10. Persetujuan tidak dijawab sampai batas waktu.
11. Pembatalan sebuah langkah juga gagal, sehingga perlu ditangani orang.
12. Alur salah susun: berputar tanpa akhir, langkah yang tidak pernah tercapai, isian wajib kosong.

## 8. Urutan eksekusi

Paling banyak **dua jalur bersamaan**, karena memori komputer sering tersisa 2 sampai 5 GB. Tiap jalur dikerjakan di worktree sendiri, dan digabung di akhir gelombang. `1.T2` = tahap 1, tugas T2.

| Gelombang | Jalur A | Jalur B | Yang bisa Anda lihat sesudahnya |
|---|---|---|---|
| **0. Fondasi** | 1.T0, 1.T1, lalu 3.T1, 3.T2 | tidak ada; jangan bersamaan | Belum ada yang tampak. Kontrak terkunci, dan ada bukti aplikasi lama tidak berubah |
| **1. Aplikasi tanpa alur** | Tahap 1: T2 sampai T10 | Tahap 2: T1 sampai T11 | Satu perintah menjalankan aplikasi penjualan. "Pesan stok" benar-benar mengurangi stok |
| | sesudah digabung: 1.T11 dan 2.T12 | | Kedua contoh berjalan sebagai satu dan beberapa service |
| **2. Alur dan portal** | Tahap 3: T3 sampai T11, dan T13 | Tahap 4: **T5 dulu**, lalu T1 sampai T4, T6, T7, T8 | Pesanan berjalan sendiri sampai tagihan. Satu portal dengan satu login |
| **3. Layar proses dan kanvas** | Tahap 4: T9 sampai T12 | Tahap 5: T1 sampai T12 | Tugas saya, pemantauan proses, dan kanvas, dengan data contoh |
| | sesudah RabbitMQ terpasang: 3.T12 | | Beberapa service terhubung lewat RabbitMQ sungguhan |
| **4. Pembuktian** | 3.T14, 4.T13, 5.T13, satu per satu | tidak ada; jangan bersamaan | Kedua contoh, kedua bentuk, ke-12 kejadian. Lalu 5.T14: dicoba lima orang |

Boleh ditunda: 1.T12 (menyalin data antar-database), 3.T15 (jadwal), 4.T14 (app terpisah). Ketiganya selesai 31 Desember.

**Yang tidak boleh dibalik:**

- 3.T1 dan 3.T2 ada di gelombang 0, karena penilai syaratnya juga dipakai 2.T3 dan 5.T4.
- 3.T6 menunggu 4.T5 (identitas orchestrator), 1.T4, dan 2.T8.
- 4.T6 menunggu 1.T2 dan 2.T7. 4.T7 menunggu 1.T3 dan 1.T4.
- 5.T12 menunggu 4.T3. 5.T1 sampai 5.T11 hanya menunggu gelombang 0, jadi bisa dimajukan bila ada jalur kosong.

## 9. Hasil pencocokan kelima plan

Yang belum disepakati antar-plan diputuskan di sini. Tiap tahap memasukkannya ke plan dan kontraknya sendiri.

| # | Keputusan | Diterapkan |
|---|---|---|
| C1 | **Satu service hanya memakai satu port**, yaitu `port` di `solution.yaml`: pintu masuk dan component berada di proses yang sama. Port berikutnya hanya dipakai bila ada beberapa service | 1 |
| C2 | **Antar-service memakai bukti yang ditandatangani `ENTRY_SECRET`** (4.T5), untuk orang maupun orchestrator. `API_KEY` hanya untuk sistem luar yang memanggil aplikasi, dan boleh kosong | 1, 3 |
| C3 | `AUTH_MODE` di solution: `password`, `jwt`, atau `entry`; tidak ada bawaan, dan nilai lain menghentikan program | 1 |
| C4 | Permintaan R1.1 sampai R1.5 tahap 4 diterima: isi daftar kemampuan diteruskan ke langkah berikutnya, `identity.grants`, paket `entry`, pintu masuk di `run` dan berkas penerapan, dan `component-down` menyebut bagian yang mati | 1 |
| C5 | Daftar pesanan dan tagihan bisa **disaring menurut pelanggan** (R2.1), walau pelanggannya tersimpan di JSON | 2 |
| C6 | Pesanan perlu **sebutan yang bisa dibedakan orang** (R2.3). Tahap 2 memilih tempatnya sesuai spec TMF622, tanpa atribut baru | 2 |
| C7 | `platform/capability.Request` mengembalikan isi sebagai teks tetap. Penilai syarat hanya satu: `internal/when` milik tahap 3 | 2 |
| C8 | Permintaan R3.1 sampai R3.5 tahap 4 diterima: akibat tiap jawaban tertulis di tugas, ringkasan proses terbaca oleh yang boleh membuka recordnya, alur yang bisa dimulai terbaca tanpa hak menyusun, dan isian yang kurang | 3 |
| C9 | **Panel sebab dan tindakan, kalimat proses, dan proses tiruan dibuat tahap 4** (R5.1). Tahap 5 hanya memberi gambarnya (`RunPicture`) | 4, 5 |
| C10 | API tiruan dibagi menurut alamat: `/flow` dan `/catalog` milik tahap 5; `/run`, `/task`, `/absence`, `/event`, dan `/engine` milik tahap 4 | 4, 5 |
| C11 | Di contoh B, pemasok adalah component `supplier`, jadi rujukannya `supplier.organization` | 2 |
| C12 | Tiga lapis file portal (mesin bersama, bagian portal, sambungan) disahkan sebagai cara memenuhi D10 | 4 |

## 10. Pertanyaan untuk pemilik

Tanpa jawaban lain, **saran yang dipakai**.

**Menentukan bentuk; mahal bila diubah belakangan**

| # | Pertanyaan | Saran |
|---|---|---|
| Q1 | Beberapa service berasal dari satu program yang dijalankan dengan isi berbeda, bukan proyek terpisah per service? | Ya. Hasilnya dijamin sama di kedua bentuk. Kekurangannya: tiap tim tidak bisa punya kode service sendiri |
| Q2 | Satu database untuk semua service? | Ya. Bisa dipisah nanti dengan satu pengaturan |
| Q3 | Kartu di kanvas selalu tertata sendiri, tidak bisa ditaruh bebas seperti di drawio? | Ya. Menyeret tetap ada, untuk memindahkan urutan |

**Kebiasaan bisnis; diatur di YAML atau pengaturan**

| # | Pertanyaan | Saran |
|---|---|---|
| Q4 | Tagihan yang batal ditutup dengan nota kredit, bukan dihapus? | Ya |
| Q5 | Bila satu dari beberapa barang kurang, yang lain tetap ditahan? | Tidak: semua atau tidak sama sekali |
| Q6 | Pesanan baru ditolak ("coba lagi") bila bagian pelanggan sedang mati? | Ya |
| Q7 | Pelanggan yang masih dirujuk pesanan boleh dihapus? | Ya, namanya tetap tertulis di pesanan |
| Q8 | Penerbit alur harus berhak atas setiap aksi di dalamnya? | Ya |
| Q9 | Siapa yang melihat proses? | Yang boleh membuka pesanan melihat ringkasannya; sisanya peran yang diberi hak |
| Q10 | Rincian proses disimpan berapa lama? | 90 hari, ringkasannya satu tahun |
| Q11 | Form TMF dimulai dari paling banyak 8 isian penting? | Ya; sisanya ditambah di layout |
| Q12 | Alur boleh disusun dari HP? | Ya, lewat daftar |
| Q13 | Pemberitahuan lewat email di versi pertama? | Belum; menjadi tambahan pertama |

**Butuh tindakan pemilik**

| # | Yang dibutuhkan | Kapan |
|---|---|---|
| Q14 | Memasang RabbitMQ dan Erlang di komputer ini (langkahnya di `03-mesin-alur.md` bagian 7) | sebelum 3.T12 |
| Q15 | Memeriksa nama berbahasa Indonesia, satu halaman per bagian aplikasi | akhir gelombang 1 |
| Q16 | Lima admin bisnis mencoba kanvas 30 menit, dua kali | sesudah 5.T9 dan di gelombang 4 |

## 11. Syarat sebelum eksekusi

1. Pekerjaan sesi lain di folder ini sudah di-commit, termasuk perubahan template neudela dan generator Go. Worktree hanya berisi yang sudah di-commit, dan 1.T0 menjadikannya pembanding.
2. Folder `docs/solution-engine/` ini juga sudah di-commit.
3. Worktree tidak membawa `documents/`, `.env`, dan `node_modules`. Cara menyediakannya ada di `01-yaml-aplikasi.md` bagian 6.
4. Uji database memakai database kosong tersendiri yang namanya berakhiran `_test`.
