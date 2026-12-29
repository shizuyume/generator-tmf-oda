#!/usr/bin/env bash
# Render every TMF component of ../../documents with --dry-run: runs the bridge,
# the model builder and every template (Go output is parsed and gofmt-ed), and
# writes nothing. Usage: scripts/render-sweep.sh [flags of emit]   (from generators/be-go/), such as
# --normal full for tables in third normal form.
set -u
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local
go build -o bin/tmfoda ./cmd/tmfoda || exit 1
out=bin/render-sweep   # never written: every emit below is a dry run
ok=0; fail=0
for d in "${TMFGEN_DOCUMENTS:-../../documents}"/*/*/; do
  if msg=$(bin/tmfoda emit "$d" -r "$out" --dry-run "$@" 2>&1); then
    ok=$((ok+1))
  else
    fail=$((fail+1)); echo "FAIL $d: $(echo "$msg" | grep -i error | head -1)"
  fi
done
echo "rendered ok=$ok fail=$fail"
