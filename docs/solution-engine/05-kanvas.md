# Plan tahap 5: kanvas alur visual

Status: **rencana, belum ada kode**. Ditulis 2026-12-26. Pegangannya `00-rencana-induk.md` dan kontrak di `kontrak/`; keputusan C9 dan C10 sudah diterapkan. Contoh tampilannya `05-kanvas-mockup.html`: buka langsung di browser, lalu pilih keadaannya di bilah hitam paling atas.

Singkatan: `T/` = `generators/fe-neudela/template/files/`, yang sekarang ada; `P/` = `generators/fe-neudela/template/parts/flow/`, folder baru milik tahap ini (alasannya K3 dan 3.12). Nomor baris dibaca 2026-12-26 dan bisa bergeser.

## 1. Ringkasan untuk pemilik

- Admin menyusun alur dengan **memilih, bukan menggambar**. Ia menekan tanda + di garis, memilih apa yang terjadi, lalu mengisi datanya dari pilihan. Gambarnya selalu tertata sendiri.
- Kartu bisa diseret seperti di drawio. Hasilnya langkah itu pindah urutan, bukan pindah letak, jadi gambarnya tidak pernah berantakan.
- Alur yang sama bisa dibaca sebagai **gambar, daftar, atau kalimat**. Di HP semuanya bisa dikerjakan lewat daftar.
- Yang belum benar ditunjukkan di langkahnya, dengan tombol untuk membetulkannya.
- Sebelum terbit, alur bisa **dicoba** dengan contoh nyata tanpa mengubah data, dan bedanya dengan versi sekarang dijelaskan dalam kalimat.
- Proses yang sedang berjalan terlihat di gambar yang sama: sampai mana, menunggu siapa, dan di mana ia macet.
- Kanvas tidak mengenal aplikasi tertentu. Pilihannya datang dari daftar kemampuan tiap bagian aplikasi.

## 2. Keadaan sekarang

| # | Fakta | Bukti |
|---|---|---|
| K1 | Penyusun form sudah punya pola yang dipakai ulang: urungkan 200 langkah dan huruf yang diketik berurutan dihitung satu, simpan otomatis setelah 1 detik dengan satu permintaan sekaligus, dan bertanya dulu sebelum menghapus yang dipakai di tempat lain | `T/src/builder/desk.ts:16,18,144`, `keeping.ts:16,125` |
| K2 | Bila dua orang mengubah form yang sama, seluruh versi salah satu harus dibuang. Di HP form tidak bisa disusun | `builder/dialogs.tsx:75`; `BuilderPage.tsx:83,86` |
| K3 | **`src/flow/` tidak bisa ditaruh di `T/`.** Setiap file di sana masuk ke setiap aplikasi, jadi golden berubah (melanggar D10). Selain itu `neudela-yaml-sync.mjs --write`, yang dijalankan setiap kali membangkitkan ulang, menghapus seluruh `T/` lalu menyalinnya dari `neudela-lab`, dan gate-nya menolak file yang tidak ada di sana | `fe-neudela/src/scaffold.mjs:38,66-67`; `fe-neudela/tools/neudela-yaml-sync.mjs:168,303` |
| K4 | Satu file lock dipakai semua aplikasi, dan gate melarang `zustand` di golden | `fe-neudela/src/emitApp.mjs:54-56`; `shared/tools/check-all.mjs:32,158` |
| K5 | Klien API hanya mengenal satu alamat dasar. `PUT` dengan `If-Match` sudah ada | `T/src/service/api.ts:207`; `:166,265` |
| K6 | CSP: script hanya dari aplikasi sendiri, style inline boleh, gambar hanya dari sendiri atau `data:` | `T/deploy/nginx.conf:28` |
| K7 | Alamat `/<halaman>/<id>/build?tab=…&item=…` sudah dikenal, jadi tautan ke satu langkah tidak butuh perubahan | `T/src/resource/place.ts:24`, `address.ts:77,86` |
| K8 | Hak per koleksi datang dari `GET /access`, dan dibaca dengan `may()` | `T/src/service/access.ts:26,104` |
| K9 | API tiruan memakai aturan yang sama dengan aplikasinya dengan mengimpor dari `src/` | `T/mock/domain.ts:8`, `mockApi.ts:602` |
| K10 | Tema menjamin kontras teks 4,5 di mode terang dan gelap; layar sentuh memakai tinggi 44 px | `T/tools/theme.mjs:32,62`; `T/src/index.css:82-92` |
| K11 | Jenis halaman di spec hanya `overview` dan `resource` | `fe-neudela/schema/neudela-fe.schema.json:978,1008` |
| K12 | Uji statis mengimpor TypeScript aplikasi dari `neudela-lab`; uji browser memakai Playwright pada aplikasi sementara | `fe-neudela/tools/runtime.mjs:10`, `e2eKit.mjs:8`, `fe-neudela-build.mjs:47` |
| K13 | Format alur punya 11 jenis langkah, paling banyak 100 langkah, putaran yang sah, dan tujuan bawaan `undo` serta `attention` | `kontrak/flow.schema.json`, `flow-api.md` bagian 3 dan 6 |

## 3. Rancangan

### 3.1 Kanvas dibuat sendiri, tanpa paket baru

Diperiksa di registry npm dan diukur dengan esbuild (tanpa React) pada 2026-12-26:

| Pilihan | Lisensi | Ukuran gzip | Kesimpulan |
|---|---|---|---|
| **Buat sendiri** | milik sendiri | penata letaknya 2 kB | **Dipakai** |
| React Flow 13.1.0 | MIT; pembuatnya meminta tanda sumbernya hanya dihapus oleh pelanggan berbayar | 88 kB | Ditolak. Mendukung React 18 ke atas. Kekuatannya menyeret dan menyambung bebas, yang justru tidak dipakai (3.2). Membawa `zustand` (K4). Menurut dokumentasinya tiap kartu dan garis menjadi satu perhentian Tab: alur 100 langkah berarti lebih dari 200 kali Tab |
| `dagre` 3.1.5 (letak) | MIT | 17 kB | Ditolak: menambah satu langkah menggeser 12–18% langkah lain ke samping, jadi pengguna kehilangan tempatnya |
| `elkjs` 0.12.2 (letak) | EPL-2.0 atau GPL-3.0 | 451 kB | Ditolak: ukuran dan lisensi |
| `bpmn-js` 18.33.1 | lisensi sendiri; tanda bpmn.io wajib selalu terlihat | tidak diukur | Ditolak: notasinya untuk ahli proses |

