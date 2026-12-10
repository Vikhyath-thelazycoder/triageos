# nb_train.awk: multinomial Naive Bayes with Laplace smoothing.
# input : label<TAB>text, one document per line
# output: P<TAB>class<TAB>log P(class)<TAB>log P(unseen word | class)
#         W<TAB>class<TAB>word<TAB>log P(word | class)
# usage : awk -F'\t' -v alpha=1 -f tokens.awk -f nb_train.awk docs.tsv
{
    c = $1; docs[c]++; N++
    n = tokens($2, w)
    for (j = 1; j <= n; j++) { cnt[c, w[j]]++; total[c]++; vocab[w[j]] = 1 }
}
END {
    if (alpha == "") alpha = 1
    V = 0; for (x in vocab) V++
    for (c in docs)
        printf "P\t%s\t%.6f\t%.6f\n", c, log(docs[c] / N), log(alpha / (total[c] + alpha * V))
    for (k in cnt) {
        split(k, p, SUBSEP)
        printf "W\t%s\t%s\t%.6f\n", p[1], p[2], log((cnt[k] + alpha) / (total[p[1]] + alpha * V))
    }
}
