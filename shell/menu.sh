#!/bin/sh
# menu.sh: one entry point for every Part A program.
# usage: menu.sh            (set TRIAGE_URL to point at another server)
set -u

DIR=$(cd "$(dirname "$0")" && pwd)
URL=${TRIAGE_URL:-http://127.0.0.1:10000}
pause() { printf '\nPress Enter to continue...'; read -r _ || exit 0; }

while :; do
    clear 2>/dev/null || true
    cat <<EOF
==============================================
  TriageOS  Complaint Prioritization API
  Part A: shell programs          server: $URL
==============================================
  1  Generate training data       (gen_data.sh)
  2  Train the Naive Bayes model  (train.sh)
  3  Classify a complaint         (triage.sh)
  4  Submit a complaint to API    (submit_complaint.sh)
  5  Queue report                 (queue_report.sh)
  6  SLA monitor                  (sla_monitor.sh)
  7  API health check             (api_health.sh)
  8  Rush hour, local             (rush_hour.sh -l)
  9  Rush hour, via API           (rush_hour.sh)
  0  Exit
EOF
    printf 'Choose [0-9]: '
    read -r choice || exit 0
    case $choice in
        1) sh "$DIR/gen_data.sh" ;;
        2) sh "$DIR/train.sh" ;;
        3) printf 'Complaint: '; read -r text; printf '%s\n' "$text" | sh "$DIR/triage.sh" \
             | awk -F'\t' '{ printf "\n  category   %s\n  severity   %s\n  priority   %s\n  team       %s\n  confidence %s\n  reasons    %s\n  scores     %s\n", $1, $2, $3, $4, $5, $6, $7 }' ;;
        4) printf 'Complaint: '; read -r text; sh "$DIR/submit_complaint.sh" -u "$URL" "$text" ;;
        5) printf 'Ticket TSV file (Enter = live ticketctl): '; read -r f
           if [ -n "$f" ]; then sh "$DIR/queue_report.sh" -f "$f"; else sh "$DIR/queue_report.sh"; fi ;;
        6) printf 'Ticket TSV file (Enter = live ticketctl): '; read -r f
           if [ -n "$f" ]; then sh "$DIR/sla_monitor.sh" -1 -f "$f"; else sh "$DIR/sla_monitor.sh" -1; fi ;;
        7) sh "$DIR/api_health.sh" -u "$URL" ;;
        8) printf 'How many complaints? [6]: '; read -r n; sh "$DIR/rush_hour.sh" -l -n "${n:-6}" ;;
        9) printf 'How many complaints? [6]: '; read -r n; sh "$DIR/rush_hour.sh" -u "$URL" -n "${n:-6}" ;;
        0|q) echo bye; exit 0 ;;
        *) echo "Please choose a number from 0 to 9." ;;
    esac
    pause
done
