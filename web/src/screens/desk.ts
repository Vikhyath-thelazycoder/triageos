// Desk screen (/desk): the agent's queue (priority, then SLA left), the ticket thread with
// suggested replies, refund and resolve, and the Director panel that drives scenarios.
import gsap from 'gsap';
import qrcode from 'qrcode-generator';
import { ApiError, api } from '../lib/api';
import { emit, on } from '../lib/bus';
import { CAST, REPLIES, TITLE, refundAmount } from '../lib/kova';
import { createPane, type Ctx, type Pane } from '../lib/pane';
import type { Message, Ticket } from '../lib/types';
import { $, $$, PC, PRIS, chip, clean, clock, el, esc, inr, now, prioNum, reducedMotion } from '../lib/util';

export function mountDesk(ctx: Ctx): Pane {
  const pane = createPane('desk', location.pathname === '/admin' ? 2 : 3, 'Desk', location.pathname === '/admin' ? 'Open the customer site first, then press Play' : 'Queue sorted by priority, then time left');
  pane.el.classList.add('pane-desk');
  pane.body.innerHTML = `
    <div class="dir" aria-label="Director controls">
      <select class="d-scen" aria-label="Scenario"></select>
      <button class="btn pri d-play">Play</button>
      <button class="btn d-step" title="One step (N)">Step</button>
      <button class="btn d-stop">Stop</button>
      <div class="seg d-speed" role="group" aria-label="Speed">${[0.5, 1, 2, 3].map((s) => `<button data-s="${s}" aria-pressed="${s === 1}">${s === 0.5 ? '½' : s}×</button>`).join('')}</div>
      <button class="btn d-rush">Rush hour</button>
      <button class="btn d-reset">Reset</button>
      <button class="btn d-qr" title="Audience link">QR</button>
    </div>
    <div class="met"><div><b class="m-open">0</b><span>Open</span></div><div><b class="m-fr">—</b><span>Median first reply</span></div><div><b class="m-sla">—</b><span>SLA met</span></div><div><b class="m-csat">—</b><span>CSAT</span></div></div>
    <div class="dbody"><div class="queue" aria-label="Ticket queue"></div><div class="thread"></div></div>`;
  const RM = reducedMotion();
  const q = $('.queue', pane.el)!;
  const thread = $('.thread', pane.el)!;
  const tickets = new Map<string, Ticket>();
  const msgs = new Map<string, Message[]>();
  const loaded = new Set<string>();
  const unread = new Set<string>();
  const custTyping = new Set<string>();
  let sel: string | null = null;
  let skew = 0;                                 // server clock - local clock, seconds
  let run: { id: string; state: string; name: string; waiting: string | null; ticket: string | null } | null = null;
  let speed = 1;
  const t0 = () => now() + skew;

  if (ctx.offline) $('.dir', pane.el)!.hidden = true;

  // ---------------------------------------------------------------- queue
  const sorted = () => [...tickets.values()].sort((a, b) => Number(a.status === 'resolved') - Number(b.status === 'resolved') || prioNum(a.priority) - prioNum(b.priority) || a.due - b.due);

  function renderQueue() {
    const first: Record<string, number> = {};
    q.querySelectorAll<HTMLElement>('.qi').forEach((e) => { first[e.dataset.id!] = e.getBoundingClientRect().top; });
    const list = sorted();
    q.innerHTML = list.length ? list.map((t) => `<button class="qi ${t.id === sel ? 'sel' : ''} ${t.status === 'resolved' ? 'res' : ''}" data-id="${t.id}" aria-current="${t.id === sel}">
      <div class="ring" data-ring="${t.id}"><span>${t.priority}</span></div>
      <div><b>${t.hidden ? 'Hidden ticket' : esc(clean(t.customer || 'Customer'))} · ${esc(TITLE[t.category] || t.category)}</b>
      <small>${t.id} · ${esc(t.team)} · ${t.status === 'resolved' ? `resolved${t.rating ? ` · ${t.rating}★` : ''}` : `<span data-left="${t.id}"></span>`}${t.escalated ? ' · <span class="esc">escalated</span>' : ''}${unread.has(t.id) ? '<span class="unread" aria-label="new message"></span>' : ''}</small></div>
      ${chip(t.priority)}</button>`).join('')
      : '<div class="empty">No tickets yet. Play a scenario, send one from the store, or open the audience link.</div>';
    if (!RM) q.querySelectorAll<HTMLElement>('.qi').forEach((e) => {
      const f = first[e.dataset.id!];
      const n = e.getBoundingClientRect().top;
      if (f === undefined) gsap.from(e, { opacity: 0, x: 30, duration: 0.5 });
      else if (f !== n) gsap.from(e, { y: f - n, duration: 0.6, ease: 'power3.out' });
    });
    tick();
    metrics();
  }
  q.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.qi');
    if (b) select(b.dataset.id!);
  });

  function tick() {
    const n = t0();
    for (const t of tickets.values()) {
      if (t.status === 'resolved') continue;
      const total = Math.max(1, t.due - t.created);
      const left = t.due - n;
      const frac = Math.max(0, Math.min(1, left / total));
      const r = q.querySelector<HTMLElement>(`[data-ring="${t.id}"]`);
      if (r) {
        r.style.background = `conic-gradient(${PC[t.priority]} ${frac * 360}deg,#2a2b31 0)`;
        r.classList.toggle('hot', left > 0 && left <= 10 && !t.first_reply);
      }
      const l = q.querySelector<HTMLElement>(`[data-left="${t.id}"]`);
      if (l) l.textContent = t.first_reply ? 'replied' : left > 0 ? `${clock(left)} left` : 'SLA breached';
    }
  }
  setInterval(tick, 250);

  function metrics() {
    const all = [...tickets.values()];
    $('.m-open', pane.el)!.textContent = String(all.filter((t) => t.status !== 'resolved').length);
    const fr = all.filter((t) => t.first_reply).map((t) => t.first_reply! - t.created).sort((a, b) => a - b);
    $('.m-fr', pane.el)!.textContent = fr.length ? clock(fr[fr.length >> 1]) : '—';
    const judged = all.filter((t) => t.first_reply || t.escalated || t0() > t.due);
    const met = judged.filter((t) => !t.escalated && t.first_reply && t.first_reply <= t.due);
    $('.m-sla', pane.el)!.textContent = judged.length ? `${Math.round((met.length / judged.length) * 100)}%` : '—';
    const rated = all.filter((t) => t.rating);
    $('.m-csat', pane.el)!.textContent = rated.length ? `${(rated.reduce((a, t) => a + t.rating!, 0) / rated.length).toFixed(1)}★` : '—';
  }

  // ---------------------------------------------------------------- thread
  async function select(id: string) {
    sel = id;
    unread.delete(id);
    renderQueue();
    renderThread();
    if (!loaded.has(id) && !ctx.offline) {
      try {
        const r = await api.ticket(ctx.room, id);
        tickets.set(id, r.ticket);
        const have = new Set((msgs.get(id) || []).map((m) => `${m.from}${m.at}`));
        msgs.set(id, [...(msgs.get(id) || []), ...r.messages.filter((m) => !have.has(`${m.from}${m.at}`))].sort((a, b) => a.at - b.at));
        loaded.add(id);
        if (sel === id) renderThread();
      } catch { /* gone after reset */ }
    }
  }

  const sent = (id: string, text: string) => (msgs.get(id) || []).some((m) => m.from === 'agent' && m.text === text);
  function suggestions(t: Ticket) {
    const out: { k: string; label: string; hint: boolean }[] = [];
    if (t.status === 'resolved') return out;
    const waiting = run && run.ticket === t.id ? run.waiting : null;
    const refundable = (t.category === 'payment' || t.category === 'refund') && !t.refunded;
    const amount = refundAmount(t.text);
    for (const r of REPLIES[t.category] || []) if (!sent(t.id, r)) out.push({ k: 'reply', label: r, hint: waiting === 'reply' && !out.some((o) => o.k === 'reply') });
    if (refundable) out.unshift({ k: 'refund', label: amount ? `Issue refund ${inr(amount)}` : 'Issue refund…', hint: waiting === 'refund' });
    out.push({ k: 'resolve', label: 'Resolve ticket', hint: waiting === 'resolved' });
    return out;
  }

  function renderThread() {
    const t = sel ? tickets.get(sel) : undefined;
    if (!t) { thread.innerHTML = '<div class="empty">Select a ticket to read and reply.</div>'; return; }
    const keep = ($('.cin', thread) as HTMLInputElement | null)?.value || '';
    const list = msgs.get(t.id) || [];
    const who = t.hidden ? 'Customer' : esc(clean(t.customer || 'Customer'));
    thread.innerHTML = `<div class="th">${chip(t.priority)}<b>${t.id}</b><span class="tagx">${esc(t.category)}</span><span class="tagx">${esc(t.severity)}</span><span class="tagx">${esc(t.team)}</span><span class="tagx">${Math.round(t.confidence * 100)}%</span>
        ${t.escalated ? '<span class="tagx esc">escalated</span>' : ''}${t.refunded ? '<span class="tagx ok">refunded</span>' : ''}
        <button class="btn hide" type="button" aria-pressed="${t.hidden}" title="Hide this ticket's words from the screens">${t.hidden ? 'Show' : 'Hide'}</button>
        <select class="ovr" aria-label="Override priority"><option value="">Override…</option>${PRIS.filter((p) => p !== t.priority).map((p) => `<option>${p}</option>`).join('')}</select></div>
      <div class="tm" aria-live="polite">${t.hidden ? '<div class="dm sy">Hidden from the screens by the director</div>' : `<div class="dm cu"><small>${who}${t.order_id ? ` · ${esc(t.order_id)}` : ''}</small>${esc(clean(t.text))}</div>`}
        ${list.map((m) => `<div class="dm ${m.from === 'agent' ? 'ag' : m.from === 'system' ? 'sy' : 'cu'}">${m.from === 'customer' ? `<small>${who}</small>` : m.from === 'agent' ? '<small>You · delivered ✓</small>' : ''}${m.from === 'customer' && t.hidden ? '…' : esc(m.from === 'customer' ? clean(m.text) : m.text)}</div>`).join('')}
        ${custTyping.has(t.id) ? `<div class="dm typing" aria-label="${who} is typing"><i></i><i></i><i></i></div>` : ''}</div>
      ${t.status === 'resolved' ? `<div class="comp"><div class="empty" style="padding:4px">Resolved${t.rating ? ` · rated ${t.rating}★` : ''}</div></div>`
        : `<div class="comp"><div class="sugg">${suggestions(t).map((o) => `<button data-k="${o.k}" data-t="${esc(o.label)}" class="${o.k !== 'reply' ? 'act' : ''} ${o.hint ? 'hint' : ''}">${esc(o.label.length > 64 ? o.label.slice(0, 62) + '…' : o.label)}</button>`).join('')}</div>
          <form class="crow"><input class="cin" placeholder="Write a reply" aria-label="Reply to customer" autocomplete="off" maxlength="1000"><button class="btn pri" type="submit">Send</button></form></div>`}`;
    const tm = $('.tm', thread)!;
    tm.scrollTop = tm.scrollHeight;
    const cin = $('.cin', thread) as HTMLInputElement | null;
    if (cin) cin.value = keep;
  }

  thread.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.hide') && sel) {
      const t = tickets.get(sel)!;
      return guard(() => api.patch(ctx.room, t.id, { hidden: !t.hidden }));
    }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.sugg button');
    if (!b || !sel) return;
    const t = tickets.get(sel)!;
    if (b.dataset.k === 'refund') return doRefund(t);
    if (b.dataset.k === 'resolve') return guard(() => api.patch(ctx.room, t.id, { status: 'resolved' }));
    const cin = $('.cin', thread) as HTMLInputElement;
    cin.value = b.dataset.t!;
    cin.focus();
  });
  thread.addEventListener('submit', (e) => {
    e.preventDefault();
    const cin = $('.cin', thread) as HTMLInputElement;
    const text = cin.value.trim();
    if (!text || !sel) return;
    cin.value = '';
    guard(() => api.reply(ctx.room, sel!, text));
  });
  let lastTyping = 0;
  thread.addEventListener('input', (e) => {
    if (!(e.target as HTMLElement).classList.contains('cin') || !sel || ctx.offline) return;
    if (Date.now() - lastTyping > 2500) { lastTyping = Date.now(); api.typing(ctx.room, sel, 'agent').catch(() => {}); }
  });
  thread.addEventListener('change', (e) => {
    const s = e.target as HTMLSelectElement;
    if (!s.classList.contains('ovr') || !s.value || !sel) return;
    const reason = prompt(`Why change ${sel} to ${s.value}?`);
    const p = s.value;
    s.value = '';
    if (reason && reason.trim().length >= 3) guard(() => api.patch(ctx.room, sel!, { priority: p, reason: reason.trim() }));
  });

  async function doRefund(t: Ticket) {
    let amount = refundAmount(t.text);
    if (!amount) {
      const v = prompt(`Refund amount for ${t.id} (₹)`);
      amount = v ? Number(v.replace(/[^\d]/g, '')) : 0;
    }
    if (amount > 0) guard(() => api.refund(ctx.room, t.id, amount!, t.order_id, t.category === 'payment' ? 'duplicate debit' : 'return received'));
  }

  async function guard(fn: () => Promise<unknown>) {
    if (ctx.offline) return flash('Replay mode: actions are recorded, not sent');
    try { await fn(); } catch (e) { flash(e instanceof ApiError ? e.message : 'Request failed'); }
  }

  // ---------------------------------------------------------------- live events
  const upsert = (t: Ticket, isNew: boolean) => {
    const before = tickets.get(t.id);
    tickets.set(t.id, { ...before, ...t });
    if (isNew && (!sel || (run && run.ticket === t.id))) sel = t.id;
    renderQueue();
    if (sel === t.id || isNew) renderThread();
  };
  on('hello', (h) => { skew = h.server_time / 1000 - now(); });
  on('ticket.created', (t) => { upsert(t, true); pane.caption(`${t.id} lands in the queue: ${t.priority} · ${t.team}`); ctx.focus('desk'); });
  on('ticket.updated', (t) => upsert(t, false));
  on('ticket.escalated', (e) => {
    const same = e.from === e.to;                 // P0 has nowhere to go: flagged, manager notified
    banner(`${e.id} ${same ? `missed its ${e.to} deadline` : `escalated ${e.from} → ${e.to}`} · ${e.signal} from sla_daemon · Manager notified`);
    pane.caption(same ? `SLA breached: ${e.id} is past due at ${e.to}` : `SLA breached: ${e.id} jumps ${e.from} → ${e.to}`);
    ctx.focus('desk');
    const card = q.querySelector<HTMLElement>(`.qi[data-id="${e.id}"]`);
    if (card && !RM) gsap.fromTo(card, { backgroundColor: 'rgba(255,59,48,.35)' }, { backgroundColor: 'rgba(255,59,48,0)', duration: 1.6 });
  });
  on('message', (m) => {
    msgs.set(m.ticket_id, [...(msgs.get(m.ticket_id) || []), m]);
    if (m.from === 'customer') { custTyping.delete(m.ticket_id); if (sel !== m.ticket_id) unread.add(m.ticket_id); pane.caption(`${clean(tickets.get(m.ticket_id)?.customer || 'Customer')} replied`); ctx.focus('desk'); }
    if (sel === m.ticket_id) renderThread();
    renderQueue();
  });
  on('typing', (e) => {
    if (e.who !== 'customer') return;
    custTyping.add(e.ticket_id);
    if (sel === e.ticket_id) renderThread();
    setTimeout(() => { if (custTyping.delete(e.ticket_id) && sel === e.ticket_id) renderThread(); }, 3500);
  });
  on('refund', (r) => pane.caption(`Refund ${inr(r.amount)} issued · ${r.reference}`));
  on('room.reset', () => {
    tickets.clear(); msgs.clear(); loaded.clear(); unread.clear();
    sel = null; run = null;
    renderQueue(); renderThread(); syncDirector();
    pane.caption('Room reset');
  });
  on('scenario.step', (s) => {
    if (s.name === 'rush-hour') {
      run = s.action === 'done' ? null : { id: s.run_id, state: s.state, name: s.name, waiting: null, ticket: null };
      if (s.action === 'rush') pane.caption(`Rush hour: complaint ${s.step} of ${s.of - 1}`);
      return syncDirector();
    }
    const ticket = s.ticket_id && s.action === 'submit' ? s.ticket_id : run?.id === s.run_id ? run.ticket : null;
    run = s.action === 'done' ? null : { id: s.run_id, state: s.state, name: s.name, waiting: s.action === 'wait' ? String(s.target) : null, ticket };
    if (s.action === 'done') pane.caption('Story complete: ticket resolved and rated');
    if (s.action === 'wait') {
      pane.caption(s.target === 'reply' ? 'Your turn: send the highlighted reply' : s.target === 'refund' ? 'Your turn: issue the refund' : 'Your turn: resolve the ticket');
      if (ticket && sel !== ticket) select(ticket); else renderThread();
    }
    syncDirector();
  });

  // ---------------------------------------------------------------- director
  const scenSel = $('.d-scen', pane.el) as HTMLSelectElement;
  const fill = (list: { name: string; title: string }[]) => {
    scenSel.innerHTML = list.map((s) => `<option value="${esc(s.name)}">${esc(s.title)}</option>`).join('');
  };
  fill(Object.keys(CAST).map((name) => ({ name, title: name })));
  if (!ctx.offline) api.scenarios().then(fill).catch(() => {});

  function syncDirector() {
    const play = $('.d-play', pane.el)!;
    const active = run && run.state !== 'done' && run.state !== 'stopped';
    play.textContent = !active ? 'Play' : run!.state === 'paused' ? 'Resume' : 'Pause';
    ($('.d-step', pane.el) as HTMLButtonElement).disabled = !active;
    ($('.d-stop', pane.el) as HTMLButtonElement).disabled = !active;
  }
  syncDirector();
  async function control(action: string) {
    if (!run) return;
    try {
      const r = await api.control(run.id, action);
      run.state = r.state;
      syncDirector();
    } catch (e) { flash((e as Error).message); }
  }
  $('.d-play', pane.el)!.onclick = async () => {
    if (run && run.state !== 'done' && run.state !== 'stopped') return control(run.state === 'paused' ? 'resume' : 'pause');
    try {
      const r = await api.run(ctx.room, scenSel.value, speed);
      run = { id: r.run_id, state: r.state, name: r.name, waiting: null, ticket: null };
      syncDirector();
      pane.caption(`Playing ${scenSel.selectedOptions[0]?.text || r.name}`);
    } catch (e) { flash((e as Error).message); }
  };
  $('.d-step', pane.el)!.onclick = () => control('step');
  $('.d-stop', pane.el)!.onclick = () => control('stop').then(() => { run = null; syncDirector(); });
  $$('.d-speed button', pane.el).forEach((b) => (b.onclick = () => setSpeed(Number(b.dataset.s))));
  function setSpeed(s: number) {
    speed = s;
    $$('.d-speed button', pane.el).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.s) === s)));
    emit('speed', { speed: s });
    if (run && !ctx.offline) api.control(run.id, undefined, s).catch(() => {});
  }
  $('.d-rush', pane.el)!.onclick = () => guard(() => api.rush(ctx.room, 6, speed).then((r) => { run = { id: r.run_id, state: r.state, name: r.name, waiting: null, ticket: null }; syncDirector(); }));
  $('.d-reset', pane.el)!.onclick = () => { if (confirm('Reset this room? All tickets and messages here are cleared.')) guard(() => api.reset(ctx.room)); };
  $('.d-qr', pane.el)!.onclick = () => showQr(`${location.origin}/live${ctx.room === 'live' ? '' : `?room=${ctx.room}`}`);

  // keyboard: Space pause/resume, N step (when focus is not in a field)
  addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey || ctx.offline) return;
    if (e.key === ' ' && run) { e.preventDefault(); control(run.state === 'paused' ? 'resume' : 'pause'); }
    if (e.key.toLowerCase() === 'n' && run) control('step');
  });

  // ---------------------------------------------------------------- initial load
  if (!ctx.offline) api.tickets(ctx.room).then((list) => {
    for (const t of list) tickets.set(t.id, t);
    renderQueue();
    renderThread();
  }).catch(() => {});
  renderQueue();
  renderThread();
  return pane;
}

// ---------------------------------------------------------------- shared overlays
let bannerTimer = 0;
export function banner(text: string) {
  let b = document.querySelector<HTMLElement>('.banner');
  if (!b) { b = el('div', 'banner'); b.setAttribute('role', 'status'); document.body.append(b); }
  b.textContent = text;
  b.classList.add('on');
  if (!reducedMotion()) gsap.fromTo(b, { y: -20, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'back.out(2)' });
  clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => b!.classList.remove('on'), 5000);
}
export const flash = (text: string) => banner(text);

function showQr(url: string) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const d = el('dialog', 'qrd', `<h3>Join from your phone</h3>${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}<p class="mono">${esc(url)}</p><form method="dialog"><button class="btn pri">Close</button></form>`);
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
}

