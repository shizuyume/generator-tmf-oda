# fe-neudela: generator frontend Neudela (Vite, spec `neudela-fe/v1`)

Pipeline terpisah dari fe-spec v1/FEIR. Sumber kebenarannya
`results/fe-neudela/neudela-lab/neudela-fe-template.yaml`: blok `template` (tetap: stack, tema,
layout, komponen, styles) dan blok `app` (per-aplikasi). App hasil generate adalah lab itu
sendiri. Golden TMF736 sama per byte dengan lab, dan lab sama per piksel dengan dirinya
sebelum refactor ke runtime generik.

```bash
# semua perintah dijalankan dari generators/
# 1. spec dari OpenAPI (TMF mana pun), untuk backend Go; copy domain + seed lewat --overrides (opsional)
node shared/cli.mjs fe-spec --component ../documents/tmf736/5.0.0 --ui neudela --out ../specs/fe-neudela/tmf736.yaml
# 2. app Vite (file tetap + per-app), lalu jalankan
node shared/cli.mjs fe-gen scaffold --spec ../specs/fe-neudela/tmf736.yaml
cd ../results/fe-neudela/<meta.name> && npm ci && npm run dev:mock
# re-generate bagian per-app setelah spec berubah
node shared/cli.mjs fe-gen emit --spec ../specs/fe-neudela/tmf736.yaml
```

## App dari YAML domain

Untuk service yang bukan TMF, satu YAML domain menjadi sumber backend Go dan portalnya:

```bash
node shared/cli.mjs fe-spec --domain ../specs/be/operational-checklist.domain.yaml --out ../specs/fe-neudela/operational-checklist.yaml
```

- **Teks** berasal dari `label`, `plural`, dan `labels` di YAML, dalam bahasa `language` (`id` atau `en`). Tanpa label, nama atributnya yang dipakai. Pengguna tidak pernah melihat id atau istilah TMF.
- **Aksi** (`actions`) menjadi tombol di halaman record dan di menu tiap baris, hanya yang boleh dan yang mungkin pada status itu. Yang ditanyakan (`ask`, `reason`) tampil sebagai form. Di layar lebar (mulai 1024 px) langkah yang paling penting menjadi tombol sendiri di halaman record; sisanya, dan yang sulit dibatalkan, di balik "…".
- **Pencarian** di daftar melihat namanya. Record bernomor otomatis (`autoNumber`), atau yang tidak punya nama, juga dicari menurut yang dirujuknya: checklist menurut form, lokasi, dan petugasnya. Riwayat dan catatan audit dicari menurut orang dan alasannya.
- **Daftar di HP** memakai alat yang ringkas (`list.card.compact`), sehingga isinya sudah terlihat di layar pertama.
- **Record yang daftarnya tidak ada di menu** (`shell.hidden`) kembali ke record tempat ia menjadi tab, misalnya dari versi form ke templatenya.
- **Record terkait:** `detail.related: [{ page, by?, label?, columns?, first? }]` di layout menampilkan record halaman lain yang merujuk record ini sebagai tab; `first: true` membuat tab itu di depan dan terbuka lebih dulu. `shell.hidden: [halaman]` mengeluarkan halaman dari menu; alamatnya tetap berlaku.
- **File** (`type: file`) tampil sebagai gambar atau tautan. Gambar diperkecil di browser sebelum dikirim.
- **Catatan audit dan riwayat status** menampilkan kata, bukan kode: aksi, jenis data, dan status memakai labelnya, dan id record tidak ditampilkan.
- **Kartu di HP** berjudul nama record. Bila namanya nomor otomatis (`autoNumber`), judulnya hal yang dirujuk record itu, dan nomornya di atasnya.
- **Form yang diisi** (`forms`): layar pengisian per bagian untuk HP dan layar lebar (`src/fill`), dengan simpan otomatis, foto, tanda tangan, dan pemeriksaan hasil. Isian tetap ada saat koneksi putus, dan kiriman yang diulang tidak masuk dua kali.
- **Penyusun form** (`src/builder`): bagian, pertanyaan, pilihan, dan syarat tampil disusun di layar, dicoba, lalu dipublikasikan. Kode pertanyaan dibuat sendiri dan tidak pernah terlihat.
- **Filter** untuk atribut dengan pilihan tetap (`enum`) berupa daftar pilihan. Lebar kolomnya mengikuti nilai terpanjang.
- **Port:** service 3000 + tiga angka terakhir `number` (3026 bila tidak ada), portal seribu di atasnya. Ubah dengan `fe-spec --api-port` dan `fe-gen scaffold --port`.
- **Penjaga:** `node fe-neudela/tools/neudela-domain-check.mjs` membandingkan portal domain uji dengan yang diterima dan dijawab service Go (`inspection.api.json`), atribut demi atribut.

## Layout: susunan tampilan dari YAML

`fe-spec` juga menulis `<spec>.layout.yaml` (`neudela-layout/v1`), dan `fe-gen scaffold` menyalinnya ke
`spec/layout.yaml` di app. Isinya hanya susunan; field dan kolomnya tetap berasal dari spec.

| Bagian | Pilihan |
|---|---|
| `theme` | warna, sudut, kepadatan, font, dan gaya komponen |
| `themes` | beberapa tampilan bernama, masing-masing dengan gaya dan bila perlu susunannya sendiri; pengguna memilihnya di bilah atas |
| `shell` | letak menu `left` / `right` / `top` / `rail` (jalur ikon) / `dock` (di bawah layar), lebar halaman `full` / `centered`, kelompok menu; `aboutApi: false` meniadakan halaman info API; `account: { signOut: /oauth2/sign_out }` menampilkan nama pengguna dan tautan keluar |
| `pages.home` | halaman Overview: `look` (`plain` / `banner` / `center`), `title`, `description`, dan blok dalam baris dan kolom |
| `pages.<halaman>.statusField` | atribut yang tampil sebagai badge |
| `list` | pilihan dan urutan kolom serta filter; `view` `table` / `cards` / `board` (kolom per status) / `feed` (baris besar); `pageSize`; `sort` |
| `form` | `mode` `auto` / `dialog` / `page`; `size`; `scroll` / `tabs` / `steps`; `sections` atau `rows`; bentuk isian (`controls`); aturan isian (`rules`); `afterCreate` `record` / `list` |
| `detail` | `rows`, atau `template` (`main-aside` / `aside-main` / `stacked`) dengan blok per area; tab; tampilan tiap koleksi |
| `result` | hasil pekerjaan yang diisi (halaman dengan `fill`): `template` `main-aside` (jawaban di kiri, keterangan dan keputusan di kanan) / `aside-main` / `stacked`. Mulai lebar layar 1200 px; di bawah itu selalu satu kolom |

Prioritas: `pages.<halaman>` → `defaults` → tampilan bawaan template.

