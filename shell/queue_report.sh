#!/bin/sh
# queue_report.sh: summary of the ticket queue.
# input : ticket TSV with a header row (from `bin/ticketctl --tsv`, or -f FILE):
#         id room created due first_reply resolved category severity priority team escalated confidence
#         (times are epoch seconds, 0 = not set)
# usage : queue_report.sh [-f tickets.tsv] [-m]      -m prints markdown tables
set -eu

usage() { sed -n '6p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 1; }

ROOT=$(cd "$(dirname "$0")/.." && pwd)
FILE= MD=0
while getopts f:mh opt; do
    case $opt in f) FILE=$OPTARG ;; m) MD=1 ;; *) usage ;; esac
done

if [ -n "$FILE" ]; then
    [ -r "$FILE" ] || { echo "queue_report: cannot read $FILE" >&2; exit 2; }
    src() { cat "$FILE"; }
elif [ -x "$ROOT/bin/ticketctl" ]; then
    src() { "$ROOT/bin/ticketctl" --tsv; }
else
    echo "queue_report: bin/ticketctl not built; use -f FILE" >&2; exit 2
fi

src | awk -F'\t' -v md="$MD" -v now="$(date +%s)" '
function row(a, b, c) { if (md) printf "| %s | %s | %s |\n", a, b, c; else printf "  %-16s %6s  %s\n", a, b, c }
function head(t, a, b, c) { printf "\n%s\n", t; if (md) printf "| %s | %s | %s |\n|---|---:|---|\n", a, b, c }
NR == 1 { for (i = 1; i <= NF; i++) col[$i] = i; next }
{
    total++; conf += $col["confidence"]
    open = ($col["resolved"] == 0)
    if (open) {
        nopen++; byp[$col["priority"]]++; byt[$col["team"]]++
        age = now - $col["created"]
        if (age > oldest) { oldest = age; oldid = $col["id"] }
        if ($col["first_reply"] == 0 && now > $col["due"]) breached++
    }
    if ($col["escalated"] == 1) esc++
}
END {
    printf "Queue report  %d tickets, %d open, %d resolved\n", total, nopen, total - nopen
    head("Open by priority", "Priority", "Open", "Share")
    for (p = 0; p <= 4; p++) { k = "P" p; row(k, byp[k] + 0, nopen ? sprintf("%.0f%%", 100 * byp[k] / nopen) : "-") }
    head("Open by team", "Team", "Open", "")
    for (t in byt) row(t, byt[t], "")
    head("Health", "Measure", "Value", "")
    row("SLA breached", breached + 0, "open, unanswered, past due")
    row("Escalated", esc + 0, "by sla_daemon")
    row("Avg confidence", total ? sprintf("%.2f", conf / total) : "-", "Naive Bayes")
    row("Oldest open", oldid == "" ? "-" : oldid, oldid == "" ? "" : int(oldest / 60) " min")
}'
