# Tabel TMF dalam bentuk normal ketiga

Tahap N, ditulis 2026-12-27 sesudah dikerjakan. Aturannya N1 sampai N8 di [06-eksekusi.md](06-eksekusi.md) bagian 2. Daftar tabel kelima component Penjualan dan pengecualian semua spec ada di [07-normalisasi-daftar.md](07-normalisasi-daftar.md), yang dibuat oleh alat.

## 1. Ringkasan

- Setiap objek dan setiap daftar di isi sebuah record punya tabel sendiri, sedalam apa pun. Tidak ada lagi kolom JSON untuk sesuatu yang bentuknya disebut spec.
- Yang tersisa sebagai JSON hanya satu macam di kelima component Penjualan: nilai karakteristik **bila isinya objek bebas**. Teks, angka, ya/tidak, dan daftarnya punya kolom dan baris sendiri.
- Isi lengkap yang dikirim lewat API kembali sama persis. Ini dibuktikan di PostgreSQL untuk ke-20 resource Penjualan (bagian 6).
- Ini sebuah pilihan. Tanpa pilihan itu, hasil generator tidak berubah satu byte pun (D10).

```bash
# generator Go
tmfoda emit ../../documents/tmf622/5.0.0 -n order-service --normal full     # atau `normal: full` di tmfoda.yaml
tmfoda plan ../../documents/tmf622/5.0.0 --normal full                      # tabel, kolom JSON, dan bagian yang hanya rujukan

# yang dijaga
node generators/be-nest/tools/normal-check.mjs                              # aturan, semua spec, tabel kelima component; --update menulis ulang daftarnya
bash generators/be-go/scripts/compile-sweep.sh <folder kosong> -- --normal full   # semua spec dikompilasi, dan isi lengkapnya pergi-pulang di memori
```

Hasil sweep atas semua 131 spec di `documents/` (29 dan 30 Desember, kode trunk 26b573ad dan 74a6339f): **130 dikompilasi, lolos `go vet`, dan uji resource-nya lulus**. Satu-satunya yang gagal `tmf685/3.0.0`, yang spec-nya tidak bisa dibaca (bagian 7).

## 2. Aturan dan wujudnya

| # | Aturan | Wujud di tabel | Contoh |
|---|---|---|---|
| N1 | Tidak ada JSON bila spec menyebut bentuknya | kolom, atau baris di tabel lain | |
| N2 | Objek di dalam objek | baris di tabelnya sendiri; pemiliknya punya kunci ke sana | `price.taxIncludedAmount`: `price.tax_included_amount_id` → `money` |
| N3 | `oneOf`, `anyOf`, dan turunan (`discriminator`) | satu tabel dengan gabungan atribut semua bentuknya | `partyOrPartyRole`: `party_or_party_role`, dengan `given_name` (orang), `trading_name` (organisasi), dan `referred_type` (rujukan) |
| N4 | Berulang langsung | tabel yang sama: `parent_id` (di dalam baris mana), `root_id` (baris teratasnya), `sort_order` | barang pesanan di dalam barang pesanan |
| N5 | Berulang tidak langsung | hanya rujukan (`id`, `href`, `name`, jenis). Isi yang lebih dalam ditolak: 400, kode `reference-only`, dengan alamat atributnya | pihak di dalam pihak di dalam pesanan |
| N6 | Daftar nilai sederhana | tabel anak: `value`, `sort_order` | `bbox` sebuah lokasi |
| N7 | Tiap kolom bergantung pada kunci barisnya | `name`, `version`, dan `href` rujukan disimpan seperti saat rujukan itu dibuat | |
| N8 | Pengecualian | kolom `jsonb`, dengan alasannya di hasil perintah, di daftar, dan sebagai komentar kolom di PostgreSQL | `characteristic.value_object` |

Komentar setiap tabel di PostgreSQL menyebut asalnya di spec, misalnya `ProductOrder.productOrderItem.itemPrice`.

## 3. Keputusan yang diambil saat mengerjakan

