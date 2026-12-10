#!/bin/sh
# submit_complaint.sh: send one complaint to the Complaint Prioritization API.
# usage: submit_complaint.sh [-u url] [-r room] [-o order_id] [-c customer] [-n] [text]
#        text comes from the argument, or from stdin when no argument is given
#   -n   dry run: print the JSON body and exit
# exit: 0 created/duplicate, 1 usage, 2 network or server error, 3 rejected (4xx)
set -eu

usage() { sed -n '3,6p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 1; }

URL=${TRIAGE_URL:-http://127.0.0.1:10000} ROOM=live ORDER= CUSTOMER="Terminal user" DRY=0
while getopts u:r:o:c:nh opt; do
    case $opt in
        u) URL=$OPTARG ;; r) ROOM=$OPTARG ;; o) ORDER=$OPTARG ;; c) CUSTOMER=$OPTARG ;;
        n) DRY=1 ;; *) usage ;;
    esac
done
shift $((OPTIND - 1))
if [ $# -gt 0 ]; then text=$*; else text=$(cat); fi
[ -n "$text" ] || usage

# JSON string escaping: backslash first, then quotes, then control characters
json_str() { printf '%s' "$1" | tr '\n\r\t' '   ' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

body=$(printf '{"room":"%s","customer":"%s","order_id":"%s","text":"%s"}' \
    "$(json_str "$ROOM")" "$(json_str "$CUSTOMER")" "$(json_str "$ORDER")" "$(json_str "$text")")
[ "$DRY" = 1 ] && { printf '%s\n' "$body"; exit 0; }

key="cli-$$-$(date +%s)"
out=$(mktemp "${TMPDIR:-/tmp}/submit.XXXXXX"); trap 'rm -f "$out"' EXIT INT TERM
meta=$(curl -sS -o "$out" -w '%{http_code} %{time_total}' -X POST "$URL/api/complaints" \
    -H 'Content-Type: application/json' -H "Idempotency-Key: $key" --data-binary "$body") \
    || { echo "submit: cannot reach $URL" >&2; exit 2; }
code=${meta% *} secs=${meta#* }

# pull a few fields out of the JSON reply without jq
field() { sed -n "s/.*\"$1\":\"\\{0,1\\}\\([^\",}]*\\).*/\\1/p" "$out" | head -n 1; }
case $code in
    200|201)
        printf 'ticket %s  priority %s  team %s  category %s  (%s, %s ms)\n' \
            "$(field id)" "$(field priority)" "$(field team)" "$(field category)" "$code" \
            "$(awk -v s="$secs" 'BEGIN { printf "%d", s * 1000 }')"
        ;;
    4??) echo "submit: rejected ($code): $(field message)" >&2; exit 3 ;;
    *)   echo "submit: server error ($code)" >&2; exit 2 ;;
esac
