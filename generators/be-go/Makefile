# tmfoda generator. Every target runs locally; none needs Docker.
export GOTOOLCHAIN = local
export GOFLAGS = -p=2

.PHONY: build test verify same-output golden-update render-sweep build-sweep compile-sweep scenario

build:
	go build -o bin/tmfoda ./cmd/tmfoda

test:
	go test ./...

verify:
	@test -z "$$(gofmt -l internal cmd templates/*.go)" || (gofmt -l internal cmd templates/*.go && exit 1)
	go vet ./...
	go test -count=1 ./...

# Applications without a solution.yaml get, byte for byte, what they got at scripts/same-output.base.
same-output:
	bash scripts/same-output.sh

# After an intended change to templates or the model builder.
golden-update:
	go test ./internal/emit -run Golden -update

render-sweep:
	bash scripts/render-sweep.sh

# OUT must be an empty directory, e.g. make build-sweep OUT=/tmp/tmfoda-sweep
build-sweep:
	bash scripts/build-sweep.sh $(OUT)

# Every spec: compiled, and its unit tests. FLAGS="-- --normal full" for tables in third normal form.
compile-sweep:
	bash scripts/compile-sweep.sh $(OUT) $(FLAGS)

# TEST_DATABASE_URL has to be a disposable database, e.g. make scenario DIR=/tmp/scenarios
scenario:
	bash scripts/scenario.sh $(DIR)
