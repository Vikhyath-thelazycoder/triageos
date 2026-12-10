# Part B — Unix API Programming (C)

## Problem statement (Part B)

Using Unix system-call APIs in C, build the **engine** of the Complaint Prioritization API: create a process to classify each complaint, pass data between processes through pipes, store tickets safely when many requests arrive at once, follow the event log, and escalate tickets automatically with signals when their SLA runs out.

## Introduction points (for the report)

- System calls vs library calls; POSIX; file descriptors.
- Why C here: the gateway is just a door; the work (processes, files, signals) is done by the OS through these APIs.
- Course units covered: file APIs, process control, signals, IPC (pipes, FIFOs), daemon-style processes.

## Shared header `ticket.h`

```c
#define TICKET_TEXT 360
struct ticket {            /* fixed 512 bytes: record n lives at offset n*512 */
    int32_t id, escalated;
    char    room[16], category[12], severity[10], priority[4], team[20];
    int64_t created, due, first_reply, resolved;
    float   confidence;
    char    text[TICKET_TEXT];
    char    pad[...];      /* static_assert(sizeof(struct ticket)==512) */
};
```

## As built (P3)

Files: `csrc/ticket.h` (record + shared API), `csrc/ticket_store.c` (store, SLA table, JSON, `events.log`), one `.c` per program linked with it, `csrc/test_store.c`, `tests/test_engine.sh`. Build: `make` (clang on macOS, gcc on Debian, `-std=c11 -D_POSIX_C_SOURCE=200809L -Wall -Wextra -Werror -pedantic`). Test: `make test`.

- **Ids.** Record 0 of `tickets.dat` is a header, so ticket ids start at 1 and id = record index. Outside the engine a ticket is named `TKT-<1000+id>` (id 4 = `TKT-1004`); `ticketctl` accepts either form.
- **Locks.** Byte 0 is the "new id" lock (held while `fstat` picks the next id and the record is written), `[id*512, 512)` is the record lock. Header lock is always taken before a record lock, so there is no deadlock.
- **Data dir.** `$DATA_DIR` (default `/tmp/triage`): `tickets.dat`, `events.log`, `sla.fifo`, optional `sla.tsv` (`P1 120` per line) that overrides the default SLA table.
- **Worker trace** (11 steps): read stdin → pipe ×2 → fork → exec triage.sh (child) → write to pipe → read from pipe → waitpid → Naive Bayes → rules → store (`fcntl + lseek + write`) → append event. Output: `{ok, error, ticket, reasons[], scores{}, trace{pid, total_us, steps[]}}`. A hung classifier is killed after 10 s (`alarm` → `kill(-pgid, SIGKILL)`; the child runs in its own process group).
- **Daemon FIFO.** Opened `O_WRONLY|O_NONBLOCK` on each tick until a reader exists, so the daemon never blocks on a missing gateway. Lines: `ESCALATE <room> TKT-n <old> <new>`. Escalation also sets a new `due = now + SLA(new priority)`.

## Programs

### B1 · `ticket_store.c` (library + tests)

| Function | System calls | Notes |
|---|---|---|
| `store_open()` | `open(O_RDWR|O_CREAT, 0640)` | |
| `store_next_id()` | `fstat` → `st_size / 512` | under write lock on byte 0 |
| `store_write(t)` | `fcntl(F_SETLKW, F_WRLCK)` on `[id*512, 512)`, `lseek`, `write`, unlock | record-level locking |
| `store_read(id)` | `F_RDLCK`, `pread` | |
| `store_scan(cb)` | loop of `pread` | used by daemon and ticketctl |

Test: 100 child processes (`fork`) each write a record at the same time → parent verifies 100 valid, distinct records.

### B2 · `triage_worker.c`: one process per complaint

```
read stdin (≤1000 bytes)            read()
pipe(to_child), pipe(from_child)    pipe()
pid = fork()                        fork()
 child: dup2(to_child[0],0); dup2(from_child[1],1); close extras; execl("/bin/sh","sh",TRIAGE_SH,NULL)
 parent: write(to_child[1], text); close; read(from_child[0]); waitpid(pid,&st,0)
parse "category\tseverity\tpriority\tteam\tconf\treasons"
store_write(ticket)                 fcntl/lseek/write
append events.log                   open(O_APPEND)/write
print JSON trace                    each step: name, syscall, return value, pid, µs
```

