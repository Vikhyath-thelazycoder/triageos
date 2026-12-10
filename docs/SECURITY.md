# Security — TriageOS

The site is public and runs shell and C programs on the server, so these controls are required, not optional.

| Threat | Control |
|---|---|
| Shell injection through complaint text | Text goes to `triage_worker` on **stdin** via `execFile` (no shell). The worker `execl`s `/bin/sh triage.sh` with a fixed path and no user arguments. `triage.sh` never uses `eval` and quotes every variable. |
| Huge or binary input | Gateway rejects > 1000 chars or < 10; strips control characters; worker reads at most 1000 bytes. |
| Flooding / cost | Per-IP limit: 10 complaints/min, 3 rush-hours/min; max 200 tickets and 200 messages per room; at most 3 `event_tail` processes. |
| Taking over the presentation | `live` room director actions need `X-Admin-Pin` (env `ADMIN_PIN`, never committed). Audience can only create complaints there. |
| Cross-room snooping | Every read and SSE stream is filtered by room id; room ids are random (8 chars, 47 bits). |
| Offensive audience text on projector | Simple word filter masks profanity on Stage; Director can hide a ticket. |
| Process leaks | `execFile` timeout 3 s, kills the worker; daemon restarted by the gateway if it exits. Container runs as a non-root user. |
| Secrets | Only `ADMIN_PIN` exists; set in the Render dashboard. No personal data is stored; all customers are fictional. |
| Headers | `Content-Security-Policy` (self + fonts), `X-Content-Type-Options`, `Referrer-Policy`. |
