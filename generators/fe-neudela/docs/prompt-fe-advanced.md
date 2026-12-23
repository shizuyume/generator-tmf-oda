# Prompt: generator FE neudela tingkat lanjut

Salin mulai dari garis di bawah ke sesi baru, atau minta sesi yang berjalan mengerjakan file ini.
Fakta di bagian "Kondisi sekarang" diperiksa dari kode pada 2026-12-23.

---

Kembangkan generator frontend neudela (`generators/fe-neudela`) supaya satu set file YAML bisa mengatur posisi, gaya, dan komponen di seluruh aplikasi, dengan validasi dan pemakaian API yang benar terhadap backend Go. Hasilnya harus berlaku untuk TMF mana pun, bukan hanya TMF620.

Baca dulu: `AGENTS.md`, `generators/fe-neudela/README.md`, `generators/fe-neudela/docs/neudela-be-gap.md` (§3 dan §7).

## Tujuan

1. Developer bisa menyusun dan menata ulang halaman hanya dengan mengubah YAML, tanpa menyentuh kode React.
2. App hasil generate enak dipakai tanpa perlu dirapikan dulu.
3. Request yang dikirim dan response yang dibaca frontend sesuai dengan backend Go, dan kesalahannya tampil di tempat yang tepat.

## Kondisi sekarang

Yang sudah ada dan harus dipertahankan:
- Tiga lapis input: `<spec>.yaml` (data, dari IR), `<spec>.overrides.yaml` (teks dan data contoh), `<spec>.layout.yaml` (susunan, `neudela-layout/v1`, milik developer).
- Satu pemeriksa layout yang dipakai generator, `vite dev`, dan `vite build`: `template/files/tools/checkLayout.mjs`.
- Layout awal otomatis dari `registry/layout-groups.yaml`.

Celah pada pemakaian API:
- **A1.** `emitSpec.mjs` tidak pernah membaca `resourceRefs` dari IR. Akibatnya `ProductOffering.productSpecification` tidak ada di form maupun detail, dan atribut wajib berjenis ini hilang tanpa peringatan (G4b). Tombol create tetap muncul walau ada atribut wajib tanpa kontrol (G4c).
- **A2.** Backend Go menggabungkan semua kesalahan validasi dalam satu `message`, dipisah `"; "`, dengan path atribut, misalnya `policy[1].id must be a string`. Frontend menampilkannya sebagai satu toast. Nama field form (`policyItems`) juga berbeda dari nama atribut (`policy`).
- **A3.** Status yang artinya berbeda diperlakukan sama. Go membalas 409 untuk id yang sudah ada dan untuk record yang diubah bersamaan, dan 422 untuk referensi yang tidak ditemukan. 401, 403, 404, 429, 5xx, dan putus jaringan juga hanya menjadi toast.
- **A4.** `payload.ts` menganggap `false` sebagai kosong. Saat edit, mengubah boolean dari `true` ke `false` mengirim `null`, bukan `false`.
- **A5.** `service/resource.ts` menyusun `/${id}` tanpa `encodeURIComponent`.
- **A6.** Tidak ada batas waktu, pembatalan request, atau penanganan `Retry-After`. `searchLookup` tidak mengirim API key (G9).
- **A7.** IR punya `column.length`, tetapi form tidak membatasi panjang teks, dan DTO Go juga tidak memeriksanya. Pastikan apa balasan Go untuk teks yang terlalu panjang.
- **A8.** Mock `dev:mock` lebih longgar daripada backend (G16), sehingga kesalahan baru terlihat di backend sungguhan.

Celah pada duplikat:
- **D1.** Tidak ada validasi duplikat di mana pun. Kategori yang sama bisa dipilih dua kali dalam satu list.
- **D2.** Nama yang sudah dipakai record lain tidak diperingatkan. Di Go, `?name=` berarti *mengandung* (tanpa beda huruf besar/kecil), jadi tidak bisa langsung dipakai sebagai pemeriksaan sama persis.