- **Layout awal** mengelompokkan field dan koleksi dengan aturan di `registry/layout-groups.yaml`. Form yang membutuhkan halaman sendiri mendapat section dan tab; 5 koleksi atau lebih dikelompokkan per tab. Judulnya mengikuti bahasa aplikasi (`app.meta.uiLang`). Overview-nya menghitung sampai empat resource utama, dan untuk yang terbesar menampilkan record terbaru serta jumlah per status. `fe-spec --no-layout` melewatinya.
- **File layout milik developer.** `fe-spec` tidak menimpanya, dan `fe-gen emit` mempertahankan `spec/layout.yaml` di app kecuali diberi `--layout <yaml>`.
- **Memperbarui app yang sudah ada:** `fe-gen emit` membawa runtime, per-app file, dan lock file ke versi generator sekarang.
  - `.neudela-manifest.json` (ikut di-commit) mencatat apa yang ditulis generator. File yang diedit tangan disebutkan dan tidak ditimpa, dan perintahnya selesai dengan kode 7. `--force` menimpanya; commit dulu, lalu ambil kembali editan Anda dari diff.
  - `spec/layout.yaml`, `src/custom/`, `README.md`, `.env.local`, serta paket dan script tambahan di `package.json` selalu aman.
  - App dari sebelum catatan ini ada tidak bisa dibedakan editannya. Jalankan sekali dengan `--force` setelah di-commit.
- **Produksi:** `deploy/README.md` di setiap app memuat syarat gateway, `BASE_PATH`, dan cara memasang versi baru.
- **Mengubah tampilan app:** ubah `spec/layout.yaml` saat `npm run dev:mock` berjalan; halaman dimuat ulang sendiri. Salin perubahannya ke `<spec>.layout.yaml` bila app akan di-scaffold ulang.
- **Saran nama di editor:** `spec/layout.schema.json` dibuat khusus untuk tiap app. Di VS Code dengan ekstensi YAML, `spec/layout.yaml` melengkapi nama halaman, field, kolom, dan blok saat diketik.
- **Pemeriksaan:** nama yang tidak ada, field ganda, atau field wajib yang disembunyikan ditolak oleh `fe-gen scaffold`, `vite dev`, dan `vite build`. Pemeriksanya `template/files/tools/checkLayout.mjs`. Daftar nama yang sah ada di `spec/layout.names.json` di app.
- **Satu daftar untuk semua pilihan:** blok, kontrol, aturan, dan gaya ditulis di `template/files/tools/layoutRegistry.mjs`. Skema dan pemeriksa dibuat darinya. Blok baru = satu entri di sana, ditambah komponennya di `src/`.
- **Field baru dari spec tidak hilang:** yang belum ditempatkan masuk ke section "Other" (`form.unplaced: append`), atau menggagalkan build (`error`).
- **Tanpa file layout**, app memakai preset `forest`, dan tiap form menyesuaikan diri dengan isinya. `neudela-lab` menetapkan tampilan bawaan neudela dan dialog dengan lebar tetap di layout-nya sendiri (`golden/spec/neudela-tmf736.layout.yaml`).

Contoh lengkap: `specs/fe-neudela/tmf620.{yaml,overrides.yaml,layout.yaml}` → `results/fe-neudela/product-catalog-portal`.

**Overrides per item:** objek di atas sebuah daftar mengubah item menurut namanya, misalnya
`fields: { status: { label: State } }`. Array tetap mengganti seluruh daftar, dan `null` menghapus.

### Baris dan kolom

Halaman record, form, dan Overview disusun dengan cara yang sama: baris berisi kolom, kolom berisi blok (di form: section).

```yaml
detail:
  rows:
    - - { blocks: [{ block: stats }] }                          # satu kolom selebar halaman
    - - { span: 8, blocks: [{ block: collection, source: productOfferingPrice }] }
      - { span: 4, sticky: true, blocks: [{ block: timeline }] }
form:
  rows:
    - - { span: 8, sections: [{ key: general, title: General, fields: [name, description] }] }
      - { span: 4, sections: [{ key: status, title: Status, fields: [lifecycleStatus] }] }
```

`span` dihitung dari 12: satu angka, atau per lebar halaman seperti `{ base: 6, lg: 3 }`.

| Ukuran | Mulai dari | Biasanya |
|---|---|---|
| `base` | 0 | ponsel |
| `md` | 440 px | tablet, dialog |
| `lg` | 900 px | layar lebar |

- Yang dihitung lebar halamannya, bukan jendela browser. Hasilnya tetap benar di sebelah menu, di dalam dialog, atau di dalam aplikasi lain.
- Ukuran yang tidak disebut mengikuti ukuran di bawahnya. Satu angka berlaku mulai `lg` untuk kolom dan mulai `md` untuk field; di bawah itu lebarnya penuh.
- `sticky: true` membuat kolom tetap terlihat saat halaman digulir.
- `template` + `areas` dan `sections` tetap bisa dipakai. App mengubahnya menjadi baris, jadi semua halaman ditampilkan dengan cara yang sama.
- `form.rows` hanya untuk `navigation: scroll`, karena `tabs` dan `steps` menampilkan satu section sekaligus.

### Blok

| Blok | Di | Isi |
|---|---|---|
| `stats` | record | angka ringkas: `items` |
| `key-value` | record | atribut dan nilainya: `title`, `items`, `display` (`rows` / `grid`) |
| `entity-rows` | record | beberapa entri pertama sebuah koleksi: `source`, `limit` |
| `collection` | record | seluruh koleksi, dengan pencarian: `source`. Koleksinya tidak lagi punya tab sendiri |
| `timeline` | record | tanggal-tanggal penting |
| `metric` | Overview | jumlah record: `page`, `where`, `title`, `note` |
| `breakdown` | Overview | jumlah record per nilai sebuah atribut: `page`, `by`, `values`, `title`; `chart` = `bars` / `columns` / `donut` / `stacked` |
| `trend` | Overview | record per `day` / `week` / `month` menurut tanggal `by`: `chart` = `columns` / `line` / `area`, `last` = banyaknya periode, `until` = `today` / `latest`; `sum` menjumlahkan atribut angka |
| `ranking` | Overview | record dengan angka `by` terbesar: `label`, `unit`, `limit` |
| `recent` | Overview | record terbaru: `page`, `limit`, `title`; `by` untuk tanggal selain `lastUpdate`; `look` = `list` / `timeline` / `tiles` |
| `work` | Overview | tugas pengguna yang sedang masuk: `page` = halaman yang record-nya diisi sebagai form. Termasuk tinjauan akses yang menunggu keputusannya. Hanya untuk app dengan `forms` |
| `links` | Overview | jalan pintas: `items` berisi `page` (dengan `create: true` untuk form baru) atau `url` |
| `text` | keduanya | teks biasa: `title`, `text` |
| `custom` | keduanya | komponen Anda sendiri: `component`, `title`, `props` |