| # | Keputusan | Alasan |
|---|---|---|
| 1 | **Nilai yang jenisnya berbeda-beda punya satu kolom per jenis**: `value`, `value_number`, `value_boolean`, `value_object`, dan baris di `…_value` bila berupa daftar | Spec v5 memberi `value` sepuluh bentuk menurut `@type`, dan spec v4 hanya menyebut `Any`. Sebelumnya v5 menolak angka, dan v4 menolak semua yang bukan objek. Dengan kolom sendiri, nilainya juga bisa dicari dan diurutkan |
| 2 | **Rujukan ke resource di API yang sama menjadi baris rujukan**, bukan foreign key ke record itu. Record yang dirujuk tetap diperiksa ada (422, kode `reference`) | Dengan foreign key, `name`, `version`, dan `@type` yang dikirim klien hilang, padahal N7 menyebutnya milik rujukan. Bentuknya kini juga sama untuk resource yang dipilih dan yang tidak dipilih di `solution.yaml` |
| 3 | Resource yang dipakai sebagai nilai disimpan utuh: `query_product_stock.searchCriteria` | Sebelumnya dianggap rujukan, sehingga kriterianya hilang |
| 4 | Pengulangan dipotong di hal yang memang bisa dirujuk. Pembungkus seperti `relatedParty` (`role` dan pihaknya) disimpan sekali lagi, lalu pihaknya menjadi rujukan | Pembungkus tidak punya `id`; memotong di sana menghilangkan `role` |
| 5 | Sebuah resource tidak pernah menjadi baris di dalam record lain. Salinannya punya tabel sendiri (`depot_near`) | Baris di tabel resource adalah record yang muncul di daftarnya |
| 6 | Koordinat GeoJSON yang berupa daftar di dalam daftar tetap JSON (hanya TMF645, TMF777) | Satu angka di dalamnya tidak berarti apa-apa sendirian |
| 7 | Nama kolom dari spec didahulukan, dan nama kolom kami yang mengalah: `price_row_id` bila spec sudah punya `priceId`, `parent_row_id` bila sudah ada `parent` | Tidak ada atribut yang berganti nama |
| 8 | Nama tabel: nama di spec; bila sudah dipakai, nama pemiliknya ditambah atributnya; bila melewati 55 huruf, nama di spec dengan nomor | PostgreSQL membatasi 63 huruf, dan aplikasi menambahkan awalan component |
| 9 | Isi berkas (`base64`) disimpan sebagai `text` tanpa batas panjang | Sebagai kolom biasa batasnya 255 huruf |

Yang berbeda di jawaban API dibanding tanpa pilihan ini:

- Daftar yang kosong **di dalam** sebuah objek tidak ditulis. Daftar di tingkat record tetap ditulis `[]`.
- `id` sebuah bagian hanya ada bila spec menyebutnya, dan `href`-nya hanya bila klien mengirimnya. Sebelumnya keduanya dibuat sendiri.
- `version` sebuah rujukan adalah yang dikirim klien. Sebelumnya diganti server menjadi `1.0`.
- Waktu selalu ditulis dalam UTC (`Z`), di komputer mana pun service berjalan.
- Isi yang lebih dari 64 tingkat ditolak.

## 4. Gambar tabel

Hanya tabel utamanya. Tabel nilai kecil yang dipakai bersama (`time_period`, `money`, `quantity`) dan tabel rujukan yang sejenis tidak digambar. Lengkapnya ada di [daftar](07-normalisasi-daftar.md).

**Pesanan (TMF622), 109 tabel**

```mermaid
erDiagram
  product_order ||--|{ product_order_item : productOrderItem
  product_order_item |o--o{ product_order_item : "di dalamnya (parent_id, root_id)"
  product_order_item }o--o| product_ref_or_value : product
  product_order_item ||--o{ product_order_item_price : itemPrice
  product_order_item }o--o| product_offering_ref : productOffering
  product_order_item_price }o--o| price : price
  price }o--o| money : "taxIncludedAmount, dutyFreeAmount"
  product_order_item_price ||--o{ product_order_item_price_alteration : priceAlteration
  product_ref_or_value |o--o{ product_ref_or_value : "product (di dalamnya)"
  product_ref_or_value ||--o{ characteristic : productCharacteristic
  characteristic ||--o{ characteristic_value : "value, bila daftar"
  product_ref_or_value ||--o{ product_price : productPrice
  product_ref_or_value ||--o{ related_place_ref_or_value : place
  related_place_ref_or_value }o--o| place_ref_or_value : place
  product_ref_or_value ||--o{ related_party_or_party_role : relatedParty
  related_party_or_party_role }o--o| party_or_party_role : partyOrPartyRole
  product_order ||--o{ order_price : orderTotalPrice
  product_order ||--o{ related_party_ref_or_party_role_ref : relatedParty
  related_party_ref_or_party_role_ref }o--o| party_ref_or_party_role_ref : partyOrPartyRole
  product_order ||--o{ note : note
  product_order }o--o| billing_account_ref : billingAccount
  cancel_product_order }o--|| product_order_ref : productOrder
```

**Pelanggan (TMF632), 61 tabel**

