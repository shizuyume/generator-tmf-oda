#!/usr/bin/env bash
# Scenarios of a solution on a real database: generates the demo solution of the tests into
# <dir>, puts scenarios/solution/*.go into its internal/app, and runs them.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/solution.sh <dir> [regular expression of test names]
#   scripts/solution.sh --vet <dir>      only generate, format and vet them, and run the unit tests: no database needed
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
out=${1:?usage: scripts/solution.sh [--vet] <dir> [names]}
mkdir -p "$out" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })
rm -f "$out"/demo/internal/app/*_scenario_test.go
TMFODA_KEEP=$out go test -count=1 ./internal/emit -run 'TestGolden/solution'
for f in scenarios/solution/*_test.go; do cp "$f" "$out/demo/internal/app/$(basename "$f" _test.go)_scenario_test.go"; done
cd "$out/demo"
[ -z "$(gofmt -l .)" ] || { echo "gofmt: $(gofmt -l .)"; exit 1; }
# one per line: in a list with &&, set -e lets a failure through
go vet ./...
go vet -tags integration ./test/... ./internal/app
# what is not ok is shown, and stops here
# beside the application, not in it: the next run would count it as a file of the generator
go test -count=1 ./internal/... > "$out/unit-demo.log" 2>&1 || { grep -v "no test files" "$out/unit-demo.log" | grep -v "^ok"; exit 1; }
if [ -n "$vet_only" ]; then echo "OK    the solution and its scenarios compile and pass vet"; exit 0; fi
go test -tags integration -count=1 -run "${2:-.}" ./internal/app
