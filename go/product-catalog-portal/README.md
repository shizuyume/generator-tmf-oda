# Product Catalog Portal

UI untuk TMF620 v5 (React, Vite, neudela). Susunan tampilannya diatur dari satu file YAML.

## Menjalankan

```bash
npm install
npm run dev:mock   # http://localhost:4620, data contoh di memori
npm run dev        # memakai backend di http://localhost:3620 (ubah lewat API_PROXY_TARGET)
npm run build      # typecheck + build
```

Bila backend memakai `AUTH_MODE=apikey`, isi `VITE_API_KEY` di `.env.local` dengan nilai `API_KEY` backend.

## Mengubah tampilan

Ubah [`spec/product-catalog.layout.yaml`](spec/product-catalog.layout.yaml) lalu simpan; halaman dimuat ulang sendiri.

| Bagian | Pilihan |
|---|---|
| `shell.navigation` | `left`, `top` |
| `shell.menu` | kelompok dan urutan menu |
| `statusField` | atribut yang tampil sebagai badge |
| `list.columns`, `list.filters` | pilihan dan urutan |
| `form.mode` | `dialog`, `page` |
| `form.navigation` | `scroll`, `tabs`, `steps` |
| `form.sections` | section, urutan field, `span` 1-12 |
| `detail.template` | `main-aside`, `aside-main`, `stacked` |
| `detail.areas`, `detail.tabs` | blok per area, koleksi per tab |

- Prioritas: `pages.<halaman>`, lalu `defaults`, lalu bawaan template.
- Nama yang tidak ada di `spec/frontend.yaml`, field ganda, atau field wajib di `hidden` menggagalkan dev dan build.
- Field yang tidak ditempatkan muncul di section "Other" (`unplaced: append`), atau menggagalkan build (`unplaced: error`).
- Koleksi yang tidak masuk tab mana pun mendapat tab sendiri di akhir.
- Form edit memakai susunan yang sama, tanpa field yang tidak bisa di-PATCH.

## Isi

| Path | Isi |
|---|---|
| `spec/product-catalog.layout.yaml`, `spec/layout.schema.json` | layout dan skemanya |
| `spec/frontend.yaml` | field, kolom, label, data contoh |
| `tools/layoutYaml.ts` | plugin Vite: membaca dan memeriksa layout |
| `src/layout/` | menerapkan layout ke menu, list, form, dan detail |
| sisanya | dari `tmfgen fe-gen scaffold` |

**Jangan jalankan `fe-gen scaffold` langsung ke folder ini.** Generator belum mengenal layout, sehingga perubahan pada
`src/App.tsx`, `src/resource/*`, `src/components/detail/DetailTabs.tsx`, `src/pages/*/index.tsx`, `vite.config.ts`,
`package.json`, dan `tsconfig.node.json` akan tertimpa. Setelah mengubah `spec/frontend.yaml`, scaffold ke folder lain
lalu salin `src/pages/*/config.ts`, `src/app/icons.ts`, dan `mock/seed.ts`.

`spec/frontend.yaml` berasal dari `tmfgen fe-spec --ui neudela`, lalu disesuaikan: kolom Status/Kategori/Versi,
pilihan nilai `lifecycleStatus`, teks bantuan, ikon menu, dan data contoh.