Celah pada susunan dan gaya:
- **L1.** Area detail tetap (`top`, `main`, `aside`) dengan 4 jenis blok. Tidak ada baris/kolom bebas, aturan per ukuran layar, atau tampilan bersyarat.
- **L2.** Halaman Overview tidak bisa diatur, dan isinya informasi teknis API, bukan informasi untuk pengguna.
- **L3.** `app.theme.overrides` hanya menerima token bebas per mode terang/gelap, tanpa pemeriksaan nama, preset, kepadatan, atau pilihan font.
- **L4.** Jenis kontrol dan varian komponen tidak bisa dipilih dari layout. Komponen neudela seperti `NeuronRadio`, `NeuronTree`, `NeuronProgress`, dan `NeuronAvatar` belum dipakai.

## Yang dikerjakan

### Fase 1: kontrak API

- Dukung `resourceRefs` di form (LOV), detail, kolom opsional, dan filter. Atribut wajib yang tetap tidak punya kontrol membuat tombol create hilang, dengan alasannya di output `fe-spec`.
- Buat satu lapisan klien API yang menghasilkan error bertipe: `validation`, `conflict-exists`, `conflict-modified`, `missing-reference`, `unauthorized`, `forbidden`, `not-found`, `rate-limited`, `unavailable`, `network`.
- Petakan path atribut dari backend ke field form memakai konfigurasi `payload` yang sudah ada, termasuk indeks list. Pesan yang tidak bisa dipetakan tampil di ringkasan error, tidak pernah hilang.
- Untuk `conflict-modified`: isian pengguna tetap ada, dan tersedia pilihan memuat versi terbaru.
- Perbaiki A4, A5, dan A6. Batalkan request yang sudah tidak relevan. Jangan mengulang POST secara otomatis.
- Samakan mock dengan perilaku Go: bentuk error, 409, 422, aturan wajib, dan filter.

### Fase 2: validasi

Turunkan aturan dari IR (`required`, enum, format, `minItems`, panjang), lalu izinkan tambahan dari YAML:

```yaml
validation:
  name:
    maxLength: 100
    unique: { scope: resource, ignoreCase: true, severity: warning }   # warning | error
  categoryItems:
    uniqueBy: [category.id]          # tidak boleh ada dua item yang sama
  validFor:
    rule: { before: [startDateTime, endDateTime] }
```

- `uniqueBy` berlaku di semua list. Bawaannya aktif untuk list yang isinya satu referensi. Tandai item yang duplikat, bukan hanya listnya, dan sembunyikan pilihan yang sudah dipakai di picker.
- `unique` memeriksa ke API setelah pengguna selesai mengetik: pakai `filter=` JSONPath yang sama persis, abaikan record yang sedang diedit, dan jangan memblokir form bila API gagal.
- Pemeriksaan di frontend hanya bantuan, karena dua pengguna bisa menyimpan bersamaan. Jaminan sebenarnya butuh unique constraint di backend. Jangan menyebut data "dijamin unik".
- Cegah pengiriman ganda dari klik ganda atau Enter berulang.

### Fase 3: posisi dan komponen (`neudela-layout/v2`)

```yaml
pages:
  productOffering:
    detail:
      rows:
        - columns:
            - { span: { base: 12, lg: 8 }, blocks: [{ block: entity-rows, source: productOfferingPrice }] }
            - { span: { base: 12, lg: 4 }, sticky: true, blocks: [{ block: key-value, title: Status, items: [version] }] }
    form:
      sections:
        - key: composition
          title: Composition
          showWhen: { field: isBundle, equals: true }
          fields: [bundledProductOfferingItems]
      controls:
        lifecycleStatus: { control: radio }
        description: { control: textarea, minRows: 4 }
  home:
    rows:
      - columns: [{ span: 12, blocks: [{ block: metric, resource: productOffering, by: lifecycleStatus }] }]
```

