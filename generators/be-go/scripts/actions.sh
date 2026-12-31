#!/usr/bin/env bash
# Every action of a component carried out as its capability list says, without a test written for it
# (02-daftar-kemampuan.md, T10): generates an application and runs its test/integration TestEveryAction on a real
# database.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/actions.sh <dir> [regular expression of actions]
#       the parts of the tests (the golden of internal/emit: internal/ir/testdata/parts.oas.yaml with
#       parts.behavior.yaml), generated into <dir>
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/actions.sh --penjualan <dir> [regular expression of actions]
#       stock, orders and bills of the application Penjualan (TMF687, 622 and 678 with
#       specs/solutions/penjualan/behaviors), generated with tmfgen into results/solutions/penjualan-aksi;
#       needs documents/ and the packages of generators/ (npm ci)
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/actions.sh --demo <dir> [regular expression of actions]
#       the domains of the demo solution of the tests (internal/domain/testdata), with steps and with effects
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/actions.sh --app <name> <dir> [regular expression of actions]
#       a whole application, specs/solutions/<name>, generated into <dir>/results
#   scripts/actions.sh --vet [--penjualan | --demo | --app <name>] <dir>      only generate, format and vet: no database needed
#
# The database must be disposable, and its name has to end with _test: every action begins by emptying its
# tables.
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=${GOFLAGS:--p=2} HOST=127.0.0.1
vet_only= penjualan= app= golden=parts dir=parts
while :; do
  case "${1:-}" in
    --vet) vet_only=1; shift ;;
    --penjualan) penjualan=1; shift ;;
    --demo) golden=solution dir=demo; shift ;;
    --app) app=${2:?--app needs the name of an application}; shift 2 ;;
    *) break ;;
  esac
done
if [ -z "$vet_only" ]; then
  export TEST_DATABASE_URL=${SOLUTION_TEST_DATABASE_URL:-${TEST_DATABASE_URL:?set SOLUTION_TEST_DATABASE_URL}}
  name=${TEST_DATABASE_URL%%\?*}
  [[ "$name" == *_test ]] || { echo "the name of the database has to end with _test"; exit 2; }
fi
out=${1:?usage: scripts/actions.sh [--vet] [--penjualan | --demo | --app <name>] <dir> [actions]}
here=$(pwd)
mkdir -p "$out" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })
if [ -n "$app" ]; then
  # what an earlier run left is no file of the generator: begin from nothing
  rm -rf "${out:?}/results/$app"
  TMFGEN_SOLUTION_RESULTS=$out/results node ../shared/cli.mjs solution generate "$app" > "$out/generate.log" 2>&1 || { cat "$out/generate.log"; exit 1; }
  cd "$out/results/$app/backend"
elif [ -n "$penjualan" ]; then
  mkdir -p "$out/penjualan-aksi/behaviors"
  cp ../../specs/solutions/penjualan/behaviors/*.yaml "$out/penjualan-aksi/behaviors/"
  cat > "$out/penjualan-aksi/solution.yaml" <<'YAML'
apiVersion: oda-solution/v1
kind: Solution
name: penjualan-aksi
title: Aksi Penjualan
port: 4791
components:
  - { id: order, spec: tmf622/5.0.0, behavior: behaviors/order.yaml }
  - { id: stock, spec: tmf687/4.0.0, behavior: behaviors/stock.yaml }
  - { id: bill, spec: tmf678/5.0.0, behavior: behaviors/bill.yaml }
YAML
  # what an earlier run left is no file of the generator: begin from nothing
  app=$here/../../results/solutions/penjualan-aksi
  rm -rf "$app"
  node ../shared/cli.mjs solution generate "$out/penjualan-aksi/solution.yaml" > "$out/generate.log" 2>&1 || { cat "$out/generate.log"; exit 1; }
  cd "$app/backend"
else
  # a file changed by hand stops generate from writing anything: begin from nothing
  rm -rf "${out:?}/$dir"
  TMFODA_KEEP=$out go test -count=1 ./internal/emit -run "TestGolden/$golden"
  cd "$out/$dir"
fi
[ -z "$(gofmt -l .)" ] || { echo "gofmt: $(gofmt -l .)"; exit 1; }
go vet -tags integration ./test/integration
if [ -n "$vet_only" ]; then echo "OK    the application and the test of every action compile and pass vet"; exit 0; fi
go test -tags integration -count=1 -v -run "TestEveryAction/${2:-.}" ./test/integration
