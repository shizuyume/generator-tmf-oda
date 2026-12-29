# Nama untuk manusia

Satu file per API TM Forum, dua bahasa. Isinya nama resource, atribut, dan nilai pilihan, seperti yang dibaca orang di portal, kanvas, dan daftar kemampuan.

- **Yang tidak bernama tidak ditampilkan.** Jadi menulis nama di sini berarti juga memilih apa yang penting. Yang tidak bisa disembunyikan (nama resource, nilai status, isian wajib) memakai nama atributnya bila belum ditulis, dan generator menyebutnya.
- Urutannya: file `behavior` atau YAML domain dulu, lalu file API-nya di sini, lalu [common.yaml](common.yaml).
- `fields` memakai letak atribut: `productStockLevel`, atau `productOrderItem.quantity` untuk isi satu baris daftar. Urutannya menjadi urutan di layar, sesudah sebutan record dan isian yang ditulis di `behavior`.
- `values`: nama tiap nilai pilihan. Untuk atribut teks bebas (seperti `lifecycleStatus`), ini menjadi pilihan yang disarankan.
- `called`: isian yang menjadi sebutan record, bila bukan `name`.

Kerangka untuk API yang belum ada: `tmfoda capabilities names <spec>`. Pemeriksaannya: `go test ./internal/names` di `generators/be-go`.
