# Kontrak: login, hak akses, aksi, form dinamis, dan file

Acuan bersama generator Go (`generators/be-go`) dan generator portal (`generators/fe-neudela`) untuk service yang dibuat dari YAML domain (profile `enterprise`). Perubahan di sini harus dilakukan di kedua sisi sekaligus.

- Skema YAML: `internal/domain/domain.schema.json`.
- Contoh kecil yang memakai semuanya: `internal/domain/testdata/inspection.domain.yaml`.
- Contoh nyata: `specs/be/operational-checklist.domain.yaml`.
- Aturan form yang diuji di Go dan di portal dengan data yang sama: `generators/shared/forms/vectors.json`.

Semua alamat di bawah relatif terhadap `/<basePath>`. **Koleksi** = segmen alamat sebuah resource (`user`, `checklist`). **Atribut** = nama field atau referensi di YAML.

## 1. YAML domain

### 1.1 Umum

```yaml
language: id                 # bahasa portal: id | en (bawaan en)
timeZone: Asia/Jakarta       # untuk tanggal di dalam nomor otomatis (bawaan UTC)
```

`label` boleh ada pada resource, field, collection, reference, dan aksi. `labels: { active: Aktif }` memberi nama pada nilai enum. `plural` memberi bentuk jamak pada resource. Tanpa label, portal memakai nama atributnya.

### 1.2 Field

| Kunci | Arti |
|---|---|
| `unique: true` | Tidak ada dua record hidup dengan teks yang sama (tanpa beda huruf besar/kecil dan spasi ganda) |
| `managed: true` | Hanya service yang mengisi. Diabaikan di POST dan PATCH; diisi oleh `initial`, `autoNumber`, atau aksi. Contoh data (`examples`) boleh mengisinya |
| `initial: <nilai>` | Nilai record baru bila klien tidak mengirimnya |
| `autoNumber: "CHK-{yyyy}{MM}{dd}-{0000}"` | Nomor dibuat service; berarti juga `managed`. `{0000}` urut per hasil bagian tanggalnya |
| `type: date` / `type: time` | Tanggal (`2027-01-31`) dan jam (`06:00`), disimpan sebagai teks yang diperiksa bentuknya |
| `type: file`, `accept: [image/jpeg]`, `maxSizeKb: 2048`, `public: true` | File milik record. Di JSON berupa alamat `/<basePath>/file/<id>`, hanya diubah lewat bagian 6. `public` = boleh dibuka semua yang sudah masuk |

**Diisi dengan yang membuatnya.** `initial: me` pada referensi ke pengguna (`access.login.resource`): bila permintaan tidak menyebutnya, service mengisi pengguna yang sedang masuk. Portal tidak menanyakannya, juga saat mengubah. Klien API tetap boleh menyebut orang lain, dengan batas data yang sama (403 `place`). Pilihan lain yang bergantung padanya (`same`) dihitung dari pengguna itu saat membuat, dan dari isi recordnya saat mengubah.

```yaml
- { name: employee, resource: AppUser, required: true, initial: me }
```

Nama `href` dan `tableName` dipakai service sendiri, jadi tidak bisa menjadi nama atribut (di dalam daftar: hanya `tableName`). Di `examples`, tanggal boleh ditulis tanpa tanda kutip.

Pada resource: `unique: [[name, building], [role, permission]]` untuk gabungan atribut dan referensi.

**Yang boleh dipilih.** Pada referensi, kunci berikut membatasi record yang bisa dipilih. Portal hanya menawarkan yang memenuhi semuanya, service menolak yang lain dengan 422, kode `choice`, di atribut itu.

```yaml
- { name: site, resource: Site, until: closedOn }                          # belum lewat; begitu juga from
- { name: room, resource: Room, where: { site: { same: site } } }          # di lokasi yang dipilih
- { name: version, resource: Version, where: { status: Published, sheet.status: active } }
- { name: area, resource: Area, where: { floor.building: { same: place.building }, floor: { same: floor } } }
- { name: contact, resource: Person, has: { resource: Placement, by: person, until: endDate, where: { site.region: { same: site.region } } } }
```

| Kunci | Arti |
|---|---|
| `where: { <jalur>: <nilai> }` | Atribut record yang dipilih bernilai ini. Jalur boleh melewati referensi |
| `where: { <jalur>: { same: <jalur> } }` | Record yang dipilih dan record yang sedang diisi menunjuk ke record yang sama. Jalur kedua dimulai dari referensi lain record yang sedang diisi |
| `from`, `until` | Atribut (`date` atau `datetime`) yang menyatakan sejak dan sampai kapan record itu berlaku. Kosong = tidak dibatasi; tanggal dihitung sehari penuh menurut `timeZone` |
| `has: { resource, by, from, until, where }` | Ada record lain yang menunjuk ke yang dipilih lewat `by` dan memenuhi syarat ini |

- Pembanding (`same`) yang belum diisi tidak membatasi apa pun. Bila sudah diisi tetapi jalurnya buntu, tidak ada yang cocok.
- Yang sudah dipilih sebelumnya tetap berlaku walau sekarang tidak bisa dipilih lagi. Bila pembandingnya berubah, `same` diperiksa ulang: memindahkan record ke gedung lain ditolak selama lantainya masih di gedung lama.
- Berlaku untuk pembuatan, PATCH, aksi, dan salinan. Contoh data (`examples`) tidak diperiksa.
- Dua pembatas berikut datang dari bagian lain, tanpa ditulis di referensinya: tempat dan jenis pekerjaan hanya yang terjangkau pemanggil (`visible`, 403 `place`), dan petugas sebuah form hanya yang bisa mengerjakannya di sana (`forms.who`, 422 `able`).

### 1.3 Akses

```yaml
access:
  login:
    resource: AppUser
    name: loginName              # teks unik
    display: name
    photo: photo                 # field type: file, boleh tidak ada
    active: { status: active }
  role:
    resource: Role
    active: { status: active }
    reach: dataScope             # own | scoped | all; boleh tidak ada
  grant:                         # siapa memegang role apa
    resource: UserAccessMapping
    user: user
    role: role
    from: startDate
    until: endDate
    reason: reason               # wajib diisi untuk pemberian berbentuk `all`; boleh tidak ada
  matrix:
    resource: RolePermission
    role: role
    feature: permission          # referensi ke resource fitur
    columns: { create: canCreate, read: canRead, update: canUpdate, delete: canDelete, approve: canApprove, export: canExport }
    buttons: { list: button, action: action }    # collection di baris matriks: tombol yang diizinkan satu per satu
    group: module                # atribut fitur untuk mengelompokkan baris
  features:                      # id record fitur -> kolom -> koleksi atau aksi
    prm-user:         { all: [user, userAssignment], buttons: [user.resetPassword, user.activate, user.deactivate] }
    prm-execution:    { read: [checklist], update: [checklist.start, checklist.fill, checklist.submit] }
    prm-verification: { read: [checklist], approve: [checklist.approve, checklist.revise] }
  place:                         # sejauh mana sebuah pemberian role berlaku; boleh tidak ada
    resource: DivisionBuilding
    when: scopeType
    forms:
      division_building:      { is: divisionBuilding }
      division_all_buildings: { where: { division: division } }     # atribut tempat: atribut pemberian
      building_all_divisions: { where: { building: building } }
      all_data:               all
  narrow: { resource: UserAccessDomain, grant: userAccessMapping, to: operationalDomain }   # boleh tidak ada
  keep: [prm-user, prm-role]     # selalu ada pengguna aktif yang boleh mengubah fitur ini
  review:                        # UAR; boleh tidak ada
    period: { resource: AccessReview, open: open, closed: closed, closedAt: closedAt, reviewer: reviewer, second: secondReviewer, narrow: [division, building, role] }
    item: { resource: AccessReviewItem, period: accessReview, grant: userAccessMapping, reviewer: reviewer,
            decision: decision, undecided: not_reviewed, fine: appropriate, note: note, decidedAt: decidedAt,
            person: userSnapshot, role: roleSnapshot, rights: permissionSnapshot, place: scopeSnapshot, work: assignmentSnapshot,
            indicators: { list: indicator, code: code }, followUp: followUpStatus, followUpNote: followUpNote }
    work: { resource: UserAssignment, user: user, place: divisionBuilding, from: startDate, until: endDate }   # boleh tidak ada
```

