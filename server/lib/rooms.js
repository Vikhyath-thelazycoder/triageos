// rooms.js: per-room state that is chat, not engine data (messages, customer name,
// ratings, reasons), plus the SSE fan-out. Every event and read is scoped to one room.
import { randomInt } from 'node:crypto';

export const LIVE = 'live';
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ID_LEN = 10;                                   // 36^10 ≈ 2^51: not guessable
const IDLE_MS = 30 * 60 * 1000;
const HISTORY = 200;                                 // events kept for Last-Event-ID replay
export const MAX_TICKETS = 200;
export const MAX_MESSAGES = 200;
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 500;
const MAX_CLIENTS_PER_ROOM = 30;

export const validRoom = (id) => id === LIVE || (typeof id === 'string' && /^[a-z0-9]{10}$/.test(id));

export function newRoomId() {
  let id = '';
  for (let i = 0; i < ID_LEN; i++) id += ID_CHARS[randomInt(ID_CHARS.length)];
  return id;
}

export class Room {
  constructor(id) {
    this.id = id;
    this.clients = new Set();
    this.seq = 0;
    this.history = [];
    this.runs = new Set();
    this.clear();
    this.touch();
  }

  clear() {
    this.meta = new Map();          // ticket id -> { customer, order_id, reasons, scores, rating, hidden }
    this.messages = new Map();      // ticket id -> [message]
    this.messageCount = 0;
    this.ticketCount = 0;
    this.idem = new Map();          // Idempotency-Key -> { at, promise }
    this.recent = new Map();        // normalised text -> { at, id }
    this.minNum = this.minNum || 0; // tickets below this number were reset away
  }

  touch() { this.lastActive = Date.now(); }

  emit(event, data) {
    const id = ++this.seq;
    const frame = `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    this.history.push({ id, frame });
    if (this.history.length > HISTORY) this.history.shift();
    for (const c of this.clients) c.write(frame);
  }

  subscribe(res, lastEventId) {
    if (this.clients.size >= MAX_CLIENTS_PER_ROOM) return false;
    this.clients.add(res);
    this.touch();
    res.write('retry: 2000\n\n');
    res.write(`event: hello\ndata: ${JSON.stringify({ room: this.id, server_time: Date.now() })}\n\n`);
    if (lastEventId) for (const h of this.history) if (h.id > lastEventId) res.write(h.frame);
    return true;
  }

  // Scenario runs wait for desk actions ("reply", "refund", "resolved") on their ticket.
  signal(kind, ticketId) {
    for (const r of this.runs) r.signal(kind, ticketId);
  }

  addMessage(ticketId, from, text) {
    const list = this.messages.get(ticketId) || [];
    const msg = { ticket_id: ticketId, from, text, at: Date.now() };
    list.push(msg);
    this.messages.set(ticketId, list);
    this.messageCount++;
    this.emit('message', msg);
    return msg;
  }

  // Engine record + chat metadata = the ticket object in API_CONTRACT.md
  view(t) {
    const m = this.meta.get(t.id) || {};
    return {
      ...t,
      reasons: m.reasons || [], scores: m.scores || {},
      customer: m.customer || null, order_id: m.order_id || null,
      rating: m.rating ?? null, hidden: Boolean(m.hidden),
    };
  }
}

export class Rooms {
  constructor() {
    this.map = new Map();
    this.onDrop = () => {};
    this.get(LIVE);
    this.timer = setInterval(() => this.gc(), 60 * 1000);
    this.timer.unref();
  }

  // Rooms are created on first use of a valid id, so a visitor's room survives a server restart.
  get(id) {
    if (!validRoom(id)) return null;
    let r = this.map.get(id);
    if (!r) {
      if (this.map.size >= MAX_ROOMS) return null;
      r = new Room(id);
      this.map.set(id, r);
    }
    r.touch();
    return r;
  }

  create() {
    let id;
    do id = newRoomId(); while (this.map.has(id));
    return this.get(id);
  }

  get watchers() {
    let n = 0;
    for (const r of this.map.values()) n += r.clients.size;
    return n;
  }

  gc() {
    const now = Date.now();
    for (const [id, r] of this.map) {
      if (id !== LIVE && r.clients.size === 0 && now - r.lastActive > IDLE_MS) {
        for (const run of r.runs) run.stop();
        this.map.delete(id);
        this.onDrop(id);
      }
    }
  }

  all() { return this.map.values(); }
}
