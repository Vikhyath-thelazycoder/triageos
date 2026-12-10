// A pane: caption bar (number, name, live caption the presenter reads) + body.
import gsap from 'gsap';
import { el, esc, reducedMotion } from './util';

export type PaneId = 'store' | 'pipeline' | 'desk';

export interface Ctx {
  room: string;
  offline: boolean;
  /** /store: the customer site fills the window as a real website (no TriageOS chrome). */
  full?: boolean;
  /** Bring a pane forward when the action moves there (Stage on narrow screens). */
  focus(p: PaneId): void;
}

export interface Pane { el: HTMLElement; body: HTMLElement; caption(text: string): void; extra: HTMLElement }

export function createPane(id: PaneId, n: number, name: string, initial: string): Pane {
  const root = el('section', 'pane', `<div class="cap"><div><b>${n} · ${esc(name)}</b><span aria-live="polite"></span></div><div class="cap-x"></div></div>`);
  root.id = `p-${id}`;
  root.setAttribute('aria-label', `${name} screen`);
  const span = root.querySelector('.cap span') as HTMLElement;
  const body = el('div', 'pbody-wrap');
  root.append(body);
  let last = '';
  const caption = (text: string) => {
    if (text === last) return;
    last = text;
    span.textContent = text;
    if (!reducedMotion()) gsap.fromTo(span, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.35 });
  };
  caption(initial);
  return { el: root, body, caption, extra: root.querySelector('.cap-x') as HTMLElement };
}
