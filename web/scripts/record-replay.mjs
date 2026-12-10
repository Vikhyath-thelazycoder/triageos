// Records web/public/replay/hero.json (T-507): the hero scenario run against the real
// gateway and C engine, with this script acting as the presenter at the desk.
// Every event is the real SSE frame the Stage would have received, stamped with
// milliseconds since the recording started. /stage?replay=1 plays it with no server.
// run: make -C csrc && node web/scripts/record-replay.mjs
//  or: REPLAY_URL=https://<deployed-site> node web/scripts/record-replay.mjs   (record from the live server)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OUT = join(ROOT, 'web/public/replay/hero.json');
const DATA = mkdtempSync(join(tmpdir(), 'trec-'));
const PORT = 21000 + Math.floor(Math.random() * 9000);
const REMOTE = process.env.REPLAY_URL?.replace(/\/+$/, '');
const BASE = REMOTE || `http://127.0.0.1:${PORT}`;
const KEEP = ['hello', 'trace', 'ticket.created', 'ticket.updated', 'ticket.escalated', 'message', 'refund', 'typing', 'scenario.step', 'log'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const gw = REMOTE ? null : spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PIN: '' },
});
const cleanup = () => { gw?.kill('SIGTERM'); rmSync(DATA, { recursive: true, force: true }); };

async function call(method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

try {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {}
    await sleep(50);
  }
  const { room } = await call('POST', '/api/rooms', {});

  // ---- read the SSE stream ourselves
  const events = [];
  let start = 0;
  let ticket = null;
  let finished = false;
  const waits = [];
  const ac = new AbortController();
  const res = await fetch(`${BASE}/api/rooms/${room}/stream`, { signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  (async () => {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, k);
          buf = buf.slice(k + 2);
          let name = 'message';
          let data = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) name = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          }
          if (!data || !KEEP.includes(name)) continue;
          const d = JSON.parse(data);
          if (!start) start = Date.now();
          events.push({ t: Date.now() - start, event: name, data: d });
          if (name === 'ticket.created' && !ticket) ticket = d;
          if (name === 'scenario.step') {
            if (d.action === 'wait') waits.push(d.target);
            if (d.action === 'done' || d.state === 'done') finished = true;
          }
        }
      }
    } catch { /* aborted */ }
  })();
  await sleep(300);

  await call('POST', '/api/scenarios/hero/run', { room, speed: 1 });

  // ---- the presenter: answer each wait the way a person at the desk would
  const reply = async (text) => {
    await call('POST', `/api/complaints/${ticket.id}/typing`, { room, who: 'agent' });
    await sleep(1600);
    await call('POST', `/api/complaints/${ticket.id}/replies`, { room, text });
  };
  const handled = new Set();
  const deadline = Date.now() + 180000;
  while (!finished && Date.now() < deadline) {
    await sleep(100);
    const w = waits.find((x) => !handled.has(x));
    if (!w || !ticket) continue;
    handled.add(w);
    await sleep(1800);                                     // presenter reads the thread
    if (w === 'reply') await reply('Sorry about that. I can see two debits for one order. I am refunding the extra one now.');
    if (w === 'refund') await call('POST', '/api/payments/refund', { room, ticket_id: ticket.id, amount: 2499, order_id: ticket.order_id || 'KV-20931', reason: 'duplicate debit' }, { 'Idempotency-Key': `rec-${Date.now()}` });
    if (w === 'resolved') {
      await reply('Anything else I can help with?');
      await sleep(1500);
      await call('PATCH', `/api/complaints/${ticket.id}`, { room, status: 'resolved' });
    }
  }
  if (!finished) throw new Error(`hero did not finish; waits seen: ${waits.join(',') || 'none'}`);
  await sleep(2500);                                       // let the last traces and rating land
  ac.abort();

  const rec = { recorded_at: new Date().toISOString(), room, events };
  writeFileSync(OUT, JSON.stringify(rec) + '\n');
  const counts = {};
  for (const e of events) counts[e.event] = (counts[e.event] || 0) + 1;
  console.log(`wrote ${OUT}: ${events.length} events over ${(events.at(-1).t / 1000).toFixed(1)} s`, counts);
} finally {
  cleanup();
}