- Angka dan batang di Overview membuka halamannya, sudah tersaring sesuai nilainya. Record di `recent` langsung terbuka.
- `metric` juga bisa menjumlahkan angka (`sum`, `unit`) dan tampil lain (`look`: `filled`, `accent`, `ring`). `links` punya `look` `tiles` dan `buttons`.
- `sum` membaca record-nya sendiri, paling banyak 2.000. Di atas itu `metric` menolak menghitung, dan `trend` hanya menampilkan periode yang terbaca utuh.
- Jumlah di `breakdown` tepat, juga bila record-nya banyak, karena service yang menghitung tiap nilai. Tanpa `values`, tampil paling banyak 8 nilai; sisanya dijumlahkan sebagai "Other", dan yang kosong sebagai "Not set".
- Info teknis API ada di `/about-api`, di akhir menu; `shell.aboutApi: false` meniadakannya. Tanpa `pages.home`, info itu tampil di Overview.

**Komponen sendiri.** Tulis `src/custom/<Nama>.tsx` dengan komponen sebagai default export, lalu pakai `{ block: custom, component: <Nama> }`.
Komponen itu menerima `props` dari YAML, dan `record` bila berada di halaman record (tipe `CustomProps` di `src/layout/custom.tsx`).
Generator tidak pernah menulis ke `src/custom/`. Bila komponennya gagal, hanya blok itu yang menampilkan pesan kesalahan.

### Dialog atau halaman

Dengan `form.mode: auto` (bawaan), form memilih wadahnya sendiri menurut banyaknya isian:

| Isi form | Wadah |
|---|---|
| sampai 4 isian pendek | dialog 520 px, satu kolom |
| 5 sampai 8 isian, atau ada teks panjang | dialog 760 px, dua kolom |
| 9 sampai 14 isian, atau ada daftar | dialog 1040 px, tiga kolom |
| lebih dari itu, daftar di dalam daftar, atau tiga daftar atau lebih | halaman sendiri dengan section |

- Isian di dalam objek dihitung satu per satu, dan tanggal dengan jam dihitung dua; yang disembunyikan `showWhen` tidak dihitung. Form ubah bisa mendapat wadah lain bila isiannya lebih sedikit.
- Dialog yang terbuka membesar bila isinya bertambah, dan tidak mengecil sampai ditutup. Judul dan tombolnya tetap di tempat; bagian tengahnya yang bergulir.
- Di layar di bawah 640 px, dialog memenuhi layar dengan satu kolom.
- Tanpa `sections`, halaman menyusun section-nya sendiri: isian umum dulu, lalu satu section per objek dan daftar.
- `form.mode: dialog` atau `page` menetapkan wadahnya, `form.size: sm | md | lg` lebar dialognya. Keduanya bisa per halaman atau di `defaults.form`. `mode: dialog` tanpa `size` adalah dialog dengan lebar tetap dari spec.
- Aturannya di `template/files/tools/formSize.mjs`, dipakai app dan layout awal.

### Tampil bila perlu

`showWhen` bisa diberikan pada section, field, dan blok halaman record:

```yaml
fields:
  - isBundle
  - { field: bundledProductOfferingItems, showWhen: { field: isBundle, equals: true } }
```

- Syaratnya satu dari `equals` (nilai, atau daftar nilai), `not`, atau `filled: true / false`. Field pilihan hanya menerima nilai yang memang ada.
- Field yang tersembunyi tidak diperiksa dan tidak dikirim. Saat edit, nilainya di record tidak berubah. Isiannya kembali bila field-nya tampil lagi.
- Field yang tersembunyi dianggap kosong oleh syarat field lain.
- Field yang diwajibkan API tidak boleh diberi `showWhen`. Yang diwajibkan lewat `form.rules` boleh, dan hanya wajib saat tampil.

### Bentuk isian

`form.controls` mengatur tiap field, per nama; untuk field di dalam objek atau daftar, pakai titik:

```yaml
form:
  controls:
    priceType:
      control: segmented
      options: [{ value: recurring, label: Recurring }, { value: oneTime, label: One-time }]
    lifecycleStatus: { control: radio, default: In design }
    price.unit: { default: IDR }
```

| Jenis field | `control` |
|---|---|
| teks | `input`, `textarea`; dengan `options` juga `dropdown`, `radio`, `radio-cards`, `segmented` |
| teks panjang | `textarea`, `input` |
| pilihan (enum) | `dropdown`, `radio`, `radio-cards`, `segmented` |
| ya/tidak | `checkbox`, `yes-no` |
| bilangan bulat dengan `min` dan `max` di `rules` | `input`, `rating` (paling banyak 11 langkah) |
| daftar yang entrinya satu pilihan atau satu relasi | `entries`, `checkboxes`, `multi-select` |
| tanggal, jam, tanggal dan jam, URL, JSON, relasi | satu bentuk saja |

- **Teks:** `label`, `hint` (penjelasan di dekat field), dan `placeholder`. `label` hanya berlaku di form; untuk mengganti nama atribut di semua halaman, pakai overrides.
- **`options`:** membatasi field teks ke pilihan tertentu, atau menyaring dan mengurutkan pilihan dari API. Labelnya juga tampil di list, halaman record, dan Overview. Nilai lama yang tidak ada di daftar tetap tampil dan tidak berubah.
- **`optionsFrom`:** teks di dalam daftar menjadi pilihan dari entri daftar lain di form yang sama: `{ list: sectionItems, value: code, label: name }`. Pilihannya tetap sama bila label entrinya berubah, dan ditandai salah bila entrinya dihapus.
- **`default`:** nilai awal saat membuat record atau menambah entri; untuk tanggal, `2026-01-31` atau `today`; untuk jam, `06:00` atau `now`; untuk tanggal dan jam, `2026-01-31T06:00`, `todayT17:00`, `nextT17:00` (hari ini, atau besok bila jam itu sudah lewat), atau `now`. Nilai awal sebuah field di dalam objek baru dihitung bila isian lain di objek itu terisi, jadi mata uang saja tidak terkirim sebagai harga. Agar objeknya selalu terkirim, beri `default` pada objeknya: `validFor: { default: { startDateTime: today } }`.
- **`rows`** untuk tinggi textarea, **`collapsed`** untuk objek yang tertutup sampai dibuka.

### Gaya

`theme` mengubah tampilan seluruh app. Tanpa `theme`, atau dengan `preset: neudela` saja, tampilannya persis seperti neudela.

```yaml
theme:
  preset: ocean              # neudela | ocean | forest | mono
  primary: "#2563eb"         # pilihan di bawah preset menimpa isinya
  density: compact
  components:
    button: { radius: full }
    topbar: { tone: brand }
```

