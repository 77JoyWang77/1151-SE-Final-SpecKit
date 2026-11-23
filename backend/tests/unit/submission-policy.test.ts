import { describe, expect, it } from 'vitest';
import {
  MAX_ANSWER_CHARS,
  SubmissionError,
  validateSubmission,
  winnerOf,
} from '../../src/domain/submission-policy.js';

// T048：提交驗證規則（FR-014、FR-015、FR-016、FR-018）。

const ok = { phase: 'IN_PROGRESS' as const, blankCount: 1 };

function errorOf(fn: () => unknown): SubmissionError | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof SubmissionError) return e;
    throw e;
  }
  return undefined;
}

describe('提交驗證 (T048)', () => {
  it('IN_PROGRESS 接受，回傳去除前後空白的答案', () => {
    expect(validateSubmission({ ...ok, answers: ['  答案 '] })).toEqual(['答案']);
  });

  it('只有 IN_PROGRESS 接受：NOT_STARTED 與 ENDED 回 INVALID_PHASE', () => {
    for (const phase of ['NOT_STARTED', 'ENDED'] as const) {
      const e = errorOf(() => validateSubmission({ ...ok, phase, answers: ['a'] }));
      expect(e?.code).toBe('INVALID_PHASE');
      expect(e?.status).toBe(409);
    }
  });

  it('階段錯誤優先於其他驗證（已結束且內容不合法仍回 INVALID_PHASE）', () => {
    const e = errorOf(() => validateSubmission({ ...ok, phase: 'ENDED', answers: [''] }));
    expect(e?.code).toBe('INVALID_PHASE');
  });

  it('題號不存在 → UNKNOWN_QUESTION（404）', () => {
    const e = errorOf(() =>
      validateSubmission({ phase: 'IN_PROGRESS', blankCount: undefined, answers: ['a'] }),
    );
    expect(e?.code).toBe('UNKNOWN_QUESTION');
    expect(e?.status).toBe(404);
  });

  it('空白與去除空白後為空 → EMPTY_ANSWER（422）', () => {
    for (const bad of ['', '   ', '\t\n', '　']) {
      const e = errorOf(() => validateSubmission({ ...ok, answers: [bad] }));
      expect(e?.code).toBe('EMPTY_ANSWER');
      expect(e?.status).toBe(422);
    }
  });

  it('題組：任一填空為空就整筆拒絕', () => {
    const e = errorOf(() =>
      validateSubmission({ phase: 'IN_PROGRESS', blankCount: 3, answers: ['a', ' ', 'c'] }),
    );
    expect(e?.code).toBe('EMPTY_ANSWER');
  });

  it('上限 200 個 Unicode 字元：200 通過，201 拒絕（ANSWER_TOO_LONG）', () => {
    expect(MAX_ANSWER_CHARS).toBe(200);
    expect(validateSubmission({ ...ok, answers: ['字'.repeat(200)] })).toHaveLength(1);
    const e = errorOf(() => validateSubmission({ ...ok, answers: ['字'.repeat(201)] }));
    expect(e?.code).toBe('ANSWER_TOO_LONG');
    expect(e?.status).toBe(422);
  });

  it('以 Unicode 字元計，不以 UTF-16 長度計：200 個 emoji 通過', () => {
    expect(validateSubmission({ ...ok, answers: ['😀'.repeat(200)] })).toHaveLength(1);
    expect(errorOf(() => validateSubmission({ ...ok, answers: ['😀'.repeat(201)] }))?.code).toBe(
      'ANSWER_TOO_LONG',
    );
  });

  it('長度以去除前後空白之後計算', () => {
    expect(validateSubmission({ ...ok, answers: [' ' + 'a'.repeat(200) + ' '] })[0]).toHaveLength(
      200,
    );
  });

  it('答案數量須等於 blankCount：少送或多送整筆拒絕（VALIDATION_ERROR）', () => {
    const base = { phase: 'IN_PROGRESS' as const, blankCount: 3 };
    expect(errorOf(() => validateSubmission({ ...base, answers: ['a', 'b'] }))?.code).toBe(
      'VALIDATION_ERROR',
    );
    expect(
      errorOf(() => validateSubmission({ ...base, answers: ['a', 'b', 'c', 'd'] }))?.code,
    ).toBe('VALIDATION_ERROR');
    expect(validateSubmission({ ...base, answers: ['a', 'b', 'c'] })).toEqual(['a', 'b', 'c']);
  });

  it('答案不是字串陣列 → VALIDATION_ERROR（不會進入資料庫）', () => {
    for (const bad of [undefined, null, 'a', 5, {}, [], [1], [null], [['a']]]) {
      const e = errorOf(() => validateSubmission({ ...ok, answers: bad }));
      expect(e?.code, JSON.stringify(bad)).toBe('VALIDATION_ERROR');
      expect(e?.status).toBe(422);
    }
  });

  it('以 = + - @ 開頭的答案照原樣接受（寫入 Sheets 時才以純文字處理）', () => {
    expect(validateSubmission({ ...ok, answers: ['=1+1'] })).toEqual(['=1+1']);
  });
});

describe('勝者判定 (T048, FR-016)', () => {
  it('勝者為有效序號最小者；無人作答回 undefined', () => {
    expect(winnerOf([])).toBeUndefined();
    expect(
      winnerOf([
        { groupNumber: 1, seq: 9 },
        { groupNumber: 2, seq: 3 },
        { groupNumber: 3, seq: 5 },
      ]),
    ).toBe(2);
  });

  it('先送者修改後取得新的較大序號，可被後送者超越', () => {
    // 第 1 組 seq=1 先送，第 2 組 seq=2 後送；第 1 組修改得新序號 3。
    const before = [
      { groupNumber: 1, seq: 1 },
      { groupNumber: 2, seq: 2 },
    ];
    expect(winnerOf(before)).toBe(1);
    const after = [
      { groupNumber: 1, seq: 3 },
      { groupNumber: 2, seq: 2 },
    ];
    expect(winnerOf(after)).toBe(2);
  });
});
