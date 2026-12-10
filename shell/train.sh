#!/bin/sh
# train.sh: train the Naive Bayes complaint classifier and report hold-out accuracy.
#   1. split data/train.csv 80/20 (fixed seed, so results repeat)
#   2. train on 80%, score the 20% hold-out, print accuracy per class
#   3. retrain on 100% and write model/nb.tsv for triage.sh
# usage: train.sh [-d data.csv] [-m model.tsv] [-s seed] [-q]
set -eu

usage() { echo "usage: $0 [-d data.csv] [-m model.tsv] [-s seed] [-q]" >&2; exit 1; }

DIR=$(cd "$(dirname "$0")" && pwd)
DATA="$DIR/data/train.csv" MODEL="$DIR/model/nb.tsv" SEED=42 QUIET=0
while getopts d:m:s:qh opt; do
    case $opt in
        d) DATA=$OPTARG ;; m) MODEL=$OPTARG ;; s) SEED=$OPTARG ;; q) QUIET=1 ;; *) usage ;;
    esac
done
[ -r "$DATA" ] || { echo "train: cannot read $DATA (run gen_data.sh)" >&2; exit 2; }

say() { [ "$QUIET" = 1 ] || printf '%s\n' "$*"; }
TMP=$(mktemp -d "${TMPDIR:-/tmp}/train.XXXXXX")
trap 'rm -rf "$TMP"' EXIT INT TERM
LIB="$DIR/lib"
export LC_ALL=C

# CSV "category,text" -> TSV "category<TAB>text" (text may hold commas: split at the first one)
awk 'NR > 1 && NF { i = index($0, ","); print substr($0, 1, i - 1) "\t" substr($0, i + 1) }' "$DATA" > "$TMP/all.tsv"
awk -F'\t' -v seed="$SEED" -v tr="$TMP/train.tsv" -v te="$TMP/test.tsv" \
    'BEGIN { srand(seed) } { print > (rand() < 0.2 ? te : tr) }' "$TMP/all.tsv"

ntr=$(wc -l < "$TMP/train.tsv" | tr -d ' ')
nte=$(wc -l < "$TMP/test.tsv" | tr -d ' ')
say "train: $ntr documents for training, $nte held out"

awk -F'\t' -f "$LIB/tokens.awk" -f "$LIB/nb_train.awk" "$TMP/train.tsv" > "$TMP/model.tsv"
awk -F'\t' -v labelled=1 -f "$LIB/tokens.awk" -f "$LIB/nb_score.awk" "$TMP/model.tsv" "$TMP/test.tsv" > "$TMP/pred.tsv"

# accuracy table: label, correct, total, percentage
report=$(awk -F'\t' '
    { tot[$1]++; if ($1 == $2) ok[$1]++; T++; if ($1 == $2) OK++ }
    END {
        for (c in tot) printf "  %-10s %3d / %-3d %5.1f%%\n", c, ok[c], tot[c], 100 * ok[c] / tot[c] | "sort"
        close("sort")
        printf "ACCURACY %.1f\n", 100 * OK / T
    }' "$TMP/pred.tsv")
acc=$(printf '%s\n' "$report" | awk '/^ACCURACY/ { print $2 }')
say "hold-out accuracy by class:"
say "$(printf '%s\n' "$report" | grep -v '^ACCURACY')"
say "train: hold-out accuracy $acc%"

mkdir -p "$(dirname "$MODEL")"
awk -F'\t' -f "$LIB/tokens.awk" -f "$LIB/nb_train.awk" "$TMP/all.tsv" | sort > "$MODEL"
say "train: model written to $MODEL ($(grep -c '^W' "$MODEL") word weights, $(grep -c '^P' "$MODEL") classes)"
echo "$acc" > "$TMP/acc"
# exit 3 if accuracy falls under the project target (85%)
awk -v a="$acc" 'BEGIN { exit (a < 85) ? 3 : 0 }'
