# Architecture — TriageOS

## 1. One container, three layers

```mermaid
flowchart LR
  subgraph Browser
    C[Customer /store]
    P[API /pipeline]
    D[Desk /desk]
    L[Audience /live]
  end
  subgraph Render container (Debian)
    G[Node gateway\nnode:http + SSE + scenario engine]
    W[triage_worker (C)]
    T[triage.sh + nb.tsv (awk NB)]
    S[(tickets.dat\nfixed-size records)]
    E[(events.log)]
    F{{FIFO /tmp/triage/sla.fifo}}
    A[sla_daemon (C)]
  end
  C -- POST /api/complaints --> G
  L -- POST --> G
  D -- PATCH / replies --> G
  G -- execFile + stdin --> W
  W -- pipe() fork() execl() --> T
  W -- fcntl lock + lseek/write --> S
  W -- append --> E
  A -- SIGALRM every 1s, scan --> S
  A -- escalation line --> F
  F --> G
  G -- SSE events --> P & D & C
```

| Layer | Tech | Role |
|---|---|---|
| Presentation | Vite + TypeScript, GSAP, Three.js | Screens, ghost cursor, 3D, live updates |
| Gateway | Node 20, `node:http` (no npm packages) | HTTP, validation, rooms, SSE fan-out, scenario timeline. Holds **no** triage logic |
| Engine (Part B) | C (POSIX) | Process creation, IPC, file storage with locks, signals |
| Intelligence (Part A) | POSIX `sh` + `awk` | Naive Bayes classifier, rules, reports, tooling |

## 2. Request life cycle: `POST /api/complaints`

| # | Step | Where | Unix concept shown on the API screen |
|---|---|---|---|
| 1 | Receive JSON, validate length 10–1000 chars, room, idempotency key | gateway | HTTP |
| 2 | Duplicate check (same key or same text in 60 s) | gateway | — |
| 3 | `execFile("bin/triage_worker", [room])`, complaint on **stdin** | gateway → C | process creation |
| 4 | `pipe()` ×2, `fork()`, child `dup2()` + `execl("/bin/sh","sh","shell/triage.sh")` | triage_worker | fork/exec, pipes |
| 5 | NB scoring in awk: log-probabilities per category, softmax confidence | triage.sh | text processing |
| 6 | Severity rules (money, "twice", "hacked", urgency words, repeat customer) | triage.sh | grep -E, awk |
| 7 | Priority = matrix[category][severity]; team = route table | triage.sh | case / awk |
| 8 | Parent `waitpid()`, reads result from pipe | triage_worker | process control |
| 9 | `open(O_RDWR|O_CREAT)`, `fcntl(F_SETLKW)` write lock on the record, `lseek(id*sizeof(rec))`, `write`, unlock | ticket_store | file APIs, record locking |
| 10 | Append event to `events.log` with `O_APPEND` | triage_worker | atomic append |
| 11 | Print JSON trace (each step with µs timing, pid, return values) to stdout | triage_worker | — |
| 12 | Gateway sends response, broadcasts `trace` + `ticket.created` over SSE, schedules auto-reply | gateway | — |

Timings in the trace are real (`clock_gettime(CLOCK_MONOTONIC)`), so the API screen shows true microseconds, then animates them at a readable speed.

## 3. Long-running processes

| Process | Started by | Lifetime | Signals |
|---|---|---|---|
| `node server/index.js` | Docker CMD (PID 1 via `tini`) | container | SIGTERM → graceful stop |
| `sla_daemon` | gateway `spawn` at boot | container | `SIGALRM` tick (setitimer 1 s), `SIGUSR1` reload SLA table, `SIGTERM` exit, `SIGCHLD` handled by gateway |
| `event_tail` | gateway per terminal panel (max 3) | while viewers exist | killed with SIGTERM |

SLA escalation path: daemon tick → reads records with shared lock (`F_RDLCK`) → if `now > due && !escalated` → takes write lock, bumps priority one level, sets `escalated=1` → writes `ESCALATE <room> <id> <old> <new>` to the FIFO → gateway reads FIFO line → SSE `ticket.escalated`.

## 4. Data on disk (`/tmp/triage`, ephemeral)

| File | Format | Writer | Readers |
|---|---|---|---|
| `tickets.dat` | Fixed 512-byte `struct ticket` records, id = index | triage_worker, ticketctl, gateway (via ticketctl) | sla_daemon, queue_report.sh (via `ticketctl --tsv`) |
| `events.log` | `epoch\troom\ttype\tid\tdetail` lines | worker, gateway | event_tail, queue_report.sh |
| `sla.fifo` | named pipe, text lines | sla_daemon | gateway |
| `shell/model/nb.tsv` | `category\tword\tlogprob` + priors | train.sh (build time) | triage.sh |

