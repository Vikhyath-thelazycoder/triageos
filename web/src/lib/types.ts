// Shapes from docs/API_CONTRACT.md.
export type Priority = 'P0' | 'P1' | 'P2' | 'P3' | 'P4';

export interface Ticket {
  id: string; num: number; room: string;
  category: string; severity: string; priority: Priority; team: string;
  confidence: number; status: 'open' | 'resolved'; escalated: boolean; refunded: boolean;
  created: number; due: number; first_reply: number | null; resolved: number | null;
  text: string; customer: string | null; order_id: string | null;
  reasons: string[]; scores: Record<string, number>; rating: number | null; hidden: boolean;
}

export interface Message { ticket_id: string; from: 'agent' | 'customer' | 'system'; text: string; at: number }

export interface TraceStep {
  n: number; name: string; where: string; call?: string; ret?: number; pid?: number; us?: number;
  detail?: string; scores?: Record<string, number>;
}
export type TraceKind = 'complaint' | 'reply' | 'refund' | 'resolve' | 'escalation';
export interface Trace { request_id: string; kind: TraceKind; total_us: number; steps: TraceStep[] }

export interface ScenarioStep {
  run_id: string; name: string; step: number; of: number; state: string; speed: number;
  action: string; target: string | number | null; text?: string; duration?: number;
  ticket_id?: string | null; error?: string;
}

export interface RunInfo {
  run_id: string; name: string; state: string; step: number; of: number; speed: number;
  waiting_for: string | null; ticket_id: string | null;
}

export interface ScenarioInfo { name: string; title: string; customer: string; order_id: string; text: string; steps: number }

export interface Events {
  hello: { room: string; server_time: number };
  trace: Trace;
  'ticket.created': Ticket;
  'ticket.updated': Ticket;
  'ticket.escalated': { id: string; from: Priority; to: Priority; signal: string };
  message: Message;
  refund: { ticket_id: string; amount: number; reference: string };
  typing: { ticket_id: string; who: 'agent' | 'customer' };
  'scenario.step': ScenarioStep;
  log: { line: string };
  'room.reset': Record<string, never>;
  // client-only
  'conn': { state: 'live' | 'reconnecting' | 'replay' };
  'speed': { speed: number };
}
export type EventName = keyof Events;
