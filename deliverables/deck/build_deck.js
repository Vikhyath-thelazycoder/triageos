// build_deck.js: the 10-slide SVIT presentation (T-801, docs/PPT_PLAN.md).
// Numbers come from the real runs in docs/screens/terminal/*.txt (make screens), screenshots
// from docs/screens/web. Output: deliverables/TriageOS_Presentation.pptx
// run: cd deliverables/deck && npm install && node build_deck.js
const fs = require('fs');
const path = require('path');
const pptxgen = require('pptxgenjs');
const sharp = require('sharp');
const qrcode = require('qrcode-generator');

const ROOT = path.resolve(__dirname, '../..');
const SCREENS = path.join(ROOT, 'docs/screens');
const GEN = path.join(__dirname, 'assets/gen');
const OUT = path.join(ROOT, 'deliverables/TriageOS_Presentation.pptx');
fs.mkdirSync(GEN, { recursive: true });

const LIVE_URL = 'https://triageos-kvpw.onrender.com';
const REPO_URL = 'https://github.com/Vikhyath-thelazycoder/triageos';
const TEAM = [
  ['Vikas Reddy M K', '1VA24CI119'],
  ['Vikhyath M', '1VA24CI120'],
  ['Vinod Kumar K V', '1VA24CI121'],
  ['Vishrutha M D', '1VA24CI122'],
];
const FOOTER = 'Dept. of CSE (AI & ML)  ·  Unix System Programming (BCS515C)  ·  2026-27';

// ---- facts from the real runs (fail loudly if the transcripts change shape) ----
const term = (f) => fs.readFileSync(path.join(SCREENS, 'terminal', f), 'utf8');
const a1 = term('A1-train.txt');
const ACC = [...a1.matchAll(/^\s+(\w+)\s+(\d+) \/ (\d+)\s+([\d.]+)%/gm)].map((m) => ({ cls: m[1], pct: Number(m[4]) }));
const ACC_ALL = Number(/hold-out accuracy ([\d.]+)%/.exec(a1)[1]);
const b1 = term('B1-triage-worker.txt');
const TOTAL_US = Number(/total (\d+) µs/.exec(b1)[1]);
const STEPS = [...b1.matchAll(/^(\d+)\s{1,2}(\S.{18})\s(\d+)\s+(.{50})\s+(\d*)\s+(\d*)\s*$/gm)]
  .map((m) => ({ n: m[1], name: m[2].trim(), call: m[4].trim(), us: m[6] }));