**Bukti bahwa buatan sendiri cukup.** Penata letaknya sudah jadi purwarupa (`arrange()` di `05-kanvas-mockup.html`, sekitar 170 baris). Diuji dengan 272 alur acak berisi 8 sampai 246 langkah: tidak ada kartu bertumpuk, tidak ada garis yang melewati kartu, sekitar 5 ms untuk 120 langkah (paling lama 49 ms), dan menambah satu langkah hanya menggeser 1–5% langkah lain ke samping. Contoh kedua di kontrak (putaran dan jalur bersamaan) juga tertata.

**Cara menggambarnya.** Kartu adalah elemen HTML biasa, garisnya satu SVG di belakangnya, dan bidangnya area gulir biasa. Roda tetikus, layar sentuh, trackpad, dan `scrollIntoView` bekerja tanpa kode tambahan. Memperbesar memakai `transform: scale`. Tidak ada worker, `eval`, atau gambar luar, jadi CSP tetap (K6).

**Batas keputusan.** `Picture.tsx` hanya menerima `{ places, lines, trunks }`. Bila kelak pemilik ingin letak bebas, hanya file itu yang diganti dengan React Flow.

### 3.2 Cara menyusun

| Tindakan | Tetikus | Papan ketik | Layar sentuh |
|---|---|---|---|
| Menambah langkah | tanda + di garis | `Insert` atau `+` pada kartu | tanda +, atau baris "Tambah langkah" di daftar |
| Memindahkan | seret kartu ke tanda + lain | `Alt` + panah, atau "Pindahkan ke…" | "Pindahkan ke…" |
| Menyambung ke langkah yang sudah ada | "Lanjut ke…" di ujung jalur | sama | sama |
| Menghapus | ikon di kartu | `Delete` | menu langkah |
| Berpindah | gulir, seret bidang | panah bawah/atas di jalur ini, kanan masuk cabang, kiri keluar; `Tab` hanya sekali untuk seluruh gambar | geser, cubit |

1. **Jalur utama lurus ke bawah di kiri; jalur lain di kanannya.** Jalur yang kembali ke jalur utama lebih dekat daripada yang berakhir sendiri. Garis yang bertemu punya satu tanda + bersama: langkah di situ berlaku untuk semua jalur yang datang.
2. **Akhir digambar di ujung tiap jalur**, dengan namanya ("Pesanan ditahan"). Satu langkah `end` bisa tampil di beberapa ujung. `undo` dan `attention` tampil sebagai "Batalkan semuanya" dan "Tunggu ditangani orang".
3. **Tidak ada langkah tertinggal.** Yang tidak lagi tercapai ikut terhapus, disebut dalam pemberitahuan, dan bisa diurungkan. Menghapus langkah yang bercabang bertanya dulu jalur mana yang diteruskan.
4. **Langkah baru langsung tersambung.** Keputusan mendapat satu jalur yang kembali ke tempat semula; persetujuan yang ditolak menuju `undo`.
5. **Yang boleh diatur sendiri:** jalur mana yang lurus, urutan jalur, cabang yang dilipat, judul, dan catatan tiap langkah. Letak kartu tidak bisa diatur bebas. Alasannya: gambar tetap rapi pada 100 langkah, sama di HP dan pembaca layar, dan dua orang tidak bentrok hanya karena menggeser kartu.

**Jalur keluar tiap jenis langkah** (`kinds.ts`); inilah satu-satunya yang perlu diketahui gambar:

| Jenis | Lurus | Lainnya |
|---|---|---|
| `action` | `next` | `refused.<sebab>`, `failed` |
| `find` · `flow` | `next` | `none`, `failed` · `stopped` |
| `decision` | `otherwise` | `branches[]`, bernomor menurut urutan penilaiannya |
| `approval` | jawaban pertama | jawaban lain, `overdue` |
| `wait` · `undo` | `next` | – |
| `waitEvent` | `next` | `overdue` |
| `parallel` | cabang pertama | cabang lain; di `join` tertulis "Tunggu semuanya" |
| `each` | `do` | bertemu di `join`; langkah di dalamnya diberi bingkai "Untuk setiap …" |

Garis kembali (putaran) digambar di tepi kiri dengan tulisan "Ulangi". Beberapa jalur ke tempat yang sama digambar satu garis: "Tolak atau lewat 1 hari", atau "Apa pun jawabannya". `stop` tampil di kartu mulai: "Berhenti bila pesanan dibatalkan".

### 3.3 Mengisi satu langkah

Memilih langkah berarti memilih **kebutuhan**: pencarian mencocokkan judul, penjelasan, dan nama component. Di atas: Keputusan, Persetujuan, Tunggu, Selesai; lalu aksi per component; paling bawah yang jarang dipakai.

Tiap isian diisi dari satu dari tiga asal. Tidak ada jalur yang diketik.

| Asal | Tampil | Tersimpan |
|---|---|---|
| Data sebelumnya | `[Pesanan] Pelanggan`, contoh: Toko Maju Jaya | `{ from: start.customer }` |
| Isi sendiri | `Rp 10.000.000`, tanggal, pilihan, atau record yang dicari | nilai apa adanya, atau `{ value: … }` |
| Kalimat dengan data | `Pesanan [Pelanggan]` | `{ text: "Pesanan {start.customer}" }` |

**Daftar barang.** "Pesan stok" meminta daftar `items` berisi `product` dan `quantity`. Yang tampil: *Untuk setiap baris dari* `[Pesanan] Barang di pesanan`, lalu di dalamnya *Barang* `[Barang pesanan] Barang` dan *Jumlah* `[Barang pesanan] Jumlah`. Di bawahnya hasilnya untuk contoh yang dipilih: "2 Kursi kerja, 1 Meja rapat". Tersimpan sebagai `each` dan `as`.

**Uang.** *Jumlah* pada "Terbitkan tagihan" menawarkan `[Pesanan] Nilai pesanan (Rp12.500.000)` dan `[Barang pesanan] Harga, dijumlahkan`. Angka biasa tampil terkunci: "Jumlah barang: ini angka, bukan uang". Yang diketik memakai pemisah ribuan dan mata uang aplikasi (`CURRENCY`), dan tersimpan beserta mata uangnya, juga sebagai batas di sebuah syarat. Dua mata uang yang berbeda tidak pernah dihitung diam-diam: prosesnya berhenti dan menunggu orang (`unclear`).

**Terisi otomatis** saat langkah ditambahkan, dengan aturan tetap di `sources.ts`:

1. Referensi atau `record`: diisi bila hanya ada satu data sebelumnya yang menunjuk resource yang sama.
2. Daftar: diisi bila hanya ada satu daftar yang barisnya memuat semua isian wajib.
3. Lainnya: hanya bila judul dan jenisnya sama persis dan hanya ada satu. Selain itu dibiarkan kosong, dengan calon terdekat paling atas.