Exit codes: 0 ok, 2 classifier failed (`WEXITSTATUS`), 3 storage error. The trace is exactly what the API screen animates.

### B3 · `sla_daemon.c`: escalation by signal

- `sigaction(SIGALRM)` + `setitimer(ITIMER_REAL, 1 s)`; the handler only sets `volatile sig_atomic_t tick = 1`.
- Main loop: `pause()`; on tick → `store_scan` → breached and not escalated → raise priority one level, set `escalated` → `write` a line to `sla.fifo`.
- `SIGUSR1` reloads the SLA table; `SIGTERM` closes files and exits 0.
- Opens the FIFO with `mkfifo` (if missing) + `open(O_WRONLY)`; handles `SIGPIPE` if the reader goes away.
- Daemon-style: closes stdin, logs to `events.log`. (Full `setsid()` daemonising shown as a `-d` flag for the report; in Docker it runs in the foreground under the gateway.)

### B4 · `event_tail.c`: `tail -f` in C

`open` → `fstat` → `lseek(fd, 0, SEEK_END)` → loop: `fstat`; if size grew, `read` new bytes and `write(1, …)`; if size shrank (log rotated), `lseek` to 0; `nanosleep` 200 ms. Feeds the live terminal panel.

### B5 · `ticketctl.c`: admin CLI

`ticketctl [-j] [-r room] list | --tsv | show ID | resolve ID | reply ID | refund ID | priority ID Pn | resolve-all` over `ticket_store`. `-j` prints JSON (the gateway reads every ticket this way), `--tsv` prints the header row Part A's `queue_report.sh` and `sla_monitor.sh` read. `-r room` is checked inside `store_update`'s write lock, so a ticket of another room is "no such ticket" (room isolation in C). `resolve-all` (needs `-r`) is the gateway's room reset. Uses `getopt`, `strftime`, `localtime_r`. Exit 0 ok, 1 usage, 2 no such ticket, 3 storage error, 4 already done (a second refund is refused with this). Gives clean terminal screenshots for the report.

## Test cases (fill "Actual" during P7)

| ID | Program | Scenario | Expected | Actual |
|---|---|---|---|---|
| TB-1 | ticket_store | 100 concurrent writers | 100 distinct valid records | pass: 100 distinct whole records (+ TB-1b: 10 concurrent workers → 10 ids) |
| TB-2 | triage_worker | S1 text | JSON with category Payment, trace ≥ 9 steps | pass: payment/P1, 11 steps; metacharacters never executed |
| TB-3 | triage_worker | triage.sh missing | exit 2, error in trace | pass: exit 2, "classifier failed: exit status 127" |
| TB-4 | triage_worker | 5 KB input | truncated to 1000, still ok | pass: step 1 ret 1000, "truncated to 1000" |
| TB-5 | sla_daemon | ticket due in 2 s | escalation line on FIFO in ≤ 3 s | pass: escalated once, ≤ 3 s, P_n → P_n-1 |
| TB-6 | sla_daemon | `kill -USR1` | "reloaded" in log | pass: `sla.reload` line |
| TB-7 | sla_daemon | `kill -TERM` | exit 0, FIFO closed | pass: exit 0, FIFO reader gets EOF |
| TB-8 | event_tail | append 3 lines | exactly 3 lines printed | pass: exactly 3 (+ TB-8b follows truncation) |
| TB-9 | ticketctl | resolve 4 | record 4 resolved timestamp set | pass: `resolved` set, logged; `queue_report.sh` reads `--tsv` |
| TB-10 | ticketctl | `-r` other room: show / resolve | exit 2, record unchanged | pass |
| TB-11 | ticketctl | refund twice; `priority ID P0` | exit 0 then 4; priority P0 | pass |
| TB-12 | ticketctl | `-r rush resolve-all` | that room closed, others open | pass |

## System calls used (report table)

| Area | Calls |
|---|---|
| Files | `open, read, write, pread, close, lseek, fstat, fcntl (F_SETLKW/F_RDLCK/F_WRLCK/F_UNLCK), mkfifo` |
| Processes | `fork, execl, waitpid, getpid, _exit, dup2` |
| IPC | `pipe`, named pipe (FIFO) |
| Signals | `sigaction, setitimer, pause, kill (from tests), SIGALRM, SIGUSR1, SIGTERM, SIGPIPE, SIGCHLD` |
| Time | `clock_gettime, time, nanosleep, strftime` |
