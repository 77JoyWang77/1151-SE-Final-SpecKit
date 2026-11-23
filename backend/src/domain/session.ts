import type { Phase } from '../store/repositories.js';

// 階段狀態機（T044）：只能 NOT_STARTED → IN_PROGRESS → ENDED，不可回頭、不可跳過（FR-009、FR-012）。
// 純函式：呼叫者必須在「讀取階段與寫入階段同一個交易內」使用，才不會有檢查後才寫入的競態。

export type PhaseErrorCode = 'INVALID_PHASE' | 'NO_QUESTIONS_IMPORTED';

export class PhaseError extends Error {
  constructor(
    readonly code: PhaseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PhaseError';
  }
}

/** 開啟搶答：階段須為 NOT_STARTED 且至少一題；階段錯誤優先於題目數。 */
export function checkStart(phase: Phase, questionCount: number): Phase {
  if (phase !== 'NOT_STARTED') {
    throw new PhaseError('INVALID_PHASE', '只有尚未開始的活動可以開啟搶答。');
  }
  if (questionCount < 1) {
    throw new PhaseError('NO_QUESTIONS_IMPORTED', '請先匯入題目才能開啟搶答。');
  }
  return 'IN_PROGRESS';
}

/** 結束搶答：階段須為 IN_PROGRESS；結束後不可重新開啟。 */
export function checkEnd(phase: Phase): Phase {
  if (phase !== 'IN_PROGRESS') {
    throw new PhaseError('INVALID_PHASE', '只有進行中的活動可以結束搶答。');
  }
  return 'ENDED';
}
