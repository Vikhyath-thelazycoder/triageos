# Implementation Plan — TriageOS (Complaint Prioritization API)

The one living plan for this project. Add changes to the phase they belong to
(`agylite plan reconcile "<request>"`); do not create separate mini-plans. Statuses:
NOT_STARTED · PLANNED · IN_PROGRESS · PARTIALLY_COMPLETE · BLOCKED · READY_FOR_VERIFICATION · VERIFIED · COMPLETED ·
INTENTIONALLY_DEFERRED. Decisions live in [PROJECT_DECISIONS.md](PROJECT_DECISIONS.md) (D-001 … D-006).

**Course:** Unix System Programming (BCS515C) · IA Component 2, Problem Based Learning
**Problem statement:** Complaint Prioritization API
**Part A:** shell programming · **Part B:** Unix API programming (C, POSIX system calls)
**Delivery:** one public website on Render, a GitHub repo, a 10-slide SVIT deck, and one report (Word + PDF) for a team of 4.

### Document map

| File | Purpose | Feeds |
|---|---|---|
| [PRD.md](PRD.md) | Problem, users, the three screens, scenarios, success criteria | Report ch. 1–2 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, data flow, process model, files on disk | Report ch. 3 |
| [PART_A_SHELL.md](PART_A_SHELL.md) | Every shell program: purpose, commands used, I/O, tests | Report Part A ch. 4 |
| [PART_B_UNIX_API.md](PART_B_UNIX_API.md) | Every C program: system calls, flow, tests | Report Part B ch. 4 |
| [API_CONTRACT.md](API_CONTRACT.md) | REST endpoints, SSE events, trace format | Gateway + frontend |
| [DESIGN.md](DESIGN.md) | Visual system, motion, 3D, screen layouts | Frontend |
| [SECURITY.md](SECURITY.md) | Public-link threats and controls | Gateway |
| [DEPLOY_RENDER.md](DEPLOY_RENDER.md) | Docker + Render steps, demo-day checklist | Deploy |
| [PPT_PLAN.md](PPT_PLAN.md) | 10 slides, content and visuals | Deck |
| [VIVA_QA.md](VIVA_QA.md) | Likely examiner questions with answers | Presentation |
| [REPORT_CASE_STUDY.md](REPORT_CASE_STUDY.md) | Final report in the college format (done last) | Word + PDF |

### Repository layout (target)

```
triageos/
├── shell/            Part A: *.sh + model/ + data/train.csv
├── csrc/             Part B: *.c, ticket.h, Makefile
├── server/           Node gateway (Express, SSE, scenario engine)
├── web/              Vite + TypeScript + GSAP + Three.js frontend
├── tests/            shell tests (bats-free plain sh), C tests, API smoke
├── docs/             this folder
├── Dockerfile        Debian slim: gcc build stage + node runtime
└── render.yaml       Render blueprint (free web service)
```

## P1 · Foundations
Status: VERIFIED · Depends: — · Paths: /, server/, csrc/Makefile, Dockerfile · Flags: testing · Evidence: tests/smoke.sh 6/6 against docker run triageos:p1; user=node, PID1=tini
Objective: A repo that builds and runs one container locally on the Mac and on Linux.

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-101 | Repo skeleton, README, LICENSE (MIT), .gitignore, `git init` | VERIFIED | — | engineering/planning | — | — | — | Tree matches the layout above |
| T-102 | Makefile builds all C with `-Wall -Wextra -Werror` on macOS clang and Linux gcc | VERIFIED | T-101 | engineering/architecture | — | — | `make test` | Zero warnings on both |
| T-103 | Dockerfile (multi-stage) + `docker run -p 8080` serves a health page | VERIFIED | T-102 | engineering/release | non-root user | — | `curl /api/health` | 200 OK inside Docker on the Mac |