**Tinjauan.** Membuka periode membuat satu butir untuk tiap pemberian role yang berlaku milik pengguna aktif, dengan kata-kata seperti pada saat itu.

- Butir milik peninjau sendiri jatuh ke `second`. Tanpa itu periode ditolak: 409 `own-access`, dengan `errors` di atribut `second`. Peninjau yang tidak punya izin memutuskan ditolak dengan 422, kode `choice`.
- Aksi pada butir hanya untuk peninjaunya (`not-yours`). Keputusan selain `fine` wajib disertai `note`. Keputusan baru menggantikan yang lama beserta catatannya; `fine` menghapus tindak lanjutnya, selain itu `followUp` mulai dari nilai `enum` pertama.
- Sesudah periode ditutup, keputusannya tetap. Tindak lanjut masih bisa dicatat.
- `indicators` mengenal `no_active_assignment` (perlu `work`), `all_data_scope`, `executor_and_verifier`, dan `role_not_relevant`; yang dipakai hanya yang ada di `enum` atributnya.
- `item.work` berisi tempat kerja orang itu sekarang, dari `review.work`.
- **Ganti peninjau.** Aksi pada periode yang meminta (`ask`) atribut `reviewer`, dan bila perlu `second`, mengalihkan butir yang belum diputuskan. Pembagiannya sama seperti saat periode dibuka, termasuk penolakannya. Keputusan yang sudah ada tetap atas nama yang memutuskan. Aksi ini harus `from: [<open>]` dan tanpa `to`.
- Bila aksi itu ada dan peninjau sebuah butir tidak bisa memutuskan lagi (nonaktif atau haknya dicabut), tindak lanjutnya boleh dicatat siapa pun yang punya hak aksinya, kecuali pemilik akses itu sendiri.

```yaml
actions:
  - { name: handOver, label: Ganti peninjau, from: [open], ask: [reviewer, { name: secondReviewer, optional: true }], reason: { label: Alasan } }
```

**Pemberian role.** Rujukan yang diminta bentuknya (`is`, atau semua yang ada di `where`) wajib diisi, begitu juga `grant.reason` untuk bentuk `all`: 400, kode `required`.

- `reach` role menentukan sejauh mana pemberiannya: `scoped` = record di tempat dan bidang pemberian itu, `own` = hanya yang milik sendiri di sana, `all` = semuanya. Record sendiri yang belum punya tempat tetap terlihat pemiliknya.
- Tidak ada yang mengubah aksesnya sendiri (`own-access`). Itu juga berlaku untuk memindahkan sebuah tempat ke dalam atau ke luar pemberian milik pemanggil.
- Selalu tersisa satu pengguna aktif yang bisa mengubah semua fitur di `keep`, lewat pemberian tanpa tanggal berakhir (`last-admin`).
- Mengganti nama login atau membuat kata sandi seseorang ditolak (`rights`) bila orang itu punya izin di fitur `keep`, selain melihat dan mengekspor, yang tidak dimiliki pemanggil atau yang jangkauannya lebih jauh.
- Pengguna yang tidak aktif lagi, atau dihapus, langsung kehilangan semua sesinya. Mengaktifkannya kembali tidak menghidupkan sesi lama.

**Isi `features`.** Kolom `create`, `read`, `update`, `delete` dengan sebuah koleksi memberi operasi itu atas koleksinya (`read` = `list` dan `read`). `all: [x]` sama dengan menulis `x` di keempat kolom itu. Kolom mana pun dengan `koleksi.aksi` memberi aksi itu. `buttons` memberi aksi yang harus diizinkan satu per satu di matriks.

**Di dalam solution** matriks ini juga memuat component lain; fiturnya dihitung generator, jadi tidak ditulis di sini (bagian 4).

**Batas data**, pada resource:

```yaml
visible: { own: assignee, place: divisionBuilding, kind: templateVersion.workType.operationalDomain }
visible: { as: checklist }       # terlihat bila record yang dirujuknya terlihat
```

`own` = jalur referensi ke pengguna, `place` = ke resource `access.place`, `kind` = ke resource yang dituju `access.narrow.to` (hanya bersama `place`). Tanpa `visible`, semua record terlihat oleh yang punya izin `read`; generator memperingatkan bila record itu menunjuk ke record yang dibatasi.

### 1.4 Aksi, riwayat, audit

```yaml
actions:
  - name: cancel
    label: Batalkan
    icon: Ban                    # nama ikon lucide
    tone: danger                 # brand | neutral | danger
    from: [Not Started, In Progress]   # nilai atribut status; tanpa ini: status apa pun
    to: Cancelled                # tanpa ini: status tetap
    ask: [cancelReason, { name: assignee, optional: true }]   # atribut record yang diisi pengguna
    reason: { label: Alasan, optional: false }                # alasan bebas, masuk riwayat dan audit
    set: { closedAt: now, closedBy: me, note: null }          # now | me | null | nilai
    confirm: Checklist yang dibatalkan tidak bisa dikerjakan lagi.
    done: Checklist dibatalkan.
  - { name: newVersion, kind: copy, label: Buat versi baru, from: [Published], set: { status: Draft, publishedAt: null },
      next: { versionNumber: checklistTemplate }, once: { status: Draft, by: checklistTemplate } }
history: { resource: StatusHistory, of: checklist, from: fromStatus, to: toStatus, at: occurredAt, by: actor, reason: reason, copy: { assignee: assignee } }
audit: false                     # pada resource: jangan dicatat
```

Di tingkat atas:

```yaml
audit: { resource: AuditLog, at: occurredAt, action: action, type: objectType, key: objectKey, name: objectNameSnapshot,
         reason: reason, by: actor, changes: { list: change, attribute: attribute, old: oldValue, new: newValue } }
```

Isi `changes` memakai kata yang dibaca orang, seperti pada saat dicatat: atribut dengan `label`-nya, nilai enum dengan `labels`-nya, referensi dengan nama recordnya. `action` dan `type` tetap kode; portal menampilkan labelnya.

Atribut yang ditanyakan sebuah aksi (`ask`) hanya bisa diisi saat record dibuat. Sesudah itu PATCH mengabaikannya, dan hanya aksi itu yang mengubahnya.

`initial: now` pada field `datetime` yang `managed` mencatat waktu record dibuat.

`editable: [Draft]` pada resource: `PATCH` dan `DELETE` hanya diterima pada status itu; pada status lain dijawab `409 status`, dan `GET …/actions` tidak menawarkannya. Tanpa kunci ini record selalu bisa diubah. Resource yang diisi lewat form sudah punya aturannya sendiri (1.5).

