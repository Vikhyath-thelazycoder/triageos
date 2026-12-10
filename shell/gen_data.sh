#!/bin/sh
# gen_data.sh: build the synthetic labelled dataset data/train.csv from templates.
# Every complaint is fictional. Same seed, same file: the dataset is reproducible.
# usage: gen_data.sh [-n per_category] [-s seed] [-o file]
set -eu

usage() { echo "usage: $0 [-n per_category] [-s seed] [-o file]" >&2; exit 1; }

DIR=$(cd "$(dirname "$0")" && pwd)
PER=60 SEED=7 OUT="$DIR/data/train.csv"
while getopts n:s:o:h opt; do
    case $opt in
        n) PER=$OPTARG ;; s) SEED=$OPTARG ;; o) OUT=$OPTARG ;; *) usage ;;
    esac
done
case $PER in ''|*[!0-9]*) usage ;; esac

mkdir -p "$(dirname "$OUT")"
# Templates: category|sentence. Slots: {P} product {A} amount {D} days {O} order {W} weekday {T} txn id
awk -F'|' -v per="$PER" -v seed="$SEED" '
function pick(list,   a, n) { n = split(list, a, ";"); return a[int(rand() * n) + 1] }
function money(  n) { n = int(rand() * 9500) + 299; return (n >= 1000) ? "₹" int(n / 1000) "," sprintf("%03d", n % 1000) : "₹" n }
function fill(s) {
    gsub(/\{P\}/, pick("headphones;smartwatch;speaker;phone case;backpack;desk lamp;earbuds;power bank;keyboard;water bottle"), s)
    gsub(/\{A\}/, money(), s)
    gsub(/\{D\}/, int(rand() * 14) + 2, s)
    gsub(/\{O\}/, "KV-" (int(rand() * 90000) + 10000), s)
    gsub(/\{W\}/, pick("Monday;Tuesday;Wednesday;Thursday;Friday;Saturday"), s)
    gsub(/\{T\}/, "TXN" (int(rand() * 900000) + 100000), s)
    return s
}
BEGIN { srand(seed); pre = ";;;;Hi.;Hello team.;Please help.;Dear Kova support."
        post = ";;;;Please check.;This is frustrating.;Kindly do the needful.;Thanks." }
{ n[$1]++; t[$1, n[$1]] = $2; if (!($1 in seen)) { seen[$1] = 1; order[++nc] = $1 } }
END {
    print "category,text"
    for (i = 1; i <= nc; i++) {
        c = order[i]
        for (k = 1; k <= per; k++) {
            s = pick(pre) " " fill(t[c, int(rand() * n[c]) + 1]) " " pick(post)
            gsub(/,/, "", s); gsub(/^ +| +$/, "", s); gsub(/  +/, " ", s)
            print c "," s
        }
    }
}' > "$OUT" <<'EOF'
payment|I was charged twice for order {O}. {A} left my account for one {P}
payment|Payment of {A} got deducted two times for my {P} order
payment|My card was debited {A} but order {O} shows payment failed
payment|UPI payment debited twice please reverse the extra {A}
payment|Double charge on my credit card for the {P}
payment|Money deducted but order not placed transaction id {T}
payment|The app charged me {A} extra at checkout for the {P}
payment|I see two transactions of {A} on my bank statement for one order
payment|EMI amount charged wrongly on my card for the {P}
payment|Payment failed but the amount was debited from my account
payment|Why was I billed twice for {O}
payment|Cash on delivery order but my card was also charged {A}
refund|I returned the {P} {D} days ago and the refund is still not credited
refund|Refund for order {O} not received yet
refund|Return was picked up {D} days back where is my money
refund|You promised a refund of {A} within 5 days but still nothing
refund|Cancelled my order {O} but no refund received
refund|Refund shows processed but it is not in my bank account
refund|Please refund {A} for the returned {P}
refund|Return accepted but refund pending for {D} days
refund|When will I get my money back for the cancelled {P}
refund|Refund credited to the wrong account for order {O}
refund|The reversal of {A} has not reached my UPI account
delivery|My order {O} was supposed to arrive on {W} but it is still not delivered
delivery|Tracking has not moved for {D} days
delivery|The courier marked my {P} as delivered but I never got it
delivery|Delivery delayed again for order {O}
delivery|Package stuck in transit for {D} days
delivery|Delivery boy did not come and the status says attempted
delivery|Where is my {P}? It was due on {W}
delivery|Shipping is taking too long for order {O}
delivery|Order shows out for delivery since {W} but has not arrived
delivery|Late delivery and I needed the {P} for a birthday
delivery|The parcel was delivered to the wrong address
product|I received a black {P} instead of the blue one
product|The {P} arrived damaged and the box was broken
product|Wrong item delivered in order {O}
product|My {P} stopped working after {D} days. Defective product
product|Missing charger in the {P} box
product|Wrong size. I ordered medium for the {P}
product|The {P} has scratches and looks used
product|Received only one item and the second {P} is missing
product|Colour does not match the picture for the {P}
product|The {P} screen is cracked out of the box
product|Poor quality. The {P} broke on first use
security|Someone changed my password and placed an order I did not make
security|I got an OTP I never asked for and my account was logged out
security|My account was hacked and there are orders I did not place
security|Unauthorized transaction of {A} on my Kova wallet
security|Someone is using my account to order a {P}
security|I think my account is compromised because my email was changed
security|Fraud order {O} was placed from my account
security|Received a login alert from another city and it was not me
security|My saved card was used without my permission
security|A phishing message asked for my OTP pretending to be Kova
security|Cannot login because someone changed the phone number on my account
feedback|Would love a gift wrap option at checkout
feedback|Please add a dark mode to the app
feedback|Great service. The {P} arrived early. Thank you
feedback|Suggest adding more colour options for the {P}
feedback|It would be nice to choose delivery time slots
feedback|Love the new design of the app
feedback|Please add cash on delivery for more pincodes
feedback|Feature request: share my wishlist with friends
feedback|The search could show more filters
feedback|Happy with the {P}. Keep it up
feedback|Can you add an option to save multiple addresses
EOF
echo "gen_data: wrote $(($(wc -l < "$OUT") - 1)) rows to $OUT"