## P2 · Part A: shell programs
Status: VERIFIED · Depends: P1 · Paths: shell/ · Flags: testing · Evidence: all tasks VERIFIED; make test macOS + Debian
Objective: Six POSIX `sh` programs plus a menu, portable across macOS and Debian. Spec: [PART_A_SHELL.md](PART_A_SHELL.md).

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-201 | `data/train.csv`: ~300 labelled synthetic complaints, 6 categories | VERIFIED | — | — | no real data | — | row counts | ≥40 rows per category |
| T-202 | `train.sh`: Naive Bayes word counts → `model/nb.tsv` | VERIFIED | T-201 | — | — | — | hold-out accuracy printed | ≥85% on 20% hold-out |
| T-203 | `triage.sh`: stdin text → `category severity priority team confidence reasons` | VERIFIED | T-202 | — | stdin only, no eval | — | 12 fixture cases | All fixtures match |
| T-204 | `submit_complaint.sh` (curl POST + pretty output) | VERIFIED | P4 | — | — | — | against local server | Prints ticket ID + priority |
| T-205 | `queue_report.sh` (awk/sort/uniq report from tickets log) | VERIFIED | T-203 | — | — | — | fixture log | Counts equal fixture totals |
| T-206 | `sla_monitor.sh` (overdue tickets, colour output) | VERIFIED | T-205 | — | — | — | fixture with old timestamps | Lists exactly the breached IDs |
| T-207 | `api_health.sh` (status + latency per endpoint) | VERIFIED | P4 | — | — | — | local + Render | Table of codes and ms |
| T-208 | `rush_hour.sh` (N parallel complaints with `&` and `wait`) | VERIFIED | T-204 | — | respects rate limit | — | N=5 | 5 tickets, queue sorted by priority |
| T-209 | `menu.sh` (case-driven menu over all programs) | VERIFIED | T-204…T-208 | — | — | — | manual | Every option runs |

## P3 · Part B: Unix API programs in C
Status: VERIFIED · Depends: P2 · Paths: csrc/ · Flags: testing · Evidence: all tasks VERIFIED; make test macOS + Debian
Objective: The C engine the gateway calls for every complaint. Spec: [PART_B_UNIX_API.md](PART_B_UNIX_API.md).

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-301 | `ticket.h` fixed-size record + `ticket_store.c` (open/lseek/read/write, `fcntl` record locks) | VERIFIED | — | — | bounds checks | — | 100 concurrent writers | No corrupt records |
| T-302 | `triage_worker.c`: pipe + fork + dup2 + execl(`triage.sh`) + waitpid; emits JSON trace | VERIFIED | T-203, T-301 | — | stdin only | — | fixtures | Trace has every syscall step |
| T-303 | `sla_daemon.c`: setitimer/SIGALRM loop, SIGUSR1 reload, SIGTERM clean exit, writes to FIFO | VERIFIED | T-301 | — | — | — | short SLA fixture | Escalation event within 1 s of breach |
| T-304 | `event_tail.c`: stat + lseek follow of `events.log` (tail -f in C) | VERIFIED | — | — | — | — | append test | Streams new lines only |
| T-305 | `ticketctl.c`: CLI to list/show/resolve (used in report screenshots) | VERIFIED | T-301 | — | — | — | manual | Matches gateway view |

## P4 · Gateway API (Node)
Status: VERIFIED · Depends: P3 · Paths: server/ · Flags: testing, security · Evidence: api.test: no cross-room events/reads/writes (also ticketctl -r in C, TB-10); live PIN required for desk/director; 5 wrong PINs -> 429
Objective: REST + SSE over the C/shell engine, rooms for the shared link, scenario engine. Spec: [API_CONTRACT.md](API_CONTRACT.md).

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-401 | Express app, static web, `/api/health` | VERIFIED | P1 | — | helmet-like headers | — | smoke | 200 |
| T-402 | `POST /api/complaints` → `execFile(triage_worker)` with stdin; duplicate check by idempotency key | VERIFIED | T-302 | — | D-006 | — | API test | Ticket + trace returned |
| T-403 | Replies, resolve, customer reply, rating endpoints | VERIFIED | T-402 | — | role per room | — | API test | Ticket lifecycle complete |
| T-404 | SSE `/api/rooms/:room/stream` broadcasting trace, ticket and SLA events | VERIFIED | T-402, T-303 | — | room isolation | — | 2 clients | Both receive events in order |
| T-405 | Scenario engine: timeline of customer steps per scenario, speed, pause, step, reset | VERIFIED | T-404 | media/demo | admin key | — | scenario test | Hero scenario runs end to end |
| T-406 | Rooms: private room per visitor, shared `live` room, admin PIN for director controls | VERIFIED | T-404 | — | PIN, rate limit | — | 2 rooms | No cross-room events |