```mermaid
erDiagram
  individual ||--o{ contact_medium : contactMedium
  individual ||--o{ individual_identification : individualIdentification
  individual_identification }o--o| attachment_ref_or_value : attachment
  individual ||--o{ characteristic : partyCharacteristic
  characteristic ||--o{ characteristic_value : "value, bila daftar"
  individual ||--o{ tax_exemption_certificate : taxExemptionCertificate
  tax_exemption_certificate ||--o{ tax_definition : taxDefinition
  individual ||--o{ related_party_or_party_role : relatedParty
  related_party_or_party_role }o--o| party_or_party_role : partyOrPartyRole
  party_or_party_role ||--o{ party_or_party_role_contact_medium : contactMedium
  party_or_party_role ||--o{ party_or_party_role_related_party : relatedParty
  party_or_party_role_related_party }o--o| party_ref_or_party_role_ref : "partyOrPartyRole (hanya rujukan)"
  organization ||--o{ organization_contact_medium : contactMedium
  organization ||--o{ organization_identification : organizationIdentification
  organization }o--o| organization_parent_relationship : organizationParentRelationship
  organization ||--o{ organization_child_relationship : organizationChildRelationship
  organization ||--o{ organization_related_party : relatedParty
  organization_related_party }o--o| party_or_party_role : partyOrPartyRole
```

**Katalog (TMF620), 87 tabel**

```mermaid
erDiagram
  category }o--o| category_ref : parent
  category ||--o{ product_offering_ref : productOffering
  product_offering ||--o{ product_offering_category : category
  product_offering }o--o| product_specification_ref : "productSpecification (diperiksa ada)"
  product_offering ||--o{ product_offering_price_ref_or_value : productOfferingPrice
  product_offering_price_ref_or_value }o--o| money : price
  product_offering ||--o{ characteristic_specification : productOfferingCharacteristic
  characteristic_specification ||--o{ characteristic_value_specification : characteristicValueSpecification
  product_offering ||--o{ bundled_product_offering : bundledProductOffering
  product_offering ||--o{ bundled_group_product_offering : bundledGroupProductOffering
  bundled_group_product_offering |o--o{ bundled_group_product_offering : "di dalamnya (parent_id, root_id)"
  product_offering_price }o--o| money : price
  product_offering_price ||--o{ tax_item : tax
  product_offering_price ||--o{ product_offering_price_relationship : popRelationship
  product_specification ||--o{ product_specification_product_spec_characteristic : productSpecCharacteristic
```

**Stok (TMF687), 59 tabel**

```mermaid
erDiagram
  product_stock }o--|| product_ref_or_value : stockedProduct
  product_stock }o--|| quantity : "productStockLevel, minStockLevel, …"
  product_stock }o--o| related_place_ref_or_value : place
  product_ref_or_value |o--o{ product_ref_or_value : "product (di dalamnya)"
  product_ref_or_value ||--o{ characteristic : productCharacteristic
  product_ref_or_value ||--o{ product_relationship : productRelationship
  product_relationship }o--o| product_ref : "product (hanya rujukan)"
  reserve_product_stock ||--o{ reserve_product_stock_item : reserveProductStockItem
  reserve_product_stock_item }o--o| product_ref_or_value : requestedProduct
  reserve_product_stock_item }o--o| quantity : "quantityRequested, quantityReserved"
  adjust_product_stock ||--|{ adjust_product_stock_item : adjustProductStockItem
  adjust_product_stock_item }o--o| product_stock_ref : productStockTarget
  check_product_stock ||--o{ check_product_stock_item : checkProductStockItem
  check_product_stock_item }o--o| product_stock_value : checkedProductStock
  query_product_stock }o--|| product_stock_value : searchCriteria
  query_product_stock ||--o{ query_product_stock_item : queryProductStockItem
```

**Tagihan (TMF678), 25 tabel**

```mermaid
erDiagram
  customer_bill }o--o| money : "amountDue, remainingAmount, …"
  customer_bill ||--o{ tax_item : taxItem
  customer_bill ||--o{ applied_payment : appliedPayment
  applied_payment }o--o| payment_ref : payment
  customer_bill }o--o| bill_cycle_ref : "billCycle (diperiksa ada)"
  customer_bill }o--o| billing_account_ref : billingAccount
  customer_bill ||--o{ related_party_ref_or_party_role_ref : relatedParty
  customer_bill ||--o{ attachment_ref_or_value : billDocument
  applied_customer_billing_rate }o--o| customer_bill_ref : "bill (diperiksa ada)"
  applied_customer_billing_rate ||--o{ characteristic : characteristic
  applied_customer_billing_rate ||--o{ applied_billing_tax_rate : appliedTax
  customer_bill_on_demand }o--|| billing_account_ref : billingAccount
  bill_cycle }o--o| bill_cycle_specification_ref : BillCycleSpecification
```

