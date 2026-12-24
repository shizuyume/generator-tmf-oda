# Pemeriksaan kesiapan produksi: generator Go dan FE neudela

Pemeriksaan 2026-12-24 terhadap `generators/be-go`, `generators/fe-neudela`, dan hasilnya untuk TMF620. Status diperbarui di setiap fase.

**Bukti:** *uji* = terbukti di service yang menyala, *kode* = dibaca dari kode. Path `T/` = `generators/be-go/templates/files/`, `L/` = `results/fe-neudela/neudela-lab/src/`. Nomor baris mengacu ke commit `8d27a458`.

## Status

| # | Temuan | Tingkat | Fase | Status |
|---|---|---|---|---|
| 1 | Kunci API masuk ke JavaScript portal | Menghalangi rilis | 1 | **selesai** |
| 2 | Tanpa `RBAC_FILE` semua pemanggil boleh semua hal; dengan `RBAC_FILE` kunci API selalu ditolak | Menghalangi rilis | 1 | **selesai** |
| 3 | Dua orang yang mengubah record yang sama saling menimpa | Menghalangi rilis | 2 | **selesai** |
| 4 | Event hilang permanen bila broker atau penerima mati | Menghalangi rilis | 3 | **selesai** |
| 5 | Go 1.23.3 tidak didukung lagi, dengan celah yang terpakai | Menghalangi rilis | 0 | **selesai** |
| 6 | Method HTTP karangan menghabiskan memori lewat metrik | Tinggi | 1 | **selesai** |
| 7 | Input aneh dijawab 500 | Tinggi | 1 | **selesai** |
| 8 | Record terbaca setengah jadi saat sedang diubah | Tinggi | 2 | **selesai** |
| 9 | Menyimpan ulang membuat data ganda; `unique: error` tidak dijaga database | Tinggi | 2 | **selesai** |
| 10 | Notifikasi dikirim satu per satu di dalam satu transaksi | Tinggi | 3 | **selesai** |
| 11 | Notifikasi ke alamat internal menuntut semua alamat dibuka | Tinggi | 1 | **selesai** |
| 12 | `/listener/*` tanpa login menulis isi kiriman ke log | Tinggi | 1 | **selesai** |
| 13 | Rate limit sebelum login, dihitung per IP, dan mati sejak awal | Tinggi | 1 | **selesai** |
| 14 | `fe-gen emit` tidak memperbarui runtime dan menimpa editan tangan | Tinggi | 4 | terbuka |
| 15 | FE menampilkan tombol yang akan ditolak; tidak ada login ulang | Sedang | 1 | **selesai** |
| 16 | `lastUpdate`, referensi yang hilang, dan bentuk error (G24, G25, G27) | Sedang | 1, 2 | **selesai** |
| 17 | Daftar 10 baris bisa menjalankan 63 query | Sedang | 2 | **selesai** |
| 18 | Tabel event tumbuh terus; `migrate down` menghapus semua; start gagal tanpa broker | Sedang | 3, 4 | sebagian: tabel event dan start tanpa broker selesai; `migrate down` di Fase 4 |
| 19 | FE tanpa konfigurasi web server, header keamanan, lock file, dan sub-path | Sedang | 4 | terbuka |
| 20 | Tidak ada uji permintaan bersamaan, race detector, atau pipeline | Sedang | 2, 4 | sebagian: uji permintaan bersamaan ada, race detector dan pipeline belum |
| 21 | `react-router` 6 di portal punya celah berstatus tinggi (pengalihan ke situs lain, ReDoS), tanpa perbaikan di versi 6 | Tinggi | 0 | **selesai** |

## Rincian

### Menghalangi rilis

**1. Kunci API di browser** (kode). `L/service/api.ts:14,170` membaca `VITE_API_KEY`, dan Vite menuliskan nilainya ke file JavaScript saat build. README portal menyuruh mengisinya dengan `API_KEY` backend. Siapa pun yang membuka halaman mendapat kunci dengan hak penuh.

