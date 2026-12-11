// Report content. Facts and numbers come from the real runs in docs/screens (make screens)
// and from the source files, which are included verbatim as listings.
const fs = require('fs');
const path = require('path');

exports.TEAM = [
  ['Vikas Reddy M K', '1VA24CI119'],
  ['Vikhyath M', '1VA24CI120'],
  ['Vinod Kumar K V', '1VA24CI121'],
  ['Vishrutha M D', '1VA24CI122'],
];
// Marks split from docs/REPORT_CASE_STUDY.md (Part A 3/3/4, Part B 5/3/6). Criteria names: adjust to the college sheet.
exports.MARKS_A = [['Problem understanding and design', 3], ['Shell programs: implementation', 3], ['Demonstration, results and viva', 4]];
exports.MARKS_B = [['System-call programs: implementation', 5], ['Design and report', 3], ['Demonstration, results and viva', 6]];
exports.CHAPTERS = {
  A: ['Problem Statement', 'Introduction', 'Design and System Architecture', 'Shell Programs Code & Solution', 'Result Screenshots', 'Conclusion'],
  B: ['Problem Statement', 'Introduction', 'Design and System Architecture', 'API Programs (Code) Solution', 'Result Screenshots', 'Conclusion'],
};
const LIVE = 'https://triageos-kvpw.onrender.com';
const REPO = 'https://github.com/Vikhyath-thelazycoder/triageos';

