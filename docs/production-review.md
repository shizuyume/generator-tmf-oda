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
| 14 | `fe-gen emit` tidak memperbarui runtime dan menimpa editan tangan | Tinggi | 4 | **selesai** |
| 15 | FE menampilkan tombol yang akan ditolak; tidak ada login ulang | Sedang | 1 | **selesai** |
| 16 | `lastUpdate`, referensi yang hilang, dan bentuk error (G24, G25, G27) | Sedang | 1, 2 | **selesai** |
| 17 | Daftar 10 baris bisa menjalankan 63 query | Sedang | 2 | **selesai** |
| 18 | Tabel event tumbuh terus; `migrate down` menghapus semua; start gagal tanpa broker | Sedang | 3, 4 | **selesai** |
| 19 | FE tanpa konfigurasi web server, header keamanan, lock file, dan sub-path | Sedang | 4 | **selesai** |
| 20 | Tidak ada uji permintaan bersamaan, race detector, atau pipeline | Sedang | 2, 4 | **selesai**; pipeline belum pernah berjalan di GitHub |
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

## Penyelesaian Fase 4

| Temuan | Yang berlaku sekarang | Uji yang menjaganya |
|---|---|---|
| 14 | `fe-gen emit` memperbarui seluruh app. `.neudela-manifest.json` mencatat apa yang ditulis generator, sehingga editan tangan dikenali, disebutkan, dan tidak ditimpa tanpa `--force`. App dari sebelum catatan ini ada tidak diubah tanpa `--force` | `neudela-upgrade-check.mjs` |
| 18 | `migrate down` wajib menyebut jumlah langkah atau `--all`. Ada `migrate status` dan `migrate force` | dijalankan satu per satu |
| 19 | `deploy/nginx.conf` (CSP, header keamanan, cache), `deploy/Dockerfile`, font disajikan app sendiri, `BASE_PATH` untuk sub-path, lock file ikut dihasilkan, dan app memuat ulang sekali setelah versi baru dipasang | `neudela-nginx-e2e.mjs`, di nginx sungguhan pada `/` dan `/catalog/` |
| 20 | `.github/workflows/ci.yml`: semua gate, race detector, PostgreSQL, `govulncheck`, `npm audit`, dan uji browser | race detector sudah dijalankan di Linux (WSL) dengan database: tidak ada temuan |

Selain itu:

- **Berhenti mulus:** `/ready` menolak lebih dulu selama `SHUTDOWN_DELAY`. `TestRollingRestart` mengganti dua salinan service di bawah 20 klien tanpa satu pun permintaan gagal; tanpa jeda itu ada yang gagal.
- **Log dan metrik:** pengguna, id record, stack trace saat panic, dan koneksi database.
- **Kubernetes:** probe, hak minimum, PodDisruptionBudget, dan akun database terpisah untuk migrasi (`MIGRATE_DATABASE_URL`).
- **Teks dari spec** di-escape di `index.html`, dan nama file divalidasi. Tautan dari data hanya aktif untuk http(s).

### Hasil CTK dan uji beban (2026-12-25)

- **Kit bawaan (newman): 126 dari 126**, dengan payload generator maupun payload resmi TM Forum. Ini bukan sertifikasi: kit resmi TM Forum hanya berjalan lewat Docker, dan belum dijalankan.
- **Uji beban** `generators/be-go/scripts/load-test.mjs`, 50 pengguna selama 60 detik di komputer pengembangan: 143.101 permintaan (2.385 per detik), 95% dijawab dalam 52 ms, tanpa jawaban yang salah.
- CTK menemukan dua kesalahan yang sudah diperbaiki: kit bawaan tidak mengirim `Content-Type`, dan `version` milik record diabaikan (G26).

## Login, hak akses, dan form dinamis

App yang YAML domainnya punya `access`, `actions`, atau `forms` mendapat kemampuan ini dari generator. Arti tiap kunci ada di `generators/be-go/docs/app-contract.md`. Contoh lengkapnya aplikasi checklist: `specs/be/operational-checklist.domain.yaml` dan `specs/fe-neudela/operational-checklist.layout.yaml`.

