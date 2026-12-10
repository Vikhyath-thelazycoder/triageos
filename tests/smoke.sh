#!/bin/sh
# smoke.sh: start the gateway (or use URL), check health, static page and 404 JSON.
# usage: tests/smoke.sh [base-url]
set -eu

BASE=${1:-}
PID=
if [ -z "$BASE" ]; then
    PORT=${PORT:-18080}
    PORT=$PORT PUBLIC_DIR=${PUBLIC_DIR:-prototype} node server/index.js >/dev/null 2>&1 &
    PID=$!
    trap 'kill $PID 2>/dev/null' EXIT INT TERM
    BASE=http://127.0.0.1:$PORT
    i=0
    until curl -fs "$BASE/api/health" >/dev/null 2>&1; do
        i=$((i + 1)); [ $i -gt 50 ] && { echo "FAIL server did not start"; exit 2; }
        sleep 0.1
    done
fi

fail=0
check() { # name expected-code url [grep-pattern]
    code=$(curl -s -o /tmp/smoke.$$ -w '%{http_code}' "$3")
    if [ "$code" = "$2" ] && { [ -z "${4:-}" ] || grep -q "$4" /tmp/smoke.$$; }; then
        printf 'ok   %-22s %s\n' "$1" "$code"
    else
        printf 'FAIL %-22s got %s\n' "$1" "$code"; fail=1
    fi
}

check "health"            200 "$BASE/api/health" '"ok":true'
check "index page"        200 "$BASE/"           'TriageOS'
check "unknown api route" 404 "$BASE/api/nope"   '"code":"not_found"'
check "path traversal"    403 "$BASE/..%2f..%2fetc%2fpasswd" '"code":"forbidden"'
check "malformed url"     400 "$BASE/%E0"         '"code":"bad_path"'
check "still alive"       200 "$BASE/api/health" '"ok":true'
rm -f /tmp/smoke.$$
exit $fail
