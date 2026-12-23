# be-nest: generator backend NestJS

Generator kode deterministik untuk komponen TM Forum ODA: membaca spec TMF
OpenAPI/Swagger lalu menghasilkan backend NestJS + TypeORM yang siap jalan
(entity, DTO, controller, service, hub/listener, event) — tanpa LLM di jalur
generate-nya, jadi input yang sama selalu menghasilkan output yang sama persis.

Panduan ini mencakup semuanya dari "saya punya spec komponen TMF" sampai "saya
punya backend yang jalan dan berhasil di-build": apa yang perlu disiapkan,
bagaimana pipeline-nya bekerja, referensi CLI lengkap, dan pengecekan yang harus
dilakukan sebelum mempercayai hasilnya.

## 1. Prasyarat

- **Node.js 18+** (repo ini dikembangkan dengan Node 22) dan **Yarn 1.x**
  (servis hasil generate adalah Yarn workspace yang di-pin ke `yarn@1.22.22`).
- Setup sekali di awal, di dalam `generators/`:

  ```bash
  cd generators
  npm install
  ```

- Semua contoh di bawah memakai wrapper `tmfgen` di root repo (`./tmfgen` di
  bash/git-bash, `tmfgen` di cmd/PowerShell). Wrapper ini cuma memanggil
  `generators/shared/cli.mjs` — tidak butuh instalasi tambahan, jalan langsung dari
  root repo manapun kamu berada. Kalau lebih suka cara lama, `node
  generators/shared/cli.mjs <perintah> ...` tetap berfungsi sama persis.

- File `generators/tmfgen.config.json` yang menunjuk ke lokasi hasil generate:

  ```json
  {
    "targets": { "be-nest": "../results/be-nest" },
    "overrides": {}
  }
  ```

  - `targets.be-nest` — setiap `--name <service>` di scaffold/emit akan di-resolve
    relatif ke direktori ini (path-nya relatif terhadap file config). Bisa di-override per-perintah dengan
    `--target-root`.
  - `overrides` — override IR khusus per-komponen (jarang dibutuhkan; diskusikan
    dulu sebelum memakainya).
  - `portRange` (opsional, jarang perlu diisi) — range fallback yang dipakai
    HANYA kalau identity port komponen (lihat §4) sudah dipakai servis lain,
    atau `tmfNumber`-nya gagal diturunkan dari spec. Kalau tidak diisi,
    generator sudah punya default `[3026, 3099]` bawaan di kode.

## 2. Menyiapkan input: folder komponen TMF

tmfgen membaca langsung dari struktur `documents/<tmfNNN>/<versi>/` yang sudah
dipakai di workspace ini. Arahkan langsung ke salah satu folder versi ini
sebagai argumen posisional (tidak perlu nama flag):

```
documents/tmf736/5.0.0/
├── openapi/
│   └── TMF736-Revenue_Sharing_Algorithm_Management-v5.0.0.oas.yaml   ← wajib
├── userguide/
│   └── TMF736_..._userguide.pdf   atau  .md                          ← opsional
├── conformance/                                                      ← tidak dibaca tmfgen
└── postman/                                                          ← tidak dibaca tmfgen
```

Ketentuan:

- **File OpenAPI/Swagger adalah satu-satunya input wajib.** Boleh `.yaml`,
  `.yml`, atau `.json`. Kalau ada beberapa file mirip-spec di dalam `openapi/`,
  tmfgen mengambil yang urutan alfabetnya paling awal dan melewati file yang
  namanya mengandung `postman` — kalau ini ambigu, arahkan langsung ke file
  spec-nya (bukan folder komponen) sebagai argumen posisional, atau pakai
  `-s <path pasti>` / `--spec <path pasti>` secara eksplisit.
- **User guide Markdown bersifat opsional dan hanya menambah.** Kalau ada
  `userguide/*.md`, tmfgen akan menggabungkannya untuk pengayaan yang tidak ada
  di spec. **PDF** user guide (deliverable normal dari TM Forum) **tidak**
  di-parse otomatis — kalau ada detail spec-vs-dokumen yang ingin ikut
  dipertimbangkan, konversi bagian relevannya ke `.md` dulu, atau pass eksplisit
  lewat `-m <path>` / `--md <path>`.