`struct ticket` (see PART_B): id, room[16], created, due, first_reply, resolved, category, severity, priority, team, escalated, confidence, text[360].

Messages and replies live in gateway memory per room (they are chat, not engine data), capped at 200 per room.

## 5. Rooms and the shared link

- `live` is the shared presentation room: **Start demo**, `/admin`, `/store` and `/live` join it when the link names no room. Director controls there need the admin PIN (env `ADMIN_PIN`).
- *Open a private room* (`/admin?new=1`) creates a 10-character room id (`POST /api/rooms`) kept in `sessionStorage`; the nav links and the QR carry it, and all SSE and writes are scoped to it.
- Rooms idle for 30 min are dropped from memory; their records are skipped by the daemon.

## 6. Offline replay

`/stage?replay=1` loads `web/public/replay/hero.json`, a recorded list of real SSE events with relative timestamps, and plays them through the same client event bus. With Wi-Fi off, the screens behave as if the server were there. The badge "Replay of a real run recorded on <date>" stays visible.

The file is made by `make replay` (`web/scripts/record-replay.mjs`): it starts a gateway on a scratch `DATA_DIR`, opens the room's SSE stream, runs the hero scenario at full speed, answers each `wait` step through the API the way a presenter would (typing, reply, refund, resolve) and saves every frame with its offset in ms. The replay player (`Replay` in `web/src/lib/bus.ts`) emits those frames on a `requestAnimationFrame` clock with pause, 1/2/3× and restart; desk actions only show "Replay mode". The browser suite serves `web/dist` from a static server that fails every `/api` call and checks that the story still ends resolved and rated.

## 7. Portability (Mac ↔ Debian)

- Scripts use `#!/bin/sh` and POSIX only: no `sed -i`, no `date -d`, no `grep -P`; epoch from `date +%s`.
- C uses `_POSIX_C_SOURCE 200809L`; `setitimer` and `fcntl` locks behave the same on both. No `signalfd`, no `epoll`.
- `make` detects `cc`; Docker image is the reference environment.

## 8. Frontend (as built, P5)

Vite + TypeScript, no framework. `web/` builds to `web/dist`, which the Docker image copies to `./public`; the gateway serves it with a strict CSP and an SPA fallback for the six routes only.

| Route | What it is | Loads |
|---|---|---|
| `/` | landing, 3D triage core; **Start demo** opens `/admin` in the `live` room; *Open a private room* (`/admin?new=1`) makes a fresh one for rehearsals | ~10 KB JS first; Three.js chunk after the text paints |
| `/store` | **Laptop 1.** The Kova store as a full-window website (no TriageOS chrome); the ghost customer plays the scenario by itself. Without `?room=` it joins the `live` room | shell chunk (GSAP) |
| `/admin` | **Laptop 2.** API screen + Desk with director controls side by side; top bar links: *Customer site ↗*, *Audience ↗*. Without `?room=` it joins the `live` room | shell chunk + Three.js |
| `/live` | audience phone form (QR from the Desk). Sends `source: "audience"`; the gateway answers by itself after 5 s unless the desk replies first (traced like a desk reply), and the phone polls its ticket every 2 s to show the conversation | ~11 KB JS: no GSAP, no Three.js |
| `/stage` | all three screens in one window; used by the offline replay (`?replay=1`) | as `/admin` |
| `/pipeline`, `/desk` | one screen each | as `/admin` |

Presenting: laptop 1 opens `/store`, laptop 2 opens `/admin` (PIN), and the audience scans the QR. Open the customer site **before** pressing Play: a screen sees events from the moment it connects.

- **One event bus** (`lib/bus.ts`): `EventSource` on `/api/rooms/:room/stream` (auto-reconnect with `Last-Event-ID`) or the replay player feed the same handlers, so live and offline runs share every line of screen code.
- **Customer** (`screens/store.ts`): the fictional Kova store reacts to `scenario.step` events with a ghost cursor. Each action makes sure its prerequisite view is open (product page before *add to cart*, cart before *checkout*), and when the screen falls more than 700 ms behind the server timeline it skips cursor travel and typing to catch up.
- **API** (`screens/pipeline.ts`): plays each `trace` step by step (faster when traces queue up or speed ≥ 3×) and shows the request body, the Naive Bayes scores, the response and the `event_tail` terminal. The gateway strips install paths from trace text.
- **Desk** (`screens/desk.ts`): queue sorted by status, priority, due time (FLIP animation); SLA rings use the server clock from `hello`; suggestions highlight what a `wait` step needs; director controls; Hide; QR for the audience link.
- **Room**: `?room=` → `sessionStorage` → `POST /api/rooms`. The `live` room asks for the Director PIN in a dialog on the first 403 and retries once; the PIN is kept in `sessionStorage` only.
- **Tests**: `make test-web` runs `web/e2e/demo.e2e.mjs` (Playwright, 17 checks) against a real gateway and C engine.

