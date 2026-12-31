# Tahap 3: mesin alur (orchestrator)

Status: **rencana, belum ada kode**. Ditulis 2026-12-26, dan mengikuti keputusan hasil pencocokan kelima plan (`00-rencana-induk.md` bagian 3, 8, dan 9). Kontrak milik tahap ini: `kontrak/flow.schema.json`, `kontrak/flow.example.yaml`, `kontrak/flow-api.md`.

## 1. Ringkasan untuk pemilik

- Mesin alur menjalankan sebuah proses dari awal sampai akhir: menerima kabar, menyuruh bagian lain bekerja, menunggu orang atau waktu, dan mengembalikan yang sudah dikerjakan bila di tengah jalan ada yang gagal.
- Yang dijaga paling ketat: tidak ada pekerjaan yang hilang dan tidak ada yang terjadi dua kali, juga bila komputer mati di tengah pekerjaan. Cara kerjanya sudah diuji dengan model yang menelusuri semua urutan kejadian. Model itu menemukan lubang di rancangan awal, dan lubangnya sudah ditutup.
- Bila mesin tidak yakin, ia berhenti dan bertanya kepada orang. Ia tidak menebak, terutama soal uang.
- Proses yang sedang berjalan tetap memakai aturan saat ia dimulai. Alur yang diubah di layar tidak pernah ditimpa.
- Hampir semuanya bisa dicoba di komputer ini, juga bentuk beberapa service, selama databasenya satu. RabbitMQ baru perlu dipasang untuk database yang terpisah.
- Tiga hal perlu Anda putuskan, di bagian 10.

## 2. Keadaan sekarang

`T/` = `generators/be-go/templates/files/`.

| # | Yang ada | Bukti | Akibatnya untuk mesin |
|---|---|---|---|
| 1 | Event disimpan bersama perubahannya, dikirim urut per record, minimal sekali | `T/platform/outbox/outbox.go.static:69`, `:198` | Penerima harus mengabaikan yang ganda |
| 2 | Pengirimannya lewat satu antarmuka, `Publisher`. Tanpa broker isinya `Noop`, yang membuang semuanya | `T/platform/broker/broker.go.static:57`, `:82`; `T/service/app.go.tmpl:281` | Penyampaian langsung cukup dengan satu `Publisher` lain |
| 3 | Penerima RabbitMQ berhenti saat sambungan putus, dan goroutine yang mengembalikan kesalahan mematikan seluruh service | `T/platform/broker/rabbitmq/consumer.go.static:18`, `:128`; `app.go.tmpl:343` | Perlu pembungkus yang menyambung ulang |
| 4 | Penerima yang gagal diulang beberapa kali, lalu pesannya dipindah ke `.dlq`, yang tidak dibaca siapa pun | `rabbitmq/consumer.go.static:142-171` | Database mati sebentar = semua pesan pindah ke sana. Penerima mesin harus menunggu, bukan gagal |
| 5 | Pesan ke exchange yang belum punya antrean dibuang RabbitMQ | `T/platform/broker/rabbitmq/rabbitmq.go.static:11-13` | Antrean orchestrator harus sudah ada sebelum component lain mengirim |
| 6 | `Idempotency-Key` dicatat di transaksi yang sama dengan akibatnya; kiriman kedua menunggu yang pertama; isi berbeda ditolak | `T/platform/idempotency/idempotency.go.static:43-60` | Mengulang aman, selama isinya sama persis |
| 7 | Penolakan membatalkan transaksinya, jadi **kunci yang ditolak tidak diingat** | `T/resource/service.go.tmpl:289-318`, `:354` | Lubang di 3.3, ditutup jurnal tahap 2 |
| 8 | Kunci berlaku per pemanggil dan dihapus setelah 24 jam. Di jurnal tahap 2 kunci aksi tidak pernah dihapus | `idempotency.go.static:73`; `T/platform/outbox/maintain.go.static:42`, `:78` | Batas waktu hanya untuk sistem luar; nama pemanggil tidak boleh berganti |
| 9 | Aksi memeriksa kunci sebelum memeriksa status | `T/resource/actions.go.tmpl:136-152` | Aman diulang walau statusnya sudah berpindah |
| 10 | Permintaan dibatalkan dan dikembalikan setelah 15 detik; terlalu banyak dijawab 429; service sibuk dijawab 503; penolakan menyebut `problem` | `T/platform/config/config.go.tmpl:132`; `T/platform/httpsec/httpsec.go.static:159`, `:264`; `T/platform/apperr/apperr.go.tmpl:53`, `:171` | Gangguan bisa dibedakan dari penolakan |
| 11 | `X-Correlation-ID` diteruskan ke event | `T/platform/observability/observability.go.static:70`; `service.go.tmpl:1161-1172` | Nomor proses ikut ke semua akibatnya |
| 12 | Event tidak menyebut siapa pelakunya | `T/platform/tmf/tmf.go.static:40`; `service.go.tmpl:1166` | "Pengaju tidak menyetujui sendiri" butuh tambahan dari tahap 2 |
| 13 | Dengan login kata sandi, sistem tidak bisa masuk | `T/platform/account/session.go.static:62`; `T/platform/auth/auth.go.static:100` | Identitas sistem dari tahap 4 (C2) |
| 14 | Transaksi yang menganggur 30 detik diputus database | `T/platform/database/database.go.static:38` | Tidak ada panggilan ke component di dalam transaksi |
| 15 | Semua isi `platform/` disalin ke setiap service, kecuali foldernya terdaftar | `generators/be-go/internal/plan/plan.go:62`, `:126-134` | Tanpa pendaftaran, D10 dilanggar |
| 16 | Aturan form diuji sama di Go dan browser dengan satu file contoh | `generators/shared/forms/vectors.json`; `plan_test.go:128`; `generators/fe-neudela/tools/neudela-forms-check.mjs` | Pola yang sama untuk syarat alur |

`documents/tmf701/4.1.0` berisi dua versi: beta 4.1.0 (`processFlow`, `taskFlow`) dan 5.0.0 (`process`, `task`). Keduanya hanya mencatat keadaan proses; tidak ada tempat untuk syarat, isian, atau pembatalan.

## 3. Rancangan

### 3.1 Bentuk

Orchestrator adalah component `builtin: orchestrator`, dengan id `flow`. Isinya empat bagian:

| Bagian | Tugas | Letak |
|---|---|---|
| Aturan (murni) | Membaca alur, menilai syarat, mengisi isian, memeriksa, menentukan langkah berikutnya, uji coba. Tanpa database, jam, atau jaringan | `generators/be-go/internal/flow/`, dan penilai syarat di `internal/when/`; disalin sama persis ke `T/platform/flow/rules/` dan `T/platform/when/` |
| Pekerja | Mengambil yang jatuh tempo, memanggil aksi, mencatat hasil | `T/platform/flow/` |
| Penerima | Memasukkan event, langsung atau dari RabbitMQ | `T/platform/flow/` |
| API | `kontrak/flow-api.md` | `T/platform/flow/` |

Semua waktu memakai jam database. Beberapa salinan proses boleh berjalan bersama; tidak ada pemimpin.

| Tabel | Isi | Yang dijaga database |
|---|---|---|
| `flow` | Alur, versi yang berlaku, dijeda atau tidak, draf, tampilan di kanvas | |
| `flow_version` | Isi alur per versi, asal (`yaml` atau `canvas`), sidik isi. Tidak pernah diubah | `(flow, number)` |
| `flow_interest` | Event yang disebut versi yang berlaku atau yang masih dipakai proses | |
| `flow_event` | Event yang diterima dan sudah diapakan | `eventId` satu kali |
| `flow_run` | Proses: versi, kunci, record yang dimaksud, data awal, leluhur | Satu proses hidup per `(flow, key)`: unique index `WHERE ended_at IS NULL` |
| `flow_step` | Kunjungan ke sebuah langkah, juga langkah pembatalan: giliran, jatuh tempo, isi permintaan, kunci, hasil | `(run, step, place, visit, kind)` |
| `flow_task`, `flow_absence` | Persetujuan; pengganti saat berhalangan | |
| `flow_log` | Riwayat, hanya ditambah | |