## 5. Cara isinya dibaca, ditulis, dan dicari

- **Dibaca** tingkat demi tingkat (`platform/tree`). Semua baris dari satu tabel di satu tingkat dibaca dengan satu query, berapa pun record dan atribut yang memilikinya. Satu query lebih dulu bertanya daftar mana yang ada isinya, karena kebanyakan daftar kosong. Baris di dalam baris ikut terbaca lewat `root_id`.
- **Ditulis** dalam satu transaksi. PATCH mengganti atribut yang dikirim beserta semua di bawahnya, dan tidak menyentuh yang lain. Baris yang tidak lagi dirujuk dihapus.
- **Dicari** lewat alamat mana pun:

```text
?relatedParty.partyOrPartyRole.id=42
?productOrderItem.product.productCharacteristic.name=warna&productOrderItem.product.productCharacteristic.value=merah
?filter=productOrderItem.product.productCharacteristic[?(@.name=='warna' && @.value=='merah')]
```

  Beberapa alamat lewat daftar yang sama berarti elemen yang sama. Nilai karakteristik dibandingkan menurut jenisnya: `value=16` menemukan angka 16 dan teks "16".

## 6. Bukti

Uji ini ikut dibuat di setiap service (`test/integration/<component>_tree_test.go`), jadi berlaku juga untuk aplikasi berikutnya. Isi lengkapnya ada di `internal/<component>/<resource>/testdata/full.json`.

| Yang dibuktikan di PostgreSQL 17 | Hasil |
|---|---|
| Isi dengan setiap atribut sampai tabel terdalam kembali sama persis | ke-20 resource: 2 pelanggan, 7 katalog, 2 pesanan, 5 stok, 4 tagihan (341 tabel) |
| PATCH satu bagian, menghapusnya, dan mengembalikannya tidak mengubah bagian lain | semua bagian dari semua resource yang punya PATCH |
| Tidak ada baris tanpa pemilik sesudah mengubah, menghapus, dan membuat ulang | semua tabel |
| 20 permintaan bersamaan: 20 record utuh; 20 PATCH ke satu record tidak tercampur | semua resource |
| Setiap atribut bisa dicari, dan nilai lain tidak menemukannya | 3.560 atribut. Yang tidak diuji 29: `id` record, dan yang tidak bisa dikirim klien |
| Tidak ada kolom `jsonb` atau daftar di luar pengecualian | diperiksa di `information_schema` |

**Waktu satu halaman berisi 25 record**, di komputer pemilik sambil tujuh jalur lain bekerja:

| Daftar | Seperti contoh resmi TM Forum | Dengan setiap atribut terisi |
|---|---|---|
| Pesanan (`productOrder`) | 3,3 KB per record: 28 query, **34 ms** | 487 KB per record: 169 query, 911 ms |
| Barang jual (`productOffering`) | 4,6 KB: 25 query, 17 ms | 28 KB: 59 query, 53 ms |
| Stok (`productStock`) | tidak ada contoh di spec | 35 KB: 40 query, 59 ms |
| Tagihan (`customerBill`) | dibuat lewat service, bukan API | 4,7 KB: 18 query, 10 ms |
| Orang dan organisasi | 0,4 KB: 3 query, 5 ms | 31 KB: 59 query, 100 ms |

Jumlah query mengikuti banyaknya tabel yang ada isinya, bukan banyaknya record. Pesanan dengan setiap atribut terisi tidak wajar (sekitar 2.000 baris per pesanan), dan hanya itu yang melewati batas 300 ms.

Uji ini menemukan satu kesalahan yang tidak terlihat dari kode: `productOrderItem.quoteItem` tersimpan tanpa terhubung ke barangnya, karena kunci di tabel barang dan kolom `quoteItemId` di tabel penawaran bernama sama di Go. Sudah diperbaiki untuk pilihan ini. **Mode lama punya kesalahan yang sama** dan tidak diubah (D10): `quoteItemId: "7"` yang dikirim kembali sebagai id internal barangnya.

## 7. Yang belum

- Mode ini hanya untuk generator Go. Generator NestJS tidak berubah.
- Contoh resmi TM Forum yang bertentangan dengan spec-nya sendiri ditolak dan dilewati saat pengisian awal: satu contoh TMF622 (`expressionValue` berupa objek, spec menyebut teks) dan satu contoh TMF678 (tanggal yang tidak ada).
- `documents/tmf685/3.0.0` bukan YAML yang sah, jadi tidak bisa dibaca generator mana pun.
