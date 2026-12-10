// Thin client for the gateway. Room comes from ?room=, else this tab's session, else a new
// private room; it is written back into the URL so other screens/tabs can join it.
import type { Message, RunInfo, ScenarioInfo, Ticket, Trace } from './types';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const ROOM_KEY = 'triageos.room';
const PIN_KEY = 'triageos.pin';
export let offline = false;
export function setOffline(v: boolean) { offline = v; }

export function roomFromUrl(): string | null {
  const r = new URLSearchParams(location.search).get('room');
  return r && (r === 'live' || /^[a-z0-9]{10}$/.test(r)) ? r : null;
}

export async function ensureRoom(): Promise<string> {
  let room = roomFromUrl() || sessionStorage.getItem(ROOM_KEY);
  if (!room || !(room === 'live' || /^[a-z0-9]{10}$/.test(room))) {
    room = offline ? 'replay' : (await post<{ room: string }>('/api/rooms')).room;
  }
  sessionStorage.setItem(ROOM_KEY, room);
  const url = new URL(location.href);
  if (url.searchParams.get('room') !== room) {
    url.searchParams.set('room', room);
    history.replaceState(null, '', url);
  }
  return room;
}

export const pin = {
  get: () => sessionStorage.getItem(PIN_KEY) || '',
  set: (v: string) => sessionStorage.setItem(PIN_KEY, v),
  clear: () => sessionStorage.removeItem(PIN_KEY),
};

/** Called when a live-room action answers 403: asks for the director PIN once and retries. */
export let askPin: () => Promise<string | null> = async () => prompt('Director PIN for the live room');
export function setPinPrompt(fn: () => Promise<string | null>) { askPin = fn; }

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, retry = true): Promise<T> {
  if (offline) throw new ApiError(0, 'offline', 'Replay mode: the server is not called');
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (pin.get()) h['X-Admin-Pin'] = pin.get();
  const res = await fetch(path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && retry && /PIN/.test(data.message || '')) {
    const p = await askPin();
    if (p) { pin.set(p); return request(method, path, body, headers, false); }
  }
  if (!res.ok) throw new ApiError(res.status, data.code || 'error', data.message || res.statusText);
  return data as T;
}
const post = <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('POST', path, body, headers);
const key = () => `web-${crypto.randomUUID()}`;

export const api = {
  tickets: (room: string) => request<{ tickets: Ticket[] }>('GET', `/api/complaints?room=${room}`).then((r) => r.tickets),
  ticket: (room: string, id: string) => request<{ ticket: Ticket; messages: Message[] }>('GET', `/api/complaints/${id}?room=${room}`),
  complain: (room: string, text: string, customer?: string, order_id?: string, source?: 'audience') =>
    post<{ ticket: Ticket; trace?: Trace; duplicate?: boolean }>('/api/complaints', { room, text, customer, order_id, source }, { 'Idempotency-Key': key() }),
  reply: (room: string, id: string, text: string) => post<Message>(`/api/complaints/${id}/replies`, { room, text }),
  customerReply: (room: string, id: string, text: string) => post<Message>(`/api/complaints/${id}/customer-replies`, { room, text }),
  typing: (room: string, id: string, who: 'agent' | 'customer') => post<void>(`/api/complaints/${id}/typing`, { room, who }),
  patch: (room: string, id: string, body: Record<string, unknown>) => request<Ticket>('PATCH', `/api/complaints/${id}`, { room, ...body }),
  rate: (room: string, id: string, stars: number) => post<Ticket>(`/api/complaints/${id}/rating`, { room, stars }),
  refund: (room: string, ticket_id: string, amount: number, order_id: string | null, reason: string) =>
    post<{ reference: string }>('/api/payments/refund', { room, ticket_id, amount, order_id: order_id || undefined, reason }, { 'Idempotency-Key': key() }),
  scenarios: () => request<{ scenarios: ScenarioInfo[] }>('GET', '/api/scenarios').then((r) => r.scenarios),
  run: (room: string, name: string, speed: number) => post<RunInfo>(`/api/scenarios/${name}/run`, { room, speed }),
  control: (runId: string, action: string | undefined, speed?: number) => post<RunInfo>(`/api/runs/${runId}/control`, { action, speed }),
  rush: (room: string, n: number, speed: number) => post<RunInfo>('/api/rush-hour', { room, n, speed }),
  reset: (room: string) => post<void>(`/api/rooms/${room}/reset`),
};
