# Dependency versions of the generated services

Recorded 2026-12-24 with Go **1.27.5**. The generated `go.mod` says `go 1.26.0`, the highest version one of the
dependencies asks for, so both supported Go releases (1.26 and 1.27) can build a service. `GOTOOLCHAIN=local`
stays: Go never downloads another toolchain by itself.

`templates/files/service/go.mod.tmpl` and `go.sum.static` hold one resolved and tested set; every service gets it.

| Module | Version |
|---|---|
| github.com/gin-gonic/gin | v1.12.0 (note 1) |
| gorm.io/gorm, gorm.io/driver/postgres | v1.31.2, v1.6.3 |
| github.com/jackc/pgx/v5 | v5.13.0 |
| github.com/golang-migrate/migrate/v4 | v4.20.1 |
| github.com/rabbitmq/amqp091-go | v1.17.0 |
| github.com/twmb/franz-go | v1.22.5 |
| github.com/golang-jwt/jwt/v5, MicahParks/keyfunc/v3 | v5.4.0, v3.9.2 |
| github.com/prometheus/client_golang | v1.25.0 |
| go.opentelemetry.io/otel, contrib otelgin | v1.48.0, v0.73.0 |
| golang.org/x/net (indirect) | v0.65.0: v0.63.0 has GO-2026-7051, which the webhook client reaches |

## Raising a version

1. Copy a generated service to an empty folder, change its `go.mod`, run `go mod tidy`.
2. `go build ./... && go vet ./... && go test ./...`, then `govulncheck ./...` (`go install golang.org/x/vuln/cmd/govulncheck@latest`).
3. Copy `go.mod` and `go.sum` into the two template files, re-record the golden files, run `scripts/build-sweep.sh`.

## Notes

1. **gin links `quic-go`** since v1.11 (`gin.go` imports its http3 package), which a service does not use. Accepted since
   2026-12-24: older gin gets no fixes, and the current tracing middleware needs v1.12.
2. **`gorm.io/datatypes` is not used.** Since the target is Postgres-only, a JSON column is
   declared as `gorm:"type:jsonb;serializer:json"`. The `json` serializer is registered in
   `gorm.io/gorm@v1.31.2/schema/serializer.go:35`, so no extra module is needed.
3. **amqp091-go publish concurrency (corrects the plan).** In v1.15.0,
   `Channel.PublishWithDeferredConfirm` takes `ch.m.Lock()` for the whole send
   (`channel.go`, body of `PublishWithDeferredConfirm`). Publishes on one channel are
   therefore already serialized by the library, and the adapter must **not** add its own
   mutex around publish. Confirms come from `PublishWithDeferredConfirmWithContext` followed
   by `DeferredConfirmation.WaitContext` (`confirms.go:244`), after `Channel.Confirm(false)`
   (`channel.go:2099`). A dropped connection surfaces through `Connection.NotifyClose` and
   `Channel.NotifyClose` (`channel.go:712`), which is what the single reconnect goroutine
   listens on.
4. **golang-migrate** uses the `pgx5://` scheme, registered by importing
   `github.com/golang-migrate/migrate/v4/database/pgx/v5`, plus `source/iofs` over an
   `embed.FS`. A `postgres://` DSN is rewritten to `pgx5://` in one helper.
5. **Race detector.** `go test -race` on this machine fails with
   `go: -race requires cgo; enable cgo by setting CGO_ENABLED=1`, because there is no C
   compiler. Race testing is therefore **not** a gate until gcc (MinGW-w64) is installed
   (decision D14; the user deferred the install until the generator is final).
6. **`golangci-lint` is not installed.** The generated `.golangci.yml` is only exercised once
   the user installs the linter locally.
