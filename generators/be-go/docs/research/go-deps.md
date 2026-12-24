# Go backend dependency check (toolchain go1.23.3, GOTOOLCHAIN=local)

> Catatan sejarah: perbandingan ini dibuat untuk Go 1.23.3. Versi yang berlaku sekarang ada di `../go-gin/versions.md`.

Method: `proxy.golang.org/<mod>/@v/list` + `@v/<ver>.mod | grep '^go '` (+ `.info` for dates), checked 2026-12-20.
For every chosen version, the `go` line of each **direct require** was also checked (all <= 1.23.3).

**Important caveat on "1.23.x":** with GOTOOLCHAIN=local and go1.23.3, a module declaring `go 1.23.8`
(or any 1.23.N with N > 3) is rejected ("requires go >= 1.23.8"). Only `go 1.23`, `1.23.0` to `1.23.3` are accepted.
This rules out franz-go v1.19.x and kadm v1.16.1.

General rule: never run `go get -u` / `go get -u ./...`, because it will move to versions that need go 1.24+.
Pin exact versions in go.mod and run `go mod tidy` only.

## Kafka — recommend franz-go

- **github.com/twmb/franz-go v1.18.1** — `go 1.21` (2025-01-21). **CHOSEN.**
  - Rejected: v1.19.0–v1.19.5 `go 1.23.8` (needs a newer patch than 1.23.3); v1.20.0–v1.20.6 `go 1.24.0`; v1.21.x `go 1.25.0`; v1.22.0–v1.22.4 `go 1.26.0`.
  - Direct deps ok: klauspost/compress v1.17.11 (1.21), lz4/v4 v4.1.22, kmsg v1.9.0 (1.21), x/crypto v0.32.0 (1.20).
  - Status: very active (last release 2026-12). Pure Go, full protocol support, transactions, consumer groups, best API.
- **github.com/twmb/franz-go/pkg/kadm v1.16.0** — `go 1.21` (2025-04-13). **CHOSEN** (requires franz-go v1.18.1, so it matches).
  - Rejected: v1.16.1 `go 1.23.8`; v1.17.x `go 1.24.0`; v1.18.0 `go 1.25.0`; v1.19.0–v1.20.1 `go 1.26.0`.
- github.com/segmentio/kafka-go v0.4.51 — `go 1.23` (2026-04-23). No newer version is rejected (it is the newest).
  - Status: slow maintenance (one patch every few months, still v0.x). This is the fallback if a fresher release than franz-go's Jan-2025 one is needed.
- github.com/IBM/sarama v1.46.0 — `go 1.23.0` (2025-08-25).
  - Rejected: v1.46.1–v1.46.3 `go 1.24.0`; v1.47.0–v1.60.2 `go 1.25.0`; v1.61.0–v1.62.0 `go 1.26.0`.
  - Status: active, but it has a heavier API, a larger dependency graph (gokrb5, go-metrics), and a history of performance problems in consumer groups.
- **Rationale:** franz-go plus kadm gives the cleanest API, idempotent and transactional producers, and admin operations, with a minimal dependency graph. The cost is being pinned to v1.18.1 (about 23 months old). If that age is unacceptable, use kafka-go v0.4.51.

## OIDC / JWKS — recommend keyfunc

- **github.com/MicahParks/keyfunc/v3 v3.8.0** — `go 1.21` (2026-02-11). **CHOSEN.**
  - Rejected: v3.8.1, v3.8.2, v3.9.0–v3.9.2 `go 1.25.0`.
  - Deps: jwkset v0.11.0 (`go 1.21`), golang-jwt/jwt/v5 v5.2.2 (MVS lifts it to the pinned v5.3.1), x/time v0.9.0 (lifted to v0.12.0).
  - Note: MVS keeps jwkset at v0.11.0. jwkset v0.12.0 is also `go 1.21`, but v0.13.0 is `go 1.27.0`, so never `-u` it.
  - Rationale: plugs straight into golang-jwt v5 (`jwt.Parse(tok, k.Keyfunc)`), refreshes JWKS in the background, has the fewest deps. Active.
- github.com/coreos/go-oidc/v3 v3.15.0 — `go 1.23.0` (2025-07-30).
  - Rejected: v3.16.0, v3.17.0 `go 1.24.0`; v3.18.0–v3.22.0 `go 1.25.0`.
  - Brings go-jose/v4 and x/oauth2 and uses its own token verifier rather than golang-jwt. Use it only if OIDC discovery or an RP login flow is needed. Active.