const t1 = term('T1-make-test.txt');
const SHELL_T = Number(/shell tests: (\d+) passed/.exec(t1)[1]);
const ENGINE_T = Number(/engine tests: (\d+) passed/.exec(t1)[1]);
const API_T = Number(/# pass (\d+)/.exec(t1)[1]);
const BROWSER_T = 22;   // web/e2e/demo.e2e.mjs (make test-web), 22/22 on 2026-12-11
const SMOKE_T = 6;
if (ACC.length !== 6 || STEPS.length !== 11) throw new Error(`transcripts changed: ${ACC.length} classes, ${STEPS.length} steps`);

// ---- theme ----
const THEME = {
  name: 'TriageOS',
  headFontFace: 'Arial',
  bodyFontFace: 'Arial',
  colors: {
    dk1: '111214', lt1: 'FFFFFF', dk2: '4A4D55', lt2: 'F2F3F5',
    accent1: 'FF4D2E',  // TriageOS accent
    accent2: 'FF7A1A',  // P1
    accent3: 'F5B700',  // P2
    accent4: '3D8BFF',  // P3
    accent5: '8E9196',  // P4
    accent6: 'FF3B30',  // P0
    hlink: '2F5BFF', folHlink: '6D2E46',
  },
};
const HEX = THEME.colors;
const PRI = { P0: HEX.accent6, P1: HEX.accent2, P2: HEX.accent3, P3: HEX.accent4, P4: HEX.accent5 };
const MONO = 'Courier New';

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';     // 13.333 x 7.5 in
pres.title = 'TriageOS: Complaint Prioritization API';
pres.author = TEAM.map((t) => t[0]).join(', ');
pres.company = 'Sai Vidya Institute of Technology';
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const W = 13.333;
const M = 0.6;                    // side margin

// ---- assets ----
const LOGO = path.join(__dirname, 'assets/svit-logo.png');
const LOGO_RATIO = 3206 / 826;

async function crop(src, name, box) {
  const out = path.join(GEN, `${name}.png`);
  await sharp(path.join(SCREENS, src)).extract(box).png().toFile(out);
  return out;
}
async function qrPng(url, name) {
  const q = qrcode(0, 'M');
  q.addData(url);
  q.make();
  const svg = q.createSvgTag({ cellSize: 12, margin: 2, scalable: true }).replace(/fill="black"/g, `fill="#${HEX.dk1}"`).replace('<svg ', '<svg width="900" height="900" ');
  const out = path.join(GEN, `${name}.png`);
  await sharp(Buffer.from(svg)).resize(900, 900).png().toFile(out);
  return out;
}

// ---- layouts (frames); content is composed per slide on top ----
function defineLayouts() {
  pres.defineSlideMaster({
    title: 'TITLE',
    background: { color: HEX.lt1 },
    objects: [],
  });
  pres.defineSlideMaster({
    title: 'CONTENT',
    background: { color: HEX.lt1 },
    margin: [0.5, M, 0.8, M],
    objects: [
      { placeholder: { options: { name: 'title', type: 'title', x: M, y: 0.38, w: W - 2 * M, h: 0.85, fontFace: THEME.headFontFace, fontSize: 32, bold: true, color: C.text1, valign: 'top', margin: 0 }, text: '' } },
      { image: { x: M, y: 6.92, w: 0.34 * LOGO_RATIO, h: 0.34, path: LOGO } },
      { text: { text: FOOTER, options: { x: M + 0.34 * LOGO_RATIO + 0.3, y: 6.92, w: 7.5, h: 0.34, fontSize: 11, color: C.text2, valign: 'middle', margin: 0 } } },
    ],
    slideNumber: { x: W - M - 0.6, y: 6.92, w: 0.6, h: 0.34, fontSize: 11, color: C.text2, align: 'right' },
  });
}

// ---- small builders ----
const text = (s, t, o) => s.addText(t, { isTextBox: true, margin: 0, fontSize: 16, color: C.text1, valign: 'top', ...o });
function chip(s, p, x, y, o = {}) {
  const w = o.w || 0.62;
  const h = o.h || 0.34;
  s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: h / 2, fill: { color: PRI[p] }, line: { color: PRI[p] }, objectName: `chip ${p}` });
  text(s, p, { x, y, w, h, fontSize: o.size || 14, bold: true, color: p === 'P2' ? HEX.dk1 : 'FFFFFF', align: 'center', valign: 'middle' });
}
function numDot(s, n, x, y, d = 0.46, color = C.accent1) {
  s.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color }, line: { color }, objectName: `step ${n}` });
  text(s, String(n), { x, y, w: d, h: d, fontSize: d > 0.45 ? 16 : 13, bold: true, color: C.background1, align: 'center', valign: 'middle' });
}
function card(s, x, y, w, h, o = {}) {
  s.addShape(pres.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.12,
    fill: { color: o.fill || C.background2 }, line: { color: o.line || o.fill || C.background2, width: o.lineW || 1 },
    objectName: o.name || 'card',
  });
}
function arrow(s, x1, y1, x2, y2, o = {}) {
  const flipH = x2 < x1;
  const flipV = y2 < y1;
  s.addShape(pres.ShapeType.line, {
    x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(Math.abs(x2 - x1), 0.001), h: Math.max(Math.abs(y2 - y1), 0.001),
    flipH, flipV, line: { color: o.color || HEX.dk2, width: o.width || 1.75, endArrowType: o.head === false ? 'none' : 'triangle', dashType: o.dash || 'solid' },
    objectName: o.name || 'arrow',
  });
}
function shot(s, file, x, y, w, h, name) {
  s.addImage({ path: file, x, y, w, h, rounding: false, objectName: name, altText: name });
}

