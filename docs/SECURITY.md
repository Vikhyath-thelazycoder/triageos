# Security — TriageOS

The site is public and runs shell and C programs on the server, so these controls are required, not optional.

| Threat | Control |
|---|---|
| Shell injection through complaint text | Text goes to `triage_worker` on **stdin** via `execFile` (no shell). The worker `execl`s `/bin/sh triage.sh` with a fixed path and no user arguments. `triage.sh` never uses `eval` and quotes every variable. |
| Huge or binary input | Gateway rejects > 1000 chars or < 10; strips control characters; worker reads at most 1000 bytes. |
| Flooding / cost | Per-IP limit: 10 complaints/min, 3 rush-hours/min; max 200 tickets and 200 messages per room; at most 3 `event_tail` processes. |
| Taking over the presentation | In `live`, desk and director actions need `X-Admin-Pin` (env `ADMIN_PIN`, never committed; compared with `timingSafeEqual`; 5 wrong guesses/min per IP). Audience can only create complaints and read there. |
| Spoofed client IP | Rate limits key on the socket address; behind Render set `TRUST_PROXY=1` and the **last** `X-Forwarded-For` entry (added by Render's proxy) is used. |
| Cross-room snooping | Every read and SSE stream is filtered by room id; room ids are random (10 chars a-z 0-9, ≈ 51 bits); `ticketctl -r room` re-checks the room under the record lock, so the C engine enforces it too. |
| Offensive audience text on projector | Simple word filter masks profanity on Stage; Director can hide a ticket. |
| Process leaks | `execFile` timeout 3 s (SIGKILL); at most 4 engine processes at once; the worker kills a hung classifier's process group after 10 s; daemon restarted by the gateway if it exits; one `event_tail`, only while someone watches. Container runs as a non-root user (uid 1000) under `tini`. |
| Secrets | Only `ADMIN_PIN` exists; set in the Render dashboard. No personal data is stored; all customers are fictional. |
| Headers | `Content-Security-Policy` (self + fonts), `X-Content-Type-Options`, `Referrer-Policy`. |
