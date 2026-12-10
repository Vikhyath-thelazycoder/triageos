// API tests (T-401…T-406): the real gateway as a child process over the real C engine.
// run: node --test server/test/     (needs `make` and shell/model/nb.tsv)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DATA = mkdtempSync(join(tmpdir(), 'tapi-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const PIN = 'test-pin-4821';
let proc;
let ipN = 0;
const freshIp = () => `10.0.${Math.floor(++ipN / 250)}.${ipN % 250}`;   // TRUST_PROXY=1: one IP per test

before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PIN: PIN, TRUST_PROXY: '1', SCENARIO_SCALE: '0.02', PUBLIC_DIR: 'prototype' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch {}
    await sleep(50);
  }
  throw new Error('gateway did not start');
});
after(() => { proc.kill('SIGTERM'); rmSync(DATA, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body, { ip = freshIp(), headers = {}, raw } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'X-Forwarded-For': ip, ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, body: json, headers: res.headers };
}

async function newRoom() { return (await api('POST', '/api/rooms')).body.room; }

// SSE client: collects {event, data}; waitFor(pred) resolves with the first match.
async function stream(room) {
  const ctrl = new AbortController();
  const res = await fetch(`${BASE}/api/rooms/${room}/stream`, { signal: ctrl.signal });
  assert.equal(res.status, 200);
  const events = [];
  const waiters = [];
  (async () => {
    const dec = new TextDecoder();
    let buf = '';
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (!ev) continue;
          const e = { event: ev, data: JSON.parse(data) };
          events.push(e);
          for (const w of [...waiters]) if (w.pred(e)) { waiters.splice(waiters.indexOf(w), 1); w.ok(e); }
        }
      }
    } catch {}
  })();
  return {
    events,
    waitFor(pred, ms = 5000, what = 'event') {
      const hit = events.find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((ok, bad) => {
        const w = { pred, ok };
        waiters.push(w);
        setTimeout(() => bad(new Error(`timed out waiting for ${what}; got ${events.map((e) => e.event).join(',')}`)), ms).unref();
      });
    },
    close() { ctrl.abort(); },
  };
}

const S1 = 'I was charged twice for order KV-20931. ₹4,998 left my account for one pair of headphones. Please refund the extra amount.';
const complain = (room, extra = {}, opts) => api('POST', '/api/complaints', { room, text: S1, customer: 'Riya Sharma', order_id: 'KV-20931', ...extra }, opts);