| Bagian | Pilihan |
|---|---|
| `preset` | `neudela`; `ocean` biru dengan menu gelap; `forest` hijau dengan abu-abu hangat (di mode gelap kehijauan, dengan garis yang lebih jelas), dipakai setiap app baru; `mono` hitam putih |
| `primary` | satu warna, ditulis `"#2563eb"` |
| `neutral` | nada abu-abu: `slate` (bawaan, agak biru), `gray`, `warm`, `brand` (sedikit warna utama) |
| `radius` | sudut tombol dan field: `none`, `sm`, `md` (bawaan, 8 px), `lg`, `xl`; sudut kartu mengikuti, satu setengah kalinya |
| `density` | `compact`, `normal`, `roomy` |
| `font` | sepuluh font Google, `system` (font perangkat), atau `{ name, stylesheet }` untuk font sendiri; file-nya bisa di `public/` |
| `components` | `button`, `field`, `badge`: `radius` · `card`: `radius`, `shadow`, `border` · `table`: `striped`, `lines` (`rows` / `grid` / `none`) · `topbar`, `sidebar`: `tone` (`surface` / `tint` / `brand` / `dark`) |
| `tokens` | token neudela tertentu, per mode: `{ light: { --color-bg-canvas: "#f6f8fb" }, dark: { … } }` |

Untuk membandingkan atau menawarkan beberapa tema dalam satu app, pakai `themes` sebagai ganti `theme`:

```yaml
themes:                      # paling sedikit dua; yang pertama dipakai lebih dulu
  - { name: Laut, preset: ocean }
  - { name: Kopi, primary: "#7a4a2b", neutral: warm, font: Poppins }
```

Pilihan pengguna diingat di browsernya. Sebuah tema juga boleh berisi `shell`, `defaults`, dan `pages`, yang menimpa bagian yang sama di layout: beranda diganti seluruhnya, halaman lain per bagian (`list`, `form`, `detail`). Bila ada tema yang begitu, berganti tema memuat ulang app. Contohnya di `specs/fe-neudela/theme-gallery`.

- **Satu warna cukup.** Warna sorotan, tautan, garis fokus, latar lembut, mode gelap, dan ikon tab dibuat dari `primary`. Warna oranye yang tertulis langsung di CSS neudela ikut diganti.
- **Tombol memakai persis warna Anda** di mode terang; di mode gelap warnanya dibuat lebih terang bila perlu. Teks di atasnya dipilih putih atau hitam, mana yang terbaca. Agar putih, pilih warna yang cukup gelap: `#2563eb` putih, `#3b82f6` hitam.
- **Semua teks terbaca** (WCAG AA, kontras 4,5) di mode terang dan gelap, begitu `primary` atau preset selain `neudela` dipakai. Warna bawaan neudela sendiri tidak memenuhinya: teks putih di tombol oranye hanya 2,9. Itu sengaja dibiarkan.
- **Token yang Anda timpa sendiri** tidak dijamin. Bila teksnya menjadi sulit dibaca, `npm run dev` dan `npm run build` memberi peringatan.
- **Kepadatan** tidak mengubah field dan tombol di layar sentuh: di sana tingginya paling sedikit 44 px.
- **Halaman yang dimuat aplikasi lain** lewat federation mengikuti tema aplikasi itu.
- Hitungannya di `template/files/tools/theme.mjs` dan `colour.mjs`. Preset baru = satu entri di `PRESETS`.

## Aturan isian dan data ganda

Tiga aturan berlaku tanpa menulis apa pun, karena dibaca dari API:

- teks tidak boleh lebih panjang dari kolom databasenya;
- tanggal akhir sebuah periode tidak boleh sebelum tanggal awalnya (`startDateTime` / `endDateTime`, `requestedStartDate` / `requestedCompletionDate`, dan sejenisnya);
- relasi yang sama tidak bisa dimasukkan dua kali ke satu daftar. Pilihan yang sudah dipakai tampil nonaktif dengan tulisan "Already added".

Aturan lainnya ditulis di `pages.<halaman>.form.rules`, per nama field. Untuk field di dalam objek atau daftar, pakai titik:

```yaml
form:
  rules:
    name: { maxLength: 100, unique: warning }
    productSpecCharacteristicItems.maxCardinality: { min: 1 }
    validFor.startDateTime: { min: today }
    productNumber: { unique: error, pattern: "^[A-Z0-9-]+$", message: "Use capital letters, digits and dashes." }
    productSpecCharacteristicItems: { max: 20, uniqueBy: [name] }
```

| Aturan | Untuk | Arti |
|---|---|---|
| `required` | semua kecuali centang | `true`, atau teks pesannya |
| `minLength`, `maxLength` | teks | jumlah karakter; `maxLength` tidak boleh melebihi yang disimpan service |
| `pattern` + `message` | teks | ekspresi reguler dan pesan bila tidak cocok |
| `min`, `max` | angka, tanggal, jam, tanggal dan jam, daftar | nilai, hari (`2026-01-31` atau `today`), jam (`06:00` atau `now`), saat (`2026-01-31T06:00`), atau jumlah entri |
| `notBefore` | angka, tanggal | tidak boleh sebelum (atau di bawah) field ini, yang ada di sebelahnya. Tanggal dan jam bisa dibandingkan dengan tanggal |
| `order` | objek | field di dalamnya, dari yang paling awal |
| `uniqueBy` | daftar | yang membedakan satu entri dari yang lain; relasi memakai `.id` |
| `unique` | teks milik record sendiri | nilai yang sudah dipakai record lain: `warning` ditanyakan sebelum menyimpan, `error` ditolak dan dijamin database (unique index dari generator Go, lewat `layouts` di `tmfoda.yaml`) |

- `false` pada `notBefore`, `order`, atau `uniqueBy` mematikan aturan bawaannya.
- Aturan yang tidak cocok dengan jenis field-nya ditolak saat scaffold, dev, dan build. Jenis setiap field ada di `inputs` pada `spec/layout.names.json`.
- Layout awal memberi `unique: warning` pada `name`, dan pada `callback` di Event Hub (`uniqueFields` di `registry/layout-groups.yaml`).
- Nama dibandingkan secara utuh, tanpa membedakan huruf besar/kecil dan spasi ganda. Bila service tidak menjawab dalam 5 detik, penyimpanan tetap berjalan. Dua orang yang menyimpan pada saat yang sama tetap bisa menghasilkan nama kembar; dengan `unique: error` dan service Go, database menolak yang kedua dan pesannya muncul di field itu.
- Saat edit, field yang tidak diubah tidak diperiksa. Data lama yang melanggar aturan baru tidak menghalangi perubahan lain.
- Logikanya fungsi biasa di `src/resource/rules.ts` dan `src/resource/twins.ts`.

## Berpindah halaman

**Alamat menyimpan keadaan.** Refresh, Back, bookmark, dan tautan untuk rekan membuka hal yang sama:

| Alamat | Isi |
|---|---|
| `/product-offering?q=fiber&page=2&size=25&sort=-lastUpdate` | list: pencarian, halaman, jumlah baris, urutan |
| `…&filter.name=home&filter.lastUpdate=2026-12-01..2026-12-24&is.lifecycleStatus=Active` | filter: mengandung, rentang tanggal, sama dengan |
| `/product-offering/new` | form baru |
| `/product-offering/<id>?tab=pricing` | record dan tabnya; `&item=<id>` untuk record bertingkat |
| `/product-offering/<id>/edit` | form edit |

