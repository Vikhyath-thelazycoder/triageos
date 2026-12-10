// app.js: REST + SSE over the engine (API_CONTRACT.md). No framework: node:http only.
import { randomBytes, randomInt, timingSafeEqual, createHash } from 'node:crypto';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import * as engine from './engine.js';
import { LIVE, MAX_MESSAGES, MAX_TICKETS, Rooms, validRoom } from './rooms.js';
import { Run, SCENARIOS, rushSteps, scenarioList } from './scenarios.js';

const VERSION = process.env.npm_package_version || '0.5.0';
const SCALE = Number(process.env.SCENARIO_SCALE) || 1;
const TRUST_PROXY = process.env.TRUST_PROXY === '1';      // Render: set 1 (see clientIp)
const LIMITS = {
  complaint: Number(process.env.RATE_COMPLAINTS) || 10,   // per IP per minute (SECURITY.md)
  rush: Number(process.env.RATE_RUSH) || 3,
  write: Number(process.env.RATE_WRITES) || 120,
  pin: 5,                                                 // wrong PIN attempts
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
// The Vite build ships no inline scripts and self-hosts fonts and libraries: scripts come
// only from this origin. Styles keep 'unsafe-inline' for style="" attributes set by
// GSAP and the screens (no script can be injected through it).
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
  + "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const PAGES = new Set(['/', '/admin', '/stage', '/store', '/pipeline', '/desk', '/live']);   // the app's routes (web/src/main.ts)

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new HttpError(status, code, message); };

