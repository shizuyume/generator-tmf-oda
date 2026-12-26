# Galeri tema: satu aplikasi, 10 tampilan

Aplikasi kecil (Produk dan Pesanan) untuk melihat seberapa jauh tampilan bisa diatur dari YAML: letak menu, beranda, grafik, bentuk daftar, form, dan halaman record. Hanya frontend dengan data contoh; tanpa backend dan login.

| File | Isi |
|---|---|
| `theme-gallery.layout.yaml` | **10 tampilan**; ini yang diubah untuk mencoba susunan lain |
| `theme-gallery.domain.yaml` | halaman, field, dan data contoh |
| `theme-gallery.yaml` | dibuat dari file domain; jangan diedit |

Jalankan dari root workspace, lalu buka http://localhost:4760:

```powershell
npm run dev:mock --prefix results/fe-neudela/theme-gallery-portal
```

Setelah mengubah tampilan:

```powershell
.\tmfgen fe-gen emit --spec specs/fe-neudela/theme-gallery/theme-gallery.yaml --layout specs/fe-neudela/theme-gallery/theme-gallery.layout.yaml
```

Membuat ulang dari awal: `fe-gen scaffold --spec specs/fe-neudela/theme-gallery/theme-gallery.yaml`, lalu `npm ci` di folder hasilnya.
