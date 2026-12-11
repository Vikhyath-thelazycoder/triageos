// Report figures drawn as SVG and rasterised with sharp (white background, print-friendly).
// Each export returns { file, w, h } in pixels; build_report.js places them at a fixed width.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const OUT = path.join(__dirname, 'assets', 'gen');
const INK = '#111214';
const MUT = '#4a4d55';
const ACC = '#d9381e';
const FILL = '#f2f3f5';
const MONO = 'Courier New, monospace';
const SANS = 'Arial, Helvetica, sans-serif';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class Svg {
  constructor(w, h) { this.w = w; this.h = h; this.parts = []; }
  box(x, y, w, h, title, sub = [], o = {}) {
    const fill = o.fill || FILL;
    const stroke = o.stroke || (o.accent ? ACC : '#b9bcc4');
    this.parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 10}" fill="${fill}" stroke="${stroke}" stroke-width="${o.sw || 2}" ${o.dash ? 'stroke-dasharray="8 6"' : ''}/>`);
    const tc = o.dark ? '#ffffff' : INK;
    const sc = o.dark ? '#d0d2d8' : MUT;
    const lines = Array.isArray(sub) ? sub : [sub];
    const total = (title ? 26 : 0) + lines.length * 22;
    let ty = o.top ? y + 30 : y + h / 2 - total / 2 + 19;
    if (title) {
      this.parts.push(`<text x="${x + w / 2}" y="${ty}" text-anchor="middle" font-family="${o.mono ? MONO : SANS}" font-size="${o.ts || 20}" font-weight="700" fill="${tc}">${esc(title)}</text>`);
      ty += 26;
    }
    for (const l of lines) {
      this.parts.push(`<text x="${x + w / 2}" y="${ty}" text-anchor="middle" font-family="${SANS}" font-size="${o.ss || 16}" fill="${sc}">${esc(l)}</text>`);
      ty += 22;
    }
    return this;
  }
  diamond(cx, cy, w, h, label) {
    this.parts.push(`<polygon points="${cx},${cy - h / 2} ${cx + w / 2},${cy} ${cx},${cy + h / 2} ${cx - w / 2},${cy}" fill="#fff6db" stroke="#c99a00" stroke-width="2"/>`);
    this.parts.push(`<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-family="${SANS}" font-size="17" fill="${INK}">${esc(label)}</text>`);
    return this;
  }
  line(pts, o = {}) {
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
    this.parts.push(`<path d="${d}" fill="none" stroke="${o.color || MUT}" stroke-width="${o.sw || 2.2}" ${o.dash ? 'stroke-dasharray="8 6"' : ''} ${o.head === false ? '' : `marker-end="url(#${o.color === ACC ? 'ha' : 'h'})"`}/>`);
    return this;
  }
  text(x, y, s, o = {}) {
    if (o.bg) {                       // white halo behind labels that sit on a line
      const w = String(s).length * (o.size || 15) * 0.55 + 10;
      const x0 = o.anchor === 'start' ? x - 5 : o.anchor === 'end' ? x - w + 5 : x - w / 2;
      this.parts.push(`<rect x="${x0}" y="${y - (o.size || 15)}" width="${w}" height="${(o.size || 15) + 6}" fill="#ffffff"/>`);
    }
    this.parts.push(`<text x="${x}" y="${y}" text-anchor="${o.anchor || 'middle'}" font-family="${o.mono ? MONO : SANS}" font-size="${o.size || 15}" font-weight="${o.bold ? 700 : 400}" fill="${o.color || MUT}" ${o.italic ? 'font-style="italic"' : ''}>${esc(s)}</text>`);
    return this;
  }
  rect(x, y, w, h, fill, stroke = '#8e9196') {
    this.parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`);
    return this;
  }
  toString() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}">
<defs><marker id="h" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${MUT}"/></marker>
<marker id="ha" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${ACC}"/></marker></defs>
<rect width="100%" height="100%" fill="#ffffff"/>${this.parts.join('\n')}</svg>`;
  }
}

async function save(name, svg) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  await sharp(Buffer.from(svg.toString()), { density: 144 }).png().toFile(file);
  const m = await sharp(file).metadata();
  return { file, w: m.width, h: m.height };
}

