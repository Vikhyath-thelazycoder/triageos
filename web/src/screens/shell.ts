// App shell. /admin: API + Desk side by side (laptop 2). /store: the customer site alone,
// full window, no TriageOS chrome (laptop 1). /stage: all three (offline replay). /pipeline, /desk: one each.
// Below 1100 px the Stage shows one pane at a time with tabs that follow the action.
import { Replay, connect, emit, on, type Recording } from '../lib/bus';
import type { Ctx, Pane, PaneId } from '../lib/pane';
import { $, $$, esc } from '../lib/util';
import { mountDesk } from './desk';
import { mountPipeline } from './pipeline';
import { mountStore } from './store';

const BRAND = `<a class="brand" href="/" aria-label="TriageOS home"><svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M13 2 23 13 13 24 3 13Z" fill="none" stroke="#ff4d2e" stroke-width="2"/><circle cx="13" cy="13" r="3" fill="#ff4d2e"/></svg>TriageOS <small>Complaint Prioritization API</small></a>`;
const NAMES: Record<PaneId, string> = { store: 'Customer', pipeline: 'API', desk: 'Desk' };

export function mountShell(root: HTMLElement, panes: PaneId[], opts: { room: string; replay?: Recording }) {
  const stage = panes.length > 1;
  const offline = Boolean(opts.replay);
  const full = panes.length === 1 && panes[0] === 'store';
  if (full) document.title = 'Kova · headphones, watches and more';
  root.innerHTML = full ? `<div class="app is-full"><main class="stage"></main></div>` : `<div class="app ${stage ? 'is-stage' : 'is-single'} ${panes.length === 2 ? 'is-two' : ''}">
    <header class="top">${BRAND}
      <span class="roomtag" title="Room: every screen with this id sees the same story">${offline ? 'replay' : opts.room === 'live' ? 'live room' : `room ${esc(opts.room)}`}</span>
      <span class="conn" aria-live="polite"><i></i><span>connecting</span></span>
      <span class="top-x"></span>
      <nav class="links" aria-label="Screens">${linkList(opts.room, offline)}</nav>
    </header>
    ${stage ? `<nav class="tabs" role="tablist" aria-label="Screens">${panes.map((p, i) => `<button role="tab" data-tab="${p}" aria-selected="${i === 0}">${NAMES[p]}</button>`).join('')}<label><input type="checkbox" class="follow" checked> Follow</label></nav>` : ''}
    <main class="stage"></main></div>`;
  const main = $('.stage', root)!;
  const follow = () => ($('.follow', root) as HTMLInputElement | null)?.checked ?? false;
  let lastFocus = 0;
  const ctx: Ctx = {
    room: opts.room,
    offline,
    full,
    focus(p) {
      if (!stage || !follow() || innerWidth > 1100) return;
      if (Date.now() - lastFocus < 1200) return;            // don't flicker between panes
      lastFocus = Date.now();
      show(p);
    },
  };
  const mounted: Pane[] = panes.map((p) => (p === 'store' ? mountStore(ctx) : p === 'pipeline' ? mountPipeline(ctx) : mountDesk(ctx)));
  mounted.forEach((p, i) => { if (i === 0) p.el.classList.add('show'); main.append(p.el); });

  function show(id: PaneId) {
    $$('.pane', root).forEach((p) => p.classList.toggle('show', p.id === `p-${id}`));
    $$('.tabs button', root).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
  }
  $$('.tabs button', root).forEach((b) => (b.onclick = () => show(b.dataset.tab as PaneId)));

  if (full) { if (opts.replay) new Replay(opts.replay).start(); else connect(opts.room); return; }

  // connection badge
  const conn = $('.conn', root)!;
  on('conn', ({ state }) => {
    conn.dataset.state = state;
    conn.querySelector('span')!.textContent = state === 'live' ? 'live' : state === 'replay' ? 'replay' : 'reconnecting…';
  });

  // Stage keys: 1-3 panes, B big type for projectors, F follow
  if (stage) addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k >= '1' && k <= '3' && panes[Number(k) - 1]) show(panes[Number(k) - 1]);
    if (k === 'b') root.querySelector('.app')!.classList.toggle('big');
    if (k === 'f') { const f = $('.follow', root) as HTMLInputElement; f.checked = !f.checked; }
  });
  if (new URLSearchParams(location.search).get('big') === '1') root.querySelector('.app')!.classList.add('big');

  if (opts.replay) startReplay(root, opts.replay);
  else connect(opts.room);
}

function linkList(room: string, offline: boolean) {
  if (offline) return '';
  const q = room === 'live' ? '' : `?room=${room}`;
  return `<a href="/store${q}" target="_blank" rel="noopener" title="The customer's website: open it on the customer laptop">Customer site ↗</a>`
    + `<a href="/live${q}" target="_blank" rel="noopener" title="The audience form for phones">Audience ↗</a>`;
}

function startReplay(root: HTMLElement, rec: Recording) {
  const x = $('.top-x', root)!;
  const when = new Date(rec.recorded_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  x.innerHTML = `<span class="replaytag">Replay of a real run recorded on ${esc(when)}</span>
    <button class="btn r-pause">Pause</button>
    <div class="seg r-speed" role="group" aria-label="Replay speed">${[1, 2, 3].map((s) => `<button data-s="${s}" aria-pressed="${s === 1}">${s}×</button>`).join('')}</div>
    <button class="btn r-again">Restart</button>`;
  let rep = new Replay(rec, () => { $('.r-pause', x)!.textContent = 'Done'; });
  rep.start();
  $('.r-pause', x)!.onclick = (e) => {
    rep.paused = !rep.paused;
    (e.target as HTMLElement).textContent = rep.paused ? 'Play' : 'Pause';
  };
  $$('.r-speed button', x).forEach((b) => (b.onclick = () => {
    rep.speed = Number(b.dataset.s);
    emit('speed', { speed: rep.speed });
    $$('.r-speed button', x).forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
  }));
  $('.r-again', x)!.onclick = () => {
    rep.stop();
    emit('room.reset', {});
    rep = new Replay(rec, () => { $('.r-pause', x)!.textContent = 'Done'; });
    rep.start();
    $('.r-pause', x)!.textContent = 'Pause';
  };
}