- Kembali dari record membuka list seperti saat ditinggalkan, juga setelah refresh. Isi alamat yang tidak dikenal diabaikan.
- Web server harus mengirim `index.html` untuk alamat yang bukan file. Vite melakukannya sendiri di `dev` dan `preview`.
- Di dalam aplikasi lain (federation), alamat milik aplikasi itu. Keadaan halaman disimpan di memori, dan relasi tampil sebagai teks biasa.

**Form yang belum disimpan** ditanyakan dulu sebelum ditinggalkan, lewat jalan mana pun: Cancel, Escape, Back, menu, atau menutup tab.

**Setelah membuat record**, record itu langsung dibuka. `form.afterCreate: list` kembali ke list-nya.

**Relasi ke API yang sama** di halaman record adalah tautan ke halamannya.

**Bila data tidak bisa dibaca**, halaman menyebut sebabnya dan langkah berikutnya. "Try again" hanya tampil bila mencoba lagi ada gunanya, jadi tidak untuk data yang tidak ada atau tidak boleh dilihat. Refresh yang gagal tidak menghilangkan data yang sudah tampil.

**Keyboard dan layar sentuh.** Semua alur bisa tanpa mouse: Tab pertama melompati menu, fokus pindah ke judul halaman baru, ke field pertama yang salah, dan kembali ke tombol asal setelah dialog ditutup. Kalender memakai tombol panah, Page Up/Down, Escape, dan Delete. Di layar sentuh, tombol kecil punya area sentuh yang lebih besar.

Semua teks app ada di `src/text.ts`, kecuali teks milik resource (di spec) dan halaman info API.

Kodenya: `src/resource/place.ts` (di mana pengguna berada), `address.ts` (tempat ⇄ alamat), `src/RoutedPlace.tsx`, dan `src/resource/MemoryPlace.tsx`.

## Login dan hak akses

Ada dua cara masuk. API TMF memakai SSO di gateway. App dari YAML domain yang punya `access.login` memakai loginnya sendiri.

- **Browser tidak memegang kunci.** Dengan SSO, gateway meneruskan token ke service Go. Dengan login sendiri, sesinya berada di cookie yang tidak bisa dibaca script. Saat development, `API_KEY` di `.env.local` ditambahkan oleh dev server Vite; nama tanpa awalan `VITE_` tidak pernah masuk ke hasil build.
- **Hak akses datang dari service.** Dengan `--backend go`, aplikasi bertanya ke `GET /access` (`api.access` di spec), lalu menyembunyikan menu, tombol, dan blok Overview yang tidak diizinkan (`src/service/access.ts`, `src/resource/permitted.ts`). Service tetap memeriksa setiap permintaan. Backend tanpa endpoint itu dianggap mengizinkan semua.
- **Sesi habis (401)** memunculkan dialog login ulang di tab baru (`src/components/SessionDialog.tsx`). Isian form tetap ada, dan aplikasi lanjut sendiri saat pengguna kembali.
- **Izin yang berubah** langsung berlaku: bila service menolak sesuatu, aplikasi bertanya lagi ke `/access`, lalu tombol atau halamannya hilang tanpa login ulang.
- **Nama record terkait** menjadi tautan hanya bila halamannya boleh dibuka orang itu; selain itu teks biasa.
- **Syarat untuk gateway:** meneruskan `Authorization: Bearer`, dan menjawab 401 untuk `/tmf-api` saat sesi habis, bukan mengalihkan ke halaman login.

**Dengan login sendiri** (`app.api.session` di spec, `SESSION` di `src/app/env.ts`):

- **Halaman masuk** menggantikan seluruh aplikasi sampai orang masuk, lalu membuka alamat yang diminta. Kata sandi sementara harus diganti lebih dulu. Kodenya di `src/session`, dimuat hanya oleh app yang memakainya.
- **Sesi habis** ditangani di tempat: orang yang sama memasukkan kata sandinya di dialog, dan isian form tetap ada. Dua menit sebelum habis ada pertanyaan "Masih di sini?". Bila orang lain yang masuk, aplikasi dimuat dari awal.
- **Keluar** berlaku di semua tab. Tanpa koneksi, halamannya tetap ditutup, dan service diberi tahu begitu tersambung lagi.
- **Menu akun** di kanan atas: foto, profil, tampilan gelap, keluar. Di profil orang mengganti foto dan kata sandi, dan melihat role-nya.
- **Halaman role** punya tab hak akses (`src/access/MatrixPanel.tsx`): fitur di baris, Lihat sampai Ekspor di kolom, dan tombol yang diizinkan satu per satu.
- **Tinjauan akses** diputuskan langsung di daftar butirnya (`src/access/ReviewPanel.tsx`), yang menunggu pengguna itu lebih dulu. Peninjau diberi tahu di halaman awal (`src/access/ReviewsWaiting.tsx`), dan tombol untuk menutupnya baru ada setelah semuanya diputuskan.
- **Pengguna baru** belum bisa apa-apa tanpa role dan kata sandi. Halamannya menyebut mana yang masih kurang, dengan tombolnya (`src/access/Newcomer.tsx`).
- **Web server** app ini juga meneruskan `/tmf-api` ke service, karena tidak ada gateway di depannya. `deploy/nginx.conf` dan `deploy/README.md` app sudah disesuaikan.
- **Mencoba tanpa service:** `npm run dev:mock` memakai kata sandi `trial-password` untuk semua orang di contoh datanya.

## Portal: satu app untuk beberapa component

Sebuah solution (`specs/solutions/<nama>/solution.yaml`) mendapat **satu** app untuk semua component-nya: satu login, satu
menu, tautan dan pemilih antar-component. Aplikasi v1 di atas tidak berubah. Spec-nya `neudela-fe/v2`
(`schema/neudela-fe.v2.schema.json`), susunannya `neudela-layout/v2`.

| Bagian | Isi |
|---|---|
| `src/portal/fromModel.mjs` | model solution + `capabilities.json` tiap component → spec v2. Component YAML domain memakai pembuat v1 (`emitSpec.mjs`), component TMF memakai `component.mjs` |
| `src/portal/merge.mjs` | spec v2 sebagai satu app v1 dengan nama ber-component (`order.productOrder`), sehingga pemeriksa dan pembuat v1 dipakai lagi |
| `src/portal/files.mjs` | spec v2 → seluruh file app |
| `src/portal/joints.mjs` | potongan kecil file bersama yang berbeda di portal. Tiap teks harus ada tepat satu kali; bila tidak, generator berhenti |
| `template/parts/portal` | file yang hanya ada di portal: `src/portal/**`, `mock/`, `tools/portalBlocks.mjs`. Jangan menambah file portal di `template/files` |

