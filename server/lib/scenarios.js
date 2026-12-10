// scenarios.js: the ghost-customer timelines (PRD §5–6) and the engine that plays them.
// The server owns the timeline, so every screen in the room sees the same story; the
// customer's actions that touch the API (submit, reply, rate) are real API calls.
//
// Step actions sent as `scenario.step` (the frontend animates them):
//   navigate {target: route}       hover|click {target: element key}
//   type {target: field, text, duration}   notify {target: "sms"|"app", text}
//   mood {target: happy|excited|angry|waiting|hopeful|relieved|delighted}
//   submit {text}                  -> POST complaint (ticket in the step's result)
//   customer-reply {text}          -> customer message on the run's ticket
//   wait {target: reply|refund|resolved}   paused until the desk does that
//   rate {target: stars}           -> rating on the run's ticket
//   rush {text}                    -> one rush-hour complaint
//   done
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './engine.js';

const SCALE = Number(process.env.SCENARIO_SCALE) || 1;   // tests run the timeline faster
const TYPE_MS = 45;                                      // per character at 1x

export const TEXTS = readFileSync(join(ROOT, 'shell', 'data', 'scenarios.txt'), 'utf8')
  .split('\n').map((l) => l.trim()).filter(Boolean);

const s = (action, target, ms = 900, extra = {}) => ({ action, target, ms, ...extra });
const type = (target, text) => ({ action: 'type', target, text, ms: 400 + text.length * TYPE_MS, duration: text.length * TYPE_MS });

function shortStory({ text, order, customer, reply, stars, opener }) {
  return {
    customer, order_id: order,
    steps: [
      s('navigate', '/store', 1200), s('mood', 'happy', 300), ...opener,
      s('click', 'nav:orders'), s('click', `order:${order}`), s('click', 'get-help'),
      type('complaint', text), { action: 'submit', text, ms: 600 },
      s('mood', 'waiting', 300), s('wait', 'reply', 0),
      s('mood', 'hopeful', 300), type('reply', reply), { action: 'customer-reply', text: reply, ms: 600 },
      s('wait', 'resolved', 0), { action: 'rate', target: stars, ms: 900 },
      s('mood', 'delighted', 300), s('done', null, 0),
    ],
  };
}

export const SCENARIOS = {
  hero: {
    title: 'S1 · Double charge (hero)', customer: 'Riya Sharma', order_id: 'KV-20931',
    steps: [
      s('navigate', '/store', 1200), s('mood', 'happy', 300),
      s('hover', 'product:aero-anc'), s('hover', 'product:pulse-watch'),
      s('click', 'product:aero-anc'), s('click', 'add-to-cart:aero-anc'), s('mood', 'excited', 300),
      s('click', 'checkout'), s('click', 'pay-upi'), type('upi-pin', '••••'), s('click', 'pay-confirm', 1500),
      s('notify', 'sms', 1200, { text: '₹2,499 debited from A/c XX4821 to Kova via UPI' }),
      s('notify', 'sms', 1500, { text: '₹2,499 debited from A/c XX4821 to Kova via UPI' }),
      s('mood', 'angry', 600),
      s('click', 'nav:orders'), s('click', 'order:KV-20931'), s('click', 'get-help'),
      type('complaint', TEXTS[0]), { action: 'submit', text: TEXTS[0], ms: 600 },
      s('mood', 'waiting', 300), s('wait', 'reply', 0),
      s('mood', 'hopeful', 300),
      type('reply', 'Okay, please do. That is a lot of money for me.'),
      { action: 'customer-reply', text: 'Okay, please do. That is a lot of money for me.', ms: 600 },
      s('wait', 'refund', 0), s('mood', 'relieved', 300),
      type('reply', 'Got the refund SMS! Thank you so much, that was really quick.'),
      { action: 'customer-reply', text: 'Got the refund SMS! Thank you so much, that was really quick.', ms: 600 },
      s('wait', 'resolved', 0), { action: 'rate', target: 5, ms: 900 },
      s('mood', 'delighted', 300), s('done', null, 0),
    ],
  },
  hacked: { title: 'S2 · Account hacked', ...shortStory({ text: TEXTS[1], order: 'KV-20977', customer: 'Arjun Mehta', stars: 5,
    opener: [s('notify', 'app', 1200, { text: 'New login from Chrome on Windows · Pune' }), s('mood', 'angry', 400)],
    reply: 'Thank you. I did not make that order, please cancel it.' }) },
  'late-delivery': { title: 'S3 · Late delivery', ...shortStory({ text: TEXTS[2], order: 'KV-20412', customer: 'Kavya Iyer', stars: 4,
    opener: [s('click', 'nav:orders'), s('hover', 'tracking:KV-20412', 1500)],
    reply: 'Okay, Saturday works. Please make sure it comes.' }) },
  'wrong-item': { title: 'S4 · Wrong item', ...shortStory({ text: TEXTS[3], order: 'KV-20588', customer: 'Rahul Nair', stars: 4,
    opener: [s('notify', 'app', 1000, { text: 'Your order KV-20588 was delivered' })],
    reply: 'Great, I will keep the box ready for pickup.' }) },
  'refund-pending': { title: 'S5 · Refund pending', ...shortStory({ text: TEXTS[4], order: 'KV-19950', customer: 'Sneha Rao', stars: 4,
    opener: [s('click', 'nav:orders'), s('hover', 'refund-status:KV-19950', 1500)],
    reply: 'Thanks, I can see the reference now.' }) },
  feedback: { title: 'S6 · Feedback', ...shortStory({ text: TEXTS[5], order: 'KV-20701', customer: 'Dev Patel', stars: 5,
    opener: [s('hover', 'checkout', 1200)],
    reply: 'Nice, looking forward to it!' }) },
};

