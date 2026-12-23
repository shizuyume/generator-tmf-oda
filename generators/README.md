# Generator

| Generator | Input | Perintah | Hasil default | Panduan |
|---|---|---|---|---|
| `be-go` | spec TMF, atau domain YAML | `bin/tmfoda emit` | `results/be-go` | [be-go/README.md](be-go/README.md) |
| `be-nest` | spec TMF | `tmfgen scaffold`, lalu `tmfgen emit` | `results/be-nest` | [be-nest/README.md](be-nest/README.md) |
| `fe-neudela` | spec TMF → YAML `neudela-fe/v1` + `<spec>.layout.yaml` | `tmfgen fe-spec --ui neudela`, lalu `tmfgen fe-gen scaffold` | `results/fe-neudela` | [fe-neudela/README.md](fe-neudela/README.md) |
| `fe-default` | YAML fe-spec dengan `ui.library: fe-default` | `tmfgen fe-gen scaffold`, lalu `fe-gen emit` | `results/fe-default` | [shared/fe-cra/README.md](shared/fe-cra/README.md) |
| `fe-lainnya/mui` | YAML fe-spec dengan `ui.library: mui` | sama | `results/fe-lainnya` | sama |
| `fe-lainnya/mcs-common` | YAML fe-spec mui dengan `output.mfe.federationTemplate: common-remote` | sama | `results/fe-lainnya` | sama |

`tmfgen` adalah wrapper di root repo untuk [shared/cli.mjs](shared/cli.mjs). Folder hasil diatur di [tmfgen.config.json](tmfgen.config.json), relatif terhadap file itu, dan bisa diganti per perintah dengan `--target-root` (backend) atau `--out` (frontend).

## Isi `shared/`

- `ingest/`, `ir/`: membaca spec TMF menjadi IR. Dipakai semua generator, termasuk Go lewat bridge. `ir-cache/` adalah salinannya untuk checkout tanpa `documents/`.
- `fe-cra/`: validasi fe-spec, FEIR, dan emitter untuk fe-default, mui, dan mcs-common.
- `paths.mjs`: letak semua folder.
- `tools/check-all.mjs`: menjalankan gate semua generator Node.

Setiap generator menyimpan `golden/` dan `tools/` miliknya sendiri. Untuk ketiga generator CRA, `golden/input/*.feir.json` adalah sumber golden-nya; YAML asalnya sudah tidak ada.