export function createApp({ publicDir = join(engine.ROOT, 'public'), daemon = true } = {}) {
  const PUBLIC = resolve(publicDir);
  const rooms = new Rooms();
  const runs = new Map();
  const sla = new engine.Daemon();
  const tail = new engine.Tail();
  const hits = new Map();                                   // rate limiter: "bucket ip" -> [times]
  const sseByIp = new Map();

  rooms.onDrop = (id) => { engine.resolveAll(id).catch(() => {}); };

  // ---------------------------------------------------------------- engine events
  sla.on('escalate', async ({ room: rid, id, from, to }) => {
    const room = rooms.map.get(rid);
    if (!room) return;
    const t = await engine.getTicket(rid, id).catch(() => null);
    if (!t || t.num < room.minNum) return;
    room.emit('ticket.escalated', { id, from, to, signal: 'SIGALRM' });
    room.emit('trace', {
      request_id: `sla_${randomBytes(3).toString('hex')}`, kind: 'escalation', total_us: 0, steps: [
        { n: 1, name: 'SLA tick', where: 'sla_daemon.c', call: 'setitimer(ITIMER_REAL, 1 s) -> SIGALRM', detail: `${id} passed its due time` },
        { n: 2, name: 'Bump priority', where: 'ticket_store.c', call: 'fcntl(F_SETLKW) + write(512)', detail: `${from} -> ${to}, escalated = 1` },
        { n: 3, name: 'Notify gateway', where: 'sla_daemon.c', call: 'write(sla.fifo)', detail: `ESCALATE ${rid} ${id} ${from} ${to}` },
        { n: 4, name: 'Manager notified', where: 'gateway', detail: 'SSE ticket.escalated' },
      ] });
    room.emit('ticket.updated', room.view(t));
  });
  tail.on('line', ({ room: rid, line }) => {
    if (rid === '-') { for (const r of rooms.all()) if (r.clients.size) r.emit('log', { line }); return; }
    const room = rooms.map.get(rid);
    if (room && room.clients.size) room.emit('log', { line });
  });
  const tailCheck = () => (rooms.watchers ? tail.start() : tail.stop());

  // ---------------------------------------------------------------- helpers
  const reqId = () => `req_${randomBytes(3).toString('hex')}`;

  // Behind Render the chain is Cloudflare -> Render edge -> container. Measured on the live
  // service: X-Forwarded-For = "<client>, <Cloudflare>, <Render internal>", and the last entry
  // changes per request, so it cannot key a rate limit. Cloudflare sets CF-Connecting-IP to the
  // real client and refuses requests that try to supply it, so that header comes first.
  function clientIp(req) {
    if (TRUST_PROXY) {
      const cf = String(req.headers['cf-connecting-ip'] || '').trim();
      if (cf) return cf;
      const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (xff.length) return xff[xff.length - 1];
    }
    return req.socket.remoteAddress || '?';
  }

  function limit(bucket, ip) {
    const key = `${bucket} ${ip}`;
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
    if (list.length >= LIMITS[bucket]) { hits.set(key, list); fail(429, 'rate_limited', `Too many requests (${bucket}); try again in a minute`); }
    list.push(now);
    hits.set(key, list);
  }
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k); }, 60_000).unref();

  function pinOk(req, ip) {
    const pin = process.env.ADMIN_PIN;
    const given = String(req.headers['x-admin-pin'] || '');
    if (!pin || !given) return false;
    const a = createHash('sha256').update(pin).digest();
    const b = createHash('sha256').update(given).digest();
    if (timingSafeEqual(a, b)) return true;
    limit('pin', ip);                                         // wrong guesses are rate limited
    return false;
  }

  // In `live`, only creating complaints and reading are open; everything else is the presenter's.
  function director(req, room, ip) {
    if (room.id !== LIVE) return;
    if (!pinOk(req, ip)) fail(403, 'forbidden', process.env.ADMIN_PIN ? 'Director PIN required (X-Admin-Pin)' : 'Director controls are disabled: ADMIN_PIN is not set');
  }

  function roomOf(id) {
    if (id === undefined || id === null || id === '') fail(422, 'invalid', 'room is required');
    if (!validRoom(id)) fail(422, 'invalid', 'room must be "live" or 10 characters a-z 0-9');
    return rooms.get(id) || fail(503, 'busy', 'Too many rooms; try again later');
  }

  const cleanText = (v) => String(v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim();
  function text(v, min, max, name = 'text') {
    if (typeof v !== 'string') fail(422, 'invalid', `${name} must be a string`);
    const t = cleanText(v);
    if ([...t].length < min || [...t].length > max) fail(422, 'invalid', `${name} must be ${min}–${max} characters`);
    return t;
  }

  async function ticketIn(room, id) {
    if (!/^TKT-\d{1,9}$/.test(String(id))) fail(404, 'not_found', 'No such ticket');
    const t = await engine.getTicket(room.id, id);
    if (!t || t.num < room.minNum) fail(404, 'not_found', `No ticket ${id} in this room`);
    return t;
  }

  const step = (name, where, extra = {}) => ({ name, where, ...extra });
  // "sh /app/shell/triage.sh" -> "sh shell/triage.sh": the screen shows the program, not the install path
  const hidePaths = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'string' ? v.split(`${engine.ROOT}/`).join('') : v]));
  function trace(kind, rid, t0, steps) {
    return { request_id: rid, kind, total_us: Number((process.hrtime.bigint() - t0) / 1000n),
      steps: steps.map((s, i) => ({ n: i + 1, ...s })) };
  }

  const minutes = (sec) => (sec < 90 ? '1 minute' : `${Math.round(sec / 60)} minutes`);

  // Audience complaints (from /live) get a desk reply by themselves, unless a person answers first.
  const AUTO_REPLY = {
    payment: 'Sorry about that. I can see the extra debit and our billing team is checking it now. You will get an SMS as soon as the refund is issued.',
    security: 'I have locked your account to keep it safe. Please reset your password from the link we just sent; nothing ships until you confirm.',
    refund: 'Sorry for the wait. I can see your return and have asked the warehouse to release the refund today.',
    delivery: 'Sorry for the delay. I have chased the courier: your parcel is out for delivery and should reach you by tomorrow.',
    product: 'Sorry about that! A pickup for the wrong item is booked and the right one ships today.',
    feedback: 'Thank you! I have shared this with our product team.',
  };
  const AUTO_TYPING_MS = 2500;
  const AUTO_REPLY_MS = 5000;
  function scheduleAutoReply(room, ticket) {
    const live = () => rooms.map.has(room.id) && room.meta.has(ticket.id)
      && !(room.messages.get(ticket.id) || []).some((m) => m.from === 'agent');
    setTimeout(() => { if (live()) room.emit('typing', { ticket_id: ticket.id, who: 'agent' }); }, AUTO_TYPING_MS * SCALE).unref();
    setTimeout(async () => {
      if (!live()) return;
      const txt = AUTO_REPLY[ticket.category] || 'Thanks for writing to us. Someone from our team is looking into it now.';
      try { await agentReply(room, ticket.id, txt, { auto: true }); } catch { /* resolved or reset meanwhile */ }
    }, AUTO_REPLY_MS * SCALE).unref();
  }

  // ---------------------------------------------------------------- complaints
  async function createComplaint(room, body, { ip, key, via = 'api', rid = reqId(), bytes, auto = false } = {}) {
    bytes ??= Buffer.byteLength(JSON.stringify({ room: room.id, ...body }));   // scenario steps never crossed HTTP
    const t0 = process.hrtime.bigint();
    const txt = text(body.text, 10, 1000);
    const customer = body.customer == null || body.customer === '' ? 'Guest' : text(body.customer, 1, 40, 'customer');
    let order = null;
    if (body.order_id != null && body.order_id !== '') {
      if (typeof body.order_id !== 'string' || !/^[A-Za-z0-9-]{1,20}$/.test(body.order_id)) fail(422, 'invalid', 'order_id must be 1–20 letters, digits or -');
      order = body.order_id.toUpperCase();
    }
    if (key !== undefined && (typeof key !== 'string' || !/^[\w.:-]{1,64}$/.test(key))) fail(422, 'invalid', 'Idempotency-Key must be 1–64 of A-Z a-z 0-9 _ . : -');

    // duplicate: same Idempotency-Key, or the same customer sending the same text in this room
    // within 60 s (two audience members tapping the same problem are two tickets)
    const norm = `${customer.toLowerCase()}|${txt.toLowerCase().replace(/\s+/g, ' ')}`;
    const now = Date.now();
    for (const [k, v] of room.idem) if (now - v.at > 10 * 60_000) room.idem.delete(k);
    for (const [k, v] of room.recent) if (now - v.at > 60_000) room.recent.delete(k);
    if (key && room.idem.has(key)) {
      const prev = await room.idem.get(key).promise.catch(() => null);
      if (prev) return { status: 200, body: { duplicate: true, ticket: prev.ticket } };
    }
    if (via !== 'rush' && room.recent.has(norm)) {
      const t = await engine.getTicket(room.id, room.recent.get(norm).id);
      if (t) return { status: 200, body: { duplicate: true, ticket: room.view(t) } };
    }
    if (room.ticketCount >= MAX_TICKETS) fail(429, 'room_full', `This room has ${MAX_TICKETS} tickets; reset it to continue`);
    if (via === 'api') limit('complaint', ip);

    const work = (async () => {
      const r = await engine.triage(room.id, txt);
      const out = r.result;
      if (r.timedOut) fail(504, 'engine_timeout', 'Classifier took longer than 3 s');
      if (!out || !out.ok) fail(r.code === 1 ? 422 : 502, r.code === 1 ? 'invalid' : 'engine_error', out?.error || `triage_worker exit ${r.code}`);
      room.ticketCount++;
      const id = out.ticket.id;
      room.meta.set(id, { customer, order_id: order, reasons: out.reasons, scores: out.scores, rating: null });
      room.recent.set(norm, { at: Date.now(), id });
      const ticket = room.view(out.ticket);
      const sec = ticket.due - ticket.created;
      const tr = trace('complaint', rid, t0, [
        step('Request received', 'gateway', { detail: `POST /api/complaints ${bytes} B` }),
        step('Validate', 'gateway', { detail: `${[...txt].length} chars, room ${room.id}, control characters stripped` }),
        step('Duplicate check', 'gateway', { detail: key ? `Idempotency-Key ${key} is new; no same text in 60 s` : 'no same text in 60 s' }),
        step('Run engine', 'gateway', { call: `execFile("bin/triage_worker", ["${room.id}"]) + stdin`, ret: r.pid, us: r.us, detail: 'no shell; text on stdin only' }),
        ...out.trace.steps.map(({ n, ...s }) => ({ ...hidePaths(s), ...(s.name === 'Naive Bayes' && { scores: out.scores }) })),
        step('Auto-reply', 'gateway', { detail: `"We've got your complaint (${id})…" to ${customer}` }),
        step('SLA timer', 'sla_daemon.c', { call: 'setitimer + SIGALRM, every 1 s', detail: `${ticket.priority}: due in ${sec} s` }),
      ]);
      room.emit('trace', tr);
      room.emit('ticket.created', ticket);
      setTimeout(() => {
        if (!rooms.map.has(room.id) || !room.meta.has(id)) return;
        if ((room.messages.get(id) || []).some((m) => m.from === 'agent')) return;   // a human already answered
        room.addMessage(id, 'system', `We've got your complaint (${id}). Priority ${ticket.priority}: ${ticket.team} will reply within ${minutes(sec)}.`);
      }, 800 * SCALE).unref();
      if (auto) scheduleAutoReply(room, ticket);
      return { ticket, trace: tr };
    })();
    if (key) room.idem.set(key, { at: Date.now(), promise: work });
    try {
      return { status: 201, body: await work };
    } catch (e) {
      if (key) room.idem.delete(key);
      throw e;
    }
  }

  async function customerReply(room, id, txt) {
    await ticketIn(room, id);
    if (room.messageCount >= MAX_MESSAGES) fail(429, 'room_full', 'Message limit reached for this room');
    room.emit('typing', { ticket_id: id, who: 'customer' });
    return room.addMessage(id, 'customer', txt);
  }

  async function rate(room, id, stars) {
    const t = await ticketIn(room, id);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(422, 'invalid', 'stars must be 1–5');
    if (!t.resolved) fail(409, 'not_resolved', 'Rate a ticket after it is resolved');
    const m = room.meta.get(id) || {};
    m.rating = stars;
    room.meta.set(id, m);
    const v = room.view(t);
    room.emit('ticket.updated', v);
    return v;
  }

  // API used by scenario runs: same code paths as HTTP, no rate limit (the director started it)
  const runApi = {
    submit: (room, body, run) => createComplaint(room, body, { via: run.name === 'rush-hour' ? 'rush' : 'scenario' }).then((r) => r.body),
    customerReply,
    rate,
  };

  function startRun(room, name, steps, meta, speed) {
    for (const [id, r] of runs) if (r.state === 'done' || r.state === 'stopped') runs.delete(id);
    const run = new Run({ room, name, steps, speed, api: runApi, ...meta });
    runs.set(run.id, run);
    return run.start();
  }

  // ---------------------------------------------------------------- routes
  const routes = [];
  const route = (method, pattern, fn) => routes.push({ method, re: new RegExp(`^${pattern}$`), fn });

  route('GET', '/api/health', () => ({ body: { ok: true, uptime: Math.round(process.uptime()), daemon: sla.status, version: VERSION } }));

  route('POST', '/api/rooms', ({ ip }) => {
    limit('write', ip);
    const r = rooms.create() || fail(503, 'busy', 'Too many rooms');
    return { status: 201, body: { room: r.id } };
  });

  route('GET', '/api/scenarios', () => ({ body: { scenarios: scenarioList() } }));

  route('POST', '/api/complaints', async ({ body, req, ip, rid, bytes }) => {
    const room = roomOf(body.room);
    const key = req.headers['idempotency-key'];
    return createComplaint(room, body, { ip, key, rid, bytes, auto: body.source === 'audience' });
  });

  const PRIO = (p) => Number(String(p).slice(1));
  route('GET', '/api/complaints', async ({ query }) => {
    const room = roomOf(query.get('room'));
    const status = query.get('status');
    const prio = query.get('priority');
    let list = (await engine.listTickets(room.id)).filter((t) => t.num >= room.minNum).map((t) => room.view(t));
    if (status) list = list.filter((t) => t.status === status);
    if (prio) list = list.filter((t) => t.priority === prio);
    list.sort((a, b) => PRIO(a.priority) - PRIO(b.priority) || a.due - b.due);
    return { body: { tickets: list } };
  });

  route('GET', '/api/complaints/(TKT-\\d+)', async ({ params, query }) => {
    const room = roomOf(query.get('room'));
    const t = await ticketIn(room, params[0]);
    return { body: { ticket: room.view(t), messages: room.messages.get(t.id) || [] } };
  });

  async function agentReply(room, id, txt, { rid = reqId(), bytes = 0, auto = false } = {}) {
    const t0 = process.hrtime.bigint();
    const t = await ticketIn(room, id);
    if (auto && t.resolved) fail(409, 'resolved', 'Ticket already resolved');
    if (room.messageCount >= MAX_MESSAGES) fail(429, 'room_full', 'Message limit reached for this room');
    const u = await engine.update(room.id, id, 'reply');
    const msg = room.addMessage(id, 'agent', txt);
    const v = room.view(u.ticket);
    room.emit('trace', trace('reply', rid, t0, [
      auto ? step('Auto-reply', 'gateway', { detail: `POST /api/complaints/${id}/replies · audience ticket, no reply from the desk in ${AUTO_REPLY_MS / 1000} s` })
        : step('Request received', 'gateway', { detail: `POST /api/complaints/${id}/replies ${bytes} B` }),
      step('Validate', 'gateway', { detail: `${[...txt].length} chars` }),
      step('Record first reply', 'ticketctl.c', { call: 'fcntl(F_SETLKW) + lseek + write(512)', us: u.us, detail: u.changed ? 'first_reply set' : 'first reply already recorded' }),
      step('Deliver to customer', 'gateway', { detail: `SSE message to ${room.clients.size} screen(s)` }),
      step('Delivered', 'customer', { detail: `Delivered to ${room.meta.get(id)?.customer || 'customer'} ✓` }),
    ]));
    room.emit('ticket.updated', v);
    room.signal('reply', id);
    return msg;
  }

  route('POST', '/api/complaints/(TKT-\\d+)/replies', async ({ params, body, req, ip, rid, bytes }) => {
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    const txt = text(body.text, 1, 1000);
    return { status: 201, body: await agentReply(room, params[0], txt, { rid, bytes }) };
  });

  route('POST', '/api/complaints/(TKT-\\d+)/customer-replies', async ({ params, body, req, ip }) => {
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    return { status: 201, body: await customerReply(room, params[0], text(body.text, 1, 1000)) };
  });

  route('POST', '/api/complaints/(TKT-\\d+)/typing', async ({ params, body, req, ip }) => {
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    if (body.who !== 'agent' && body.who !== 'customer') fail(422, 'invalid', 'who must be agent or customer');
    room.emit('typing', { ticket_id: params[0], who: body.who });
    return { status: 204 };
  });

  route('PATCH', '/api/complaints/(TKT-\\d+)', async ({ params, body, req, ip, rid, bytes }) => {
    const t0 = process.hrtime.bigint();
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    const id = params[0];
    let t = await ticketIn(room, id);
    if (body.status === undefined && body.priority === undefined && body.hidden === undefined) fail(422, 'invalid', 'Nothing to change: status, priority or hidden');
    if (body.status !== undefined && body.status !== 'resolved') fail(422, 'invalid', 'status can only be "resolved"');
    if (body.hidden !== undefined && typeof body.hidden !== 'boolean') fail(422, 'invalid', 'hidden must be true or false');
    let reason;
    if (body.priority !== undefined) {
      if (!/^P[0-4]$/.test(body.priority)) fail(422, 'invalid', 'priority must be P0–P4');
      reason = text(body.reason ?? '', 3, 200, 'reason');
    }
    if (body.hidden !== undefined) room.meta.set(id, { ...room.meta.get(id), hidden: body.hidden });
    if (body.priority !== undefined && body.priority !== t.priority) {
      const u = await engine.update(room.id, id, 'priority', [body.priority]);
      room.addMessage(id, 'system', `Priority changed ${t.priority} → ${body.priority}: ${reason}`);
      t = u.ticket;
    }
    if (body.status === 'resolved') {
      const u = await engine.update(room.id, id, 'resolve');
      t = u.ticket;
      if (u.changed) {
        room.addMessage(id, 'system', `Your complaint ${id} has been resolved. How did we do?`);
        room.emit('trace', trace('resolve', rid, t0, [
          step('Request received', 'gateway', { detail: `PATCH /api/complaints/${id} ${bytes} B` }),
          step('Resolve', 'ticketctl.c', { call: 'fcntl(F_SETLKW) + lseek + write(512)', us: u.us, detail: 'resolved = now; sla_daemon skips it from the next tick' }),
          step('Log', 'ticket_store.c', { call: 'write(events.log, O_APPEND)', detail: 'ticket.resolve' }),
          step('Deliver to customer', 'gateway', { detail: 'SSE ticket.updated + message' }),
        ]));
      }
    }
    const v = room.view(t);
    room.emit('ticket.updated', v);
    if (t.resolved) room.signal('resolved', id);
    return { body: v };
  });

  route('POST', '/api/complaints/(TKT-\\d+)/rating', async ({ params, body, req, ip }) => {
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    return { body: await rate(room, params[0], body.stars) };
  });

  route('POST', '/api/payments/refund', async ({ body, req, ip, rid, bytes }) => {
    const t0 = process.hrtime.bigint();
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    const key = req.headers['idempotency-key'];
    if (key !== undefined && !/^[\w.:-]{1,64}$/.test(String(key))) fail(422, 'invalid', 'bad Idempotency-Key');
    const amount = body.amount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 1 || amount > 100000) fail(422, 'invalid', 'amount must be ₹1–₹1,00,000');
    const reason = text(body.reason ?? '', 3, 200, 'reason');
    const id = String(body.ticket_id || '');
    if (key && room.idem.has(`refund:${key}`)) return { body: room.idem.get(`refund:${key}`).result };
    const t = await ticketIn(room, id);
    const meta = room.meta.get(id) || {};
    const order = body.order_id ? String(body.order_id).toUpperCase() : meta.order_id;
    if (meta.order_id && order !== meta.order_id) fail(422, 'invalid', `order_id does not match ${id}`);
    if (t.refunded) fail(409, 'already_refunded', `${id} was already refunded`);
    const u = await engine.update(room.id, id, 'refund');      // fcntl write lock: two clicks, one refund
    if (!u.changed) fail(409, 'already_refunded', `${id} was already refunded`);
    await new Promise((r) => setTimeout(r, 250 * SCALE));       // simulated bank round trip
    const reference = `RF-${randomInt(10000, 99999)}`;
    const result = { status: 'refunded', ticket_id: id, amount, reference, eta: 'Instant to UPI; up to 2 hours' };
    if (key) room.idem.set(`refund:${key}`, { at: Date.now(), result });
    const inr = `₹${amount.toLocaleString('en-IN')}`;
    room.emit('trace', trace('refund', rid, t0, [
      step('Request received', 'gateway', { detail: `POST /api/payments/refund ${bytes} B` }),
      step('Validate', 'gateway', { detail: `${inr} for ${id}${order ? ` (${order})` : ''}; reason: ${reason}` }),
      step('Verify duplicate debit', 'gateway', { detail: `${t.category} ticket, not refunded before (simulated statement)` }),
      step('Refund lock', 'ticketctl.c', { call: 'fcntl(F_SETLKW) + lseek + write(512)', us: u.us, detail: 'refunded = 1; a second click finds it set' }),
      step('Bank refund call', 'bank (simulated)', { detail: `POST /refunds ${inr} -> 200` }),
      step('Save reference', 'gateway', { detail: reference }),
      step('Deliver to customer', 'gateway', { detail: 'receipt + bank SMS' }),
    ]));
    room.emit('refund', { ticket_id: id, amount, reference });
    room.addMessage(id, 'system', `Refund of ${inr} initiated. Reference ${reference}.`);
    room.emit('ticket.updated', room.view(u.ticket));
    room.signal('refund', id);
    return { body: result };
  });

  route('POST', '/api/scenarios/([a-z-]+)/run', async ({ params, body, req, ip }) => {
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('write', ip);
    const sc = SCENARIOS[params[0]] || fail(404, 'not_found', `No scenario ${params[0]}`);
    for (const r of [...room.runs]) r.stop();                    // one story per room at a time
    const run = startRun(room, params[0], sc.steps, { customer: sc.customer, order_id: sc.order_id }, body.speed);
    return { status: 201, body: run.info };
  });

  route('POST', '/api/rush-hour', async ({ body, req, ip }) => {
    const room = roomOf(body.room);
    director(req, room, ip);
    limit('rush', ip);
    const n = body.n ?? 6;
    if (!Number.isInteger(n) || n < 1 || n > 12) fail(422, 'invalid', 'n must be 1–12');
    if (room.ticketCount + n > MAX_TICKETS) fail(429, 'room_full', 'Not enough room for a rush hour; reset first');
    const run = startRun(room, 'rush-hour', rushSteps(n), {}, body.speed);
    return { status: 201, body: run.info };
  });

  route('POST', '/api/runs/(run_[0-9a-f]+)/control', async ({ params, body, req, ip }) => {
    const run = runs.get(params[0]) || fail(404, 'not_found', 'No such run');
    director(req, run.room, ip);
    if (!['pause', 'resume', 'step', 'stop'].includes(body.action) && body.speed === undefined) fail(422, 'invalid', 'action must be pause, resume, step or stop');
    return { body: run.control(body.action, body.speed) };
  });

  route('GET', '/api/runs/(run_[0-9a-f]+)', async ({ params }) => {
    const run = runs.get(params[0]) || fail(404, 'not_found', 'No such run');
    return { body: run.info };
  });

  route('POST', '/api/rooms/([a-z0-9]+)/reset', async ({ params, req, ip }) => {
    const room = roomOf(params[0]);
    director(req, room, ip);
    limit('write', ip);
    for (const r of [...room.runs]) r.stop();
    await engine.resolveAll(room.id);
    const all = await engine.listTickets(room.id);
    room.minNum = all.reduce((m, t) => Math.max(m, t.num + 1), room.minNum);
    room.clear();
    room.emit('room.reset', {});
    return { status: 204 };
  });

  route('GET', '/api/rooms/([a-z0-9]+)/stream', async ({ params, req, res, ip }) => {
    const room = roomOf(params[0]);
    const open = sseByIp.get(ip) || 0;
    if (open >= 10) fail(429, 'rate_limited', 'Too many open streams from this address');
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const last = Number(req.headers['last-event-id']) || 0;
    if (!room.subscribe(res, last)) { res.end(); return { stream: true }; }
    sseByIp.set(ip, open + 1);
    tailCheck();
    req.on('close', () => {
      room.clients.delete(res);
      const n = (sseByIp.get(ip) || 1) - 1;
      if (n > 0) sseByIp.set(ip, n); else sseByIp.delete(ip);
      tailCheck();
    });
    return { stream: true };
  });

  const heartbeat = setInterval(() => { for (const r of rooms.all()) for (const c of r.clients) c.write(': hb\n\n'); }, 15_000);
  heartbeat.unref();

  // ---------------------------------------------------------------- http plumbing
  function send(res, status, body, type = 'application/json', extra = {}) {
    if (res.headersSent) return res.end();
    res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    if (status === 204) return res.end();
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }

  function readBody(req) {
    return new Promise((ok, bad) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > 1024 * 1024) return req.destroy();             // stop draining a flood
        if (size > 16 * 1024) return bad(new HttpError(413, 'too_large', 'Body over 16 KB'));
        chunks.push(c);
      });
      req.on('end', () => ok(Buffer.concat(chunks)));
      req.on('error', bad);
    });
  }

  async function serveStatic(pathname, res) {
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { return send(res, 400, { code: 'bad_path', message: 'Malformed URL' }); }
    const rel = normalize(decoded.replace(/^[/\\]+/, ''));
    const file = resolve(PUBLIC, rel === '.' ? 'index.html' : rel);
    if (!file.startsWith(PUBLIC + sep)) return send(res, 403, { code: 'forbidden', message: 'Path outside public dir' });
    // Vite puts a content hash in every /assets/ name, so those never change
    const h = { 'Content-Security-Policy': CSP, 'Cache-Control': rel.startsWith(`assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' };
    try {
      return send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream', h);
    } catch {
      // single-page app: its routes get index.html; anything else (a stale asset) is a real 404
      if (!PAGES.has(pathname.replace(/\/+$/, '') || '/')) return send(res, 404, { code: 'not_found', message: 'No such file' });
      try { return send(res, 200, await readFile(join(PUBLIC, 'index.html')), TYPES['.html'], h); }
      catch { return send(res, 404, { code: 'not_found', message: 'No such file' }); }
    }
  }

  const server = http.createServer(async (req, res) => {
    const rid = reqId();
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, { code: 'bad_path', message: 'Malformed URL', request_id: rid }); }
    const { pathname } = url;
    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { code: 'method_not_allowed', message: 'GET only' });
      return serveStatic(pathname, res);
    }
    const ip = clientIp(req);
    try {
      let match;
      let methodSeen = false;
      for (const r of routes) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        methodSeen = true;
        if (r.method === req.method) { match = { r, params: m.slice(1) }; break; }
      }
      if (!match) fail(methodSeen ? 405 : 404, methodSeen ? 'method_not_allowed' : 'not_found', `No route ${req.method} ${pathname}`);
      let body = {};
      let bytes = 0;
      if (req.method === 'POST' || req.method === 'PATCH') {
        const raw = await readBody(req);
        bytes = raw.length;
        if (raw.length) {
          if (!String(req.headers['content-type'] || '').includes('application/json')) fail(415, 'unsupported', 'Send Content-Type: application/json');
          try { body = JSON.parse(raw.toString('utf8')); } catch { fail(400, 'bad_json', 'Body is not valid JSON'); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'bad_json', 'Body must be a JSON object');
        }
      }
      const out = await match.r.fn({ req, res, ip, rid, bytes, body, params: match.params, query: url.searchParams });
      if (out.stream) return;
      send(res, out.status || 200, out.body);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { code: e.code, message: e.message, request_id: rid }, 'application/json', e.status === 413 ? { Connection: 'close' } : {});
      console.error(`${rid} ${req.method} ${pathname}:`, e);
      send(res, 500, { code: 'internal', message: 'Internal error', request_id: rid });
    }
  });

  function start() { if (daemon) sla.start(); }
  function stop() {
    sla.stop();
    tail.stop();
    for (const r of runs.values()) r.stop();
    for (const r of rooms.all()) for (const c of r.clients) c.end();
  }

  return { server, start, stop, rooms, daemon: sla };
}