Data dari langkah yang **bisa terlewati** tetap terlihat, tetapi meminta "Bila tidak ada, pakai …" (`or`). `graph.ts` menghitung langkah yang pasti sudah dilewati. Dari daftar kemampuan ikut tampil: akibat aksinya (`does`), sebab penolakan (`refusals`) dengan tujuannya, dan bila tidak bisa dibatalkan, alasannya (`undo.never`). Yang `hidden` tidak pernah tampil; yang `retired` hanya di alur yang sudah memakainya.

### 3.4 Syarat yang terbaca sebagai kalimat

Tersusun dari tiga pilihan: **data**, **pembanding**, **nilai**. Hasilnya satu kalimat yang sama di garis, daftar, ringkasan, dan perbandingan versi: *Jika nilai pesanan paling sedikit Rp10.000.000*.

| Jenis data | Pembanding yang ditawarkan, yang pertama terpilih sendiri |
|---|---|
| uang, angka, jumlah | paling sedikit · paling banyak · lebih dari · kurang dari · antara … dan … · adalah |
| pilihan, referensi | adalah · bukan · salah satu dari |
| teks | adalah · bukan · memuat |
| tanggal, waktu | sebelum · sesudah · pada |
| ya/tidak | ya · tidak |
| daftar | ada … yang · semua … · tidak ada … yang (`some`, `every`, `none` dengan `where`) |
| semua | sudah diisi · belum diisi |

Beberapa syarat dihubungkan "semua ini" atau "salah satu ini". Lapisan yang lebih dalam dari YAML ditampilkan sebagai kalimat berkurung dan tetap bisa diubah. Bila contoh sudah dipilih, hasilnya langsung terlihat: "PO-1042 bernilai Rp12.500.000, jadi masuk ke jalur Di atas 10 juta". Penilaiannya di `rules.ts`, sama dengan `generators/shared/flow/rules.mjs` milik tahap 3 dan diuji dengan `vectors.json` di folder itu.

### 3.5 Bantuan

- **Memulai:** pilih yang memulainya, atau pakai contoh. Contohnya alur bawaan aplikasi itu (`GET /flow?origin=yaml`), ditambah tiga kerangka umum tanpa aksi: Persetujuan, Dua jalur menurut syarat, Tunggu lalu periksa.
- **Ringkasan dalam kalimat** tampil di panel kanan bila tidak ada yang dipilih. Dibuat dari alurnya dengan aturan tetap; tiap kalimat bisa diklik.
- **Kesalahan** tampil di kartunya, di daftar "Yang perlu dilengkapi", dan di isiannya. Kode dari `flow-api.md` bagian 6; tiap kode wajib punya kalimat dan tindakan, dijaga uji statis:

| Kode | Kalimat | Tombol |
|---|---|---|
| `input-required` | Jumlah tiap barang belum dipilih. | Pilih jumlah |
| `field-later` | Catatan manajer belum tentu ada: pesanan kecil tidak melewati Persetujuan manajer. | Isi penggantinya |
| `loop` | Dari sini prosesnya berputar terus: Pesan stok, Periksa, lalu Pesan stok lagi. | Lihat putarannya |
| `unreachable` | Langkah ini tidak pernah tercapai. | Sambungkan · Hapus |
| `action-gone` | Aksi "Tandai kurang stok" sudah tidak ada sejak aplikasi diperbarui. Yang mirip: "Tahan pesanan". | Pakai Tahan pesanan |
| `undo-open` | Pengiriman tidak bisa dibatalkan otomatis, padahal sesudahnya masih bisa gagal. | Serahkan ke orang · Biarkan |
| `refusal-open` (perlu diketahui) | Bila barang belum punya stok, prosesnya dibatalkan. | Atur sendiri |
| `undo-blocked` (perlu diketahui) | Pesanan diubah lagi sesudah langkah ini, jadi pembatalannya akan ditolak. | Biarkan tidak dikembalikan |

- **Kapan diperiksa.** Isian kosong diperiksa di layar saat itu juga (`check.ts`). Sisanya dari `problems` pada jawaban setiap penyimpanan, sekitar satu detik kemudian. Aturan lengkapnya tidak ditulis dua kali; penentunya service.
- **Bertanya dulu** sebelum: menghapus langkah yang hasilnya dipakai, mengganti yang memulai alur, menerbitkan, kembali ke versi lama, menjeda, dan membuang draf. Kalimatnya menyebut akibatnya, bukan "Anda yakin?".

### 3.6 Uji coba

1. **Pilih contoh:** 10 record terbaru dari yang memulai alur, dibaca browser lewat API component itu (`queries.<…>.find` di daftar kemampuan) dengan hak pengguna sendiri. Bila tidak berhak atau belum ada data: contoh buatan yang isinya bisa diubah, berisi hanya data yang dipakai alur ini.
2. `POST /flow/{id}/draft/try` dengan `document` yang ada di layar, juga yang belum tersimpan, mengembalikan seluruh jalannya sekaligus. Maju, mundur, dan "Sampai akhir" berjalan di layar tanpa permintaan baru.
3. Di gambar: garis tebal untuk yang dilewati, putus-putus untuk yang tidak. Panel menunjukkan isi masuk dan keluar langkah itu dalam kata biasa.
4. **"Coba bila…"** di tiap langkah: berhasil, tiap sebab penolakan, tiap jawaban, tidak dijawab. Mengubahnya mengirim ulang dengan `answers`, dan letaknya tetap.
5. Selalu tertulis "Tidak ada data yang berubah". Waktu tunggu dilompati dan disebut: "1 hari kemudian".

### 3.7 Penerbitan dan versi

- Dialog berisi tiga hal: **yang berubah** (kalimat, dengan "Lihat di gambar" yang menandai Baru, Diubah, Dihapus dengan ikon dan kata), **akibatnya** ("Pesanan baru memakai versi 4. 12 proses yang sedang berjalan tetap memakai versi 3"), dan **catatan** yang sudah terisi ringkasan perubahannya.
- `compare.ts` membandingkan per id langkah, jadi memindahkan langkah terbaca "dipindah ke sesudah …", bukan dihapus lalu ditambah.
- **Kembali ke versi lama** memakai dialog yang sama dengan `{ version: 2 }`. Hasilnya versi baru; draf yang sedang disusun tidak tersentuh.
- 409 `behind`: "Sari sudah menerbitkan versi 4 sejak Anda mulai." Pilihannya: lihat bedanya, atau terbitkan di atasnya (`over`). 403 `rights`: menyebut langkah yang aksinya tidak boleh dilakukan pengguna sendiri.
- `offered` (versi baru dari YAML): "Pembuat aplikasi menyediakan versi baru alur ini", dengan perbandingan yang sama.

