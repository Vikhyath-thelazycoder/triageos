# nb_score.awk: score documents against a Naive Bayes model.
# usage : awk -F'\t' [-v labelled=1] [-v tau=4] -f tokens.awk -f nb_score.awk model.tsv docs
# tau   : softmax temperature. Naive Bayes log scores are overconfident (word
#         independence), so probabilities use (score - max) / tau. Ranking is unchanged.
# docs  : one per line, "text" or (labelled=1) "label<TAB>text"
# output: [label<TAB>]best<TAB>confidence<TAB>class=p,class=p,...<TAB>top,words
FNR == NR {
    if ($1 == "P") { cls[++nc] = $2; prior[$2] = $3; unk[$2] = $4 }
    else if ($1 == "W") lp[$2, $3] = $4
    next
}
{
    text = labelled ? $2 : $0
    n = tokens(text, w)
    for (i = 1; i <= nc; i++) score[cls[i]] = prior[cls[i]]
    for (j = 1; j <= n; j++)
        for (i = 1; i <= nc; i++) {
            c = cls[i]
            score[c] += ((c, w[j]) in lp) ? lp[c, w[j]] : unk[c]
        }

    if (tau == "") tau = 4
    # softmax over log scores; subtract the max so exp() never overflows
    best = cls[1]
    for (i = 2; i <= nc; i++) if (score[cls[i]] > score[best]) best = cls[i]
    sum = 0
    for (i = 1; i <= nc; i++) { prob[cls[i]] = exp((score[cls[i]] - score[best]) / tau); sum += prob[cls[i]] }

    # classes by probability, highest first (selection sort: nc is 6)
    for (i = 1; i <= nc; i++) ord[i] = cls[i]
    for (i = 1; i < nc; i++) for (k = i + 1; k <= nc; k++)
        if (prob[ord[k]] > prob[ord[i]]) { t = ord[i]; ord[i] = ord[k]; ord[k] = t }
    dist = ""
    for (i = 1; i <= nc; i++) dist = dist (i > 1 ? "," : "") ord[i] "=" sprintf("%.2f", prob[ord[i]] / sum)

    # explain: words that favour the winner most over the runner-up
    split("", gain); split("", used); top = ""
    for (j = 1; j <= n; j++) {
        if (w[j] in used) continue
        used[w[j]] = 1
        a = ((best, w[j]) in lp) ? lp[best, w[j]] : unk[best]
        b = ((ord[2], w[j]) in lp) ? lp[ord[2], w[j]] : unk[ord[2]]
        if (a - b > 0.5) gain[w[j]] = a - b
    }
    for (r = 1; r <= 3; r++) {
        pickw = ""; for (x in gain) if (pickw == "" || gain[x] > gain[pickw]) pickw = x
        if (pickw == "") break
        top = top (top == "" ? "" : ",") pickw; delete gain[pickw]
    }

    printf "%s%s\t%.2f\t%s\t%s\n", (labelled ? $1 "\t" : ""), best, prob[best] / sum, dist, top
}
