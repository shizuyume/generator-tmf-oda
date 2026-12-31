#!/usr/bin/env bash
# References between components on a real database (01-yaml-aplikasi.md, 3.7): generates a small solution of
# four APIs of TM Forum with tmfgen (people and organizations, offerings, and orders and bills that name them), puts
# scenarios/references/*.go into its internal/app, and runs them in both shapes of the application.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/references.sh <dir> [regular expression of test names]
#   scripts/references.sh --vet <dir>      only generate, format and vet them: no database needed
#
# Needs documents/ and the packages of generators/ (npm ci). The database must be disposable, and its name has to
# end with _test. Everything that listens does so on 127.0.0.1.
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
out=${1:?usage: scripts/references.sh [--vet] <dir> [names]}
here=$(pwd)
mkdir -p "$out/refs" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })
# orders are placed as the behavior of Penjualan says: a POST that is an action keeps its key in the journal; and
# bills are issued at an address of their own
mkdir -p "$out/refs/behaviors" && cp ../../specs/solutions/penjualan/behaviors/{order,bill}.yaml "$out/refs/behaviors/"
cat > "$out/refs/solution.yaml" <<'YAML'
apiVersion: oda-solution/v1
kind: Solution
name: refs
title: Rujukan
port: 4790
components:
  - { id: party, title: Pelanggan, spec: tmf632/5.0.0, resources: [individual, organization] }
  - { id: catalog, title: Katalog, spec: tmf620/5.0.0, resources: [category, productOffering, productOfferingPrice] }
  - { id: order, title: Pesanan, spec: tmf622/5.0.0, behavior: behaviors/order.yaml }
  - { id: bill, title: Tagihan, spec: tmf678/5.0.0, behavior: behaviors/bill.yaml }
references:
  - from: order.productOrder.relatedParty[role=Customer].partyOrPartyRole
    to: [party.individual, party.organization]
  - { from: order.productOrder.productOrderItem.productOffering, to: catalog.productOffering }
  - { from: bill.customerBill.relatedParty.partyOrPartyRole, to: [party.individual, party.organization] }
YAML
# what an earlier run copied in is no file of the generator: begin from nothing
app=$here/../../results/solutions/refs
rm -rf "$app"
node ../shared/cli.mjs solution generate "$out/refs/solution.yaml" > "$out/generate.log" 2>&1 || { cat "$out/generate.log"; exit 1; }
# the same components in another shape of the application say the same of themselves (02-daftar-kemampuan.md, T12)
split=$out/refs-split
rm -rf "$split" "$here/../../results/solutions/refs-split" && mkdir -p "$split/behaviors"
cp "$out"/refs/behaviors/*.yaml "$split/behaviors/"
sed -e 's/^name: refs$/name: refs-split/' -e 's/^port: 4790$/port: 4760/' "$out/refs/solution.yaml" > "$split/solution.yaml"
printf 'topology:\n  mode: per-component\n' >> "$split/solution.yaml"
node ../shared/cli.mjs solution generate "$split/solution.yaml" > "$out/generate-split.log" 2>&1 || { cat "$out/generate-split.log"; exit 1; }
compared=0
for list in "$app"/backend/api/*/capabilities.json; do
  id=$(basename "$(dirname "$list")")
  for other in $(find "$here/../../results/solutions/refs-split" -path "*/api/$id/capabilities.json"); do
    cmp -s "$list" "$other" || { echo "the list of $id is not the same in the other shape: $other"; exit 1; }
    compared=$((compared + 1))
  done
done
[ "$compared" -ge 4 ] || { echo "only $compared lists of the other shape were found"; exit 1; }
echo "OK    every list is the same in both shapes ($compared compared)"
cd "$app/backend"
for f in "$here"/scenarios/references/*_test.go; do cp "$f" "internal/app/$(basename "$f" _test.go)_scenario_test.go"; done
[ -z "$(gofmt -l internal/app)" ] || { echo "gofmt: $(gofmt -l internal/app)"; exit 1; }
go vet ./internal/app
go vet -tags integration ./internal/app
if [ -n "$vet_only" ]; then echo "OK    the application and its scenarios compile and pass vet"; exit 0; fi
go test -tags integration -count=1 -run "${2:-^Test(References|KeysKept|WhoAskedLeaves)}" ./internal/app
