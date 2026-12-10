// engine.js: the gateway's only door into the C engine (Part B) and shell (Part A).
// Every call is execFile/spawn of a fixed binary with fixed arguments: no shell, and
// complaint text travels on stdin only (D-006).
import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const BIN = join(ROOT, 'bin');
export const DATA_DIR = resolve(process.env.DATA_DIR || '/tmp/triage');
const ENV = { ...process.env, DATA_DIR, TRIAGE_SH: join(ROOT, 'shell', 'triage.sh') };
const MAX_PARALLEL = Number(process.env.ENGINE_PARALLEL) || 4;   // free-tier CPU guard
const TIMEOUT_MS = 3000;

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o750 });

// ---- run one engine program; at most MAX_PARALLEL at a time ----
let running = 0;
const queue = [];
function slot() {
  if (running < MAX_PARALLEL) { running++; return Promise.resolve(); }
  return new Promise((res) => queue.push(res));
}
function release() {
  const next = queue.shift();
  if (next) next(); else running--;
}

export async function run(prog, args, input = '') {
  await slot();
  const t0 = process.hrtime.bigint();
  return new Promise((done) => {
    const child = execFile(join(BIN, prog), args,
      { cwd: ROOT, env: ENV, timeout: TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 20 },
      (err, stdout, stderr) => {
        release();
        const us = Number((process.hrtime.bigint() - t0) / 1000n);
        const code = !err ? 0 : typeof err.code === 'number' ? err.code : -1;
        done({ code, timedOut: Boolean(err && err.killed), stdout, stderr, us, pid: child.pid });
      });
    child.stdin.on('error', () => {});            // EPIPE if the program exits before reading
    child.stdin.end(input);
  });
}

function parse(out) {
  try { return JSON.parse(out); } catch { return null; }
}

// triage_worker [room] < text  ->  { code, result: {ok, ticket, reasons, scores, trace}, us, pid }
export async function triage(room, text) {
  const r = await run('triage_worker', [room], text);
  return { ...r, result: parse(r.stdout) };
}

export async function listTickets(room) {
  const r = await run('ticketctl', ['-j', '-r', room, 'list']);
  if (r.code !== 0) throw new Error(`ticketctl list: exit ${r.code} ${r.stderr}`);
  return parse(r.stdout) || [];
}

export async function getTicket(room, id) {
  const r = await run('ticketctl', ['-j', '-r', room, 'show', id]);
  if (r.code === 2) return null;
  if (r.code !== 0) throw new Error(`ticketctl show: exit ${r.code} ${r.stderr}`);
  return parse(r.stdout);
}

// resolve | reply | refund | priority  ->  { changed, ticket|null, us }
export async function update(room, id, cmd, extra = []) {
  const r = await run('ticketctl', ['-j', '-r', room, cmd, id, ...extra]);
  if (r.code === 2) return { changed: false, ticket: null, us: r.us };
  if (r.code !== 0 && r.code !== 4) throw new Error(`ticketctl ${cmd}: exit ${r.code} ${r.stderr}`);
  return { changed: r.code === 0, ticket: parse(r.stdout), us: r.us };
}

export async function resolveAll(room) {
  const r = await run('ticketctl', ['-j', '-r', room, 'resolve-all']);
  return r.code === 0;
}

// ---- sla_daemon: started at boot, restarted if it dies; escalations arrive on the FIFO ----
export class Daemon extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.stopping = false;
    this.fifo = join(DATA_DIR, 'sla.fifo');
    this.reader = null;
  }

  get status() { return this.proc && this.proc.exitCode === null ? 'running' : 'stopped'; }

  start() {
    this.stopping = false;
    const proc = spawn(join(BIN, 'sla_daemon'), [], { cwd: ROOT, env: ENV, stdio: ['ignore', 'ignore', 'pipe'] });
    this.proc = proc;
    proc.stderr.on('data', (d) => process.stderr.write(`sla_daemon: ${d}`));
    proc.on('exit', (code, sig) => {
      if (this.stopping) return;
      console.error(`sla_daemon exited (${code ?? sig}); restarting in 1 s`);
      setTimeout(() => { if (!this.stopping) this.start(); }, 1000).unref();
    });
    this.openReader();
  }

  // The FIFO is opened O_RDWR|O_NONBLOCK: open() never blocks a libuv thread, the daemon's
  // O_NONBLOCK writer always finds a reader, and we never see EOF when the daemon restarts.
  openReader(tries = 50) {
    if (this.reader) return;
    let fd;
    try {
      if (!fs.statSync(this.fifo).isFIFO()) throw new Error('not a fifo');
      fd = fs.openSync(this.fifo, fs.constants.O_RDWR | fs.constants.O_NONBLOCK);
    } catch {
      if (tries > 0) setTimeout(() => this.openReader(tries - 1), 100).unref();
      return;
    }
    const sock = new net.Socket({ fd, readable: true, writable: false });
    this.reader = sock;
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        const m = /^ESCALATE (\S+) (TKT-\d+) (P[0-4]) (P[0-4])$/.exec(line);
        if (m) this.emit('escalate', { room: m[1], id: m[2], from: m[3], to: m[4] });
      }
    });
    sock.on('error', () => {});
    sock.unref();
  }

  stop() {
    this.stopping = true;
    if (this.proc && this.proc.exitCode === null) this.proc.kill('SIGTERM');
    if (this.reader) { this.reader.destroy(); this.reader = null; }
  }
}

// ---- event_tail: one process while anyone watches; lines routed by their room column ----
export class Tail extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
  }

  start() {
    if (this.proc) return;
    const proc = spawn(join(BIN, 'event_tail'), [join(DATA_DIR, 'events.log')],
      { cwd: ROOT, env: ENV, stdio: ['ignore', 'pipe', 'ignore'] });
    this.proc = proc;
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        const room = line.split('\t')[1];
        if (room) this.emit('line', { room, line });
      }
    });
    proc.on('exit', () => { if (this.proc === proc) this.proc = null; });
  }

  stop() {
    if (this.proc) { this.proc.kill('SIGTERM'); this.proc = null; }
  }
}