- **`conformance/` dan `postman/` tidak dipakai oleh generator.** Keduanya baru
  relevan nanti saat conformance-testing API hasil generate — bukan saat proses
  generate. Lihat §7 untuk alasan kenapa spec OAS saja tidak cukup untuk
  menjamin conformance.
- Sebelum generate komponen *baru*, pastikan dulu file spec-nya bisa dimuat
  dengan bersih. Beberapa spec vendor punya `$ref` yang tidak bisa diresolusi
  (tmfgen akan bilang dengan jelas lalu keluar, bukan menebak-nebak):

  ```bash
  ./tmfgen ir documents/tmf736/5.0.0
  ```

  Ini juga cara tercepat untuk melihat pratinjau apa yang akan digenerate
  (resource, operasi, field wajib, sub-entity, house filter) tanpa menulis kode
  apa pun — baca seluruh ringkasannya sebelum scaffold.

## 3. Pipeline

```
   ir        →       scaffold        →         emit          →   (opsional) inject
(pratinjau,    (kerangka servis baru,   (entity/DTO/             (sisipan bedah ke
 tanpa kode)    dijalankan SEKALI        controller/module,        servis hand-written
                per servis)              aman dijalankan ulang)    yang sudah ada)
```

- **`ir`** — mem-parsing spec menjadi intermediate representation milik tmfgen
  dan mencetak ringkasan yang mudah dibaca manusia. Menulis
  `ir-cache/tmf<N>-<versi>.ir.json` untuk keperluan inspeksi/debug. Tidak ada
  kode backend yang disentuh.
- **`scaffold`** — membuat direktori servis baru dari nol: `package.json`,
  `main.ts`, kerangka `app.module.ts`, `.env.example`, filter/guard umum,
  wiring database. **Menolak berjalan kalau direktori target sudah ada** — ini
  langkah sekali-jalan per servis.
- **`emit`** — menggenerate entity, DTO, controller, service, wiring
  hub/subscription dan listener untuk setiap resource di dalam spec, ke servis
  yang sudah di-scaffold. **Aman dijalankan berulang kali**: file hasil generate
  selalu ditimpa ulang (memang itu tujuannya — menjalankan ulang setelah spec
  atau generator berubah harus langsung bisa dipakai), tapi ada beberapa titik
  hand-edit yang ditulis sekali saja dan tidak pernah disentuh lagi (lihat §6).
- **`inject`** — proses emit yang sama, tapi diarahkan ke servis hand-written,
  bukan servis milik generator, lewat deteksi + rencana dry-run yang harus
  eksplisit di-`--apply`. Pakai ini hanya kalau menambahkan komponen TMF ke
  servis NestJS yang sudah ada dan dikelola manual, yang bukan buatan tmfgen.

## 4. Alokasi port

Setiap servis hasil generate mendapat port default yang diturunkan dari nomor
TMF-nya: **`3` + nomor TMF**. TMF736 → `3736`, TMF622 → `3622`, dan seterusnya.
Ini adalah *default yang tertanam di `.env.example` dan fallback `{{PORT}}` di
`main.ts`* — selalu bisa di-override dengan mengisi `PORT` di `.env` asli
servisnya.

Urutan resolusi saat menjalankan `scaffold`:

1. `--port <n>` — eksplisit, selalu menang (akan error kalau sudah diklaim
   servis lain yang sudah di-scaffold di bawah `targets.be-nest` yang sama).
2. **Identity port** (`3<nomorTmf>`) — dipakai otomatis kalau masih bebas.
3. Port bebas pertama di `portRange` (dari `tmfgen.config.json` kalau diisi,
   atau default bawaan `[3026, 3099]` di kode kalau tidak) — hanya dipakai
   kalau identity port-nya bentrok dengan servis lain yang sudah ada, atau
   `tmfNumber`-nya tidak bisa diturunkan dari spec.

Output konsol `scaffold` selalu menyebutkan port mana dari tiga opsi di atas
yang dipakai dan alasannya — baca, jangan diasumsikan sendiri.

## 5. Resep CLI yang umum dipakai

Dijalankan dari mana saja di repo lewat wrapper `./tmfgen` (root repo). Ganti
path komponen sesuai kebutuhan; path folder komponen bisa relatif terhadap
direktori kerja kamu saat ini.