exports.blocks = (D, { ROOT, SCREENS }) => {
  const T = (f) => path.join(SCREENS, 'terminal', f);
  const W = (f) => path.join(SCREENS, 'web', f);
  const term = (f) => fs.readFileSync(T(f), 'utf8');

  // numbers from the transcripts
  const a1 = term('A1-train.txt');
  const ACC = /hold-out accuracy ([\d.]+)%/.exec(a1)[1];
  const acc = [...a1.matchAll(/^\s+(\w+)\s+(\d+) \/ (\d+)\s+([\d.]+)%/gm)].map((m) => [m[1], `${m[2]} / ${m[3]}`, `${m[4]} %`]);
  const split = /train: (\d+) documents for training, (\d+) held out/.exec(a1);
  const weights = /\((\d+) word weights, (\d+) classes\)/.exec(a1);
  const b1 = term('B1-triage-worker.txt');
  const TOTAL = Number(/total (\d+) µs/.exec(b1)[1]);
  const steps = b1.split('\n').filter((l) => /^\d+\s{1,2}\S/.test(l)).map((l) => {
    const m = /^(\d+)\s+(.+?)\s{2,}(\d+)\s{2,}(.+?)\s{2,}(\S+)\s+(\S*)\s*$/.exec(l);
    return m ? [m[1], m[2], m[3], m[4], m[5], m[6] || '—'] : null;
  }).filter(Boolean);
  const t1 = term('T1-make-test.txt');
  const SHELL_T = /shell tests: (\d+) passed/.exec(t1)[1];
  const ENGINE_T = /engine tests: (\d+) passed/.exec(t1)[1];
  const API_T = /# pass (\d+)/.exec(t1)[1];
  const BROWSER_T = 22;

  return [
    // =====================================================================================
    ['part', 'PART-A', 'SHELL PROGRAMMING'],

    // ---------------------------------------------------------------- A1
    ['chapter', 1, 'Problem Statement'],
    ['p', 'Online stores receive hundreds of complaints a day, and agents usually answer them first come, first served. A customer charged twice waits behind a customer asking about gift wrap, SLA deadlines are missed, and nobody can explain why a ticket was handled in the order it was.'],
    ['p', '**TriageOS** is a Complaint Prioritization API for a fictional store, Kova. A complaint arrives over HTTP; the system decides its category and severity, gives it a priority from P0 (most urgent) to P4, routes it to a team, replies automatically, starts an SLA timer and escalates it by itself when nobody acts in time. It runs publicly at ' + LIVE + '.'],
    ['p', '**Part A problem:** using Unix shell programming, build the toolkit that classifies complaints and calls, monitors and reports on the API: a Naive Bayes **classifier** and **trainer** in `awk`, a terminal **client**, tools that **report** on the queue, **detect SLA breaches**, **check API health** and **generate concurrent load**, and one **menu**. Every script is POSIX `sh` (`set -eu`, `getopts`, documented exit codes), and complaint text is only ever read from standard input, never expanded or passed to `eval`.'],
    ['table', 'Complaint categories and owning teams', ['Category', 'Typical complaint', 'Team'], [
      ['security', 'Someone changed my password and placed an order I did not make.', 'Trust & Safety'],
      ['payment', 'I was charged twice for one order.', 'Billing'],
      ['refund', 'I returned the item 10 days ago and the refund is not credited.', 'Billing'],
      ['delivery', 'My order was due on Monday and has still not arrived.', 'Logistics'],
      ['product', 'I received a black case instead of the blue one I ordered.', 'Fulfilment'],
      ['feedback', 'Please add a gift-wrap option at checkout.', 'Customer care'],
    ], [0.16, 0.6, 0.24], { mono: [0] }],

    // ---------------------------------------------------------------- A2
    ['chapter', 2, 'Introduction'],
    ['p', 'The **shell** reads commands, creates a process for each and connects their standard input and output; a script adds variables, `if`, `case`, loops and functions. Unix programs are small **filters** joined by **pipes**: our classifier is `head -c | tr | awk | grep | cut`. **awk** is a pattern-action language with associative arrays and floating-point maths, which is all that counting words for a classifier needs.'],
    ['p', '**Naive Bayes** picks the most probable class for a complaint, treating its words as independent. Adding logarithms avoids underflow, and **Laplace smoothing** keeps an unseen word from making a probability zero:'],
    ['p', '`score(c) = log P(c) + Σ log P(w | c)`,   `P(w | c) = (count(w, c) + 1) / (words in c + V)`', { align: 'center' }],
    ['p', 'A softmax with temperature τ = 4 turns scores into a confidence; it softens Naive Bayes\' over-confidence without changing the winner. In TriageOS the C worker of Part B runs `triage.sh` for every complaint through a pipe, the report scripts read the tickets the C engine writes, and the clients call the same HTTP API as the website.'],

    // ---------------------------------------------------------------- A3
    ['chapter', 3, 'Design and System Architecture'],
    ['p', '`train.sh` turns 360 labelled complaints (`data/train.csv`, 60 per class, generated from templates with a fixed seed) into `model/nb.tsv`. At run time `triage.sh` follows the flowchart below: limit the text to 1,000 bytes, score it with Naive Bayes, apply severity rules, then look up the priority and the team.'],
    ['fig', D.a32.file, 'Flowchart of triage.sh', 3.4],
    ['table', 'Severity rules in triage.sh (applied in order)', ['Rule (grep -E on the lower-cased text)', 'Effect'], [
      ['hack | unauthori[sz]ed | fraud | compromised | did not make | not me | phishing', 'critical (security risk)'],
      ['twice | double | two times', 'high (duplicate charge)'],
      ['amount of ₹2,000 or more, or waiting 7 days or more', 'medium → high'],
      ['urgent | immediately | asap | !!', 'one level up'],
      ['category is feedback', 'always low'],
    ], [0.68, 0.32]],
    ['table', 'Priority matrix (category × severity) and SLA', ['Category', 'Critical', 'High', 'Medium', 'Low'], [
      ['Security', 'P0', 'P0', 'P1', 'P2'], ['Payment', 'P0', 'P1', 'P2', 'P3'], ['Refund', 'P1', 'P2', 'P2', 'P3'],
      ['Delivery', 'P1', 'P2', 'P2', 'P3'], ['Product', 'P1', 'P2', 'P3', 'P4'], ['Feedback', 'P2', 'P3', 'P4', 'P4'],
    ], [0.28, 0.18, 0.18, 0.18, 0.18], { align: [null, 'center', 'center', 'center', 'center'] }],
    ['p', 'SLA (time to answer) in the demo: P0 60 s, P1 2 min, P2 5 min, P3 15 min, P4 1 hour, standing for 15 minutes, 1 hour, 4 hours, 1 day and 3 days in a real store. The values are short so that an escalation can be seen during the presentation.'],

    // ---------------------------------------------------------------- A4
    ['chapter', 4, 'Shell Programs Code & Solution'],
    ['p', 'All programs are in the `shell/` directory of the repository. The table lists each one; the key parts of the code follow.'],
    ['table', 'Part A programs', ['Program', 'What it does', 'Key commands'], [
      ['train.sh', 'Train the model, report 80/20 hold-out accuracy, exit 3 below 85 %', 'awk srand/rand, -f, log()'],
      ['triage.sh', 'Classify one complaint from stdin into one tab-separated line', 'head -c, tr, awk, grep -E, case'],
      ['submit_complaint.sh', 'POST a complaint to the API, print ticket and latency', 'getopts, sed, curl -w'],
      ['queue_report.sh', 'Open tickets by priority and team, breaches, oldest ticket', 'awk arrays, printf'],
      ['sla_monitor.sh', 'List breached or soon-due tickets, in colour', 'date +%s, tput, trap, sleep'],
      ['api_health.sh', 'Check every endpoint\'s status code and time', 'here-doc, while read, curl'],
      ['rush_hour.sh', 'Send N complaints at once; show the queue order', '&, $!, wait, sort'],
      ['menu.sh', 'One menu for every program', 'while, read, case'],
    ], [0.27, 0.45, 0.28], { mono: [0] }],
    ['code', 'shell/lib/nb_score.awk', 'nb_score.awk: Naive Bayes scoring and softmax', { from: 'FNR == NR {', lines: 21 }],
    ['code', 'shell/triage.sh', 'triage.sh: priority matrix and routing', { from: '# 3. Priority matrix', lines: 15 }],
    ['code', 'shell/rush_hour.sh', 'rush_hour.sh: complaints as background jobs', { from: 'pids= i=1', lines: 15 }],

    // ---------------------------------------------------------------- A5
    ['chapter', 5, 'Result Screenshots'],
    ['p', `\`train.sh\` trained on ${split[1]} complaints and held out ${split[2]}: hold-out accuracy is **${ACC} %** (target 85 %), with ${weights[1]} word weights. Product scores lowest (75 %) because "wrong item delivered" shares words with delivery.`],
    ['fig', T('A1-train.png'), 'train.sh: hold-out accuracy per class', 5.0],
    ['fig', T('A2-triage.png'), 'triage.sh: double charge P1, account takeover P0, gift wrap P4', 5.6],
    ['fig', T('A7-rush-hour.png'), 'rush_hour.sh: six background jobs, then the queue order with P0 first', 5.6],
    ['fig', W('W7-admin-verdict-queue.png'), 'Admin screen: Naive Bayes scores, P1 verdict and the ticket in the queue', 5.6],
    ['table', `Part A test cases (${SHELL_T}/${SHELL_T} pass on macOS and Debian)`, ['Program', 'Input', 'Expected', 'Result'], [
      ['triage.sh', 'text with $(…), backticks, ;', 'never executed', 'pass'],
      ['triage.sh', 'double charge / takeover / 10 fixtures', 'P1 / P0 / expected class', 'pass'],
      ['train.sh', 'train.csv', 'accuracy ≥ 85 %', `${ACC} %`],
      ['submit_complaint.sh', 'quotes, backslash, newline', 'valid JSON, 201', 'pass'],
      ['sla_monitor.sh', '2 overdue fixtures', 'lists both, exit 4', 'pass'],
      ['rush_hour.sh', 'N = 6', '6 tickets, P0 first', 'pass'],
    ], [0.25, 0.33, 0.26, 0.16], { mono: [0] }],

    // ---------------------------------------------------------------- A6
    ['chapter', 6, 'Conclusion'],
    ['p', `Part A shows that an explainable text classifier can be built from standard Unix tools: Naive Bayes in awk reaches ${ACC} % hold-out accuracy, and rules written with \`grep -E\` and \`case\` turn the class into a priority and a team with reasons a person can read. Treating input strictly as data makes the shell safe to expose to the internet. The data is synthetic, so real complaints will score lower; real training data is the next step.`],

    // =====================================================================================
    ['part', 'PART-B', 'API PROGRAMMING'],

    // ---------------------------------------------------------------- B1
    ['chapter', 1, 'Problem Statement'],
    ['p', 'Using **Unix system-call APIs in C**, build the engine of the Complaint Prioritization API:'],
    ['ol', [
      'a worker that creates the shell classifier with `fork` and `execl` for every complaint and talks to it through two `pipe`s;',
      'safe storage: 512-byte records written under `fcntl` locks, so 100 simultaneous writers never corrupt or duplicate a ticket;',
      'a daemon woken every second by `SIGALRM` that escalates late tickets and reports them through a FIFO;',
      'a `tail -f` in C that streams the event log to the website, and a CLI to reply, refund (only once) and resolve tickets.',
    ]],
    ['p', 'The code is C11 with only POSIX interfaces, built with `-Wall -Wextra -Werror -pedantic`, and runs unchanged on macOS and Debian.'],

    // ---------------------------------------------------------------- B2
    ['chapter', 2, 'Introduction'],
    ['p', 'A **system call** asks the kernel to do something only it can do: open a file, create a process, send a signal. A process refers to open files by **file descriptors** (0 stdin, 1 stdout, 2 stderr). `fork` copies a process, `execl` replaces its program while keeping its descriptors, and `waitpid` collects its exit status. A **pipe** is a one-way kernel channel between related processes; `dup2` makes it a child\'s standard input or output. A **FIFO** is a pipe with a file name, so unrelated processes can use it. A **signal** is an asynchronous notification: `setitimer` sends `SIGALRM` regularly and `pause` sleeps until one arrives. `fcntl` **record locks** lock a byte range of a file, so writers to different tickets never block each other.'],
    ['table', 'Course units and where they are used', ['Unit', 'System calls', 'Program'], [
      ['File APIs', 'open, read, write, pread, lseek, fstat', 'ticket_store.c, event_tail.c'],
      ['Record locking', 'fcntl F_SETLKW, F_RDLCK, F_WRLCK', 'ticket_store.c'],
      ['Processes', 'fork, execl, waitpid, setpgid, _exit', 'triage_worker.c'],
      ['IPC', 'pipe, dup2, mkfifo', 'triage_worker.c, sla_daemon.c'],
      ['Signals', 'sigaction, setitimer, alarm, pause, kill', 'sla_daemon.c, triage_worker.c'],
    ], [0.22, 0.46, 0.32]],

    // ---------------------------------------------------------------- B3
    ['chapter', 3, 'Design and System Architecture'],
    ['p', 'One Docker container runs a Node gateway and the C programs. Browsers talk only to the gateway, which has no triage logic: it starts `triage_worker` with `execFile` (never through a shell) and passes the complaint on stdin.'],
    ['fig', D.b31.file, 'TriageOS system architecture', 5.8],
    ['table', 'Life cycle of POST /api/complaints', ['#', 'Step', 'Unix concept'], [
      ['1', 'Gateway checks the JSON (10–1,000 characters) and duplicates', 'HTTP'],
      ['2', 'execFile("bin/triage_worker"); complaint on stdin', 'process creation'],
      ['3', 'pipe() × 2, fork(); child dup2() + execl("/bin/sh", "sh", "triage.sh")', 'fork / exec, pipes'],
      ['4', 'triage.sh classifies; parent reads the verdict; waitpid()', 'Part A, process control'],
      ['5', 'fcntl(F_SETLKW) on the record, lseek(id × 512), write(512)', 'record locking'],
      ['6', 'Append to events.log with O_APPEND; print the timed trace', 'atomic append'],
      ['7', 'Reply 201; screens update live; customer gets an auto-reply', 'SSE'],
    ], [0.06, 0.66, 0.28]],
    ['fig', D.b32.file, 'Process model of triage_worker', 5.6],
    ['p', 'The child closes the pipe ends it does not use (otherwise the classifier never sees end-of-file) and runs in its own process group, so `alarm(10)` and `kill(-pgid, SIGKILL)` can stop a hung classifier with everything it started.'],
    ['p', '**Storage.** Tickets are fixed 512-byte records in `tickets.dat`; record n starts at byte n × 512, so `lseek` reaches any ticket directly and `fcntl` locks exactly one. Adding a ticket first locks byte 0 to choose the next id, so two writers never get the same id; the header lock is always taken before a record lock, so there is no deadlock.'],
    ['p', '**Escalation.** Every second `SIGALRM` wakes `sla_daemon`. For each unresolved ticket past its due time it raises the priority one level, sets a new due time and writes `ESCALATE room TKT-n P2 P1` to `sla.fifo`; the gateway shows a banner on the desk. This happens at most once per ticket, and only resolving the ticket in time prevents it. On the live site a P1 ticket was raised to P0 at 122 s, matching its 120 s SLA.'],

    // ---------------------------------------------------------------- B4
    ['chapter', 4, 'API Programs (Code) Solution'],
    ['p', 'All programs are in `csrc/` and built by `make`. The table lists them; the key parts of the code follow.'],
    ['table', 'Part B programs', ['Program', 'What it does', 'Main system calls'], [
      ['ticket_store.c', 'Record library shared by all programs', 'open, fcntl, lseek, write, pread'],
      ['triage_worker.c', 'One process per complaint; prints a timed trace', 'pipe, fork, dup2, execl, waitpid, alarm'],
      ['sla_daemon.c', 'Escalates late tickets on SIGALRM', 'sigaction, setitimer, pause, mkfifo'],
      ['event_tail.c', 'tail -f of events.log for the live terminal', 'fstat, lseek, read, nanosleep'],
      ['ticketctl.c', 'list, reply, refund, resolve, priority; exit 4 on a second refund', 'fcntl, pread, write'],
    ], [0.24, 0.42, 0.34], { mono: [0] }],
    ['code', 'csrc/triage_worker.c', 'triage_worker.c: fork, dup2 and execl', { from: 'pid_t pid = fork();', lines: 14 }],
    ['code', 'csrc/ticket_store.c', 'ticket_store.c: appending a ticket under fcntl locks', { from: 'int store_append(int fd', lines: 22 }],
    ['code', 'csrc/sla_daemon.c', 'sla_daemon.c: SIGALRM every second, work done in the main loop', { from: 'struct itimerval it', lines: 20 }],
    ['p', 'The signal handlers only set `volatile sig_atomic_t` flags; the main loop sleeps in `pause` and does the work, because a handler may only call async-signal-safe functions.'],

    // ---------------------------------------------------------------- B5
    ['chapter', 5, 'Result Screenshots'],
    ['p', `One complaint took **${(TOTAL / 1000).toFixed(1)} ms**. Almost all of it is the parent waiting on the pipe while the shell classifier runs; the C system calls take microseconds.`],
    ['fig', T('B1-triage-worker.png'), 'triage_worker: the 11-step trace of one complaint', 5.8],
    ['fig', T('B3-sla-daemon.png'), 'sla_daemon: escalation on the FIFO, SIGUSR1 reload, SIGTERM clean exit', 5.8],
    ['fig', W('W6-admin-trace-fork.png'), 'Admin screen: the API trace stopped at fork() and execl', 5.6],
    ['table', 'Part B test cases', ['Program', 'Scenario', 'Result'], [
      ['ticket_store', '100 concurrent forked writers', 'pass: 100 distinct, whole records'],
      ['triage_worker', 'double charge; shell metacharacters', 'pass: payment P1, nothing executed'],
      ['triage_worker', 'triage.sh missing', 'pass: exit 2, error in trace'],
      ['sla_daemon', 'ticket due in 2 s; USR1; TERM', 'pass: ESCALATE ≤ 3 s, reload, exit 0'],
      ['event_tail', 'append 3 lines', 'pass: exactly 3 lines'],
      ['ticketctl', 'refund twice; other room', 'pass: exit 0 then 4; exit 2'],
    ], [0.22, 0.4, 0.38], { mono: [0] }],
    ['table', 'All automated checks', ['Suite', 'Result'], [
      ['Shell programs', `${SHELL_T} / ${SHELL_T}`], ['C engine', `${ENGINE_T} / ${ENGINE_T}`],
      ['Gateway API (real C engine)', `${API_T} / ${API_T}`], ['Browser end to end', `${BROWSER_T} / ${BROWSER_T}`], ['Smoke (built container)', '6 / 6'],
    ], [0.6, 0.4], { align: [null, 'center'] }],

    // ---------------------------------------------------------------- B6
    ['chapter', 6, 'Conclusion'],
    ['p', `Part B shows the operating system doing the real work behind a web service: every complaint is a process created with \`fork\` and \`execl\` and connected by pipes, every ticket is a record written under an \`fcntl\` lock, and a \`SIGALRM\` daemon escalates late tickets through a FIFO. One complaint is handled in about ${(TOTAL / 1000).toFixed(0)} ms. We learned that unused pipe ends must be closed, that byte-range locks give safe concurrency without a database, and that signal handlers must stay tiny. Persistent storage and a pool of pre-forked workers are the next steps.`],

    // ---------------------------------------------------------------- references
    ['refs'],
    ['ol', [
      'W. Richard Stevens and Stephen A. Rago, Advanced Programming in the UNIX Environment, 3rd ed., Addison-Wesley, 2013.',
      'Terrence Chan, UNIX System Programming Using C++, Prentice Hall, 1997.',
      'The Open Group, POSIX.1-2017 (IEEE Std 1003.1-2017).',
      'C. D. Manning, P. Raghavan and H. Schütze, Introduction to Information Retrieval, Cambridge University Press, 2008, ch. 13.',
    ]],
    ['p', `**Live demo:** ${LIVE}   **Source:** ${REPO}`, { align: 'left' }],
  ];
};
