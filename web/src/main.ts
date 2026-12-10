import '@fontsource/geist-sans/400.css';
import '@fontsource/geist-sans/600.css';
import '@fontsource/geist-sans/700.css';
import '@fontsource/geist-mono/400.css';
import './styles.css';
import { api, ensureRoom, pin, roomFromUrl, setOffline, setPinPrompt } from './lib/api';
import type { Recording } from './lib/bus';
import type { PaneId } from './lib/pane';
import { el } from './lib/util';
// Each entry point loads only its own screens: /live never downloads three.js or gsap.
const mountLanding = (root: HTMLElement) => import('./screens/landing').then((m) => m.mountLanding(root));
const mountLive = (root: HTMLElement) => import('./screens/live').then((m) => m.mountLive(root));
const mountShell: typeof import('./screens/shell').mountShell = (...a) => { void import('./screens/shell').then((m) => m.mountShell(...a)); };

const ROUTES: Record<string, PaneId[]> = {
  '/admin': ['pipeline', 'desk'],                  // laptop 2: API + Desk (director controls)
  '/stage': ['store', 'pipeline', 'desk'],         // all three in one window (offline replay)
  '/store': ['store'],
  '/pipeline': ['pipeline'],
  '/desk': ['desk'],
};

// Director PIN for the shared `live` room: a small dialog instead of window.prompt.
setPinPrompt(() => new Promise((resolve) => {
  const d = el('dialog', 'pind', `<form method="dialog"><h3>Director PIN</h3><p>The live room's desk and director controls need the presenter's PIN.</p>
    <input type="password" inputmode="numeric" autocomplete="off" aria-label="PIN" required><div class="row"><button value="cancel" class="btn" formnovalidate>Cancel</button><button value="ok" class="btn pri">Unlock</button></div></form>`);
  document.body.append(d);
  d.addEventListener('close', () => {
    const v = (d.querySelector('input') as HTMLInputElement).value;
    d.remove();
    resolve(d.returnValue === 'ok' && v ? v : null);
  });
  d.showModal();
}));

async function boot() {
  const root = document.getElementById('app')!;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(location.search);
  if (path === '/live') return mountLive(root);
  const panes = ROUTES[path];
  if (!panes) return mountLanding(root);

  if (params.get('replay') === '1') {
    setOffline(true);
    try {
      const rec: Recording = await (await fetch('/replay/hero.json')).json();
      return mountShell(root, panes, { room: rec.room, replay: rec });
    } catch {
      root.textContent = 'The recorded run could not be loaded.';
      return;
    }
  }

  const fresh = params.get('new') === '1';
  if (fresh) {                 // "Start demo": a fresh private room
    sessionStorage.removeItem('triageos.room');
    const url = new URL(location.href);
    url.searchParams.delete('new');
    url.searchParams.delete('room');
    history.replaceState(null, '', url);
  }
  let room: string;
  try {
    // /store (laptop 1), /admin (laptop 2) and /live (phones) with no room in the link all join
    // the presentation room, so every complaint shows up on every screen. ?new=1 makes a private one.
    room = (path === '/store' || path === '/admin') && !roomFromUrl() && !fresh ? 'live' : await ensureRoom();
  } catch {
    root.innerHTML = '<main class="live"><h1>The server is not answering</h1><p class="mut">It may be waking up (free hosting sleeps). Try again in a few seconds, or <a href="/stage?replay=1">watch the recorded run</a>.</p></main>';
    return;
  }
  if (room !== 'live') pin.clear();
  mountShell(root, panes, { room });

  const play = params.get('play');
  if (play && (path === '/stage' || path === '/admin')) {
    const url = new URL(location.href);
    url.searchParams.delete('play');
    history.replaceState(null, '', url);
    setTimeout(() => api.run(room, play, 1).catch(() => {}), 600);   // let the stream connect first
  }
}

boot();
