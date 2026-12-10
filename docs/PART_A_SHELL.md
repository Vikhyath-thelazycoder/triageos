# Part A — Shell Programming

## Problem statement (Part A)

Using Unix shell programming, build the toolkit that **classifies, calls, monitors and reports** on a Complaint Prioritization API: a classifier that turns complaint text into category, severity, priority and team; a client that calls the API; and tools that report on the queue, detect SLA breaches, check API health and generate load.

## Introduction points (for the report)

- Why shell: Unix philosophy (small tools joined by pipes), text streams, fast to change.
- Naive Bayes in awk: counting words is what awk does best; the model is a plain TSV file anyone can read.
- How Part A connects to Part B: `triage.sh` is exec'd by the C worker through a pipe; the reports read files the C engine writes.

## Programs

As built (P2). Files: `shell/*.sh`, shared awk in `shell/lib/` (`tokens.awk` tokenizer + stopwords, `nb_train.awk`, `nb_score.awk`), data in `shell/data/`, model in `shell/model/nb.tsv` (built, not committed).

### A0 · `gen_data.sh`: synthetic dataset

70 complaint templates (about 11 per category) with slots for product, amount, days, order id, weekday and transaction id, plus neutral openers and closers ("Hi.", "Please check.") shared by all classes. With `srand(7)` it writes 360 rows (60 per class) to `data/train.csv`. The committed CSV is the dataset of record. Note for the viva: template data is easier than real complaints, so the 95% hold-out accuracy is an upper bound.

All scripts: `#!/bin/sh`, `set -eu`, a `usage()` function, exit codes (0 ok, 1 usage, 2 runtime error), POSIX only.

### A1 · `train.sh`: train the Naive Bayes model

| | |
|---|---|
| Input | `data/train.csv` (`category,text`) |
| Output | `model/nb.tsv`, per-class and overall accuracy on a 20% hold-out (exit 3 if < 85%) |
| Commands | `tr` (lowercase, strip punctuation), `awk` (count words per class, Laplace smoothing, `log()`), `sort`, `wc`, `shuf` replaced by awk `srand()` for portability |
| Shows | pipelines, awk associative arrays, arithmetic in awk |

### A2 · `triage.sh`: classify one complaint (the brain)

| | |
|---|---|
| Input | complaint text on **stdin** (never argv) |
| Output | one line, tab-separated: `category severity priority team confidence reasons scores` (scores = full class distribution, used for the API screen's bars) |
| Steps | 1. read ≤1000 bytes with `head -c`, flatten with `tr`; 2. awk reads `nb.tsv` + words → log score per category → softmax with temperature τ=4 (Naive Bayes is overconfident; ranking unchanged) → confidence, plus the 3 words that most favour the winner over the runner-up; 3. severity rules with `grep -Eiq` (amounts ≥ ₹2,000, "twice/double", "hacked/unauthori", "urgent/immediately", repeated "!!!"); 4. priority from matrix via `case`; 5. team from route table |
| Shows | stdin filters, `case`, `grep -E`, awk functions, here-docs |

Priority matrix:

| Category \ Severity | Critical | High | Medium | Low |
|---|---|---|---|---|
| Security | P0 | P0 | P1 | P2 |
| Payment | P0 | P1 | P2 | P3 |
| Refund | P1 | P2 | P2 | P3 |
| Delivery | P1 | P2 | P2 | P3 |
| Product | P1 | P2 | P3 | P4 |
| Feedback | P2 | P3 | P4 | P4 |

SLA by priority: P0 60 s · P1 120 s · P2 5 min · P3 15 min · P4 1 h (demo-scaled; the report states the real-world equivalents 15 min / 1 h / 4 h / 1 day / 3 days).

### A3 · `submit_complaint.sh`: call the API

`submit_complaint.sh [-u URL] [-r room] "text"` or text on stdin. Builds JSON safely (escapes `"` and `\` with `sed`), `curl -sS -w '%{http_code} %{time_total}'`, prints ticket ID, priority, team and latency. Shows: `getopts`, `curl`, command substitution, exit-code handling.

### A4 · `queue_report.sh`: queue report

Ticket TSV (header row; times are epoch seconds, 0 = not set), produced by `ticketctl --tsv` in P3:
`id room created due first_reply resolved category severity priority team escalated confidence`

Reads `ticketctl --tsv` output, or `-f FILE`. Prints counts by priority and team, average confidence, oldest open ticket, using `awk -F'\t'`, `sort | uniq -c`, `printf` tables. Option `-m` for markdown output (pasted into the report).

### A5 · `sla_monitor.sh`: SLA breaches

`sla_monitor.sh [-w seconds]` loops every N seconds (`while … sleep`), compares `due` with `date +%s`, prints breached and soon-due tickets in colour (`tput`), `trap 'exit 0' INT TERM`. The shell twin of the C daemon: the report compares both.

### A6 · `api_health.sh`: health check

For each endpoint in a here-doc list: `curl` status code and `time_total`, ✔/✘ table, non-zero exit if any fail. Used after each Render deploy.

### A7 · `rush_hour.sh`: concurrent load

Sends N complaints from `data/scenarios.txt` in the background (`&`), collects PIDs, `wait`s for each, prints the resulting queue order. Shows job control and parallelism.

### A8 · `menu.sh`: one entry point

`while true; do … case $choice in …` menu over A1–A7 with input validation. Used for terminal screenshots.

## Test cases

Run: `make test` or `sh tests/test_shell.sh`. Results 2026-12-10: **12/12 pass** on macOS (BSD awk 20200816) and in the Debian image with both gawk and mawk. Hold-out accuracy 95.3% (delivery, feedback, payment, refund, security 100%; product 75%: "wrong item delivered" overlaps with delivery).

| ID | Program | Input | Expected | Actual |
|---|---|---|---|---|
| TA-0 | triage.sh | text with `$(…)`, backticks, `;` | never executed | pass |
| TA-1 | triage.sh | S1 text | Payment, High, P1, Billing | pass (0.90) |
| TA-2 | triage.sh | S2 text | Security, Critical, P0 | pass (0.98) |
| TA-3 | triage.sh | S6 text + 9 more in `tests/fixtures/triage_cases.tsv` | Feedback, Low, P4 | 12/12 pass |
| TA-4 | triage.sh | empty stdin | exit 1, "no text" | pass |
| TA-5 | train.sh | train.csv | accuracy ≥ 85% | 95.3% |
| TA-6 | submit_complaint.sh | text with `"quotes"`, `\`, newline | valid JSON, 201 | pass: JSON valid; 201 created, 200 duplicate, 422 → exit 3 |
| TA-7 | queue_report.sh | fixture of 10 tickets | counts match | pass |
| TA-8 | sla_monitor.sh | 2 overdue fixtures | lists both | pass (+1 due soon, exit 4) |
| TA-9 | api_health.sh | server down / up | exit ≠ 0, ✘ rows | pass both ways |
| TA-10 | rush_hour.sh | N=6 (`-l`) | 6 tickets, sorted P0 → P4 | pass; API mode (6 parallel `curl`) pass |

## Commands used (report table)

`head -c, mktemp, tr, awk (functions, associative arrays, log/exp, srand/rand, multiple -f), grep -E, sed, sort, uniq, wc, cut, printf, date, sleep, curl, tput, trap, getopts, case, while, read, &, wait, $(…), here-doc, pipes, redirection`.
