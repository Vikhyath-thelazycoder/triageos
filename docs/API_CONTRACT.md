# API Contract — TriageOS gateway

Base: `https://<service>.onrender.com/api`. JSON in and out. Every error: `{ "code", "message", "request_id" }`.
`room` is in the path or body; omitted means the caller's private room.

## Endpoints

| Method | Path | Who | Body / query | Result |
|---|---|---|---|---|
| GET | `/health` | anyone | — | `{ ok, uptime, daemon: "running", version }` |
| POST | `/rooms` | anyone | — | `{ room }` (new private room) |
| POST | `/complaints` | customer / live / scenario | `{ room, text, order_id?, customer? }` + header `Idempotency-Key` | `201 { ticket, trace }` · `200 { duplicate: true, ticket }` · `422` invalid · `429` rate limited |
| GET | `/complaints?room=&status=&priority=` | desk | — | `{ tickets: [...] }` sorted by priority then due |
| GET | `/complaints/:id?room=` | customer / desk | — | `{ ticket, messages }` |
| POST | `/complaints/:id/replies` | desk | `{ room, text }` | message; sets `first_reply` once |
| POST | `/complaints/:id/customer-replies` | customer / scenario | `{ room, text }` | message |
| PATCH | `/complaints/:id` | desk | `{ room, status?: "resolved", priority?, reason? }` | ticket (override needs `reason`) |
| POST | `/payments/refund` | desk | `{ room, ticket_id, order_id, amount, reason }` + `Idempotency-Key` | `{ status: "refunded", reference, eta }`; refused if already refunded. Simulated bank call; ticket record gets `refunded=1` under an `fcntl` write lock |
| POST | `/complaints/:id/rating` | customer | `{ room, stars: 1..5 }` | ticket |
| POST | `/scenarios/:name/run` | director | `{ room, speed }` | `{ run_id }` |
| POST | `/runs/:id/control` | director | `{ action: pause|resume|step|stop, speed? }` | run state |
| POST | `/rooms/:room/reset` | director | — | `204` |
| POST | `/rush-hour` | director | `{ room, n }` | `{ run_id }` |
| GET | `/rooms/:room/stream` | all screens | SSE | event stream below |

Director endpoints in the `live` room need header `X-Admin-Pin`. In private rooms the visitor is director of their own room.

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

## Trace object (returned and streamed)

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
| `scenario.step` | scenario engine moves the ghost customer | `{ run_id, step, action, target, text? }` |
| `trace` | complaint processed | trace object |
| `ticket.created` / `ticket.updated` | create / reply / resolve / rate | ticket |
| `message` | any reply | `{ ticket_id, from: agent|customer|system, text, at }` |
| `refund` | refund issued | `{ ticket_id, amount, reference }` (customer screen shows a receipt + bank SMS) |
| `typing` | agent or customer typing | `{ ticket_id, who }` |
| `ticket.escalated` | from `sla_daemon` via FIFO | `{ id, from, to, signal: "SIGALRM" }` |
| `log` | `event_tail` line | `{ line }` |
| `room.reset` | reset | `{}` |

Heartbeat comment every 15 s so Render's proxy keeps the stream open.
