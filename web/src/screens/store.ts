// Customer screen (/store): the Kova storefront. A visitor can shop and complain by hand;
// during a scenario the ghost cursor replays the server's `scenario.step` timeline on the
// elements tagged data-t="…" (targets named in server/lib/scenarios.js).
import gsap from 'gsap';
import { api } from '../lib/api';
import { on } from '../lib/bus';
import { CAST, PRODUCTS, art, product } from '../lib/kova';
import { createPane, type Ctx, type Pane } from '../lib/pane';
import type { Message, ScenarioStep, Ticket } from '../lib/types';
import { $, $$, el, esc, inr, reducedMotion, sleep } from '../lib/util';

interface Order { id: string; product: string; status: string; ticket?: string }
interface CTicket { id: string; status: 'open' | 'resolved'; team: string; messages: (Message | Receipt)[]; rating: number | null; agentTyping: boolean; unread: boolean }
interface Receipt { from: 'receipt'; amount: number; reference: string; at: number }

const MOODS: Record<string, { c: string; m: string; l: string; f?: boolean }> = {
  happy: { c: '#5fe0a0', m: 'M10 19q6 5 12 0', l: 'Happy' },
  excited: { c: '#5fe0a0', m: 'M9 18q7 8 14 0z', l: 'Excited', f: true },
  angry: { c: '#ff3b30', m: 'M10 22q6-5 12 0', l: 'Angry' },
  waiting: { c: '#f5b700', m: 'M10 21h12', l: 'Waiting' },
  hopeful: { c: '#3d8bff', m: 'M10 20q6 3 12 0', l: 'Hopeful' },
  relieved: { c: '#5fe0a0', m: 'M10 19q6 5 12 0', l: 'Relieved' },
  delighted: { c: '#5fe0a0', m: 'M9 18q7 8 14 0z', l: 'Delighted', f: true },
};