Atribut status adalah `status`, `state`, atau `lifecycleStatus`. Bila resource punya aksi yang mengubahnya, atribut itu harus `managed`.
`kind: copy` membuat record baru dari yang ini. `ask`, `reason`, `set`, dan `to` berlaku untuk salinannya. `next` mengisi nomor berikutnya di antara record dengan referensi yang sama. `once` menolak bila record seperti itu sudah ada (`problem: exists`); unique index menjaganya juga untuk record yang dibuat atau diubah tanpa aksi ini. Salinannya harus mendapat status itu lewat `set` atau `to`.

Kunci berikut hanya berarti di dalam solution (bagian 5); di service sendiri diabaikan:

```yaml
  - name: cancel
    undo: auto                   # auto (bawaan) | nama aksi kebalikannya | { never: <kalimat> }
    hint: Pemeriksaan yang tidak jadi dikerjakan.
    refusals: { status: Sudah tidak bisa dibatalkan }    # kalimat untuk kode penolakan aksi ini
    example: { record: ins-1, input: { cancelReason: Ditutup } }   # untuk uji tiap aksi; wajib bila aksi meminta isian
    retired: { since: 2027-01-01, instead: close }
```

Dua kunci lagi hanya ada di component sebuah solution. Service sendiri dengan `effects` ditolak saat generate, karena akibat yang diam-diam tidak terjadi lebih buruk daripada pesan.

```yaml
  - name: Delivery
    offers: [create]             # "Buat kiriman" menjadi aksi: isiannya atribut yang boleh dikirim; dibatalkan dengan menghapusnya
    actions:
      - name: receive
        from: [planned]
        to: received
        ask: [{ name: found, type: number, label: Jumlah yang diterima, min: 0 }]   # dengan type: bukan atribut, hanya untuk effects
        effects:                 # akibat di record lain, dalam transaksi yang sama
          - { do: add, record: goods, field: stock, amount: { from: ask.found }, from: [active], refuse: retired }
          - { do: create, resource: Movement, set: { goods: { from: goods }, delivery: { from: this }, quantity: { from: ask.found }, at: now } }
        refusals: { retired: Barangnya tidak dipakai lagi }
```

`effects` ditulis dan berarti sama dengan milik `behavior` (1.7). Bedanya hanya cara menulisnya ke record: seperti sebuah aksi, jadi atribut `managed`, riwayat, dan audit ikut. Di audit, record yang disebut permintaan dicatat dengan nama aksinya, record lain dengan `update` atau `create`. Yang tidak boleh diubah efek: record hak akses, tinjauan akses, riwayat, audit, dan record yang perubahannya melepas pekerjaan orang. Hak atas aksi mencakup akibatnya; batas data pemanggil (`visible`) diperiksa pada record yang ia sebut. Aksi ber-`effects` tidak bisa `kind: copy`.

Rujukan `{ name: supplier, external: true, required: true }` menunjuk record component lain. `references` di `solution.yaml` menyebut component mana (`{ from: procurement.purchaseOrder.supplier, to: supplier.organization }`); tanpa itu `check` berhenti. Ia disimpan sebagai `{ id, name, href, @referredType }` seperti di API TMF, dan pemiliknya ditanya sebelum record disimpan. Aksi biasa tidak bisa menanyakannya; aksi ber-`effects` bisa.

`personal: true` pada field menandai data pribadi: riwayat proses tidak menampilkannya.

### 1.5 Form dinamis

```yaml
forms:
  - name: fill
    record: ChecklistInstance
    who: assignee                # hanya pengguna ini yang mengisi
    opens: availableAt           # boleh tidak ada, sama halnya due dan closes
    due: dueAt
    closes: cutoffAt
    place: [divisionBuilding, floor, area]     # tampil sebagai lokasi
    status: { open: Not Started, filling: In Progress, review: Pending Verification, revise: Revision Required, done: Completed }
    definition:
      resource: TemplateVersion
      by: templateVersion        # referensi dari record
      drafts: draftAllowed
      review: { verificationMode: single_level }     # perlu diperiksa bila atribut ini bernilai ini
      instruction: instruction
      lists: { sections: section, fields: field, options: option, files: allowedFileType, rules: rule, conditions: condition }
      publish:
        from: Draft
        to: Published
        needs: [name, formType, workType]
        ask: [changeNote]
        set: { publishedAt: now, publishedBy: me }
        replaces: { by: checklistTemplate, to: Superseded }            # versi yang berlaku sebelumnya
        activates: { ref: checklistTemplate, set: { status: active } } # hanya pada publikasi pertama
    round:     { resource: ChecklistSubmission, of: checklist, number: roundNumber, code: name, started: startedAt, saved: lastSavedAt,
                 submitted: submittedAt, by: executor, note: note, hash: contentHash,
                 copy: { divisionSnapshot: divisionBuilding.division.name, executorSnapshot: assignee.name } }
    answer:    { resource: ChecklistAnswer, of: checklistSubmission, field: fieldCode, value: value, many: { list: selectedOption, value: value },
                 hidden: notApplicable, at: filledAt, by: filledBy }
    photo:     { resource: ChecklistAttachment, of: checklistAnswer, name: fileName, type: fileType, size: fileSize, url: fileUrl, at: uploadedAt, removed: removedAt, by: uploadedBy }
    signature: { resource: DigitalSignature, of: checklistAnswer, url: imageUrl, at: signedAt, removed: removedAt, by: signer }
    decision:  { resource: Verification, of: checklistSubmission, what: decision, approve: approve, revise: request_revision, note: note, at: decidedAt,
                 by: verifier, level: level, fields: { list: flaggedField, code: fieldCode, note: note } }
```

Entri definisi memakai nama atribut ini:

| Daftar | Atribut |
|---|---|
| sections | `code`, `name`, `description` |
| fields | `code`, `sectionCode`, `type`, `label`, `content`, `placeholder`, `required`, `defaultValue`, `minValue`, `maxValue`, `unit`, `decimalPlaces`, `format`, `minFiles`, `maxFiles`, `maxFileSizeKb` |
| options | `fieldCode`, `value`, `label` |
| files | `fieldCode`, `mimeType` |
| rules | `code`, `action`, `targetFieldCode`, `targetSectionCode`, `conjunction` |
| conditions | `ruleCode`, `triggerFieldCode`, `operator`, `value`, `valueTo` |

Aksi yang tersedia dari `forms`: `start`, `fill`, `submit`, `approve`, `revise` pada koleksi record, dan `publish` pada koleksi definisi. Definisi hanya bisa di-PATCH selama statusnya `publish.from`. Recordnya hanya selama `open`; selama `filling` dan `revise` hanya `opens`, `due`, dan `closes` yang masih bisa diubah, dan sesudahnya tidak ada lagi (409 `status`). Aturan yang sama berlaku untuk file milik keduanya.

`who` boleh kosong. Orang yang ditetapkan harus aktif dan punya izin `fill` yang menjangkau record itu; kalau tidak, 422 dengan kode `able`. Ini juga diperiksa saat recordnya pindah tempat atau berganti form.

### 1.6 Pekerjaan yang tidak bisa dikerjakan atau diperiksa siapa pun

Tiga kunci di `forms[]`, masing-masing boleh tidak ada. Tanpa kuncinya, pekerjaan tetap atas nama petugasnya, tetap terbuka setelah waktunya habis, dan boleh direncanakan di mana saja.

```yaml
    release: { reason: Petugasnya tidak bisa mengerjakannya lagi., moved: true }
    expires: { to: Expired, reason: Batas akhirnya lewat dan belum dikirim. }
    checkers: { plan: { resource: TemplateAssignment, of: checklistTemplate, place: divisionBuilding, until: endDate } }
```

