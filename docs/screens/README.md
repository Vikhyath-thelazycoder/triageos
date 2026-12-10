# Report screenshots (T-703)

Regenerate everything with `make screens` (real program runs; nothing is mocked). Terminal transcripts are kept as `.txt` next to each `.png`, so the report can quote the text too.

## Terminal (Part A: shell)

| File | Shows |
|---|---|
| `terminal/A1-train.png` | `train.sh`: Naive Bayes training, per-class hold-out accuracy (95.3 %) |
| `terminal/A2-triage.png` | `triage.sh`: three complaints from stdin → category, severity, priority, team, confidence, reasons |
| `terminal/A3-submit.png` | `submit_complaint.sh`: one complaint through the API with `curl` |
| `terminal/A4-queue-report.png` | `queue_report.sh`: counts by priority and team with `awk` |
| `terminal/A5-sla-monitor.png` | `sla_monitor.sh -1`: the shell twin of `sla_daemon` |
| `terminal/A6-api-health.png` | `api_health.sh`: endpoint status codes and latency |
| `terminal/A7-rush-hour.png` | `rush_hour.sh`: 6 background jobs, then the queue order (P0 first) |

## Terminal (Part B: C and system calls)

| File | Shows |
|---|---|
| `terminal/B1-triage-worker.png` | `triage_worker`: the 11-step trace (`read`, `pipe`, `fork`, `dup2`+`execl`, `write`, `waitpid`, `fcntl`+`lseek`+`write`, `O_APPEND`) |
| `terminal/B2-concurrent-writers.png` | `test_store`: 100 forked writers, 100 whole records (record locks) |
| `terminal/B3-sla-daemon.png` | `sla_daemon`: `SIGALRM` escalation on the FIFO, `SIGUSR1` reload, `SIGTERM` clean exit, events.log |
| `terminal/B4-event-tail.png` | `event_tail`: `tail -f` in C printing appended lines |
| `terminal/B5-ticketctl.png` | `ticketctl`: refund twice (exit 0 then 4), other room (exit 2), priority override, JSON |
| `terminal/T1-make-test.png` | `make test`: shell 15/15, engine 19/19, API 14/14, smoke |

## Website

| File | Shows |
|---|---|
| `web/W1-landing.png` | Landing page with the 3D triage core |
| `web/W2-store-home.png` | Customer site (laptop 1): Kova home |
| `web/W3-store-upi-payment.png` | UPI PIN sheet |
| `web/W4-store-paid-bank-sms.png` | Payment successful + bank SMS |
| `web/W5-store-complaint-form.png` | The customer types the complaint |
| `web/W6-admin-trace-fork.png` | Admin (laptop 2): the API trace at `fork()` / `execl` |
| `web/W7-admin-verdict-queue.png` | Naive Bayes bars, P1 verdict, ticket in the queue |
| `web/W8-admin-refund-trace.png` | Refund trace with the record lock |
| `web/W9-store-refund-receipt.png` | Refund receipt and bank SMS on the customer site |
| `web/W10-store-resolved-rated.png` | Resolved, rated 5 stars |
| `web/W11-admin-rush-hour.png` | Rush hour: queue sorted P0 first, live `event_tail` terminal |
| `web/W12-audience-phone.png` | Audience form on a phone, ticket number shown |
| `web/W13-offline-replay.png` | Offline replay of a recorded real run |
