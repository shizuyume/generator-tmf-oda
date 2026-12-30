#!/usr/bin/env bash
# What a client of TM Forum sees does not change with a behavior (02-daftar-kemampuan.md, T11): generates stock,
# orders and bills of the application Penjualan twice, with specs/solutions/penjualan/behaviors and without, runs
# each on a real database, and the conformance kits of the three components against it. Every request has to get
# the same status, and pass and fail the same assertions, both times.
#
#   SOLUTION_TEST_DATABASE_URL=postgres://… scripts/ctk-same.sh <dir>
#
# Needs documents/, the packages of generators/ (npm ci), and the network once, for newman. The database must be
# disposable, and its name has to end with _test: it is emptied for each of the two. Everything listens on
# 127.0.0.1, at ports 4792 and 4793.
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=${GOFLAGS:--p=2} HOST=127.0.0.1
export DATABASE_URL=${SOLUTION_TEST_DATABASE_URL:-${TEST_DATABASE_URL:?set SOLUTION_TEST_DATABASE_URL}}
name=${DATABASE_URL%%\?*}
[[ "$name" == *_test ]] || { echo "the name of the database has to end with _test: it is emptied"; exit 2; }
out=${1:?usage: scripts/ctk-same.sh <dir>}
here=$(pwd)
mkdir -p "$out" && out=$(cd "$out" && { pwd -W 2>/dev/null || pwd; })

# newman once, for all six kits: they find it through NODE_PATH. Its html reporter still names newman 4 as its peer,
# so npm takes the two together only as the kits of TM Forum were installed: without checking peers
if [ ! -d "$out/newman/node_modules/newman" ]; then
  mkdir -p "$out/newman"
  (cd "$out/newman" && npm init -y > /dev/null && npm install --no-audit --no-fund --legacy-peer-deps newman@^6.2.1 newman-reporter-html@^1.0.5 > install.log 2>&1) ||
    { tail -20 "$out/newman/install.log"; exit 1; }
fi
export NODE_PATH=$out/newman/node_modules MIGRATE_DATABASE_URL=$DATABASE_URL AUTH_MODE=entry RBAC_FILE=none AUTO_MIGRATE=false
export API_KEY=ctk-same-$RANDOM$RANDOM-a-key-for-one-run
export ENTRY_SECRET=ctk-same-$RANDOM$RANDOM$RANDOM-what-the-processes-sign-with

# results is what a run of a kit says, one line per request and one per assertion. An assertion that names the
# id of what this run made ("id is …") is named without it: an order is numbered with its behavior (3.7) and has
# a random id without. The messages of failures, which name such ids too, go to the .why file
results() {
  node -e '
    const fs = require("fs");
    const run = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).run;
    const lines = [], why = [];
    for (const x of run.executions) {
      lines.push(`${x.item.name} | ${x.response ? x.response.code : "no answer"}`);
      for (const a of x.assertions || []) {
        lines.push(`${x.item.name} | ${a.assertion.replace(/^id is .*/, "id is <the id of this run>")} | ${a.error ? "FAIL" : "ok"}`);
        if (a.error) why.push(`${x.item.name} | ${a.assertion} | ${a.error.message}`);
      }
    }
    fs.writeFileSync(process.argv[2], lines.join("\n") + "\n");
    fs.writeFileSync(process.argv[3], why.join("\n") + "\n");
  ' "$1" "$2" "$3"
}

# what an earlier run left is no file of the generator, and its ports would count as taken: begin from nothing
rm -rf "$here/../../results/solutions/ctk-with" "$here/../../results/solutions/ctk-without"
rm -rf "$out/with" "$out/without" # tmfgen also counts the ports of the solution files beside one
pid=
trap '[ -z "$pid" ] || kill "$pid" 2>/dev/null || true' EXIT
for kind in with without; do
  dir=$out/$kind
  # two solutions may not share a port, even one after the other
  if [ "$kind" = with ]; then export PORT=4792; else export PORT=4793; fi
  rm -rf "$dir" && mkdir -p "$dir/behaviors"
  cp ../../specs/solutions/penjualan/behaviors/*.yaml "$dir/behaviors/"
  behavior() { if [ "$kind" = with ]; then echo ", behavior: behaviors/$1.yaml"; fi; }
  cat > "$dir/solution.yaml" <<YAML
apiVersion: oda-solution/v1
kind: Solution
name: ctk-$kind
title: CTK $kind
port: $PORT
components:
  - { id: order, spec: tmf622/5.0.0$(behavior order) }
  - { id: stock, spec: tmf687/4.0.0$(behavior stock) }
  - { id: bill, spec: tmf678/5.0.0$(behavior bill) }
YAML
  # what an earlier run left is no file of the generator: begin from nothing
  app=$here/../../results/solutions/ctk-$kind
  rm -rf "$app"
  node ../shared/cli.mjs solution generate "$dir/solution.yaml" > "$dir/generate.log" 2>&1 || { cat "$dir/generate.log"; exit 1; }
  cd "$app/backend"
  go build -o "$dir/service.exe" "./cmd/ctk-$kind"
  "$dir/service.exe" migrate down --all > "$dir/migrate.log" 2>&1 || { cat "$dir/migrate.log"; exit 1; }
  "$dir/service.exe" migrate up >> "$dir/migrate.log" 2>&1 || { cat "$dir/migrate.log"; exit 1; }
  "$dir/service.exe" seed --force > "$dir/seed.log" 2>&1 || { tail -20 "$dir/seed.log"; exit 1; }
  "$dir/service.exe" serve > "$dir/serve.log" 2>&1 &
  pid=$!
  for _ in $(seq 120); do
    curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break
    kill -0 "$pid" 2>/dev/null || { tail -20 "$dir/serve.log"; exit 1; }
    sleep 0.5
  done
  for c in order stock bill; do
    (cd "ctk/$c/ctk" && node index.js > "$dir/ctk-$c.log" 2>&1) || true # failed assertions are compared, not refused
    [ -f "ctk/$c/jsonResults.json" ] || { tail -20 "$dir/ctk-$c.log"; exit 1; }
    results "ctk/$c/jsonResults.json" "$dir/$c.txt" "$dir/$c.why"
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
  cd "$here"
done

status=0
for c in order stock bill; do
  if diff "$out/with/$c.txt" "$out/without/$c.txt" > "$out/$c.diff"; then
    echo "same      $c: $(grep -c ' | ' "$out/with/$c.txt") lines, $(grep -c ' | FAIL$' "$out/with/$c.txt" || true) assertions fail both times ($out/with/$c.why)"
  else
    echo "DIFFERENT $c (with < > without):"; cat "$out/$c.diff"; status=1
  fi
done
exit $status