test('T-401 health reports the SLA daemon; security headers on pages', async () => {
  const r = await api('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.daemon, 'running');
  const page = await fetch(`${BASE}/`);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
});

test('T-402 complaint -> 201 ticket + trace; stream gets trace, ticket.created, auto-reply in order', async () => {
  const room = await newRoom();
  assert.match(room, /^[a-z0-9]{10}$/);
  const s = await stream(room);
  const r = await complain(room, {}, { headers: { 'Idempotency-Key': 'k-1' } });
  assert.equal(r.status, 201);
  const t = r.body.ticket;
  assert.match(t.id, /^TKT-\d+$/);
  assert.deepEqual([t.category, t.severity, t.priority, t.team], ['payment', 'high', 'P1', 'Billing']);
  assert.equal(t.customer, 'Riya Sharma');
  assert.equal(t.order_id, 'KV-20931');
  assert.equal(t.due - t.created, 120);
  assert.ok(t.reasons.length > 0);
  const tr = r.body.trace;
  assert.match(tr.request_id, /^req_/);
  const names = tr.steps.map((x) => x.name);
  for (const n of ['Request received', 'Validate', 'Duplicate check', 'Run engine', 'Spawn classifier', 'Wait for child', 'Naive Bayes', 'Store ticket', 'SLA timer']) assert.ok(names.includes(n), `trace has ${n}`);
  assert.ok(tr.steps.find((x) => x.name === 'Naive Bayes').scores.payment > 0.5);
  assert.deepEqual(tr.steps.map((x) => x.n), tr.steps.map((_, i) => i + 1));
  await s.waitFor((e) => e.event === 'message' && e.data.from === 'system', 3000, 'auto-reply');
  const order = s.events.map((e) => e.event).filter((e) => e !== 'log' && e !== 'hello');
  assert.deepEqual(order.slice(0, 3), ['trace', 'ticket.created', 'message']);
  assert.match(s.events.find((e) => e.event === 'message').data.text, new RegExp(`${t.id}.*P1: Billing will reply within 2 minutes`));
  s.close();

  const again = await complain(room, {}, { headers: { 'Idempotency-Key': 'k-1' } });
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(again.body.ticket.id, t.id);
  const same = await complain(room);
  assert.equal(same.status, 200, 'same customer, same text within 60 s is a duplicate');
  assert.equal(same.body.ticket.id, t.id);
  const other = await complain(room, { customer: 'Arjun Mehta' });
  assert.equal(other.status, 201, 'another customer with the same text gets their own ticket');
});

test('T-402 validation and errors carry code, message, request_id', async () => {
  const room = await newRoom();
  const cases = [
    [await api('POST', '/api/complaints', { room, text: 'short' }), 422],
    [await api('POST', '/api/complaints', { text: S1 }), 422],
    [await api('POST', '/api/complaints', { room: 'BAD!', text: S1 }), 422],
    [await api('POST', '/api/complaints', { room, text: 'x'.repeat(1001) }), 422],
    [await api('POST', '/api/complaints', { room, text: S1, order_id: 'a b;c' }), 422],
    [await api('POST', '/api/complaints', undefined, { raw: '{oops', headers: { 'Content-Type': 'application/json' } }), 400],
    [await api('POST', '/api/complaints', undefined, { raw: 'text=hi', headers: { 'Content-Type': 'text/plain' } }), 415],
    [await api('POST', '/api/complaints', undefined, { raw: JSON.stringify({ room, text: 'a'.repeat(20000) }), headers: { 'Content-Type': 'application/json' } }), 413],
    [await api('GET', '/api/nope'), 404],
    [await api('DELETE', '/api/complaints'), 405],
  ];
  for (const [r, code] of cases) {
    assert.equal(r.status, code, JSON.stringify(r.body));
    assert.ok(r.body.code && r.body.message && /^req_/.test(r.body.request_id), JSON.stringify(r.body));
  }
  const ctl = await api('POST', '/api/complaints', { room, text: 'my parcel\u0000\u0007 is late by\ttwo weeks now' });
  assert.equal(ctl.status, 201);
  assert.equal(ctl.body.ticket.text, 'my parcel is late by two weeks now');
});

test('audience complaint (source: audience) gets a traced desk auto-reply; plain API complaints do not', async () => {
  const room = await newRoom();
  const st = await stream(room);
  const r = await api('POST', '/api/complaints', { room, text: 'My order was supposed to arrive Monday and it is still not delivered.', customer: 'Asha', source: 'audience' });
  assert.equal(r.status, 201);
  const id = r.body.ticket.id;
  await st.waitFor((e) => e.event === 'typing' && e.data.ticket_id === id && e.data.who === 'agent', 5000, 'agent typing');
  const m = await st.waitFor((e) => e.event === 'message' && e.data.ticket_id === id && e.data.from === 'agent', 5000, 'auto reply');
  assert.match(m.data.text, /courier/);
  const tr = await st.waitFor((e) => e.event === 'trace' && e.data.kind === 'reply' && e.data.steps[0].name === 'Auto-reply', 5000, 'reply trace');
  assert.match(tr.data.steps[0].detail, new RegExp(`^POST /api/complaints/${id}/replies`));
  const t = await api('GET', `/api/complaints/${id}?room=${room}`);
  assert.ok(t.body.ticket.first_reply, 'first reply recorded by ticketctl');
  assert.equal(t.body.messages.filter((x) => x.from === 'agent').length, 1);

  const plain = await api('POST', '/api/complaints', { room, text: 'The app feels slow when I open my order history page.' });
  await sleep(400);
  const p = await api('GET', `/api/complaints/${plain.body.ticket.id}?room=${room}`);
  assert.equal(p.body.messages.filter((x) => x.from === 'agent').length, 0);
  st.close();
});

test('T-403 lifecycle: reply, customer reply, refund once, resolve, rate; list sorted', async () => {
  const room = await newRoom();
  const ip = freshIp();
  const t = (await complain(room, {}, { ip })).body.ticket;
  const s = await stream(room);
  await sleep(100);                                                  // auto-reply (16 ms at test scale) goes first

  const rep = await api('POST', `/api/complaints/${t.id}/replies`, { room, text: 'Sorry about that, refunding the extra debit now.' }, { ip });
  assert.equal(rep.status, 201);
  assert.equal(rep.body.from, 'agent');
  await s.waitFor((e) => e.event === 'trace' && e.data.kind === 'reply');
  const after1 = await api('GET', `/api/complaints/${t.id}?room=${room}`);
  assert.ok(after1.body.ticket.first_reply > 0);

  assert.equal((await api('POST', `/api/complaints/${t.id}/customer-replies`, { room, text: 'Okay, please do.' }, { ip })).status, 201);
  assert.equal((await api('POST', `/api/complaints/${t.id}/typing`, { room, who: 'agent' }, { ip })).status, 204);

  const refund = (key) => api('POST', '/api/payments/refund', { room, ticket_id: t.id, order_id: 'KV-20931', amount: 2499, reason: 'duplicate debit' }, { ip, headers: { 'Idempotency-Key': key } });
  const r1 = await refund('rf-1');
  assert.equal(r1.status, 200);
  assert.equal(r1.body.status, 'refunded');
  assert.match(r1.body.reference, /^RF-\d{5}$/);
  const ev = await s.waitFor((e) => e.event === 'refund');
  assert.equal(ev.data.amount, 2499);
  const tr = await s.waitFor((e) => e.event === 'trace' && e.data.kind === 'refund');
  assert.equal(tr.data.steps.length, 7);
  assert.deepEqual((await refund('rf-1')).body, r1.body, 'same key replays the same refund');
  assert.equal((await refund('rf-2')).status, 409, 'second refund refused');

  assert.equal((await api('POST', `/api/complaints/${t.id}/rating`, { room, stars: 5 }, { ip })).status, 409, 'no rating before resolve');
  assert.equal((await api('PATCH', `/api/complaints/${t.id}`, { room, priority: 'P0' }, { ip })).status, 422, 'override needs a reason');
  const pr = await api('PATCH', `/api/complaints/${t.id}`, { room, priority: 'P0', reason: 'customer is distressed' }, { ip });
  assert.equal(pr.body.priority, 'P0');
  const res = await api('PATCH', `/api/complaints/${t.id}`, { room, status: 'resolved' }, { ip });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'resolved');
  assert.equal(res.body.refunded, true);
  const rated = await api('POST', `/api/complaints/${t.id}/rating`, { room, stars: 5 }, { ip });
  assert.equal(rated.body.rating, 5);

  const full = await api('GET', `/api/complaints/${t.id}?room=${room}`);
  assert.deepEqual(full.body.messages.map((m) => m.from), ['system', 'agent', 'customer', 'system', 'system', 'system']);

  await complain(room, { text: 'Would love a gift-wrap option at checkout for festivals.' }, { ip });
  await complain(room, { text: 'Someone changed my password and placed an order I did not make.' }, { ip });
  const list = (await api('GET', `/api/complaints?room=${room}`)).body.tickets;
  assert.deepEqual(list.map((x) => x.priority), ['P0', 'P0', 'P4']);
  assert.equal((await api('GET', `/api/complaints?room=${room}&status=open`)).body.tickets.length, 2);
  s.close();
});

