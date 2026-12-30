# Nama untuk manusia

Satu file per API TM Forum, dua bahasa. Isinya nama resource, atribut, dan nilai pilihan, seperti yang dibaca orang di portal, kanvas, dan daftar kemampuan.

- **Yang tidak bernama tidak ditampilkan.** Jadi menulis nama di sini berarti juga memilih apa yang penting.
- **Yang tidak bisa disembunyikan harus bernama:** resource, status beserta setiap nilainya, dan nilai isian wajib. Bila ada yang belum, generate solution berhenti dan menyebut semuanya sekaligus. Nilai pilihan lain yang belum bernama memakai nama nilainya, dan generator menyebutnya sebagai peringatan. Ini berlaku untuk spec TM Forum; YAML domain menamai isinya sendiri.
- Urutannya: file `behavior` atau YAML domain dulu, lalu file API-nya di sini, lalu [common.yaml](common.yaml).
- `fields` memakai letak atribut: `productStockLevel`, atau `productOrderItem.quantity` untuk isi satu baris daftar. Urutannya menjadi urutan di layar, sesudah sebutan record dan isian yang ditulis di `behavior`.
- `values`: nama tiap nilai pilihan. Untuk atribut teks bebas (seperti `lifecycleStatus`), ini menjadi pilihan yang disarankan.
- `called`: isian yang menjadi sebutan record, bila bukan `name`.

Yang masih kurang, sebagai kerangka untuk diisi: `bin/tmfoda capabilities names ../../documents/tmf620/5.0.0` di `generators/be-go` (`--all` menambahkan semua atribut yang belum bernama, untuk API baru; `--behavior <file>` bila `behavior` menentukan statusnya). Pemeriksaannya: `go test ./internal/names` di `generators/be-go`.
