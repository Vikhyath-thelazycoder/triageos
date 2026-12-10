#!/bin/sh
# sessions.sh: run every Part A and Part B program for real and save each terminal session
# as text ("$ command" + output) for the report screenshots. render.mjs turns them into PNGs.
# usage: tests/screens/sessions.sh [outdir]   (default docs/screens/terminal; needs make and web/dist)
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT" || exit 2
OUT=${1:-docs/screens/terminal}
mkdir -p "$OUT"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/screens.XXXXXX")
PORT=$((21000 + $$ % 9000))
BASE=http://127.0.0.1:$PORT
GW= DPID= TPID=
cleanup() {
    for p in $TPID $DPID $GW; do kill "$p" 2>/dev/null; done
    wait 2>/dev/null
    rm -rf "$WORK"
}
trap cleanup EXIT INT TERM

# c CMD: show the prompt line, then run it in this shell (so jobs and variables persist)
c() { printf '$ %s\n' "$*"; eval "$*"; }
wait_for() { _n=0; while ! eval "$1"; do _n=$((_n + 1)); [ $_n -gt 50 ] && return 1; sleep 0.1; done; }

# ---------------------------------------------------------------- Part A (shell)
{ c 'sh shell/train.sh'; } > "$OUT/A1-train.txt" 2>&1

{
    c "printf 'I was charged twice for order KV-20931. Rs 4,998 left my account for one pair of headphones.' | sh shell/triage.sh"
    c "printf 'Someone hacked my account and placed an order I did not make. Please block it urgently!' | sh shell/triage.sh"
    c "printf 'Love the app. It would be nice to have a gift wrap option at checkout.' | sh shell/triage.sh"
} > "$OUT/A2-triage.txt" 2>&1

# a real gateway for the API scripts (its own data directory)
export DATA_DIR="$WORK/gateway"
PORT=$PORT PUBLIC_DIR=web/dist ADMIN_PIN= node server/index.js >/dev/null 2>&1 & GW=$!
wait_for "curl -fs $BASE/api/health >/dev/null"

{
    c "sh shell/submit_complaint.sh -u $BASE -r reportroom -c 'Riya Sharma' -o KV-20931 'I was charged twice for order KV-20931. Rs 4,998 left my account for one pair of headphones.'"
} > "$OUT/A3-submit.txt" 2>&1
{ c "sh shell/rush_hour.sh -u $BASE -n 6"; } > "$OUT/A7-rush-hour.txt" 2>&1
{ c 'sh shell/queue_report.sh'; } > "$OUT/A4-queue-report.txt" 2>&1
{ c 'sh shell/sla_monitor.sh -1'; } > "$OUT/A5-sla-monitor.txt" 2>&1
{ c "sh shell/api_health.sh -u $BASE"; } > "$OUT/A6-api-health.txt" 2>&1
kill $GW; wait $GW 2>/dev/null; GW=

# ---------------------------------------------------------------- Part B (C, POSIX system calls)
export DATA_DIR="$WORK/engine"
mkdir -p "$DATA_DIR"
{
    c "printf 'I was charged twice for order KV-20931. Rs 4,998 left my account for one pair of headphones.' | ./bin/triage_worker demo > /tmp/result.json; echo \"exit \$?\""
    cp /tmp/result.json "$WORK/result.json"
    c 'node tests/screens/trace.mjs /tmp/result.json'
} > "$OUT/B1-triage-worker.txt" 2>&1

{ c './bin/test_store'; } > "$OUT/B2-concurrent-writers.txt" 2>&1

{
    c "printf 'P0 2\\nP1 2\\nP2 2\\nP3 2\\nP4 2\\n' > \$DATA_DIR/sla.tsv   # 2-second SLAs for the demo"
    c "printf 'the product is a bit slow to load, otherwise fine' | ./bin/triage_worker slademo > /dev/null"
    c 'rm $DATA_DIR/sla.tsv'
    c './bin/ticketctl -r slademo list'
    c './bin/sla_daemon & DPID=$!'
    wait_for '[ -p "$DATA_DIR/sla.fifo" ]'
    c 'cat $DATA_DIR/sla.fifo &'
    c 'sleep 3'
    c './bin/ticketctl -r slademo list'
    c 'kill -USR1 $DPID'
    sleep 0.3
    c 'kill -TERM $DPID; wait $DPID; echo "sla_daemon exit status $?"'
    DPID=
    sleep 0.2
    c 'tail -n 4 $DATA_DIR/events.log'
} > "$OUT/B3-sla-daemon.txt" 2>&1

{
    c './bin/event_tail $DATA_DIR/events.log & TPID=$!'
    sleep 0.5
    c "printf 'My parcel was due on Monday and it still has not arrived.' | ./bin/triage_worker tailroom > /dev/null"
    c './bin/ticketctl -r tailroom reply 3'
    c './bin/ticketctl -r tailroom resolve 3'
    sleep 1
    c 'kill $TPID'
    TPID=
} > "$OUT/B4-event-tail.txt" 2>&1

{
    c './bin/ticketctl list'
    c './bin/ticketctl -r demo refund 1; echo "exit $?"'
    c './bin/ticketctl -r demo refund 1; echo "exit $?   (4 = already refunded: the fcntl lock saw the flag)"'
    c './bin/ticketctl -r slademo show 1; echo "exit $?   (2 = ticket belongs to another room)"'
    c './bin/ticketctl -r demo priority 1 P0'
    c './bin/ticketctl -j -r demo show 1'
} > "$OUT/B5-ticketctl.txt" 2>&1

# ---------------------------------------------------------------- all tests
{ c 'make test 2>&1 | grep -E "tests:|^# (pass|fail)|^ok   still"'; } > "$OUT/T1-make-test.txt" 2>&1

# no machine paths in the report: the repo root becomes ~/triageos
for f in "$OUT"/*.txt; do
    sed "s|$ROOT|~/triageos|g" "$f" > "$WORK/clean" && cat "$WORK/clean" > "$f"
done
ls "$OUT"