test('T-404/T-406 room isolation: no events, reads or writes across rooms', async () => {
  const a = await newRoom();
  const b = await newRoom();
  const sa = await stream(a);
  const sb = await stream(b);
  const sb2 = await stream(b);
  const t = (await complain(a)).body.ticket;
  await sa.waitFor((e) => e.event === 'ticket.created');
  const tb = (await complain(b, { text: 'My order was supposed to arrive Monday and it is still not delivered.' })).body.ticket;
  await sb.waitFor((e) => e.event === 'ticket.created');
  await sb2.waitFor((e) => e.event === 'ticket.created');
  await sleep(300);
  assert.ok(!sb.events.some((e) => e.data?.id === t.id || e.data?.ticket_id === t.id), 'room b saw nothing of room a');
  assert.ok(!sa.events.some((e) => e.data?.id === tb.id), 'room a saw nothing of room b');
  assert.deepEqual(sb.events.map((e) => e.event), sb2.events.map((e) => e.event), 'two clients, same events, same order');
  assert.equal((await api('GET', `/api/complaints/${t.id}?room=${b}`)).status, 404);
  assert.equal((await api('PATCH', `/api/complaints/${t.id}`, { room: b, status: 'resolved' })).status, 404);
  assert.equal((await api('POST', '/api/payments/refund', { room: b, ticket_id: t.id, amount: 10, reason: 'steal' })).status, 404);
  assert.equal((await api('GET', `/api/complaints/${t.id}?room=${a}`)).body.ticket.status, 'open');
  assert.ok(!(await api('GET', `/api/complaints?room=${b}`)).body.tickets.some((x) => x.id === t.id));
  for (const s of [sa, sb, sb2]) s.close();
});