| Yang dijaga | Yang berlaku | Uji yang menjaganya |
|---|---|---|
| Masuk | Kata sandi di-hash (argon2id) di tabel terpisah, sesi di cookie yang tidak terbaca script, lima kali salah mengunci akun selama 15 menit, jawabannya sama untuk login yang salah dan yang tidak ada | `scenarios/inspection/session_test.go`, `neudela-session-e2e.mjs` |
| Hak akses | Dibaca dari matriks di setiap permintaan, jadi langsung berlaku. Tidak ada yang mengubah aksesnya sendiri, dan selalu tersisa satu pengelola | `access_test.go`, `neudela-session-e2e.mjs` |
| Batas data | Berlaku untuk daftar, record, sub-daftar, file, riwayat, dan jumlahnya. Di luar batas dijawab 404 | `access_test.go`, `files_test.go` |
| Pilihan | Hanya yang sesuai dengan isian lain yang ditawarkan, dan service menolak yang lain: lantai dan area di gedungnya (BR-027, BR-046), divisi dan gedung yang masih dipetakan dan aktif (BR-026, BR-031), form dari template aktif (BR-037), petugas yang ditempatkan dan bisa mengerjakan di sana (BR-087), lokasi dalam jangkauan pemanggil. Yang tidak cocok lagi dikosongkan di form | `choice_test.go`, `neudela-mock-check.mjs`, `neudela-domain-check.mjs`, `neudela-checklist-probe.mjs` |
| Status | Hanya berubah lewat aksi, dengan riwayat dan catatan audit di transaksi yang sama | `actions_test.go`, `audit_test.go` |
| Pengisian form | Diperiksa ulang oleh service; 20 kiriman bersamaan menjadi satu putaran; yang mengerjakan tidak bisa memeriksa | `fill_test.go`, `generators/shared/forms/vectors.json`, `neudela-fill-e2e.mjs` |
| Publikasi form | Versi yang rusak atau kosong ditolak, begitu juga dua publikasi bersamaan | `publish_test.go`, `neudela-builder-e2e.mjs` |
| File | Jenisnya dilihat dari isi, gambar disimpan ulang tanpa data lokasi, dan hanya dibuka oleh yang boleh membaca recordnya | `files_test.go` |
| Tinjauan akses | Satu butir per akses aktif; akses milik peninjau diputuskan orang lain; tidak bisa ditutup selama ada yang belum diputuskan; yang belum diputuskan bisa dialihkan ke peninjau lain | `review_test.go` |
| Pekerjaan terlantar | Pekerjaan yang belum dikirim dilepas begitu petugasnya dinonaktifkan, aksesnya berakhir, atau tidak bekerja di lokasinya lagi, di transaksi yang sama; yang lewat batas akhir ditutup sendiri (`Expired`); dan yang harus diperiksa hanya bisa direncanakan di lokasi yang punya pemeriksa lain | `leftover_test.go`, `neudela-mock-check.mjs` |

Semuanya dicoba bersama dengan `neudela-go-live.mjs --checklist`: service dan PostgreSQL sungguhan, @@N@@ pemeriksaan lewat permintaan, lalu satu cerita di browser (`neudela-checklist-e2e.mjs`, @@M@@ langkah): petugas baru mengisi dari HP, hasilnya dikembalikan, diperbaiki, dan disetujui; tombol dicabut; akses ditinjau, dialihkan ke peninjau lain, sampai periodenya ditutup; seorang petugas keluar dan pekerjaannya diteruskan orang lain; dan setiap halaman dilihat di tiga lebar layar, terang dan gelap.

### Pemeriksaan independen (2026-12-25)

Dikerjakan oleh peninjau yang tidak ikut menulis kodenya, terhadap service checklist dan service domain uji yang menyala. Yang bertahan: batas data di semua jalur (daftar, filter, urutan, `fields`, jumlah, file, riwayat), permintaan dari situs lain, 36.460 perubahan bersamaan tanpa data ganda maupun error, dan waktu jawab yang sama untuk login yang ada dan yang tidak.