export function mountStore(ctx: Ctx): Pane {
  const pane = createPane('store', 1, 'Customer', 'Kova store. Start a scenario, or shop and complain yourself.');
  pane.el.classList.add('pane-store');
  pane.body.innerHTML = `<div class="win"><div class="wbar"><i></i><i></i><i></i><span class="url">kova.store</span></div>
    <div class="vp"><div class="kv" tabindex="-1"></div><div class="sms" aria-live="polite"></div>
    <div class="cursor" aria-hidden="true"><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2l17 10.5-7.2 1.6L8 22 2 2Z" fill="#111214" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="tag">Riya</span></div></div></div>`;
  const moodEl = el('div', 'mood');
  moodEl.setAttribute('aria-live', 'polite');
  moodEl.hidden = true;
  pane.extra.append(moodEl);
  const kv = $('.kv', pane.el)!;
  const vp = $('.vp', pane.el)!;
  const cur = $('.cursor', pane.el)!;
  const tag = $('.cursor .tag', pane.el)!;
  const smsBox = $('.sms', pane.el)!;

  // ---- state ----
  let customer = 'Kova shopper';
  let cart: string | null = null;
  let orders: Order[] = [];
  let orderNo = 21040;
  let view = 'home';
  let arg = '';
  let payStage: 'none' | 'method' | 'pin' | 'processing' = 'none';
  let pinDots = 0;
  const tickets = new Map<string, CTicket>();
  const heard = new Map<string, (Message | Receipt)[]>();   // every message and receipt seen, so a late adopt misses nothing
  let runId = '';
  let castName = '';
  let speed = 1;
  let behind = false;                                  // lane lags the server: skip travel and typing
  let cx = 40;
  let cy = 60;
  const RM = reducedMotion();
  const dur = (s: number) => (RM || behind ? 0 : s / speed);
  const pause = (ms: number) => sleep(RM || behind ? 0 : ms);

  function setMood(k: string) {
    const m = MOODS[k];
    if (!m) return;
    moodEl.hidden = false;
    moodEl.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="${m.c}"/><circle cx="11.5" cy="13" r="1.8" fill="#111214"/><circle cx="20.5" cy="13" r="1.8" fill="#111214"/><path d="${m.m}" stroke="#111214" stroke-width="2" fill="${m.f ? '#111214' : 'none'}" stroke-linecap="round"/></svg><em>${esc(customer.split(' ')[0])} · ${m.l}</em>`;
    if (!RM) gsap.fromTo(moodEl.querySelector('svg'), { scale: 0.4, rotate: -20 }, { scale: 1, rotate: 0, duration: 0.6, ease: 'back.out(2.2)' });
  }

  // ---- views ----
  const unread = () => [...tickets.values()].some((t) => t.unread);
  const FULL = Boolean(ctx.full);
  const header = () => `${FULL ? '<div class="kpromo">Free delivery on every order · 7-day easy returns · Pay instantly with UPI</div>' : ''}
    <div class="kh"><div class="kin"><span class="lg">kova<em>.</em></span>
    ${FULL ? '<div class="ksearch" aria-hidden="true">Search headphones, watches, speakers…</div>' : ''}<span class="sp"></span>
    <button data-go="home" data-t="nav:shop">Shop</button>
    <button data-go="orders" data-t="nav:orders">Orders${unread() ? '<span class="bdg" aria-label="new reply"></span>' : ''}</button>
    <button class="cart" data-go="cart" data-t="cart">Cart ${cart ? 1 : 0}</button></div></div>`;
  const footer = () => !FULL ? '' : `<footer class="kfoot"><div class="kin">
    <div><span class="lg">kova<em>.</em></span><p>Everyday tech, delivered fast. A fictional store for the TriageOS demo.</p></div>
    <div><b>Shop</b><span>Audio</span><span>Wearables</span><span>Accessories</span></div>
    <div><b>Help</b><span>Track an order</span><span>Returns &amp; refunds</span><span>Contact support</span></div>
    <div><b>Kova</b><span>About</span><span>Careers</span><span>Privacy</span></div></div></footer>`;

  function render() {
    let b = '';
    if (view === 'home') {
      b = `<div class="hero"><div><h3>Winter sound week</h3><p>Up to 30% off headphones and speakers</p>${FULL ? '<span class="kcta">Shop the sale</span>' : ''}</div>${art('head')}</div>
        ${FULL ? '<div class="kcats"><span>All</span><span>Headphones</span><span>Wearables</span><span>Speakers</span><span>Bags</span><span>Home</span></div><h2 class="ksec">Bestsellers</h2>' : ''}
        <div class="grid">${PRODUCTS.map((p) => `<button class="pc" data-go="prod" data-id="${p.id}" data-t="product:${p.id}">${art(p.k)}<b>${esc(p.n)}</b><span>${inr(p.p)}</span>${p.was ? `<s>${inr(p.was)}</s>` : ''}</button>`).join('')}</div>
        ${FULL ? '<div class="ktrust"><div><b>Free delivery</b><span class="kmut">On every order, by Saturday</span></div><div><b>7-day returns</b><span class="kmut">Pickup from your door</span></div><div><b>UPI in one tap</b><span class="kmut">Instant refunds to UPI</span></div><div><b>24×7 support</b><span class="kmut">Priority help when it matters</span></div></div>' : ''}`;
    } else if (view === 'prod') {
      const p = product(arg);
      b = `<div class="pgrid"><div class="kimg">${art(p.k)}</div><div><div class="ktitle" style="margin-top:12px">${esc(p.n)}</div>
        <div class="kmut">★ 4.6 · 1,284 ratings · Free delivery by Saturday</div>
        <div class="sw">${p.sw.map((c, i) => `<i class="${i ? '' : 'on'}" style="background:${c}"></i>`).join('')}</div>
        <div class="krow"><span>Price</span><b>${inr(p.p)}${p.was ? ` <s class="kmut">${inr(p.was)}</s>` : ''}</b></div>
        <div class="kstack"><button class="kbtn" data-go="add" data-id="${p.id}" data-t="add-to-cart:${p.id}">Add to cart</button><button class="kbtn ghost" data-go="home">Back to shop</button></div></div></div>`;
    } else if (view === 'cart') {
      const p = cart ? product(cart) : null;
      b = !p ? '<div class="ktitle">Your cart is empty</div><button class="kbtn ghost" data-go="home">Browse products</button>'
        : `<div class="ktitle">Checkout</div><div class="order">${art(p.k)}<div><b>${esc(p.n)}</b><div class="kmut">Qty 1</div></div></div>
          <div class="krow"><span>Item</span><span>${inr(p.p)}</span></div><div class="krow"><span>Delivery</span><span>Free</span></div>
          <div class="krow"><b>Total</b><b>${inr(p.p)}</b></div>
          ${payStage === 'none' ? `<button class="kbtn" data-go="checkout" data-t="checkout">Proceed to pay</button>`
            : `<button class="upi" data-go="pay-upi" data-t="pay-upi"><b>UPI</b><span class="kmut">${esc(customer.split(' ')[0].toLowerCase())}@okbank</span></button><div class="kmut">Card and net banking are off in this demo.</div>`}`;
    } else if (view === 'paid') {
      b = `<svg class="okc" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" fill="none" stroke="#139a4b" stroke-width="3"/><path d="M15 27l7 7 15-16" fill="none" stroke="#139a4b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <div style="text-align:center"><div class="ktitle">Payment successful</div><div class="kmut">Order ${esc(arg)} · arriving Saturday</div></div>
        <div style="margin-top:16px"><button class="kbtn ghost" data-go="orders" data-t="view-orders">View orders</button></div>`;
    } else if (view === 'orders') {
      b = `<div class="ktitle">Your orders</div>${orders.length ? orders.map((o) => {
        const p = product(o.product);
        const st = /refund/i.test(o.status) ? 'refund-status' : 'tracking';
        return `<button class="order" data-go="order" data-id="${o.id}" data-t="order:${o.id}">${art(p.k)}<div><b>${esc(p.n)}</b><div class="kmut" data-t="${st}:${o.id}">${esc(o.id)} · ${esc(o.status)}</div>${o.ticket ? `<span class="tstat">Ticket ${esc(o.ticket)}</span>` : ''}</div></button>`;
      }).join('') : '<div class="kmut">No orders yet. Buy something first.</div>'}`;
    } else if (view === 'order') {
      const o = orders.find((x) => x.id === arg);
      const p = product(o?.product || '');
      b = o ? `<div class="ktitle">Order ${esc(o.id)}</div><div class="order">${art(p.k)}<div><b>${esc(p.n)}</b><div class="kmut">${esc(o.status)}</div></div></div>
        <div class="kstack">${o.ticket ? `<button class="kbtn" data-go="ticket" data-id="${o.ticket}">View ticket ${esc(o.ticket)}</button>` : `<button class="kbtn" data-go="help" data-id="${o.id}" data-t="get-help">Get help</button>`}
        <button class="kbtn ghost" data-go="orders">All orders</button></div>` : '<div class="kmut">Order not found.</div>';
    } else if (view === 'help') {
      b = `<div class="ktitle">Get help</div><div class="kmut">Order ${esc(arg || '—')}</div>
        <label class="kmut" for="kText" style="display:block;margin-top:10px">What went wrong?</label>
        <textarea id="kText" rows="5" maxlength="1000" placeholder="Tell us what happened" data-t="complaint"></textarea>
        <div style="margin-top:10px"><button class="kbtn" data-go="send" data-id="${esc(arg)}" data-t="send">Send complaint</button></div>
        <div class="kmut kerr" role="alert"></div>`;
    } else if (view === 'ticket') {
      const t = tickets.get(arg);
      if (t) {
        t.unread = false;
        b = `<div class="ktitle">Ticket ${esc(t.id)}</div><span class="tstat ${t.status === 'resolved' ? 'done' : ''}">${t.status === 'resolved' ? 'Resolved' : 'Open · ' + esc(t.team)}</span>
          <div class="msgs">${t.messages.map(msgHtml).join('')}${t.agentTyping ? '<div class="msg them typing" aria-label="Kova support is typing"><i></i><i></i><i></i></div>' : ''}</div>
          ${t.status === 'resolved'
            ? `<div class="kmut" style="text-align:center">How did we do?</div><div class="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-go="rate" data-id="${i}" data-t="star:${i}" class="${(t.rating || 0) >= i ? 'on' : ''}" aria-label="${i} stars">★</button>`).join('')}</div>`
            : `<form class="kreply" data-go-form="creply"><input id="kReply" placeholder="Reply to Kova" aria-label="Reply to Kova" data-t="reply" maxlength="1000" autocomplete="off"><button class="kbtn" style="width:auto" data-t="reply-send">Send</button></form>`}`;
      } else b = '<div class="kmut">Loading ticket…</div>';
    }
    const keep = ($('#kReply', kv) as HTMLInputElement | null)?.value || '';
    kv.innerHTML = header() + `<div class="kb v-${view}">${b}</div>` + footer();
    const r = $('#kReply', kv) as HTMLInputElement | null;
    if (r) r.value = keep;
    if (view === 'ticket') { const kb = $('.kb', kv)!; kv.scrollTop = Math.max(0, kb.offsetTop + kb.offsetHeight - kv.clientHeight); }
    if (payStage === 'pin' || payStage === 'processing') renderSheet();
  }

  function msgHtml(m: Message | Receipt) {
    if (m.from === 'receipt') return `<div class="msg them rcpt"><small>Kova refunds</small><strong>${inr(m.amount)} refunded</strong>Reference ${esc(m.reference)}</div>`;
    const cls = m.from === 'customer' ? 'me' : m.from === 'system' ? 'sys' : 'them';
    return `<div class="msg ${cls}">${m.from === 'agent' ? '<small>Kova support</small>' : ''}${esc(m.text)}</div>`;
  }

  function go(v: string, a = '') {
    view = v;
    arg = a;
    kv.scrollTop = 0;
    render();
    if (!RM) gsap.from($('.kb', kv), { opacity: 0, y: 10, duration: 0.3 });
  }

  // ---- payment sheet ----
  let sheet: HTMLElement | null = null;
  function renderSheet() {
    const p = cart ? product(cart) : null;
    if (!p) return;
    if (!sheet) {
      sheet = el('div', 'paysheet');
      sheet.innerHTML = '<div class="shade"></div><div class="sheet" role="dialog" aria-label="UPI payment"></div>';
      vp.append(sheet);
      if (!RM) gsap.from($('.sheet', sheet), FULL ? { opacity: 0, y: 24, duration: 0.35, ease: 'power3.out' } : { yPercent: 100, duration: 0.45, ease: 'power3.out' });
    }
    $('.sheet', sheet)!.innerHTML = `<div class="kmut">Paying KOVA RETAIL</div><div class="ktitle" style="font-size:28px;margin:6px 0">${inr(p.p)}</div>
      <div class="kmut">Enter UPI PIN</div><div class="pin" data-t="upi-pin">${[0, 1, 2, 3].map((i) => `<i class="${i < pinDots ? 'on' : ''}"></i>`).join('')}</div>
      <button class="kbtn" data-go="pay-confirm" data-t="pay-confirm" ${payStage === 'processing' ? 'disabled' : ''}>${payStage === 'processing' ? 'Processing…' : 'Pay'}</button>`;
  }
  async function confirmPay(driven: boolean) {
    if (!cart) return;
    if (!driven) for (; pinDots < 4; pinDots++) { renderSheet(); await sleep(RM ? 0 : 160); }
    payStage = 'processing';
    renderSheet();
    await pause(900 / speed);
    sheet?.remove();
    sheet = null;
    const id = driven && castName && CAST[castName] ? CAST[castName].order : `KV-${orderNo++}`;
    orders.unshift({ id, product: cart, status: 'Arriving Saturday' });
    cart = null;
    payStage = 'none';
    pinDots = 0;
    go('paid', id);
    if (!RM) for (const p of $$('.okc circle, .okc path', kv) as unknown as SVGGeometryElement[]) {
      const L = p.getTotalLength();
      gsap.fromTo(p, { strokeDasharray: L, strokeDashoffset: L }, { strokeDashoffset: 0, duration: 0.5 });
    }
  }

  // ---- actions (same code for a visitor's click and the ghost cursor's) ----
  async function act(goTo: string, id: string, driven: boolean) {
    switch (goTo) {
      case 'home': case 'orders': return go(goTo);
      case 'cart': payStage = 'none'; return go('cart');
      case 'prod': return go('prod', id);
      case 'add': cart = id; payStage = 'none'; return go('cart');
      case 'checkout': payStage = 'method'; return render();
      case 'pay-upi': payStage = 'pin'; pinDots = 0; return render();
      case 'pay-confirm': return confirmPay(driven);
      case 'order': return go('order', id);
      case 'help': return go('help', id);
      case 'ticket': return go('ticket', id);
      case 'send': {
        if (driven) return;                                   // the scenario engine posts it
        const ta = $('#kText', kv) as HTMLTextAreaElement;
        const err = $('.kerr', kv)!;
        const text = ta.value.trim();
        if (text.length < 10) { err.textContent = 'Please write at least 10 characters.'; return; }
        err.textContent = 'Sending…';
        try {
          const r = await api.complain(ctx.room, text, customer, id || undefined);
          adopt(r.ticket);
          const o = orders.find((x) => x.id === id);
          if (o) o.ticket = r.ticket.id;
          go('ticket', r.ticket.id);
        } catch (e) { err.textContent = (e as Error).message; }
        return;
      }
      case 'creply': {
        if (driven) return;
        const inp = $('#kReply', kv) as HTMLInputElement;
        const text = inp.value.trim();
        if (!text) return;
        inp.value = '';
        try { await api.customerReply(ctx.room, arg, text); } catch (e) { toast((e as Error).message, 'app', 'Kova'); }
        return;
      }
      case 'rate': {
        const t = tickets.get(arg);
        if (!t) return;
        t.rating = Number(id);
        render();
        if (!driven) try { await api.rate(ctx.room, t.id, Number(id)); } catch (e) { toast((e as Error).message, 'app', 'Kova'); }
        return;
      }
    }
  }
  kv.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
    if (b) { e.preventDefault(); act(b.dataset.go!, b.dataset.id || '', false); }
  });
  kv.addEventListener('submit', (e) => { e.preventDefault(); act('creply', '', false); });

  // ---- tickets this customer owns ----
  function adopt(t: Pick<Ticket, 'id' | 'status' | 'team'>) {
    if (!tickets.has(t.id)) tickets.set(t.id, { id: t.id, status: t.status, team: t.team, messages: [...(heard.get(t.id) || [])], rating: null, agentTyping: false, unread: false });
    return tickets.get(t.id)!;
  }
  async function sync(id: string) {
    if (ctx.offline) return;
    try {
      const r = await api.ticket(ctx.room, id);
      const t = adopt(r.ticket);
      t.status = r.ticket.status;
      t.team = r.ticket.team;
      const have = new Set(t.messages.map((m) => `${m.from}${m.at}`));
      for (const m of r.messages) if (!have.has(`${m.from}${m.at}`)) t.messages.push(m);
      t.messages.sort((a, b) => a.at - b.at);
      if (view === 'ticket' && arg === id) render();
    } catch { /* reset or gone */ }
  }

  function toast(text: string, kind: 'sms' | 'app' | 'credit', title?: string) {
    const n = el('div', `sm ${kind === 'credit' ? 'cr' : kind === 'app' ? 'kova' : ''}`, `<b>${esc(title || (kind === 'app' ? 'Kova · now' : 'XX Bank · now'))}</b>${esc(text)}`);
    smsBox.append(n);
    if (!RM) {
      gsap.from(n, { y: -30, opacity: 0, duration: 0.45, ease: 'back.out(1.6)' });
      if (smsBox.children.length > 1) gsap.fromTo(smsBox, { x: -8 }, { x: 0, duration: 0.6, ease: 'elastic.out(1,.3)' });
    }
    gsap.to(n, { opacity: 0, y: -10, delay: 6, duration: 0.4, onComplete: () => n.remove() });
  }

  // ---- ghost cursor ----
  const target = (t: string) => kv.querySelector<HTMLElement>(`[data-t="${CSS.escape(t)}"]`) || vp.querySelector<HTMLElement>(`[data-t="${CSS.escape(t)}"]`);
  function reveal(e: HTMLElement) {
    const b = kv.getBoundingClientRect();
    const r = e.getBoundingClientRect();
    if (kv.contains(e) && (r.top < b.top + 50 || r.bottom > b.bottom - 10)) kv.scrollTop += r.top - b.top - b.height / 3;
  }
  async function moveTo(t: string) {
    const e = target(t);
    if (!e) return null;
    reveal(e);
    const r = e.getBoundingClientRect();
    const v = vp.getBoundingClientRect();
    const x = r.left - v.left + Math.min(r.width * 0.5, 40);
    const y = r.top - v.top + r.height * 0.5;
    const d = Math.hypot(x - cx, y - cy);
    cx = x;
    cy = y;
    gsap.to(cur, { opacity: 1, duration: 0.2 });
    await gsap.to(cur, { x, y, duration: dur(Math.min(1.1, 0.35 + d / 700)), ease: 'power2.inOut' });
    return e;
  }
  // The timeline names the element to press; if the store is not on the page that shows it,
  // the ghost customer first takes the step a person would take to get there.
  function prerequisite(t: string): string | null {
    if (target(t)) return null;
    if (t.startsWith('add-to-cart:')) return `product:${t.slice(12)}`;
    if (t.startsWith('product:')) return 'nav:shop';
    if (t === 'checkout') return 'cart';
    if (t === 'pay-upi') return 'checkout';
    if (t === 'pay-confirm' || t === 'upi-pin') return 'pay-upi';
    if (t.startsWith('order:') || t.startsWith('tracking:') || t.startsWith('refund-status:')) return 'nav:orders';
    if (t === 'get-help') { const o = orders.find((x) => !x.ticket) || orders[0]; return o ? `order:${o.id}` : null; }
    if (t === 'complaint' || t === 'send') return 'get-help';
    return null;
  }
  async function ensure(t: string, depth = 0) {
    const pre = depth < 4 ? prerequisite(t) : null;
    if (pre && pre !== t) { await ensure(pre, depth + 1); await click(pre, depth + 1); }
  }

  async function click(t: string, depth = 0) {
    if (depth === 0) await ensure(t);
    const e = await moveTo(t);
    if (!e) return;
    await pause(150 / speed);
    const rip = el('div', 'rip');
    rip.style.left = `${cx}px`;
    rip.style.top = `${cy}px`;
    vp.append(rip);
    gsap.fromTo(rip, { scale: 0.3, opacity: 1 }, { scale: 1.4, opacity: 0, duration: 0.5, onComplete: () => rip.remove() });
    if (!RM) gsap.fromTo(e, { scale: 0.96 }, { scale: 1, duration: 0.25 });
    const go2 = e.closest<HTMLElement>('[data-go]');
    if (go2) await act(go2.dataset.go!, go2.dataset.id || '', true);
  }
  async function typeInto(t: string, text: string, ms: number) {
    await ensure(t);
    if (t === 'upi-pin') {
      await moveTo(t);
      for (pinDots = 0; pinDots < 4;) { pinDots++; renderSheet(); await pause((ms || 800) / 4); }
      return;
    }
    const e = (await moveTo(t)) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!e) return;
    e.value = '';
    if (behind) { e.value = text; return; }
    const per = RM ? 0 : (ms || text.length * 45) / Math.max(1, text.length);
    for (const ch of text) {
      e.value += ch;
      e.scrollTop = e.scrollHeight;
      await sleep(/[.,!?]/.test(ch) ? per * 3 : per * (0.6 + Math.random() * 0.8));
    }
  }

  const first = (s: string) => s.split(' ')[0];
  function captionFor(s: ScenarioStep): string | null {
    const who = first(customer);
    const t = String(s.target ?? '');
    switch (s.action) {
      case 'navigate': return `${who} opens the Kova store`;
      case 'hover': return t.startsWith('product:') ? `${who} looks at the ${product(t.slice(8)).n}` : null;
      case 'click':
        if (t.startsWith('add-to-cart:')) { const p = product(t.slice(12)); return `Adds ${p.n} (${inr(p.p)}) to the cart`; }
        if (t === 'pay-upi') return `${who} pays by UPI`;
        if (t === 'pay-confirm') return 'Payment goes through…';
        if (t === 'get-help') return `${who} opens Get help on the order`;
        return null;
      case 'type': return t === 'upi-pin' ? `${who} enters the UPI PIN` : t === 'complaint' ? `${who} types the complaint` : `${who} types a reply`;
      case 'notify': return s.target === 'sms' ? `Bank SMS: ${(s.text || '').split(' from ')[0]}` : `Kova app: ${s.text}`;
      case 'submit': return 'Sends it: POST /api/complaints';
      case 'wait': return s.target === 'reply' ? `${who} waits for Kova support…` : s.target === 'refund' ? `${who} waits for the refund…` : `${who} waits for the ticket to be resolved…`;
      case 'customer-reply': return `${who} answers: “${s.text}”`;
      case 'rate': return `${who} rates the support ${'★'.repeat(Number(s.target) || 5)}`;
      case 'done': return 'Story complete. Reset or run another scenario.';
      default: return null;
    }
  }

  // Steps are played strictly in order, even when one takes longer than the gap to the next.
  let lane: Promise<unknown> = Promise.resolve();
  on('scenario.step', (s) => {
    if (s.name === 'rush-hour') return;
    const arrived = performance.now();
    lane = lane.then(() => { behind = performance.now() - arrived > 700; return play(s); }).catch((e) => console.error('store step', e));
  });

  async function play(s: ScenarioStep) {
    speed = s.speed || 1;
    if (s.run_id !== runId) {                        // a new story: fresh store for this customer
      runId = s.run_id;
      castName = s.name;
      const cast = CAST[s.name];
      customer = cast?.customer || 'Customer';
      tag.textContent = first(customer);
      cart = null;
      payStage = 'none';
      sheet?.remove();
      sheet = null;
      orders = cast && s.name !== 'hero' ? [{ id: cast.order, product: cast.product, status: cast.status }] : [];
      tickets.clear();
      go('home');
    }
    const cap = captionFor(s);
    if (cap) pane.caption(cap);
    const t = String(s.target ?? '');
    switch (s.action) {
      case 'navigate': go('home'); break;
      case 'hover': await ensure(t); await moveTo(t); break;
      case 'click': await click(t); break;
      case 'type': await typeInto(t, s.text || '', s.duration || 0); break;
      case 'notify': toast(s.text || '', s.target === 'sms' ? 'sms' : 'app'); break;
      case 'mood': setMood(t); break;
      case 'submit':
        await click('send');
        if (s.ticket_id) {
          const tk = adopt({ id: s.ticket_id, status: 'open', team: '…' });
          const o = orders.find((x) => x.id === CAST[s.name]?.order);
          if (o) o.ticket = tk.id;
          go('ticket', tk.id);
          sync(tk.id);
          ctx.focus('pipeline');
        }
        break;
      case 'customer-reply': await click('reply-send'); { const i = $('#kReply', kv) as HTMLInputElement | null; if (i) i.value = ''; } break;
      case 'rate':
        if (view !== 'ticket') go('ticket', [...tickets.keys()].pop() || '');
        await click(`star:${s.target}`);
        break;
      case 'done': gsap.to(cur, { opacity: 0, duration: 0.4 }); break;
    }
  }

  // ---- live updates for this customer's tickets ----
  on('message', (m) => {
    heard.set(m.ticket_id, [...(heard.get(m.ticket_id) || []), m]);
    const t = tickets.get(m.ticket_id);
    if (!t) return;
    t.messages.push(m);
    if (m.from === 'agent') t.agentTyping = false;
    if (view === 'ticket' && arg === t.id) {
      render();
      const last = $('.msgs', kv)?.lastElementChild;
      if (last && !RM) gsap.from(last, { opacity: 0, y: 16, scale: 0.96, duration: 0.45, ease: 'back.out(1.6)' });
    } else {
      t.unread = true;
      render();
    }
    if (m.from === 'agent') { toast(m.text.length > 90 ? m.text.slice(0, 88) + '…' : m.text, 'app', 'Kova support'); ctx.focus('store'); }
  });
  on('typing', (e) => {
    const t = tickets.get(e.ticket_id);
    if (!t || e.who !== 'agent') return;
    t.agentTyping = true;
    if (view === 'ticket' && arg === t.id) render();
    setTimeout(() => { if (t.agentTyping) { t.agentTyping = false; if (view === 'ticket' && arg === t.id) render(); } }, 4000);
  });
  on('refund', (r) => {
    const rc: Receipt = { from: 'receipt', amount: r.amount, reference: r.reference, at: Date.now() };
    heard.set(r.ticket_id, [...(heard.get(r.ticket_id) || []), rc]);   // the lane may adopt this ticket later
    const t = tickets.get(r.ticket_id);
    if (!t) return;
    t.messages.push(rc);
    toast(`${inr(r.amount)} refund initiated to A/c XX4821. Ref ${r.reference}.`, 'credit');
    if (view === 'ticket' && arg === t.id) render();
    ctx.focus('store');
  });
  const update = (tk: Ticket) => {
    const t = tickets.get(tk.id);
    if (!t) return;
    const was = t.status;
    t.status = tk.status;
    t.team = tk.team;
    if (view === 'ticket' && arg === t.id) render();
    if (was !== 'resolved' && tk.status === 'resolved') ctx.focus('store');
  };
  on('ticket.updated', update);
  on('ticket.created', (tk) => { if (tickets.has(tk.id)) update(tk); });
  on('room.reset', () => {
    tickets.clear();
    heard.clear();
    orders = [];
    cart = null;
    payStage = 'none';
    sheet?.remove();
    sheet = null;
    runId = '';
    customer = 'Kova shopper';
    moodEl.hidden = true;
    gsap.set(cur, { opacity: 0 });
    lane = Promise.resolve();
    pane.caption('Room reset. Start a scenario, or shop and complain yourself.');
    go('home');
  });

  render();
  return pane;
}
