# fe-neudela: generator frontend Neudela (Vite, spec `neudela-fe/v1`)

Pipeline terpisah dari fe-spec v1/FEIR. Sumber kebenarannya
`results/fe-neudela/neudela-lab/neudela-fe-template.yaml`: blok `template` (tetap: stack, tema,
layout, komponen, styles) dan blok `app` (per-aplikasi). App hasil generate adalah lab itu
sendiri. Golden TMF736 sama per byte dengan lab, dan lab sama per piksel dengan dirinya
sebelum refactor ke runtime generik.

```bash
# semua perintah dijalankan dari generators/
# 1. spec dari IR (TMF mana pun); copy domain + seed lewat --overrides (opsional)
node shared/cli.mjs fe-spec --component ../documents/tmf736/5.0.0 --ui neudela   --overrides fe-neudela/golden/spec/neudela-tmf736.overrides.yaml --out ../specs/fe-neudela/tmf736.yaml
# 2. app Vite (file tetap + per-app), lalu jalankan
node shared/cli.mjs fe-gen scaffold --spec ../specs/fe-neudela/tmf736.yaml
cd ../results/fe-neudela/<meta.name> && npm install && npm run dev:mock
# re-generate bagian per-app setelah spec berubah
node shared/cli.mjs fe-gen emit --spec ../specs/fe-neudela/tmf736.yaml
```

## Layout: susunan tampilan dari YAML

`fe-spec` juga menulis `<spec>.layout.yaml` (`neudela-layout/v1`), dan `fe-gen scaffold` menyalinnya ke
`spec/layout.yaml` di app. Isinya hanya susunan; field dan kolomnya tetap berasal dari spec.

| Bagian | Pilihan |
|---|---|
| `shell` | menu `left` / `top`, kelompok menu |
| `pages.<halaman>.statusField` | atribut yang tampil sebagai badge |
| `list` | pilihan dan urutan kolom serta filter (termasuk `optionalColumns` di spec) |
| `form` | `dialog` / `page`; `scroll` / `tabs` / `steps`; section, urutan, `span` 1-12 |
| `detail` | `main-aside` / `aside-main` / `stacked`; blok per area; beberapa koleksi per tab |

Prioritas: `pages.<halaman>` → `defaults` → tampilan bawaan template.

- **Layout awal** mengelompokkan field dan koleksi dengan aturan di `registry/layout-groups.yaml`. Form dengan 9 field atau lebih menjadi halaman bertab, dan 5 koleksi atau lebih dikelompokkan per tab. `fe-spec --no-layout` melewatinya.
- **File layout milik developer.** `fe-spec` tidak menimpanya, dan `fe-gen emit` mempertahankan `spec/layout.yaml` di app kecuali diberi `--layout <yaml>`.
- **Mengubah tampilan app:** ubah `spec/layout.yaml` saat `npm run dev:mock` berjalan; halaman dimuat ulang sendiri. Salin perubahannya ke `<spec>.layout.yaml` bila app akan di-scaffold ulang.
- **Pemeriksaan:** nama yang tidak ada, field ganda, atau field wajib yang disembunyikan ditolak oleh `fe-gen scaffold`, `vite dev`, dan `vite build`. Pemeriksanya satu file: `template/files/tools/checkLayout.mjs`. Daftar nama yang sah ada di `spec/layout.names.json` di app.
- **Field baru dari spec tidak hilang:** yang belum ditempatkan masuk ke section "Other" (`form.unplaced: append`), atau menggagalkan build (`error`).
- **Tanpa file layout**, app memakai tampilan bawaan template (`neudela-lab` dijalankan dengan cara ini).

Contoh lengkap: `specs/fe-neudela/tmf620.{yaml,overrides.yaml,layout.yaml}` → `results/fe-neudela/product-catalog-portal`.

**Overrides per item:** objek di atas sebuah daftar mengubah item menurut namanya, misalnya
`fields: { status: { label: State } }`. Array tetap mengganti seluruh daftar, dan `null` menghapus.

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
- **Relasi = LOV ke API TMF pemiliknya.** Ketentuannya ada di `fe-neudela/registry/ref-registry.yaml`
  (tanpa database). Ref yang tidak terdaftar tetap di-generate dengan `unresolved: true`.
  Bila service mati atau belum dikonfigurasi, picker menampilkan pesan ramah dan form tetap terbuka.
- **Kontrol form** (create dan edit):
  - teks / textarea / url; tanggal (`NeuronDatePicker`, dikirim ISO 8601); enum (`NeuronDropdown`, nilai OAS); boolean (`NeuronCheckbox` dalam satu grup, bukan toggle);
  - number (`as: number`, integer bila `column.type` int) dan JSON (`as: json`, object/list, divalidasi);
  - relasi = **LOV async** (`LookupPicker`): ketikan dicari ke API pemilik entity, jadi entity di luar halaman pertama tetap bisa dipilih. Berlaku untuk list ref maupun ref tunggal di level atas (`*Ref` / `*RefOrValue`, mis. `Category.parent`);
  - value object kecil (≤ 6 atribut skalar: TimePeriod `validFor`, Money, Quantity) menjadi satu **group**;
  - list entri, dengan **satu level list di dalam item** (mis. characteristic → characteristicValueSpecification). String tunggal sebuah entri wajib diisi; bila ada beberapa, hanya yang diwajibkan OAS.

  Field pendek tampil dua kolom. Detail menampilkan label enum, tanggal terformat, dan Yes/No.
