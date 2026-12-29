#!/usr/bin/env bash
# Generate every TMF component, compile it, and run the unit tests of its resources. Each is written over the
# last one as a service of the same name, so what they share is compiled once and a spec takes seconds;
# build-sweep.sh builds a few whole services instead. With tables in third normal form the tests send
# every attribute there is through memory and back.
#
#   scripts/compile-sweep.sh <empty dir> [-- <flags of emit>] [<api/version>…]
#   scripts/compile-sweep.sh /tmp/sweep -- --normal full
#   scripts/compile-sweep.sh /tmp/sweep -- --normal full tmf622/5.0.0 tmf638/5.0.0
set -u
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=${GOFLAGS:--p=2}
out=${1:?usage: scripts/compile-sweep.sh <empty dir> [-- <flags of emit>] [<api/version>…]}
shift
flags=()
if [ "${1:-}" = "--" ]; then
  shift
  while [ $# -gt 0 ] && [[ "$1" != tmf*/* ]]; do flags+=("$1"); shift; done
fi
documents=$(cd "${TMFGEN_DOCUMENTS:-../../documents}" && pwd)
mkdir -p "$out" && out=$(cd "$out" && pwd)
gen=$PWD
exe=$out/tmfoda$(go env GOEXE)
go build -o "$exe" ./cmd/tmfoda || exit 1
specs=("$@")
if [ ${#specs[@]} -eq 0 ]; then mapfile -t specs < <(cd "$documents" && ls -d */*/ | sed 's#/$##'); fi
ok=0; fail=0
for spec in "${specs[@]}"; do
  # the shared packages stay; what belongs to the last spec goes
  rm -rf "$out/sweep/internal"/tmf* "$out/sweep"/{test,migrations,cmd,.tmfoda-manifest.json}
  if ! "$exe" --tmfgen-root "$gen/.." emit "$documents/$spec" "${flags[@]}" --force -n sweep --module example.com/tmf/sweep -r "$out" > "$out/emit.log" 2>&1; then
    fail=$((fail + 1)); echo "FAIL $spec: $(grep -m1 error: "$out/emit.log" | cut -c1-200)"; continue
  fi
  package=$(ls "$out/sweep/internal" | grep '^tmf')
  if (cd "$out/sweep" && go vet "./internal/$package/..." && go test "./internal/$package/...") > "$out/test.log" 2>&1; then
    ok=$((ok + 1)); echo "ok   $spec: $(grep -c '^ok' "$out/test.log") resources"
  else
    fail=$((fail + 1)); echo "FAIL $spec"; grep -v "^ok\|no test files" "$out/test.log" | cut -c1-200 | head -8 | sed 's/^/     /'
  fi
done
echo "compiled and tested ok=$ok fail=$fail"
[ $fail -eq 0 ]