**`release`.** Pekerjaan yang belum dikirim atau dikembalikan (`open`, `filling`, `revise`) dilepas begitu petugasnya tidak bisa mengerjakannya lagi: `who` menjadi kosong, statusnya tetap. Yang sudah dikirim tidak berubah. `reason` masuk ke riwayat dan catatan audit (aksi `release`), atas nama orang yang melakukan perubahannya.

Pelepasan terjadi di transaksi yang sama dengan perubahan ini:

| Perubahan | Yang dilepas |
|---|---|
| Orangnya dinonaktifkan atau dihapus | semua pekerjaannya |
| Pemberian rolenya diubah, dicabut, atau dihapus | yang tidak dijangkau izin `fill`-nya lagi |
| Batasan `access.narrow` ditambah, diubah, atau dihapus | sama |
| Dengan `moved: true`, tempat kerjanya (`access.review.work`) berakhir atau dipindah | pekerjaannya di tempat itu, walau izinnya masih ada |

- `moved` hanya berlaku untuk orang yang pernah tercatat bekerja di tempat itu. Orang tanpa catatan tempat kerja di sana dinilai dari izinnya saja. Hari terakhir (`until`) masih dihitung bekerja. Aturan yang sama dipakai saat menawarkan petugas (`choiceFor`, bagian 5).
- Orang yang tidak bekerja di sana lagi juga tidak bisa ditetapkan di sana (`able`).
- Mengaktifkan atau memberi akses kembali tidak mengembalikan pekerjaannya.
- Penugasan dan pencabutan yang bersamaan saling menunggu, jadi tidak ada pekerjaan yang tertinggal di antaranya.
- Yang tidak dimulai oleh sebuah permintaan dilepas pada pemeriksaan berkala (di bawah), tanpa nama orang di riwayatnya: pemberian atau tempat kerja yang berakhir menurut tanggalnya, dan perubahan yang mengenai semua pemegang sebuah role (matriks, role dinonaktifkan) atau sebuah tempat. Jadi izin yang salah dicabut lalu segera dikembalikan tidak membuat semua orang kehilangan pekerjaannya.
- Pekerjaan yang dilepas tampil di beranda sebagai "Belum ada petugas" bagi yang boleh menetapkan petugas. Jawaban yang sudah tersimpan diteruskan petugas berikutnya; tanda tangan petugas lama tidak.

**`expires`.** Pekerjaan `open` atau `filling` yang lewat `closes` dan belum pernah dikirim mendapat status `to`, tanpa nama orang di riwayatnya (aksi `expire`). Yang sudah pernah dikirim lalu dikembalikan tidak ditutup. Status ini akhir: tidak ada aksi lagi, dan jawabannya masih bisa dibaca petugasnya.

**Pemeriksaan berkala.** Service menjalankannya sendiri setiap `LEFTOVER_INTERVAL` (bawaan `5m`, `0` = tidak pernah), dimulai saat service menyala. Beberapa salinan service boleh menjalankannya bersamaan. Kiriman yang datang sesudah batas akhir tetap ditolak (`closed`) walau pekerjaannya belum sempat ditutup.

**`checkers`.** Pekerjaan yang harus diperiksa (`definition.review`) hanya bisa direncanakan bila ada orang lain yang aktif dan punya izin `approve` untuk tempat dan bidangnya. Kalau tidak: 422, kode `checker`.

- Pada record pekerjaan, ini diperiksa saat dibuat dan saat tempat, form, atau petugasnya berubah. Petugasnya sendiri tidak dihitung sebagai pemeriksa.
- Pada `plan` (rencana untuk form yang berlaku dari `of`, di `place`, sampai `until`), saat dibuat dan saat tempat atau formnya berubah. Rencana yang sudah lewat tidak diperiksa, dan rencana yang ada selalu bisa diakhiri.
- Saat versi form dipublikasikan, untuk semua rencana yang masih berlaku: 409 `no-checker`, dengan nama tempatnya di `message`.

### 1.7 Behavior: aksi untuk API TM Forum (hanya di solution)

Component TMF di `solution.yaml` boleh punya `behavior: behaviors/<nama>.yaml` (`behavior/v1`, skema `internal/domain/behavior.schema.json`; contoh nyata: `specs/solutions/penjualan/behaviors/`). Bahasanya bahasa `actions` di atas. Bentuk data, tipe, dan pilihan nilainya tetap milik spec, jadi tidak ditulis lagi. Arti tiap kunci: `docs/solution-engine/02-daftar-kemampuan.md` 3.3.

```yaml
apiVersion: behavior/v1
kind: Behavior
spec: tmf687/4.0.0
resources:
  - name: ReserveProductStock
    called: [for, creationDate]            # sebutan record tanpa nama
    status: reserveProductStockState       # bila namanya bukan status, state, atau lifecycleStatus
    fields: [{ name: creationDate, initial: now, managed: true }]
    examples: [{ id: rps-1, … }]           # record awal; menggantikan contoh spec
    actions:
      - name: reserve
        kind: create                       # berjalan saat record dibuat: POST standar, atau POST /<koleksi>/<aksi>
        about: ProductStock                # resource tempat aksi tampil di kanvas
        ask: [{ name: items, at: reserveProductStockItem, of: [{ name: quantity, at: quantityRequested.amount, min: 1 }] }]
        send: { "reserveProductStockItem[].id": "{n}" }   # yang diwajibkan spec tetapi tidak ditanyakan
        to: accepted
        failed: { to: terminatedWithError } # untuk klien TMF yang tidak meminta Prefer: handling=strict
        effects:
          - { do: subtract, each: reserveProductStockItem, record: { find: ProductStock, where: { … } },
              field: productStockLevel, amount: { from: item.quantityRequested }, min: 0, refuse: not-enough }
        refusals: { not-enough: Stok tidak cukup }
        undo: release                      # auto | aksi kebalikannya | { never: <alasan> }
        example: { input: { items: [{ product: { id: off-1 }, quantity: 2 }] } }
```

- Efek (`do`): `change`, `add`, `subtract`, `create`, `append`. Satu aksi = satu transaksi; record yang disentuh dikunci menurut tabel lalu id. Record dan baris yang dibuat efek mendapat `@type` yang diminta spec versi 5.
- Klien TMF biasa tidak merasakan bedanya: `POST` standar tetap menjawab `201`, dan aksi yang ditolak memberinya record berstatus `failed`. Pemanggil yang mengirim `Prefer: handling=strict` (orchestrator, BFF) mendapat `409` dengan kode penolakannya.
- Aksi yang meminta lebih dari recordnya harus punya `example`, kecuali ia kebalikan aksi lain: uji tiap aksi (`test/integration/actions_test.go`) memakainya. Tanpa itu generate berhenti.
- Nama yang tidak bisa disembunyikan (resource, status dan setiap nilainya, nilai pilihan isian wajib) diambil dari behavior, lalu `specs/names/<spec>.yaml`. Bila tidak ada, generate berhenti (kode 9) dan menyebut semuanya sekaligus.
- `PATCH` tetap seperti spec. Efek hanya berjalan lewat aksi.

## 2. Kesalahan

Badan yang sudah ada ditambah dua hal: `problem` (sebab yang bisa dikenali mesin) dan, di tiap `errors[]`, `code` serta `params`.

```json
{ "code": "400", "reason": "Bad Request", "status": "400", "message": "…", "problem": "answers",
  "errors": [{ "path": "sisa_tisu", "code": "min", "params": { "min": "0" }, "message": "must be at least 0" }] }
```

