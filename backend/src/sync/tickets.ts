import { generateToken } from '../domain/access.js';
import type { Role } from '../store/repositories.js';

// SSE 一次性短效票券（sse-events.md）：EventSource 無法自訂標頭，且不可把長效 token 放進網址。
// 票券有效 60 秒、僅能使用一次，使用後立即作廢；僅存於伺服器記憶體（重啟自然失效）。

export const TICKET_TTL_SECONDS = 60;

export interface TicketBinding {
  sessionId: number;
  role: Role;
  groupNumber: number | null;
}

interface Entry extends TicketBinding {
  expiresAt: number;
}

export class TicketStore {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = Date.now) {}

  issue(binding: TicketBinding): string {
    this.sweep();
    const ticket = generateToken();
    this.entries.set(ticket, { ...binding, expiresAt: this.now() + TICKET_TTL_SECONDS * 1000 });
    return ticket;
  }

  /** 取用並立即作廢；無效、逾期或已使用回傳 undefined。 */
  consume(ticket: unknown): TicketBinding | undefined {
    if (typeof ticket !== 'string') return undefined;
    const entry = this.entries.get(ticket);
    if (!entry) return undefined;
    this.entries.delete(ticket);
    if (this.now() >= entry.expiresAt) return undefined;
    const { sessionId, role, groupNumber } = entry;
    return { sessionId, role, groupNumber };
  }

  private sweep(): void {
    const t = this.now();
    for (const [k, v] of this.entries) if (t >= v.expiresAt) this.entries.delete(k);
  }
}