Setiap perintah punya bentuk pendek `tmfgen <perintah> <target> [opsi]`, di
mana `<target>` adalah argumen posisional pertama (folder komponen atau file
spec) — tidak perlu ditulis `--component`/`--spec` lagi kecuali kalau ambigu.
Kalau butuh flag lain, semua yang sering dipakai sudah punya alias pendek:
`-n` (`--name`), `-r` (`--target-root`), `-m` (`--md`), `-p` (`--port`),
`-q` (`--quiet`), `-a` (`--apply`). Lihat `tmfgen <perintah> --help` untuk
daftar lengkap.

### Servis baru, satu komponen

```bash
tmfgen scaffold documents/tmf736/5.0.0
tmfgen emit     documents/tmf736/5.0.0
```

`scaffold` menurunkan nama direktori servis dari spec-nya
(`revenue-sharing-algorithm-service` untuk TMF736); override dengan
`-n <dir>`/`--name <dir>` kalau mau nama lain. `emit` harus menyasar pasangan
`--name`/`--target-root` yang persis sama dengan yang dipakai `scaffold`.

### Servis baru, beberapa komponen dalam satu servis

Scaffold sekali (dari komponen *pertama*), lalu `emit` setiap komponen ke
dalamnya:

```bash
tmfgen scaffold documents/tmf673/4.0.0 -n geographic-service
tmfgen emit     documents/tmf673/4.0.0 -n geographic-service
tmfgen emit     documents/tmf674/4.0.0 -n geographic-service
tmfgen emit     documents/tmf675/4.0.0 -n geographic-service
```

Setiap `emit` mendaftarkan komponennya ke `.tmfgen-manifest.json` di dalam
backend dan menggenerate ulang file wiring bersama (`app.module.ts`,
`entities.ts`, `event-types.ts`, `listener.controller.ts`) dari manifest yang
sudah lengkap — jadi jalankan `emit` setiap komponen ke servis yang sama sebelum
menganggap prosesnya selesai.

### Regenerate servis yang sudah ada setelah ada perubahan generator/template

`scaffold` menolak berjalan di atas direktori yang sudah ada, jadi ini
**bukan** cara untuk menerapkan perbaikan `main.ts`/template ke servis yang
sudah pernah di-generate. Ada dua opsi:

- **Jalankan ulang `emit` saja** — otomatis mengambil perubahan apa pun pada
  emitter entity/DTO/controller/service (`be-nest/emit/**`), karena file-file itu
  selalu ditimpa ulang. **Tidak** mengambil perubahan level-scaffold
  (`be-nest/templates/src/main.ts`, bentuk `.env.example`, kerangka `app.module.ts`).
- **Hapus direktori servis lalu `scaffold` + `emit` ulang dari nol** —
  satu-satunya cara mengambil perubahan scaffold/template. Ini akan membuang
  semua edit manual yang dibuat di luar titik hand-edit generator (§6), jadi
  cek dulu apakah ada edit semacam itu sebelum menghapus.

### Menambahkan komponen ke servis hand-written yang sudah ada

```bash
# 1. dry run — selalu cek ini dulu sebelum --apply
tmfgen inject /path/ke/servis-hand-written/backend documents/tmf679/5.0.0

# 2. terapkan setelah rencananya terlihat benar
tmfgen inject /path/ke/servis-hand-written/backend documents/tmf679/5.0.0 -a
```

`inject` mendeteksi konvensi host (kontrak event emitter, nama infra entity,
gaya listener, base path hub) dan langsung menolak — dengan alasan spesifik —
alih-alih menebak kalau ada yang tidak bisa dipastikan, misalnya host dengan
lebih dari satu kontrak event (pass `--host-emitter <ClassName>` untuk memilih)
atau host yang tidak punya barrel `entities.ts`.

## 6. Tempat menaruh logika custom

Jangan pernah mengedit file yang diawali `// GENERATED by tmfgen - DO NOT EDIT.`
— akan ditimpa diam-diam pada `emit` berikutnya. Ada dua titik ekstensi yang
didukung, keduanya ditulis sekali saja dan tidak pernah disentuh lagi setelah
itu:

- **`src/<resource>/<resource>.hooks.ts`** — `beforeCreate`, `beforeUpdate`,
  `afterFindOne`, dst. Taruh logika business-rule di sini (validasi di luar
  decorator DTO, field turunan, side effect).
- **`src/<resource>/<resource>.controller.extra.ts`** — dibuat sekali kalau
  belum ada; tempat untuk route tambahan hand-written di atas controller hasil
  generate.

## 7. Opsi yang memengaruhi bentuk hasil generate

