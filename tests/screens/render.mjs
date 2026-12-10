// render.mjs: report screenshots (T-703).
//  1. each terminal transcript docs/screens/terminal/*.txt -> a terminal-window PNG beside it
//  2. the website, driven through the hero story against a real gateway -> docs/screens/web/*.png
// run: make screens   (needs make, web/dist and Playwright's Chromium)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const { chromium } = createRequire(join(ROOT, 'web/package.json'))('playwright');
const TERM = join(ROOT, 'docs/screens/terminal');
const WEB = join(ROOT, 'docs/screens/web');
mkdirSync(WEB, { recursive: true });

// Window titles: what each figure shows (the file name is the figure id)
const TITLES = {
  'A1-train': 'A1 · train.sh: train the Naive Bayes model (hold-out accuracy)',
  'A2-triage': 'A2 · triage.sh: classify complaints read from stdin',
  'A3-submit': 'A3 · submit_complaint.sh: send one complaint to the API (curl)',
  'A4-queue-report': 'A4 · queue_report.sh: queue summary with awk',
  'A5-sla-monitor': 'A5 · sla_monitor.sh: SLA check (shell twin of sla_daemon)',
  'A6-api-health': 'A6 · api_health.sh: endpoint status and latency',
  'A7-rush-hour': 'A7 · rush_hour.sh: 6 background jobs at once, then the queue order',
  'B1-triage-worker': 'B1 · triage_worker: pipe, fork, dup2, execl, waitpid, fcntl, write',
  'B2-concurrent-writers': 'B2 · test_store: 100 forked writers, fcntl record locks',
  'B3-sla-daemon': 'B3 · sla_daemon: SIGALRM tick, FIFO escalation, SIGUSR1 reload, SIGTERM exit',
  'B4-event-tail': 'B4 · event_tail: tail -f written in C',
  'B5-ticketctl': 'B5 · ticketctl: room check, refund lock (exit 4), priority override',
  'T1-make-test': 'Tests · make test: C, shell, engine, API and smoke suites',
};

const MONO = readFileSync(join(ROOT, 'web/node_modules/@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff2')).toString('base64');
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function termHtml(title, text) {
  const body = esc(text.replace(/\s+$/, '')).split('\n')
    .map((l) => (l.startsWith('$ ') ? `<span class="p">$</span> <span class="c">${l.slice(2)}</span>` : l)).join('\n');
  return `<!doctype html><meta charset="utf-8"><style>
    @font-face{font-family:Mono;src:url(data:font/woff2;base64,${MONO})}
    body{margin:0;padding:24px;background:#e9ebef;display:inline-block}
    .w{width:1040px;border-radius:12px;overflow:hidden;box-shadow:0 12px 32px rgba(0,0,0,.22);background:#121317}
    .t{display:flex;align-items:center;gap:7px;padding:10px 14px;background:#24262c;color:#c9ccd3;font:13px system-ui,sans-serif}
    .t i{width:12px;height:12px;border-radius:50%;display:inline-block}.t span{margin-left:10px}
    pre{margin:0;padding:16px 18px 18px;color:#e6e6e1;font:13.5px/1.55 Mono,ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all}
    .p{color:#5fe0a0}.c{color:#fff;font-weight:600}
  </style><div class="w"><div class="t"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>${esc(title)}</span></div><pre>${body}</pre></div>`;
}