// Fig A3.1: where the shell programs sit
function partAContext() {
  const s = new Svg(1100, 640);
  s.text(30, 34, 'Part A: shell programs and the files they share', { anchor: 'start', size: 20, bold: true, color: INK });
  // build time
  s.box(30, 70, 230, 80, 'data/train.csv', '360 labelled complaints', { mono: true, ts: 18 });
  s.box(330, 70, 230, 80, 'train.sh', 'tr | awk (nb_train.awk)', { accent: true, mono: true });
  s.box(630, 70, 230, 80, 'model/nb.tsv', 'log P(word | class) + priors', { mono: true, ts: 18 });
  s.line([[260, 110], [326, 110]]).line([[560, 110], [626, 110]]);
  s.text(940, 105, 'build time', { anchor: 'start', italic: true }).text(940, 125, '(make, Docker)', { anchor: 'start', italic: true });
  // runtime classify
  s.box(30, 250, 230, 90, 'triage_worker', ['Part B, C', 'pipe + fork + execl'], { mono: true });
  s.box(330, 250, 230, 90, 'triage.sh', ['stdin → one TSV line', 'tokens.awk, nb_score.awk'], { accent: true, mono: true });
  s.line([[260, 280], [326, 280]]).text(293, 268, 'text', { size: 13 });
  s.line([[330, 315], [264, 315]]).text(297, 336, 'verdict', { size: 13 });
  s.line([[745, 150], [745, 200], [445, 200], [445, 246]]);
  s.text(600, 192, 'read on every complaint', { size: 13 });
  s.box(630, 250, 230, 90, 'tickets.dat', ['512-byte records', 'written by the C engine'], { mono: true, ts: 18 });
  s.line([[145, 340], [145, 380], [745, 380], [745, 344]]);
  s.text(450, 372, 'fcntl lock + lseek + write (Part B)', { size: 13 });
  // reports
  s.box(630, 440, 230, 80, 'ticketctl --tsv', 'Part B CLI', { mono: true, ts: 18 });
  s.line([[745, 340], [745, 436]]);
  s.box(900, 410, 180, 60, 'queue_report.sh', [], { accent: true, mono: true, ts: 16 });
  s.box(900, 490, 180, 60, 'sla_monitor.sh', [], { accent: true, mono: true, ts: 16 });
  s.line([[860, 470], [896, 445]]).line([[860, 490], [896, 515]]);
  // API clients
  s.box(30, 440, 260, 150, '', [], { fill: '#ffffff', dash: true });
  s.text(160, 468, 'API clients (curl)', { bold: true, color: INK, size: 16 });
  s.text(160, 500, 'submit_complaint.sh', { mono: true, color: ACC, size: 15, bold: true });
  s.text(160, 528, 'rush_hour.sh  (& and wait)', { mono: true, color: ACC, size: 15, bold: true });
  s.text(160, 556, 'api_health.sh', { mono: true, color: ACC, size: 15, bold: true });
  s.box(360, 470, 200, 90, 'Gateway', ['HTTP API', '/api/complaints'], {});
  s.line([[290, 515], [356, 515]]);
  s.text(30, 625, 'menu.sh offers every program above from one menu.', { anchor: 'start', italic: true });
  return save('figA3_1', s);
}

// Fig A3.2: triage.sh flowchart
function triageFlow() {
  const s = new Svg(760, 1080);
  const cx = 300;
  const steps = [
    ['Start', 'complaint text on stdin'],
    ['Read and flatten', 'head -c 1000 | tr (newlines, tabs → space)'],
    null,
    ['Tokenise', 'lowercase, strip punctuation, drop stopwords (tokens.awk)'],
    ['Naive Bayes', 'Σ log P(word | c) + log P(c); softmax τ = 4 (nb_score.awk)'],
    ['Severity rules', 'grep -Eiq: hacked, twice, ₹ ≥ 2,000, urgent, !!!'],
    ['Priority', 'case category × severity → P0 … P4'],
    ['Team', 'route table: Billing, Trust & Safety, Logistics …'],
    ['Print one line', 'category severity priority team confidence reasons scores'],
  ];
  let y = 30;
  const H = 82;
  const GAP = 34;
  let prev = null;
  steps.forEach((st, i) => {
    if (st === null) {
      const dy = y + 45;
      s.diamond(cx, dy, 260, 90, 'any text left?');
      s.line([[cx + 130, dy], [560, dy]]);
      s.box(560, dy - 40, 180, 80, 'exit 1', '"no text" on stderr', { stroke: ACC });
      s.text(cx + 150, dy - 10, 'no', { anchor: 'start', size: 14 });
      s.text(cx + 12, dy + 70, 'yes', { anchor: 'start', size: 14 });
      if (prev) s.line([[cx, prev], [cx, dy - 47]]);
      prev = dy + 45;
      y = dy + 45 + GAP;
      return;
    }
    const term = i === 0 || i === steps.length - 1;
    s.box(cx - 230, y, 460, H, st[0], st[1], { r: term ? 40 : 10, accent: term, ss: 15 });
    if (prev) s.line([[cx, prev], [cx, y - 3]]);
    prev = y + H;
    y += H + GAP;
  });
  return save('figA3_2', s);
}