- **Edit (PATCH)**: tombol Edit di header record dan menu baris membuka dialog yang sama.
  - Isinya field `_MVO` saja (`form.edit`), diisi otomatis dari record dengan membalik payload.
  - PATCH hanya mengirim atribut yang berubah: yang dikosongkan menjadi `null`, list dikirim utuh, dan `@type` tidak pernah dikirim.
  - Simpan tanpa perubahan tidak mengirim request.
- **Resource nested** (`/parent/{id}/child`, mis. TMF673 GeographicSubAddress):
  - Muncul sebagai tab di halaman record parent: list lengkap (`ResourceListPage embedded`) yang live dari path nested-nya.
  - Bila parent meng-embed list yang sama, tab ini menggantikannya.
  - Baris membuka halaman record nested, dengan breadcrumb melewati parent.
  - Service-nya `nestedResourceService(path)`, terikat per parent.
- **Event Hub**: payload membawa `@type: Hub`, dan baris membuka record (`GET /hub/{id}`) yang dilayani backend hasil generate.
- **Module Federation**: setiap app adalah remote `@module-federation/vite` (nama = `meta.name` sebagai identifier).
  - Build menghasilkan `remoteEntry.js` + `mf-manifest.json`, dengan setiap halaman `src/exposes` sebagai expose.
  - react / react-dom / neudela dibagi sebagai singleton.
  - `results/fe-neudela/neudela-lab/e2e/mfe-host.mjs` me-mount semua expose di host Vite terpisah.
- **Id tanpa `*Ref` (mis. `sourceSystemId` TMF642)** tidak bisa dibuatkan LOV. Yang boleh
  diketik manual ditentukan oleh `fe-neudela/registry/field-policy.yaml`, bukan di-hardcode:
  - `default: required | all | none`, plus daftar `allow`/`deny` per `Resource.atribut`;
  - bisa diganti per run dengan `fe-spec --field-policy <yaml>`.
  Field yang lolos ditandai `manualId: true` dan diberi helper text. Validator menolak input
  id tanpa tanda itu. `id`/`uuid`/`href` milik resource sendiri tidak pernah diketik.
- **Batas desain (disengaja).** Generator tidak membuatkan input untuk hal-hal berikut, dan memberi peringatan saat `fe-spec`:
  - list yang bersarang lebih dari satu level;
  - objek tunggal yang besar (bukan ref dan bukan value object kecil, mis. `targetProductSchema`);
  - id yang tidak diizinkan field policy.

  Field ini tetap tampil di list dan detail. Resource read-only (tanpa create/delete) mendapat halaman tanpa tombol create/delete.
- **Gates**:
  - `fe-neudela/tools/neudela-yaml-sync.mjs` (`--write`: styles ⇄ CSS lab, token ⇄ neudela, paket template ⇄ lab, `emitApp` ⇄ lab).
  - `fe-neudela/tools/fe-neudela-golden.mjs` (determinism, golden, golden == lab).
  - `fe-neudela/tools/neudela-layout-check.mjs` (`--update`): layout awal untuk semua IR di cache, penolakan layout yang salah, kepemilikan file, dan portal TMF620 == hasil generate.
  - Ketiganya masuk `check-all`.
  - `fe-neudela/tools/fe-neudela-build.mjs [--e2e]` hanya lewat `check-all --neudela-build`. Isinya build TMF736 + sweep tmf673/620/642; tiap build juga dicek sebagai remote federation (`remoteEntry.js`, exposes, shared).
  - Pada app TMF736 hasil generate dijalankan E2E lab, dengan screenshot dibandingkan per byte terhadap baseline lab: `lab-full`, `overview-lookups`, `mfe-host`, `lookup-search`, `hub-detail`, `edit-form`.
  - E2E per app sweep:
    - `fe-neudela/tools/neudela-controls-e2e.mjs` di TMF642: tanggal / enum / boolean / ref tunggal wajib;
    - `fe-neudela/tools/neudela-controls2-e2e.mjs` di TMF620: number / JSON / ref tunggal / value object / list bertingkat + edit;
    - `fe-neudela/tools/neudela-nested-e2e.mjs` di TMF673: resource nested;
    - `fe-neudela/tools/neudela-layout-e2e.mjs` di TMF620 dengan layout: menu, kolom, form bertab, tab gabungan, dan perubahan `layout.yaml` saat app berjalan.