### 3.8 Proses yang berjalan

Tahap ini memberi **gambarnya** (`RunPicture`). Sebab, tindakan, kalimat proses, garis waktu, dan riwayat dibuat tahap 4 (C9), dan gambarnya dipasang di tab "Gambar alur" pada halaman satu proses. Memilih langkah di gambar memanggil `onPick`, lalu halaman itu membuka rinciannya; langkah yang dipilih di garis waktu ditandai lewat `picked`. Panel kanan pada contoh tampilan "Proses bermasalah" hanya gambaran: yang berlaku sketsa di `04-portal-induk.md` 3.6.

Yang digambar adalah `document` milik versi proses itu, dengan `steps[]` di atasnya. Tiap keadaan punya **ikon, kata, dan bentuk garis**; warna hanya penguat.

| `state` | Tulisan di kartu | Ikon | Garis tepi |
|---|---|---|---|
| `done` | Selesai 09.12 | centang | penuh |
| `ready`, `working` | Sedang dikerjakan | putaran | penuh, tebal |
| `waiting` | Menunggu Budi atau Ratna, sampai besok 13.05 | jam pasir | titik-titik |
| `stuck` | Gagal 5 kali, terakhir 11.41 | segitiga | tebal, isi bawahnya berwarna |
| `refused` | Ditolak: stok tidak cukup | silang | penuh |
| `undone` | Dikembalikan 15.02 | panah balik | putus-putus, judul dicoret |
| `undo.state`: `working` · `failed` | Sedang dikembalikan · Belum bisa dikembalikan | putaran · segitiga | putus-putus, tebal |
| `skipped` | Dilewati Dewi | lompat | putus-putus |
| belum ada, masih mungkin | Belum sampai | lingkaran | putus-putus |
| `stopped`, atau jalurnya tidak dipilih | Tidak dilewati | strip | putus-putus |

- Tulisannya singkat dan disusun dari isian langkah itu sendiri (`endedAt`, `waits`, `attempts`, `lastAt`, `rows`, `skipped`). Bila halaman tahap 4 mengisi `say`, kata-katanya yang dipakai, supaya gambar dan garis waktu tidak berbeda.
- Langkah yang dikunjungi berulang menyebut "2 kali" dan menampilkan yang terakhir. `each` menyebut "12 dari 20 baris, 1 bermasalah".
- Saat dibuka, gambar bergulir ke langkah yang menunggu atau bermasalah. Panah papan ketik bekerja seperti di penyusun; tidak ada alat ubah.

### 3.9 Daftar sebagai pasangan gambar

`Listing.tsx` memakai `ways` dan `owner` yang sama dari `arrange()`, jadi isinya tidak bisa berbeda. Jalur utama menjadi `<ol>`; cabang menjadi `<ol>` di dalamnya, diawali "Jika stok tidak cukup"; jalur yang bergabung ditutup "Lanjut ke Terima pesanan". Semua tindakan ada di sini juga. Di bawah 640 px daftar terbuka lebih dulu; pilihan pengguna diingat. Untuk proses yang berjalan, pasangannya garis waktu milik tahap 4.

### 3.10 Layar dan keadaannya

| Layar | Susunan | Kosong | Memuat | Gagal | Penuh | Tidak berhak |
|---|---|---|---|---|---|---|
| **Daftar alur** `/flow` | kartu per alur: judul, yang memulainya, versi, draf, jumlah proses (tautan ke Semua proses, tahap 4) | "Belum ada alur. Alur menjalankan pekerjaan berurutan secara otomatis." + Buat alur | kerangka 3 kartu | "Alur tidak bisa dimuat." + Coba lagi | cari dan halaman | menu tidak tampil |
| **Satu alur** `/flow/<id>` | ringkasan kalimat, gambar, versi, jeda | "Belum pernah diterbitkan. Lanjutkan menyusunnya." | kerangka judul dan gambar | sama; `broken`: "Alur ini memakai aksi yang sudah tidak ada. Pesanan baru menunggu sampai diperbaiki." | versi per 20 | "Anda bisa melihat alur ini, tetapi tidak mengubahnya." |
| **Menyusun** `/flow/<id>/build` | bilah; gambar atau daftar; panel kanan 388 px | "Mulai dari mana?" dengan pilihan kejadian dan contoh | kerangka kartu; panel menyusul setelah daftar kemampuan ada | daftar kemampuan gagal: gambar tetap terbuka, "Pilihan langkah belum bisa dimuat" | 100 langkah: + nonaktif, "Sudah 100 langkah, batas satu alur. Pindahkan sebagian ke alur lain." | tanpa +, seret, dan simpan |
| **Uji coba** `?tab=try` | gambar; panel langkah, contoh, yang sudah dilewati | "Belum ada pesanan untuk dicoba. Pakai contoh buatan." | tombol berputar | "Berhenti di Terbitkan tagihan: jumlahnya kosong." + Betulkan | daftar contoh 10 terbaru + cari | tombol Coba tidak tampil (butuh `flow:flow:update`) |
| **Bedanya** `?tab=changes` | kalimat dan gambar bertanda | "Belum ada yang berubah dari versi 3." | kerangka kalimat | sama | per langkah, bisa dilipat | tanpa izin terbit: "Penerbitan dilakukan orang yang berizin." + Salin tautan |
| **Gambar proses** (`RunPicture`, di halaman tahap 4) | gambar dan alat perbesar | semua langkah "Belum sampai" | milik halaman tahap 4 | milik halaman tahap 4 | 100 langkah: bergulir ke langkah sekarang, cabang yang tidak dilewati terlipat | milik halaman tahap 4 |

**Lebar.** Mulai 1100 px panel di samping gambar; 641–1099 px panel menutupi sebagian; di bawahnya panel memenuhi layar dan tombol utama menetap di bawah. Yang dihitung lebar halamannya, bukan jendela (`@container`), sama seperti penyusun form.

### 3.11 Data dan penyimpanan di browser

- Dokumen disunting utuh sebagai JSON `flow/v1`. **Kunci yang tidak dikenal disimpan apa adanya**, sama seperti form.
- `keeping.ts`: satu detik setelah perubahan terakhir, `PUT` seluruh dokumen dengan `If-Match`. Salinan cadangan di `localStorage` (`flow:<orang>:<alur>`) ditulis lebih dulu dan dihapus begitu tersimpan.
- 412: baca ulang, lalu gabungkan tiga arah per langkah dan per isian. Yang tidak bersinggungan digabung sendiri dan diberitahukan: "Sari mengganti nama satu langkah. Sudah digabung." Hanya yang benar-benar sama yang ditanyakan, satu per satu.
- Id langkah dibuat dari judul pertamanya (`tahan-pesanan`, `-2` bila kembar) dan tidak berubah lagi. `undo` dan `attention` tidak dipakai. Pengguna tidak pernah melihatnya.
- `view.straight` menyimpan jalur yang lurus dengan nama jalan keluarnya (`otherwise`, `branches.0`), dan `view.folded` langkah yang cabangnya dilipat.
- Saat jendela dibuka lagi, draf dibaca dengan `If-None-Match`. Jawaban 304 berarti tidak ada yang berubah; selain itu perubahan orang lain digabung seperti di atas.
- Tautan ke satu langkah: `/flow/<id>/build?tab=edit&item=<langkah>` (K7).

