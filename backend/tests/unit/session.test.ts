import { describe, expect, it } from 'vitest';
import { PhaseError, checkEnd, checkStart } from '../../src/domain/session.js';

// T040：階段狀態機只能 NOT_STARTED → IN_PROGRESS → ENDED，且不可回頭。

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof PhaseError) return e.code;
    throw e;
  }
  return undefined;
}

describe('階段狀態機 (T040)', () => {
  it('start：NOT_STARTED 且至少一題 → 回傳 IN_PROGRESS', () => {
    expect(checkStart('NOT_STARTED', 1)).toBe('IN_PROGRESS');
    expect(checkStart('NOT_STARTED', 50)).toBe('IN_PROGRESS');
  });

  it('start：沒有題目 → NO_QUESTIONS_IMPORTED', () => {
    expect(codeOf(() => checkStart('NOT_STARTED', 0))).toBe('NO_QUESTIONS_IMPORTED');
  });

  it('start：已在進行中或已結束 → INVALID_PHASE（已結束不可重開）', () => {
    expect(codeOf(() => checkStart('IN_PROGRESS', 3))).toBe('INVALID_PHASE');
    expect(codeOf(() => checkStart('ENDED', 3))).toBe('INVALID_PHASE');
  });

  it('start：階段錯誤優先於題目數（已結束且無題目回 INVALID_PHASE）', () => {
    expect(codeOf(() => checkStart('ENDED', 0))).toBe('INVALID_PHASE');
  });

  it('end：只有 IN_PROGRESS 可以結束 → ENDED', () => {
    expect(checkEnd('IN_PROGRESS')).toBe('ENDED');
  });

  it('end：尚未開始或已結束 → INVALID_PHASE', () => {
    expect(codeOf(() => checkEnd('NOT_STARTED'))).toBe('INVALID_PHASE');
    expect(codeOf(() => checkEnd('ENDED'))).toBe('INVALID_PHASE');
  });

  it('錯誤帶有人看得懂的訊息', () => {
    try {
      checkEnd('NOT_STARTED');
    } catch (e) {
      expect((e as PhaseError).message.length).toBeGreaterThan(0);
    }
  });
});
