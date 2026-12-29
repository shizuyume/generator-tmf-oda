#!/usr/bin/env bash
# The orchestrator on a real database: generates a small solution with one into <dir>, puts
# scenarios/flow/*.go next to its engine, and runs them. The components are played by the tests, so that
# they can lose an answer, refuse, be slow, or be away.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/flow-scenario.sh <dir> [regular expression of test names]
#   scripts/flow-scenario.sh --vet <dir>      only generate, format and vet them: no database needed
#
# The database must be disposable, and its name has to end with _test: every scenario starts from
# an empty one. Everything that listens does so on 127.0.0.1.
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=${GOFLAGS:--p=2} HOST=127.0.0.1
vet_only=
if [ "${1:-}" = --vet ]; then vet_only=1; shift; fi
if [ -z "$vet_only" ]; then
  export TEST_DATABASE_URL=${SOLUTION_TEST_DATABASE_URL:-${TEST_DATABASE_URL:?set SOLUTION_TEST_DATABASE_URL}}
  name=${TEST_DATABASE_URL%%\?*}
  [[ "$name" == *_test ]] || { echo "the name of the database has to end with _test: these scenarios empty it"; exit 2; }
fi
out=${1:?usage: scripts/flow-scenario.sh [--vet] <dir> [names]}
mkdir -p "$out" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })
here=$(pwd -W 2>/dev/null || pwd)
cat > "$out/model.json" <<JSON
{ "apiVersion": "oda-solution-model/v1", "name": "flows", "language": "id", "timeZone": "Asia/Jakarta", "currency": "IDR", "port": 4899, "broker": "none",
  "components": [
    { "id": "buy", "title": "Pengadaan", "kind": "domain", "file": "$here/internal/domain/testdata/procurement.domain.yaml", "exchange": "buy.events" },
    { "id": "flow", "title": "Alur", "kind": "builtin", "builtin": "orchestrator", "exchange": "flow.events" } ] }
JSON
rm -f "$out"/app/internal/platform/flow/*_scenario_test.go "$out"/app/internal/app/*_scenario_test.go
go run ./cmd/tmfoda solution --model "$out/model.json" --out "$out/app" --module example.com/svc --force > "$out/generate.log" 2>&1 || { cat "$out/generate.log"; exit 1; }
for f in scenarios/flow/*_test.go; do cp "$f" "$out/app/internal/platform/flow/$(basename "$f" _test.go)_scenario_test.go"; done
cd "$out/app"
[ -z "$(gofmt -l internal/platform/flow internal/flow)" ] || { echo "gofmt: $(gofmt -l internal/platform/flow internal/flow)"; exit 1; }
go vet -tags integration ./internal/platform/flow/... ./internal/flow ./internal/app
go vet -tags "integration flowfail" ./internal/platform/flow
if [ -n "$vet_only" ]; then echo "OK    the engine and its scenarios compile and pass vet"; exit 0; fi
export FLOW_API=$here/../../docs/solution-engine/kontrak/flow-api.md
# some scenarios kill processes at points that only a build with flowfail has
go test -tags "integration flowfail" -count=1 -timeout 25m -run "${2:-.}" ${FLOW_TEST_FLAGS:-} ./internal/platform/flow