### 3.12 Letak file

```
P/src/flow/
  types kinds graph arrange change sources rules check compare say text   (.ts, tanpa React)
  service keeping                                                         (.ts, jaringan)
  index FlowList FlowHome Composer Bar Picture Listing Panel Summary      (.tsx; useDesk.ts dan useView.ts di sebelahnya)
  Chooser StepPanel parts/* Trial Changes Publish Conflict                (.tsx)
  run.tsx                                                                 `RunPicture`, untuk halaman proses tahap 4
  flow.css
P/mock/flow.ts  P/mock/flowTry.ts                                         API tiruan `/flow` dan `/catalog`; jalannya uji coba
generators/fe-neudela/testdata/flow/                                      alur, kemampuan, dan contoh jawaban `GET /run/{id}` untuk uji
generators/fe-neudela/tools/neudela-flow-{check,e2e,app,runtime}.mjs
```

Isi `P/` disalin ke aplikasi hanya bila aplikasinya punya orchestrator, dengan susunan folder yang sama. Aplikasi lain, golden, `neudela-lab`, dan `--write` tidak menyentuhnya. Karena itu bagian A bisa dikerjakan tanpa mengubah satu file pun milik tahap 4: `neudela-flow-app.mjs` menyalin `P/` ke aplikasi sementaranya sendiri.

**API tiruan** adalah plugin Vite tersendiri (`flowMock`), jadi `mockApi.ts` tidak berubah. Ia hanya menjawab `/flow` dan `/catalog` di bawah alamat orchestrator, dan **meneruskan alamat lain** (C10): `/run`, `/task`, `/absence`, `/event`, dan `/engine` dijawab `mock/runs.ts` milik tahap 4. Uji coba (`/flow/{id}/draft/try`) tetap di sini karena alamatnya di bawah `/flow`. Hak pemanggil ditanyakan ke `GET /access` aplikasi itu dengan cookie yang sama.

`src/flow` dimuat hanya saat halamannya dibuka. Anggaran ukuran: paling banyak 70 kB gzip, diperiksa saat build.

## 4. Kontrak

**Diberikan ke tahap 4:**

```tsx
// P/src/flow/index.tsx: alamat /flow; memakai usePlace()
export default function FlowPage(): JSX.Element;
// P/src/flow/run.tsx: gambar satu proses. `say` boleh tidak diisi
export function RunPicture(p: { run: Run; picked?: string; onPick?: (step: string) => void; say?: (step: RunStep) => string | undefined }): JSX.Element;
// P/mock/flow.ts: plugin Vite; alamat selain /flow dan /catalog diteruskan
export function flowMock(p: { basePath: string; access: string; catalog: Catalog; flows: FlowSeed[]; runs?: (flow: string) => RunCounts }): Plugin;
```

`Run` dan `RunStep` = jawaban `GET /run/{id}`. Membaca ulang secara berkala milik halaman tahap 4; `RunPicture` hanya menggambar yang diberikan. `runs` pada `flowMock` = jumlah proses per alur dari `mock/runs.ts`; tanpa itu diambil dari data contoh.

**Diberikan ke tahap 3:** daftar kode yang sudah punya kalimat; dokumen hasil suntingan selalu lolos `flow.schema.json`.

**Dibutuhkan:** dari tahap 3, `flow-api.md` (bagian 1 sampai 3, 6, bentuk `GET /run/{id}`, dan sebagian bagian 7) dan `shared/flow/{flow.schema.json,rules.mjs,vectors.json}`; dari tahap 2, `capabilities/v1` dan `shared/capabilities/vectors.json`; dari tahap 4 (4.1 di plan-nya), halaman dan menu `/flow`, `P/` yang ikut disalin, `apiAt(component)`, `CURRENCY`, `TIME_ZONE`, dan `flowMock` yang terpasang. Semuanya sudah ada di kontrak atau plan mereka.

## 5. Kejadian sulit

Nomor `#` = kejadian wajib di rencana induk bagian 7. Untuk proses yang berjalan, di sini hanya gambarnya; kalimat dan tombolnya di plan tahap 4 bagian 5. "Contoh proses" = `testdata/flow/runs/`.

