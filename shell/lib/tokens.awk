# tokens.awk: shared tokenizer for training and scoring (included with -f).
# tokens(text, out) lowercases, keeps a-z 0-9, drops stopwords and 1-letter words,
# fills out[1..n] and returns n.
BEGIN {
    nstop = split("a an and are as at be been but by can do for from had has have he her his i if in into is it its me my of on or our please she so that the their them then there they this to too us was we were what when which who will with you your hi hello dear team kova kindly needful thanks thank", sw, " ")
    for (i = 1; i <= nstop; i++) STOP[sw[i]] = 1
}
function tokens(text, out,    n, m, j, raw) {
    text = tolower(text)
    gsub(/[^a-z0-9]+/, " ", text)
    m = split(text, raw, " ")
    n = 0
    for (j = 1; j <= m; j++)
        if (length(raw[j]) > 1 && !(raw[j] in STOP)) out[++n] = raw[j]
    return n
}
