# jahra-talent-management-service. Every target is local; nothing here needs Docker.
GO      ?= go
export GOTOOLCHAIN = local
BIN     := bin/jahra-talent-management-service

.PHONY: build run test test-integration cover vet fmt lint vuln migrate-up migrate-down seed verify

build:
	$(GO) build -trimpath -o $(BIN) ./cmd/jahra-talent-management-service

run: build
	$(BIN) serve

test:
	$(GO) test ./...

# Needs a disposable PostgreSQL: TEST_DATABASE_URL=postgres://... make test-integration
test-integration:
	$(GO) test -count=1 -p 1 -tags integration ./...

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

verify: fmt vet test