**2. Hak akses** (kode). `T/platform/auth/rbac.go.static:32`: berkas kosong berarti semua boleh, juga untuk token JWT. Pemanggil dengan kunci API tidak punya peran (`auth.go.static:108`), jadi begitu `RBAC_FILE` diisi semua permintaannya dijawab 403.

**3. Perubahan saling menimpa** (kode). `T/resource/service.go.tmpl:199` mengunci baris dengan `FOR UPDATE`, lalu baris 321 membandingkan `row_version` dengan nilai yang baru dibaca di bawah kunci itu. Pembandingan ini tidak pernah gagal, jadi 409 yang dijanjikan X-11 di `parity.md` tidak pernah terjadi. FE membaca ulang record sebelum menyimpan, tetapi masih ada celah waktu di antaranya.

**4. Event hilang** (kode). `T/platform/outbox/outbox.go.static:151`: sesudah 10 percobaan (1+2+…+256 = 511 detik) event ditandai `dead` dan tidak dikirim lagi, juga bila broker memang sedang mati. Penerima hub hanya punya 5 percobaan (1+2+4+8 = 15 detik, `webhook.go.static:195`), dan baru mendapat event setelah broker menerimanya.

**5. Go 1.23.3.** [CVE-2025-47907](https://pkg.go.dev/vuln/GO-2025-3849): hasil `Rows.Scan` bisa berisi data query lain bila sebuah query dibatalkan. FE membatalkan permintaan setiap kali pencarian berganti.
*Fase 0:* Go 1.27.5 dan semua dependency terbaru. `govulncheck` sempat menemukan GO-2026-7051 di `golang.org/x/net`, yang dipakai pengirim notifikasi; sudah dinaikkan. Sekarang nol temuan di service dan generator.

### Tinggi

**6. Memori lewat metrik** (uji). Satu permintaan tanpa login dengan method `PROBE` menambah 14 baris di `/metrics`. Label method diambil apa adanya (`T/platform/observability/observability.go.static:161`), jadi method acak menambah memori tanpa batas.

**7. Error 500 dari input** (uji). `name=%00`, `q=a%00b`, id `a%00b`, id `%ff%fe`, `filter` dengan karakter NUL, dan `minCardinality==1e300`. Teks yang lebih panjang dari kolomnya juga (G23). Error database tidak dipetakan di `T/platform/apperr/apperr.go.tmpl:79`.

**8. Terbaca setengah jadi** (kode). `T/resource/repository.go.tmpl:60,74` memuat record utama lalu relasinya dengan query terpisah tanpa transaksi, sampai 61 query untuk satu ProductOffering. Perubahan yang selesai di tengahnya membuat sebagian relasi hilang dari jawaban.

**9. Data ganda** (kode, uji). Setelah batas waktu 20 detik pengguna tidak tahu apakah datanya tersimpan, dan mencoba lagi membuat record kedua. YAML menyatakan `Category.name` dan `ProductSpecification.productNumber` unik, tetapi database tidak punya unique index.

**10. Notifikasi dalam satu transaksi** (kode). `T/platform/webhook/webhook.go.static:182`: sampai 50 kiriman, masing-masing sampai 10 detik. Satu penerima lambat menahan yang lain, dan proses yang mati mengirim ulang semuanya. Antrean broker berpola sama.

**11. Alamat internal** (kode). `T/platform/ssrf/ssrf.go.static:96`: `WEBHOOK_ALLOW_PRIVATE` membuka semuanya sekaligus, termasuk localhost dan alamat metadata cloud.

**12. Listener** (kode). `T/platform/webhook/webhook.go.static:343` mencatat `eventId` kiriman siapa pun, sampai 1 MiB per permintaan.

**13. Rate limit** (kode). `T/service/app.go.tmpl:252` memasangnya sebelum login. `SetTrustedProxies(nil)` di baris 230 membuat semua orang di belakang gateway terhitung sebagai satu alamat.

**14. Memperbarui aplikasi FE** (kode). `generators/fe-neudela/src/scaffold.mjs:62` hanya menulis file per aplikasi. File runtime tidak ikut, jadi perbaikan di generator tidak sampai ke aplikasi yang sudah ada. Editan tangan ditimpa tanpa pesan.

**21. Paket FE** (`npm audit`). Tidak ada tautan di aplikasi yang dibentuk dari alamat bebas, jadi pengalihan itu tidak bisa dipicu dari data. *Fase 0:* pindah ke `react-router` 7.18.8, Vite 8.4, dan `@module-federation/vite` 1.26. `npm audit` nol temuan di portal, app acuan, dan generator.

### Sedang

**15.** FE tidak tahu hak pengguna, jadi penolakan baru terlihat setelah form diisi. Saat sesi habis, yang muncul hanya pesan.
**16.** Rinciannya di `generators/fe-neudela/docs/neudela-be-gap.md` §10.
**17.** `L/resource/ResourceListPage.tsx:140` tidak mengirim `fields`, dan Go tetap memuat semua relasi walaupun `fields` dikirim.
**18.** `outbox` menyimpan semua event terkirim (510 baris setelah satu putaran uji). `T/service/app.go.tmpl:83`: tanpa angka, `migrate down` membatalkan semua migrasi. `T/platform/broker/rabbitmq/publisher.go.static:52`: service menolak menyala bila RabbitMQ tidak bisa dihubungi.
**19.** `generators/fe-neudela/src/emitApp.mjs:44`: skrip di dalam `index.html` dan font dari Google menghalangi CSP yang ketat.
**20.** Tidak satu pun uji menjalankan dua permintaan bersamaan. Race detector Go butuh gcc, yang tidak ada di komputer ini.

## Penyelesaian Fase 1

| Temuan | Yang berlaku sekarang | Uji yang menjaganya |
|---|---|---|
| 1 | FE tidak punya kunci. Saat development, dev server menambahkan `API_KEY` dari `.env.local` | `neudela-go-live.mjs --sso`: portal dibangun dengan kunci tiruan, dan kunci itu tidak ada di `dist` |
| 2 | `AUTH_MODE=jwt` menolak menyala tanpa `RBAC_FILE` (`none` untuk sengaja tanpa peran). Kunci API punya peran `api-key`, minimal 16 karakter, dan `API_KEY_PREVIOUS` untuk masa pergantian | `config_test.go`, `auth_test.go`, `TestRolesAndAccess` |
| 6 | Method yang tidak dikenal dihitung sebagai `other`; `METRICS_PORT` memindahkan `/metrics` ke port sendiri | 10.000 method karangan di `observability_test.go` |
| 7 | Panjang teks, desimal, jumlah item (1000), NUL, UTF-8, dan bentuk `id` diperiksa; error database dipetakan ke 400, 409, atau 503 | `TestOddInputIsRefused` di setiap resource, dengan PostgreSQL |
| 11 | `WEBHOOK_ALLOWED_CIDRS` membuka jaringan tertentu; localhost dan link-local tetap tertutup | `TestAllowedNets` |
| 12 | `/listener/*` butuh login dan izin `<api>:listener:create` | `TestEveryRouteWantsCredentials` memeriksa semua rute |
| 13 | Dihitung per pengguna setelah login (50/detik, lonjakan 200); kunci yang salah dihitung per alamat; `TRUSTED_PROXIES` untuk gateway | `TestGuessingKeysIsLimited` |
| 15 | `GET /<base>/access` memberi tahu hak pengguna; FE menyembunyikan yang tidak boleh. Sesi habis memunculkan dialog, dan isian form tetap ada | `neudela-sso-e2e.mjs`, 20 pemeriksaan |

Ditemukan saat mengerjakan: contoh data dari spec tidak pernah tersimpan oleh `seed` (payload-nya masih terbungkus `value`), pesan error menutupi tombol simpan di halaman form, dan pesan baru ikut hilang bila pesan sebelumnya baru saja ditutup (race). Ketiganya sudah diperbaiki.

## Penyelesaian Fase 2

Uji `TestTmf620AtOnce` berjalan untuk setiap resource di PostgreSQL. Uji itu sudah dibuktikan gagal bila pengamannya dimatikan.

| Temuan | Yang berlaku sekarang | Uji yang menjaganya |
|---|---|---|
| 3 | Setiap record punya versi (`ETag`). PATCH dan DELETE dengan `If-Match` lama dijawab 412; FE lalu membaca ulang dan bertanya | 20 orang menyimpan versi yang sama: 1 berhasil, 19 mendapat 412. Tanpa pengaman: 20 berhasil |
| 8 | Semua query untuk satu record atau daftar melihat satu keadaan database (`REPEATABLE READ`) | Pembaca selama 100 perubahan selalu melihat data yang utuh |
| 9 | `Idempotency-Key`: kiriman ulang mendapat record yang pertama. `unique: error` di layout menjadi unique index, dan 409-nya menunjuk field | 20 kiriman yang sama menjadi 1 record; 20 nama yang sama menjadi 1 record |
| 16 | Server memperbarui `lastUpdate`; referensi yang tidak ada dijawab 422 | `neudela-be-probe.mjs` |
| 17 | `fields=` hanya memuat yang diminta, dan halaman daftar hanya meminta kolomnya | `TestListLoadsWhatIsAskedFor`: 2 query |

Selain itu: permintaan dibatalkan setelah 15 detik (`REQUEST_TIMEOUT`), sebelum FE menyerah di 20 detik; deadlock diulang sampai 3 kali; dan ada hook `BeforeDelete` untuk menolak penghapusan data yang masih dipakai.

## Penyelesaian Fase 3

Uji di `internal/platform/{outbox,webhook}/*_integration_test.go` berjalan di PostgreSQL. Uji untuk broker mati, urutan event, dan penerima lambat sudah dibuktikan gagal bila pengamannya dimatikan.

| Temuan | Yang berlaku sekarang | Uji yang menjaganya |
|---|---|---|
| 4 | Selama broker tidak bisa dihubungi, event menunggu tanpa batas waktu. Hanya event yang ditolak broker yang berhenti dicoba (`OUTBOX_MAX_ATTEMPTS`). Notifikasi hub diulang sampai 24 jam (`WEBHOOK_RETRY_FOR`) dan tidak bergantung pada broker | `TestBrokerAway`, `TestRefusedEvent`, `TestGivenUp` |
| 10 | Event dan notifikasi diambil dengan batas waktu lalu dikirim di luar transaksi. Kiriman berjalan paralel, paling banyak 2 sekaligus per penerima | `TestSubscribersAreIndependent`, `TestProcessDies` |
| 18 | Event terkirim dihapus setelah `EVENT_RETENTION` (30 hari), kunci `Idempotency-Key` setelah 24 jam. Service menyala tanpa RabbitMQ dan menyambung sendiri | `TestClean`, `TestConstructorsFailWithoutLeaks` |

Selain itu: urutan event per record dijaga walau ada beberapa instance (`TestSeveralInstances`), notifikasi bisa ditandatangani (`WEBHOOK_SECRET`), ada metrik untuk yang menunggu dan yang gagal, dan `events status|requeue` untuk melihat serta mengirim ulang.

Yang perlu diketahui: pengiriman bersifat *at least once*, jadi penerima harus mengabaikan `eventId` yang sama. Event yang dikirim ulang dengan `events requeue` datang setelah event yang lebih baru dari record itu. Sambungan ke RabbitMQ yang sebenarnya belum diuji.

## Yang sudah baik

Query selalu berparameter, verifikasi JWT (issuer, audience, algoritma, kedaluwarsa), perbandingan kunci tanpa kebocoran waktu, batas ukuran body dan filter, pesan 500 tanpa detail internal, penjagaan alamat notifikasi saat koneksi dibuka, dan pembatalan permintaan lama di FE.
