#!/usr/bin/env bash
# Scenarios of the test domain on a real database: generates the service into <dir>, puts
# scenarios/inspection/*.go into its internal/app, and runs them.
#
#   TEST_DATABASE_URL=postgres://… scripts/scenario.sh <dir> [regular expression of test names]
#
# The database must be disposable: every scenario starts from an empty one.
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=-p=2
out=${1:?usage: scripts/scenario.sh <dir> [names]}
mkdir -p "$out" && out=$(cd "$out" && pwd)
exe=$(go env GOEXE)
go build -o "$out/tmfoda$exe" ./cmd/tmfoda
# files that are written only once would stay as an earlier run left them
rm -rf "$out/inspection"
"$out/tmfoda$exe" --profile enterprise emit --force --domain internal/domain/testdata/inspection.domain.yaml -r "$out" -n inspection -p 3799 | grep -E "^(written|warning)" || true
rm -f "$out"/inspection/internal/app/*_scenario_test.go
for f in scenarios/inspection/*_test.go; do cp "$f" "$out/inspection/internal/app/$(basename "$f" _test.go)_scenario_test.go"; done
cd "$out/inspection"
# one per line: in a list with &&, set -e lets a failure through
go vet ./...
go vet -tags integration ./test/... ./internal/...
# what is not ok is shown, and stops here
# beside the application, not in it: the next run would count it as a file of the generator
go test -count=1 ./internal/... > "$out/unit-inspection.log" 2>&1 || { grep -v "no test files" "$out/unit-inspection.log" | grep -v "^ok"; exit 1; }
go test -tags integration -count=1 -run "${2:-^Test(Session|Files|Access|Actions|Review|Fill|Audit|Choice|Leftover)}" ./internal/app