Diberikan ke `emit`/`inject` (atau diset sebagai default di
`tmfgen.config.json`):

- `--ref-strategy table|flatten` (default `table`) — bagaimana referensi
  tunggal (bukan array) ke resource lain disimpan: `table` menormalisasi
  jadi baris/tabel tersendiri (default, sesuai golden reference); `flatten`
  mendenormalisasi jadi kolom dengan prefix di parent-nya.
- `--soft-delete roots|all` (default `roots`) — `roots` soft-delete hanya pada
  entity aggregate-root; `all` menambahkan `deletedAt`/`deletedBy`/
  `deletedReason` ke semua entity, termasuk sub-resource.

## 8. Memverifikasi hasil generate

Setiap generate sebaiknya diakhiri dengan build sungguhan, bukan cuma exit CLI
yang bersih:

```bash
cd <targets.be-nest>/<service>
yarn install
yarn build            # tsc lewat `nest build` — menangkap apa pun yang gagal typecheck
```

Untuk perubahan pada generator itu sendiri (template, emitter), jalankan
harness golden-snapshot dulu sebelum mempercayai hasil diff-nya:

```bash
cd generator
node be-nest/tools/golden.mjs             # verifikasi output saat ini terhadap snapshot tersimpan
node be-nest/tools/golden.mjs --update     # rekam ulang snapshot (cek dulu diff-nya sebelum ini!)
node be-nest/tools/golden.mjs --case tmf736-v5   # cuma satu case
```

Harness ini juga menguji determinisme: generate case yang sama dua kali harus
menghasilkan output byte-identik. Kalau perubahan template membuat outputnya
tidak deterministik (misalnya timestamp atau random ID yang bocor ke kode hasil
generate — bukan kode runtime), harness akan gagal hanya karena alasan ini.

## 9. Keputusan desain terkait conformance profile, dan fitur auto-version

### Field yang required di conformance profile tapi optional di OAS — disengaja

Generator menurunkan field *required* murni dari list `required:` schema OAS
itu sendiri, TIDAK dari tabel mandatory-attribute di conformance profile PDF
TM Forum — dan ini **keputusan desain, bukan bug**. Contoh nyata: conformance
profile TMF736 menandai `policy` dan `policy.@type` sebagai wajib (mandatory)
di `POST`, tapi list `required:` di schema OAS `PartyRevSharingAlgorithm_FVO`
cuma berisi `['@type', 'name']`, dan `PolicyRef_FVO` cuma mewajibkan `id`.
Field-field itu tetap ada di DTO hasil generate sebagai atribut **optional**:
diterima dan dikembalikan kalau client mengirimnya, tidak menghalangi request
kalau tidak dikirim. Alasannya:

- **OAS adalah kontrak teknis minimum**; conformance profile & SID adalah
  aturan main yang lebih lengkap (ekspektasi bisnis/fungsional), tapi
  keduanya tidak selalu sinkron satu sama lain pada dokumen resmi TM Forum
  sendiri.
- Memvalidasi lebih ketat dari OAS berisiko menolak request yang justru sah
  menurut spec teknis API, termasuk berisiko menolak request dari CTK sendiri
  kalau CTK mengirim payload minimal yang cuma memenuhi OAS.
- Fleksibel lebih aman daripada ketat di sini: menerima elemen tambahan yang
  dikirim client tidak merusak apa pun, sedangkan menolak elemen yang hilang
  padahal OAS tidak mewajibkannya bisa false-reject request yang valid.

Tidak ada mekanisme override untuk mengubah ini per-komponen — kalau memang
OAS sendiri hilang sebuah properti yang seharusnya ada (bukan cuma soal
required/optional, tapi propertinya benar-benar tidak dideklarasikan sama
sekali), itu perlu diperbaiki di file spec-nya, bukan ditambal di generator.

### Auto-version untuk atribut `version`

Untuk resource TMF ODA mana pun yang punya atribut bernama persis `version`
(di root ATAU di sub-resource, termasuk item di dalam array), generator
menghasilkan kode yang mengelola nilainya sendiri — client tidak pernah bisa
mengisinya lewat payload:

- **Create** (resource baru, atau item array yang tidak cocok dengan item
  lama manapun): `version` selalu dipaksa `"1.0"`.
