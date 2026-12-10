# API Contract — TriageOS gateway

Base: `https://<service>.onrender.com/api`. JSON in and out (`Content-Type: application/json`, body ≤ 16 KB). Every error: `{ "code", "message", "request_id" }`.
`room` is required: in the path, the body (writes) or `?room=` (reads). A room is `live` or 10 characters `a-z 0-9`; a valid id is created on first use, so a visitor's room survives a server restart.

As built (P4): plain `node:http`, no framework, no npm dependencies. Code: `server/lib/` (`app.js` routes, `engine.js` C/shell bridge, `rooms.js` rooms + SSE, `scenarios.js` timelines). Tests: `node --test server/test/api.test.js`.

## Endpoints

| Method | Path | Who | Body / query | Result |
|---|---|---|---|---|
| GET | `/health` | anyone | — | `{ ok, uptime, daemon: "running", version }` |
| POST | `/rooms` | anyone | — | `{ room }` (new private room) |
| POST | `/complaints` | customer / live / scenario | `{ room, text, order_id?, customer?, source? }` + header `Idempotency-Key`. `source: "audience"` (the `/live` form): the gateway posts a category reply 5 s later through the reply path (trace step 1 `Auto-reply`) unless an agent has answered | `201 { ticket, trace }` · `200 { duplicate: true, ticket }` · `422` invalid · `429` rate limited |
| GET | `/complaints?room=&status=&priority=` | desk | — | `{ tickets: [...] }` sorted by priority then due |
| GET | `/complaints/:id?room=` | customer / desk | — | `{ ticket, messages }` |
| POST | `/complaints/:id/replies` | desk | `{ room, text }` | message; sets `first_reply` once |
| POST | `/complaints/:id/customer-replies` | customer / scenario | `{ room, text }` | message |
| POST | `/complaints/:id/typing` | desk / customer | `{ room, who: "agent"|"customer" }` | `204`, SSE `typing` |
| PATCH | `/complaints/:id` | desk | `{ room, status?: "resolved", priority?, reason?, hidden? }` | ticket (override needs `reason`; `hidden` lets the director hide a ticket from Stage) |
| POST | `/payments/refund` | desk | `{ room, ticket_id, order_id, amount, reason }` + `Idempotency-Key` | `{ status: "refunded", reference, eta }`; refused if already refunded. Simulated bank call; ticket record gets `refunded=1` under an `fcntl` write lock |
| POST | `/complaints/:id/rating` | customer | `{ room, stars: 1..5 }` | ticket; `409 not_resolved` before resolve |
| GET | `/scenarios` | anyone | — | `{ scenarios: [{ name, title, customer, steps }] }`: `hero`, `hacked`, `late-delivery`, `wrong-item`, `refund-pending`, `feedback` |
| POST | `/scenarios/:name/run` | director | `{ room, speed }` | `201` run state (stops any other run in the room) |
| GET | `/runs/:id` | anyone | — | run state `{ run_id, name, state, step, of, speed, waiting_for, ticket_id }` |
| POST | `/runs/:id/control` | director | `{ action: pause|resume|step|stop, speed? }` | run state; speed clamped to 0.5–3 |
| POST | `/rooms/:room/reset` | director | — | `204` |
| POST | `/rush-hour` | director | `{ room, n: 1..12 }` | `201` run state |
| GET | `/rooms/:room/stream` | all screens | SSE | event stream below |

In the `live` room only `POST /complaints` and reads are open to everyone; every desk, customer-reply, rating, director and reset call needs header `X-Admin-Pin` (5 wrong guesses per minute per IP, then `429`). Without `ADMIN_PIN` set, those calls are refused. In private rooms the visitor is director of their own room.

Status codes: `201` created · `200` ok/duplicate · `204` no body · `400 bad_json` · `403 forbidden` · `404 not_found` · `405` · `409 already_refunded | not_resolved` · `413 too_large` · `415 unsupported` · `422 invalid` · `429 rate_limited | room_full` · `502 engine_error` · `504 engine_timeout`.
Duplicates: the same `Idempotency-Key` (10 min) or the same customer sending the same text in the same room within 60 s, returns `200 { duplicate: true, ticket }`.

## Ticket object

```json
{
  "id": "TKT-1042", "room": "live",
  "category": "payment", "severity": "high", "priority": "P1", "team": "billing",
  "confidence": 0.94, "reasons": ["charged twice", "refund", "amount ≥ ₹2,000"],
  "status": "open", "escalated": false,
  "created": 1765370000, "due": 1765370120, "first_reply": null, "resolved": null,
  "text": "I was charged twice…", "customer": "Riya Sharma", "order_id": "KV-20931", "rating": null
}
```

Also returned: `num` (record number in `tickets.dat`), `refunded`, `scores` (class distribution), `hidden`. `customer`, `order_id`, `reasons`, `scores`, `rating`, `hidden` live in gateway memory per room; the rest comes from the C record via `ticketctl -j`.

## Trace object (returned and streamed)

`kind` is `complaint` (≈16 steps: 3 gateway, the worker's 11, auto-reply, SLA timer), `reply`, `refund` (7 steps), `resolve` or `escalation`. Steps carry `where`, and when real: `call`, `ret`, `pid`, `us`.

```json
{ "request_id": "req_7f2c", "total_us": 8421, "steps": [
  { "n": 1, "name": "Request received", "where": "gateway", "detail": "POST /api/complaints 312 B" },
  { "n": 4, "name": "Spawn classifier", "where": "triage_worker.c", "call": "fork()", "ret": 48213, "us": 612 },
  { "n": 5, "name": "Naive Bayes", "where": "triage.sh", "scores": { "payment": 0.94, "refund": 0.04, "delivery": 0.01 } },
  { "n": 9, "name": "Store ticket", "where": "ticket_store.c", "call": "fcntl(F_SETLKW) + lseek(531968) + write(512)", "ret": 512, "us": 88 }
]}
```

## SSE events (`event:` name → `data:` JSON)

| Event | When | Data |
|---|---|---|
| `hello` | on connect | `{ room, server_time }` |
| `scenario.step` | scenario engine moves the ghost customer | `{ run_id, name, step, of, state, action, target, text?, duration?, ticket_id? }`; actions: `navigate hover click type notify mood submit customer-reply wait rate rush done` (see `server/lib/scenarios.js`) |
| `trace` | complaint processed | trace object |
| `ticket.created` / `ticket.updated` | create / reply / resolve / rate | ticket |
| `message` | any reply | `{ ticket_id, from: agent|customer|system, text, at }` |
| `refund` | refund issued | `{ ticket_id, amount, reference }` (customer screen shows a receipt + bank SMS) |
| `typing` | agent or customer typing | `{ ticket_id, who }` |
| `ticket.escalated` | from `sla_daemon` via FIFO | `{ id, from, to, signal: "SIGALRM" }` |
| `log` | `event_tail` line for this room (or `-`, the daemon) | `{ line }` |
| `room.reset` | reset | `{}` |

Heartbeat comment every 15 s so Render's proxy keeps the stream open. Every event has an `id:`; a reconnect with `Last-Event-ID` replays up to the last 200 events of the room. At most 30 streams per room and 10 per IP.
