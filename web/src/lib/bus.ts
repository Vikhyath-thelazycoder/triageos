// One event bus per page. Sources: the room's SSE stream, or a recorded replay
// (docs/ARCHITECTURE.md §6) played through exactly the same handlers.
import type { EventName, Events } from './types';

type Handler<K extends EventName> = (data: Events[K]) => void;
const handlers = new Map<EventName, Set<Handler<any>>>();

export function on<K extends EventName>(name: K, fn: Handler<K>) {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name)!.add(fn);
  return () => handlers.get(name)!.delete(fn);
}

export function emit<K extends EventName>(name: K, data: Events[K]) {
  for (const fn of handlers.get(name) || []) {
    try { fn(data); } catch (e) { console.error(`handler for ${name}`, e); }
  }
}

const SERVER_EVENTS: EventName[] = ['hello', 'trace', 'ticket.created', 'ticket.updated', 'ticket.escalated', 'message',
  'refund', 'typing', 'scenario.step', 'log', 'room.reset'];

let source: EventSource | null = null;

/** EventSource reconnects by itself and sends Last-Event-ID, so missed events are replayed. */
export function connect(room: string) {
  source?.close();
  source = new EventSource(`/api/rooms/${encodeURIComponent(room)}/stream`);
  source.onopen = () => emit('conn', { state: 'live' });
  source.onerror = () => emit('conn', { state: 'reconnecting' });
  for (const name of SERVER_EVENTS) {
    source.addEventListener(name, (e) => {
      try { emit(name, JSON.parse((e as MessageEvent).data)); } catch { /* malformed frame: skip */ }
    });
  }
}

// ---- offline replay: [{ t: ms since start, event, data }] ----
export interface Recorded { t: number; event: EventName; data: unknown }
export interface Recording { recorded_at: string; room: string; events: Recorded[] }

export class Replay {
  private i = 0;
  private clock = 0;
  private last = 0;
  private raf = 0;
  speed = 1;
  paused = false;
  constructor(private rec: Recording, private onDone: () => void = () => {}) {}

  start() {
    emit('conn', { state: 'replay' });
    this.last = performance.now();
    const tick = (t: number) => {
      const dt = t - this.last;
      this.last = t;
      if (!this.paused) this.clock += dt * this.speed;
      while (this.i < this.rec.events.length && this.rec.events[this.i].t <= this.clock) {
        const e = this.rec.events[this.i++];
        emit(e.event, e.data as never);
      }
      if (this.i < this.rec.events.length) this.raf = requestAnimationFrame(tick);
      else this.onDone();
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() { cancelAnimationFrame(this.raf); }
  get progress() { return this.rec.events.length ? this.i / this.rec.events.length : 1; }
}