| `problem` | Status | Kapan |
|---|---|---|
| `credentials` | 401 | Pengenal atau kata sandi salah. Sama untuk keduanya |
| `locked` | 429 + `Retry-After` | Terlalu banyak percobaan. Berlaku juga untuk pengenal yang tidak ada |
| `inactive` | 403 | Kata sandi benar, akunnya nonaktif |
| `temporary-expired` | 403 | Kata sandi sementara sudah lewat masanya |
| `session` | 401 | Belum masuk, atau sesi berakhir |
| `password-change` | 403 | Kata sandi sementara harus diganti dulu |
| `password-weak` | 400 | Terlalu pendek, atau sama dengan yang lama atau pengenalnya |
| `own-access` | 403 | Mengubah akses sendiri, atau menilai akses sendiri |
| `last-admin` | 409 | Tidak ada lagi yang bisa mengelola akses |
| `rights` | 403 | Mengganti nama login atau kata sandi orang yang bisa lebih banyak mengelola akses daripada pemanggil (bagian 1.3) |
| `place` | 403 | Record yang dibuat atau diubah akan berada di luar batas data pemanggil. `errors` menyebut atribut penyebabnya, dengan kode `place` |
| `cross-site` | 403 | Permintaan yang mengubah data, dikirim browser dari situs lain |
| `status` | 409 | Aksi tidak tersedia pada status sekarang |
| `exists` | 409 | Salinan seperti itu sudah ada |
| `not-yours` | 403 | Record ini bukan tugas pemanggil |
| `own-work` | 403 | Memeriksa pekerjaan sendiri |
| `no-one` | 409 | Belum ada petugasnya |
| `not-yet`, `closed` | 409 | Belum waktunya, atau batas akhirnya lewat. Batas akhir hanya untuk kiriman pertama: yang dikembalikan masih bisa diperbaiki |
| `drafts` | 409 | Template tidak mengizinkan simpan sementara |
| `answers` | 400 | Ada jawaban yang belum benar |
| `unchanged` | 409 | Dikirim ulang tanpa perubahan dan tanpa penjelasan |
| `definition` | 400 | Definisi belum bisa dipublikasikan |
| `open-items` | 409 | Periode UAR masih punya butir yang belum diputuskan |
| `no-checker` | 409 | Versi form direncanakan di tempat yang belum punya pemeriksa (bagian 1.6) |
| `file-type`, `file-size`, `file-count` | 400, 413, 409 | File ditolak |

Record di luar batas data dijawab **404**, sama seperti record yang tidak ada.

`errors[].code` untuk atribut record: `required` (juga untuk teks yang hanya spasi), `type` (`params.type`: `date`, `time`), `max-length` (`max`), `option`, `items-min` (`min`), `items-max` (`max`), `taken` (sudah dipakai record lain), `reference` (yang dirujuk tidak ada), `choice` (yang dirujuk tidak boleh dipilih), `able` (orang itu belum bisa mengerjakannya di tempat itu), `checker` (belum ada orang lain yang bisa memeriksanya di tempat itu), `place` (di luar batas data pemanggil), `status` (tidak bisa diubah lagi). Jawaban form: bagian 8.

## 3. Sesi dan akun

Dipasang bila YAML punya `access.login`. `AUTH_MODE=password` menjadi bawaan. Sesi disimpan di cookie `session` (HttpOnly, SameSite=Strict, Path=/, Secure kecuali `SESSION_COOKIE_SECURE=false`).

| Permintaan | Isi | Jawaban |
|---|---|---|
| `POST /session` | `{ login, password }` | 200, sama dengan `GET /access`, plus cookie |
| `DELETE /session` | | 204; sesi berakhir di server |
| `PUT /session/password` | `{ current, password }` | 204; sesi lain milik pengguna itu berakhir |
| `GET /access` | | lihat di bawah |
| `GET /me` | | `{ user: <record pengguna>, grants: [{ role, place, from, until }] }` |
| `PUT /me/photo`, `DELETE /me/photo` | isi file | 200 `{ photo }`, 204 |
| `POST /<user>/{id}/resetPassword` | | 200 `{ password, expiresAt }`, tampil satu kali |
| `GET /<user>/{id}/password` | | 200 `{ set }`: apakah orang itu punya kata sandi yang berlaku. Izinnya sama dengan `resetPassword` |

```json
{ "subject": "usr-budi", "name": "Budi", "signIn": "password",
  "user": { "id": "usr-budi", "name": "Budi", "login": "budi.contoh", "photo": "/tmf-api/…/file/…" },
  "roles": ["Petugas Operasional"], "mustChangePassword": false, "expiresIn": 1800,
  "permissions": { "checklist": ["list", "read", "start", "fill", "submit"], "user": [] } }
```

- Setiap permintaan memperpanjang sesi sampai `SESSION_IDLE`, paling lama `SESSION_MAX`. `expiresIn` = sisa detik bila tidak ada permintaan lagi.
- Akun dinonaktifkan, kata sandi direset, atau role dicabut: berlaku pada permintaan berikutnya.
- Selama `mustChangePassword`, hanya `/access`, `/session`, dan `/session/password` yang dijawab.
- `AUTH_MODE=jwt` tetap bisa: pengguna dicari dari klaim `JWT_LOGIN_CLAIM` (bawaan `preferred_username`), dan haknya tetap dari matriks.
- **Di dalam solution** jawabannya juga memuat `roleIds` dan `components`: hak atas semua component, menurut component lalu koleksi. Koleksi tanpa hak ditulis `[]`. Bentuknya di `docs/solution-engine/kontrak/access.example.json`.
- Konfigurasi: `SESSION_IDLE=30m`, `SESSION_MAX=12h`, `LOGIN_MAX_FAILURES=5`, `LOGIN_LOCK=15m`, `PASSWORD_MIN_LENGTH=10`, `TEMPORARY_PASSWORD_FOR=24h`, `SEED_PASSWORD`.
- Perintah: `<service> accounts reset <login>` mencetak kata sandi sementara, untuk admin pertama.

## 4. Matriks akses

| Permintaan | Jawaban |
|---|---|
| `GET /<role>/{id}/matrix` | lihat di bawah |
| `PUT /<role>/{id}/matrix` dengan `{ rows: [{ feature, rights: { create: true }, buttons: { "user.resetPassword": false } }] }` | matriks sesudahnya. Satu transaksi; baris, kolom, dan tombol yang tidak disebut tidak berubah |

```json
{ "role": { "id": "role-executor", "name": "Petugas Operasional" }, "users": 12, "own": false,
  "rows": [{ "feature": "prm-user", "name": "Data pengguna", "group": "Pengguna",
             "rights": { "create": false, "read": true }, "offered": ["create", "read", "update", "delete"],
             "buttons": [{ "action": "user.resetPassword", "label": "Buat kata sandi sementara", "allowed": false }] }] }
```

`group` dan `label` = kata yang dibaca orang (`labels` di YAML). `offered` = kolom yang punya arti untuk fitur itu. `own: true` = pemanggil memegang role ini, jadi tidak bisa mengubahnya. Izinnya `update` atas koleksi matriks.

### Hak seluruh component (hanya di solution)

Matriks di component orang masuk memuat semua component. Generator menghitungnya (`internal/rights`) dari koleksi tiap component dan daftar kemampuannya; hak orchestrator dari `generators/shared/flow/access.json`.

