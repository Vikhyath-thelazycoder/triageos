#!/bin/sh
# api_health.sh: check each API endpoint's status code and response time.
# usage: api_health.sh [-u base_url]          exit: 0 all pass, 1 usage, 5 any failure
set -eu

URL=${TRIAGE_URL:-http://127.0.0.1:10000}
while getopts u:h opt; do
    case $opt in u) URL=${OPTARG%/} ;; *) echo "usage: $0 [-u base_url]" >&2; exit 1 ;; esac
done

if [ -t 1 ]; then OK=$(tput setaf 2)✔$(tput sgr0) BAD=$(tput setaf 1)✘$(tput sgr0); else OK=✔ BAD=✘; fi
printf 'API health for %s\n\n  %-4s %-7s %-34s %-6s %s\n' "$URL" "" METHOD PATH CODE TIME
fail=0
# method  path  expected-code
while read -r method path want; do
    [ -z "$method" ] && continue
    meta=$(curl -s -o /dev/null -m 10 -X "$method" -w '%{http_code} %{time_total}' "$URL$path" 2>/dev/null) || meta="000 0"
    code=${meta% *}; ms=$(awk -v s="${meta#* }" 'BEGIN { printf "%d ms", s * 1000 }')
    if [ "$code" = "$want" ]; then mark=$OK; else mark=$BAD; fail=1; fi
    printf '  %-4s %-7s %-34s %-6s %s\n' "$mark" "$method" "$path" "$code" "$ms"
done <<'EOF'
GET  /api/health          200
GET  /                    200
GET  /api/no-such-route   404
EOF
echo
[ "$fail" = 0 ] && echo "all endpoints healthy" || { echo "some endpoints failed"; exit 5; }
