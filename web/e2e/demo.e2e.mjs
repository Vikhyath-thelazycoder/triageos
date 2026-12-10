// Browser test (T-503…T-508): the built site against the real gateway and C engine.
// run: cd web && npm run build && npm run e2e      (needs `make` and shell/model/nb.tsv)
// SHOTS=dir saves screenshots of each milestone.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DATA = mkdtempSync(join(tmpdir(), 'te2e-'));
const PORT = 21000 + Math.floor(Math.random() * 9000);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const gw = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, PUBLIC_DIR: 'web/dist', ADMIN_PIN: '2468', SCENARIO_SCALE: '0.5' },
});
let pass = 0;
let fail = 0;
const ok = (name) => { pass++; console.log(`ok   ${name}`); };
const bad = (name, why) => { fail++; console.log(`FAIL ${name}\n     ${why}`); };
async function check(name, fn) {
  try { await fn(); ok(name); } catch (e) { bad(name, e.message.split('\n')[0]); }
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };

for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 50));
}

const browser = await chromium.launch();
const errors = [];
const watch = (page, tag) => {
  page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  // a 403 resource line is Chrome logging the expected live-room PIN challenge
  page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|status of 403/.test(m.text())) errors.push(`${tag}: ${m.text()}`); });
};

try {
  // ---------------------------------------------------------------- landing
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page, 'landing');
  await check('T-502 landing renders title, three entry points and the 3D core', async () => {
    const t0 = Date.now();
    await page.goto(BASE + '/');
    await page.getByRole('heading', { name: 'TriageOS' }).waitFor();
    await page.locator('.hero3d canvas, .hero3d svg').first().waitFor();
    for (const n of ['Start demo', 'Watch a recorded run', 'Join the live room']) await page.getByRole('link', { name: n }).waitFor();
    if (Date.now() - t0 > 3000) throw new Error(`took ${Date.now() - t0} ms`);
  });
  await page.waitForTimeout(800);
  await shot(page, '01-landing');

  // ---------------------------------------------------------------- two laptops: admin (API + Desk) and the customer site
  await page.getByRole('link', { name: 'Open a private room' }).click();     // keeps this run's room to itself
  await page.waitForURL(/\/admin\?room=[a-z0-9]{10}/);
  const api = page.locator('#p-pipeline');
  const desk = page.locator('#p-desk');
  const shop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(shop, 'store');
  const store = shop.locator('#p-store');
  await check('admin page: API + Desk side by side; nav links to the customer site and audience only', async () => {
    await api.waitFor();
    await desk.waitFor();
    if (await page.locator('#p-store').count()) throw new Error('customer screen is on the admin page');
    const names = (await page.locator('nav.links a').allTextContents()).map((t) => t.trim());
    if (names.join('|') !== 'Customer site ↗|Audience ↗') throw new Error(`nav: ${names.join(', ')}`);
    const href = await page.getByRole('link', { name: 'Customer site ↗' }).getAttribute('href');
    await shop.goto(BASE + href);
  });
  await check('customer site is a full-page store: no TriageOS bar, header, products, footer', async () => {
    await store.locator('.kh .lg').waitFor();
    if (await shop.locator('header.top').count()) throw new Error('TriageOS bar shown on the store');
    await store.locator('.pc').nth(5).waitFor();
    await store.locator('.kfoot').waitFor();
    const w = await store.locator('.kv').evaluate((e) => e.clientWidth);
    if (w < 1400) throw new Error(`store is ${w}px wide, not full window`);
  });
  await shot(shop, '01b-store-home');
  await page.waitForTimeout(500);
  await desk.getByRole('button', { name: 'Play' }).click();

  await check('T-503 ghost customer buys the headphones (UPI) and gets two bank SMS', async () => {
    await store.getByText('Payment successful').waitFor({ timeout: 20000 });
    await store.locator('.sm').first().waitFor({ timeout: 8000 });
  });
  await shot(page, '02-paid'); await shot(shop, '02-paid-store');

  await check('T-504 API screen plays the real trace: fork, Naive Bayes bars, P1 verdict, Store ticket', async () => {
    await api.locator('.st b', { hasText: 'Spawn classifier' }).waitFor({ timeout: 40000 });
    await api.locator('.bars .bar').first().waitFor({ timeout: 15000 });
    await api.locator('.verdict .chip', { hasText: 'P1' }).waitFor({ timeout: 15000 });
    await api.locator('.st b', { hasText: 'Store ticket' }).waitFor({ timeout: 15000 });
    const code = await api.locator('.st code').allTextContents();
    if (!code.some((c) => c.includes('fork()'))) throw new Error('no fork() call typed out');
  });
  await shot(page, '03-pipeline');

  await check('T-505 ticket lands at the top of the queue with a P1 chip and an SLA ring', async () => {
    await desk.locator('.qi .chip', { hasText: 'P1' }).first().waitFor({ timeout: 10000 });
    await desk.locator('.qi .ring').first().waitFor();
    await desk.getByText('Riya Sharma · Charged twice').first().waitFor();
  });

  await check('T-505 desk highlights the reply; sending it reaches the customer, who answers', async () => {
    const hint = desk.locator('.sugg button.hint');
    await hint.waitFor({ timeout: 20000 });
    await hint.click();
    await desk.locator('form.crow button[type=submit]').click();
    await store.locator('.msg.them', { hasText: 'refunding the extra one' }).waitFor({ timeout: 10000 });
    await desk.locator('.dm.cu', { hasText: 'lot of money' }).waitFor({ timeout: 20000 });
  });
  await shot(page, '04-reply'); await shot(shop, '04-reply-store');

  await check('T-505 refund ₹2,499 -> receipt on the customer screen + refund trace', async () => {
    const hint = desk.locator('.sugg button.hint', { hasText: 'Issue refund ₹2,499' });
    await hint.waitFor({ timeout: 15000 });
    await hint.click();
    await store.locator('.msg.rcpt', { hasText: '₹2,499 refunded' }).waitFor({ timeout: 10000 });
    await api.locator('.st b', { hasText: 'Bank refund call' }).waitFor({ timeout: 20000 });
  });
  await shot(page, '05-refund'); await shot(shop, '05-refund-store');

  await check('T-505 resolve flows to the customer, who rates 5 stars; CSAT updates', async () => {
    const hint = desk.locator('.sugg button.hint', { hasText: 'Resolve ticket' });
    await hint.waitFor({ timeout: 20000 });
    await hint.click();
    await store.locator('.tstat.done').waitFor({ timeout: 10000 });
    await desk.getByText('rated 5★').first().waitFor({ timeout: 20000 });
    await desk.locator('.m-csat', { hasText: '5.0★' }).waitFor();
    await store.locator('.stars button.on').nth(4).waitFor({ timeout: 10000 });
  });
  await shot(page, '06-resolved'); await shot(shop, '06-resolved-store');

  await check('T-404 live terminal shows event_tail lines from the C engine', async () => {
    await api.locator('.term div', { hasText: 'ticket.created' }).first().waitFor({ timeout: 5000 });
    await api.locator('.term div', { hasText: 'ticket.resolve' }).first().waitFor({ timeout: 5000 });
  });

  // ---------------------------------------------------------------- rush hour re-sorts the queue
  await check('T-505 rush hour: 6 more tickets, queue sorted P0 first', async () => {
    await desk.getByRole('button', { name: 'Rush hour' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#p-desk .qi').length >= 7, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const chips = await desk.locator('.qi:not(.res) .chip').allTextContents();
    const sorted = [...chips].sort();
    if (chips.join() !== sorted.join()) throw new Error(`queue order ${chips.join(' ')}`);
    if (chips[0] !== 'P0') throw new Error(`top is ${chips[0]}`);
  });
  await shot(page, '07-rush');
  const room = new URL(page.url()).searchParams.get('room');

  // ---------------------------------------------------------------- audience phone
  const phone = await browser.newPage({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  watch(phone, 'live');
  await check('T-506 /live on a 360 px phone: no sideways scroll; sending shows the ticket id', async () => {
    await phone.goto(`${BASE}/live?room=${room}`);
    await phone.getByRole('button', { name: 'Late delivery' }).click();
    await phone.getByRole('button', { name: 'Send' }).click();
    await phone.getByText(/your ticket is TKT-\d+/).waitFor({ timeout: 8000 });
    const w = await phone.evaluate(() => document.documentElement.scrollWidth);
    if (w > 360) throw new Error(`page is ${w}px wide`);
  });
  await shot(phone, '08-live-phone');
  await check('T-506 the audience ticket appears on the Stage desk', async () => {
    await desk.getByText('Audience · Late delivery').first().waitFor({ timeout: 8000 });
  });
  await check('audience ticket gets the desk auto-reply: traced on the API screen, shown on the phone', async () => {
    await phone.locator('.lchat .lm.ag', { hasText: 'courier' }).waitFor({ timeout: 15000 });
    await phone.locator('.lchat .lst', { hasText: 'Replied' }).waitFor({ timeout: 5000 });
    await api.locator('.st', { hasText: 'Auto-reply' }).first().waitFor({ timeout: 20000 });
  });
  await shot(phone, '08b-live-phone-reply');
  await check('SECURITY abusive audience text is masked on the Stage; the director can hide a ticket', async () => {
    await phone.goto(`${BASE}/live?room=${room}`);
    await phone.locator('#ltext').fill('This shitty courier lost my parcel and nobody answers the phone');
    await phone.locator('#lname').fill('Prankster');
    await phone.getByRole('button', { name: 'Send' }).click();
    const id = (await phone.getByText(/your ticket is TKT-\d+/).textContent()).match(/TKT-\d+/)[0];
    await desk.locator(`.qi[data-id="${id}"]`).click();
    await desk.locator('.tm').getByText('This s••••• courier lost my parcel').waitFor({ timeout: 8000 });
    if (await desk.locator('.tm').getByText('shitty').count()) throw new Error('raw word on screen');
    await desk.getByRole('button', { name: 'Hide' }).click();
    await desk.locator('.tm').getByText('Hidden from the screens by the director').waitFor({ timeout: 5000 });
    await desk.locator(`.qi[data-id="${id}"]`).getByText('Hidden ticket').waitFor();
    await desk.getByRole('button', { name: 'Show' }).click();
    await desk.getByRole('button', { name: 'Hide' }).waitFor({ timeout: 5000 });
  });

  // ---------------------------------------------------------------- small screens, reduced motion, keyboard
  const small = await browser.newPage({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' });
  watch(small, 'stage-360');
  await check('T-508 admin at 360 px: tabs, one pane, no sideways scroll (reduced motion)', async () => {
    await small.goto(`${BASE}/admin?room=${room}`);
    await small.getByRole('tab', { name: 'Desk' }).click();
    await small.locator('#p-desk.show .qi').first().waitFor({ timeout: 8000 });
    const w = await small.evaluate(() => document.documentElement.scrollWidth);
    if (w > 360) throw new Error(`page is ${w}px wide`);
    const shown = await small.locator('.pane.show').count();
    if (shown !== 1) throw new Error(`${shown} panes visible`);
  });
  await shot(small, '09-admin-360');
  await check('T-508 keyboard: 1/2 switch panes on the admin page', async () => {
    await small.locator('body').click({ position: { x: 5, y: 5 } });
    await small.keyboard.press('2');
    await small.locator('#p-desk.show').waitFor();
    await small.keyboard.press('1');
    await small.locator('#p-pipeline.show').waitFor();
  });

  await check('Start demo opens the live room; a phone on plain /live lands on that admin screen', async () => {
    const a = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    watch(a, 'start-demo');
    await a.goto(BASE + '/');
    await a.getByRole('link', { name: 'Start demo' }).click();
    await a.waitForURL((u) => u.pathname === '/admin');
    await a.locator('.roomtag', { hasText: 'live room' }).waitFor();
    const ph = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    watch(ph, 'live-plain');
    await ph.goto(BASE + '/live');
    await ph.getByRole('button', { name: 'Wrong item' }).click();
    await ph.getByRole('button', { name: 'Send' }).click();
    const id = (await ph.getByText(/your ticket is TKT-\d+/).textContent()).match(/TKT-\d+/)[0];
    await a.locator(`#p-desk .qi[data-id="${id}"]`).waitFor({ timeout: 8000 });
    await a.locator('#p-pipeline .call', { hasText: '/api/complaints' }).waitFor({ timeout: 8000 });
    await ph.locator('.lchat .lm.ag').waitFor({ timeout: 15000 });
    await ph.close();
    await a.close();
  });

  await check('T-506 live room: director controls ask for the PIN', async () => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    watch(p, 'live-room');
    await p.goto(`${BASE}/desk?room=live`);
    await p.getByRole('button', { name: 'Reset' }).waitFor();
    p.once('dialog', (d) => d.accept());
    await p.getByRole('button', { name: 'Reset' }).click();
    await p.getByRole('heading', { name: 'Director PIN' }).waitFor({ timeout: 5000 });
    await p.locator('dialog.pind input').fill('2468');
    await p.getByRole('button', { name: 'Unlock' }).click();
    await p.locator('.cap span', { hasText: 'Room reset' }).waitFor({ timeout: 5000 });
    await p.close();
  });

  await check('T-507 offline replay: /stage?replay=1 tells the whole story from static files, no API', async () => {
    // static host only: every /api call fails, as it would with the gateway down
    const DIST = join(ROOT, 'web/dist');
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };
    const apiHits = [];
    const st = createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname.startsWith('/api/')) { apiHits.push(u.pathname); res.writeHead(503); return res.end(); }
      let f = join(DIST, normalize(u.pathname));
      if (!f.startsWith(DIST) || !existsSync(f) || !extname(f)) f = join(DIST, 'index.html');
      res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' });
      res.end(readFileSync(f));
    });
    await new Promise((r) => st.listen(0, '127.0.0.1', r));
    try {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      watch(p, 'replay');
      await p.goto(`http://127.0.0.1:${st.address().port}/stage?replay=1`);
      await p.locator('.replaytag', { hasText: 'Replay of a real run recorded on' }).waitFor();
      await p.locator('.r-speed button', { hasText: '3×' }).click();
      await p.locator('#p-store').getByText('Payment successful').waitFor({ timeout: 20000 });
      await p.locator('#p-pipeline .verdict .chip', { hasText: 'P1' }).waitFor({ timeout: 20000 });
      await p.locator('#p-store').getByText('refunded').first().waitFor({ timeout: 20000 });
      await p.locator('#p-store').getByText('Resolved').first().waitFor({ timeout: 20000 });
      await p.locator('.r-pause', { hasText: 'Done' }).waitFor({ timeout: 20000 });
      await shot(p, '10-replay-done');
      await p.close();
      if (apiHits.length) throw new Error(`replay called the API: ${[...new Set(apiHits)].join(', ')}`);
    } finally {
      st.close();
    }
  });

  await check('T-702 every route at 1440 / 720 / 390 px: renders, no sideways scroll, no console errors', async () => {
    const routes = ['/', `/admin?room=${room}`, `/store?room=${room}`, `/stage?room=${room}`, `/pipeline?room=${room}`, `/desk?room=${room}`, `/live?room=${room}`, '/stage?replay=1'];
    const bad = [];
    for (const width of [1440, 720, 390]) {
      const p = await browser.newPage({ viewport: { width, height: width > 500 ? 900 : 844 } });
      watch(p, `w${width}`);
      for (const r of routes) {
        await p.goto(BASE + r);
        await p.locator('main, .app').first().waitFor();
        await p.waitForTimeout(700);
        const w = await p.evaluate(() => document.documentElement.scrollWidth);
        if (w > width) bad.push(`${r} at ${width}px is ${w}px wide`);
      }
      await p.close();
    }
    if (bad.length) throw new Error(bad.join('; '));
  });

  await check('no uncaught errors in any page', async () => {
    if (errors.length) throw new Error(errors.slice(0, 3).join(' | '));
  });
} finally {
  await browser.close();
  const exited = new Promise((r) => gw.once('exit', r));
  gw.kill('SIGTERM');
  await exited;
  rmSync(DATA, { recursive: true, force: true, maxRetries: 3 });
}
console.log(`\nbrowser tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
