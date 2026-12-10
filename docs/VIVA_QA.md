# Viva Q&A — prepare these

| Question | Short answer |
|---|---|
| Why did you use `fork()` + `exec()` instead of `system()`? | `system()` runs a shell with the string, which risks injection and gives no pipe to the child. fork/exec with `dup2` gives full control of stdin/stdout and the exit status. |
| What happens if two complaints arrive at the same moment? | Each gets its own worker process. `fcntl` record locks on the 512-byte record (and on byte 0 for the next id) serialise the writes, so no record is corrupted. Test TB-1 proves it with 100 processes. |
| Why fixed-size records? | Ticket *n* is at offset *n*×512, so `lseek` jumps straight to it: O(1) read and update without a database. |
| `fcntl` lock vs `flock`? | `fcntl` locks byte ranges (one record) and is POSIX; `flock` locks the whole file. |
| What is a FIFO and why use it? | A named pipe in the filesystem; it lets two unrelated processes (daemon and gateway) talk without a parent–child relation. |
| Why does the signal handler only set a flag? | Only async-signal-safe functions may run inside a handler; the real work happens in the main loop after `pause()` returns. |
| `alarm()` vs `setitimer()`? | `alarm` has whole-second, one-shot granularity; `setitimer` repeats automatically and supports microseconds. |
| What is a zombie and how do you avoid it? | A finished child not yet waited for. The worker calls `waitpid`; the gateway handles `SIGCHLD` for the daemon. |
| How does Naive Bayes work here? | For each category: log prior + sum of log P(word \| category) with Laplace smoothing; highest score wins; softmax gives the confidence. |
| Why not a big ML model? | Explainable, runs in awk in milliseconds, 85%+ accuracy on our data; rules add domain knowledge (money, security). |
| How is a priority decided? | Category × severity matrix, then SLA by priority; escalation raises one level on breach. |
| Is the user's text safe to pass to a shell script? | It goes on stdin, never as arguments or into `eval`; variables are quoted. |
| What does the gateway do vs the C code? | The gateway only speaks HTTP and streams events; classification, storage and escalation are the C and shell programs. |
| What happens when Render sleeps? | The container stops; ephemeral data is cleared; the model is rebuilt into the image, so the first request after waking works. |
| Difference between `pipe` and FIFO? | `pipe` is anonymous and only between related processes; a FIFO has a name and works between any processes. |
| Why `O_APPEND` for the log? | The kernel moves to the end and writes atomically for each `write`, so concurrent appends don't overwrite each other. |
