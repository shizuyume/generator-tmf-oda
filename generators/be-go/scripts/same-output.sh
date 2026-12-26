#!/usr/bin/env bash
# What the generator writes for an application without a solution.yaml is, byte for byte, what
# it wrote at the commit in scripts/same-output.base. This is how "existing applications do not
# change" (D10 in docs/solution-engine/00-rencana-induk.md) is kept.
#
#   scripts/same-output.sh               every input
#   scripts/same-output.sh tmf736 checklist
#
# The base moves only when a change of the templates is meant for every application. Then the new
# commit goes into same-output.base, on its own, and the message says what changed for them.
#
# The specs of TM Forum are not in git: TMFGEN_DOCUMENTS says where they are (default: documents/
# of this checkout). Without them those inputs are skipped, and it says so.
set -eu
cd "$(dirname "$0")/.."
export GOTOOLCHAIN=local GOFLAGS=${GOFLAGS:--p=2}
here=$PWD
generators=$(cd .. && pwd)
documents=${TMFGEN_DOCUMENTS:-$generators/../documents}
base=$(tr -d '[:space:]' < scripts/same-output.base)
work=$generators/.work/same-output
old=$work/$base # below generators/, so that the old code finds generators/node_modules too
exe=$(go env GOEXE)

if [ ! -f "$old/ready" ]; then
  rm -rf "$old"
  mkdir -p "$old"
  (cd ../.. && git -c core.autocrlf=false archive "$base" generators/be-go generators/be-nest generators/shared \
    generators/package.json generators/tmfgen.config.json specs/be specs/fe-neudela) | tar -x -C "$old"
  (cd "$old/generators/be-go" && go build -buildvcs=false -o "$old/tmfoda$exe" ./cmd/tmfoda)
  touch "$old/ready"
fi
go build -buildvcs=false -o "$work/tmfoda$exe" ./cmd/tmfoda

# <name> <spec, below documents/>, or <name> <domain definition, as it was at the base> <port>
inputs="tmf620 tmf620/5.0.0
tmf622 tmf622/5.0.0
tmf632 tmf632/5.0.0
tmf687 tmf687/4.0.0
tmf736 tmf736/5.0.0
procurement generators/be-go/internal/domain/testdata/procurement.domain.yaml 3799
inspection generators/be-go/internal/domain/testdata/inspection.domain.yaml 3799
checklist specs/be/operational-checklist.domain.yaml 3720
jahra specs/be/jahra-talent-management.domain.yaml 3740"

# generate <tmfoda> <its be-go folder> <where to> <name> <input> [<port>]
generate() {
  local tmfoda=$1 home=$2 to=$3 name=$4 input=$5 port=${6:-}
  if [ -n "$port" ]; then set -- --profile enterprise emit --domain "$input" -p "$port"; else set -- emit "$input"; fi
  rm -rf "${to:?}/$name"
  mkdir -p "$to"
  (cd "$home" && "$tmfoda" "$@" -n "$name" -r "$to") > "$to/$name.log" 2>&1 || { echo "FAIL  $name: $(grep -m1 error: "$to/$name.log")"; return 1; }
}

same=0 different=0 skipped=0 files=0
while read -r name input port; do
  if [ $# -gt 0 ] && [[ " $* " != *" $name "* ]]; then continue; fi
  if [ -n "$port" ]; then
    input=$old/$input
    stamp=$base
  else
    input=$documents/$input
    if [ ! -d "$input" ]; then echo "SKIP  $name: no $input"; skipped=$((skipped + 1)); continue; fi
    stamp=$(find "$input/openapi" "$input/userguide" \( -name '*.yaml' -o -name '*.yml' -o -name '*.json' -o -name '*.md' \) -type f -print0 2>/dev/null | sort -z | xargs -0 cat | sha256sum)
  fi
  # what the base wrote stays as it is, until its input changes
  if [ "$(cat "$old/out/$name.stamp" 2>/dev/null)" != "$stamp" ]; then
    generate "$old/tmfoda$exe" "$old/generators/be-go" "$old/out" "$name" "$input" "$port" || { different=$((different + 1)); continue; }
    echo "$stamp" > "$old/out/$name.stamp"
  fi
  generate "$work/tmfoda$exe" "$here" "$work/out" "$name" "$input" "$port" || { different=$((different + 1)); continue; }
  if diff -r "$old/out/$name" "$work/out/$name" > "$work/out/$name.diff" 2>&1; then
    same=$((same + 1))
    files=$((files + $(find "$work/out/$name" -type f | wc -l)))
  else
    different=$((different + 1))
    echo "FAIL  $name: not what ${base:0:8} wrote ($work/out/$name.diff)"
    diff -rq "$old/out/$name" "$work/out/$name" | head -8 | sed "s|$old/out/||; s|$work/out/|new: |; s|^|      |"
    head -30 "$work/out/$name.diff" | sed 's|^|      |'
  fi
done <<< "$inputs"
if [ $different -gt 0 ]; then echo "$different of $((same + different)) inputs give something else than at ${base:0:8}"; exit 1; fi
if [ $same -eq 0 ]; then echo "FAIL  nothing was compared"; exit 1; fi
echo "OK    $same inputs, $files files: the same as at ${base:0:8}$([ $skipped -gt 0 ] && echo " ($skipped skipped)")"
