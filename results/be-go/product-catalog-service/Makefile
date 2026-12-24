# product-catalog-service. Every target is local; nothing here needs Docker.
GO      ?= go
export GOTOOLCHAIN = local
BIN     := bin/product-catalog-service

.PHONY: build run test test-integration cover vet fmt lint vuln migrate-up migrate-down seed ctk verify

build:
	$(GO) build -trimpath -o $(BIN) ./cmd/product-catalog-service

run: build
	$(BIN) serve

test:
	$(GO) test ./...

# Needs a disposable PostgreSQL: TEST_DATABASE_URL=postgres://... make test-integration
test-integration:
	$(GO) test -count=1 -p 1 -tags integration ./test/integration/... ./internal/app

cover:
	$(GO) test -coverprofile=coverage.out ./...
	$(GO) tool cover -func=coverage.out | tail -1

vet:
	$(GO) vet ./...

fmt:
	@test -z "$$(gofmt -l .)" || (gofmt -l . && exit 1)

lint:
	golangci-lint run

vuln:
	govulncheck ./...

migrate-up: build
	$(BIN) migrate up

migrate-down: build
	$(BIN) migrate down 1

seed: build
	$(BIN) seed

# Runs the Open API CTK kits against a running service (needs Node; newman is
# installed locally by npm). The x-api-key header is taken from $API_KEY.
ctk:
	cd ctk/tmf620/ctk && npm install --no-audit --no-fund && node index.js

verify: fmt vet test