- **Satu koleksi = satu fitur**, `<component>-<resource>` (`order-productOrder`), dengan kolom `create`, `read`, `update`, `delete` yang ada operasinya. `group` = judul component.
- **Satu aksi = satu tombol**, dengan nama `<component>:<koleksi>.<aksi>` menurut izinnya: "Batalkan pesanan" di `order-productOrder` adalah `order:cancelProductOrder.create`. Setiap izin ada di satu tempat saja, jadi koleksi `cancelProductOrder` tidak lagi punya kolom `create`.
- `hub` dan `listener` tidak ada di matriks: menerima atau mengirim event hanya untuk sistem luar, lewat `RBAC_FILE`.
- `needs` pada sebuah baris: `[{ "for": "create", "any": ["party-individual", "party-organization"] }]`. Hak `for` (kolom atau tombol) janggal bila tidak satu pun fitur di `any` boleh dilihat. Portal mengatakannya; service tidak menolak.

**Fitur baru** ditambahkan saat proses yang memuat component ini menyala, dan sesudah `seed`, dalam satu transaksi yang bergiliran antar-proses:

- diberikan seluruhnya ke role aktif yang punya kolom `update` di semua fitur `keep`; bila tidak ada satu role pun yang memegang semuanya, tidak diberikan ke siapa pun dan log mengatakannya;
- diberikan ke role lain menurut `identity.grants` di `solution.yaml`, hanya saat fiturnya pertama kali ditambahkan. `all` = keempat kolom, tanpa tombol; aksi disebut satu per satu di `do`. Hak atas component orang masuk sendiri tidak bisa ditulis di sana;
- dicatat di audit. Fitur yang pernah ada, juga yang dihapus, tidak disentuh lagi. Selama belum ada role yang bisa mengubah fitur `keep`, semuanya menunggu.
- Tombol atau kolom baru pada fitur yang sudah ada tidak diberikan ke siapa pun; admin yang mencentangnya, dan untuk rolenya sendiri admin lain.

**Berlakunya.** Tiap component memeriksa sendiri hak yang dibawa pemanggil. Hak yang diberikan atau dicabut berlaku di permintaan berikutnya pada proses yang memuat component orang masuk. Bila pintu masuk proses sendiri, di component lain paling lama 5 detik kemudian (`ACCESS_CACHE`; `0` = selalu bertanya). Selama component orang masuk mati, jawaban terakhirnya dipakai paling lama 60 detik. Batas data (`place`, `own`) hanya berlaku di component orang masuk: hak atas component lain berarti seluruh recordnya, sekecil apa pun cakupan pemberian role-nya.

**Siapa yang ada.** Hanya orang aktif dan role yang berlaku.

| Permintaan | Jawaban | Yang boleh |
|---|---|---|
| `GET /access/role` | `[{ id, title, people }]`, menurut judul; `people` = jumlah orang aktif yang memegangnya | orchestrator, dan pemegang `flow:flow:read` |
| `GET /access/person?q=bud` | `[{ id, name, detail }]`, paling banyak 20; `detail` = judul role-nya, atau `null`. `q` paling sedikit dua huruf | siapa pun yang sudah masuk |
| `GET /access/person?id=usr-budi` | sama, satu atau kosong | sama |
| `GET /access/person?role=manajer-penjualan` | sama, semua pemegangnya | hanya orchestrator |

Tepat satu dari `q`, `id`, dan `role`; selain itu 400 `input`. Sistem luar (`X-API-Key`) butuh izin `list` atas koleksi pengguna untuk `q` dan `id`.

## 5. Aksi

`POST /{koleksi}/{id}/{aksi}` dengan nilai `ask` dan, bila diminta, `reason`. `If-Match` dan `Idempotency-Key` berlaku seperti biasa. Jawaban 200 berisi record sesudahnya (`kind: copy`: 201 berisi record baru).

`GET /{koleksi}/{id}/actions` menjawab daftar yang bisa dilakukan pemanggil pada record itu sekarang, termasuk `update` dan `delete`: `["update", "cancel"]`. Aksi yang menutup periode tinjauan baru ada di situ setelah semua butirnya diputuskan.

Izin sebuah aksi bernama `<komponen>:<koleksi>:<aksi>`, dan batas datanya diperiksa dengan pemberian role yang memberi izin itu.

**Di dalam solution** setiap aksi dicatat di jurnal aksi (`action_done`), sama dengan aksi `behavior`: `Idempotency-Key` yang sama dijawab sama untuk selamanya, bukan 24 jam, dan isi yang berbeda dengan kunci itu dijawab `422`. Penolakan `409` yang ber-`problem` diingat bersama kuncinya, jadi permintaan yang sama tetap ditolak walau kemudian bisa dikerjakan. Jawaban membawa `X-Action-Id`, nomor baris jurnalnya.

`POST /{koleksi}/{id}/{aksi}/undo` dengan `{"done": "<X-Action-Id>"}` membatalkan aksi yang `undo`-nya `auto`: atribut yang diubahnya dikembalikan lewat perubahan yang sama dengan aksi, jadi riwayat, audit (`action` = `undo<Aksi>`), dan event ikut mencatatnya. Izinnya izin aksi itu. Ditolak `409 changed-since` bila atribut itu sudah diubah lagi, atau bila aksi lain atas record yang sama yang dikerjakan kemudian masih berlaku: pembatalan dari yang terakhir. Pembatalan yang sama dua kali dijawab sama. `undo` bawaannya `auto`, kecuali untuk `kind: copy` dan aksi yang juga mengubah record lain (melepas pekerjaan, tinjauan akses); keduanya `never`, dan `auto` di YAML ditolak saat generate.

Aksi ber-`effects` dan `offers: [create]` (1.4) dijalankan mesin efek, seperti aksi `behavior`: angka dikembalikan selisihnya, record yang dibuatnya dihapus bila belum diubah orang, dan semuanya kembali atau tidak ada yang kembali. `POST /{koleksi}/{id}/create/undo` menghapus record yang dibuat, dan menjawab `{ "id", "href" }`-nya.

Aksi yang hanya mengubah recordnya sendiri dan tidak menyangkut hak akses (record `access`, tinjauan akses) masuk `capabilities.json` komponennya, beserta pembatal tersembunyinya `undo<Aksi>`; `kind: copy` masuk sebagai `create`. Nama field di daftar itu = `label`, atau nama atributnya.

### Menanyakan apa yang bisa dipilih

Daftar biasa sebuah koleksi menjawabnya, dengan filter, halaman, dan izin `list`-nya sendiri:

`GET /{koleksi yang dipilih}?choiceFor=<koleksi>.<aksi>.<atribut>&choiceWith.<atribut>=<id>`

```
GET /room?choiceFor=inspection.create.room&choiceWith.site=site-a
GET /person?choiceFor=inspection.assign.inspector&choiceWith.site=site-a&choiceWith.sheetVersion=ver-door-1
```

- `<aksi>` = `create`, `update`, atau nama aksi yang menanyakan atribut itu. Tanpa izin untuk aksi itu: 403. Atribut yang tidak punya batasan, atau koleksi yang salah: 400.
- `choiceWith` berisi referensi lain record itu, sejauh yang sudah diketahui. Yang tidak dikirim tidak membatasi.
- Jawabannya memakai aturan yang sama dengan pemeriksaan saat menyimpan. Saat menyimpan tetap diperiksa lagi.

## 6. File

| Permintaan | Jawaban |
|---|---|
| `PUT /{koleksi}/{id}/{field}` dengan isi file dan `Content-Type`-nya | 200, record. Izin: `update` |
| `DELETE /{koleksi}/{id}/{field}` | 200, record |
| `GET /file/{id}` | isi file. Boleh dibuka oleh yang boleh membaca record pemiliknya |

