/** Chat thread helpers (pure, testable). */
import { randomId } from './ids';
import type { Role } from './types';

export interface ChatMessage {
  id: string;
  role: Role;
  name: string;
  text: string;
  ts: number;
}

export function makeMessage(role: Role, name: string, text: string, ts = Date.now()): ChatMessage {
  return { id: randomId(6), role, name: (name || '').trim() || (role === 'driver' ? 'Driver' : 'Passenger'), text: String(text).slice(0, 500), ts };
}

/** Append and keep only the last `max` messages. Ignores empty text. */
export function appendMessage(list: ChatMessage[], msg: ChatMessage, max = 100): ChatMessage[] {
  if (!msg || !msg.text.trim()) return list;
  return [...list, msg].slice(-max);
}

export function initials(name: string): string {
  const t = String(name || '').trim();
  if (!t) return 'MP';
  return t.split(/\s+/).map((x) => x[0] || '').slice(0, 2).join('').toUpperCase();
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