### 3.2 Format alur

Lengkapnya di kontrak. Sebelas jenis langkah: `action`, `find`, `decision`, `approval`, `wait`, `waitEvent`, `parallel`, `each`, `flow`, `undo`, `end`. Yang berubah dari v0:

| v0 | v1 | Alasan |
|---|---|---|
| `for: start`, `reason: Stok tidak cukup` | `for: { from: start }`; tulisan biasa selalu apa adanya | Pada v0 jalur tidak bisa dibedakan dari tulisan |
| `value:` di syarat | `field:` | `value` dipakai untuk nilai |
| `outcomes: { approved: … }` | daftar `{ id, title, note, next }` | Urutan tombol, dan alasan yang wajib |
| tidak ada | `stop` | Pesanan dibatalkan di tengah proses (kejadian 3) |
| tidak ada | `find` | Membaca ulang record setelah menunggu berhari-hari |
| tidak ada | `defaults`, `owner`, `start.next`, tujuan `undo` dan `attention` | Sikap bawaan, dan siapa yang diberi tahu |

Cabang dan baris harus bertemu lagi di `join`. Jalan keluar dari dalamnya hanya ke `undo` atau `attention`. Dengan begitu tidak ada cabang yang tertinggal, dan pembatalan selalu tahu apa yang sudah terjadi.

**Syarat terstruktur, bukan CEL.** Syarat ditulis `{ field, pembanding, nilai }`.

