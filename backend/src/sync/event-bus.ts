import { canReceive } from '../domain/visibility-policy.js';
import type { Phase, Role } from '../store/repositories.js';

// 事件匯流排與事件格式（T025、contracts/sse-events.md）。
//
// 事件中的 `version` 是「該連線角色的同步游標」：
// - 老師：全域 sessions.version（每次狀態變更 +1）
// - 學生：public_version + 該組 own_version，只因公開變更與自己組別的提交遞增
// 學生端絕不可收到全域 version 或 seq：否則可由數值跳動推知他組提交，並直接得知自己的序號（FR-021、FR-029）。

export interface QuestionInfo {
  number: number;
  blankCount: number;
}

/** commit 之後產生的狀態變更；由 commitChange 在交易成功後才發布。 */
export type SyncChange =
  | { kind: 'phase'; phase: Phase; version: number; publicVersion: number }
  | { kind: 'questions'; questions: QuestionInfo[]; version: number; publicVersion: number }
  | {
      kind: 'submission';
      question: number;
      groupNumber: number;
      answers: string[];
      seq: number;
      revised: boolean;
      receivedAt: number;
      version: number;
      publicVersion: number;
      ownVersion: number;
    };

export interface Audience {
  role: Role;
  groupNumber: number | null;
}

/** 送到單一連線的 SSE 事件（id 欄位等於事件內的 version）。 */
export interface WireEvent {
  id: number;
  event: 'phase' | 'questions' | 'submission' | 'ack';
  data: Record<string, unknown>;
}

/**
 * 依連線角色把狀態變更轉成要送出的事件；不該收到的連線回傳 null。
 * `studentCursor`：學生游標（public_version + 該組 own_version），僅在需要時呼叫。
 * 必須在 commit 之後、同一個同步呼叫中使用，讀到的才是該次變更後的值。
 */
export function toWireEvent(
  change: SyncChange,
  audience: Audience,
  studentCursor: () => number,
): WireEvent | null {
  // 誰可以收到什麼，由可見性模組統一決定；以下只負責把變更轉成各角色的事件格式。
  if (!canReceive(change, audience)) return null;
  if (audience.role === 'TEACHER') {
    switch (change.kind) {
      case 'phase':
        return {
          id: change.version,
          event: 'phase',
          data: { phase: change.phase, version: change.version },
        };
      case 'questions':
        return {
          id: change.version,
          event: 'questions',
          data: { questions: change.questions, version: change.version },
        };
      case 'submission':
        return {
          id: change.version,
          event: 'submission',
          data: {
            question: change.question,
            groupNumber: change.groupNumber,
            answers: change.answers,
            seq: change.seq,
            revised: change.revised,
            receivedAt: change.receivedAt,
            version: change.version,
          },
        };
    }
  }

  // 學生
  switch (change.kind) {
    case 'phase': {
      const version = studentCursor();
      return { id: version, event: 'phase', data: { phase: change.phase, version } };
    }
    case 'questions': {
      const version = studentCursor();
      return { id: version, event: 'questions', data: { questions: change.questions, version } };
    }
    case 'submission': {
      // 提交者所屬組別收到 ack（資格已由 canReceive 判定）。
      const version = change.publicVersion + change.ownVersion;
      return {
        id: version,
        event: 'ack',
        data: {
          question: change.question,
          answers: change.answers,
          revised: change.revised,
          version,
        },
      };
    }
  }
}

export function formatSse(e: WireEvent): string {
  return `id: ${e.id}\nevent: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`;
}

export type Listener = (change: SyncChange) => void;

/** 單純的發布／訂閱：以活動為單位。某個訂閱者拋錯不影響其他訂閱者，也不影響已 commit 的資料。 */
export class EventBus {
  private readonly listeners = new Map<number, Set<Listener>>();

  subscribe(sessionId: number, listener: Listener): () => void {
    let set = this.listeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.listeners.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(sessionId);
    };
  }

  publish(sessionId: number, change: SyncChange): void {
    for (const listener of [...(this.listeners.get(sessionId) ?? [])]) {
      try {
        listener(change);
      } catch {
        // 單一連線寫入失敗不可影響其他連線或已 commit 的資料；連線的清理由 hub 負責。
      }
    }
  }
}