| Kejadian | Perilaku | Diuji dengan |
|---|---|---|
| #2 Stok tidak cukup | Garis "Stok tidak cukup" ditebalkan, langkahnya `refused`, akhirnya "Pesanan ditahan" | contoh proses; uji coba "Stok tidak cukup" |
| #3 Order dibatalkan di tengah | Kartu mulai: "Dihentikan: pesanan dibatalkan 14.20"; langkah yang selesai berubah menjadi "Dikembalikan" satu per satu | contoh proses `undoing` lalu `undone` |
| #4 Component mati | Langkahnya `stuck` dan langsung terlihat saat dibuka; yang sesudahnya "Belum sampai" | contoh proses `attention` |
| #9 Versi baru saat proses lama berjalan | Tiap proses digambar menurut versinya sendiri, walau alurnya sudah berubah | dua contoh proses beda versi |
| #10 Persetujuan tidak dijawab | Garis "lewat 1 hari" ditebalkan; bila `overdue` tidak diatur, peringatan saat menyusun | contoh proses; uji coba "Tidak dijawab" |
| #11 Pembatalan juga gagal | Langkahnya "Belum bisa dikembalikan"; yang sudah dikembalikan tetap terbaca | contoh proses `undo-failed` |
| #12 Alur salah susun | Putaran, tak tercapai, dan isian kosong ditunjuk di langkahnya; terbit ditolak | `testdata/flow/wrong/*.json` |
| Dua orang di draf yang sama | Digabung per isian; yang sama ditanyakan; "Urungkan" mengembalikan versi sendiri | dua browser Playwright |
| Koneksi putus, tab tertutup | "Belum tersimpan. Perubahan Anda aman di perangkat ini." Saat dibuka lagi: "Ada perubahan dari 14.20 yang belum terkirim. Lanjutkan?" | `context.setOffline`, tutup tab |
| Sesi habis saat menyusun | Dialog masuk yang sudah ada; perubahan tetap di layar dan dikirim sesudahnya | 401 di tengah `PUT` |
| Aksi yang dipakai sudah tidak ada | Kartunya tetap ada dengan judul lama; isian yang masih cocok dibawa ke aksi pengganti | katalog tiruan tanpa aksi itu |
| Jenis langkah yang belum dikenal portal | Kartu "Jenis langkah ini belum dikenal di sini"; isinya tidak berubah saat disimpan | dokumen dengan `type: baru` |
| 100 langkah | Batas dari `catalog.limits`; peringatan mulai 80; lipat cabang dan cari langkah | alur 100 langkah; mengetik ≤ 50 ms |
| Batal dan ulangi | 200 langkah; huruf berurutan dihitung satu; perubahan `view` tidak masuk hitungan | uji statis |
| Salin dan tempel | Satu langkah, atau satu cabang sampai titik temunya. Bisa ke alur lain. Data yang tidak ada di sana ditandai "pilih lagi" | uji statis + e2e |
| Hak hanya melihat; izin dicabut di tengah | Tanpa alat ubah. 403 saat menyimpan: "Izin Anda berubah", isi tetap bisa disalin sebagai teks | jawaban `/access` diganti di Playwright |
| 390 px | Semua tindakan lewat daftar; tidak ada gulir ke samping di luar gambar | e2e 390 px |
| Tanpa tetikus; pembaca layar | Satu `Tab` untuk gambar, panah mengikuti jalur, perubahan diumumkan ("Ditambahkan sesudah Pesan stok"); fokus kembali ke kartu | e2e papan ketik; pohon aksesibilitas Playwright |
| Mode gelap; Indonesia dan Inggris | Hanya token tema; tiap kalimat ada di kedua bahasa (tidak terkompilasi bila kurang) | kontras seperti `neudela-theme-e2e`; e2e bahasa Inggris |

## 6. Tugas

Semua dikerjakan di worktree sendiri dengan baris akhir LF, dan nama file di tabel relatif terhadap `P/src/flow/` kecuali disebut lain. Tiap tugas berakhir dengan `neudela-flow-check` hijau dan satu commit. `documents/` tidak dibutuhkan; `node_modules` milik `neudela-lab` disambungkan dengan junction, seperti di `fe-neudela-build.mjs`.

**Kapan** (rencana induk bagian 8): T1 sampai T12 di **gelombang 3, jalur B**, di samping tahap 4 T9 sampai T12; T13 dan T14 di gelombang 4. T1 sampai T11 hanya menunggu gelombang 0, jadi boleh dimajukan bila ada jalur kosong. Karena jalur A dipakai tahap 4, tugas di sini dikerjakan **satu per satu**: T1, T2, T3, T4, T5, T10, T6, T7, T8, T9, T11, T12. T10 didahulukan supaya gambarnya sudah ada saat tahap 4 memasang halamannya. Kolom "Bersamaan" hanya berlaku bila kedua jalur kosong.

**Bagian A: dengan data tiruan, tidak menunggu mesin alur**

| Tugas | File | Hasil | Uji yang membuktikan | Menunggu | Bersamaan |
|---|---|---|---|---|---|
| **T1** Dasar alur | `types, kinds, graph, arrange` (.ts); `tools/neudela-flow-check.mjs`; `tools/neudela-flow-runtime.mjs` (memuat TypeScript dari `P/src` lalu `neudela-lab/src`, dengan cara `runtime.mjs:13`); `testdata/flow/` berisi ketiga alur kontrak | Alur menjadi jalur dan letak | 272 alur acak dari purwarupa: 0 bertumpuk, 0 menembus, ≤ 10 ms per 120 langkah; ketiga alur kontrak; dua kali jalan hasilnya sama | 3.T1 | tidak |
| **T2** API tiruan | `P/mock/flow.ts, flowTry.ts`; `tools/neudela-flow-app.mjs` | `/flow` dan `/catalog` di memori (`flow-api.md` bagian 3), dengan `ETag`; alamat lain diteruskan. `neudela-flow-app.mjs` membuat aplikasi sementara: scaffold `inspection`, salin `P/`, tambah satu menu dan `flowMock` di salinan itu, dan tulis pengganti kecil untuk `src/portal/{service,components}.ts` dengan ekspor yang sama seperti tahap 4 | tiap permintaan di bagian 3 dan tiap `problem` yang dijawab `/flow`; `/run` dan `/task` sampai ke plugin berikutnya; isi permintaan aksi sesuai `shared/capabilities/vectors.json`, bila 2.T8 sudah selesai | T1 | dengan T3, T4 |
| **T3** Mengubah dan menyimpan | `change, compare, keeping, service` (.ts) | Tambah, pindah, hapus, sambung, salin, tempel; beda dua versi; gabung tiga arah; simpan otomatis | 500 rangkaian perubahan acak: dokumen selalu lolos skema, tanpa langkah tertinggal, dan urungkan mengembalikan persis; gabungan tidak kehilangan perubahan; satu permintaan sekaligus | T1 | dengan T2, T4 |
| **T4** Kata dan sumber data | `say, text, check, sources, rules` (.ts) | Kalimat dalam dua bahasa, isian otomatis, syarat, pemeriksaan isian kosong | ringkasan ketiga alur kontrak sama dengan teks yang disetujui; punya kalimat dalam dua bahasa: tiap kode bagian 6, tujuh `problem` yang dijawab `/flow` (`shape`, `rights`, `exists`, `problems`, `unchanged`, `behind`, `changed`), dan tiap keadaan di 3.8. Kode bagian 4 dan 8 serta sisa bagian 7 milik tahap 4. Tiap pembanding terbaca; `rules.ts` lolos `shared/flow/vectors.json` | T1 | dengan T2, T3 |
| **T5** Gambar dan daftar | `Picture, Listing` (.tsx), `useView.ts, flow.css` | Dua tampilan, perbesar, geser, panah | e2e: urutan panah pada contoh; gulir ke langkah; isi daftar = isi gambar; tangkapan layar terang dan gelap, 1440 dan 390 px | T2, T4 | dengan T3 |
| **T6** Kerangka penyusun | `index, Composer, Bar, Panel, Summary, Chooser, Conflict` (.tsx), `useDesk.ts` | Tambah, pilih, pindah, hapus, urungkan, simpan, bentrok, memulai dari contoh | e2e: menyusun contoh kontrak dari kosong, hasilnya sama selain id; dua browser; koneksi putus; hanya melihat | T2, T3, T5 | tidak |
| **T7** Mengisi langkah | `StepPanel.tsx, parts/*` | Panel untuk ke-11 jenis: sumber data, daftar baris, uang, kalimat berisi data, syarat, lamanya, siapa, tujuan | e2e: isi "Pesan stok" dan "Terbitkan tagihan" tanpa mengetik jalur; syarat uang; `or` diminta bila perlu; semuanya dengan papan ketik | T4, T6 | dengan T10 |
| **T8** Uji coba | `Trial.tsx` | Bagian 3.6 | e2e: ketiga akhir contoh tercapai; tidak ada permintaan yang mengubah data | T6, T7 | dengan T9 |
| **T9** Versi dan penerbitan | `Changes, Publish, FlowList, FlowHome` (.tsx) | Bagian 3.7 dan 3.10 | e2e: terbit, `behind`, `rights`, kembali ke versi 2, `offered`, jeda dan lanjut | T6 | dengan T8 |
| **T10** Gambar proses | `run.tsx`; `testdata/flow/runs/*.json` menurut `flow-api.md` bagian 4 | `RunPicture` dengan `picked`, `onPick`, dan `say` | contoh proses untuk kedelapan `status` dan tiap baris 3.8, juga `each`, `parallel`, kunjungan berulang, dan versi lama: lolos bentuk kontrak, tergambar, dan terbaca dalam hitam putih; dibuka di halaman uji aplikasi sementara, tanpa menunggu tahap 4 | T4, T5 | dengan T7 |
| **T11** Pengerasan | semua file di atas | Lipat, cari, salin dan tempel, 100 langkah, sentuh, pembaca layar, Inggris, ukuran | semua baris bagian 5 punya uji; ukuran ≤ 70 kB; tidak ada nama aplikasi contoh di `P/` | T7–T10 | tidak |