- Admin bisnis memilih dari daftar; tidak ada bahasa yang harus dipelajari, dan jenis datanya bisa diperiksa sebelum terbit.
- CEL punya pustaka resmi di Go, tetapi di browser hanya pustaka pihak lain. Salah satunya menulis sendiri bahwa jenis dan pesan kesalahannya tidak sepenuhnya sama dengan versi Go ([cel-js](https://www.npmjs.com/package/cel-js)); [yang lain](https://github.com/hudlow/cel-es) masih beta.
- Aksi milik component (tahap 2) memakai penilai yang sama, jadi syarat berarti sama di seluruh aplikasi.
- Dicoba: dua purwarupa (Go dan JavaScript) memberi hasil yang sama pada 75 contoh dan 300.000 syarat acak. Perbandingan acak itu juga menemukan aturan yang tadinya terlewat: hasil penjumlahan tetap angka, dan `24:00` bukan jam.

Hasil syarat ada tiga: ya, tidak, dan **tidak bisa dinilai** (misalnya mata uangnya berbeda). Yang ketiga menghentikan proses dan memanggil orang. Tanpa itu, pesanan yang nilainya salah bentuk akan lewat tanpa persetujuan.

### 3.3 Satu aksi, dari awal sampai akhir

Setiap perubahan pada sebuah proses mengunci baris `flow_run`-nya lebih dulu, jadi dua hal tidak pernah mengubah proses yang sama bersamaan.

| | Yang dilakukan | Transaksi |
|---|---|---|
| A1 | **Ambil.** `UPDATE flow_step SET turn = turn + 1, due_at = now() + 60 detik WHERE id IN (SELECT … WHERE ended_at IS NULL AND due_at <= now() ORDER BY due_at LIMIT n FOR UPDATE SKIP LOCKED) RETURNING *`. Pola yang sama dengan outbox | Tx1, singkat |
| A2 | **Simpan permintaan.** Kunci proses; bila `turn` sudah berubah, berhenti. Bila isi permintaan belum ada, susun lewat `platform/capability` (tahap 2) dan simpan alamat, isi (teks persis, bukan `jsonb`), dan kuncinya; kredensial tidak ikut disimpan. Perpanjang `due_at` 60 detik lagi. Status `sent` | Tx2 |
| A3 | **Panggil** lewat `peer` (tahap 1) sebagai `flow` (3.7), paling lama 20 detik, dengan `Idempotency-Key: flow-<id baris langkah>-<putaran>` dan `X-Correlation-ID: <id proses>`. Tidak dikirim bila sisa sewanya kurang dari 25 detik | tidak ada |
| A4 | **Catat.** Kunci proses; bila `turn` sudah berubah, buang hasilnya. Simpan hasil, lalu jalankan aturan sampai langkah berikutnya yang harus menunggu atau memanggil, dan buat barisnya | Tx3, tetap jalan walau service sedang berhenti |

Syarat, cabang, dan akhir tidak memanggil apa pun, jadi selesai di Tx3 langkah sebelumnya. Hasil sebuah langkah dan langkah penerusnya selalu tersimpan bersama: itulah sebabnya tidak ada langkah yang hilang.

**Mati di setiap titik**

| Mati | Yang tersimpan | Yang terjadi kemudian |
|---|---|---|
| sebelum Tx1 selesai | tidak ada | Diambil pekerja lain |
| antara Tx1 dan Tx2 | giliran naik | Setelah 60 detik diambil lagi; belum ada yang dikirim |
| antara Tx2 dan pengiriman | isi dan kunci | Dikirim dengan isi dan kunci yang sama |
| setelah terkirim, sebelum component selesai | sama | Transaksi component batal atau selesai; kiriman ulang menunggu atau mendapat jawaban pertama |
| setelah component selesai, sebelum Tx3 | sama | Kiriman ulang dijawab dengan jawaban pertama; tidak terjadi dua kali |
| di tengah Tx3 | sama | Tx3 batal seluruhnya; seperti baris di atas |
| setelah Tx3 | hasil dan langkah berikutnya | Dilanjutkan dari langkah berikutnya |

**Pembuktiannya.** Tiga model kecil menelusuri semua urutan kejadian. Yang pertama untuk satu panggilan: dua pekerja, empat percobaan, dua kematian, permintaan dan jawaban yang hilang atau terlambat, stok yang berubah di tengah. Setiap pengaman dilepas satu per satu, dan setiap kali model menemukan urutan yang merusak:

| Pengaman | Yang terjadi tanpanya |
|---|---|
| Kunci tetap di setiap percobaan | Aksi terjadi dua kali |
| Isi disimpan sebelum dikirim | Isi berubah, kunci sama: component menolak |
| Hasil hanya dicatat giliran terakhir (`turn`) | Dicatat ditolak, padahal terjadi |
| Menyimpan permintaan memperpanjang sewa | sama; lubang ini ada di rancangan awal |
| Sewa (60) lebih panjang dari umur permintaan (20) | sama |
| Component membatalkan permintaan yang pengirimnya sudah pergi | sama |

Dengan keenamnya: 21.302 keadaan, tidak ada pelanggaran, dan akhir selalu bisa dicapai.

**Syaratnya, dengan jujur.** Tiga pengaman terakhir bergantung pada waktu: component tidak boleh menjalankan permintaan yang lebih tua dari 60 detik. Tanpa itu, kiriman pertama bisa tertahan, kiriman kedua dengan kunci yang sama ditolak dan dicatat, lalu kiriman pertama ternyata berhasil. Karena itu tahap 2 mengingat penolakan bersama kuncinya ("**satu kunci, satu jawaban**", `02-daftar-kemampuan.md` 3.4). Dengan itu model yang sama aman di 42.006 keadaan tanpa pengaman waktu apa pun, dan itulah yang berlaku untuk semua component sendiri. Batas waktu tetap dipakai untuk sistem luar.

### 3.4 Pengulangan

| Jawaban | Arti | Tindakan |
|---|---|---|
| 2xx | berhasil | lanjut |
| 4xx yang ada di `refusals` | penolakan yang dikenal | ke `refused` di langkahnya; tanpa itu ke `defaults.refused` (bawaan: batalkan, D8) |
| 4xx lain | alur atau datanya salah | `attention: refused`, tidak dibatalkan sendiri |
| 401, 403 | identitas atau izin orchestrator | 401 diulang 10 menit, 403 tidak; lalu `attention: not-allowed` |
| 429, 503 (juga `component-down`) | belum terjadi: terlalu cepat, sibuk, atau pemilik rujukannya mati | diulang setelah `Retry-After`, atau setelah jedanya bila itu lebih lama |
| 408, 5xx lain, putus, habis waktu (`peer.ErrUnanswered`) | **tidak diketahui**: mungkin sudah terjadi | diulang dengan kunci dan isi yang sama, ditandai `unsure` |
| tidak tersambung (`peer.ErrAway`) | pasti belum terkirim | diulang |

- Jeda 2 detik, menjadi dua kali lipat sampai 5 menit, digeser acak 20%.
- `retry.for` bawaan 1 jam. Paling lama 30 hari bila kuncinya disimpan selamanya (`keptFor: forever`, semua aksi component sendiri). Selain itu `keptFor` dikurangi 4 jam, jadi 20 jam untuk kunci 24 jam (F8).
- Panggilan pertama yang berhasil ke sebuah component membangunkan semua langkah lain yang menunggu component itu. Jadi component yang mati 10 menit tidak membuat orang menunggu jeda terpanjang.
- Sesudah batasnya: `attention: no-answer`. Bila orang menekan "ulangi", kunci lama dipakai lagi selama masih dikenal. Bila tidak, dan hasilnya `unsure`, orang harus memastikan dulu di sistem itu.
- Aksi `idempotent: false` (hanya mungkin pada sistem luar) tidak pernah dikirim dua kali: begitu hasilnya tidak diketahui, langsung `attention`. Untuk aksi ini 503 juga berarti tidak diketahui, karena perantara di jalan bisa menjawabnya sesudah permintaannya diteruskan.
- Sesudah ditolak, percobaan berikutnya oleh orang memakai kunci dengan putaran baru.

### 3.5 Pembatalan

Urutannya, di dalam kunci proses:

1. Proses menjadi `undoing`. Langkah yang menunggu, tugas persetujuan, dan langkah yang belum pernah dikirim ditutup.
2. Panggilan yang **sudah dikirim ditunggu sampai jelas hasilnya**. Yang ternyata berhasil ikut dibatalkan.
3. Langkah yang selesai dibatalkan satu per satu, dari yang terakhir selesai. Untuk cabang yang berjalan bersamaan urutan ini juga benar: langkah yang bergantung pada langkah lain pasti selesai belakangan.
4. Setiap pembatalan adalah langkah biasa dengan kunci, percobaan, dan catatannya sendiri. Isinya diambil dari `undo` di daftar kemampuan dan dihitung saat langkah aslinya selesai.

Model kedua (A, lalu B1 dan B2 bersamaan, dibatalkan kapan saja) menunjukkan dua kerusakan bila aturan 2 atau 3 dilepas: akibat yang tertinggal, dan A dibatalkan selagi B masih berlaku.

| Keadaan | Yang terjadi |
|---|---|
| Aksi tidak punya kebalikan (`undo.never`) | Sebelum terbit penyusun memilih: `undo: none` (dibiarkan, disebut di hasil akhir) atau diserahkan ke orang. Tanpa pilihan, tidak bisa terbit (`undo-open`) |
| Diserahkan ke orang | Muncul sebagai tugas dengan petunjuknya; pembatalan berikutnya menunggu |
| Recordnya sudah diubah lagi (`changed-since`), misalnya pesanan yang dibatalkan pelanggan | Pembatalan ditolak component. Diperingatkan sebelum terbit (`undo-blocked`). Cara yang benar ada di contoh pertama: `undo: none` pada langkah itu, lalu satu aksi penutup sesudah `undo` |
| Pembatalan ditolak, atau tidak dijawab 20 jam | `attention: undo-failed`. Yang di belakangnya menunggu, karena bisa bergantung padanya. Orang mengulang, atau melewati dengan alasan |
| Langkah yang hasilnya `unsure` | Tidak pernah dibatalkan otomatis |
| Alur lain (`flow`) | Proses anaknya dibatalkan dengan cara yang sama, lalu memberi kabar lewat event |

### 3.6 Kejadian

**Masuk.** Satu tempat untuk semua sumber: satu transaksi yang mencatat `eventId` di `flow_event`, hanya bila ada di `flow_interest`.

- **Langsung** (`broker: none`): `flow.Direct`, sebuah `Publisher` pengganti `Noop` yang menulis ke `flow_event`. **Dipasang di semua proses aplikasi**, juga yang tidak memuat orchestrator (`01-yaml-aplikasi.md` 4.1). Outbox-nya satu per database, dan proses mana pun bisa mengirim sebuah event lalu menandainya terkirim; dengan `Noop` di proses itu, alur tidak pernah menerimanya. Bila tabel alur belum ada, event menunggu di outbox.
- **RabbitMQ:** satu penerima per exchange, antrean `<solution>.flow.<exchange>`, dipakai bersama semua salinan. Pembungkusnya membuat sambungan baru setiap kali putus (1 sampai 30 detik) dan tidak pernah mengembalikan kesalahan. `consumer.go.static` tidak diubah, jadi D10 terjaga. Pesan baru dianggap diterima setelah transaksinya selesai. Perintah `flows queues` menyiapkan antrean sebelum component lain mengirim (fakta 5).
- Database orchestrator mati: pesan ditahan dan dicoba terus, tidak dipindah ke `.dlq`. Batas 30 menit dari RabbitMQ sejak versi 4.3 hanya untuk antrean jenis quorum ([dokumentasi](https://www.rabbitmq.com/docs/consumers)); antrean ini jenis klasik.
- Pesan yang tidak bisa dibaca disimpan sebagai teks dengan status gagal.

**Diproses** per event dalam satu transaksi: memulai proses, membangunkan langkah yang menunggu, atau menghentikan proses lewat `stop`. Yang gagal diulang 10 kali, lalu tampil di `GET /event?status=failed` dan metrik. Event lain tidak ikut tertahan.

**Tiga aturan supaya tidak ada yang terlewat** (model ketiga, 3.100 keadaan; masing-masing dibuktikan perlu):

1. `eventId` dicatat satu kali.
2. Yang membangunkan langkah mengunci prosesnya, lalu membaca langkah itu lagi.
3. Setiap langkah yang mulai menunggu **dilihat sekali lagi setelah tersimpan**, dan mencari event yang sudah datang sejak proses dimulai (atau sejak langkah di `since`). Tanpa ini, event yang datang tepat saat langkah dibuat akan terlewat selamanya.

**Tidak berurutan.** `stop` diperiksa saat proses dibuat dan sekali lagi sesudahnya. Pembatalan yang datang lebih dulu daripada kejadian "dibuat" membuat prosesnya langsung berakhir. Event dengan waktu lebih awal 5 detik masih dihitung, untuk jam server yang sedikit berbeda.

**Tidak memicu diri sendiri.** Event membawa nomor proses penyebabnya, jadi setiap proses tahu leluhurnya. Alur yang sama untuk kunci yang sama tidak dimulai lagi oleh akibatnya sendiri, dan rantai paling panjang delapan proses. `stop` juga mengabaikan akibat dari prosesnya sendiri. Penyusun diperingatkan sebelumnya (`starts-itself`, dari `emits`).

### 3.7 Satu service, beberapa service

| Bentuk | Event | Aksi |
|---|---|---|
| Satu service | langsung | `peer` langsung ke router proses itu |
| Beberapa service, satu database | langsung, atau RabbitMQ bila dipilih | `peer` lewat HTTP |
| Beberapa service, database terpisah | RabbitMQ | `peer` lewat HTTP |

- `peer` memasuki router dari pintu yang sama dengan permintaan dari luar. Pemeriksaan isi, izin, batas laju, kunci pengulangan, dan `X-Correlation-ID` tetap berlaku.
- **Identitas** (C2, paket `platform/entry` dari 4.T5). Mesin menaruh `entry.Inside` di context setiap panggilan ke component sendiri. Untuk component di proses yang sama, itu cukup. Ke proses lain, permintaannya juga ditandatangani `entry.Sign`, lewat `Proof` di `peer` (1.T4). Jadi mesin tidak perlu tahu letak component itu. Izinnya hanya aksi dan pencarian di daftar kemampuan.
- **Nama pemanggilnya selalu `flow`**, di kedua bentuk, karena kunci di jurnal tahap 2 disimpan per pemanggil. Component boleh dipindah ke proses lain selagi ada proses berjalan: kunci lama tetap dikenal. Semua aksi dikirim pekerja, tidak pernah oleh permintaan orang yang menekan "ulangi" atau "setujui", jadi namanya tidak bisa bergeser.
- Token dibuat baru di setiap percobaan (umurnya 60 detik). Ia **tidak pernah** dikirim ke sistem luar, yang memakai rahasianya sendiri (`server.secretEnv`).
- Pekerja tidak memegang transaksi saat memanggil, jadi tidak ada saling menunggu.
- Database yang sama **tidak** dimanfaatkan untuk menggabungkan akibat dan catatannya dalam satu transaksi (D8). Bila digabung, bentuk satu service dan beberapa service akan berperilaku berbeda saat gagal.

### 3.8 Persetujuan

| Hal | Aturan |
|---|---|
| Siapa | `who`: peran, orang, atau salah satu dari beberapa. Dinilai saat memutuskan, bukan saat tugas dibuat, jadi peran yang dicabut langsung berlaku |
| Pengaju | Bawaannya `except: [start.by]`. Untuk persetujuan bertingkat tambahkan `steps.<langkah>.by`. Bila pengaju tidak diketahui, pemeriksaan memperingatkan (`submitter-unknown`) |
| Berhalangan | Orangnya sendiri menunjuk pengganti untuk paling lama 60 hari. Pengganti dicatat "Budi untuk Sari", tidak bisa menunjuk pengganti lagi, dan tetap terkena `except` |
| Batas waktu dan pengingat | Memakai `due_at` yang sama dengan semua langkah. Eskalasi = `overdue.next` ke persetujuan lain |
| Dua orang bersamaan | Keduanya mengunci proses; yang kedua mendapat 409 `decided` beserta siapa dan apa keputusannya. Sama halnya antara keputusan dan batas waktu |
| Tidak ada yang bisa | `attention: nobody`, dari `GET /access/person?role=` (4.T6) sesudah `except`. Jadi satu-satunya manajer yang mengajukan sendiri juga ketahuan. Bila tidak bisa ditanyakan, tugasnya tetap dibuat |
| Akibat tiap jawaban | `then` di `GET /task/{id}`: aturan uji coba (3.10) dijalankan dari keadaan proses saat itu. Penyetuju tahu akibatnya tanpa hak melihat prosesnya |
| Record berubah sesudah diminta | `aboutChangedAt`, dari event `changed` dan `stateChanged` record itu. Akibat proses ini sendiri dan proses anaknya tidak dihitung |

### 3.9 Versi, YAML, dan kanvas

Satu draf per alur, dengan `If-Match`. Menerbitkan membuat versi baru yang tidak bisa diubah. Proses menyimpan nomor versinya dan tidak pernah dipindah ke versi lain.

Setiap file alur di YAML diberi nomor urut di manifest saat isinya berubah, seperti migrasi. Nomor itu ikut ke service, sehingga salinan lama yang menyala belakangan tidak mengembalikan isi lama.

| Saat service menyala | Yang dilakukan |
|---|---|
| Alur belum ada | versi 1, langsung berlaku |
| Isi YAML sama dengan yang sudah diketahui | tidak ada |
| YAML baru, versi yang berlaku berasal dari YAML | menjadi versi baru dan berlaku |
| YAML baru, versi yang berlaku berasal dari kanvas | disimpan dan ditawarkan (`offered`); tidak pernah menimpa (D9) |
| YAML punya kesalahan | tidak diterbitkan, dicatat di log dan di `GET /flow`; service tetap menyala |
| File YAML-nya dihapus | alurnya dijeda, tidak hilang |

- **Kembali ke git:** `GET /flow/{id}/version/{n}/export` atau perintah `flows export <folder>` menulis YAML dengan urutan kunci tetap. Bila file itu disimpan di `specs/`, sidiknya sama dengan versi yang berlaku dan alurnya kembali mengikuti YAML.
- **Alur dijeda:** kejadian yang masuk tetap menjadi proses, dengan status `held`. Tidak ada yang hilang.
- **Aksi yang hilang setelah generate ulang:** `capabilities diff --used` (tahap 2) menghentikannya lebih dulu, dengan daftar dari `GET /catalog/used`. Bila tetap terjadi, alurnya ditandai `broken`, dan proses yang sampai ke sana berhenti dengan `attention: gone`.

### 3.10 Pemeriksaan dan uji coba

**Pemeriksaan** berjalan dengan kode yang sama saat generate, di `POST /draft/check`, dan saat service menyala. Kodenya di `flow-api.md` bagian 6. Purwarupanya menemukan sepuluh kerusakan yang sengaja dibuat pada contoh: langkah hilang, belum disambung, tidak tercapai, berputar tanpa akhir, tidak pernah selesai, melompat keluar cabang, dan seterusnya.

- Putaran boleh bila di dalamnya ada yang ditunggu: orang, waktu, atau kejadian. Caranya: buang semua langkah yang menunggu; bila masih ada putaran, itu kesalahan.
- Hasil sebuah langkah hanya boleh dipakai bila langkah itu **pasti** sudah selesai di setiap jalan menuju ke sana.

**Uji coba** menjalankan aturan yang sama di memori. Tidak ada tulisan ke database dan tidak ada panggilan ke component: hasil aksi diambil dari `example` di daftar kemampuan, atau dari jawaban yang dipilih pengguna ("anggap stok tidak cukup"). Contoh awal dibaca kanvas dengan hak penggunanya sendiri, lalu dikirim.

### 3.11 Keamanan dan batas

- **Izin dipisah:** menyunting (`flow:flow:update`), menerbitkan (`flow:flow:publish`), melihat proses (`flow:run:read`), dan menanganinya (`flow:run:handle`).
- **Menerbitkan berarti memberi perintah atas nama sistem.** Karena itu penerbit harus punya izin untuk setiap aksi di dalam alur (403 `rights`). Lihat pertanyaan 1.
- **Siapa melihat proses.** Lengkap: `flow:run:read`. Yang boleh membuka recordnya mendapat ringkasan: hanya tulisan penyusun alur, status, dan waktu, menurut daftar tetap di `flow-api.md` bagian 4. Hak baca itu ditanyakan ke pemilik recordnya atas nama pemanggil, bukan atas nama `flow`. Menghitungnya dari nama izin tidak aman: component dengan batas data hanya membuka record di lokasi orang itu, dan batas itu tidak diketahui orchestrator.
- **Memulai proses** juga hanya untuk record dan referensi yang boleh dibaca pemanggil. Mesin bekerja dengan hak sistem; tanpa ini, izin memulai menjadi jalan memutar ke record orang lain.
- **Data pribadi.** Proses hanya menyimpan isian yang dipakai alurnya, bukan seluruh record. Riwayat berisi kode dan nama langkah, tidak isian. Penyetuju hanya melihat yang ditulis di `show`. Isi proses dikosongkan 90 hari setelah selesai; barisnya dihapus setelah satu tahun. Isi event dihapus setelah 30 hari.

| Batas per alur | Per proses | Per service |
|---|---|---|
| 100 langkah, 256 KB, 10 cabang | 1.000 kunjungan langkah, 20 kunjungan ke langkah yang sama | 10.000 proses hidup; selebihnya `held` |
| `wait` paling lama 365 hari | 200 baris per `each`, 10 sekaligus | 4 pekerja, 30 panggilan per detik per component (batas service 50, `config.go.tmpl:173`) |
| 8 proses yang saling memulai | 256 KB data awal, 64 KB per hasil pencarian | |

- **Metrik:** `flow_runs{flow,status}`, `flow_steps_total{type,result}`, `flow_calls_total{component,result}`, `flow_call_seconds{component}`, `flow_answers_late_total{component}`, `flow_due_lag_seconds`, `flow_events_failed`, `flow_source_connected{exchange}`. Yang pantas diberi alarm: `flow_due_lag_seconds` di atas 60, `flow_events_failed` di atas 0, dan jumlah proses `attention`.

### 3.12 TMF701

Tidak disediakan di versi pertama. API sendiri tetap diperlukan, karena TMF701 tidak punya tempat untuk syarat, isian, dan pembatalan. Bila kelak pihak luar perlu memantau dengan standar, cukup lapisan baca di atas tabel yang sama: `flow` → `processSpecification`, `flow_run` → `process`, `flow_step` → `task`. Statusnya: `running`, `waiting`, `undoing` → `active`; `held` → `planned`; `attention` → `failed`; `completed` → `completed`; `undone` → `withdrawn`; `cancelled` → `terminated`. Memakai 5.0.0, bukan beta 4.1.0.

### 3.13 Dibanding Temporal dan Camunda

| | Mesin ini | Temporal | Camunda 8 |
|---|---|---|---|
| Penyusun alur | admin bisnis, di kanvas aplikasi ini | programmer, dalam kode | analis, BPMN |
| Yang dijalankan | tidak ada tambahan | satu server, PostgreSQL, dan layar pemantau ([kecil](https://docs.temporal.io/self-hosted-guide/small-deployment)) | minimal tiga broker untuk produksi ([acuan](https://docs.camunda.io/docs/self-managed/deployment/manual/rdbms/rdbms-production-architecture/)) |
| Lisensi | milik sendiri | terbuka | produksi perlu lisensi Enterprise ([lisensi](https://docs.camunda.io/docs/reference/licenses/)) |
| Batas | bagian 3.11 | 51.200 kejadian per proses ([batas](https://docs.temporal.io/workflow-execution/limits)) | |

**Saatnya pindah** bila salah satu benar: alurnya ditulis programmer, bukan admin; BPMN diwajibkan mitra atau regulator; harus berjalan di beberapa pusat data; atau `flow_due_lag_seconds` tetap naik walau pekerjanya sudah ditambah.

**Yang membuatnya tetap mungkin:** alur adalah data, bukan kode; semua akibat lewat API component dengan kunci; dan bagian aturan tidak tahu tentang database. Temporal bisa menjalankan `flow/v1` dengan satu penerjemah, tanpa mengubah component.

### 3.14 Pilihan yang ditolak

| Pilihan | Alasan |
|---|---|
| Memegang kunci database selama memanggil component | Diputus setelah 30 detik (fakta 14), dan menahan koneksi |
| Satu pemimpin di antara salinan service | Menambah pemilihan pemimpin; `SKIP LOCKED` sudah cukup dan sudah dipakai outbox |
| Menyimpan daftar kejadian lalu mengulangnya dari awal (cara Temporal) | Setiap perubahan mesin bisa mengubah hasil pengulangan proses lama |
| Membaca tabel `outbox` sendiri dengan penanda posisi terakhir | Nomor urut diberikan sebelum transaksinya selesai, jadi event yang selesai belakangan dengan nomor lebih kecil akan terlewat |
| Memindahkan proses yang berjalan ke versi baru | Tidak bisa dijamin benar; batalkan dan mulai lagi |

## 4. Kontrak

**Diberikan:** `flow.schema.json`, `flow.example.yaml` (tiga alur, semua jenis langkah), dan `flow-api.md` (permintaan, contoh jawaban, kode). Skemanya sudah dijalankan dengan ajv dan dengan pustaka Go yang dipakai generator (`generators/be-go/go.mod:6`); ketiga contohnya lolos dan semua langkahnya tersambung. Tahap 2 sudah mencocokkan alur pertama dengan daftar kemampuannya.

**Dibutuhkan:** `capabilities/v1` dan `platform/capability` (2.T8); `RegisterBuiltin`, `Run`, `Direct`, `Command` (1.T2, 1.T3); `peer` dan `refs` (1.T4); `platform/entry` (4.T5); orang dan peran (4.T6, bentuknya di `access.example.json`).

**Permintaan tahap 4 (C8), dan tugas yang mengerjakannya:**

| | Isi | Tugas |
|---|---|---|
| R3.1 | `outcomes[].then` dan `overdue.then` | T4 (aturan), T9 |
| R3.2 | Ringkasan proses untuk pembaca record. Diterapkan dengan satu pengetatan: haknya dijawab pemilik record, bukan dihitung dari nama izin | T11 |
| R3.3 | `GET /flow` untuk pemegang `flow:run:start`, dengan `ask` menurut urutan form | T11 |
| R3.4 | `waits` di `now`; `submitted`, `aboutChangedAt`, `closed`; bentuk `reference` dan baris `list` | T8 (perubahan record), T9, T11 |
| R3.5 | `mine=true` di `GET /run` | T11 |

Karena itu format alurnya ikut berubah: `ask` menjadi daftar supaya urutan form tetap, `start.about` menyebut record yang dimaksud alur manual, dan `show` bisa memilih kolom sebuah daftar (`of`).

## 5. Kejadian sulit

Nomor 1 sampai 12 mengikuti rencana induk. Uji `Test…` ada di `generators/be-go/scenarios/flow/`.

| # | Kejadian | Perilaku | Uji |
|---|---|---|---|
| 1 | Semua lancar | Sampai `completed`; setiap akibat tepat satu | `TestHappy` |
| 2 | Stok tidak cukup | Penolakan yang dikenal, ke langkah di `refused`, tanpa pengulangan | `TestRefused` |
| 3 | Order dibatalkan di tengah | `stop`: menunggu panggilan yang terkirim, lalu dibatalkan dari yang terakhir | `TestStopped`, di setiap langkah |
| 4 | Component mati 10 menit | Diulang dengan kunci sama; begitu hidup semua yang menunggu dibangunkan | `TestAway`, waktu dimajukan |
| 5 | RabbitMQ mati lalu hidup | Pengirim menunggu di outbox; penerima menyambung ulang; tidak ada yang hilang | `TestSourceComesBack` (tiruan); `TestRabbit` (sungguhan) |
| 6 | Event ganda dan tidak urut | Diproses sekali; pembatalan yang datang lebih dulu tetap berlaku | `TestTwice`, `TestEarly`, `TestCancelBeforeCreate` |
| 7 | Rebutan stok terakhir | Component yang memutuskan; satu proses ditolak, tanpa stok negatif | `TestLastOne`, 20 proses, 1 stok |
| 8 | Orchestrator dimatikan paksa | Tabel 3.3 | `TestKilled`, di sembilan titik, dan `TestKilledAtRandom` |
| 9 | Versi baru saat proses lama berjalan | Yang lama tetap di versinya | `TestNewVersion` |
| 10 | Persetujuan tidak dijawab | Pengingat, lalu `overdue.next` | `TestOverdue` |
| 11 | Pembatalan gagal | `undo-failed`; orang mengulang atau melewati, lalu dilanjutkan | `TestUndoFails` |
| 12 | Alur salah susun | Tidak bisa terbit | `check_test.go`, satu contoh per kode |
| 13 | Jawaban hilang padahal aksi terjadi | Kiriman ulang mendapat jawaban pertama | `TestAnswerLost` |
| 14 | Sistem luar tidak menjawab, kuncinya kedaluwarsa | `unsure` sampai dipastikan orang | `TestUnsure` |
| 15 | Sewa habis selagi pekerjanya masih hidup | Hasil giliran lama dibuang | `TestSlowWorker` |
| 16 | Dua orang memutuskan bersamaan | Satu berlaku, sisanya 409 `decided` | `TestDecideAtOnce`, 20 orang |
| 17 | Alur memicu dirinya sendiri | Diabaikan; rantai panjang berhenti dan tampil | `TestEcho`, `TestChain` |
| 18 | Event diambil proses yang tidak memuat orchestrator | Tetap sampai ke alur | `TestOtherProcessPublishes` |
| 19 | Record berubah selagi menunggu persetujuan | Alur memakai data awal; `find` atau `stop` pada `changed` bila itu penting | `TestReadAgain` |
| 20 | Tiga salinan, 500 proses, dimatikan bergantian | Setiap akibat tepat satu; semua berakhir | `TestSeveralInstances` |
| 21 | Meminta proses sebuah record di luar batas data sendiri | 404, sama dengan record yang tidak ada. Yang boleh membacanya hanya mendapat ringkasan | `TestSummary`: dua orang, dua lokasi; isian di luar daftar tetap menggagalkan uji |
| 22 | Memulai alur untuk record yang tidak boleh dibaca | 404 atau 422; tidak ada proses yang dibuat | `TestStartNeedsReading` |
| 23 | Component dipindah ke proses lain selagi ada yang berjalan | Kunci lama tetap dikenal | `TestMovedComponent` |
| 24 | Aksi ke sistem luar | Tanpa token aplikasi | `TestNoTokenOutside` |

## 6. Tugas

Setiap tugas berakhir dengan `make verify`, `make same-output` (1.T0), dan gate Node dalam keadaan lulus. `1.T0` = tahap 1, tugas T0. Worktree disiapkan seperti di `01-yaml-aplikasi.md` bagian 6; `documents/` baru dibutuhkan T14. Paket di `T/platform/` didaftarkan di `plan.Parts`, dan gate baru di `check-all.mjs`, oleh tugas yang membuatnya. Urutannya mengikuti rencana induk bagian 8:

| Gelombang | Urutan, satu tugas sekaligus | Bersamaan dengan | Syarat mulai |
|---|---|---|---|
| 0 | T1 → T2 | tidak ada | 1.T0 dan 1.T1 selesai |
| 2 | T3 → T4 → T5 → **T6** → T7 → T8 → T9 → T10 → T13 → T11 | tahap 4: T5, lalu T1 sampai T4, T6, T7, T8 | gelombang 1 digabung |
| 3 | T12, sesudah 4.T12 | tahap 5 | RabbitMQ terpasang (Q14) |
| 4 | T14 | tidak ada | gelombang 3 digabung |
| sesudahnya | T15 | | |

**T6 menunggu 4.T5**, tugas pertama di jalur tahap 4. Hasilnya digabung ke jalur ini begitu selesai, tidak menunggu akhir gelombang. Bila belum siap saat T5 selesai: kerjakan T8, T9, dan T10 dulu, lalu T6 dan T7. Layar tidak menunggu mesin: 4.T9 sampai 4.T12 dan 5.T1 sampai 5.T12 memakai kontrak yang sudah dibekukan. Yang menunggu hanya 4.T13 dan 5.T13, sesudah T14.

**T1. Kontrak masuk ke generator.** File: `generators/shared/flow/{flow.schema.json,access.json,vectors.json,rules.mjs}`, `generators/shared/tools/flow-check.mjs`. Isi: skema, contoh, dan daftar izin dari `kontrak/` (daftar izin dibaca 1.T6 dan 4.T6); aturan syarat versi JavaScript; contoh bersama, minimal satu per pembanding, per `take`, per aturan 1 sampai 4 di `flow-api.md` bagian 1, dan per jenis nilai (purwarupanya punya 75). Uji: `flow-check.mjs` lulus; satu pembanding yang dibalik di `rules.mjs` membuatnya gagal. Menunggu: 1.T0, 1.T1.

**T2. Aturan di Go.** File: `generators/be-go/internal/when/{path,number,when,copy_test}.go`, salinannya di `T/platform/when/`, dan `internal/flow/{document,value}.go`. Isi: menilai syarat (dipakai juga 2.T3), membaca alur dengan ketat, mengisi isian, dan mengubah record menjadi referensi. Salinannya terdaftar tetapi belum dipasang di service mana pun, jadi D10 terjaga. Uji: `vectors.json` lulus; salinannya sama persis; `flow-check.mjs --random` membandingkan 60.000 syarat acak antara Go dan JavaScript. Menunggu: T1.

**T3. Pemeriksaan alur.** File: `internal/flow/{check,command}.go` (`tmfoda flow check`), `generators/shared/solution/checks/flow.mjs` (skema dan nama saat `solution check`; pemeriksaan penuh saat `generate`). Isi: semua kode di `flow-api.md` bagian 6. Uji: untuk setiap kode, satu alur yang benar dan satu yang rusak hanya di hal itu, dengan daftar kemampuan kecil di `internal/flow/testdata/` (kejadian 12). Menunggu: T2, 1.T7.

**T4. Langkah berikutnya, uji coba, dan akibat.** File: `internal/flow/{kind_*.go,advance,undo,try,foresee}.go`, `model_test.go`. Isi: satu file per jenis langkah, terdaftar di satu peta, termasuk keterangannya untuk `GET /catalog`; aturan cabang, baris, putaran, dan pembatalan; `try`; `foresee`, yang menghitung `then` dari keadaan proses (R3.1). Uji: ketiga model ditulis ulang di Go di atas kode ini, dan setiap pengaman punya uji yang gagal bila dilepas; 10.000 alur acak yang lolos T3 selalu berakhir, dan `then` sama dengan yang dijalankan bila semuanya berhasil. Menunggu: T3.

**T5. Tabel dan pekerja.** File: `T/platform/flow/{engine,store,work,fail}.go.static`, `T/builtin/orchestrator/` (migrasi dan `component.go.tmpl`), `scripts/flow-scenario.sh`, `internal/flow/copies_test.go` (salinan `rules/` sama persis). Isi: A1, A2, A4 untuk langkah tanpa panggilan, memulai proses, dan sembilan titik mati (`fail.go`, hanya aktif dengan build tag `flowfail`). Uji: kejadian 15 dan 20 untuk alur tanpa aksi; migrasi naik, turun, naik. Menunggu: T4, 1.T3.

**T6. Memanggil aksi.** File: `T/platform/flow/{call,answer}.go.static`, `component_test.go.static` (component tiruan yang bisa menghilangkan jawaban, menunda, menolak, dan mati). Isi: A3, tabel 3.4, `find`, membangunkan yang menunggu, dan identitas di 3.7: `entry.Inside` di proses yang sama, `entry.Sign` ke proses lain, dengan nama pemanggil `flow` di keduanya. Uji: kejadian 1, 2, 4, 7, 8, 13, 14, 23, 24; yang memanggil component sendiri dijalankan dua kali, di proses yang sama dan di proses lain, dan hasilnya sama. Menunggu: T5, 1.T4, 2.T8, **4.T5**.

**T7. Pembatalan.** File: `T/platform/flow/undo.go.static`. Uji: kejadian 3 dan 11, cabang bersamaan, `undo: none`, diserahkan ke orang, `changed-since`, mati di setiap titik pembatalan. Menunggu: T6.

**T8. Kejadian.** File: `T/platform/flow/{direct,intake,match,chain}.go.static`. Isi: `flow.Direct`, `flow_interest`, memulai, `waitEvent`, `stop`, alur lain, rantai leluhur, event orchestrator sendiri, dan `aboutChangedAt`: versi yang punya persetujuan juga mencatat `changed` dan `stateChanged` record yang dimaksud (R3.4). Uji: kejadian 6, 17, 18; kejadian 19, yang memakai `find`, sesudah T6; `aboutChangedAt` tetap kosong bila yang mengubah proses itu sendiri. Menunggu: T5.

**T9. Persetujuan.** File: `T/platform/flow/{task,absence,remind}.go.static`. Isi: 3.8, dengan `then`, `submitted`, dan `closed` (R3.1, R3.4). Pemegang peran ditanyakan lewat satu antarmuka; sampai 4.T6 digabung, jawabannya dari `access.example.json`. Uji: kejadian 10 dan 16; pengaju, pengganti, peran yang dicabut setelah tugas dibuat; yang terjadi sesudah dijawab sama dengan `then`. Menunggu: T5.

**T10. Versi.** File: `T/platform/flow/{draft,publish,yaml}.go.static`, `internal/flow/export.go`. Isi: 3.9, `held`, dan perintah `flows export` serta `flows used`. Uji: enam baris tabel 3.9; ekspor lalu impor menghasilkan sidik yang sama; dua salinan menyala bersamaan membuat satu versi; kejadian 9. Menunggu: T3, T5.

**T11. API.** File: `T/platform/flow/api_{flow,run,task,engine}.go.static`, `summary.go.static`, `facts.go.static` (isian dengan nama yang dibaca orang). Isi: seluruh `flow-api.md`, termasuk ringkasan untuk pembaca record (R3.2), `GET /flow` bagi yang hanya boleh memulai (R3.3), bentuk nilai dan `waits` (R3.4), dan `mine=true` (R3.5). Ringkasan disusun dari daftar isian yang ikut, bukan dengan menghapus dari bentuk lengkap. Uji: setiap contoh di `flow-api.md` dibandingkan bentuknya dengan jawaban sungguhan; setiap `problem` di bagian 7 punya satu permintaan yang memicunya; tanpa izin dijawab 403; kejadian 21 dan 22. Matriks hak baru ada sesudah 4.T6 digabung, jadi hak orang di ujinya dari token seperti di `access.example.json`. Menunggu: T7 sampai T10, T13, 1.T4.

**T12. RabbitMQ.** File: `T/platform/flow/listen.go.static`. Isi: pembungkus penerima dan `flows queues`. Uji tanpa broker: penerima tiruan yang putus 20 kali, database yang mati selama pesan masuk, pesan rusak, berhenti tanpa goroutine tertinggal. Uji dengan `RABBITMQ_URL`: kirim, putus paksa, layanan dimulai ulang, event ganda (kejadian 5). Menunggu: T8, dan RabbitMQ terpasang.

**T13. Perawatan.** File: `T/platform/flow/{keep,metrics,limits}.go.static`. Isi: masa simpan, metrik, batas 3.11. Uji: waktu dimajukan; proses hidup tidak pernah terhapus; proses ke-10.001 menjadi `held`. Menunggu: T5.

**T14. Pembuktian besar.** File: `scenarios/flow/*_test.go`, cerita alur di `solution-live.mjs` milik tahap 1. Isi: `TestKilledAtRandom` (tiga proses sungguhan dimatikan acak selama 60 detik; component tiruan menghitung setiap akibat), `TestManyRuns` (5.000 proses, 5 langkah), kejadian 20 dengan aksi, lalu kedua aplikasi contoh dalam dua bentuk. Lulus bila setiap akibat tepat satu, tidak ada proses yang menggantung, dan `TestManyRuns` mencapai 50 langkah per detik di komputer ini. Menunggu: T11 sampai T13, 1.T11, 2.T12.

**T15. Jadwal.** File: `internal/flow/start_schedule.go`, `T/platform/flow/schedule.go.static`. `start.schedule`; jadwal yang terlewat selama service mati dijalankan sekali. Boleh ditunda; sebelum itu pemeriksaan menolaknya dengan `start-missing`. Menunggu: T5.

## 7. Pengujian

```bash
node generators/shared/tools/flow-check.mjs                 # skema, contoh, syarat; --random untuk perbandingan acak
cd generators/be-go && make verify                          # termasuk internal/flow dan ketiga model
SOLUTION_TEST_DATABASE_URL=… bash scripts/flow-scenario.sh <folder>      # tabel, pekerja, kejadian 1 sampai 24
SOLUTION_TEST_DATABASE_URL=… RABBITMQ_URL=amqp://guest:guest@localhost:5672/ bash scripts/flow-scenario.sh <folder> Rabbit
```

- `scripts/flow-scenario.sh` membuat solution uji dari component kecil bernama `box` (`take`, `put`, dan `note` yang tidak punya kebalikan; dengan login dan batas lokasi, untuk kejadian 21 dan 22), lalu menjalankan `scenarios/flow/`. Databasenya sekali pakai, berakhiran `_test`, dan disiapkan pemilik.
- "Waktu dimajukan" berarti semua kolom waktu di tabel `flow_*` digeser mundur. Tidak ada jam tiruan di kode.
- **Gate yang bertambah:** `flow-check.mjs` di `check-all.mjs`; `make verify` otomatis mencakup `internal/flow`. **Golden:** golden solution milik tahap 1 bertambah orchestrator; yang lain tidak berubah.
- `TestManyRuns` dan `TestKilledAtRandom` tidak dijalankan bersamaan dengan build portal, karena memorinya terbatas.

**Bisa diuji di komputer ini tanpa RabbitMQ:** semua kejadian, dan kedua bentuk dengan satu database. Yang tidak: sambungan RabbitMQ sungguhan, yang diuji dengan penerima tiruan.

**Yang perlu dipasang pemilik untuk sisanya**, dengan akun administrator:

1. Erlang/OTP 64-bit, versi 27 sampai 29 ([daftar versi](https://www.rabbitmq.com/docs/which-erlang)).
2. RabbitMQ 4.4 dengan [pemasang Windows](https://www.rabbitmq.com/docs/install-windows). Ia menjadi layanan Windows dan menyala sendiri di port 5672. Pengguna `guest` hanya bisa dari komputer ini.
3. Batas memorinya, karena bawaannya 60% dari RAM ([memori](https://www.rabbitmq.com/docs/memory)): `vm_memory_high_watermark.absolute = 512MB` di `rabbitmq.conf`, lalu mulai ulang layanannya.

**Belum bisa diuji di sini:** pemeriksa balapan Go (butuh gcc; jalankan di WSL atau GitHub seperti sebelumnya), beberapa komputer dengan jam yang berbeda, dan pemakaian berhari-hari.

**Sudah dijalankan untuk plan ini** (purwarupa sekali pakai, di luar repo): tiga model, dua penilai syarat, skema dengan dua pustaka, dan pemeriksa alur dengan 10 kerusakan struktur dan 7 kerusakan bentuk. Yang belum: SQL di atas PostgreSQL, karena databasenya milik pemilik.

## 8. Cara menambah kemampuan

Yang paling sering **tidak butuh perubahan mesin**: aksi baru muncul dari daftar kemampuan, juga untuk sistem luar (`source.openapi` di `capabilities/v1`). Mengirim pesan WhatsApp, misalnya, adalah component dengan satu aksi.

Jenis langkah baru, misalnya `ask` (meminta isian dari orang, bukan hanya setuju atau tolak):

1. `internal/flow/kind_ask.go`: jalan keluarnya, pemeriksaannya, apa yang dilakukan saat dimulai dan dibangunkan, dan jawaban uji cobanya. Didaftarkan di satu peta; tidak ada `switch` lain yang perlu disentuh.
2. `flow.schema.json`: satu definisi. `flow-api.md`: isian tambahan di `GET /task`.
3. `check_test.go`, `advance_test.go`, dan satu kejadian di `scenarios/flow/`.
4. Kanvas menggambarnya dari keterangan di `GET /catalog`, tanpa kode, selama bagiannya sudah dikenal (`05-kanvas.md` bagian 8).

Pembanding baru: satu entri di `internal/when/when.go` dan `rules.mjs`, dan kasusnya di `vectors.json`. Kunci baru yang boleh kosong tidak menaikkan versi format. Arti yang berubah menjadi `flow/v2`, dan mesin tetap menjalankan `v1` selama masih ada proses yang memakainya.

## 9. Di luar lingkup

Layar (tahap 4 dan 5); isi aksi dan kebalikannya (tahap 2); login (tahap 4). Hari kerja dan hari libur; persetujuan "2 dari 3 orang"; memindahkan proses ke versi lain; batas data per record di daftar proses; Kafka; BPMN; TMF701. Semuanya bisa ditambahkan tanpa mengubah arti yang sudah ada.

## 10. Risiko dan pertanyaan untuk pemilik

| Risiko | Penanganan |
|---|---|
| Sistem luar mengerjakan permintaan yang lebih tua dari 60 detik setelah penolakannya dicatat | Jarang, dan hanya mungkin di sistem luar; component sendiri memakai "satu kunci, satu jawaban" |
| Nama pemanggil berubah selagi ada proses berjalan, sehingga kunci lama tidak dikenal | Selalu `flow`, sama di kedua bentuk (C2), dan dijaga `TestMovedComponent` |
| Judul langkah terbaca semua orang yang boleh membuka recordnya | Diterangkan di `title` pada skema. Yang tidak boleh terbaca ditulis di `note` langkah, yang tidak ikut ringkasan |
| Daftar kemampuan berbeda dari component yang sedang berjalan | `revision` dibandingkan saat menyala; perbedaan tampil di `GET /engine` |
| RabbitMQ belum pernah diuji sungguhan di komputer ini | T12 terpisah, dan bentuk dengan satu database tidak bergantung padanya |
| Admin menyusun alur yang benar secara bentuk tetapi salah secara bisnis | Uji coba, versi, dan kembali ke versi lama dengan satu permintaan |

Ketiganya juga ada di rencana induk bagian 10. Tanpa jawaban lain, sarannya yang dipakai.

1. **Siapa yang boleh menerbitkan alur?** (Q8) Saran: harus punya hak terbit **dan** hak atas setiap aksi di dalamnya. Lebih longgar berarti penerbit bisa menyuruh sistem melakukan hal yang ia sendiri tidak boleh.
2. **Berapa lama rincian proses disimpan?** (Q10) Saran: isiannya 90 hari setelah selesai, ringkasannya satu tahun. Lebih lama memudahkan penelusuran, tetapi menyimpan data pelanggan lebih lama.
3. **Kapan RabbitMQ dipasang di komputer ini?** (Q14) Saran: sebelum T12, di gelombang 3. Sampai saat itu beberapa service tetap bisa dicoba dengan satu database.

## 11. Permintaan ke tahap lain

Yang sudah diputuskan di rencana induk bagian 9, atau sudah masuk ke plan masing-masing, tidak diulang di sini. Yang muncul saat C2 dan C8 diterapkan:

- **Tahap 1, T4.** Satu fungsi di `platform/refs`: dari beberapa id, mana yang ada dan boleh dibaca pemanggil. Dipakai `GET /run?about=` dan `POST /run`. Bila tidak masuk ke sana, T11 menulisnya di atas `peer`.
- **Tahap 1, T6.** Daftar izin orchestrator yang Anda minta ada di `flow-api.md` bagian 2, dan menjadi `generators/shared/flow/access.json` di gelombang 0.
- **Tahap 1 dan 4.** `Proof` tidak dipanggil untuk component `openapi`. Tanpa itu, token aplikasi ikut terkirim ke sistem luar.
- **Tahap 5.** Yang berubah di format sejak plan Anda ditulis: `ask` berupa daftar, `start.about`, `show` dengan `of`, dan peringatan `about-open`.
- **Sesi induk.** 4.T5 perlu digabung ke jalur tahap 3 di tengah gelombang 2, sebelum T6.

## 12. Perubahan saat eksekusi

- **`GET /engine` tanpa `instances`.** Mesin tidak mencatat berapa salinannya yang sedang hidup, dan tidak ada yang membaca angka itu. Contoh di `kontrak/flow-api.md` bagian 9 disesuaikan; `TestAnswersAreAsPromised` menjaganya.
- **Skenario di PostgreSQL (29 Desember).** Saat pertama kali dijalankan, `scripts/flow-scenario.sh` menemukan satu kesalahan mesin: langkah yang membatalkan alur lain tidak pernah diambil pekerja karena tidak punya waktu jatuh tempo, sehingga alur anak tidak pernah diberi tahu (`rules/leave.go`, `takeBack`). `GET /catalog/used` menjawab `null` untuk kejadian yang dipakai tanpa isian; sekarang `[]`. Dua skenario disesuaikan dengan aturan: alur dengan langkah yang tidak bisa dicapai memang tidak terbit, dan pemeriksaan draf juga memberi peringatan.
- **T13 (31 Desember).** Sebagian besar sudah ada (`keep.go.static`, `metrics.go.static`). Yang ditambahkan:
  - `flow_steps_total{type,result}` kini menghitung setiap langkah yang berakhir. Sebelumnya ia hanya menghitung jawaban yang terlambat; itu pindah ke `flow_answers_late_total`.
  - Batas ukuran: alur 256 KB (ditolak `shape`), data awal 256 KB (`too-long`), dan hasil `find` 64 KB (langkahnya berhenti, `too-long`). Hasil aksi tidak ditolak, karena aksinya sudah terjadi.
  - Uji: `TestTooManyAtOnce` (proses ke-10.001 ditahan, lalu mulai begitu ada tempat), `TestTooLarge`, `TestNumbers`.
- **Yang ditemukan dan diperbaiki:** mengulang persetujuan yang melewati batas waktu dijawab 500, karena langkahnya tidak punya panggilan (`TestOverdueAskedAgain`).
- **T15 (31 Desember): jadwal.** `start.schedule` dijalankan `T/platform/flow/schedule.go.static`. Waktunya di kolom baru `flow_flow.next_at` (migrasi `0002_schedule`), dan dilihat setiap 2 detik oleh setiap salinan; satu yang mengambilnya. Yang diputuskan:
  - Berapa pun jadwal yang terlewat selama service mati, alurnya dijalankan sekali. Selama dijeda pun begitu, kecuali dilanjutkan dengan `held: drop`.
  - Bulan tanpa tanggal itu memakai hari terakhirnya: tanggal 31 berarti 28 Februari.
  - Tanpa `start.key`, proses baru dimulai walaupun yang sebelumnya masih berjalan. Dengan `key` yang tetap, giliran itu dilewati.
  - Record yang ditemukan `find` bisa langsung diberikan ke aksi: `{ from: steps.<langkah> }`, dan `{ from: item }` untuk setiap record di `each`. Sebelumnya hanya record yang memulai alur; tanpa ini alur berjadwal tidak bisa mengerjakan apa pun.
  - Kanvas sudah punya isian jadwalnya; kini daftar alur menyebut jadwal dan waktu berikutnya, dan API tiruan ikut menjalankannya.
  - Uji: `schedule_test.go` di `rules/` dan di `scenarios/flow/`, dan kasus yang sama untuk API tiruan di `neudela-flow-check.mjs`.