async function build() {
  defineLayouts();
  const core = await crop('web/W1-landing.png', 'core', { left: 1523, top: 440, width: 1212, height: 1110 });
  const adminTrace = await crop('web/W6-admin-trace-fork.png', 'admin-trace', { left: 0, top: 110, width: 1580, height: 1690 });
  const qr = await qrPng(`${LIVE_URL}/live`, 'qr-live');

  // ================================================================ 1 · title
  pres.addSection({ title: 'Introduction' });
  let s = pres.addSlide({ masterName: 'TITLE', sectionTitle: 'Introduction' });
  s.addImage({ path: LOGO, x: M, y: 0.45, w: 0.8 * LOGO_RATIO, h: 0.8, altText: 'Sai Vidya Institute of Technology, Autonomous Institution under VTU' });
  text(s, 'IA Component 2  ·  Project-Based Learning', { x: M, y: 1.65, w: 6.6, h: 0.4, fontSize: 16, bold: true, color: C.accent1 });
  text(s, 'TriageOS', { x: M, y: 2.05, w: 6.6, h: 1.0, fontSize: 54, bold: true, fontFace: THEME.headFontFace });
  text(s, 'Complaint Prioritization API', { x: M, y: 3.0, w: 6.6, h: 0.55, fontSize: 28, color: C.text1 });
  text(s, 'Part A: Unix shell programs  ·  Part B: Unix system-call APIs in C', { x: M, y: 3.6, w: 6.8, h: 0.4, fontSize: 16, color: C.text2 });
  s.addTable(TEAM.map(([n, u]) => [{ text: n, options: { bold: true } }, { text: u, options: { fontFace: MONO } }]), {
    x: M, y: 4.3, w: 5.2, colW: [3.2, 2.0], rowH: 0.36, fontSize: 15, color: C.text1, border: { type: 'none' },
    fill: { color: HEX.lt1 }, margin: [0, 0, 0, 0], valign: 'middle',
  });
  text(s, 'Guide: Mrs. Anitha M C, Assistant Professor, Dept. of CSE (AI & ML)', { x: M, y: 5.95, w: 7.0, h: 0.35, fontSize: 14, color: C.text2 });
  text(s, 'Unix System Programming (BCS515C)  ·  2026-27', { x: M, y: 6.3, w: 7.0, h: 0.35, fontSize: 14, color: C.text2 });
  shot(s, core, 7.55, 1.25, 5.2, 5.2 * 1110 / 1212, 'TriageOS 3D triage core: a prism sorting complaints onto five priority rails');
  s.addNotes(`Speaker: ${TEAM[0][0]}. Introduce the team and the guide. One line: TriageOS reads every customer complaint, decides how urgent it is, and sends it to the right team, built from shell programs (Part A) and C programs on Unix system calls (Part B), running live on the internet.`);

  // ================================================================ 2 · problem
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Introduction' });
  s.addText('A double charge should not queue behind gift wrap', { placeholder: 'title' });
  const qY = 1.45;
  const before = [['Is there a gift-wrap option?', 'P4'], ['Where is my parcel?', 'P2'], ['The app feels slow', 'P3'], ['Charged twice: ₹4,998 for one order', 'P1']];
  const after = [['Charged twice: ₹4,998 for one order', 'P1'], ['Where is my parcel?', 'P2'], ['The app feels slow', 'P3'], ['Is there a gift-wrap option?', 'P4']];
  const queue = (x, title, rows, hi) => {
    text(s, title, { x, y: qY, w: 5.4, h: 0.4, fontSize: 18, bold: true });
    rows.forEach(([t, p], i) => {
      const y = qY + 0.55 + i * 0.58;
      card(s, x, y, 5.4, 0.48, { fill: i === hi ? 'FFE9E4' : HEX.lt2, line: i === hi ? HEX.accent1 : HEX.lt2, name: `queue ${title} ${i + 1}` });
      text(s, `${i + 1}`, { x: x + 0.15, y, w: 0.3, h: 0.48, fontSize: 14, color: C.text2, valign: 'middle' });
      text(s, t, { x: x + 0.5, y, w: 3.95, h: 0.48, fontSize: 15, valign: 'middle', bold: i === hi });
      chip(s, p, x + 4.62, y + 0.08, { w: 0.62, h: 0.32, size: 13 });
    });
  };
  queue(M, 'First come, first served', before, 3);
  arrow(s, 6.25, 2.65, 7.0, 2.65, { color: HEX.accent1, width: 2.5, name: 'triage arrow' });
  queue(7.3, 'TriageOS: by priority and deadline', after, 0);
  const pains = [['Urgent cases wait', 'A customer who lost money sits behind questions that can wait a day.'], ['Sorting by hand is slow', 'Agents read every message to decide what it is and who should take it.'], ['Deadlines slip silently', 'Nobody notices a complaint going stale until the customer complains again.']];
  pains.forEach(([h, b], i) => {
    const x = M + i * 4.1;
    text(s, h, { x, y: 4.42, w: 3.8, h: 0.35, fontSize: 17, bold: true, color: C.accent1 });
    text(s, b, { x, y: 4.8, w: 3.8, h: 0.75, fontSize: 15, color: C.text2 });
  });
  card(s, M, 5.65, W - 2 * M, 0.9, { fill: HEX.dk1, name: 'goal' });
  text(s, [{ text: 'Goal  ', options: { bold: true, color: HEX.accent1 } }, { text: 'read every complaint, give it a priority, a team and a deadline in milliseconds, and escalate it by itself when nobody acts.', options: { color: 'FFFFFF' } }],
    { x: M + 0.3, y: 5.65, w: W - 2 * M - 0.6, h: 0.9, fontSize: 17, valign: 'middle' });
  s.addNotes(`Speaker: ${TEAM[0][0]}. Left: a normal inbox. The customer who was charged twice is fourth in line. Right: the same four messages after triage; the money problem goes first with a 2-minute deadline. Then the three problems and the goal.`);

  // ================================================================ 3 · objectives
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Introduction' });
  s.addText('Six things every complaint goes through', { placeholder: 'title' });
  const objs = [
    ['Accept', 'From the customer website, a phone, or the shell: one REST API, text up to 1,000 characters.'],
    ['Classify', 'A Naive Bayes model written in awk picks one of six categories, with a confidence score.'],
    ['Prioritise', 'Severity rules and a category × severity matrix give P0–P4 and an SLA deadline.'],
    ['Route', 'Each category has a team: Billing, Trust & Safety, Logistics, Fulfilment, Customer care.'],
    ['Escalate', 'sla_daemon checks every second (SIGALRM) and raises a ticket one level when its deadline passes.'],
    ['Resolve', 'The desk replies, refunds exactly once (record lock), resolves, and the customer rates it.'],
  ];
  objs.forEach(([h, b], i) => {
    const x = M + (i % 3) * 4.1;
    const y = 1.5 + Math.floor(i / 3) * 2.25;
    card(s, x, y, 3.85, 2.0, { name: `objective ${i + 1}` });
    numDot(s, i + 1, x + 0.3, y + 0.3);
    text(s, h, { x: x + 0.9, y: y + 0.3, w: 2.7, h: 0.46, fontSize: 20, bold: true, valign: 'middle' });
    text(s, b, { x: x + 0.3, y: y + 0.92, w: 3.3, h: 1.0, fontSize: 15, color: C.text2 });
  });
  text(s, [{ text: 'Out of scope: ', options: { bold: true, color: C.text1 } }, { text: 'real payments, real SMS or email, user accounts, a permanent database, languages other than English.', options: { color: C.text2 } }],
    { x: M, y: 6.15, w: W - 2 * M, h: 0.4, fontSize: 15 });
  s.addNotes(`Speaker: ${TEAM[0][0]}. These six verbs are the whole project. Each one maps to a program you will see: accept (gateway), classify and prioritise (triage.sh), route (rules), escalate (sla_daemon), resolve (ticketctl).`);

  // ================================================================ 4 · architecture
  pres.addSection({ title: 'Design' });
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Design' });
  s.addText('System architecture: one container, three layers', { placeholder: 'title' });
  // container
  s.addShape(pres.ShapeType.roundRect, { x: 3.55, y: 1.35, w: 9.2, h: 5.25, rectRadius: 0.15, fill: { color: HEX.lt1 }, line: { color: HEX.accent5, width: 1.25, dashType: 'dash' }, objectName: 'container' });
  text(s, 'One Docker container on Render: Debian, non-root user, tini', { x: 3.8, y: 1.45, w: 8.6, h: 0.3, fontSize: 13, color: C.text2 });
  const box = (x, y, w, h, title, sub, o = {}) => {
    card(s, x, y, w, h, { fill: o.fill || HEX.lt2, line: o.line, lineW: 1.5, name: title });
    text(s, title, { x: x + 0.15, y: y + 0.12, w: w - 0.3, h: 0.36, fontSize: 16, bold: true, color: o.color || C.text1, fontFace: o.mono ? MONO : undefined });
    if (sub) text(s, sub, { x: x + 0.15, y: y + 0.5, w: w - 0.3, h: h - 0.55, fontSize: 13, color: o.subColor || C.text2 });
  };
  // browsers
  text(s, 'Browsers', { x: M, y: 1.45, w: 2.6, h: 0.3, fontSize: 13, color: C.text2 });
  box(M, 1.85, 2.6, 0.95, 'Customer site', '/store  (laptop 1)');
  box(M, 3.0, 2.6, 0.95, 'Admin: API + Desk', '/admin  (laptop 2)');
  box(M, 4.15, 2.6, 0.95, 'Audience', '/live  (phones, QR)');
  // gateway
  box(4.0, 2.55, 2.6, 1.75, 'Node gateway', 'node:http, no npm packages · REST + live updates (SSE) · rooms · scenarios', { fill: HEX.dk1, color: 'FFFFFF', subColor: 'D0D2D8' });
  arrow(s, 3.2, 3.42, 4.0, 3.42, { name: 'http' });
  // C + shell
  box(7.25, 1.95, 2.45, 1.05, 'triage_worker', 'C · one per complaint', { line: HEX.accent1, mono: true });
  box(10.1, 1.95, 2.45, 1.05, 'triage.sh', 'awk Naive Bayes + rules', { line: HEX.accent3, mono: true });
  box(7.25, 3.55, 2.45, 1.05, 'tickets.dat', '512-byte records, fcntl locks', { mono: true });
  box(10.1, 3.55, 2.45, 1.05, 'events.log', 'one line per event, O_APPEND', { mono: true });
  box(7.25, 5.15, 2.45, 1.05, 'sla_daemon', 'C · SIGALRM every 1 s', { line: HEX.accent1, mono: true });
  box(10.1, 5.15, 2.45, 1.05, 'event_tail', 'C · tail -f for the live terminal', { line: HEX.accent1, mono: true });
  arrow(s, 6.6, 2.9, 7.25, 2.5, { name: 'execFile' });
  text(s, 'text on\nstdin', { x: 6.6, y: 2.05, w: 0.65, h: 0.42, fontSize: 11, color: C.text2, align: 'center' });
  arrow(s, 9.7, 2.47, 10.1, 2.47, { name: 'pipe fork exec' });
  text(s, 'pipe · fork · execl', { x: 9.35, y: 1.6, w: 1.6, h: 0.3, fontSize: 11, color: C.text2, align: 'center' });
  arrow(s, 8.47, 3.0, 8.47, 3.55, { name: 'write record' });
  arrow(s, 9.4, 3.0, 10.4, 3.55, { name: 'append log' });
  arrow(s, 8.47, 5.15, 8.47, 4.6, { name: 'scan' });
  arrow(s, 11.32, 4.6, 11.32, 5.15, { name: 'follow' });
  arrow(s, 7.25, 5.67, 6.0, 5.67, { name: 'fifo 1', color: HEX.accent1, head: false });
  arrow(s, 6.0, 5.67, 6.0, 4.3, { name: 'fifo 2', color: HEX.accent1 });
  text(s, 'FIFO:\nESCALATE …', { x: 6.1, y: 4.7, w: 1.1, h: 0.42, fontSize: 11, color: C.accent1, bold: true });
  arrow(s, 11.32, 6.2, 11.32, 6.42, { name: 'tail 1', dash: 'dash', head: false });
  arrow(s, 11.32, 6.42, 4.6, 6.42, { name: 'tail 2', dash: 'dash', head: false });
  arrow(s, 4.6, 6.42, 4.6, 4.3, { name: 'tail 3', dash: 'dash' });
  text(s, 'live terminal\nlines', { x: 4.7, y: 4.7, w: 1.2, h: 0.42, fontSize: 11, color: C.text2 });
  s.addNotes(`Speaker: ${TEAM[1][0]}. Follow one complaint: the browser posts it to the Node gateway; the gateway starts triage_worker (C) with the text on stdin; the worker forks the shell classifier through a pipe, then locks and writes the ticket. Two long-running C processes: sla_daemon escalates late tickets through a FIFO, event_tail streams the log to the live terminal.`);

  // ================================================================ 5 · Part A
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Design' });
  s.addText('Part A: the brain is a shell pipeline', { placeholder: 'title' });
  const progs = [
    ['train.sh', `Naive Bayes on 360 labelled complaints · ${ACC_ALL} % hold-out`, 'tr, awk, sort, wc'],
    ['triage.sh', 'stdin → category, severity, priority, team', 'head -c, awk, grep -E, case'],
    ['submit_complaint.sh', 'sends one complaint to the API', 'getopts, curl, sed'],
    ['queue_report.sh', 'queue summary by priority and team', "awk -F'\\t', sort, uniq -c"],
    ['sla_monitor.sh', 'breached and due-soon tickets', 'while, date +%s, tput, trap'],
    ['rush_hour.sh', '6 complaints as background jobs', '&, $!, wait'],
    ['api_health.sh', 'status code and latency per endpoint', 'curl -w, here-doc'],
    ['menu.sh', 'one menu for every program', 'case, read'],
  ];
  const hdr = (t) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: HEX.dk1 } } });
  s.addTable([[hdr('Program'), hdr('What it does'), hdr('Key commands')], ...progs.map(([p, w, k]) => [
    { text: p, options: { fontFace: MONO, bold: true } }, { text: w }, { text: k, options: { fontFace: MONO, color: HEX.dk2 } }])], {
    x: M, y: 1.4, w: 7.75, colW: [2.35, 3.35, 2.05], rowH: 0.5, fontSize: 13, color: C.text1, valign: 'middle',
    border: { type: 'solid', pt: 0.75, color: 'DADCE0' }, margin: [0.04, 0.08, 0.04, 0.08], autoPage: false,
  });
  // priority matrix
  const mx = 8.75;
  text(s, 'Priority matrix (triage.sh)', { x: mx, y: 1.4, w: 4.0, h: 0.35, fontSize: 16, bold: true });
  const MATRIX = [['Security', 'P0', 'P0', 'P1', 'P2'], ['Payment', 'P0', 'P1', 'P2', 'P3'], ['Refund', 'P1', 'P2', 'P2', 'P3'], ['Delivery', 'P1', 'P2', 'P2', 'P3'], ['Product', 'P1', 'P2', 'P3', 'P4'], ['Feedback', 'P2', 'P3', 'P4', 'P4']];
  const cell = (p) => ({ text: p, options: { bold: true, align: 'center', color: p === 'P2' ? HEX.dk1 : 'FFFFFF', fill: { color: PRI[p] } } });
  s.addTable([
    [{ text: '' }, ...['Critical', 'High', 'Medium', 'Low'].map((h) => ({ text: h, options: { bold: true, align: 'center', fontSize: 11, color: HEX.dk2 } }))],
    ...MATRIX.map(([c, ...ps]) => [{ text: c, options: { bold: true } }, ...ps.map(cell)]),
  ], {
    x: mx, y: 1.85, w: 4.0, colW: [1.04, 0.74, 0.74, 0.74, 0.74], rowH: 0.42, fontSize: 13, color: C.text1, valign: 'middle',
    border: { type: 'solid', pt: 2, color: 'FFFFFF' }, margin: [0.02, 0.05, 0.02, 0.05],
  });
  text(s, 'SLA (demo-scaled): P0 60 s · P1 2 min · P2 5 min · P3 15 min · P4 1 h', { x: mx, y: 4.95, w: 4.0, h: 0.6, fontSize: 13, color: C.text2 });
  card(s, mx, 5.65, 4.0, 0.95, { fill: HEX.dk1, name: 'triage output' });
  text(s, 'payment high P1 Billing 0.79', { x: mx + 0.2, y: 5.72, w: 3.7, h: 0.4, fontSize: 13, fontFace: MONO, color: '5FE0A0', bold: true });
  text(s, 'triage.sh on the double-charge text', { x: mx + 0.2, y: 6.12, w: 3.6, h: 0.35, fontSize: 12, color: 'D0D2D8' });
  s.addNotes(`Speaker: ${TEAM[1][0]}. Eight POSIX sh scripts. The core is triage.sh: read the text, score it against the trained word weights in awk, apply severity rules with grep, then look up the priority in this matrix. train.sh refuses to build if accuracy is under 85 %; it scores ${ACC_ALL} %.`);

  // ================================================================ 6 · Part B
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Design' });
  s.addText('Part B: the engine is C on POSIX system calls', { placeholder: 'title' });
  text(s, 'triage_worker: one process per complaint', { x: M, y: 1.4, w: 6.4, h: 0.35, fontSize: 16, bold: true });
  text(s, 'Parent', { x: M, y: 1.85, w: 3.0, h: 0.3, fontSize: 13, bold: true, color: C.accent1 });
  text(s, 'Child', { x: 4.25, y: 1.85, w: 2.6, h: 0.3, fontSize: 13, bold: true, color: HEX.dk2 });
  const flow = [
    ['read(0, buf, 1000)', 'complaint from stdin'],
    ['pipe() × 2', 'one pipe each way'],
    ['fork()', 'duplicate the process'],
    ['write(fd, text)', 'send the text down the pipe'],
    ['read(fd, result)', 'classifier answer comes back'],
    ['waitpid(child)', 'no zombies'],
    ['fcntl lock + write(512)', 'lock the record, store it'],
  ];
  flow.forEach(([call, why], i) => {
    const y = 2.22 + i * 0.6;
    card(s, M, y, 3.35, 0.5, { fill: HEX.lt2, name: `parent ${i + 1}` });
    text(s, call, { x: M + 0.12, y: y + 0.02, w: 3.15, h: 0.26, fontSize: 12, fontFace: MONO, bold: true });
    text(s, why, { x: M + 0.12, y: y + 0.26, w: 3.15, h: 0.22, fontSize: 11, color: C.text2 });
    if (i < flow.length - 1) arrow(s, M + 1.67, y + 0.5, M + 1.67, y + 0.6, { width: 1.25, name: `flow ${i + 1}` });
  });
  card(s, 4.25, 3.42, 2.75, 1.1, { fill: 'FFF6DB', line: HEX.accent3, name: 'child' });
  text(s, 'dup2(p, 0) · dup2(q, 1)', { x: 4.37, y: 3.5, w: 2.55, h: 0.3, fontSize: 12, fontFace: MONO, bold: true });
  text(s, 'execl("/bin/sh", …)', { x: 4.37, y: 3.8, w: 2.55, h: 0.3, fontSize: 12, fontFace: MONO, bold: true });
  text(s, 'runs triage.sh, the Part A classifier', { x: 4.37, y: 4.12, w: 2.55, h: 0.3, fontSize: 11, color: C.text2 });
  arrow(s, M + 3.35, 3.59, 4.25, 3.75, { color: HEX.accent3, name: 'fork to child' });
  arrow(s, 4.25, 4.3, M + 3.35, 4.7, { color: HEX.accent3, name: 'answer back', dash: 'dash' });
  // syscall table
  const sx = 7.45;
  const SYS = [
    ['Files', 'open, read, write, pread, close, lseek, fstat, fcntl (F_SETLKW, F_RDLCK, F_WRLCK, F_UNLCK), mkfifo'],
    ['Processes', 'fork, execl, waitpid, getpid, _exit, dup2'],
    ['IPC', 'pipe, named pipe (FIFO)'],
    ['Signals', 'sigaction, setitimer, pause, kill · SIGALRM, SIGUSR1, SIGTERM, SIGPIPE, SIGCHLD'],
    ['Time', 'clock_gettime, time, nanosleep, strftime'],
  ];
  text(s, 'System calls used', { x: sx, y: 1.4, w: 5.3, h: 0.35, fontSize: 16, bold: true });
  s.addTable(SYS.map(([a, c]) => [{ text: a, options: { bold: true } }, { text: c, options: { fontFace: MONO, fontSize: 12 } }]), {
    x: sx, y: 1.85, w: 5.28, colW: [1.25, 4.03], fontSize: 14, color: C.text1, valign: 'middle',
    border: { type: 'solid', pt: 0.75, color: 'DADCE0' }, margin: [0.07, 0.1, 0.07, 0.1], fill: { color: HEX.lt1 },
  });
  card(s, sx, 5.2, 5.28, 1.35, { fill: HEX.dk1, name: 'daemon' });
  text(s, 'sla_daemon', { x: sx + 0.2, y: 5.3, w: 5.0, h: 0.35, fontSize: 15, bold: true, fontFace: MONO, color: '5FE0A0' });
  text(s, 'setitimer → SIGALRM every second: late ticket? raise it one level, write "ESCALATE …" to a FIFO. SIGUSR1 reloads SLAs, SIGTERM exits cleanly.',
    { x: sx + 0.2, y: 5.68, w: 4.9, h: 0.82, fontSize: 13, color: 'FFFFFF' });
  s.addNotes(`Speaker: ${TEAM[2][0]}. Walk down the parent column. At fork the process splits; the child rewires its stdin and stdout to the pipes with dup2 and replaces itself with the shell classifier using execl. The parent writes the text, reads the answer, waits for the child, then takes an fcntl write lock on just that 512-byte record. Right: every system call the C programs use.`);

  // ================================================================ 7 · one complaint
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Design' });
  s.addText(`One complaint, step by step: ${(TOTAL_US / 1000).toFixed(0)} ms end to end`, { placeholder: 'title' });
  shot(s, adminTrace, M, 1.4, 4.9 * 1580 / 1690, 4.9, 'Admin screen: the API trace stopped at fork() and execl, with the request body');
  const rows = STEPS.map((st) => [
    { text: st.n, options: { align: 'center', color: HEX.dk2 } },
    { text: st.name, options: { bold: true } },
    { text: st.call, options: { fontFace: MONO, fontSize: 11 } },
    { text: st.us ? Number(st.us).toLocaleString('en-IN') : '—', options: { align: 'right', bold: st.us && Number(st.us) > 10000, color: st.us && Number(st.us) > 10000 ? HEX.accent1 : HEX.dk1 } },
  ]);
  s.addTable([[hdr('#'), hdr('Step'), hdr('System call'), { text: 'µs', options: { bold: true, color: 'FFFFFF', fill: { color: HEX.dk1 }, align: 'right' } }], ...rows], {
    x: 5.6, y: 1.4, w: 7.13, colW: [0.4, 1.85, 3.98, 0.9], rowH: 0.36, fontSize: 12, color: C.text1, valign: 'middle',
    border: { type: 'solid', pt: 0.75, color: 'DADCE0' }, margin: [0.02, 0.06, 0.02, 0.06],
  });
  text(s, [{ text: 'Real timings from triage_worker. ', options: { bold: true, color: C.text1 } }, { text: 'Almost all of the time is step 6: the parent waiting on the pipe while the shell classifier runs. The C parts take microseconds.', options: { color: C.text2 } }],
    { x: 5.6, y: 5.98, w: 7.13, h: 0.6, fontSize: 13 });
  s.addNotes(`Speaker: ${TEAM[2][0]}. This is what the API screen shows live for every complaint. Left: the website at the moment of fork. Right: the same steps from a terminal run, with real microsecond timings. Point at step 6.`);

  // ================================================================ 8 · live demo
  pres.addSection({ title: 'Demo and results' });
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Demo and results' });
  s.addText('Live demo: watch the screens', { placeholder: 'title' });
  const sw = 5.95;
  const sh = sw * 1800 / 2880;
  shot(s, path.join(SCREENS, 'web/W9-store-refund-receipt.png'), M, 1.75, sw, sh, 'Laptop 1: the Kova customer site showing the refund receipt and bank SMS');
  shot(s, path.join(SCREENS, 'web/W7-admin-verdict-queue.png'), W - M - sw, 1.75, sw, sh, 'Laptop 2: the admin screen with the P1 verdict and the queue');
  text(s, 'Laptop 1  ·  customer site  ·  /store', { x: M, y: 1.35, w: sw, h: 0.35, fontSize: 14, bold: true, color: C.text2 });
  text(s, 'Laptop 2  ·  API + Desk  ·  /admin', { x: W - M - sw, y: 1.35, w: sw, h: 0.35, fontSize: 14, bold: true, color: C.text2 });
  const beats = [['Hero story', 'Riya buys headphones, is charged twice, complains. P1 → reply → refund once → resolved, 5 stars.'], ['Audience', 'Scan the QR and send a complaint. It is classified live, joins the queue and gets a desk reply.'], ['Rush hour', 'Six complaints in three seconds; P0 goes first. Unanswered ones are escalated by sla_daemon on stage.']];
  beats.forEach(([h, b], i) => {
    const x = M + i * 4.1;
    numDot(s, i + 1, x, 5.65, 0.42);
    text(s, h, { x: x + 0.55, y: 5.65, w: 3.3, h: 0.42, fontSize: 17, bold: true, valign: 'middle' });
    text(s, b, { x: x + 0.55, y: 6.08, w: 3.35, h: 0.75, fontSize: 13, color: C.text2 });
  });
  s.addNotes(`Speaker: ${TEAM[3][0]} (demo driver). Switch to the laptops now and follow docs/REHEARSAL.md. Live site: ${LIVE_URL}. Laptop 1 opens /store first, laptop 2 opens /admin?room=live, then press Play. Fallback if the network fails: the second tab with /stage?replay=1.`);

  // ================================================================ 9 · results
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Demo and results' });
  s.addText('Results and testing', { placeholder: 'title' });
  s.addChart(pres.ChartType.bar, [{ name: 'Hold-out accuracy', labels: ACC.map((a) => a.cls[0].toUpperCase() + a.cls.slice(1)), values: ACC.map((a) => a.pct) }], {
    x: M, y: 1.4, w: 6.3, h: 4.6, barDir: 'bar', chartColors: [HEX.accent1],
    showTitle: true, title: `Hold-out accuracy by category (overall ${ACC_ALL} %)`, titleFontSize: 14, titleColor: HEX.dk1, titleFontFace: '+mn-lt',
    showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 12, dataLabelColor: HEX.dk1, dataLabelFormatCode: '0"%"', dataLabelFontFace: '+mn-lt',
    valAxisMinVal: 0, valAxisMaxVal: 100, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' },
    catAxisLabelColor: HEX.dk1, catAxisLabelFontSize: 13, catAxisLabelFontFace: '+mn-lt', catAxisOrientation: 'maxMin', showLegend: false, barGapWidthPct: 60,
  });
  const allTests = SHELL_T + ENGINE_T + API_T + BROWSER_T + SMOKE_T;
  const stats = [
    [`${allTests}/${allTests}`, 'automated checks pass', `shell ${SHELL_T} · C engine ${ENGINE_T} · API ${API_T} · browser ${BROWSER_T} · smoke ${SMOKE_T}`],
    [`${(TOTAL_US / 1000).toFixed(0)} ms`, 'to classify and store a complaint', 'triage_worker, measured per step'],
    ['100/100', 'concurrent writers, no torn records', 'fcntl record locks (test_store)'],
    ['1 refund', 'even when clicked twice', 'second click: exit 4, "already refunded"'],
  ];
  stats.forEach(([big, label, sub], i) => {
    const x = 7.2 + (i % 2) * 2.85;
    const y = 1.4 + Math.floor(i / 2) * 2.35;
    card(s, x, y, 2.65, 2.15, { name: `stat ${i + 1}` });
    text(s, big, { x: x + 0.2, y: y + 0.2, w: 2.3, h: 0.7, fontSize: 32, bold: true, color: C.accent1 });
    text(s, label, { x: x + 0.2, y: y + 0.92, w: 2.3, h: 0.6, fontSize: 14, bold: true });
    text(s, sub, { x: x + 0.2, y: y + 1.5, w: 2.3, h: 0.6, fontSize: 11, color: C.text2 });
  });
  text(s, 'All tests pass on macOS and Debian 12 (gcc 12.2). Template data makes accuracy an upper bound for real complaints.', { x: M, y: 6.2, w: W - 2 * M, h: 0.4, fontSize: 13, color: C.text2 });
  s.addNotes(`Speaker: ${TEAM[3][0]}. Accuracy: ${ACC.map((a) => `${a.cls} ${a.pct}%`).join(', ')}. Product is the weakest class because product complaints share words with delivery and refund. Be honest that synthetic data is easier than real complaints.`);

  // ================================================================ 10 · conclusion
  pres.addSection({ title: 'Close' });
  s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Close' });
  s.addText('What we learned, and what comes next', { placeholder: 'title' });
  const learned = [
    ['Unix pieces compose', 'A shell pipeline became a classifier; C system calls turned it into a safe service many people use at once.'],
    ['Concurrency needs locks', 'fcntl record locks kept 100 parallel writers and double-clicked refunds correct.'],
    ['Signals keep background work simple', 'One SIGALRM tick and a FIFO drive every escalation.'],
  ];
  text(s, 'What we learned', { x: M, y: 1.4, w: 6.8, h: 0.4, fontSize: 18, bold: true });
  learned.forEach(([h, b], i) => {
    const y = 1.9 + i * 1.05;
    numDot(s, i + 1, M, y, 0.42);
    text(s, h, { x: M + 0.6, y, w: 6.2, h: 0.36, fontSize: 16, bold: true });
    text(s, b, { x: M + 0.6, y: y + 0.38, w: 6.2, h: 0.6, fontSize: 14, color: C.text2 });
  });
  text(s, 'Future scope', { x: M, y: 5.15, w: 6.8, h: 0.4, fontSize: 18, bold: true });
  text(s, 'A real database and user accounts  ·  email and SMS notifications  ·  complaints in Kannada and Hindi', { x: M, y: 5.58, w: 6.8, h: 0.7, fontSize: 14, color: C.text2 });
  card(s, 8.2, 1.4, 4.53, 5.25, { fill: HEX.lt2, name: 'qr card' });
  s.addImage({ path: qr, x: 8.97, y: 1.6, w: 3.0, h: 3.0, altText: `QR code: ${LIVE_URL}/live` });
  text(s, 'Scan: send a complaint to the live demo', { x: 8.4, y: 4.7, w: 4.13, h: 0.4, fontSize: 15, bold: true, align: 'center' });
  text(s, 'triageos-kvpw.onrender.com/live', { x: 8.4, y: 5.1, w: 4.13, h: 0.35, fontSize: 13, fontFace: MONO, align: 'center', color: C.text2 });
  text(s, 'github.com/Vikhyath-thelazycoder/triageos', { x: 8.4, y: 5.45, w: 4.13, h: 0.35, fontSize: 12, fontFace: MONO, align: 'center', color: C.text2, hyperlink: { url: REPO_URL } });
  text(s, 'Thank you', { x: 8.4, y: 5.85, w: 4.13, h: 0.6, fontSize: 28, bold: true, align: 'center', color: C.accent1 });
  s.addNotes(`Speaker: ${TEAM[3][0]}. Three lessons, then future scope. Leave this slide up during questions so the audience can keep scanning the QR code.`);

  await pres.writeFile({ fileName: OUT });
  // pptxgenjs cannot write theme colours; the pptx skill's applyTheme does (PPTX_SKILL=<skill dir>)
  if (process.env.PPTX_SKILL) await require(path.join(process.env.PPTX_SKILL, 'scripts/apply_theme.js')).applyTheme(OUT, THEME);
  else console.warn('PPTX_SKILL not set: scheme colours fall back to the Office palette');
  console.log(`wrote ${OUT}`);
}

build().catch((e) => { console.error(e); process.exit(1); });