**Bagian B: menunggu tahap lain.**

| Tugas | Hasil | Uji | Menunggu |
|---|---|---|---|
| **T12** Masuk ke portal sungguhan | `neudela-flow-app.mjs` memakai portal hasil generate tahap 4 sebagai ganti `inspection`, dan penggantinya untuk `src/portal/` dihapus; contoh uji coba dibaca lewat `apiAt` | aplikasi tanpa alur tidak berubah satu byte (`fe-neudela-golden`); `/flow` terbuka dari menu, dan hanya bagi pemegang `flow:flow:read`. Sesudah kedua jalur digabung: `RunPicture` tampil di tab "Gambar alur" (4.T10) | 4.T3, T11 |
| **T13** Bertemu mesin | Uji yang sama dijalankan ke orchestrator sungguhan; perbedaan dengan API tiruan diperbaiki di API tiruan | `neudela-flow-e2e.mjs <alamat>` hijau pada aplikasi A dan B, dua bentuk; `RunPicture` benar pada proses sungguhan untuk #2, 3, 4, 9, 10, dan 11 | 3.T14, 4.T13, T12 |
| **T14** Uji dengan orang | 5 orang admin, tugas di bagian 7; perbaikan kalimat dan tata letak | ukuran di bagian 7 tercapai | putaran pertama sesudah T9 dengan data tiruan, tanpa tugas 4 (halamannya dari 4.T11); putaran kedua sesudah T13 |

Uji browser tidak dijalankan bersamaan dengan build atau uji browser tahap 4.

## 7. Pengujian

```bash
node generators/fe-neudela/tools/neudela-flow-check.mjs            # statis, tanpa browser, target < 10 detik
node generators/fe-neudela/tools/neudela-flow-e2e.mjs              # membuat aplikasi sementara, lalu browser
node generators/fe-neudela/tools/neudela-flow-e2e.mjs <alamat>     # portal yang sedang berjalan, tiruan atau sungguhan
```

**Gate yang berubah:** `check-all.mjs` mendapat satu gate statis, dan satu gate browser dengan `--neudela-build`. Golden, `neudela-lab`, dan alat uji tahap lain tidak berubah.

**Alur acak** dibuat dengan benih tetap: rangkaian langkah dengan keputusan 1–3 cabang (75% kembali ke jalur utama), persetujuan, dan penolakan, sampai lima lapis; masing-masing 60 alur berisi 8 dan 31 langkah, 40 berisi 120, dan 12 berisi 246, lalu 60 dan 40 lagi dengan benih lain.

**Tugas pengguna**, tanpa pelatihan dan tanpa dibantu, 5 orang admin bisnis:

| Tugas | Berhasil bila | Ukuran |
|---|---|---|
| 1. "Ubah batas persetujuan menjadi Rp25.000.000 dan waktunya 2 hari, lalu terbitkan" | Versi baru benar, tidak ada perubahan lain | 4 dari 5 orang, ≤ 4 menit |
| 2. "Buat alur: saat pesanan dibuat, pesan stok lalu terbitkan tagihan. Bila stok kurang, tahan pesanan" | Terbit tanpa kesalahan | 4 dari 5 orang, ≤ 10 menit |
| 3. "Alur ini belum bisa diterbitkan. Betulkan" (3 kesalahan) | Ketiganya beres | 5 dari 5 orang, ≤ 3 menit |
| 4. "PO-1037 berhenti. Ceritakan apa yang terjadi, lalu selesaikan" | Ceritanya benar, tombolnya tepat | 5 dari 5 orang, ≤ 2 menit |
| 5. "Dengan HP, ganti yang menyetujui menjadi Direktur, lalu coba" | Draf benar, uji coba sampai akhir | 4 dari 5 orang, ≤ 4 menit |

Sesudah tiap tugas: "Seberapa mudah, 1 sampai 7?" Rata-rata paling sedikit 5,5. Tempat orang salah klik atau bertanya dicatat dan diperbaiki sebelum putaran kedua.

**Belum bisa diuji di komputer ini:** pembaca layar sungguhan dan HP sungguhan (hanya ditiru), Safari, serta perilaku RabbitMQ.

## 8. Cara menambah kemampuan

**Aksi atau component baru: tidak ada yang diubah di kanvas.** Datang dari `capabilities`.

**Jenis langkah baru:** mesin menjelaskannya sebagai data di `GET /catalog`, dan kanvas menggambarnya dari situ. Contoh nyata, "Beri tahu":

```json
{ "type": "notify", "title": "Beri tahu", "hint": "Mengirim pesan ke seseorang.", "icon": "BellRing", "group": "common",
  "parts": [{ "at": "who", "kind": "who", "title": "Siapa", "required": true }, { "at": "text", "kind": "text", "title": "Pesannya", "required": true }],
  "exits": [{ "at": "next", "main": true }, { "at": "failed", "title": "Tidak terkirim" }],
  "says": "Beri tahu {who}: {text}" }
```