Jenis file ditentukan dari isinya, bukan dari nama atau `Content-Type`. Gambar disimpan ulang tanpa metadata. File ikut hilang saat recordnya dihapus. Lokasi: `FILES_DIR`; batas satu file: `FILE_MAX_BYTES` (bawaan 5 MB).

## 7. Mengisi form

| Permintaan | Isi | Jawaban |
|---|---|---|
| `POST /{koleksi}/{id}/start` | | dokumen pengisian. Membuka putaran pertama, atau putaran baru saat revisi (jawaban dan foto disalin, tanda tangan tidak) |
| `GET /{koleksi}/{id}/fill[?round=1]` | | dokumen pengisian |
| `PUT /{koleksi}/{id}/fill` | `{ answers: { kode: nilai } }`, `If-Match: <round.revision>` | `{ savedAt, revision }`. Hanya kode yang dikirim yang berubah; `null` menghapus |
| `POST /{koleksi}/{id}/fill/{kode}/file?name=foto.jpg` | isi file | 201, entri file. Tanda tangan: PNG, menggantikan yang lama |
| `DELETE /{koleksi}/{id}/fill/{kode}/file/{fileId}` | | 204 |
| `POST /{koleksi}/{id}/submit` | `{ answers, note? }`, `Idempotency-Key` | dokumen pengisian |
| `POST /{koleksi}/{id}/approve` | `{ note? }` | dokumen pengisian |
| `POST /{koleksi}/{id}/revise` | `{ note, fields: [{ code, note? }] }` | dokumen pengisian |
| `POST /{koleksi definisi}/{id}/publish` | nilai `ask` | record definisi |

```json
{ "record": { "id": "chk-0002", "name": "CONTOH-0002", "title": "Kebersihan Toilet - Gedung A", "status": "In Progress",
              "place": ["GA/GDG-A", "Toilet"], "opensAt": "…", "dueAt": "…", "closesAt": "…", "late": false, "who": { "id": "usr-budi", "name": "Budi" } },
  "form": { "instruction": "…", "drafts": true, "review": false, "sections": [], "fields": [], "options": [], "files": [], "rules": [], "conditions": [] },
  "round": { "number": 1, "startedAt": "…", "savedAt": "…", "submittedAt": null, "note": null, "by": { "id": "usr-budi", "name": "Budi" }, "revision": "\"3\"" },
  "answers": { "toilet_bersih": "no", "alat": ["sapu", "pel"] },
  "notApplicable": ["tindak_lanjut"],
  "files": { "foto_fasilitas": [{ "id": "…", "name": "foto.jpg", "type": "image/jpeg", "size": 81234, "url": "/tmf-api/…/file/…", "at": "…", "by": "Budi" }] },
  "progress": { "done": 3, "total": 6 },
  "decision": { "round": 1, "what": "revise", "note": "…", "fields": [{ "code": "foto_fasilitas", "note": "…" }], "by": "Sari", "at": "…" },
  "rounds": [{ "number": 1, "submittedAt": "…", "decision": "revise" }],
  "may": ["fill", "submit"], "why": null }
```

- `If-Match` pada `start`, `submit`, `approve`, dan `revise` juga `round.revision`: isinya masih seperti yang dilihat, selain itu 412. Semuanya, dan `publish`, menghormati `Idempotency-Key`.
- `may` ⊂ `start`, `fill`, `submit`, `approve`, `revise`. Bila petugasnya sendiri tidak bisa melanjutkan, `why` = `not-yet`, `closed`, atau `status`.
- `decision` = keputusan terakhir. `round: null` bila belum dimulai.
- Selama putaran belum dikirim, hanya petugasnya yang menerima `answers` dan `files`. Yang lain hanya menerima `progress`, dan jawabannya belum ada di koleksi jawaban, foto, dan tanda tangan.
- Yang tidak boleh memeriksa (`own-work`): petugasnya, dan siapa pun yang jawaban atau filenya masih ada di putaran itu.
- Bila pekerjaan berpindah orang, jawabannya tetap ada dan tanda tangan orang sebelumnya tidak berlaku lagi.
- File yang sama untuk pertanyaan yang sama, dikirim ulang, dijawab 201 dengan entri yang sudah ada.
- `contentHash` (`round.hash`) = SHA-256 atas versi form, jawaban per pertanyaan menurut urutan form, dan SHA-256 file-filenya.
- Semua waktu adalah waktu server.

## 8. Aturan form

Diuji dengan `generators/shared/forms/vectors.json`. Urutan form = urutan section, lalu urutan field di dalamnya.

**Bentuk jawaban** (selalu teks, kecuali pilih banyak):

| Tipe | Jawaban |
|---|---|
| `short_text`, `long_text` | teks |
| `number`, `rating` | `"4"` |
| `decimal` | `"12.5"` |
| `date`, `time`, `date_time` | `"2027-01-31"`, `"06:00"`, `"2027-01-31T06:00"` |
| `single_select`, `radio_button` | nilai opsi |
| `multi_select` | daftar nilai opsi |
| `checkbox` | `"true"` / `"false"` |
| `yes_no`, `pass_fail` | `"yes"` / `"no"`, `"pass"` / `"fail"` |
| `photo_upload`, `file_attachment`, `digital_signature` | file |
| `instruction`, `section_header`, `static_information` | tidak ada |

**Kosong** = tidak ada, teks yang hanya spasi, atau daftar tanpa isi.

**Tampil dan wajib**

1. Aturan terpenuhi bila semua syaratnya (`conjunction: and`, bawaan) atau salah satunya (`or`) terpenuhi.
2. Target dengan aturan `show` hanya tampil bila salah satunya terpenuhi. Satu aturan `hide` yang terpenuhi selalu menang.
3. Section yang tersembunyi menyembunyikan semua field di dalamnya.
4. `require` yang terpenuhi membuat field wajib. Field tersembunyi tidak pernah wajib, begitu juga tipe tanpa jawaban.
5. Pemicu yang tersembunyi tidak memenuhi syarat apa pun. Pemicu yang tampil tetapi kosong hanya memenuhi `empty`. Checkbox yang belum disentuh dianggap `"false"`.
6. `equals` dan `not_equals` membandingkan angka sebagai angka. `in_range` memasukkan kedua batasnya.
7. Jawaban yang bukan bentuk tipenya hanya memenuhi `filled`.

**Kemajuan** (`progress`) menghitung field yang tampil dan bisa dijawab; `done` = yang sudah terisi.

| Tipe pemicu | Operator |
|---|---|
| `yes_no`, `pass_fail`, `radio_button`, `single_select` | `equals`, `not_equals`, `filled`, `empty` |
| `checkbox` | `checked`, `unchecked` |
| `multi_select` | `contains`, `not_contains`, `filled`, `empty` |
| `number`, `decimal`, `rating` | `equals`, `not_equals`, `less_than`, `greater_than`, `in_range`, `out_of_range`, `filled`, `empty` |
| `date`, `time`, `date_time` | `before`, `after`, `equals`, `filled`, `empty` |
| `short_text`, `long_text` | `filled`, `empty` |

**Pemeriksaan jawaban.** Field yang tersembunyi dilewati. Paling banyak satu kesalahan per field, menurut urutan ini:

