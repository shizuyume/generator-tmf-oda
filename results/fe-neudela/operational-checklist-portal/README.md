# Checklist Operasional

Aplikasi checklist operasional: petugas mengisi dari HP, supervisor memeriksa, admin mengatur form, pengguna, dan hak akses. Seluruh isi folder ini hasil generate, kecuali README ini. Service-nya di [results/be-go/operational-checklist-service](../../be-go/operational-checklist-service).

## Menjalankan

Dari root repo, service dan portal sekaligus:

```bash
node generators/fe-neudela/tools/neudela-go-live.mjs --checklist --serve         # http://localhost:4720
node generators/fe-neudela/tools/neudela-go-live.mjs --checklist --serve --lan   # juga dari HP di jaringan yang sama
```

Alamat untuk HP ditampilkan saat portalnya menyala.

| Akun contoh | Peran |
|---|---|
| `admin.contoh` | administrator: pengguna, role, hak akses, template, checklist, tinjauan akses |
| `sari.contoh` | supervisor: memeriksa hasil di gedungnya |
| `budi.contoh` | petugas: mengerjakan checklist miliknya |

Kata sandinya adalah `SEED_PASSWORD` di `.env` service. Database yang masih kosong diisi data contoh saat pertama kali dinyalakan.

Tanpa service dan database, dengan data contoh di memori dan kata sandi `trial-password`:

```bash
npm ci
npm run dev:mock
```

Untuk produksi, baca [deploy/README.md](deploy/README.md).

## Mengubah aplikasi

| File | Isi |
|---|---|
| [specs/be/operational-checklist.domain.yaml](../../../specs/be/operational-checklist.domain.yaml) | data, label, hak akses, aksi, dan aturan form; sumber service dan portal |
| [specs/fe-neudela/operational-checklist.layout.yaml](../../../specs/fe-neudela/operational-checklist.layout.yaml) | tema, menu, posisi, dan ukuran form |

Setelah mengubahnya, bangkitkan ulang:

```bash
node generators/fe-neudela/tools/neudela-layout-check.mjs --update
cd generators/be-go
bin/tmfoda --profile enterprise emit --domain ../../specs/be/operational-checklist.domain.yaml -n operational-checklist-service -p 3720
```

Perintah pertama menimpa seluruh isi folder ini kecuali README, `.env.local`, dan `node_modules`. Perintah kedua menulis migrasi baru bila bentuk datanya berubah.
