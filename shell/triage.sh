#!/bin/sh
# triage.sh: classify one complaint read from STDIN (never from arguments).
# output (one tab-separated line):
#   category  severity  priority  team  confidence  reasons  scores
# example:
#   payment  high  P1  Billing  0.97  words: charged,twice; duplicate charge  payment=0.97,refund=0.02,...
# exit: 0 ok, 1 no text, 2 model missing
# usage: triage.sh < complaint.txt      (TRIAGE_MODEL overrides the model path)
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
MODEL=${TRIAGE_MODEL:-$DIR/model/nb.tsv}
[ "${1:-}" = "-h" ] && { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }
[ -r "$MODEL" ] || { echo "triage: model missing at $MODEL (run train.sh)" >&2; exit 2; }

# Read at most 1000 bytes, flatten to one line. Text is data: it is only ever
# piped to awk/grep, never expanded by the shell or passed to eval.
text=$(head -c 1000 | tr '\n\r\t' '   ')
case $(printf '%s' "$text" | tr -d ' ') in
    '') echo "triage: no text on stdin" >&2; exit 1 ;;
esac
lower=$(printf '%s' "$text" | tr 'A-Z' 'a-z')

# 1. Naive Bayes: best class, confidence, distribution, explaining words
nb=$(printf '%s\n' "$lower" | awk -F'\t' -f "$DIR/lib/tokens.awk" -f "$DIR/lib/nb_score.awk" "$MODEL" -)
category=$(printf '%s' "$nb" | cut -f1)
confidence=$(printf '%s' "$nb" | cut -f2)
scores=$(printf '%s' "$nb" | cut -f3)
words=$(printf '%s' "$nb" | cut -f4)
reasons=${words:+"words: $words"}
add() { reasons="${reasons:+$reasons; }$1"; }

# 2. Severity rules (domain knowledge on top of the model)
has() { printf '%s' "$lower" | grep -Eq "$1"; }
amount=$(printf '%s' "$lower" | grep -Eo '(₹|rs\.?|inr) ?[0-9][0-9,]*' | tr -dc '0-9\n' | sort -n | tail -n 1)
days=$(printf '%s' "$lower" | grep -Eo '[0-9]+ ?days?' | tr -dc '0-9\n' | sort -n | tail -n 1)

severity=medium
if has 'hack|unauthori[sz]ed|fraud|compromised|without my permission|did not make|not me|phishing'; then
    severity=critical; add "security risk"
elif has 'twice|double|two times'; then
    severity=high; add "duplicate charge"
fi
if [ "${amount:-0}" -ge 2000 ] && [ "$severity" = medium ]; then
    severity=high; add "amount ≥ ₹2,000"
fi
if [ "${days:-0}" -ge 7 ] && [ "$severity" = medium ]; then
    severity=high; add "waiting $days days"
fi
if has 'urgent|immediately|asap|!!'; then
    case $severity in high) severity=critical ;; medium) severity=high ;; esac
    add "urgency words"
fi
[ "$category" = feedback ] && severity=low

# 3. Priority matrix (category x severity) and routing
case $category:$severity in
    security:critical|security:high|payment:critical) priority=P0 ;;
    security:medium|payment:high|refund:critical|delivery:critical|product:critical) priority=P1 ;;
    security:low|payment:medium|refund:high|refund:medium|delivery:high|delivery:medium|product:high|feedback:critical) priority=P2 ;;
    payment:low|refund:low|delivery:low|product:medium|feedback:high) priority=P3 ;;
    *) priority=P4 ;;
esac
case $category in
    security) team="Trust & Safety" ;;
    payment|refund) team=Billing ;;
    delivery) team=Logistics ;;
    product) team=Fulfilment ;;
    *) team="Customer care" ;;
esac

printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$category" "$severity" "$priority" "$team" "$confidence" "$reasons" "$scores"
