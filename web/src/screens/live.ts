// Audience page (/live): one calm column on a phone. Pick a problem or type one; the ticket
// appears on the projector. Uses the shared `live` room unless the QR carried a private room.
import { ApiError, api, roomFromUrl } from '../lib/api';
import type { Message, ScenarioInfo, Ticket } from '../lib/types';
import { $, $$, chip, esc, reducedMotion } from '../lib/util';

const POLL_MS = 2000;
const POLL_FOR_MS = 5 * 60_000;                    // stop asking after five quiet minutes

const FALLBACK = [
  ['Charged twice', 'I was charged twice for my order. ₹4,998 left my account for one item. Please refund the extra amount.'],
  ['Account hacked', 'Someone changed my password and placed an order I did not make. I got an OTP I never asked for.'],
  ['Late delivery', 'My order was supposed to arrive Monday. It is Thursday and it is still not delivered.'],
  ['Wrong item', 'I ordered the blue case but received a black one instead. The box was also damaged.'],
  ['Refund pending', 'I returned the backpack 10 days ago and the refund is still not credited to my account.'],
  ['Feedback', 'Would love a gift-wrap option at checkout for festivals.'],
];

export function mountLive(root: HTMLElement) {
  const room = roomFromUrl() || 'live';
  root.innerHTML = `<main class="live">
    <a class="brand" href="/"><svg width="22" height="22" viewBox="0 0 26 26" aria-hidden="true"><path d="M13 2 23 13 13 24 3 13Z" fill="none" stroke="#ff4d2e" stroke-width="2"/></svg>TriageOS</a>
    <h1>Send a complaint to the live demo</h1>
    <p class="mut">It goes through the real classifier and C engine, then lands on the big screen.${room === 'live' ? '' : ` Room ${esc(room)}.`}</p>
    <form class="lform">
      <fieldset><legend>Pick a problem</legend><div class="picks">${FALLBACK.map(([t, x]) => `<button type="button" data-text="${esc(x)}">${esc(t)}</button>`).join('')}</div></fieldset>
      <label for="ltext">Or write your own (10–1000 characters)</label>
      <textarea id="ltext" rows="5" maxlength="1000" required minlength="10" placeholder="What went wrong?"></textarea>
      <label for="lname">Your first name (optional)</label>
      <input id="lname" maxlength="40" autocomplete="given-name" placeholder="Shown on the queue">
      <button class="btn pri big" type="submit">Send</button>
      <p class="lmsg" role="status" aria-live="polite"></p>
    </form>
    <section class="lchat" hidden aria-live="polite" aria-label="Your ticket"></section></main>`;
  const ta = $('#ltext', root) as HTMLTextAreaElement;
  const msg = $('.lmsg', root)!;
  const picks = () => $$('.picks button', root);
  const bind = () => picks().forEach((b) => (b.onclick = () => {
    ta.value = b.dataset.text!;
    picks().forEach((o) => o.classList.toggle('on', o === b));
  }));
  bind();
  api.scenarios().then((list: ScenarioInfo[]) => {
    $('.picks', root)!.innerHTML = list.map((s) => `<button type="button" data-text="${esc(s.text)}">${esc(s.title.replace(/^S\d · /, '').replace(' (hero)', ''))}</button>`).join('');
    bind();
  }).catch(() => {});

  $('.lform', root)!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (text.length < 10) { msg.textContent = 'Please write at least 10 characters.'; return; }
    const btn = $('button[type=submit]', root) as HTMLButtonElement;
    btn.disabled = true;
    msg.textContent = 'Sending…';
    try {
      const name = ($('#lname', root) as HTMLInputElement).value.trim();
      const r = await api.complain(room, text, name || 'Audience', undefined, 'audience');
      msg.innerHTML = `Look at the screen: your ticket is <b>${esc(r.ticket.id)}</b>, ${esc(r.ticket.priority)} for ${esc(r.ticket.team)}.`;
      ta.value = '';
      picks().forEach((o) => o.classList.remove('on'));
      follow(r.ticket);
    } catch (err) {
      msg.textContent = err instanceof ApiError && err.status === 429 ? 'Too many complaints from this phone. Try again in a minute.' : (err as Error).message;
    } finally {
      btn.disabled = false;
      msg.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });   // the answer is below the fold on phones
    }
  });

  // The conversation for the last ticket sent from this phone. Polling, not the event stream:
  // a hall of phones on one Wi-Fi shares an IP, and streams are capped per IP.
  const chat = $('.lchat', root)!;
  let timer = 0;
  let mine = '';
  function follow(t: Ticket) {
    mine = t.id;
    clearTimeout(timer);
    draw(t, []);
    let lastChange = Date.now();
    let seen = '';
    const poll = async () => {
      if (mine !== t.id) return;
      try {
        const r = await api.ticket(room, t.id);
        const sig = `${r.messages.length}|${r.ticket.status}|${r.ticket.priority}`;
        if (sig !== seen) { seen = sig; lastChange = Date.now(); draw(r.ticket, r.messages); }
        if (r.ticket.status === 'resolved') return;
      } catch { /* room reset or server asleep: try again */ }
      if (Date.now() - lastChange < POLL_FOR_MS) timer = window.setTimeout(poll, POLL_MS);
    };
    timer = window.setTimeout(poll, 800);
  }
  let shownReplies = 0;
  function draw(t: Ticket, list: Message[]) {
    const replies = list.filter((m) => m.from === 'agent').length;
    const replied = replies > 0;
    chat.hidden = false;
    chat.innerHTML = `<div class="lch">${chip(t.priority)}<b>${esc(t.id)}</b><span>${esc(t.team)}</span>
        <span class="lst">${t.status === 'resolved' ? 'Resolved ✓' : t.escalated ? 'Escalated' : replied ? 'Replied' : 'Open'}</span></div>
      <div class="lmsgs"><div class="lm me">${esc(t.text)}</div>
        ${list.map((m) => `<div class="lm ${m.from === 'agent' ? 'ag' : m.from === 'system' ? 'sy' : 'me'}">${m.from === 'agent' ? '<small>Kova support</small>' : ''}${esc(m.text)}</div>`).join('')}
        ${!replied && t.status !== 'resolved' ? '<div class="lm sy wait">Kova support is reading your complaint…</div>' : ''}</div>`;
    if (replies > shownReplies) chat.scrollIntoView({ block: 'end', behavior: reducedMotion() ? 'auto' : 'smooth' });
    shownReplies = list.length ? replies : 0;
  }
}
