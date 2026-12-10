#!/bin/sh
# sla_monitor.sh: list open, unanswered tickets that breached or are about to breach SLA.
# The shell twin of csrc/sla_daemon.c: this one polls with sleep, the daemon uses SIGALRM.
# usage: sla_monitor.sh [-f tickets.tsv] [-w warn_seconds] [-i interval] [-1]
#   -w  also list tickets due within this many seconds (default 60)
#   -i  repeat every N seconds until Ctrl-C (default 5); -1 runs once
# exit: 0 nothing breached, 4 at least one breach (single run), 2 no input
set -eu

usage() { sed -n '4,6p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 1; }

ROOT=$(cd "$(dirname "$0")/.." && pwd)
FILE= WARN=60 EVERY=5 ONCE=0
while getopts f:w:i:1h opt; do
    case $opt in f) FILE=$OPTARG ;; w) WARN=$OPTARG ;; i) EVERY=$OPTARG ;; 1) ONCE=1 ;; *) usage ;; esac
done
case $WARN$EVERY in *[!0-9]*) usage ;; esac

if [ -n "$FILE" ]; then
    [ -r "$FILE" ] || { echo "sla_monitor: cannot read $FILE" >&2; exit 2; }
    src() { cat "$FILE"; }
elif [ -x "$ROOT/bin/ticketctl" ]; then
    src() { "$ROOT/bin/ticketctl" --tsv; }
else
    echo "sla_monitor: bin/ticketctl not built; use -f FILE" >&2; exit 2
fi

if [ -t 1 ]; then RED=$(tput setaf 1) YEL=$(tput setaf 3) OFF=$(tput sgr0); else RED= YEL= OFF=; fi

scan() {
    src | awk -F'\t' -v now="$(date +%s)" -v warn="$WARN" -v red="$RED" -v yel="$YEL" -v off="$OFF" '
    NR == 1 { for (i = 1; i <= NF; i++) col[$i] = i; next }
    $col["resolved"] == 0 && $col["first_reply"] == 0 {
        left = $col["due"] - now
        if (left <= 0) { printf "%sBREACHED%s  %-9s %s  %-14s overdue %ds\n", red, off, $col["id"], $col["priority"], $col["team"], -left; b++ }
        else if (left <= warn) printf "%sDUE SOON%s  %-9s %s  %-14s %ds left\n", yel, off, $col["id"], $col["priority"], $col["team"], left
    }
    END { if (!b) print "ok: no SLA breaches"; exit b ? 4 : 0 }'
}

if [ "$ONCE" = 1 ]; then scan; exit $?; fi
trap 'echo; echo "sla_monitor: stopped"; exit 0' INT TERM
while :; do
    printf '\n[%s]\n' "$(date '+%H:%M:%S')"
    scan || true
    sleep "$EVERY"
done