// Fig B3.1: whole system
function architecture() {
  const s = new Svg(1240, 700);
  s.text(30, 40, 'Browsers', { anchor: 'start', size: 17, bold: true, color: INK });
  s.box(30, 60, 230, 90, 'Customer site', '/store (laptop 1)');
  s.box(30, 175, 230, 90, 'Admin: API + Desk', '/admin (laptop 2)');
  s.box(30, 290, 230, 90, 'Audience', '/live (phones)');
  s.box(300, 30, 910, 640, '', [], { fill: '#ffffff', dash: true, stroke: '#8e9196' });
  s.text(320, 60, 'One Docker container on Render (Debian, non-root, tini as PID 1)', { anchor: 'start', size: 16 });
  s.box(330, 160, 250, 170, 'Node gateway', ['node:http, no packages', 'REST + SSE live updates', 'rooms · scenarios'], { fill: INK, stroke: INK, dark: true });
  s.line([[260, 220], [326, 220]]);
  s.text(293, 210, 'HTTP', { size: 13 });
  s.box(650, 90, 250, 100, 'triage_worker', 'C · one process per complaint', { accent: true, mono: true });
  s.box(950, 90, 230, 100, 'triage.sh', 'awk Naive Bayes + rules', { stroke: '#c99a00', mono: true });
  s.box(650, 290, 250, 100, 'tickets.dat', '512-byte records, fcntl locks', { mono: true });
  s.box(950, 290, 230, 100, 'events.log', 'O_APPEND, one line per event', { mono: true });
  s.box(650, 500, 250, 100, 'sla_daemon', 'C · SIGALRM every 1 s', { accent: true, mono: true });
  s.box(950, 500, 230, 100, 'event_tail', 'C · tail -f in C', { accent: true, mono: true });
  s.line([[580, 190], [646, 150]]).text(610, 150, 'stdin', { size: 13 });
  s.line([[900, 140], [946, 140]]).text(925, 80, 'pipe · fork · execl', { size: 13 });
  s.line([[775, 190], [775, 286]]).text(790, 245, 'fcntl + lseek + write', { anchor: 'start', size: 13 });
  s.line([[860, 190], [1000, 286]]).text(960, 230, 'append', { size: 13 });
  s.line([[775, 500], [775, 394]]).text(790, 455, 'scan (F_RDLCK)', { anchor: 'start', size: 13 });
  s.line([[1065, 390], [1065, 496]]);
  s.line([[650, 550], [500, 550], [500, 334]], { color: ACC });
  s.text(512, 540, 'sla.fifo: ESCALATE …', { anchor: 'start', size: 13, color: ACC, bold: true });
  s.line([[1065, 600], [1065, 640], [400, 640], [400, 334]], { dash: true });
  s.text(735, 630, 'new log lines → live terminal', { size: 13 });
  s.text(560, 128, 'execFile, never a shell', { size: 13, italic: true });
  return save('figB3_1', s);
}

// Fig B3.2: triage_worker process model
function processModel() {
  const s = new Svg(1100, 760);
  s.text(250, 40, 'Parent: triage_worker', { size: 19, bold: true, color: INK });
  s.text(850, 40, 'Child (after fork)', { size: 19, bold: true, color: ACC });
  const P = [
    ['read(0, buf, 1000)', 'complaint from the gateway'],
    ['pipe(to) · pipe(from)', 'two one-way channels'],
    ['fork()', 'returns child pid / 0 in child'],
    ['write(to[1], text) · close', 'send the complaint'],
    ['read(from[0], …)', 'blocks until the verdict'],
    ['waitpid(pid, &st, 0)', 'reap: no zombie'],
    ['fcntl(F_SETLKW) · lseek · write', 'store the 512-byte record'],
    ['open(O_APPEND) · write', 'one line in events.log'],
  ];
  P.forEach(([a, b], i) => {
    const y = 64 + i * 84;
    s.box(70, y, 360, 64, a, b, { mono: true, ts: 17, ss: 14 });
    if (i < P.length - 1) s.line([[250, y + 64], [250, y + 82]]);
  });
  const C = [
    ['dup2(to[0], 0)', 'pipe becomes stdin'],
    ['dup2(from[1], 1)', 'pipe becomes stdout'],
    ['close(unused ends)', 'so EOF can arrive'],
    ['execl("/bin/sh", "sh", "triage.sh")', 'becomes the Part A classifier'],
    ['exit status', 'reported through waitpid'],
  ];
  C.forEach(([a, b], i) => {
    const y = 232 + i * 84;
    s.box(650, y, 400, 64, a, b, { mono: true, ts: 16, ss: 14, stroke: '#c99a00', fill: '#fff6db' });
    if (i < C.length - 1) s.line([[850, y + 64], [850, y + 82]]);
  });
  s.line([[430, 260], [646, 260]], { color: ACC });
  s.text(538, 250, 'fork', { size: 14, color: ACC, bold: true });
  s.line([[430, 340], [646, 440]], { dash: true }).text(538, 396, 'text via pipe "to"', { size: 13, bg: true });
  s.line([[646, 530], [430, 430]], { dash: true }).text(538, 486, 'verdict via pipe "from"', { size: 13, bg: true });
  s.line([[646, 600], [430, 500]], { dash: true }).text(538, 556, 'SIGCHLD / status', { size: 13, bg: true });
  s.text(550, 740, 'A hung classifier is killed after 10 s: alarm() then kill(-pgid, SIGKILL) on the child\'s process group.', { size: 14, italic: true });
  return save('figB3_2', s);
}