`kinds.ts` memakai bentuk yang sama untuk ke-11 jenis yang ada, dan keterangan dari service menimpanya. `parts[].kind` yang tersedia: `text`, `value`, `rows`, `when`, `branches`, `outcomes`, `who`, `span`, `event`, `action`, `find`, `flow`, `choice`, `switch`. Jenis langkah dari bagian-bagian ini **tidak butuh kode di kanvas**. Bagian baru, misalnya peta lokasi, berarti satu file di `parts/` dan satu baris di daftarnya.

## 9. Di luar lingkup

Letak kartu bebas; menyunting bersama secara langsung; alur bagi pelanggan luar; mengubah alur proses yang sedang berjalan; menjadikan sebuah cabang alur sendiri secara otomatis; menyimpan kumpulan contoh uji coba; grafik kinerja alur; membuat alur dari kalimat dengan LLM.

## 10. Risiko dan pertanyaan untuk pemilik

| Risiko | Penanganan |
|---|---|
| Nama dari component tidak dipahami admin | Kalimat ringkasan ketiga alur diperiksa pemilik di T4, sebelum layar dibuat |
| API tiruan berbeda dari mesin | Contoh bersama (`vectors.json`), lalu T13 menjalankan uji yang sama ke mesin sungguhan |
| Pekerjaan panel (T7) paling besar | Bagian yang sudah ada di penyusun form dipakai sebagai pola; jenis yang jarang dipakai dikerjakan terakhir |

1. **Apakah kartu yang selalu tertata sendiri bisa diterima, tanpa menaruhnya bebas seperti di drawio?** Saran: ya. Menyeret tetap ada, untuk memindahkan urutan. (Q3)
2. **Apakah alur boleh disusun dari HP, atau hanya dilihat?** Saran: boleh, lewat daftar. Penyusun form yang sekarang hanya bisa dilihat di HP. (Q12)
3. **Bisakah lima admin bisnis meluangkan 30 menit, dua kali, untuk mencobanya?** Saran: ya. Putaran pertama sesudah T9 dengan data tiruan, sebelum mesinnya selesai, supaya perbaikannya masih murah. (Q16)

Nomor Q = nomornya di rencana induk bagian 10. Siapa yang boleh menerbitkan ada di Q8. Kanvas siap untuk jawaban mana pun: menyusun dan menerbitkan memakai izin yang berbeda.

## 11. Permintaan ke tahap lain

Permintaan ke tahap 1 sampai 4 sudah masuk ke kontrak dan plan mereka. Yang tersisa:

**Tahap 4**

1. `portal-check` (T10 Anda) menuntut kalimat untuk setiap kode di `flow-api.md` bagian 7. Enam di antaranya hanya dijawab `/flow`: `shape`, `rights`, `exists`, `problems`, `unchanged`, dan `behind`. Kalimatnya ada di `P/src/flow/text.ts`, jadi tidak perlu ditulis lagi di portal.
2. Isi `say` pada `RunPicture` dari `runs/words.ts`, supaya gambar dan garis waktu memakai kata yang sama.

## 12. Perubahan saat eksekusi

Uji browser `neudela-flow-e2e.mjs` lulus 131 dari 131, dua kali berturut-turut (30 Desember). Yang diubah supaya lulus, selain uji yang mengejar layar:

- **Tanda + di setiap jalur panel**, juga untuk penolakan, gagal, terlambat, tidak ditemukan, dan berhenti yang belum diarahkan. Jalur itu belum digambar, jadi tanpa + di panel tidak ada cara memberinya langkah baru.
- **Hak dibaca dulu.** Halaman alur menunggu `GET /access` sebelum menawarkan apa pun. Sebelumnya semua orang tampak boleh segalanya sesaat, dan penyusun sudah membaca salinan di perangkat dengan kunci tanpa nama orangnya.
- **Gambar alur besar menyusul ketikan.** Yang diketik langsung terlihat di kolomnya; gambar digambar ulang saat ada waktu (`useDeferredValue`). Langkah yang datang, pergi, pindah, atau dilipat tetap langsung tergambar. Satu huruf di alur 100 langkah: 72–80 ms menjadi sekitar 24 ms (mode pengembangan).
- **Lebar mengikuti halamannya.** Menyusun, uji coba, dan bedanya bergantian di tempat yang sama; lebarnya dulu diukur dari halaman yang sudah pergi, sehingga uji coba terbuka sebagai daftar.
- **Dialog terbit menunggu draf baru**, supaya yang diketik sesudahnya tidak masuk ke penyusun yang lama.
- **API tiruan:** versi yang ditawarkan YAML bisa dipakai (`version` bernomor tawaran, seperti orchestrator), dan `flow-may` juga mengubah jawaban `GET /access`, supaya halaman tahu hak yang sama dengan yang ditegakkan.
- **Kolom daftar yang ditampilkan kepada penyetuju:** bawaannya dua kolom pertama, seperti contoh kontrak. Memilih kolom lain belum bisa di panel; untuk itu `show` ditulis di YAML.

**T12 dan T13, Penjualan (31 Desember).** Uji browser kanvas memakai portal hasil generate (135 pemeriksaan). `flow-live.mjs` menjalankan kanvas ke mesin sungguhan: 70 pemeriksaan dalam satu proses, 57 dengan `--split`: mengubah batas persetujuan, mencoba, menerbitkan, pesanan berikutnya mengikuti versi baru, dan alur dari nol. Yang ditemukan dan diperbaiki: uji coba tidak memahami record dari API; draf yang salah terbuka sebagai "Siap diterbitkan"; kesalahan yang tidak dicari kanvas tidak tampil; kembali ke versi lama membuang draf; daftar alur dan versi tanpa halaman; proses tidak menyebut sebab penolakan. Jenis langkah untuk API tiruan direkam dari mesin (`shared/flow/steps.json`, lewat `go test ./internal/flow -update`). Kontrak flow-api.md diperjelas di empat tempat: bentuk uji coba, `refused`, `q`, dan draf yang tetap ada. Kejadian 4 hanya diuji dengan `--split`.

- **Belum:** RabbitMQ, dan T14 (uji dengan lima orang).
- **Untuk pemilik:** daftar kemampuan menyembunyikan aksi yang tidak boleh dilakukan pembaca, jadi sebagian nama sebab di garis gambar tidak tampil baginya; langkahnya sendiri tetap menyebut sebabnya.

**T13, aplikasi B (31 Desember).** `flow-live.mjs --app pengadaan` (`flow-live/pengadaan.mjs`), 16 pemeriksaan: kedua alurnya tergambar dan terbaca, batas direktur diubah, dicoba, dan diterbitkan, pembelian berikutnya mengikutinya, dan dua cabang yang berjalan bersamaan tampil di halaman prosesnya. Tidak ada yang harus diubah di kanvas.
