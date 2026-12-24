# Product Catalog Portal

UI untuk TMF620 v5 (React, Vite, neudela). Seluruh isinya hasil generate, kecuali README ini.

## Menjalankan

```bash
npm install
npm run dev:mock   # http://localhost:4620, data contoh di memori
npm run dev        # memakai backend di http://localhost:3620 (ubah lewat API_PROXY_TARGET)
npm run build      # typecheck + build
```

Web server yang menyajikan hasil build harus mengirim `index.html` untuk alamat yang bukan file, karena setiap halaman dan record punya alamat sendiri.

Bila backend memakai `AUTH_MODE=apikey`, isi `API_KEY` di `.env.local` dengan nilai `API_KEY` backend. Hanya dev server yang memakainya; kunci itu tidak pernah sampai ke browser. Di produksi pengguna masuk lewat SSO di gateway, dan aplikasi tidak memegang kunci apa pun.

## Mengubah tampilan

Untuk mencoba: ubah `spec/layout.yaml` saat `npm run dev:mock` berjalan; halaman dimuat ulang sendiri.

Supaya permanen, ubah sumbernya di `specs/fe-neudela/`, lalu bangkitkan ulang dari root repo:

| File | Isi |
|---|---|
| `tmf620.layout.yaml` | susunan menu, list, form, dan detail |
| `tmf620.overrides.yaml` | teks, pilihan status, data contoh |

```bash
node generators/fe-neudela/tools/neudela-layout-check.mjs --update
```

Perintah itu menimpa seluruh isi folder ini kecuali README, `.env.local`, `node_modules`, dan `package-lock.json`.
Pilihan layout dijelaskan di [README generator](../../../generators/fe-neudela/README.md).