export const scenarioList = () => Object.entries(SCENARIOS)
  .map(([name, sc]) => ({ name, title: sc.title, customer: sc.customer, order_id: sc.order_id,
    text: sc.steps.find((x) => x.action === 'submit')?.text, steps: sc.steps.length }));

// Rush hour: n complaints in random order within 3 s (PRD §6).
export function rushSteps(n) {
  const texts = Array.from({ length: n }, (_, i) => TEXTS[i % TEXTS.length]);
  for (let i = texts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [texts[i], texts[j]] = [texts[j], texts[i]];
  }
  const gap = Math.floor(3000 / Math.max(n, 1));
  return [...texts.map((text, i) => ({ action: 'rush', text, customer: `Rush ${i + 1}`, ms: gap })), s('done', null, 0)];
}

// One playing timeline. `api` performs the real calls: submit, customerReply, rate.
export class Run {
  constructor({ room, name, steps, customer, order_id, speed, api }) {
    this.id = `run_${randomBytes(4).toString('hex')}`;
    this.room = room;
    this.name = name;
    this.steps = steps;
    this.customer = customer;
    this.order_id = order_id;
    this.api = api;
    this.speed = clampSpeed(speed);
    this.i = 0;
    this.state = 'running';
    this.waiting = null;
    this.ticketId = null;
    this.done = new Set();        // desk actions already seen: reply, refund, resolved
    this.timer = null;
    room.runs.add(this);
  }

  get info() {
    return { run_id: this.id, name: this.name, state: this.state, step: this.i, of: this.steps.length,
      speed: this.speed, waiting_for: this.waiting, ticket_id: this.ticketId };
  }

  start() { this.schedule(0); return this; }

  schedule(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.next(), (ms * SCALE) / this.speed);
    this.timer.unref?.();
  }

  async next() {
    if (this.state === 'stopped' || this.state === 'done' || this.busy) return;
    const step = this.steps[this.i];
    if (!step) return this.finish();
    if (step.action === 'wait' && !this.done.has(step.target)) {
      this.waiting = step.target;       // resumes from signal()
      if (this.state === 'running') this.state = 'waiting';
      this.emit(step);
      return;
    }
    this.busy = true;
    this.i++;
    this.waiting = null;
    if (this.state === 'waiting') this.state = 'running';
    let result;
    try {
      if (step.action === 'submit') {
        const r = await this.api.submit(this.room, { text: step.text, customer: this.customer, order_id: this.order_id }, this);
        this.ticketId = r?.ticket?.id || null;
        result = { ticket_id: this.ticketId };
      } else if (step.action === 'rush') {
        const r = await this.api.submit(this.room, { text: step.text, customer: step.customer }, this);
        result = { ticket_id: r?.ticket?.id || null };
      } else if (step.action === 'customer-reply' && this.ticketId) {
        await this.api.customerReply(this.room, this.ticketId, step.text);
      } else if (step.action === 'rate' && this.ticketId) {
        await this.api.rate(this.room, this.ticketId, step.target);
      }
    } catch (e) {
      result = { error: e.message };
    }
    this.busy = false;
    if (step.action !== 'wait') this.emit(step, result);
    if (step.action === 'done' || this.i >= this.steps.length) return this.finish();
    if (this.state === 'running') this.schedule(step.ms);
  }

  emit(step, result) {
    const { action, target = null, text, duration } = step;
    this.room.emit('scenario.step', {
      run_id: this.id, name: this.name, step: this.i, of: this.steps.length, state: this.state, speed: this.speed,
      action, target, ...(text !== undefined && { text }), ...(duration && { duration: Math.round((duration * SCALE) / this.speed) }),
      ...(result && result),
    });
  }

  // The desk did something; continue if this run was waiting for it.
  signal(kind, ticketId) {
    if (!this.ticketId || ticketId !== this.ticketId) return;
    this.done.add(kind);
    if (this.waiting === kind && this.state === 'waiting') this.schedule(400);
  }

  control(action, speed) {
    if (speed !== undefined) this.speed = clampSpeed(speed);
    if (this.state === 'done' || this.state === 'stopped') return this.info;
    if (action === 'pause') { clearTimeout(this.timer); this.state = 'paused'; }
    else if (action === 'resume') { this.state = this.waiting ? 'waiting' : 'running'; this.schedule(0); }
    else if (action === 'step') { this.state = 'paused'; clearTimeout(this.timer); this.next(); }
    else if (action === 'stop') this.stop();
    return this.info;
  }

  stop() {
    clearTimeout(this.timer);
    this.state = 'stopped';
    this.room.runs.delete(this);
  }

  finish() {
    clearTimeout(this.timer);
    this.state = 'done';
    this.room.runs.delete(this);
  }
}

function clampSpeed(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(3, Math.max(0.5, n)) : 1;
}