Halaman memakai nama dari daftar kemampuan, misalnya `customer`. Letak aslinya di API
(`relatedParty[role=Customer].partyOrPartyRole`) hanya diketahui `src/portal/shape.ts`, yang membaca, menulis, menyaring,
dan mengurutkan. Atribut tanpa nama tidak tampil, dan nilainya utuh saat record diubah.

**Sebagai bagian dari solution.** `tmfgen solution generate <nama>` menulis app ini ke `results/solutions/<nama>/portal/`
(langkah `shared/solution/steps/portal.mjs`) bila `solution.yaml` punya `portal: { layout: portal.layout.yaml }`. File
layout itu milik Anda: bila belum ada, generate pertama menulis susunan awalnya di samping `solution.yaml`, dan sesudah itu
tidak pernah menimpanya. Salah tulis di dalamnya dilaporkan dengan baris dan perbaikannya. Yang juga milik Anda di folder
hasil: `src/custom/` dan `.env.local`; file lain yang diubah tangan menghentikan generate (`--force` menimpanya).
`tmfgen solution run <nama>` membangun `portal/dist` bila isinya berubah, dan pintu masuk aplikasi menyajikannya. Paketnya
tidak pernah diunduh diam-diam: `run` menyebut perintahnya (`npm ci --prefix …/portal`, sekali saja), dan `--no-portal`
menjalankan aplikasinya tanpa portal.

**Membuat record lewat pintu masuk.** Bila sebuah aksi `bff/v1` menulis aksi `create` sebuah halaman, form halaman itu
menjadi milik aksi itu: yang ditanyakan hanya `ask`-nya, dan yang dihitung (`compute`) tampil selama form diisi, ditanyakan
ke `POST /bff/do/<nama>?try=1` (`src/portal/Reckoned.tsx`). Syarat yang tidak terpenuhi tampil di isiannya. Pemilih sebuah
barang yang mendaftar record harga juga menyebut harganya, dan daftar rujukan seperti itu bisa diisi di form.

**Mengisi aplikasi sungguhan.** `examples.yaml` boleh punya `seed`: siapa yang memasukkannya, record halaman mana saja, dan
aksi pintu masuk apa dengan isian apa. `tmfgen solution run <nama> --seed` mengerjakannya lewat API, dengan hak orang itu,
jadi nomor, waktu, dan status diisi service dan prosesnya benar-benar berjalan. Mengulangnya tidak menggandakan apa pun.
`--seed people` hanya memasukkan orang yang bisa masuk. Perlu `SEED_PASSWORD` di `.env`. Kodenya di
`shared/solution/examples.mjs`.

**Beranda** memakai blok `metric`, `trend`, `breakdown`, `ranking`, `recent`, `todo`, dan `low`. Angkanya dihitung service
(`GET /<koleksi>/stats`), mengikuti rentang yang dipilih pengguna (7, 30, atau 90 hari), dan dibandingkan dengan periode
sebelumnya. Pilihannya di `template/parts/portal/tools/portalBlocks.mjs`, gambarnya di `src/portal/figures/`.

**Data tiruan** (`npm run dev:mock`) menjalankan semua component dalam satu program: satu login, satu matriks hak, dan
langkah tiap record. Isinya dari `specs/solutions/<nama>/examples.yaml`, dengan nama isian yang dipakai halaman. Tombol di
kiri bawah membuka "Keadaan contoh": ganti orang, matikan satu bagian, perlambat koneksi, isi 5.000 proses, jawaban orang
lain.

**Tugas dan proses** (aplikasi dengan orchestrator): `src/portal/tasks/` (Tugas saya, jumlahnya di menu dan judul tab,
pengganti saat berhalangan) dan `src/portal/runs/` (Semua proses, satu proses dengan garis waktu, gambar alur, dan
riwayat). Semua kalimat proses ada di `runs/codes.ts` (setiap kode `flow-api.md` bagian 4, 7, 8, dalam dua bahasa; dijaga
`portal-check`) dan `runs/words.ts`. Gambar alur (`RunPicture` dari `src/flow`) dimuat hanya bila bagian alur ada; tanpanya
garis waktunya tetap lengkap. Halaman record yang diproses alur (`PROCESSED` di `src/portal/components.ts`) mendapat baris
proses di atas tab dan form ubah, serta tab Proses (`runs/RecordTop.tsx`, lewat sambungan di `ResourceDetailPage` dan
`ResourceFormDialog`); Beranda mendapat blok `tasks` dan `attention` (`runs/RunBlocks.tsx`). Yang berhak menangani mendapat Ulangi, Lewati,
Batalkan, dan Alihkan beserta akibatnya (`runs/Act.tsx`), Mulai proses (`runs/Start.tsx`, juga di tab Proses sebuah record,
dengan record itu sudah terisi), dan keadaan mesin serta kejadian
yang gagal (`runs/Engine.tsx`). `mock/runs.ts` menjawab `/run`, `/task`, `/absence`, `/event`, dan `/engine` di alamat
orchestrator; `flow` dan `catalog` tetap milik `mock/flow.ts`. Proses contoh dibuat dari alur aplikasi
(`mock/processes.ts`, dari `src/portal/processes.mjs`) dan record contohnya, satu untuk setiap status, lalu berjalan seperti
mesin kecil: aksi butuh sesaat, persetujuan menunggu orang, jawaban memajukan prosesnya, record baru memulai proses. Uji
menyiapkan keadaan lewat `/__mock/runs` (`answer`, `late`, `start`, `cancel`, `many`, `put`, `failed`).

```bash
node fe-neudela/tools/portal-check.mjs              # statis; --update merekam golden/portal
node fe-neudela/tools/portal-mock-check.mjs         # data tiruan, tanpa browser
node fe-neudela/tools/neudela-typecheck.mjs --portal
node fe-neudela/tools/portal-e2e.mjs --part dasar   # browser; juga pesan, tugas, proses, tangani, record
node shared/solution/tools/portal-step-check.mjs    # langkah portal dari solution generate, tanpa Go

# aplikasi Penjualan sungguhan di PostgreSQL, dalam satu proses, dan dengan party dan stock terpisah.
# Isi databasenya dihapus, jadi namanya harus berakhiran _test
SOLUTION_TEST_DATABASE_URL=postgres://… node fe-neudela/tools/portal-live.mjs
SOLUTION_TEST_DATABASE_URL=postgres://… node fe-neudela/tools/portal-live.mjs --split
# satu bagian saja: contoh, masuk, jual, putuskan, batal, tangani, sesi. --port 4860 bila 4800 sedang dipakai
SOLUTION_TEST_DATABASE_URL=postgres://… node fe-neudela/tools/portal-live.mjs --part batal,sesi
```

Data uji di `golden/portal/penjualan` direkam dari aplikasinya sendiri (`tools/portalRecord.mjs`): halaman, data tiruan, dan
ujinya mengikuti yang benar-benar diberikan service. `shared/solution/tools/solution-example.mjs` menjaga keduanya tetap
sama; sesudah perubahan yang disengaja jalankan alat itu dengan `--update`, lalu `portal-check.mjs --update`. Hanya hak awal
tiap peran (`identity.grants`) yang milik ujinya.

