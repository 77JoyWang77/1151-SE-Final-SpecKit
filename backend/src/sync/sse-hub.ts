import type { Role, Repositories } from '../store/repositories.js';
import { formatSse, toWireEvent, type EventBus } from './event-bus.js';

// SSE 連線管理（T026）：依角色與組別過濾事件、定期送 keep-alive、移除斷線連線。

export interface SseConnection {
  sessionId: number;
  role: Role;
  groupNumber: number | null;
  write(chunk: string): void;
  end(): void;
}

export interface HubOptions {
  bus: EventBus;
  repos: Repositories;
  /** keep-alive 間隔（預設 15 秒）；測試可縮短。 */
  keepAliveMs?: number;
}

export class SseHub {
  private readonly conns = new Map<SseConnection, () => void>();
  private readonly timer: NodeJS.Timeout;

  constructor(private readonly opts: HubOptions) {
    // 每 15 秒送一次註解行維持連線；不阻止程序結束。
    this.timer = setInterval(() => this.broadcastComment('keep-alive'), opts.keepAliveMs ?? 15_000);
    this.timer.unref();
  }

  add(conn: SseConnection): void {
    const { bus, repos } = this.opts;
    const unsubscribe = bus.subscribe(conn.sessionId, (change) => {
      const wire = toWireEvent(change, { role: conn.role, groupNumber: conn.groupNumber }, () =>
        repos.studentCursor(conn.sessionId, conn.groupNumber!),
      );
      if (!wire) return;
      try {
        conn.write(formatSse(wire));
      } catch {
        this.remove(conn); // 寫入失敗＝連線已斷
      }
    });
    this.conns.set(conn, unsubscribe);
  }

  remove(conn: SseConnection): void {
    const unsubscribe = this.conns.get(conn);
    if (!unsubscribe) return;
    unsubscribe();
    this.conns.delete(conn);
  }

  size(): number {
    return this.conns.size;
  }

  connections(): Array<{ sessionId: number; role: Role; groupNumber: number | null }> {
    return [...this.conns.keys()].map(({ sessionId, role, groupNumber }) => ({
      sessionId,
      role,
      groupNumber,
    }));
  }

  private broadcastComment(text: string): void {
    for (const conn of [...this.conns.keys()]) {
      try {
        conn.write(`: ${text}\n\n`);
      } catch {
        this.remove(conn);
      }
    }
  }

  closeAll(): void {
    clearInterval(this.timer);
    for (const conn of [...this.conns.keys()]) {
      this.remove(conn);
      try {
        conn.end();
      } catch {
        // 已關閉
      }
    }
  }
}
