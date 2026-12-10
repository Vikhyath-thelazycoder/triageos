# Demo rehearsal script (T-704)

Target: **6½ minutes**, hard limit 7. Rehearse it twice, timed, and fill in the log at the bottom.

Live site: `https://triageos-kvpw.onrender.com`

## Who does what

| Person | Job during the demo |
|---|---|
| Member 4 (demo driver) | Laptop 2 (admin): Play, desk replies, refund, resolve, Rush hour. Talks through segments 1–3 and 5. |
| Member 3 | Laptop 1 (customer site): keeps it on screen; talks through segment 4 (audience). |
| Members 1 and 2 | Watch the clock: hold up a card at 3:30 and 6:00. Member 1 owns the fallback (see below). |

## Before you start (do this every time)

| When | Check |
|---|---|
| 30 min before | Open the site once. Free Render servers sleep after 15 min; waking takes 30–60 s. |
| 10 min before | **Laptop 1:** open `/store`, full screen (F11 / ⌃⌘F). It joins the live room by itself. |
| 10 min before | **Laptop 2:** open `/admin` (or **Start demo**), enter the Director PIN, press **Reset** to clear old tickets. |
| 10 min before | **Fallback tab** on laptop 2: open `/stage?replay=1` in a second tab and leave it there. It loads once and then needs no network. Do not reload it. |
| 5 min before | Projector: stand at the back of the room. If text is too small, press **B** on laptop 2 (zoom ×1.4). |
| 5 min before | Phone hotspot ready, in case the venue Wi-Fi fails. |

Keys on laptop 2: **Space** pause or resume, **N** one step, **B** bigger text, **1 / 2** switch panes on a narrow screen.

## The script

| Time | Screen | Do | Say (short version) |
|---|---|---|---|
| 0:00–0:20 | Laptop 1 | Nothing yet | "This is Kova, a fictional online store. Riya is about to buy headphones and get charged twice." |
| 0:20–0:50 | Laptop 1 | Laptop 2: press **Play** | The cursor shops by itself: product → cart → UPI PIN → two bank SMS. "Two debits for one order. She complains." |
| 0:50–1:50 | Laptop 2, API | Press **Space** to pause if you need more time | Walk down the trace: "The gateway runs our C program `triage_worker`. It reads the text, makes a `pipe`, `fork`s, and the child `execl`s our shell classifier: Naive Bayes written in `awk` (Part A). The verdict comes back up the pipe: **P1, Billing**. The parent locks the record with `fcntl` and writes 512 bytes with `lseek` and `write`." |
| 1:50–2:20 | Laptop 2, Desk | Click the highlighted reply, then **Send** | "The ticket is top of the queue; the ring is its SLA, 2 minutes for P1. We reply." Laptop 1 shows the reply arrive. |
| 2:20–2:50 | Both | Click **Issue refund ₹2,499** | "The refund takes a record lock, so a second click can never refund twice." Laptop 1: bank SMS + receipt. |
| 2:50–3:15 | Both | Click **Resolve ticket** | Riya rates 5 stars; CSAT updates. "Every step you saw is a real system call on a real server." |
| 3:15–4:00 | Laptop 2, Desk | Click **QR**, hold it up | Member 3: "Scan this and send us a complaint." Audience tickets land in the queue, sorted by priority, and the API screen plays each one. About 5 s later the desk answers by itself and the reply shows on the sender's phone (reply sooner yourself to show the desk). If something rude appears, press **Hide** on that ticket. |
| 4:00–5:00 | Laptop 2 | Click **Rush hour** | "Six complaints in three seconds, each one a fresh C process. The queue re-sorts: the account takeover is P0 and goes first." Point at the live terminal: "that's `event_tail`, our `tail -f` in C." |
| 5:00–6:00 | Laptop 2 | Wait. Do **not** resolve the rush tickets | About 5:00 the P0 ticket passes its 60 s deadline: banner "missed its P0 deadline · Manager notified". "Our `sla_daemon` wakes on `SIGALRM` every second. When a ticket passes its deadline it writes a line into a FIFO and the gateway raises it." About 6:00 (2 minutes after rush hour) the P1 ticket jumps to **P0**. |
| 6:00–6:30 | Slides | Back to the deck | "Part A: shell, awk, pipes. Part B: fork, exec, pipes, signals, FIFOs, record locks. All running live." |

If the P1 → P0 jump hasn't happened by 6:15, don't wait: say "in a few seconds it will escalate" and move on. Only resolving a ticket stops its escalation; replying does not.

## When something goes wrong

| Problem | What to do |
|---|---|
| The site doesn't load ("server not answering") | Wait 30 s: it is waking up. Meanwhile talk through slide 7. |
| Wi-Fi drops, or the site is still down after 60 s | Laptop 2: switch to the **fallback tab** (`/stage?replay=1`), press **Restart**. It plays a recorded real run with all three screens. Say "this is a recording of a real run". The badge says so too. |
| Laptop 1 missed the start (opened after Play) | Laptop 2: **Stop**, **Reset**, then **Play** again. A screen only sees events from the moment it connects. |
| Too many audience tickets | Ignore them; the queue keeps working. The live room holds up to 200 messages. |
| Asked for the PIN again | The PIN is kept per browser tab. Re-enter it; don't open a new tab mid-demo. |

## Rehearsal log

| # | Date | Total time | Fallback tested? | Issues | Fixed? |
|---|---|---|---|---|---|
| Dry run | 2026-12-11 | 0:45 story only | — | Automated: hero story on the live site, presenter steps instant, no errors | — |
| 1 | | | | | |
| 2 | | | | | |

Acceptance (T-704): two runs under 7 minutes, one of them using the Wi-Fi-off fallback. Also record the projector check (T-506): text readable from the back row (8 m).