## Kontrak dengan backend

Spec dibaca langsung dari OpenAPI di `documents/`, sama seperti generator Go. `shared/ir-cache` hanya dipakai bila folder
itu tidak ada. `fe-spec --backend` menentukan service hasil generate mana yang diikuti:

| | `go` (default) | `nest` |
|---|---|---|
| Resource nested (`/parent/{id}/child`) | halaman sendiri, di path datar `/child` | tab di halaman record parent |
| `createdDate` dan `lastUpdate` yang tidak ada di OAS | tidak dianggap ada | dianggap ada |
| `npm run dev:mock` | menjawab seperti service Go, termasuk error-nya | menjawab seperti service NestJS |

**Yang dikirim**

- Setiap atribut wajib punya input. Bila ada yang tidak bisa dibuatkan input, tombol create tidak dibuat dan alasannya tampil di output `fe-spec`.
- Relasi ke resource di API yang sama memakai koneksi dan kunci API milik app. Relasi ke API lain memakai `registry/ref-registry.yaml` dan env-nya sendiri; kunci API milik app tidak pernah dikirim ke sana.
- `version` tidak diminta karena diatur service, dan `lastUpdate` diisi otomatis setiap kali menyimpan. Keduanya diatur di `registry/field-policy.yaml`.
- Edit tidak menghilangkan data. Atribut yang tidak dikenal form, subtipe `@type`, dan referensi tanpa `id` dikirim kembali seperti aslinya.

**Yang diterima**

- Penolakan 400 dan 422 tampil di field yang bermasalah (`src/resource/serverErrors.ts`), atau di ringkasan form bila atributnya tidak punya field.
- Sebelum menyimpan edit, record dibaca ulang. Bila atribut yang sama sudah diubah orang lain, pengguna memilih versi mana yang dipakai.
- Bila service tidak menyimpan sebagian isian, pengguna diberi tahu field mana yang tidak tersimpan.
- GET diulang sekali setelah gangguan sementara atau 429. Setelah gangguan, POST, PATCH, dan DELETE tidak diulang, karena permintaan pertama mungkin sudah dijalankan.
- Halaman detail menampilkan semua atribut response sebagai teks biasa, bukan JSON (`src/resource/summarize.ts`).

**Menguji dengan service Go dan PostgreSQL.** Di `results/be-go/product-catalog-service`, salin `.env.example` menjadi `.env`,
lalu isi koneksi database dan `API_KEY`. Pakai database kosong, karena migrasinya membuat banyak tabel. Ujinya menghapus lagi
record buatannya, tetapi service Go hanya menandainya sebagai terhapus (`deleted_at`), jadi barisnya tetap ada di tabel. Setelah itu:

```bash
node fe-neudela/tools/neudela-go-live.mjs           # jalankan ujinya, lalu berhenti
node fe-neudela/tools/neudela-go-live.mjs --serve   # nyalakan service + portal sampai Ctrl+C
node fe-neudela/tools/neudela-go-live.mjs --sso     # portal hasil build di belakang gateway SSO tiruan, dengan peran
```

Kekurangan backend yang sudah diketahui dicatat di [docs/neudela-be-gap.md](docs/neudela-be-gap.md).

## Rincian

- **Runtime generik** (`fe-neudela/template/files/src/resource/`): halaman list, form,
  detail, dan hub digerakkan oleh `ResourceConfig` berbentuk data. Nilai dibaca lewat
  ekspresi `expr.ts` (`path`, `pick`, `count`, `join`, `plural`, `format`, ...).
  Generator hanya menulis data: `src/pages/<dir>/config.ts`, `src/app/*`
  (services, lookups, shell, summary Overview, icons, env, theme.css),
  `src/types/*`, dan `mock/seed.ts`.
- **Emitter**:
  - `fe-neudela/src/emitSpec.mjs` (IR → spec, plus override deep-merge/diff).
  - `emitApp.mjs` (spec → file per-app), `scaffold.mjs`, `validate.mjs` + `fe-neudela/schema/neudela-fe.schema.json`.
  - Printer deterministik `tsLiteral.mjs` / `yamlLiteral.mjs`.
- **Relasi = LOV ke API TMF pemiliknya.** Relasi ke resource di API yang sama dikenali sendiri; record tanpa
  `name` tampil dengan atribut teks lainnya. API lain diatur di `fe-neudela/registry/ref-registry.yaml`
  (tanpa database), dan ref yang tidak terdaftar tetap di-generate dengan `unresolved: true`.
  Bila service mati, tidak menjawab, atau belum dikonfigurasi, picker menampilkan pesan ramah dan form tetap terbuka.
- **Kontrol form** (create dan edit):
  - teks / textarea / url; tanggal (`NeuronDatePicker`, dikirim ISO 8601); enum (`NeuronDropdown`, nilai OAS); boolean (`NeuronCheckbox` dalam satu grup, bukan toggle);
  - number (`as: number`, integer bila `column.type` int) dan JSON (`as: json`, object/list, divalidasi);
  - relasi = **LOV async** (`LookupPicker`): ketikan dicari ke API pemilik entity, jadi entity di luar halaman pertama tetap bisa dipilih. Berlaku untuk list ref maupun ref tunggal (`*Ref` / `*RefOrValue`, mis. `Category.parent`), beserta atribut milik relasinya (mis. `role`, `relationshipType`). Di aplikasi dari YAML domain, pilihan yang bergantung pada isian lain ditanyakan ke service dan dikosongkan bila tidak cocok lagi (`choice`, `useChoice.ts`);
  - objek (TimePeriod `validFor`, Money, Quantity) menjadi satu **group**, juga di dalam item list. Objek opsional yang punya lebih dari 6 atribut atau berisi JSON tampil terlipat;
  - list entri, dengan **satu level list di dalam item** (mis. characteristic → characteristicValueSpecification). String tunggal sebuah entri wajib diisi; bila ada beberapa, hanya yang diwajibkan OAS.

  Field pendek tampil dua kolom. Detail menampilkan label enum, tanggal terformat, dan Yes/No.
- **Edit (PATCH)**: tombol Edit di header record dan menu baris membuka form yang sama.
  - Isinya field `_MVO` saja (`form.edit`), diisi otomatis dari record dengan membalik payload.
  - PATCH hanya mengirim atribut yang berubah: yang dikosongkan menjadi `null`, centang yang dihapus menjadi `false`, list dikirim utuh beserta atribut asli tiap itemnya, dan `@type` milik record tidak pernah dikirim.
  - Simpan tanpa perubahan tidak mengirim request.
