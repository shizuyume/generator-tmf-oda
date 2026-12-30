#!/usr/bin/env bash
# Every action of a component carried out as its capability list says, without a test written for it
# (02-daftar-kemampuan.md, T10): generates the parts of the tests (the golden of internal/emit:
# internal/ir/testdata/parts.oas.yaml with parts.behavior.yaml) into <dir> and runs its
# test/integration TestEveryAction on a real database.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/actions.sh <dir> [regular expression of actions]
#   scripts/actions.sh --vet <dir>      only generate, format and vet it: no database needed
#
# The database must be disposable, and its name has to end with _test: every action begins by
# emptying its tables.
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
out=${1:?usage: scripts/actions.sh [--vet] <dir> [actions]}
mkdir -p "$out" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })
# a file changed by hand stops generate from writing anything: begin from nothing
rm -rf "$out/parts"
TMFODA_KEEP=$out go test -count=1 ./internal/emit -run 'TestGolden/parts'
cd "$out/parts"
[ -z "$(gofmt -l .)" ] || { echo "gofmt: $(gofmt -l .)"; exit 1; }
go vet -tags integration ./test/integration
if [ -n "$vet_only" ]; then echo "OK    parts and the test of every action compile and pass vet"; exit 0; fi
go test -tags integration -count=1 -v -run "TestEveryAction/${2:-.}" ./test/integration
