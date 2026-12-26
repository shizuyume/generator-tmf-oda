# Aplikasi kasir: satu data, 10 tampilan

Hanya frontend. Datanya dari API tiruan di memori, tanpa backend, database, atau login. Data kembali ke contoh awal setiap server dijalankan ulang.

| File | Isi |
|---|---|
| `point-of-sale.domain.yaml` | halaman, field, aksi, dan data contoh |
| `point-of-sale.overrides.yaml` | pilihan produk di keranjang dan contoh isian |
| `point-of-sale.yaml` | spec frontend, dibuat dari dua file di atas; jangan diedit |
| `layouts/01` sampai `10` | sepuluh tampilan; pilih satu |

## Menjalankan (PowerShell, dari root workspace)

Buat aplikasinya, sekali saja:

```powershell
.\tmfgen fe-gen scaffold --spec specs/fe-neudela/point-of-sale/point-of-sale.yaml --layout specs/fe-neudela/point-of-sale/layouts/01-kedai-kopi.layout.yaml
npm ci --prefix results/fe-neudela/point-of-sale-portal
```

Jalankan, lalu buka http://localhost:4750:

```powershell
npm run dev:mock --prefix results/fe-neudela/point-of-sale-portal
```

## Mengganti tampilan

Hentikan server (Ctrl+C), salin layout lain, lalu jalankan lagi:

```powershell
Copy-Item specs/fe-neudela/point-of-sale/layouts/09-layar-sentuh.layout.yaml results/fe-neudela/point-of-sale-portal/spec/layout.yaml
```

## Setelah mengubah data

```powershell
.\tmfgen fe-spec --domain specs/fe-neudela/point-of-sale/point-of-sale.domain.yaml --overrides specs/fe-neudela/point-of-sale/point-of-sale.overrides.yaml --out specs/fe-neudela/point-of-sale/point-of-sale.yaml --api-port 3750 --no-layout
.\tmfgen fe-gen emit --spec specs/fe-neudela/point-of-sale/point-of-sale.yaml
```

## Batasan

- Total, harga satuan, dan stok tidak dihitung otomatis: kasir mengisi harga dan total, dan stok tidak berkurang setelah penjualan. YAML belum bisa menyatakan perhitungan.
- Belum ada cetak struk, pemindai barcode, atau foto produk.