- github.com/lestrrat-go/jwx/v2 v2.1.6 — `go 1.23.0` (2025-04-29).
  - Rejected: v2.1.7 `go 1.25.0`.
  - The v2 line is in maintenance mode (v3 is the main line). It duplicates golang-jwt and has a large API. Not recommended.

## Redis

- **github.com/redis/go-redis/v9 v9.18.0** — `go 1.21` (2026-02-16). **CHOSEN.**
  - Rejected: v9.19.0–v9.22.0 `go 1.24`; v9.23.0–v9.24.1 `go 1.26.0`.
  - Status: official client, very active.

## OpenTelemetry (matching otel v1.38.0)

- **go.opentelemetry.io/otel/sdk v1.38.0** — `go 1.23.0` (2025-08-29). **CHOSEN** (exact match).
  - Rejected: v1.39.0–v1.41.0 `go 1.24.0`; v1.42.0–v1.46.0 `go 1.25.0`; v1.47.0, v1.48.0 `go 1.26.0`.
- **go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc v1.38.0** — `go 1.23.0`. **CHOSEN** (same rejections as sdk).
  - Pulls grpc v1.75.0 (1.23.0), protobuf v1.36.8 (1.23), proto/otlp v1.7.1 (1.23.0), and cenkalti/backoff/v5 v5.0.3 (1.23). All ok.
- **go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin v0.63.0** — `go 1.23.0` (2025-08-29). **CHOSEN.**
  - Contrib v0.63.0 is the release paired with otel v1.38.0. It requires gin v1.10.1, which matches the pin exactly.
  - Rejected: v0.64.0–v0.66.0 `go 1.24.0`; v0.67.0–v0.71.0 `go 1.25.0`; v0.72.0, v0.73.0 `go 1.26.0`.
- **gorm.io/plugin/opentelemetry v0.1.16** — `go 1.22` (2025-07-18). This is the newest version, so none are rejected.
  - Requires otel v1.35 and sdk v1.32 (MVS lifts these to v1.38.0, ok) and gorm v1.25.10 (lifted to v1.31.2).
  - Caveat: its go.mod also lists clickhouse, mysql and sqlite drivers, logrus, and the opencensus/jaeger/ot propagators. These add to the module graph and go.sum, but they are only compiled if imported (use only the `tracing` package).
  - Status: low activity (no release since 2025-07).
  - Alternative: about 60 lines of hand-written gorm callbacks (Before/After Create/Query/Update/Delete/Raw spans), which avoids the graph bloat. Choose that if go.sum size or download time matters.

## OpenAPI validation — recommend kin-openapi

- **github.com/getkin/kin-openapi v0.135.0** — `go 1.22.5` (2026-04-08). **CHOSEN.**
  - Rejected: v0.136.0 `go 1.26`; v0.137.0–v0.153.0 `go 1.25`; v0.154.0 `go 1.26`.
  - Deps: oasdiff/yaml and yaml3 v0.0.9 (1.22.5), go-openapi/jsonpointer v0.21.0, gorilla/mux v1.8.0, perimeterx/marshmallow, and woodsbury/decimal128. All ok.
  - Status: very active, de facto standard. Its `openapi3filter` validates requests and responses, and it handles OAS 3.0 (the TMF specs).
- github.com/pb33f/libopenapi-validator v0.4.7 — `go 1.23.0` (2025-06-02).
  - Rejected: v0.5.0–v0.9.2 `go 1.24.7`; v0.9.3 `go 1.24.7`; v0.9.4–v0.13.9 `go 1.25.0`; v0.13.10–v0.14.0 `go 1.25.7`; v0.14.1–v0.17.1 `go 1.26.0`.
  - Status: active, but it is pinned to a version 18 months old, the v0.x API churns, and it pulls libopenapi v0.22.2 and speakeasy jsonpath. Not recommended.

## JSONPath (TMF630 `filter=`) — recommend theory/jsonpath (AST to SQL), with a restricted subset

- **github.com/theory/jsonpath v0.20.0** — `go 1.23` (2026-12-15). This is the newest version, so none are rejected (every release since v0.4.0 is `go 1.23`).
  - Deps: testify and yaml.v3 only. RFC 9535 compliant, and it exposes a typed AST (`spec` package), so you can parse, check that the input stays inside the allowed subset, and translate it to a SQL/JSONB predicate instead of evaluating it in memory. Active.