test('T-406 live room: audience may complain; desk and director need the PIN', async () => {
  const t = (await complain('live', { text: 'My order was supposed to arrive Monday. It is Thursday and still not delivered.' })).body.ticket;
  assert.ok(t);
  const reply = (headers) => api('POST', `/api/complaints/${t.id}/replies`, { room: 'live', text: 'On it' }, { headers });
  assert.equal((await reply({})).status, 403);
  assert.equal((await reply({ 'X-Admin-Pin': 'wrong' })).status, 403);
  assert.equal((await reply({ 'X-Admin-Pin': PIN })).status, 201);
  assert.equal((await api('POST', '/api/scenarios/hero/run', { room: 'live' })).status, 403);
  assert.equal((await api('POST', '/api/rooms/live/reset')).status, 403);
});

test('T-406 wrong PIN guesses are rate limited per IP', async () => {
  const ip = freshIp();
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await api('POST', '/api/rooms/live/reset', undefined, { ip, headers: { 'X-Admin-Pin': `guess${i}` } })).status);
  assert.deepEqual(codes, [403, 403, 403, 403, 403, 429, 429]);
});

test('SECURITY per-IP complaint limit: 10 per minute', async () => {
  const room = await newRoom();
  const ip = freshIp();
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await complain(room, { text: `${S1} (attempt ${i})` }, { ip })).status);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(201));
  assert.equal(codes[10], 429);
  // behind Cloudflare (Render) the key is CF-Connecting-IP, even when X-Forwarded-For changes per hop
  const cf = freshIp();
  const viaCf = [];
  for (let i = 0; i < 11; i++) viaCf.push((await complain(room, { text: `${S1} (cf ${i})`, customer: 'Cf' }, { headers: { 'CF-Connecting-IP': cf } })).status);
  assert.deepEqual(viaCf.slice(0, 10), Array(10).fill(201));
  assert.equal(viaCf[10], 429);
});

test('T-404 SLA breach: sla_daemon SIGALRM -> FIFO -> ticket.escalated on the stream', async () => {
  const room = await newRoom();
  const s = await stream(room);
  const sla = join(DATA, 'sla.tsv');
  writeFileSync(sla, 'P0 2\nP1 2\nP2 2\nP3 2\nP4 2\n');           // read by triage_worker for this ticket only
  let t;
  try { t = (await complain(room, { text: 'I ordered the blue case but received a black one instead.' })).body.ticket; }
  finally { unlinkSync(sla); }
  const e = await s.waitFor((x) => x.event === 'ticket.escalated' && x.data.id === t.id, 5000, 'escalation');
  assert.deepEqual(e.data, { id: t.id, from: t.priority, to: `P${Math.max(0, Number(t.priority[1]) - 1)}`, signal: 'SIGALRM' });
  const u = await s.waitFor((x) => x.event === 'ticket.updated' && x.data.id === t.id);
  assert.equal(u.data.escalated, true);
  await s.waitFor((x) => x.event === 'trace' && x.data.kind === 'escalation');
  s.close();
});

test('T-404 live terminal: event_tail lines for this room arrive as log events', async () => {
  const room = await newRoom();
  const s = await stream(room);
  await sleep(300);                                                  // event_tail starts with the first viewer
  const t = (await complain(room, { text: 'Would love a gift-wrap option at checkout please.' })).body.ticket;
  const e = await s.waitFor((x) => x.event === 'log' && x.data.line.includes('ticket.created'), 4000, 'log line');
  assert.equal(e.data.line.split('\t')[1], room);
  assert.equal(e.data.line.split('\t')[3], String(t.num));
  s.close();
});

