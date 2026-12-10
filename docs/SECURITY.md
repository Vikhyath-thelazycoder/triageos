# Security — TriageOS

The site is public and runs shell and C programs on the server, so these controls are required, not optional.

| Threat | Control |
|---|---|
| Shell injection through complaint text | Text goes to `triage_worker` on **stdin** via `execFile` (no shell). The worker `execl`s `/bin/sh triage.sh` with a fixed path and no user arguments. `triage.sh` never uses `eval` and quotes every variable. |
| Huge or binary input | Gateway rejects > 1000 chars or < 10; strips control characters; worker reads at most 1000 bytes. |
| Flooding / cost | Per-IP limit: 10 complaints/min, 3 rush-hours/min; max 200 tickets and 200 messages per room; at most 3 `event_tail` processes. |
| Taking over the presentation | In `live`, desk and director actions need `X-Admin-Pin` (env `ADMIN_PIN`, never committed; compared with `timingSafeEqual`; 5 wrong guesses/min per IP). Audience can only create complaints and read there. |
| Spoofed client IP | Rate limits key on the socket address. Behind Render set `TRUST_PROXY=1`: the key is `CF-Connecting-IP`, which Cloudflare (in front of every `*.onrender.com` service) sets to the real client and refuses from clients. Measured on the live service: `X-Forwarded-For` is `client, Cloudflare, Render-internal`, and the last entry changes per request, so it is only a fallback. Do not set `TRUST_PROXY` behind a proxy that passes `CF-Connecting-IP` through from clients. |
| Cross-room snooping | Every read and SSE stream is filtered by room id; room ids are random (10 chars a-z 0-9, ≈ 51 bits); `ticketctl -r room` re-checks the room under the record lock, so the C engine enforces it too. |
| Offensive audience text on projector | A word filter (`clean()` in `web/src/lib/util.ts`, English and Hindi/Kannada transliterations) masks abuse on the Desk and API screens; the engine still classifies the original text. The Director's **Hide** button (`PATCH … {hidden}`, PIN in `live`) replaces a ticket's words on every screen. |
| Process leaks | `execFile` timeout 3 s (SIGKILL); at most 4 engine processes at once; the worker kills a hung classifier's process group after 10 s; daemon restarted by the gateway if it exits; one `event_tail`, only while someone watches. Container runs as a non-root user (uid 1000) under `tini`. |
| Secrets | Only `ADMIN_PIN` exists; set in the Render dashboard. No personal data is stored; all customers are fictional. |
| Headers | `Content-Security-Policy`: `script-src 'self'` (the Vite build has no inline script; fonts, GSAP and Three.js are bundled, nothing loads from a CDN), `style-src 'self' 'unsafe-inline'` (style attributes only), `font-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`. Plus `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`. All text from users is HTML-escaped (`esc()`) before rendering. |