- github.com/ohler55/ojg v1.28.10 — `go 1.18` (2026-11-24). None rejected. Zero deps, active, fast.
  - Uses the Goessner dialect plus its own extensions, so it is not RFC 9535. It is evaluation-oriented, and its AST is less convenient for SQL translation.
- github.com/PaesslerAG/jsonpath v0.1.1 — no `go` line (2019-05-16). Unmaintained since 2019, built on gval. **Reject.**
- **Rationale:** TMF630 filters must become DB predicates. A library that evaluates over documents does not help much, but a parser does.
  - Use theory/jsonpath to parse into the RFC AST, then whitelist node types (`$[?@.a == 'x']`, `&&`/`||`, comparisons, nested member paths).
  - A hand-written recursive-descent parser for the same subset (about 300 LOC) is also fine. It is preferable if exact grammar parity with the existing NestJS implementation matters more than RFC conformance.

## Testing

- **github.com/testcontainers/testcontainers-go v0.38.0** — `go 1.23.0` (2025-07-15). **CHOSEN.**
  - Rejected: v0.39.0, v0.40.0 `go 1.24.0`; v0.41.0–v0.44.0 `go 1.25.0`; v0.45.0 `go 1.26.0`.
  - Deps ok: docker/docker v28.2.2+incompatible, moby/go-archive v0.1.0 (1.23.0), gopsutil/v4 v4.25.5 (1.23), x/crypto v0.37.0, x/sys v0.32.0.
  - Warning: it is a large graph (the docker client), so expect a heavy first `go test` compile on 2.5 GB RAM. Put it behind a build tag (`//go:build integration`).
- **github.com/testcontainers/testcontainers-go/modules/postgres v0.38.0** — `go 1.23.0`. **CHOSEN** (same rejections). It pulls pgx/v5 v5.5.4, lib/pq, and mdelapenya/tlscert v0.2.0 (1.23).
- **github.com/stretchr/testify v1.12.1** — `go 1.17` (2026-08-17). This is the newest version, so none are rejected. It now depends on go.yaml.in/yaml/v3. Active.

## Logging

- **log/slog** is stdlib and was added in Go 1.21 (Aug 2023). It is available in go1.23.3, so no dependency is needed.

## Config — recommend caarlos0/env

- **github.com/caarlos0/env/v11 v11.4.1** — `go 1.18` (2026-05-01). **CHOSEN.**
  - Rejected: v11.4.2 `go 1.26.0`.
  - Zero deps, struct tags, twelve-factor env-only config. That fits a generated service. Active.
- github.com/knadh/koanf/v2 v2.4.1 — `go 1.23.0` (2026-10-18). Newest is ok, so none are rejected.
  - Deps: go-viper/mapstructure/v2 v2.4.0, koanf/maps, and copystructure. Each provider and parser is a separate module.
  - Worth using only if layered file+env+flags config is needed.

## Generator side

- text/template and embed are stdlib (embed since Go 1.16).
- **github.com/spf13/cobra v1.10.2** — `go 1.15` (2025-12-03). This is the newest version, so none are rejected. Deps: pflag v1.0.9, go.yaml.in/yaml/v3 v3.0.4. Active.
- **github.com/santhosh-tekuri/jsonschema/v6 v6.0.3** — `go 1.21` (2026-06-28). This is the newest version, so none are rejected. Its only dep is x/text. Active, supports draft 2020-12.
- YAML:
  - **gopkg.in/yaml.v3 v3.0.1** has no `go` line (2022-05-27). The original repository is archived and no longer maintained. Its maintained continuation is **go.yaml.in/yaml/v3 v3.0.6** (`go 1.16`, 2026-10-13), which has the same API under a new import path. testify, cobra and sigs.k8s.io/yaml already depend on it. Prefer go.yaml.in/yaml/v3 v3.0.6.
  - **sigs.k8s.io/yaml v1.6.0** — `go 1.22` (2025-07-24). This is the newest version, so none are rejected. It converts YAML to JSON and then uses `encoding/json` tags.
  - Use sigs.k8s.io/yaml only if you want config structs to reuse json tags and feed straight into JSON Schema validation, which is a good fit with santhosh-tekuri/jsonschema. Otherwise use go.yaml.in/yaml/v3.
