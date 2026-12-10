#!/bin/sh
# rush_hour.sh: fire N complaints at the same time, then show the queue order.
# Each complaint runs as a background job (&); the script waits for every PID.
# usage: rush_hour.sh [-n count] [-l] [-u url]
#   -l  local mode: run triage.sh directly (no server needed)
#   default: send each complaint to the API with submit_complaint.sh
set -eu

usage() { sed -n '4,6p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 1; }

DIR=$(cd "$(dirname "$0")" && pwd)
N=6 LOCAL=0 URL=${TRIAGE_URL:-http://127.0.0.1:10000}
while getopts n:lu:h opt; do
    case $opt in n) N=$OPTARG ;; l) LOCAL=1 ;; u) URL=$OPTARG ;; *) usage ;; esac
done
case $N in ''|*[!0-9]*|0) usage ;; esac

LIST="$DIR/data/scenarios.txt"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/rush.XXXXXX")
trap 'rm -rf "$TMP"' EXIT INT TERM
total=$(wc -l < "$LIST" | tr -d ' ')

echo "rush hour: $N complaints at once ($( [ "$LOCAL" = 1 ] && echo local || echo "API $URL"))"
pids= i=1
while [ "$i" -le "$N" ]; do
    line=$(sed -n "$(( (i - 1) % total + 1 ))p" "$LIST")
    if [ "$LOCAL" = 1 ]; then
        ( printf '%s\n' "$line" | sh "$DIR/triage.sh" | cut -f1-4 > "$TMP/$i" ) &
    else
        ( sh "$DIR/submit_complaint.sh" -u "$URL" -c "Rush $i" "$line" > "$TMP/$i" 2>&1 ) &
    fi
    pids="$pids $!"
    echo "  started job $i (pid $!)"
    i=$((i + 1))
done

failed=0
for p in $pids; do wait "$p" || failed=$((failed + 1)); done
echo "all jobs finished ($failed failed)"
echo
echo "queue order (highest priority first):"
for f in "$TMP"/*; do printf '%s\t%s\n' "$(basename "$f")" "$(cat "$f")"; done \
    | awk -F'\t' '{ p = "P9"; for (i = 2; i <= NF; i++) if ($i ~ /^P[0-4]$/) p = $i;
                    if (p == "P9" && match($0, /priority P[0-4]/)) p = substr($0, RSTART + 9, 2)
                    print p "\t" $0 }' \
    | sort -k1,1 -k2,2n | cut -f2- | sed 's/^/  #/'
[ "$failed" = 0 ]