- **Update** pada baris yang punya "state sebelumnya" untuk dibandingkan (PATCH
  root itu sendiri; ATAU, untuk sub-resource array yang di-delete+rebuild
  total setiap PATCH parent, sebuah item baru yang cocok dengan item lama
  lewat identity key alami — `id` client untuk sub-resource biasa, atau `id`
  yang tersimpan sebagai `refId` untuk reference-wrapper seperti `PolicyRef`):
  - **Major bump** (`"1.7"` → `"2.0"`) kalau ada field yang ada di `required:`
    OAS milik entity itu sendiri yang dihapus/di-null-kan/dikosongkan.
  - **Minor bump** (`"1.0"` → `"1.1"`) untuk perubahan lain apa pun pada field
    milik entity itu sendiri.
  - **Tidak ada bump** kalau tidak ada perubahan nilai sama sekali.
  - Diff hanya melihat field milik entity itu sendiri — perubahan di nested
    child/array di bawahnya tidak ikut memicu bump di parent.
- **Batasan yang disengaja**: entity `kind: 'ref'` (referensi tunggal/non-array
  yang dinormalisasi lewat `refToPlan`, mis. sebuah single `relatedParty`
  field) selalu dapat baris & PK baru setiap update, tanpa identity yang bisa
  dicocokkan — kalau entity semacam ini kebetulan punya kolom `version`,
  nilainya selalu `"1.0"`, tidak pernah di-carry-forward.

Karena field-nya cukup dideteksi lewat namanya, tidak ada opsi CLI/config yang
perlu diaktifkan — otomatis berlaku untuk komponen apa pun yang punya atribut
`version`.

### `@type`/`@baseType`/`@schemaLocation` immutable di PATCH, dan `href` di owned sub-resource

Dua gap yang sebelumnya tercatat di sini sudah diperbaiki di generator:
`@type`/`@baseType`/`@schemaLocation` sekarang tidak bisa diubah lewat PATCH
apa pun isi body-nya (berlaku generik untuk semua komponen), dan sub-resource
yang dimiliki langsung (owned, bukan reference-wrapper — mis. item
`actionVariable[]`/`conditionVariable[]` di TMF736) sekarang mendapat `href`
tersintesis di response (`.../{rootSegment}/{rootId}/{ownProperty}/{ownId}`,
identifier-shaped, bukan route yang benar-benar bisa di-dereference).

### PK sub-resource selalu surrogate, `id` client disimpan terpisah

Sebuah owned sub-resource (`kind: 'child'`) **tidak pernah** memakai `id` dari
payload sebagai primary key. PK-nya selalu `uuidv4()` baru, dan `id` yang
dikirim client disimpan di kolom `refId` lalu dikembalikan lagi apa adanya
sebagai `id` di response — jadi bentuk wire-nya tidak berubah.

Alasannya: `id` sub-resource TMF cuma unik **di dalam parent-nya**. Contoh dari
TM Forum sendiri: semua contoh TMF931 menomori `productOrderItem` sebagai
`"1"`, `"2"`, `"3"` per order. Waktu `id` itu dipakai sebagai PK, tiga order
yang masing-masing mengirim item `"1"` bertabrakan di satu primary key;
TypeORM membacanya sebagai "baris sudah ada" sehingga insert kedua jadi
**UPDATE** yang memindahkan FK item itu ke order terakhir. Hasilnya dua order
pertama kehilangan seluruh `productOrderItem`-nya dan gagal di validasi OAS
`minItems: 1` — bug yang tidak kelihatan sampai ada lebih dari satu instance.

Pemisahan ini persis pola yang sudah dipakai `refToPlan` untuk
reference-wrapper (`PolicyRef` dkk.), jadi entity `refLike` yang sudah punya
`refId` sendiri tidak ditambahi kolom kedua. Kalau client tidak mengirim `id`,
response tetap mengembalikan PK surrogate-nya, supaya `id` tidak pernah kosong.

### Referensi ke resource sibling: hanya yang required yang di-upsert

`many-to-one-resource` (FK ke resource lain di komponen yang sama) diperlakukan
berbeda tergantung `required:` di spec:

- **Required** — FK-nya tidak boleh null, jadi baris target ikut ditulis
  bersama aggregate-nya, termasuk referensi required milik target itu sendiri
  (TMF708 bersarang dua tingkat).