const browser = await chromium.launch();
try {
  // ---------------------------------------------------------------- 1. terminal sessions
  const tp = await browser.newPage({ deviceScaleFactor: 2 });
  for (const f of readdirSync(TERM).filter((x) => x.endsWith('.txt')).sort()) {
    const id = f.replace(/\.txt$/, '');
    await tp.setContent(termHtml(TITLES[id] || id, readFileSync(join(TERM, f), 'utf8')));
    await tp.evaluate(() => document.fonts.ready);
    await tp.locator('.w').screenshot({ path: join(TERM, `${id}.png`) });
    console.log(`terminal/${id}.png`);
  }
  await tp.close();

  // ---------------------------------------------------------------- 2. website
  const DATA = mkdtempSync(join(tmpdir(), 'tshots-'));
  const PORT = 21000 + Math.floor(Math.random() * 9000);
  const BASE = `http://127.0.0.1:${PORT}`;
  const gw = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, PUBLIC_DIR: 'web/dist', ADMIN_PIN: '' },
  });
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 50)); }
    const shot = async (page, name, loc) => { await (loc || page).screenshot({ path: join(WEB, `${name}.png`) }); console.log(`web/${name}.png`); };
    const opts = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

    const admin = await browser.newPage(opts);
    await admin.goto(`${BASE}/`);
    await admin.locator('.hero3d canvas, .hero3d svg').first().waitFor();
    await admin.waitForTimeout(1500);
    await shot(admin, 'W1-landing');

    await admin.getByRole('link', { name: 'Open a private room' }).click();
    await admin.waitForURL(/\/admin\?room=/);
    const store = await browser.newPage(opts);
    await store.goto(BASE + await admin.getByRole('link', { name: 'Customer site ↗' }).getAttribute('href'));
    await store.locator('.kfoot').waitFor();
    await store.waitForTimeout(600);
    await shot(store, 'W2-store-home');

    const api = admin.locator('#p-pipeline');
    const desk = admin.locator('#p-desk');
    await desk.getByRole('button', { name: 'Play' }).click();
    await store.locator('.sheet .pin i.on').nth(2).waitFor({ timeout: 30000 });
    await shot(store, 'W3-store-upi-payment');
    await store.locator('.sm').first().waitFor({ timeout: 20000 });
    await shot(store, 'W4-store-paid-bank-sms');
    await store.locator('#kText').waitFor({ timeout: 30000 });
    await store.waitForTimeout(2500);
    await shot(store, 'W5-store-complaint-form');

    await api.locator('.st b', { hasText: 'Spawn classifier' }).waitFor({ timeout: 30000 });
    await admin.waitForTimeout(400);
    await shot(admin, 'W6-admin-trace-fork');
    await api.locator('.verdict .chip', { hasText: 'P1' }).waitFor({ timeout: 30000 });
    await api.locator('.st b', { hasText: 'Store ticket' }).waitFor({ timeout: 30000 });
    await admin.waitForTimeout(800);
    await shot(admin, 'W7-admin-verdict-queue');

    const hint = desk.locator('.sugg button.hint');
    await hint.waitFor({ timeout: 30000 });
    await hint.click();
    await desk.locator('form.crow button[type=submit]').click();
    const refund = desk.locator('.sugg button.hint', { hasText: 'Issue refund' });
    await refund.waitFor({ timeout: 30000 });
    await refund.click();
    await store.locator('.msg.rcpt').waitFor({ timeout: 15000 });
    await api.locator('.st b', { hasText: 'Save reference' }).waitFor({ timeout: 20000 });
    await admin.waitForTimeout(600);
    await shot(admin, 'W8-admin-refund-trace');
    await store.waitForTimeout(1500);
    await shot(store, 'W9-store-refund-receipt');

    const resolve_ = desk.locator('.sugg button.hint', { hasText: 'Resolve ticket' });
    await resolve_.waitFor({ timeout: 30000 });
    await resolve_.click();
    await store.locator('.stars button.on').nth(4).waitFor({ timeout: 20000 });
    await store.waitForTimeout(800);
    await shot(store, 'W10-store-resolved-rated');

    await desk.getByRole('button', { name: 'Rush hour' }).click();
    await admin.waitForFunction(() => document.querySelectorAll('#p-desk .qi').length >= 7, null, { timeout: 20000 });
    await admin.waitForTimeout(3000);
    await shot(admin, 'W11-admin-rush-hour');

    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await phone.goto(`${BASE}/live?${new URL(admin.url()).searchParams}`);
    await phone.getByRole('button', { name: 'Late delivery' }).click();
    await phone.getByRole('button', { name: 'Send' }).click();
    await phone.getByText(/your ticket is TKT-\d+/).waitFor({ timeout: 15000 });
    await shot(phone, 'W12-audience-phone');

    const rep = await browser.newPage(opts);
    await rep.goto(`${BASE}/stage?replay=1`);
    await rep.locator('.r-speed button', { hasText: '3×' }).click();
    await rep.locator('#p-pipeline .verdict .chip', { hasText: 'P1' }).waitFor({ timeout: 30000 });
    await rep.waitForTimeout(1200);
    await shot(rep, 'W13-offline-replay');
  } finally {
    const exited = new Promise((r) => gw.once('exit', r));
    gw.kill('SIGTERM');
    await exited;
    rmSync(DATA, { recursive: true, force: true, maxRetries: 3 });
  }
} finally {
  await browser.close();
}
