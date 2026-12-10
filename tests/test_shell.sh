#!/bin/sh
# test_shell.sh: Part A test cases (TA-1 … TA-10 in docs/PART_A_SHELL.md).
set -u
cd "$(dirname "$0")/.."
S=shell
TMP=$(mktemp -d "${TMPDIR:-/tmp}/tshell.XXXXXX")
PID=
trap 'rm -rf "$TMP"; [ -n "$PID" ] && kill "$PID" 2>/dev/null' EXIT INT TERM
pass=0 fail=0
ok()   { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
bad()  { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
t()    { if eval "$2"; then ok "$1"; else bad "$1" "${3:-}"; fi; }

# TA-5 train: accuracy >= 85% (train.sh exits 3 below target)
out=$(sh $S/train.sh 2>&1); rc=$?
acc=$(printf '%s\n' "$out" | sed -n 's/.*hold-out accuracy \([0-9.]*\)%.*/\1/p')
t "TA-5 train.sh hold-out accuracy ${acc}% >= 85%" '[ $rc = 0 ] && [ -s $S/model/nb.tsv ]' "$out"

# TA-1..3 + fixture: every case gets the expected category, severity, priority, team
TAB=$(printf '\t')
n=0 miss=
while IFS=$TAB read -r c s p team text; do
    n=$((n + 1))
    got=$(printf '%s\n' "$text" | sh $S/triage.sh | cut -f1-4)
    [ "$got" = "$c$TAB$s$TAB$p$TAB$team" ] || miss="$miss\n     case $n: want $c/$s/$p/$team got $(printf '%s' "$got" | tr '\t' /)"
done <<EOF
$(tail -n +2 tests/fixtures/triage_cases.tsv)
EOF
t "TA-1..3 triage.sh $n fixture cases (category, severity, priority, team)" '[ -z "$miss" ]' "$(printf "$miss")"

# TA-4 empty input
printf '   \n' | sh $S/triage.sh >/dev/null 2>"$TMP/err"; rc=$?
t "TA-4 triage.sh empty stdin exits 1" '[ $rc = 1 ] && grep -q "no text" "$TMP/err"'

# safety: shell metacharacters in the text are data, never executed
printf '%s\n' 'charged twice $(touch '"$TMP"'/pwned) `touch '"$TMP"'/pwned2`; rm -rf /' | sh $S/triage.sh >/dev/null
t "triage.sh does not execute text (\$(…), backticks, ;)" '[ ! -e "$TMP/pwned" ] && [ ! -e "$TMP/pwned2" ]'

# TA-6 JSON escaping for quotes, backslashes and newlines
json=$(sh $S/submit_complaint.sh -n -o 'KV-1' 'He said "refund" now \ please
second line')
t "TA-6 submit_complaint.sh builds valid JSON" 'printf "%s" "$json" | node -e "JSON.parse(require(\"fs\").readFileSync(0,\"utf8\"))"' "$json"

# ticket fixture relative to now (see docs/PART_A_SHELL.md for columns)
now=$(date +%s)
awk -v now="$now" 'BEGIN { OFS = "\t"
 print "id","room","created","due","first_reply","resolved","category","severity","priority","team","escalated","confidence"
 print "TKT-1001","live",now-300,now-180,0,0,"payment","high","P1","Billing",1,0.90
 print "TKT-1002","live",now-200,now+30,0,0,"security","critical","P0","Trust & Safety",0,0.98
 print "TKT-1003","live",now-100,now+200,0,0,"delivery","medium","P2","Logistics",0,0.89
 print "TKT-1004","live",now-500,now-400,now-450,0,"product","medium","P3","Fulfilment",0,0.94
 print "TKT-1005","live",now-900,now-800,0,now-10,"refund","high","P2","Billing",0,0.91
 print "TKT-1006","live",now-50,now+3550,0,0,"feedback","low","P4","Customer care",0,0.86
 print "TKT-1007","live",now-700,now-640,0,0,"security","critical","P0","Trust & Safety",1,0.95
 print "TKT-1008","live",now-60,now+240,now-30,0,"delivery","high","P2","Logistics",0,0.40
 print "TKT-1009","live",now-1000,now-100,now-950,now-900,"payment","high","P1","Billing",0,0.88
 print "TKT-1010","live",now-30,now+870,0,0,"product","medium","P3","Fulfilment",0,0.37 }' > "$TMP/tickets.tsv"

# TA-7 queue report counts
rep=$(sh $S/queue_report.sh -f "$TMP/tickets.tsv")
t "TA-7 queue_report.sh totals (10 tickets, 8 open, 2 resolved)" 'printf "%s" "$rep" | grep -q "10 tickets, 8 open, 2 resolved"' "$rep"
t "TA-7 queue_report.sh P0=2 P2=2 breached=2 oldest=TKT-1007" \
  'printf "%s" "$rep" | grep -Eq "P0 +2 " && printf "%s" "$rep" | grep -Eq "P2 +2 " && printf "%s" "$rep" | grep -Eq "SLA breached +2" && printf "%s" "$rep" | grep -q "TKT-1007"' "$rep"

# TA-8 SLA monitor: exactly the breached ids, exit 4
mon=$(sh $S/sla_monitor.sh -1 -f "$TMP/tickets.tsv"); rc=$?
br=$(printf '%s\n' "$mon" | awk '/BREACHED/ { print $2 }' | sort | tr '\n' ' ')
t "TA-8 sla_monitor.sh lists TKT-1001 TKT-1007 as breached, TKT-1002 due soon" \
  '[ "$br" = "TKT-1001 TKT-1007 " ] && printf "%s" "$mon" | grep -q "DUE SOON.*TKT-1002" && [ $rc = 4 ]' "$mon"

# TA-10 rush hour (local): 6 jobs, queue sorted P0 first, P4 last
rush=$(sh $S/rush_hour.sh -l -n 6); rc=$?
order=$(printf '%s\n' "$rush" | grep '^  #' | grep -Eo 'P[0-4]' | tr '\n' ' ')
t "TA-10 rush_hour.sh -l runs 6 jobs and sorts: $order" '[ $rc = 0 ] && [ "$order" = "P0 P1 P2 P2 P3 P4 " ]' "$rush"

# TA-9 api_health: down server fails, live server passes
sh $S/api_health.sh -u http://127.0.0.1:1 >/dev/null 2>&1; rc=$?
t "TA-9 api_health.sh against a dead server exits 5" '[ $rc = 5 ]'
DATA_DIR="$TMP/data" PORT=18081 PUBLIC_DIR=prototype node server/index.js >/dev/null 2>&1 & PID=$!
i=0; until curl -fs http://127.0.0.1:18081/api/health >/dev/null 2>&1 || [ $i -gt 50 ]; do i=$((i + 1)); sleep 0.1; done
t "TA-9 api_health.sh against the live gateway passes" 'sh $S/api_health.sh -u http://127.0.0.1:18081 >/dev/null'

# TA-6 against the real API: 201 created, 200 duplicate, 4xx rejected with exit 3
U=http://127.0.0.1:18081
out=$(sh $S/submit_complaint.sh -u $U -o KV-20931 -c "Riya Sharma" 'I was charged twice for order KV-20931, "Rs 4,998" \ gone'); rc=$?
t "TA-6 submit_complaint.sh -> 201, payment P1" '[ $rc = 0 ] && printf "%s" "$out" | grep -Eq "^ticket TKT-[0-9]+ +priority P1 +team Billing .*\(201,"' "$out"
out=$(sh $S/submit_complaint.sh -u $U -o KV-20931 -c "Riya Sharma" 'I was charged twice for order KV-20931, "Rs 4,998" \ gone'); rc=$?
t "TA-6c same text again -> 200 duplicate" '[ $rc = 0 ] && printf "%s" "$out" | grep -q "(200,"' "$out"
sh $S/submit_complaint.sh -u $U "too short" >/dev/null 2>"$TMP/err"; rc=$?
t "TA-6b submit_complaint.sh reports a rejected request with exit 3" '[ $rc = 3 ] && grep -q "rejected (422)" "$TMP/err"' "$(cat "$TMP/err")"

# TA-10 rush hour through the API: 6 parallel curl jobs, queue sorted P0 first
rush=$(sh $S/rush_hour.sh -n 6 -u $U 2>&1); rc=$?
order=$(printf '%s\n' "$rush" | grep '^  #' | grep -Eo 'P[0-4]' | tr '\n' ' ')
t "TA-10b rush_hour.sh via API: 6 tickets sorted: $order" '[ $rc = 0 ] && [ "$order" = "P0 P1 P2 P2 P3 P4 " ]' "$rush"

echo
echo "shell tests: $pass passed, $fail failed"
[ "$fail" = 0 ]
