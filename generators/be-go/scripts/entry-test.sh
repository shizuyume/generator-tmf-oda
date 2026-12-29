#!/usr/bin/env bash
# Tests of the parts that let people and systems in (platform/entry, platform/oidc, platform/bff) and count for charts (platform/stats),
# without a database: a small service is generated into <dir> once, gets these packages, and runs
# their tests. Whatever listens does so on 127.0.0.1.
#
#   scripts/entry-test.sh <dir> [package…]     without packages: all of them
#   FRESH=1 scripts/entry-test.sh <dir>        generates the service again, after a change of the other packages
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=-p=2
out=${1:?usage: scripts/entry-test.sh <dir> [package...]}
shift
mkdir -p "$out" && out=$(cd "$out" && pwd)
to=$out/entry/internal/platform
if [ -n "${FRESH:-}" ] || [ ! -d "$to" ]; then
  exe=$(go env GOEXE)
  go build -o "$out/tmfoda$exe" ./cmd/tmfoda
  "$out/tmfoda$exe" --profile enterprise emit --force --domain internal/domain/testdata/inspection.domain.yaml -r "$out" -n entry -p 3798 > "$out/entry.log"
fi
for p in entry oidc bff stats when capability filter; do
  [ -d "templates/files/platform/$p" ] || continue
  (cd "templates/files/platform/$p" && find . -type f -name '*.static') | while read -r f; do
    mkdir -p "$(dirname "$to/$p/$f")"
    sed 's#example.com/svc#example.com/tmf/entry#g' "templates/files/platform/$p/$f" > "$to/$p/${f%.static}.new"
    cmp -s "$to/$p/${f%.static}.new" "$to/$p/${f%.static}" || cp "$to/$p/${f%.static}.new" "$to/$p/${f%.static}"
    rm "$to/$p/${f%.static}.new"
  done
done
[ $# -gt 0 ] || set -- entry oidc bff stats
cd "$out/entry"
have=()
for p in "$@"; do [ -d "internal/platform/$p" ] && have+=("./internal/platform/$p/..."); done
bad=$(gofmt -l internal/platform/entry internal/platform/oidc internal/platform/bff 2>/dev/null || true)
if [ -n "$bad" ]; then echo "gofmt: $bad"; exit 1; fi
go vet "${have[@]}"
go test -count=1 "${have[@]}"