test('T-405 hero scenario runs end to end with the desk acting at each wait', async () => {
  const room = await newRoom();
  const s = await stream(room);
  const run = await api('POST', '/api/scenarios/hero/run', { room, speed: 3 });
  assert.equal(run.status, 201);
  const id = run.body.run_id;
  const waitStep = (target) => s.waitFor((e) => e.event === 'scenario.step' && e.data.action === 'wait' && e.data.target === target, 8000, `wait ${target}`);
  await waitStep('reply');
  const submit = s.events.find((e) => e.event === 'scenario.step' && e.data.action === 'submit');
  const tid = submit.data.ticket_id;
  assert.match(tid, /^TKT-/);
  const created = s.events.find((e) => e.event === 'ticket.created').data;
  assert.equal(created.priority, 'P1');
  assert.equal(created.customer, 'Riya Sharma');
  await api('POST', `/api/complaints/${tid}/replies`, { room, text: 'Sorry about that. Refunding the extra one now.' });
  await waitStep('refund');
  assert.ok(s.events.some((e) => e.event === 'message' && e.data.from === 'customer' && /lot of money/.test(e.data.text)));
  await api('POST', '/api/payments/refund', { room, ticket_id: tid, amount: 2499, reason: 'duplicate debit' });
  await waitStep('resolved');
  await api('PATCH', `/api/complaints/${tid}`, { room, status: 'resolved' });
  await s.waitFor((e) => e.event === 'scenario.step' && e.data.action === 'done', 8000, 'done');
  const t = (await api('GET', `/api/complaints/${tid}?room=${room}`)).body.ticket;
  assert.equal(t.rating, 5);
  assert.equal(t.refunded, true);
  assert.equal((await api('GET', `/api/runs/${id}`)).body.state, 'done');
  const moods = s.events.filter((e) => e.data.action === 'mood').map((e) => e.data.target);
  assert.deepEqual(moods, ['happy', 'excited', 'angry', 'waiting', 'hopeful', 'relieved', 'delighted']);
  s.close();
});

test('T-405 run control: pause, step, resume speed, stop', async () => {
  const room = await newRoom();
  const run = (await api('POST', '/api/scenarios/feedback/run', { room, speed: 0.5 })).body;
  const ctl = (body) => api('POST', `/api/runs/${run.run_id}/control`, body);
  const p = await ctl({ action: 'pause' });
  assert.equal(p.body.state, 'paused');
  const at = p.body.step;
  await sleep(200);
  assert.equal((await api('GET', `/api/runs/${run.run_id}`)).body.step, at, 'paused run does not move');
  const st = await ctl({ action: 'step' });
  await sleep(50);
  assert.equal((await api('GET', `/api/runs/${run.run_id}`)).body.step, at + 1);
  assert.equal(st.body.state, 'paused');
  assert.equal((await ctl({ action: 'resume', speed: 9 })).body.speed, 3, 'speed clamped to 3x');
  assert.equal((await ctl({ action: 'stop' })).body.state, 'stopped');
  assert.equal((await ctl({ action: 'dance' })).status, 422);
  assert.equal((await api('POST', '/api/scenarios/nope/run', { room })).status, 404);
});

test('T-405 rush hour: 6 complaints, queue sorted P0 -> P4; reset empties the room', async () => {
  const room = await newRoom();
  const s = await stream(room);
  const run = await api('POST', '/api/rush-hour', { room, n: 6 });
  assert.equal(run.status, 201);
  await s.waitFor((e) => e.event === 'scenario.step' && e.data.run_id === run.body.run_id && e.data.action === 'done', 8000, 'rush done');
  const list = (await api('GET', `/api/complaints?room=${room}`)).body.tickets;
  assert.deepEqual(list.map((t) => t.priority), ['P0', 'P1', 'P2', 'P2', 'P3', 'P4']);
  assert.equal((await api('POST', '/api/rush-hour', { room, n: 50 })).status, 422);

  assert.equal((await api('POST', `/api/rooms/${room}/reset`)).status, 204);
  await s.waitFor((e) => e.event === 'room.reset');
  assert.equal((await api('GET', `/api/complaints?room=${room}`)).body.tickets.length, 0);
  assert.equal((await complain(room)).status, 201, 'room works after reset (dedupe cleared)');
  assert.equal((await api('GET', `/api/complaints?room=${room}`)).body.tickets.length, 1);
  s.close();
});

test('SSE reconnect with Last-Event-ID replays missed events', async () => {
  const room = await newRoom();
  const s = await stream(room);
  await complain(room);
  const first = await s.waitFor((e) => e.event === 'ticket.created');
  s.close();
  await complain(room, { text: 'Would love a gift-wrap option at checkout for Diwali.' });
  const res = await fetch(`${BASE}/api/rooms/${room}/stream`, { headers: { 'Last-Event-ID': '1' } });
  const reader = res.body.getReader();
  let text = '';
  const until = Date.now() + 2000;
  while (Date.now() < until && (text.match(/event: ticket.created/g) || []).length < 2) text += new TextDecoder().decode((await reader.read()).value);
  reader.cancel();
  assert.equal((text.match(/event: ticket.created/g) || []).length, 2, 'both tickets replayed');
  assert.ok(first);
});
