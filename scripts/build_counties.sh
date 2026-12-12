#!/usr/bin/env bash
# Fetch and build Maine counties, each into its own data/<county> and docs/<county> folder.
#
#   scripts/build_counties.sh                    # all 16 counties, 3 at a time
#   scripts/build_counties.sh knox waldo         # just these
#   JOBS=2 scripts/build_counties.sh             # change how many run at once
#
# Each county logs to data/<county>/build.log. A county that fails doesn't stop the others;
# the summary at the end lists which ones failed. Serve one with:
#   uv run synthpop --study-area config/study_area_<county>.yaml --data data/<county> serve --port 8010
set -uo pipefail
cd "$(dirname "$0")/.."

ALL="androscoggin aroostook cumberland franklin hancock kennebec knox lincoln oxford penobscot
     piscataquis sagadahoc somerset waldo washington york"
COUNTIES="${*:-$ALL}"
JOBS="${JOBS:-3}"

build_one() {
  c="$1"
  cfg="config/study_area_$c.yaml"
  [ -f "$cfg" ] || { echo "FAIL $c: no $cfg"; return 1; }
  mkdir -p "data/$c"
  log="data/$c/build.log"
  start=$(date +%s)
  if uv run synthpop --study-area "$cfg" --data "data/$c" fetch >"$log" 2>&1 &&
     uv run synthpop --study-area "$cfg" --data "data/$c" build --docs "docs/$c" >>"$log" 2>&1; then
    echo "OK   $c ($(( ($(date +%s) - start) / 60 )) min)"
  else
    echo "FAIL $c (see $log)"
    return 1
  fi
}
export -f build_one

printf '%s\n' $COUNTIES | xargs -P "$JOBS" -I{} bash -c 'build_one {}'