| `code` | `params` | Arti |
|---|---|---|
| `required` | | wajib dan kosong; checkbox wajib harus dicentang; tanda tangan wajib belum ada. Foto dan file memakai `files-min` |
| `type` | `type` | bukan bentuk jawaban tipe itu, termasuk tanggal yang tidak ada |
| `option` | | bukan salah satu opsinya, atau selain ya/tidak dan lulus/tidak lulus |
| `min-length`, `max-length` | `min` / `max` | jumlah karakter teks |
| `min`, `max` | `min` / `max` | nilai angka, tanggal, jam, dan skala (`rating` tanpa batas: 1 sampai 5) |
| `decimals` | `max` | terlalu banyak angka di belakang koma |
| `choices-min`, `choices-max` | `min` / `max` | jumlah pilihan; pilihan yang sama dihitung satu |
| `format` | | tidak cocok dengan `format`: ekspresi reguler untuk seluruh teks, tanpa lookaround |
| `files-min`, `files-max` | `min` / `max` | jumlah foto. Foto wajib tanpa `minFiles`: minimal 1. Foto tidak wajib boleh kosong, tetapi bila ada harus memenuhi minimum |

Jawaban untuk kode yang tidak ada diabaikan.

**Pemeriksaan definisi**, sebelum publikasi. Urutannya: atribut, keseluruhan, section, field, aturan; satu kesalahan per hal, menurut nomor terkecil. `path` = `section.<kode>`, `field.<kode>`, `rule.<kode>`, nama atribut, atau kosong untuk keseluruhan. Nama section, label field, dan label opsi yang hanya berisi `…` sama dengan kosong: tanda itu disimpan penyusun selama kata-katanya belum ditulis.

| `code` | Arti |
|---|---|
| `VP-00` | kode ganda (huruf besar dan spasi tidak membedakan), kosong, atau berisi `/`; atau field menunjuk section yang tidak ada |
| `VP-01` | atribut `publish.needs` belum terisi |
| `VP-02` | belum ada section, atau belum ada field yang bisa dijawab |
| `VP-03` | section tanpa nama atau tanpa field |
| `VP-04` | field tanpa label; `instruction` atau `static_information` tanpa isi |
| `VP-05` | field pilihan dengan kurang dari dua opsi, atau opsi yang sama |
| `VP-06` | batas yang bukan nilai tipenya, minimum lebih dari maksimum, nilai bawaan yang tidak akan diterima, atau `format` yang bukan ekspresi reguler |
| `VP-07` | foto atau file tanpa tipe yang diizinkan, `minFiles` lebih dari `maxFiles`, atau wajib dengan `minFiles: 0` |
| `VP-08` | aturan tanpa syarat, pemicu atau target yang tidak ada, pemicu yang tidak bisa memicu, operator atau nilai yang tidak cocok, `require` untuk section atau field tanpa jawaban |
| `VP-09` | pemicu tidak berada sebelum targetnya (untuk section: sebelum field pertamanya) |

## 9. Portal

Yang ditulis `fe-spec --domain` ke spec `neudela-fe/v1`. Tipe TypeScript-nya ada di `src/resource/types.ts` app acuan (`results/fe-neudela/neudela-lab`).

| Tempat | Isi |
|---|---|
| `app.meta.uiLang` | `language`; menjadi `LANG` di `src/app/env.ts` |
| `app.api.session` | `/session` bila ada `access.login`; menjadi `SESSION`. Tanpa ini orang masuk di gateway |
| `pages.<halaman>.config.actions[]` | `ActionConfig`: `name`, `label`, `icon`, `tone`, `from`, `form: { fields, payload }` dari `ask`, `reason`, `confirm`, `toast`, `copy` |
| `pages.<halaman>.config.related[]` | `RelatedConfig`: `key`, `page`, `by`, `label`. Halaman lain yang merujuk record ini; layout memilihnya lewat `detail.related` |
| `pages.<halaman>.config.fill` | `FillConfig`: record ini pekerjaan yang diisi |
| `pages.<halaman>.config.builder` | `BuilderConfig`: record ini form yang disusun |
| `pages.<halaman>.config.matrix` | Pada halaman role: koleksi yang menyimpan matriksnya |
| `pages.<halaman>.config.review` | `ReviewConfig` pada halaman butir tinjauan akses: atribut butir, status periode yang masih dibuka, aksi untuk memutuskan, dan `period`: `{ page, by, due }` untuk memberi tahu peninjau di halaman awal |
| `pages.<halaman>.config.login` | `{ name, photo, reset: resetPassword, active, grants: { page, by, until } }` pada halaman pengguna. Dari `active` dan `grants` halaman itu tahu apa yang masih kurang sebelum orangnya bisa masuk |
| `pages.<halaman>.config.list.card.searchParam` | Atribut yang dicari, atau beberapa. Record bernomor otomatis juga dicari menurut yang dirujuknya |

- Halaman sebuah resource dinamai dengan segmen alamatnya (`user`, bukan `appUser`), sama dengan koleksi di sini.
- Alamat di portal: `/checklist/<id>/fill` untuk mengisi, `/template-version/<id>/build` untuk menyusun.
- Referensi yang pilihannya bergantung pada lebih dari nilai record itu sendiri mendapat `choice: { of, with, first }`: portal menanyakan pilihannya ke service (bagian 5) setiap kali isian di `with` berubah, dan mengosongkannya bila yang terpilih tidak ditawarkan lagi. Selama isian di `first` (pembanding yang wajib) belum dipilih, kolomnya tertutup dan menyebut apa yang harus dipilih dulu.
- Daftar pada `definition.lists` hanya disusun di layar penyusun: tidak ada di form, dan tidak tampil sebagai tabel di halaman record.
- Field `managed` tidak masuk form. Field `type: file` tampil sebagai gambar atau tautan dan diubah lewat bagian 6.
- Teks bagian yang hanya dimiliki sebagian service berada di samping kodenya (`src/session/text.ts`, dan seterusnya) dalam dua bahasa, lewat `pick()` dari `src/text`.

## 10. Daftar kemampuan (hanya di solution)

Setiap component sebuah solution menulis `api/<component>/capabilities.json` (`capabilities/v1`, skema `docs/solution-engine/kontrak/capabilities.schema.json`) dan menanamnya ke program: resource dan field-nya dengan nama untuk orang, event, aksi (alamat, isian, hasil, penolakan, `undo`, izin, contoh), dan pencarian. Orchestrator dan kanvas bekerja dari daftar ini.

| Permintaan | Jawaban |
|---|---|
| `GET /capabilities` | Daftar yang tersaring untuk pemanggil: aksi bila ia punya izinnya; resource beserta event-nya bila ia boleh membacanya; pencarian bila ia boleh membaca resource-nya dan punya izin pencarian itu. `ETag` dari isinya dan `Cache-Control: private, no-cache`; `If-None-Match` yang sama dijawab `304`. Pemanggil yang tidak dikenal: `401` |

- Kunci aksi disimpan di jurnal untuk selamanya (`call.keptFor: forever`): kiriman ulang kapan pun mendapat jawaban pertama, juga bila itu penolakan, dan penjaga relasi tidak menolaknya walau record yang dirujuknya sudah dihapus. Kunci `POST` biasa tetap 24 jam.
- `undo: auto` tampil sebagai aksi tersembunyi `undo<Aksi>`; cara memanggilnya di bagian 5.
- `tmfoda capabilities diff <lama> <baru> [--used <file>]` menggolongkan perubahan: merusak, perlu dilihat, atau aman (kode keluar 8 bila ada yang merusak). `tmfoda capabilities check` memeriksa daftar terhadap skemanya; `tmfoda capabilities names <spec>` mencetak nama yang masih kurang.
- Generate membandingkan setiap daftar baru dengan yang ada di folder hasil dan berhenti (kode 8) bila ada yang merusak, kecuali `--accept-breaking`.
- Satu component memberi daftar yang sama persis dalam setiap bentuk topologi.