- **Nullable** — hanya di-attach lewat `{ id }`. `create()` memeriksa dulu
  apakah baris target benar-benar ada; kalau tidak ada, key-nya dibuang.
  Referensi ke baris yang tidak ada bukan referensi yang valid, dan
  membuatkan barisnya justru merusak resource lain: CTK TMF654 mengirim
  `bucket {id:"11"}` untuk bucket yang tidak ada, dan meng-upsert-nya menaruh
  baris kosong di listing `/Bucket` — 180 assertion gagal karena itu.

Konsekuensinya, urutan seeding mengikuti **referensi**, bukan urutan deklarasi
di spec: `seed.ts` mengurutkan resource secara topologis supaya target sebuah
referensi selalu di-seed lebih dulu (TMF936 mendeklarasikan ProductOffering
sebelum ProductSpecification padahal setiap offering mereferensikan
specification).

### `@type` pada proyeksi referensi sibling

Proyeksi referensi di response mengisi `@type` dengan nama **schema referensi**
yang dideklarasikan spec untuk properti itu (mis.
`OpenGatewayProductSpecificationRef`), sedangkan `@referredType` berisi nama
entity yang dituju. Schema v5 menandai `@type` required di setiap schema Ref
(dipakai sebagai discriminator), jadi tanpa itu response gagal validasi schema.
Kalau spec meng-inline entity penuh alih-alih Ref, nama schema itulah yang
dipakai; fallback-nya konvensi TMF `<Entity>Ref`.

### Filter list (TMF630): attribute style + JSONPath `filter=`

`GET /<resource>` bisa difilter pada **semua atribut resource**, tidak terbatas pada `name`, `q`
dan `id`. Ada dua gaya, dan keduanya bisa dipakai bersamaan (di-AND).

```
?filter=$[?(@.name=='Premium split')]                                  atribut resource
?filter=$[?(@.name=~/split/i && (@.description==null || @.@type!='X'))]
?filter=policy[?(@.name=='Roaming Settlement' && @.id=='pol-3')]       satu elemen list
?filter=conditionVariable[?(@.policyCondition.id=='pcond-002' && @.value=='100')]
?name=premium   ?q=gold   ?description=Gold partners   ?id=a,b   ?lastUpdate.gte=2026-09-01T00:00:00Z
?policy.name=Content&policy.id=pol-4                                   satu elemen list
?sort=-lastUpdate,name   (juga name:DESC)
```

**Grammar**
- Operator: `&& || ! ( )` dan `== (atau =) != < <= > >= =~`.
- Nilai: `'teks'`, `"teks"`, angka, `true`, `false`, `null`.
- `=~ /teks/` dan `/teks/i` berarti *contains*. Teksnya literal: karakter pola harus di-escape (`/1\.5/`), dan tidak ada mesin regex yang dijalankan.
- Semua kondisi di dalam satu `list[?( … )]` harus cocok untuk **elemen yang sama**.
- Beberapa `filter=` di-AND.
- Gaya atribut: `attr=v`, di mana koma berarti salah satu nilai; operator `.eq .ne .gt .gte .lt .lte`; `list.attr=v` berlaku per elemen.
- `name=` dan `q=` tetap berarti *contains*, tanpa membedakan huruf besar/kecil.

**Whitelist dari IR.** Tiap resource mendapat `src/<dir>/<dir>.filter.ts` (`emit/filterSchema.mjs`) yang berisi:
- atribut wire root dan tipenya;
- ref many-to-one;
- list one-to-many (satu tingkat), masing-masing dengan atribut dan ref-nya sendiri;
- `timestamps`: `createdDate`/`lastUpdate` milik generator, bisa difilter di `$` dan bisa di-sort;
- `reserved`: param parent pada nested route.

**Parameter gaya atribut** yang tidak dikenal resource (nama lain, atribut di luar whitelist, mis. `?depth=2`) **diabaikan**, sama seperti sebelum modul filter ada. Dengan begitu parameter tambahan dari klien atau CTK tidak pernah menggagalkan list. **`filter=` JSONPath** bersifat eksplisit, jadi atribut tak dikenal, sintaks salah, atau tipe nilai salah dijawab **400** dengan body TMF Error yang menyebutkan atribut yang bisa difilter. Nilai yang salah tipe untuk atribut yang dikenal (mis. `?count=abc` pada atribut angka) juga dijawab 400.