| Temuan | Tingkat | Sekarang |
|---|---|---|
| Orang yang hanya boleh membuat kata sandi sementara bisa menjadi administrator lewat akun orang lain | Tinggi | Ditolak untuk siapa pun yang haknya di fitur akses lebih banyak atau menjangkau lebih jauh (403 `rights`); juga untuk nama login |
| Foto kecil dengan ribuan lapisan menyita service selama satu menit | Tinggi | Foto dengan lebih dari 100 lapisan ditolak |
| Pekerjaan yang dikembalikan setelah batas akhir tidak bisa diperbaiki | Tinggi | Batas akhir hanya untuk kiriman pertama |
| Bisa tersisa tanpa administrator bila aksesnya punya tanggal berakhir | Sedang | Yang dihitung hanya akses tanpa tanggal berakhir |
| Role `own` mengabaikan lokasi pemberiannya | Sedang | Hanya record milik sendiri di lokasi dan bidang pemberiannya |
| Sesi lama hidup lagi setelah akun diaktifkan kembali | Sedang | Menonaktifkan akun menghapus sesinya |
| Tiga daftar tautan di checklist tidak dibatasi | Sedang | Diberi `visible`; generator memperingatkan bila ada yang serupa |
| Definisi service, termasuk nama login contoh, terbaca tanpa login | Sedang | Tidak disajikan lagi |
| Tombol yang baru dicabut menyala lagi dari layar yang sudah lama terbuka | Sedang | Yang dikirim hanya tombol yang berubah |
| Pekerjaan bisa diberikan ke orang tanpa hak mengerjakannya; akses bisa dibuat tanpa menyebut lokasi atau alasannya | Sedang | Ditolak saat disimpan, dengan alasannya di isian itu |
| Orang dengan jangkauan terbatas bisa memindahkan lokasi ke dalam jangkauannya | Sedang | Ditolak (403 `own-access`) |
| Nama resource tertentu menghasilkan kode yang tidak bisa dikompilasi; `visible.kind` tanpa `place` menyembunyikan semuanya | Rendah | Diperbaiki, atau ditolak generator dengan pesan yang jelas |
| File milik record yang dihapus tidak dibersihkan; login yang tidak dikenal ikut tercatat di log | Rendah | Diperbaiki |

## Yang masih terbuka

- **CTK resmi** perlu Docker. Payload-nya merujuk record yang tidak ada, jadi jalankan service dengan `MISSING_REFERENCES=omit`.
- **`version` di dalam referensi** (misalnya `category[].version`) tetap diatur server dan selalu mulai dari `1.0`, sama dengan generator NestJS. Nilai yang dikirim klien tidak disimpan.
- **Atribut di luar skema** dan `href` milik entri di dalam record tidak disimpan seperti yang dikirim (lihat G30).
- **Form portal** belum menawarkan `version`, walau service sekarang menerimanya.
- **Aturan BRD aplikasi checklist yang belum ada:**
  - "Lantai atau area, bukan keduanya" belum diperiksa. Bila keduanya diisi, areanya harus di lantai itu.
  - Checklist yang sudah dikirim tetap menunggu bila pemeriksa terakhir di lokasinya dinonaktifkan atau dipindah. Tidak ada peringatan saat itu terjadi (FR-USER-002, E2); yang dicegah baru perencanaan yang berikutnya.
  - Menonaktifkan pengguna belum menyebut berapa checklist yang akan dilepas (BRD 20.5, FR-USER-002 langkah 2), dan peninjau yang keluar tidak diganti sendiri: periodenya menunggu "Ganti peninjau".
  - Isian terakhir checklist yang ditutup atau dibatalkan hanya terlihat oleh petugasnya, belum oleh supervisor (BRD 14.7).
- **Kenyamanan aplikasi checklist**, dari uji sebagai tiga peran, yang paling terasa lebih dulu:
  - Setelah membuat pengguna, tidak ada petunjuk bahwa role dan kata sandinya masih harus dibuat. "Buat kata sandi sementara", "Tetapkan petugas", dan "Buat versi baru" ada di balik tombol "…".
  - Checklist hanya bisa dicari menurut nomor; mencari "toilet" tidak menemukan apa pun.
  - Di putaran kedua, supervisor tidak melihat lagi apa yang ia minta di putaran pertama.
  - Peninjau kedua tidak diberi tahu bahwa ada tinjauan yang menunggunya.
- **Batasan bidang:** mengganti bidang sebuah jenis pekerjaan bisa memasukkan pekerjaan ke dalam batasan bidang milik orang yang menggantinya. Untuk lokasi, hal yang sama sudah ditolak.
- **Belum diuji:** RabbitMQ sungguhan, SSO sungguhan, kedua Dockerfile, manifest Kubernetes, dan pipeline di GitHub.

## Yang sudah baik

Query selalu berparameter, verifikasi JWT (issuer, audience, algoritma, kedaluwarsa), perbandingan kunci tanpa kebocoran waktu, batas ukuran body dan filter, pesan 500 tanpa detail internal, penjagaan alamat notifikasi saat koneksi dibuka, dan pembatalan permintaan lama di FE.