- **Resource nested** (`/parent/{id}/child`, mis. TMF673 GeographicSubAddress) dengan `--backend nest`:
  - Muncul sebagai tab di halaman record parent: list lengkap (`ResourceListPage embedded`) yang live dari path nested-nya.
  - Bila parent meng-embed list yang sama, tab ini menggantikannya.
  - Baris membuka halaman record nested, dengan breadcrumb melewati parent.
  - Service-nya `nestedResourceService(path)`, terikat per parent.
- **Event Hub**: payload membawa `@type: Hub`. Dengan `--backend nest`, baris membuka record-nya (`GET /hub/{id}`). Service Go hanya menyediakan daftarnya, jadi di sana tidak ada halaman record.
- **Module Federation**: setiap app adalah remote `@module-federation/vite` (nama = `meta.name` sebagai identifier).
  - Build menghasilkan `remoteEntry.js` + `mf-manifest.json`, dengan setiap halaman `src/exposes` sebagai expose.
  - react / react-dom / neudela dibagi sebagai singleton.
  - Host boleh menyerahkan siapa yang masuk, haknya, dan alamat halamannya lewat properti `host` (`src/federation/host.ts`); begitulah portal sebuah solution memakainya (`portal.remotes`).
  - App yang ditampilkan dari situs lain dibangun dengan `BASE_PATH` berisi alamat lengkapnya, misalnya `https://pembelian.example.com/`.
  - `results/fe-neudela/neudela-lab/e2e/mfe-host.mjs` me-mount semua expose di host Vite terpisah.
- **Id tanpa `*Ref` (mis. `sourceSystemId` TMF642)** tidak bisa dibuatkan LOV. Yang boleh
  diketik manual ditentukan oleh `fe-neudela/registry/field-policy.yaml`, bukan di-hardcode:
  - `default: required | all | none`, plus daftar `allow`/`deny` per `Resource.atribut`;
  - bisa diganti per run dengan `fe-spec --field-policy <yaml>`.
  Field yang lolos ditandai `manualId: true` dan diberi helper text. Validator menolak input
  id tanpa tanda itu. `id`/`uuid`/`href` milik resource sendiri tidak pernah diketik.
- **Batas desain (disengaja).** Generator tidak membuatkan input untuk hal-hal berikut, dan memberi peringatan saat `fe-spec`:
  - list yang bersarang lebih dari satu level;
  - objek atau list yang skemanya kosong di OAS, sehingga tidak diketahui isinya (mis. `ProductSpecification.targetProductSchema` di TMF620, `IotDevice.category` di TMF908);
  - id yang tidak diizinkan field policy.

  Field ini tetap tampil di detail, dan nilainya tidak berubah saat record diedit. Resource read-only (tanpa create/delete) mendapat halaman tanpa tombol create/delete.
- **Gate statis**, semuanya di `fe-neudela/tools/` dan masuk `check-all`:
  - `neudela-upgrade-check.mjs`: `fe-gen emit` ke app yang sudah ada, dan teks spec yang tidak bisa keluar dari tempatnya.
  - `neudela-nginx-e2e.mjs`: portal di nginx sungguhan, di `/` dan `/catalog/`; pelanggaran CSP dan permintaan ke situs lain dianggap gagal.
  - `neudela-yaml-sync.mjs` (`--write`): styles ⇄ CSS lab, token ⇄ neudela, paket template ⇄ lab, `emitApp` ⇄ lab.
  - `fe-neudela-golden.mjs` (`--update`): determinism, golden, golden == lab, dan penolakan input yang salah.
  - `neudela-coverage.mjs`: di semua spec TMF, setiap atribut wajib punya input dan setiap atribut response tampil. Pengecualian beserta alasannya ditulis di file itu.
  - `neudela-runtime-check.mjs`: kode app sendiri dijalankan pada record contoh dari semua spec, untuk isi request, edit tanpa kehilangan data, error yang kembali ke field-nya, setiap aturan isian, pencarian nama kembar, serta baris, syarat tampil, kontrol, hitungan Overview, dan alamat setiap halaman. Tema diuji dengan 336 warna utama di mode terang dan gelap.
  - `neudela-layout-check.mjs` (`--update`): layout awal untuk semua IR di cache, penolakan layout yang salah (susunan, syarat, kontrol, aturan), skema untuk editor, kepemilikan file, dan portal TMF620 == hasil generate.
- **Gate build**, lewat `check-all --neudela-build`:
  - `neudela-typecheck.mjs`: app dari setiap spec TMF lolos kompilasi, sekitar 35 detik. Untuk spec yang ditulis tangan: `--spec <yaml>`.
  - `fe-neudela-build.mjs [--e2e] [--only tmf620,layout]`: build dan uji browser untuk tmf736, tmf673, tmf620, tmf642, dan `layout` (`specs/fe-neudela/tmf620.*`). Tiap build juga dicek sebagai remote federation (`remoteEntry.js`, exposes, shared).
  - Pada app TMF736 dijalankan E2E lab: `lab-full`, `overview-lookups`, `mfe-host`, `lookup-search`, `hub-detail`, `edit-form`. Screenshot-nya dibandingkan per piksel terhadap baseline lab, dengan jam yang dibekukan.
  - E2E per app lainnya:
    - `neudela-controls-e2e.mjs` di TMF642: tanggal / enum / boolean / ref tunggal wajib;
    - `neudela-controls2-e2e.mjs` di TMF620: number / JSON / ref tunggal / value object / list bertingkat + edit;
    - `neudela-nested-e2e.mjs` di TMF673: resource nested;
    - `neudela-layout-e2e.mjs` di `layout`: menu, kolom, form bertab, tab gabungan, dan perubahan `layout.yaml` saat app berjalan (termasuk `rules`, `controls`, `showWhen`, record tanpa tab, dan `src/custom`);
    - `neudela-forms-e2e.mjs` di `layout`: dialog atau halaman untuk form setiap ukuran di 1440, 768, dan 390 px, dialog yang membesar, jam dan tanggal di beberapa zona waktu, skala, daftar pilihan, ukuran area sentuh, dan app berbahasa Indonesia;
    - `neudela-theme-e2e.mjs` di `layout`: kontras semua teks di layar untuk lima tema, terang dan gelap, lalu sudut, kepadatan, font, komponen, token, dan pesan kesalahannya;
    - `neudela-contract-e2e.mjs` di `layout`: isi request, penolakan, konflik, dan isian yang tidak disimpan service;
    - `neudela-rules-e2e.mjs` di `layout`: nama dan entri ganda, batas isian, dan periode;
    - `neudela-arrange-e2e.mjs` di `layout`: Overview dan tujuannya, kolom di tiap lebar, field yang bergantung pada field lain, kontrol dan nilai awal, serta kartu;
    - `neudela-journey-e2e.mjs` di `layout`: refresh, Back, dan tautan di setiap jenis alamat; form yang ditinggalkan; data yang tidak bisa dibaca; seluruh alur dengan keyboard; dan ukuran area sentuh di ponsel. Empat uji terakhir juga dipakai `neudela-go-live.mjs`; pembantunya di `e2eKit.mjs`.