**Runtime: `common/filter`**
- Parser dan AST berada di `filter-parser.ts`.
- `filter-typeorm.ts` menerjemahkan setiap scope menjadi `e.id IN (subquery)` dengan parameter terikat. Akibatnya, baris join di response tetap utuh: filter pada `policy[]` tidak membuang policy lain milik hasil yang cocok.
- Pada SQLite, `LIKE` di-escape dan contains yang case-sensitive memakai `instr`; Postgres memakai `strpos`.
- `!=` ikut mencocokkan atribut yang kosong.
- Batas: 2000 karakter, 10 `filter=`, 30 kondisi, kedalaman 10.
- `sort` juga di-whitelist. Dulu nilainya masuk ke SQL tanpa dicek.

**Gate:** `be-nest/tools/filter-smoke.mjs` (live TMF736, ikut di `check-all --runtime`) dan unit test `test/common/filter.spec.ts` di setiap servis. FE neudela dan mock `dev:mock` memakai grammar yang sama.

### Angka desimal pasti (uang, kurs, persen): `numeric(p,s)`, bukan `float`

`type: number` biasa dan `format: float`/`double` tetap dipetakan ke kolom `float`. Untuk uang, `float` salah: `0.1 + 0.2 != 0.3`, dan aturan seperti "total harus sama dengan nilai proyek" membandingkan hasil penjumlahan. Karena itu, sebuah field `number`/`integer` menjadi kolom **`numeric(precision, scale)`** bila memenuhi salah satu syarat berikut (`shared/ir/typeMap.mjs`):

| Penanda di spec | Hasil |
|---|---|
| `format: decimal` (dipakai TMF sendiri, mis. TMF684 `weight`) | `numeric(18, 2)` |
| `x-db-precision: <p>` dan/atau `x-db-scale: <s>` | `numeric(p, s)`; yang tidak diisi memakai default 18 / 2 |
| `multipleOf: 0.0001` (tanpa `x-db-scale`) | scale diturunkan dari `multipleOf` (contoh ini → 4) |

- Nilai di luar rentang ditolak saat build IR: precision 1–1000 dan scale 0–precision.
- **Kontrak API tidak berubah.** Nilainya tetap `number` di JSON, karena TMF `Money.value` memang number.
- **Transformer.** Driver `pg` mengembalikan `numeric` sebagai string, jadi kolom diberi `transformer` yang mengubahnya ke number saat dibaca (`be-nest/emit/entity.mjs`). Penyimpanan dan agregasi SQL tetap pasti.
- **Hooks.** Hooks tulisan tangan yang menjumlah uang wajib memakai library desimal, bukan `+` pada number.
- **Spec tanpa penanda.** Spec yang tidak memakai penanda ini menghasilkan output yang sama byte per byte (golden tidak berubah).

## 10. Troubleshooting

- **`error: cannot load spec` / `$ref` tidak bisa diresolusi** — spec vendor-nya
  sendiri yang cacat (pernah terjadi di TMF685 3.0.0). Bukan bug generator;
  perbaiki spec-nya atau laporkan ke pihak yang membuatnya.
- **`error: <backendDir> not found — run tmfgen scaffold first`** — `emit`/
  `inject` dijalankan ke servis yang belum pernah di-scaffold (atau di-scaffold
  dengan `--name`/`--target-root` berbeda). Cek keduanya sama persis.
  Kalau memang sudah pernah di-scaffold di sesi sebelumnya lalu benar-benar
  hilang (terhapus, atau sesi/shell yang reset menghapus workspace yang belum
  tersimpan), harus `scaffold` lagi — ini akan menghilangkan semua edit manual
  di luar file `.hooks.ts`.
- **`error: <serviceDir> already exists`** — lihat §5, "Regenerate servis yang
  sudah ada."
- **`EBUSY: resource busy or locked` saat membersihkan direktori kerja
  (Windows)** — biasanya ada `node.exe` tersisa (bekas `nest start --watch`,
  atau server yang lupa dimatikan) yang masih memegang file handle. Cek
  `tasklist | grep node`, hentikan proses yang tersisa itu, coba lagi.
- **Dua servis berebut port yang sama** — `allocatePort` sudah memindai setiap
  `<service>/backend/.env`, `.env.example`, dan `main.ts` di bawah `targets.be-nest`
  sebelum mengalokasikan, jadi ini seharusnya cuma terjadi kalau ada port yang
  di-hardcode manual di luar jangkauan scan itu. Perbaiki nilai yang
  di-hardcode itu, bukan generator-nya.
