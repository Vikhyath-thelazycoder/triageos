// API screen (/pipeline): replays each real trace from the gateway one step at a time:
// the step list builds itself, the system call is typed out, the µs counter runs up to
// the measured value. Above it the 3D core moves the packet; below it, event_tail.
import gsap from 'gsap';
import { on } from '../lib/bus';
import { createCore } from '../lib/core3d';
import { createPane, type Ctx, type Pane } from '../lib/pane';
import type { Message, Priority, Ticket, Trace, TraceStep } from '../lib/types';
import { $, $$, PC, PRIS, chip, clean, el, esc, inr, reducedMotion, sleep } from '../lib/util';

type Dir = 'in' | 'out' | 'sys';
const DIR: Record<Trace['kind'], Dir> = { complaint: 'in', reply: 'out', refund: 'out', resolve: 'out', escalation: 'sys' };

export function mountPipeline(ctx: Ctx): Pane {
  const pane = createPane('pipeline', location.pathname === '/admin' ? 1 : 2, 'API', 'Waiting for a request');
  pane.el.classList.add('pane-pipeline');
  pane.body.innerHTML = `
    <div class="core"><div class="call mono" aria-live="polite">idle</div>
      <div class="legend" aria-hidden="true">${PRIS.map((p) => `<span><i style="background:${PC[p]}"></i>${p}</span>`).join('')}</div></div>
    <div class="flow" aria-label="Direction of the current call"><span class="fn" data-n="0">Customer</span><span class="ft"><i></i></span><span class="fn" data-n="1">API</span><span class="ft"><i></i></span><span class="fn" data-n="2">Desk</span></div>
    <div class="pbody">
      <ol class="steps" aria-label="Steps of the current call"><li class="idle">Steps appear here one by one when a call arrives.</li></ol>
      <div class="side">
        <div class="box bx-req" hidden><h4>Request</h4><pre></pre></div>
        <div class="box bx-dec" hidden><h4>Decision</h4><div class="verdict"></div><div class="bars"></div><div class="reasons"></div></div>
        <div class="box bx-res" hidden><h4>Response</h4><pre></pre></div>
      </div>
    </div>
    <div class="term mono" aria-label="Live terminal: event_tail on events.log"></div>`;
  const core = createCore($('.core', pane.el)!);
  const stepsEl = $('.steps', pane.el)!;
  const term = $('.term', pane.el)!;
  const call = $('.call', pane.el)!;
  const RM = reducedMotion();

  const tickets = new Map<string, Ticket>();
  const lastAgent = new Map<string, Message>();
  const refunds = new Map<string, { amount: number; reference: string }>();
  let speed = 1;
  let queue = 0;
  on('ticket.created', (t) => tickets.set(t.id, t));
  on('ticket.updated', (t) => tickets.set(t.id, t));
  on('message', (m) => { if (m.from === 'agent') lastAgent.set(m.ticket_id, m); });
  on('refund', (r) => refunds.set(r.ticket_id, r));
  on('scenario.step', (s) => { speed = s.speed || speed; });
  on('speed', (s) => { speed = s.speed; });

  // ---- terminal ----
  function log(text: string, cls = '') {
    const d = el('div', cls);
    d.textContent = text;
    term.append(d);
    while (term.children.length > 150) term.firstChild!.remove();
    term.scrollTop = term.scrollHeight;
  }
  log('$ ./bin/event_tail $DATA_DIR/events.log', 's');
  on('log', ({ line }) => {
    const [epoch, , type, id, detail] = line.split('\t');
    const t = new Date(Number(epoch) * 1000).toTimeString().slice(0, 8);
    const name = Number(id) > 0 ? `TKT-${1000 + Number(id)}` : '-';
    log(`${t}  ${(type || '').padEnd(17)} ${name.padEnd(9)} ${detail || ''}`, /escalat/.test(type) ? 'w' : /created|resolve|refund/.test(type) ? 'c' : '');
  });

  // ---- flow strip ----
  let flowTl: gsap.core.Timeline | null = null;
  const fns = $$('.fn', pane.el);
  const dots = $$('.ft i', pane.el);
  function setFlow(dir: Dir) {
    flowTl?.kill();
    fns.forEach((e) => e.classList.remove('lit', 'got'));
    dots.forEach((d) => gsap.set(d, { opacity: 0, left: '0%' }));
    const order = dir === 'in' ? [0, 1, 2] : dir === 'out' ? [2, 1, 0] : [1, 2];
    fns[order[0]].classList.add('lit');
    if (RM) { order.forEach((i) => fns[i].classList.add('lit')); return; }
    flowTl = gsap.timeline({ repeat: -1, repeatDelay: 0.25 });
    for (let k = 0; k < order.length - 1; k++) {
      const a = order[k];
      const b = order[k + 1];
      const fwd = b > a;
      flowTl.fromTo(dots[Math.min(a, b)], { left: fwd ? '0%' : '100%', opacity: 1 }, { left: fwd ? '100%' : '0%', duration: 0.7, ease: 'power1.inOut', onComplete: () => fns[b].classList.add('lit') })
        .set(dots[Math.min(a, b)], { opacity: 0 });
    }
  }
  function endFlow(dir: Dir) {
    flowTl?.kill();
    dots.forEach((d) => gsap.set(d, { opacity: 0 }));
    fns.forEach((e) => e.classList.add('lit'));
    const last = fns[dir === 'out' ? 0 : 2];
    last.classList.add('got');
    if (!RM) gsap.fromTo(last, { scale: 1.25 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' });
  }

  // ---- side boxes ----
  const box = (k: string) => $(`.bx-${k}`, pane.el)!;
  function show(k: string, title?: string) {
    const b = box(k);
    if (title) b.querySelector('h4')!.textContent = title;
    if (b.hidden) {
      b.hidden = false;
      if (!RM) gsap.from(b, { opacity: 0, y: 14, duration: 0.4, ease: 'power2.out' });
    }
  }
  async function printJson(k: string, obj: unknown, fast: boolean) {
    const pre = box(k).querySelector('pre')!;
    pre.textContent = '';
    for (const line of JSON.stringify(obj, null, 2).split('\n')) {
      pre.textContent += (pre.textContent ? '\n' : '') + line;
      if (!fast && !RM) await sleep(35 / speed);
    }
  }
  function bars(scores: Record<string, number>) {
    show('dec');
    const ord = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    $('.verdict', pane.el)!.innerHTML = ord.length ? `<span class="tagx">${esc(ord[0][0])} · ${Math.round(ord[0][1] * 100)}%</span>` : '';
    $('.bars', pane.el)!.innerHTML = ord.map(([k, v]) => `<div class="bar"><span>${esc(k)}</span><div><i data-w="${(v * 100).toFixed(1)}"></i></div><span>${Math.round(v * 100)}%</span></div>`).join('');
    $$('.bars i', pane.el).forEach((i, n) => gsap.to(i, { width: `${i.dataset.w}%`, duration: RM ? 0 : 0.7, delay: RM ? 0 : n * 0.08, ease: 'power2.out' }));
  }
  function verdict(t: Ticket) {
    show('dec');
    $('.verdict', pane.el)!.innerHTML = `${chip(t.priority)}<span class="tagx">${esc(t.category)}</span><span class="tagx">${esc(t.severity)}</span><span class="tagx">→ ${esc(t.team)}</span><span class="tagx">${Math.round(t.confidence * 100)}%</span>`;
    $('.reasons', pane.el)!.textContent = t.reasons.length ? `Why: ${t.reasons.join(' · ')}` : '';
    if (!RM) gsap.from($('.verdict .chip', pane.el), { scale: 0, duration: 0.5, ease: 'back.out(2.5)' });
  }

  // ---- the player ----
  const typeText = (e: HTMLElement, text: string, d: number) => {
    const o = { n: 0 };
    return gsap.to(o, { n: text.length, duration: RM ? 0 : d, ease: 'none', onUpdate: () => { e.textContent = text.slice(0, Math.round(o.n)); } })
      .then(() => { e.textContent = text; });
  };
  const ticketOf = (tr: Trace) => {
    for (const s of tr.steps) {
      const m = /TKT-\d+/.exec(`${s.detail || ''} ${s.call || ''}`);
      if (m) return m[0];
    }
    return null;
  };

  function request(tr: Trace, id: string | null) {
    const t = id ? tickets.get(id) : undefined;
    switch (tr.kind) {
      case 'complaint': return { room: ctx.room, text: t?.hidden ? '[hidden by the director]' : clean(t?.text), customer: t?.hidden ? '…' : clean(t?.customer), order_id: t?.order_id };
      case 'reply': return { room: ctx.room, text: (id && lastAgent.get(id)?.text) || '…' };
      case 'refund': { const r = id ? refunds.get(id) : undefined; return { room: ctx.room, ticket_id: id, amount: r?.amount, order_id: t?.order_id, reason: 'duplicate debit' }; }
      case 'resolve': return { room: ctx.room, status: 'resolved' };
      default: return null;
    }
  }
  function response(tr: Trace, id: string | null): [string, unknown] {
    const t = id ? tickets.get(id) : undefined;
    switch (tr.kind) {
      case 'complaint': return ['201 Created', t ? { id: t.id, category: t.category, severity: t.severity, priority: t.priority, team: t.team, confidence: t.confidence, due_in_s: t.due - t.created } : {}];
      case 'reply': return ['201 Delivered to customer ✓', { ticket_id: id, from: 'agent', delivered: true }];
      case 'refund': { const r = id ? refunds.get(id) : undefined; return ['200 Refund delivered ✓', { status: 'refunded', amount: r ? inr(r.amount) : undefined, reference: r?.reference }]; }
      case 'resolve': return ['200 Resolved ✓', { id, status: 'resolved' }];
      default: return ['Escalated', { id, signal: 'SIGALRM' }];
    }
  }

  async function play(tr: Trace) {
    const fast = queue > 1 || speed >= 3;
    const dir = DIR[tr.kind];
    const id = ticketOf(tr);
    const first = tr.steps[0]?.detail || '';
    const m = /^(GET|POST|PATCH|PUT|DELETE) (\S+)/.exec(first);
    call.innerHTML = m ? `<em>${m[1]}</em>${esc(m[2])}` : `<em>SIGALRM</em>sla_daemon`;
    if (!RM) gsap.fromTo(call, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.4 });
    log(m ? `$ ${m[1]} ${m[2]}` : `$ kill -ALRM  # sla tick: ${id}`, 's');
    pane.caption(tr.kind === 'complaint' ? 'A complaint arrives: watch it go through the engine'
      : tr.kind === 'escalation' ? `SLA ran out: sla_daemon escalates ${id}` : `Desk ${tr.kind === 'reply' ? 'reply' : tr.kind} travels back to the customer`);
    ctx.focus('pipeline');
    setFlow(dir);
    stepsEl.innerHTML = '';
    for (const k of ['req', 'res']) box(k).hidden = true;
    box('res').classList.remove('dlv');
    if (tr.kind === 'complaint' || tr.kind === 'escalation') {
      box('dec').hidden = true;
      $('.verdict', pane.el)!.innerHTML = '';
      $('.bars', pane.el)!.innerHTML = '';
      $('.reasons', pane.el)!.textContent = '';
    }
    // ticket.created / refund follow their trace by a few ms
    for (let i = 0; id && (!tickets.has(id) || (tr.kind === 'refund' && !refunds.has(id))) && i < 20; i++) await sleep(25);
    const req = request(tr, id);
    if (req) { show('req', m ? `Request · ${m[1]} ${m[2]}` : 'Request'); printJson('req', req, true); }
    const t = id ? tickets.get(id) : undefined;
    if (dir === 'out' && t) core.packetOut(t.priority);
    if (tr.kind === 'escalation' && t) core.flash(t.priority);

    for (const s of tr.steps) {
      const deliver = /^Deliver|^Delivered/.test(s.name);
      const li = el('li', `st cur${deliver ? ' dl' : ''}`,
        `<span class="dot">${deliver ? '✓' : s.n}</span><div><b>${esc(s.name)} <small class="where">${esc(s.where)}</small></b><code></code>${s.detail ? `<small class="det">${esc(s.detail)}</small>` : ''}</div><span class="us">${s.us !== undefined ? '0 µs' : ''}</span>`);
      stepsEl.append(li);
      stepsEl.scrollTop = stepsEl.scrollHeight;          // scroll the list only, never the page
      if (!RM && !fast) gsap.from(li, { opacity: 0, x: -24, duration: 0.35, ease: 'power3.out' });
      if (s.us !== undefined) {
        const o = { v: 0 };
        const us = li.querySelector('.us')!;
        gsap.to(o, { v: s.us, duration: fast || RM ? 0 : 0.6, ease: 'power1.out', onUpdate: () => { us.textContent = `${Math.round(o.v).toLocaleString('en-IN')} µs`; } });
      }
      stepHooks(s, tr, t);
      const code = s.call ? s.call + (s.ret !== undefined ? `  → ${s.ret}` : '') : '';
      await typeText(li.querySelector('code')!, code, fast ? 0 : Math.min(0.7, code.length * 0.012) / speed);
      await sleep(fast ? 60 : 380 / speed);
      li.classList.remove('cur');
      li.classList.add('done');
      if (!RM && !fast) gsap.fromTo(li.querySelector('.dot'), { scale: 1.35 }, { scale: 1, duration: 0.35, ease: 'back.out(3)' });
    }
    endFlow(dir);
    const [title, body] = response(tr, id);
    show('res', `Response · ${title}`);
    if (dir === 'out' || tr.kind === 'complaint') box('res').classList.add('dlv');
    await printJson('res', body, fast);
    const ms = (tr.total_us / 1000).toFixed(1);
    if (tr.kind === 'complaint' && t) pane.caption(`${t.id}: ${t.category} · ${t.severity} → ${t.priority} · ${t.team} in ${ms} ms`);
    else if (tr.kind !== 'escalation') pane.caption(`Delivered to the customer ✓ (${ms} ms)`);
    await sleep(fast ? 100 : 900 / speed);
  }

  function stepHooks(s: TraceStep, tr: Trace, t: Ticket | undefined) {
    if (tr.kind !== 'complaint') return;
    if (s.name === 'Run engine') core.packetIn();
    if (s.name === 'Naive Bayes') bars(s.scores || t?.scores || {});
    if (s.name.startsWith('Rules') && t) { verdict(t); core.drop(t.priority as Priority); }
  }

  let lane: Promise<unknown> = Promise.resolve();
  on('trace', (tr) => {
    queue++;
    lane = lane.then(() => play(tr)).catch((e) => console.error('trace', e)).finally(() => { queue--; });
  });
  on('ticket.escalated', (e) => log(`! SIGALRM  ${e.id} escalated ${e.from} → ${e.to}`, 'w'));
  on('room.reset', () => {
    stepsEl.innerHTML = '<li class="idle">Room reset. Steps appear here when a call arrives.</li>';
    for (const k of ['req', 'dec', 'res']) box(k).hidden = true;
    call.textContent = 'idle';
    fns.forEach((e) => e.classList.remove('lit', 'got'));
    pane.caption('Waiting for a request');
    log('--- room reset ---', 's');
  });
  return pane;
}