- Baris dan kolom bebas di detail, form, dan Overview, dengan `span` per ukuran layar. Posisi tetap memakai grid, bukan piksel.
- `showWhen` untuk section, field, dan blok. Tentukan nasib nilai field yang disembunyikan, lalu dokumentasikan; field wajib yang tersembunyi tidak boleh membuat form buntu.
- `controls` hanya menerima kontrol yang cocok dengan jenis datanya. Pasangan yang tidak cocok ditolak pemeriksa.
- Daftar blok dan kontrol ada di satu registry (nama, properti, jenis data), sehingga menambah komponen tidak mengubah pemeriksa atau skema secara manual.
- Layout v1 tetap berjalan. Sediakan perintah untuk mengubah v1 menjadi v2.

### Fase 4: gaya

```yaml
theme:
  preset: neudela            # neudela | ocean | forest | mono
  primary: "#2563eb"         # skala warna terang dan gelap diturunkan otomatis
  density: comfortable       # compact | comfortable
  radius: md
  font: Inter
  components:
    button: { radius: full }
    table: { density: compact, striped: true }
```

- Gaya hanya lewat token dan pilihan yang terdaftar. Tidak ada CSS bebas di YAML.
- Pemeriksa menolak token yang tidak dikenal dan kontras teks di bawah WCAG AA, untuk mode terang dan gelap.

### Fase 5: pengalaman pengguna

- Setiap halaman punya keadaan kosong, memuat, gagal, dan tanpa izin yang jelas, masing-masing dengan langkah berikutnya.
- Overview bawaan menampilkan jumlah dan status data, bukan daftar endpoint. Info teknis pindah ke halaman terpisah yang bisa dimatikan.
- URL menyimpan halaman, filter, urutan, tab, dan record yang dibuka, sehingga refresh dan tombol Back bekerja.
- Peringatkan sebelum meninggalkan form yang belum disimpan, termasuk lewat menu.
- Bisa dipakai penuh dengan keyboard; fokus pindah ke kesalahan pertama; target sentuh cukup besar di ponsel.
- Teks memakai bahasa pengguna, bukan nama skema atau istilah API.

## Aturan

- Kerjakan per fase. Setiap fase selesai dengan semua gate lolos sebelum lanjut.
- Rancang di `results/fe-neudela/neudela-lab`, lalu sinkronkan ke template dengan `neudela-yaml-sync.mjs --write`. Jangan mengedit `template/files` atau portal secara langsung.
- App tanpa file layout harus tetap sama per piksel, kecuali perubahan yang disebut eksplisit di laporan.
- File milik developer tidak pernah ditimpa. Output harus deterministik.
- Relasi hanya dari LOV; pengguna tidak mengetik id, UUID, atau href. Tidak ada toggle di form. Satu tombol utama per konteks. Status tidak hanya dibedakan dengan warna.
- Jangan mengubah `generators/be-go` atau `generators/be-nest`. Kebutuhan perubahan backend dicatat di `docs/neudela-be-gap.md` dengan bukti.
- Hindari dependency baru. Bila perlu, jelaskan alasannya.
- Jangan commit kecuali diminta.

## Bukti selesai

- `node generators/shared/tools/check-all.mjs` dan `--neudela-build` lolos. Baseline screenshot saat ini basi karena tanggal; bekukan jam di pengujian dan rekam ulang setelah terbukti tidak ada regresi.
- Pemeriksa punya uji negatif untuk setiap aturan baru.
- Uji browser mencakup: error backend tampil di field yang benar (termasuk item list), dua jenis 409, 422, item duplikat, nama duplikat, `true` menjadi `false`, `showWhen`, layout per ukuran layar, serta tema terang dan gelap.
- Layout awal valid untuk semua IR di cache. Tiga TMF yang berbeda bentuknya (620, 622, 642) dibuka dan dilihat langsung.
- **Backend Go sungguhan:** jalankan CRUD, filter, dan semua error di atas terhadap `results/be-go/product-catalog-service`. PostgreSQL dan `.env` disiapkan user. Bila belum tersedia, laporkan sebagai belum diuji; hasil dari mock tidak menggantikannya.

## Laporan tiap fase

Tulis singkat: apa yang kini bisa dilakukan, contoh YAML-nya, apa yang terbukti dan bagaimana, serta apa yang belum diuji. Tanyakan ke user hanya untuk keputusan yang mengubah arah.