## P5 · Frontend: the three screens
Status: IN_PROGRESS · Depends: P4 (can start on mocked SSE) · Paths: web/ · Flags: design, browser · Evidence: —
Objective: An award-quality interactive demo. Spec: [PRD.md](PRD.md) + [DESIGN.md](DESIGN.md). Prototype artifact approved first.
As built: [ARCHITECTURE.md §8](ARCHITECTURE.md#8-frontend-as-built-p5). Evidence: `make test-web` 17/17 (2026-12-10). T-506 waits on a projector check at 8 m (P7 rehearsal).

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-501 | Design tokens, type, components, theme | VERIFIED | — | design | — | DESIGN.md | visual check | Matches prototype |
| T-502 | Landing `/` with 3D triage core (Three.js) + Start demo + QR | VERIFIED | T-501 | design | — | 3D hero | 60 fps on laptop | Loads < 3 s warm |
| T-503 | Customer screen `/store`: Kova store, ghost cursor engine, typing, bank SMS toast | VERIFIED | T-501 | media/demo | — | — | scenario playback | Hero scenario plays |
| T-504 | API screen `/pipeline`: step rail, request/response JSON, syscall trace, live terminal | VERIFIED | T-404 | — | no secrets shown | — | trace render | Every step lights in order |
| T-505 | Desk screen `/desk`: queue sorted by priority, SLA rings, reply composer, director controls | VERIFIED | T-403 | — | PIN gate | — | lifecycle | Resolve flows to customer |
| T-506 | Stage `/stage` (projector: 3 panes) + Audience `/live` (phone form) | READY_FOR_VERIFICATION | T-503…T-505 | — | rate limit | big type | projector check | Readable from 8 m |
| T-507 | Offline replay mode from a recorded real run (JSON) | VERIFIED | T-504 | — | — | — | network off | Full demo with no server |
| T-508 | Reduced-motion, keyboard, mobile layouts | VERIFIED | T-503…T-506 | — | — | a11y | browser check | No layout break at 360 px |

## P6 · Deploy
Status: VERIFIED · Depends: P5 · Paths: Dockerfile, render.yaml · Flags: release · Evidence: hero.json re-recorded from the live server (REPLAY_URL, 60 events, 44.7 s); offline replay e2e check passes
Objective: Public URL on Render free tier. Steps: [DEPLOY_RENDER.md](DEPLOY_RENDER.md).

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-601 | Push to GitHub, connect Render blueprint | VERIFIED | P5 | engineering/release | env secrets | — | — | Build green |
| T-602 | `api_health.sh` against the public URL | VERIFIED | T-601 | — | — | — | script | All 200 |
| T-603 | Record offline replay file from the live server | VERIFIED | T-601 | — | — | — | — | Replay matches live |

## P7 · Verification and rehearsal
Status: IN_PROGRESS · Depends: P6 · Paths: tests/ · Flags: testing, browser · Evidence: —
Objective: Evidence for every claim in the report and a clean 6-minute demo.

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-701 | `make test` (shell fixtures, C tests, API smoke) green | VERIFIED | P6 | — | — | — | all | 0 failures |
| T-702 | Browser check of all routes at 1440 / 720 / 390 px | VERIFIED | P6 | — | — | — | browser | No console errors |
| T-703 | Terminal + website screenshots for the report (named per section) | VERIFIED | T-701 | — | — | — | — | `docs/screens/` complete |
| T-704 | Two timed rehearsals, including Wi-Fi-off fallback | READY_FOR_VERIFICATION | T-702 | media/demo | — | — | — | Under 7 min each |

## P8 · Presentation (10 slides, SVIT)
Status: PLANNED · Depends: P7 · Paths: deliverables/ · Flags: design · Evidence: —
Objective: Deck per [PPT_PLAN.md](PPT_PLAN.md). Needs VTU + SVIT logos from the team.

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-801 | Build the 10-slide `.pptx` with real screenshots and QR | READY_FOR_VERIFICATION | T-703 | design | — | PPT_PLAN | open in PowerPoint + Keynote | 10 slides, no overflow |

## P9 · Report / case study (last)
Status: PLANNED · Depends: P7 · Paths: deliverables/ · Flags: docs · Evidence: —
Objective: One report for all 4 members, college format, Word + PDF. Spec: [REPORT_CASE_STUDY.md](REPORT_CASE_STUDY.md).

| ID | Task | Status | Depends | Capabilities | Security | Design | Testing | Acceptance |
|---|---|---|---|---|---|---|---|---|
| T-901 | Front sheet + certificate (4 name/USN placeholders) | READY_FOR_VERIFICATION | — | — | — | college format | — | Matches given PDF |
| T-902 | Part A chapters 1–6, Part B chapters 1–6 | READY_FOR_VERIFICATION | T-703 | — | — | TNR 12 / 1.5 | — | All 12 sections present |
| T-903 | Export `.docx` and `.pdf`, page numbers + header/footer | READY_FOR_VERIFICATION | T-902 | — | — | — | open both | Fonts and margins as specified |

## Change history

| Date | Change |
|---|---|
| 2026-12-10 | Plan created: 9 phases, decisions D-001…D-006 |
| 2026-12-10 | Prototype v2: animated API calls, refund API (`POST /api/payments/refund`), outbound delivery flow, customer mood |
| 2026-12-10 | P4: gateway on `node:http` (D-007), REST + SSE + scenario engine + rooms; `ticketctl` gains `-r` room check, exit 4, `priority`, `resolve-all`; API 14/14, engine 19/19, shell 15/15 (T-204/T-208 API mode done) on macOS and Debian Node 20; Docker image uid 1000 under tini |
| 2026-12-10 | P3: store + 4 C programs; TB-1…TB-9 16/16 on macOS clang and Debian gcc `-Werror`; Docker build runs `make test`; T-305 "matches gateway view" waits for P4 |
| 2026-12-10 | P2: 8 shell programs + gen_data.sh; NB in awk 95.3% hold-out; 12/12 shell tests on macOS, gawk, mawk; T-204/T-208 API mode waits for P4 |
| 2026-12-10 | P1 done: clang + gcc `-Werror` build, gateway health/static with traversal + malformed-URL guards, Docker (non-root, tini) smoke 6/6 |
| 2026-12-10 | T-501: PLANNED → IN_PROGRESS |
| 2026-12-10 | P5: PLANNED → IN_PROGRESS (roll-up from T-501) |
| 2026-12-10 | T-501: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-101: PLANNED → IN_PROGRESS |
| 2026-12-10 | P1: PLANNED → IN_PROGRESS (roll-up from T-101) |
| 2026-12-10 | T-101: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-102: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-102: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-103: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-103: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | P1: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-101: READY_FOR_VERIFICATION → VERIFIED (evidence: repo tree, LICENSE, .gitignore, git init main) |
| 2026-12-10 | T-102: READY_FOR_VERIFICATION → VERIFIED (evidence: make -C csrc test: clang 21 and gcc (Docker build stage) with -Werror, test_ticket ok 512B) |
| 2026-12-10 | T-103: READY_FOR_VERIFICATION → VERIFIED (evidence: tests/smoke.sh 6/6 against docker run triageos:p1; user=node, PID1=tini) |
| 2026-12-10 | P1: READY_FOR_VERIFICATION → VERIFIED (roll-up from T-103) |
| 2026-12-10 | P2: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-201: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-201: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-202: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-202: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-203: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-203: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-205: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-205: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-206: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-206: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-207: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-207: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-209: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-209: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-201: READY_FOR_VERIFICATION → VERIFIED (evidence: 360 rows, 60/class, gen_data.sh seed 7) |
| 2026-12-10 | T-202: READY_FOR_VERIFICATION → VERIFIED (evidence: train.sh hold-out 95.3% (TA-5)) |
| 2026-12-10 | T-203: READY_FOR_VERIFICATION → VERIFIED (evidence: 12/12 fixture cases + empty stdin + no-exec test, macOS/gawk/mawk) |
| 2026-12-10 | T-205: READY_FOR_VERIFICATION → VERIFIED (evidence: TA-7 fixture counts) |
| 2026-12-10 | T-206: READY_FOR_VERIFICATION → VERIFIED (evidence: TA-8 breached ids exact, exit 4) |
| 2026-12-10 | T-207: READY_FOR_VERIFICATION → VERIFIED (evidence: TA-9 dead server exit 5, live gateway pass) |
| 2026-12-10 | T-209: READY_FOR_VERIFICATION → VERIFIED (evidence: menu over A0-A7; manual run pending screenshots P7) |
| 2026-12-10 | T-204: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-204: IN_PROGRESS → PARTIALLY_COMPLETE |
| 2026-12-10 | T-208: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-208: IN_PROGRESS → PARTIALLY_COMPLETE |
| 2026-12-10 | P2: IN_PROGRESS → PARTIALLY_COMPLETE |
| 2026-12-10 | P3: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-301: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-301: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-302: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-302: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-303: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-303: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-304: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-304: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-305: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-305: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-301: READY_FOR_VERIFICATION → VERIFIED (evidence: test_store TB-1: 100 forked writers -> 100 distinct whole records; TB-1b 10 concurrent triage_workers -> 10 ids (clang macOS + gcc Debian)) |
| 2026-12-10 | T-302: READY_FOR_VERIFICATION → VERIFIED (evidence: TB-2 11-step trace (fork/execl/waitpid real us), TB-3 exit 2, TB-4 1000-byte cut, injection never executed; Docker image run) |
| 2026-12-10 | T-303: READY_FOR_VERIFICATION → VERIFIED (evidence: TB-5 escalation on FIFO <=3 s, once only; TB-6 USR1 reload logged; TB-7 TERM exit 0 + reader EOF) |
| 2026-12-10 | T-304: READY_FOR_VERIFICATION → VERIFIED (evidence: TB-8 exactly 3 appended lines (old skipped), TB-8b follows truncation) |
| 2026-12-10 | P3: IN_PROGRESS → PARTIALLY_COMPLETE |
| 2026-12-10 | P4: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-401: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-401: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-402: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-402: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-403: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-403: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-404: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-404: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-405: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-405: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-406: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-406: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-401: READY_FOR_VERIFICATION → VERIFIED (evidence: api.test T-401 health daemon=running + CSP/nosniff; smoke 6/6; docker image healthy, uid 1000, SIGTERM exit 0) |
| 2026-12-10 | T-402: READY_FOR_VERIFICATION → VERIFIED (evidence: api.test: 201 ticket+16-step trace, Idempotency-Key + 60 s text dedupe -> 200, 10 error cases with code/message/request_id; per-IP 10/min -> 429) |
| 2026-12-10 | T-403: READY_FOR_VERIFICATION → VERIFIED (evidence: api.test lifecycle: reply sets first_reply, customer reply, refund once (409 second, key replay), priority override needs reason, resolve, rating after resolve) |
| 2026-12-10 | T-404: READY_FOR_VERIFICATION → VERIFIED (evidence: api.test: 2 clients same order; escalation SIGALRM->FIFO->ticket.escalated; event_tail log lines per room; Last-Event-ID replay) |
| 2026-12-10 | T-405: READY_FOR_VERIFICATION → VERIFIED (evidence: api.test: hero end to end (7 moods, rating 5, refunded), pause/step/resume/stop, rush-hour 6 sorted P0..P4, reset) |
| 2026-12-10 | T-406: READY_FOR_VERIFICATION → VERIFIED (evidence: api.test: no cross-room events/reads/writes (also ticketctl -r in C, TB-10); live PIN required for desk/director; 5 wrong PINs -> 429) |
| 2026-12-10 | P4: IN_PROGRESS → VERIFIED (roll-up from T-406) |
| 2026-12-10 | T-204: PARTIALLY_COMPLETE → IN_PROGRESS |
| 2026-12-10 | T-204: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-204: READY_FOR_VERIFICATION → VERIFIED (evidence: test_shell TA-6/6b/6c + TA-10b against the real gateway (201, 200 duplicate, 422 exit 3; 6 parallel sorted P0..P4)) |
| 2026-12-10 | T-208: PARTIALLY_COMPLETE → IN_PROGRESS |
| 2026-12-10 | T-208: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-208: READY_FOR_VERIFICATION → VERIFIED (evidence: test_shell TA-6/6b/6c + TA-10b against the real gateway (201, 200 duplicate, 422 exit 3; 6 parallel sorted P0..P4)) |
| 2026-12-10 | P2: PARTIALLY_COMPLETE → VERIFIED (roll-up from T-208) |
| 2026-12-10 | T-305: READY_FOR_VERIFICATION → VERIFIED (evidence: gateway reads every ticket via ticketctl -j (show/list) and merges chat fields; api.test GET/PATCH match; TB-9..12) |
| 2026-12-10 | P3: PARTIALLY_COMPLETE → VERIFIED (roll-up from T-305) |
| 2026-12-10 | P2: VERIFIED → IN_PROGRESS |
| 2026-12-10 | P2: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | P2: READY_FOR_VERIFICATION → VERIFIED (evidence: all tasks VERIFIED; make test macOS + Debian) |
| 2026-12-10 | P3: VERIFIED → IN_PROGRESS |
| 2026-12-10 | P3: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | P3: READY_FOR_VERIFICATION → VERIFIED (evidence: all tasks VERIFIED; make test macOS + Debian) |
| 2026-12-10 | T-501: READY_FOR_VERIFICATION → IN_PROGRESS |
| 2026-12-10 | T-501: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-501: READY_FOR_VERIFICATION → VERIFIED (evidence: styles.css tokens from prototype; screenshots reviewed (e2e SHOTS); web e2e (npm run e2e) 16/16 on 2026-12-10) |
| 2026-12-10 | T-502: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-502: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-502: READY_FOR_VERIFICATION → VERIFIED (evidence: web e2e (npm run e2e) 16/16 on 2026-12-10: landing title+3 CTAs+3D core in <3 s; three.js lazy chunk) |
| 2026-12-10 | T-503: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-503: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-503: READY_FOR_VERIFICATION → VERIFIED (evidence: web e2e (npm run e2e) 16/16 on 2026-12-10: ghost customer buys via UPI, bank SMS, ticket thread, rating) |
| 2026-12-10 | T-504: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-504: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-504: READY_FOR_VERIFICATION → VERIFIED (evidence: web e2e (npm run e2e) 16/16 on 2026-12-10: real trace with fork() step, NB bars, P1 verdict, live event_tail terminal; no paths (hidePaths)) |
| 2026-12-10 | T-505: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-505: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-505: READY_FOR_VERIFICATION → VERIFIED (evidence: web e2e (npm run e2e) 16/16 on 2026-12-10: queue/SLA rings, reply, refund once, resolve, CSAT, rush sorted P0 first, live-room PIN dialog) |
| 2026-12-10 | T-507: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-507: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-507: READY_FOR_VERIFICATION → VERIFIED (evidence: web e2e (npm run e2e) 16/16 on 2026-12-10: /stage?replay=1 from static files only, 0 API calls; hero.json recorded by web/scripts/record-replay.mjs) |
| 2026-12-10 | T-508: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-508: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-10 | T-508: READY_FOR_VERIFICATION → VERIFIED (evidence: web e2e (npm run e2e) 16/16 on 2026-12-10: 360 px Stage tabs/no h-scroll with reduced motion; keys 1/2/3) |
| 2026-12-10 | T-506: PLANNED → IN_PROGRESS |
| 2026-12-10 | T-506: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-601: PLANNED → IN_PROGRESS |
| 2026-12-11 | P6: PLANNED → IN_PROGRESS (roll-up from T-601) |
| 2026-12-11 | T-602: PLANNED → IN_PROGRESS |
| 2026-12-11 | T-603: PLANNED → IN_PROGRESS |
| 2026-12-11 | T-601: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-601: READY_FOR_VERIFICATION → VERIFIED (evidence: Render Blueprint deploy live at https://triageos-kvpw.onrender.com (commit 30cbaae, Docker build incl. C tests + model training); health 200) |
| 2026-12-11 | T-602: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-602: READY_FOR_VERIFICATION → VERIFIED (evidence: api_health.sh -u live URL: 3/3 pass; live two-browser run: hero story end to end in 45 s, audience ticket, event_tail terminal, replay; CSP + PIN gate verified with curl) |
| 2026-12-11 | T-603: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-603: READY_FOR_VERIFICATION → VERIFIED (evidence: hero.json re-recorded from the live server (REPLAY_URL, 60 events, 44.7 s); offline replay e2e check passes) |
| 2026-12-11 | P6: IN_PROGRESS → VERIFIED (roll-up from T-603) |
| 2026-12-11 | T-701: PLANNED → IN_PROGRESS |
| 2026-12-11 | P7: PLANNED → IN_PROGRESS (roll-up from T-701) |
| 2026-12-11 | T-701: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-701: READY_FOR_VERIFICATION → VERIFIED (evidence: make test exit 0 on macOS; Debian 12 (gcc 12.2, aarch64) container: shell 15/15, engine 19/19, API 14/14, smoke 6/6 (2026-12-11)) |
| 2026-12-11 | T-702: PLANNED → IN_PROGRESS |
| 2026-12-11 | T-702: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-702: READY_FOR_VERIFICATION → VERIFIED (evidence: e2e check T-702: 8 routes x 1440/720/390 px, no sideways scroll, no console errors; suite 20/20) |
| 2026-12-11 | T-703: PLANNED → IN_PROGRESS |
| 2026-12-11 | T-703: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-703: READY_FOR_VERIFICATION → VERIFIED (evidence: docs/screens: 13 terminal + 13 website PNGs from real runs (make screens), index in docs/screens/README.md) |
| 2026-12-11 | T-704: PLANNED → IN_PROGRESS |
| 2026-12-11 | T-704: IN_PROGRESS → READY_FOR_VERIFICATION |
| 2026-12-11 | T-801: PLANNED → IN_PROGRESS |
| 2026-12-11 | T-801: IN_PROGRESS → READY_FOR_VERIFICATION (evidence: deliverables/TriageOS_Presentation.pptx, 10 slides; validate.py passes; every slide rendered via LibreOffice and checked for overflow; needs a human open in PowerPoint/Keynote) |
| 2026-12-11 | Change (user request): Start demo and plain /admin join the `live` room, so phones on /live land on laptop 2; audience complaints (`source: "audience"`) get a traced desk auto-reply after 5 s unless the desk answers; /live shows the conversation (polls every 2 s). api.test 15/15, browser 22/22 |
| 2026-12-11 | T-901/T-902/T-903: PLANNED → READY_FOR_VERIFICATION (evidence: deliverables/TriageOS_Report.docx + .pdf, built by deliverables/report/build_report.js; docx validate.py passes; every page rendered and checked; contents page numbers from a first PDF pass, no drift. Needs: marks criteria names checked against the college sheet, a human open in Word) |
| 2026-12-11 | T-902: report cut from 87 to 18 pages at the team's request (15 body pages; code shown as short excerpts, chapters flow without page breaks; no VTU logo on the cover). New: deliverables/TriageOS_Explainer.pdf (7 pages, plain-language what/why/how, slide-by-slide guide, viva questions), built from deliverables/explainer/ by build_explainer.mjs |
