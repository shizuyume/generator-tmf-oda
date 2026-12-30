#!/usr/bin/env bash
# Actions with effects on a real database: generates the parts of the tests (the golden of
# internal/emit: internal/ir/testdata/parts.oas.yaml with parts.behavior.yaml) into <dir>, puts
# scenarios/parts/*.go into its internal/app, and runs them: locks, searches through references, numbers,
# and what GET /capabilities tells each caller.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/parts.sh <dir> [regular expression of test names]
#   scripts/parts.sh --vet <dir>      only generate, format and vet them: no database needed
#
# The database must be disposable, and its name has to end with _test. Everything that listens does
# so on 127.0.0.1.
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=${GOFLAGS:--p=2} HOST=127.0.0.1
vet_only=
if [ "${1:-}" = --vet ]; then vet_only=1; shift; fi
if [ -z "$vet_only" ]; then
  export TEST_DATABASE_URL=${SOLUTION_TEST_DATABASE_URL:-${TEST_DATABASE_URL:?set SOLUTION_TEST_DATABASE_URL}}
  name=${TEST_DATABASE_URL%%\?*}
  [[ "$name" == *_test ]] || { echo "the name of the database has to end with _test"; exit 2; }
fi
out=${1:?usage: scripts/parts.sh [--vet] <dir> [names]}
mkdir -p "$out" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })
# a file changed by hand stops generate from writing anything: begin from nothing
rm -rf "$out/parts"
TMFODA_KEEP=$out go test -count=1 ./internal/emit -run 'TestGolden/parts'
for f in scenarios/parts/*_test.go; do cp "$f" "$out/parts/internal/app/$(basename "$f" _test.go)_scenario_test.go"; done
cd "$out/parts"
[ -z "$(gofmt -l .)" ] || { echo "gofmt: $(gofmt -l .)"; exit 1; }
# one per line: in a list with &&, set -e lets a failure through
go vet ./...
go vet -tags integration ./internal/app
if [ -n "$vet_only" ]; then echo "OK    parts and its scenarios compile and pass vet"; exit 0; fi
go test -tags integration -count=1 -run "${2:-.}" ./internal/app
