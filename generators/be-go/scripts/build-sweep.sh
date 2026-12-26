#!/usr/bin/env bash
# Emit a sample of components (one service each, plus a multi-component service
# and the enterprise example), then go build + vet (also with the integration
# tag) + unit tests in each. Sequential on purpose: it is memory-bound.
# Usage: scripts/build-sweep.sh <empty-outdir>
set -u
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=-p=2
out=${1:?usage: scripts/build-sweep.sh <empty-outdir>}
mkdir -p "$out" && out=$(cd "$out" && pwd)
go build -o bin/tmfoda ./cmd/tmfoda || exit 1
gen=$PWD/bin/tmfoda
cd ../..
docs=${TMFGEN_DOCUMENTS:-documents}
run() {
  local name=$1; shift
  for spec in "$@"; do
    if [[ "$spec" == *.yaml ]]; then a=(--profile enterprise emit --domain "$spec"); else a=(--tmfgen-root generators emit "$spec"); fi
    "$gen" "${a[@]}" -r "$out" -n "$name" > "$out/$name.emit.log" 2>&1 || { echo "EMIT-FAIL $name $spec"; return; }
  done
  ( cd "$out/$name" && go build ./... && go vet ./... && go vet -tags integration ./test/... ./internal/app && go test -count=1 ./internal/... ) \
    > "$out/$name.build.log" 2>&1 && echo "OK   $name" || { echo "FAIL $name"; grep -v '^ok\|no test files' "$out/$name.build.log" | head -15; }
}
last() { ls -d "$docs"/$1/*/ | tail -1; }
run c620 "$docs"/tmf620/5.0.0
run c622 "$docs"/tmf622/5.0.0
run c673 "$docs"/tmf673/4.0.0
run c688 "$docs"/tmf688/4.0.0
run c684 "$docs"/tmf684/1.0.0
run c672 "$docs"/tmf672/5.1.0
run c641 "$(last tmf641)"
run c637 "$docs"/tmf637/5.0.0
run c921 "$(ls -d "$docs"/tmf921/*/ | head -1)"
run c632 "$(last tmf632)"
run geo "$docs"/tmf673/4.0.0 "$docs"/tmf674/4.0.0 "$docs"/tmf675/4.0.0
run proc generators/be-go/internal/domain/testdata/procurement.domain.yaml
run insp generators/be-go/internal/domain/testdata/inspection.domain.yaml
echo "services in $out"
