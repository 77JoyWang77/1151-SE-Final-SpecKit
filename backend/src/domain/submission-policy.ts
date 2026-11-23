import type { Phase } from '../store/repositories.js';

// 提交驗證規則（T052；FR-014、FR-015、FR-016、FR-018）。純函式，不接觸資料庫。
// 呼叫者必須在 withVersionBump 的交易內取得階段與題目資料，再呼叫本函式，才不會有檢查後才寫入的競態。

export const MAX_ANSWER_CHARS = 200;

export type SubmissionErrorCode =
  'INVALID_PHASE' | 'UNKNOWN_QUESTION' | 'EMPTY_ANSWER' | 'ANSWER_TOO_LONG' | 'VALIDATION_ERROR';

const STATUS: Record<SubmissionErrorCode, number> = {
  INVALID_PHASE: 409,
  UNKNOWN_QUESTION: 404,
  EMPTY_ANSWER: 422,
  ANSWER_TOO_LONG: 422,
  VALIDATION_ERROR: 422,
};

export class SubmissionError extends Error {
  readonly status: number;
  constructor(
    readonly code: SubmissionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SubmissionError';
    this.status = STATUS[code];
  }
}

export interface SubmissionInput {
  phase: Phase;
  /** 該題的填空數；題號不存在時為 undefined。 */
  blankCount: number | undefined;
  /** 未經驗證的請求內容。 */
  answers: unknown;
}

/**
 * 驗證並正規化一筆提交，回傳去除前後空白後的答案；任何不合法都拋出 SubmissionError（整筆拒絕）。
 * 檢查順序：階段 → 題號 → 型別與數量 → 每格內容。
 */
export function validateSubmission(input: SubmissionInput): string[] {
  if (input.phase !== 'IN_PROGRESS') {
    throw new SubmissionError('INVALID_PHASE', '目前不在搶答進行中，無法送出或修改答案。');
  }
  if (input.blankCount === undefined) {
    throw new SubmissionError('UNKNOWN_QUESTION', '找不到這個題號。');
  }
  const { answers } = input;
  if (
    !Array.isArray(answers) ||
    answers.length === 0 ||
    !answers.every((a) => typeof a === 'string')
  ) {
    throw new SubmissionError('VALIDATION_ERROR', '答案必須是字串陣列。');
  }
  if (answers.length !== input.blankCount) {
    throw new SubmissionError(
      'VALIDATION_ERROR',
      `這題有 ${input.blankCount} 個填空，必須一次送出全部答案。`,
    );
  }
  return (answers as string[]).map((raw) => {
    const text = raw.trim();
    if (text.length === 0) {
      throw new SubmissionError('EMPTY_ANSWER', '每個填空都必須填寫內容。');
    }
    // 以 Unicode 字元（code point）計，不以 UTF-16 長度計。
    if ([...text].length > MAX_ANSWER_CHARS) {
      throw new SubmissionError('ANSWER_TOO_LONG', `每個答案最多 ${MAX_ANSWER_CHARS} 個字元。`);
    }
    return text;
  });
}

/** 勝者：有效序號（最後一次被接受的 seq）最小的組別；無人作答回 undefined。 */
export function winnerOf(entries: Array<{ groupNumber: number; seq: number }>): number | undefined {
  let best: { groupNumber: number; seq: number } | undefined;
  for (const e of entries) if (!best || e.seq < best.seq) best = e;
  return best?.groupNumber;
}
