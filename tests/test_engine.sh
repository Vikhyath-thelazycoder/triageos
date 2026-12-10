#!/bin/sh
# test_engine.sh: Part B test cases (TB-1 … TB-9 in docs/PART_B_UNIX_API.md).
# Needs: make (bin/*), shell/model/nb.tsv (sh shell/train.sh), node (JSON checks).
set -u
cd "$(dirname "$0")/.."
B=bin
TMP=$(mktemp -d "${TMPDIR:-/tmp}/tengine.XXXXXX")
DPID= RPID= TPID=
cleanup() {
    for p in $DPID $RPID $TPID; do kill "$p" 2>/dev/null; done
    rm -rf "$TMP"
}
trap cleanup EXIT INT TERM
export DATA_DIR="$TMP/data"
pass=0 fail=0
ok()   { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
bad()  { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
t()    { if eval "$2"; then ok "$1"; else bad "$1" "${3:-}"; fi; }
js()   { node -e "const j=JSON.parse(require('fs').readFileSync(0,'utf8')); process.exit(($1) ? 0 : 1)"; }
# wait_for SECONDS COMMAND: poll every 0.1 s until COMMAND succeeds
wait_for() { n=$(($1 * 10)); while [ $n -gt 0 ]; do eval "$2" && return 0; sleep 0.1; n=$((n - 1)); done; return 1; }

[ -x $B/triage_worker ] || { echo "build first: make"; exit 2; }
[ -s shell/model/nb.tsv ] || sh shell/train.sh >/dev/null

# TB-1 100 concurrent writers (C test, own DATA_DIR)
out=$($B/test_store 2>&1)
t "TB-1 ticket_store: 100 concurrent writers -> 100 distinct whole records" '[ $? = 0 ]' "$out"

# TB-2 S1 payment complaint -> JSON with category payment, trace >= 9 steps
S1='I was charged twice for my order KV-20931. Rs 4,999 was debited two times from my card, please refund the extra amount.'
out=$(printf '%s\n' "$S1" | $B/triage_worker live); rc=$?
t "TB-2 triage_worker S1 -> payment/P1, trace >= 9 syscall steps" \
  '[ $rc = 0 ] && printf "%s" "$out" | js "j.ok && j.ticket.category===\"payment\" && j.ticket.priority===\"P1\" && j.trace.steps.length>=9 && j.trace.steps.some(s=>s.call===\"fork()\") && j.trace.steps.some(s=>/waitpid/.test(s.call)) && j.ticket.due-j.ticket.created===120"' "$out"

# TB-3 classifier missing -> exit 2, error in the trace
out=$(printf 'my parcel never arrived\n' | TRIAGE_SH=/nonexistent/triage.sh $B/triage_worker live 2>/dev/null); rc=$?
t "TB-3 triage.sh missing -> exit 2 with error in JSON" \
  '[ $rc = 2 ] && printf "%s" "$out" | js "!j.ok && /classifier failed/.test(j.error) && j.trace.steps.some(s=>s.name===\"Wait for child\")"' "rc=$rc $out"

# TB-4 5 KB input -> truncated to 1000 bytes, still classified and stored
big=$(awk 'BEGIN { for (i = 0; i < 100; i++) printf "my order is late again and nobody replies. "; print "" }')
out=$(printf '%s\n' "$big" | $B/triage_worker live); rc=$?
t "TB-4 5 KB input -> truncated to 1000, still ok" \
  '[ $rc = 0 ] && printf "%s" "$out" | js "j.ok && j.trace.steps[0].ret===1000 && /truncated to 1000/.test(j.trace.steps[0].detail) && j.ticket.text.length<=359"' "$out"

# extra: hostile text is data, never code; empty text and bad room are refused
printf '%s\n' 'charged twice $(touch '"$TMP"'/pwned) `touch '"$TMP"'/pwned2`; rm -rf /' | $B/triage_worker live >"$TMP/inj.json"; rc=$?
t "TB-2b shell metacharacters in the complaint are never executed" '[ $rc = 0 ] && [ ! -e "$TMP/pwned" ] && [ ! -e "$TMP/pwned2" ] && js "j.ok" <"$TMP/inj.json"'
printf '  \n' | $B/triage_worker live >/dev/null; rc1=$?
printf 'parcel late\n' | $B/triage_worker 'bad room!' 2>/dev/null; rc2=$?
t "TB-2c empty complaint and bad room -> exit 1" '[ $rc1 = 1 ] && [ $rc2 = 1 ]' "rc1=$rc1 rc2=$rc2"

# extra: 10 workers at once through the real pipeline -> 10 distinct ids
before=$($B/ticketctl --tsv | tail -n +2 | wc -l)
i=0; pids=
while [ $i -lt 10 ]; do
    printf 'rush %s: the app shows an error when I pay\n' $i | $B/triage_worker rush >"$TMP/rush.$i" & pids="$pids $!"
    i=$((i + 1))
done
for p in $pids; do wait "$p"; done
ids=$(cat "$TMP"/rush.* | node -e 'const L=require("fs").readFileSync(0,"utf8").trim().split("\n");console.log(new Set(L.map(l=>JSON.parse(l).ticket.id)).size)')
after=$($B/ticketctl --tsv | tail -n +2 | wc -l)
t "TB-1b 10 concurrent triage_workers -> 10 distinct tickets" '[ "$ids" = 10 ] && [ $((after - before)) = 10 ]' "ids=$ids added=$((after - before))"

# TB-9 resolve 4 -> record 4 gets a resolved timestamp; queue_report.sh reads ticketctl --tsv
$B/ticketctl resolve 4 >/dev/null; rc=$?
out=$($B/ticketctl -j show TKT-1004)
t "TB-9 ticketctl resolve 4 -> resolved set" '[ $rc = 0 ] && printf "%s" "$out" | js "j.num===4 && j.status===\"resolved\" && j.resolved>0"' "$out"
$B/ticketctl show 9999 2>/dev/null; rc=$?
rep=$(sh shell/queue_report.sh)
n=$($B/ticketctl --tsv | tail -n +2 | wc -l | tr -d ' ')
t "TB-9b missing id exit 2; queue_report.sh reads ticketctl --tsv" \
  '[ $rc = 2 ] && printf "%s" "$rep" | grep -q "$n tickets, $((n - 1)) open, 1 resolved"' "rc=$rc n=$n $rep"
grep -q "	ticket.resolve	4	" "$DATA_DIR/events.log"
t "TB-9c resolve is logged to events.log" '[ $? = 0 ]'

# TB-10..12 (P4 additions) room check under the lock, "already" exit 4, priority override, resolve-all
id5=$($B/ticketctl --tsv | awk -F'\t' '$2 == "rush" && $6 == 0 { print $1; exit }')
$B/ticketctl -r live resolve "$id5" 2>/dev/null; rc1=$?
$B/ticketctl -r live show "$id5" >/dev/null 2>&1; rc2=$?
st=$($B/ticketctl -j show "$id5" | node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).status)')
t "TB-10 ticketctl -r other-room cannot see or change a ticket (exit 2)" '[ $rc1 = 2 ] && [ $rc2 = 2 ] && [ "$st" = open ]' "rc1=$rc1 rc2=$rc2 status=$st"
$B/ticketctl -r rush refund "$id5" >/dev/null; rc1=$?
$B/ticketctl -r rush refund "$id5" >/dev/null; rc2=$?
$B/ticketctl -r rush priority "$id5" P0 >/dev/null; rc3=$?
$B/ticketctl -r rush priority "$id5" P9 >/dev/null 2>&1; rc4=$?
pr=$($B/ticketctl -j show "$id5" | node -e 'const t=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(t.priority+" "+t.refunded)')
t "TB-11 refund twice -> 0 then 4 (already); priority override; bad priority is usage" '[ $rc1 = 0 ] && [ $rc2 = 4 ] && [ $rc3 = 0 ] && [ $rc4 = 1 ] && [ "$pr" = "P0 true" ]' "$rc1 $rc2 $rc3 $rc4 $pr"
out=$($B/ticketctl -r rush resolve-all); left=$($B/ticketctl -r rush --tsv | awk -F'\t' 'NR > 1 && $6 == 0' | wc -l | tr -d ' ')
others=$($B/ticketctl --tsv | awk -F'\t' 'NR > 1 && $2 != "rush" && $6 == 0' | wc -l | tr -d ' ')
t "TB-12 resolve-all closes one room only: $out" '[ "$left" = 0 ] && [ "$others" -gt 0 ]' "left=$left others=$others"

# TB-5..7 sla_daemon: a ticket due in 2 s is escalated on the FIFO; USR1 reloads; TERM exits 0
printf 'P0 2\nP1 2\nP2 2\nP3 2\nP4 2\n' > "$DATA_DIR/sla.tsv"
out=$(printf 'the product is a bit slow to load, otherwise fine\n' | $B/triage_worker slatest)
num=$(printf '%s' "$out" | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(j.ticket.id+" "+j.ticket.priority)')
rm -f "$DATA_DIR/sla.tsv"
$B/sla_daemon 2>"$TMP/daemon.err" & DPID=$!
wait_for 2 '[ -p "$DATA_DIR/sla.fifo" ]'
cat "$DATA_DIR/sla.fifo" >"$TMP/fifo.out" & RPID=$!
start=$(date +%s)
wait_for 4 'grep -q "ESCALATE slatest ${num% *}" "$TMP/fifo.out" 2>/dev/null'; rc=$?
took=$(( $(date +%s) - start ))
line=$(grep "ESCALATE slatest" "$TMP/fifo.out")
old=${num#* }; want="P$(( ${old#P} > 0 ? ${old#P} - 1 : 0 ))"
t "TB-5 sla_daemon: ticket due in 2 s escalated on FIFO within 3 s" \
  '[ $rc = 0 ] && [ $took -le 3 ] && [ "$line" = "ESCALATE slatest ${num% *} $old $want" ] && $B/ticketctl -j show ${num% *} | js "j.escalated && j.priority===\"$want\""' \
  "rc=$rc took=${took}s line='$line' want $old->$want"
sleep 1.2
t "TB-5b escalated once only (flag stops repeats)" '[ "$(grep -c "ESCALATE slatest" "$TMP/fifo.out")" = 1 ]'

kill -USR1 $DPID
wait_for 2 'grep -q "sla.reload.*reloaded" "$DATA_DIR/events.log"'
t "TB-6 kill -USR1 -> reloaded in events.log" '[ $? = 0 ]'

kill -TERM $DPID; wait $DPID; rc=$?; DPID=
wait_for 2 '! kill -0 $RPID 2>/dev/null'; closed=$?; RPID=
t "TB-7 kill -TERM -> exit 0, FIFO closed (reader got EOF)" '[ $rc = 0 ] && [ $closed = 0 ] && grep -q "sla.stop" "$DATA_DIR/events.log"' "rc=$rc closed=$closed $(cat "$TMP/daemon.err")"

# TB-8 event_tail: lines that exist at start are skipped, then exactly the 3 appended lines
printf 'old 1\nold 2\n' > "$TMP/ev.log"
# tail_ready OUT LOG: append "sync" lines until the tail has printed one (it is following)
tail_ready() { _out=$1 _log=$2; wait_for 5 'printf "sync\n" >> "$_log"; sleep 0.2; grep -q sync "$_out"'; }
$B/event_tail "$TMP/ev.log" >"$TMP/tail.out" & TPID=$!
tail_ready "$TMP/tail.out" "$TMP/ev.log"
printf 'new 1\n' >> "$TMP/ev.log"; printf 'new 2\nnew 3\n' >> "$TMP/ev.log"
wait_for 2 '[ "$(grep -vc sync "$TMP/tail.out")" = 3 ]'
sleep 0.3
kill -TERM $TPID; wait $TPID; rc=$?; TPID=
t "TB-8 event_tail: append 3 lines -> exactly those 3 printed (old lines skipped)" \
  '[ "$(grep -v sync "$TMP/tail.out")" = "$(printf "new 1\nnew 2\nnew 3")" ] && [ $rc = 0 ]' "rc=$rc got: $(cat "$TMP/tail.out")"

: > "$TMP/ev.log"
$B/event_tail "$TMP/ev.log" >"$TMP/tail2.out" & TPID=$!
tail_ready "$TMP/tail2.out" "$TMP/ev.log"
: > "$TMP/ev.log"; sleep 0.3; printf 'fresh\n' >> "$TMP/ev.log"
wait_for 2 'grep -q fresh "$TMP/tail2.out"'; rc=$?
kill $TPID; wait $TPID 2>/dev/null; TPID=
t "TB-8b event_tail follows a truncated log from the top" '[ $rc = 0 ] && [ "$(grep -v sync "$TMP/tail2.out")" = fresh ]' "$(cat "$TMP/tail2.out")"

printf '\nengine tests: %d passed, %d failed\n' $pass $fail
[ $fail = 0 ]