// Fig B3.3: tickets.dat record layout
function recordLayout() {
  const s = new Svg(1200, 580);
  s.text(30, 36, 'tickets.dat: record n starts at byte n × 512', { anchor: 'start', size: 19, bold: true, color: INK });
  const recs = [['record 0', 'header', '#e3e5ea'], ['record 1', 'TKT-1001', '#ffffff'], ['record 2', 'TKT-1002', '#ffffff'], ['record 3', 'TKT-1003', '#fde3dc'], ['…', '', '#ffffff']];
  recs.forEach(([a, b, f], i) => {
    const x = 30 + i * 228;
    s.rect(x, 60, 220, 70, f);
    s.text(x + 110, 90, a, { bold: true, color: INK, size: 16 });
    s.text(x + 110, 114, b, { mono: true, size: 14 });
    s.text(x, 150, `${i < 4 ? i * 512 : ''}`, { anchor: 'start', size: 13, mono: true });
  });
  s.text(30 + 3 * 228 + 110, 175, 'F_WRLCK on [3×512, 512): only this record is locked', { size: 13, color: ACC });
  s.text(30 + 110, 175, 'byte 0 lock: "next id"', { size: 13 });
  // struct
  const F = [['id', 4], ['escalated', 4], ['refunded', 4], ['confidence', 4], ['created', 8], ['due', 8], ['first_reply', 8], ['resolved', 8], ['room', 16], ['category', 12], ['severity', 10], ['priority', 4], ['team', 20], ['text', 360], ['pad', 42]];
  let off = 0;
  const x0 = 30;
  const W = 1140;
  const y = 230;
  s.text(30, y - 14, 'struct ticket (ticket.h), _Static_assert(sizeof == 512)', { anchor: 'start', size: 16, bold: true, color: INK });
  // first 152 bytes drawn wide, text and pad compressed: two rows
  const row1 = F.slice(0, 13);
  const wt = (b) => Math.max(b, 9);                 // small fields drawn wider so their names fit
  const row1Bytes = row1.reduce((a, f) => a + wt(f[1]), 0);
  let x = x0;
  for (const [n, b] of row1) {
    const w = (wt(b) / row1Bytes) * W;
    s.rect(x, y, w, 80, n === 'priority' || n === 'escalated' ? '#fde3dc' : FILL);
    s.text(x + w / 2, y + 34, n, { size: w < 90 ? 11 : 13, color: INK, bold: true });
    s.text(x + w / 2, y + 58, `${b} B`, { size: 12 });
    s.text(x, y + 100, String(off), { anchor: 'start', size: 11, mono: true });
    x += w; off += b;
  }
  const y2 = y + 150;
  s.rect(x0, y2, W * 0.88, 80, FILL);
  s.text(x0 + W * 0.44, y2 + 34, 'text', { size: 14, color: INK, bold: true });
  s.text(x0 + W * 0.44, y2 + 58, '360 B · complaint, cut on a UTF-8 boundary', { size: 12 });
  s.rect(x0 + W * 0.88, y2, W * 0.12, 80, '#e3e5ea');
  s.text(x0 + W * 0.94, y2 + 34, 'pad', { size: 14, color: INK, bold: true });
  s.text(x0 + W * 0.94, y2 + 58, '42 B', { size: 12 });
  s.text(x0, y2 + 100, String(off), { anchor: 'start', size: 11, mono: true });
  s.text(x0 + W, y2 + 100, '512', { anchor: 'end', size: 11, mono: true });
  s.text(30, 530, 'Small fields are drawn wider than their size so the names fit.', { anchor: 'start', size: 13, italic: true });
  s.text(30, 552, 'Integers first, so every field is naturally aligned on macOS (arm64) and Debian (x86-64 / arm64) alike.', { anchor: 'start', size: 14, italic: true });
  return save('figB3_3', s);
}

module.exports = async function makeDiagrams() {
  return {
    a31: await partAContext(),
    a32: await triageFlow(),
    b31: await architecture(),
    b32: await processModel(),
    b33: await recordLayout(),
  };
};

if (require.main === module) module.exports().then((d) => console.log(d));
