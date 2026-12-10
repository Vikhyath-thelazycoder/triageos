import type { Priority } from './types';

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape untrusted text for innerHTML. Every server string goes through this. */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Audience text reaches the projector: mask common abuse (English + Hindi/Kannada
// transliterations) on screen. The engine still classifies the original words.
const ABUSE = /\b(fuck|shit|bitch|bastard|asshole|dick|cunt|slut|whore|motherf|chut(i|iy)a|b(e|ha|he)nchod|madarchod|gandu|randi|bsdk|bosadi|sule|boli)\w*/gi;
export const clean = (s: unknown) => String(s ?? '').replace(ABUSE, (w) => w[0] + '•'.repeat(w.length - 1));

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const PC: Record<Priority, string> = { P0: '#ff3b30', P1: '#ff7a1a', P2: '#f5b700', P3: '#3d8bff', P4: '#8e9196' };
export const PRIS: Priority[] = ['P0', 'P1', 'P2', 'P3', 'P4'];
export const prioNum = (p: string) => Number(p.slice(1));

export const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const now = () => Date.now() / 1000;

export function clock(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`
    : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function chip(p: Priority, extra = '') {
  return `<span class="chip" style="background:${PC[p]}">${p}${extra ? ' · ' + esc(extra) : ''}</span>`;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
