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

`ticketctl list|show ID|resolve ID|--tsv` over `ticket_store`. Uses `getopt`, `strftime`. Gives clean terminal screenshots for the report.

## Test cases (fill "Actual" during P7)

| ID | Program | Scenario | Expected | Actual |
|---|---|---|---|---|
| TB-1 | ticket_store | 100 concurrent writers | 100 distinct valid records | |
| TB-2 | triage_worker | S1 text | JSON with category Payment, trace ≥ 9 steps | |
| TB-3 | triage_worker | triage.sh missing | exit 2, error in trace | |
| TB-4 | triage_worker | 5 KB input | truncated to 1000, still ok | |
| TB-5 | sla_daemon | ticket due in 2 s | escalation line on FIFO in ≤ 3 s | |
| TB-6 | sla_daemon | `kill -USR1` | "reloaded" in log | |
| TB-7 | sla_daemon | `kill -TERM` | exit 0, FIFO closed | |
| TB-8 | event_tail | append 3 lines | exactly 3 lines printed | |
| TB-9 | ticketctl | resolve 4 | record 4 resolved timestamp set | |

## System calls used (report table)

| Area | Calls |
|---|---|
| Files | `open, read, write, pread, close, lseek, fstat, fcntl (F_SETLKW/F_RDLCK/F_WRLCK/F_UNLCK), mkfifo` |
| Processes | `fork, execl, waitpid, getpid, _exit, dup2` |
| IPC | `pipe`, named pipe (FIFO) |
| Signals | `sigaction, setitimer, pause, kill (from tests), SIGALRM, SIGUSR1, SIGTERM, SIGPIPE, SIGCHLD` |
| Time | `clock_gettime, time, nanosleep, strftime` |
