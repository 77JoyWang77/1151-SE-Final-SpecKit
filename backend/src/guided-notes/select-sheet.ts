import type { SheetData } from './gateway.js';
import { parse, type ParsedQuestion } from './parser.js';

// 匯入時從整份試算表選出題目所在的工作表（T037，research D9 步驟 6）。
//
// 試算表可能有多個工作表（例如說明頁＋學習單）。依工作表順序逐一解析，採用第一個
// 「找得到表頭與題號」的工作表：
// - 解析成功 → 採用此工作表；題號重複則回 DUPLICATE_QUESTION（題號是搶答與匯出的鍵，不可重複）。
// - BLANK_NOT_FOUND → 直接回報，不再往後找（表頭已找到，代表這就是學習單，只是某題缺填空）。
// - NO_QUESTIONS → 換下一個工作表；全部都沒有才回 NO_QUESTIONS。

export type SelectResult =
  | { ok: true; gid: number; questions: ParsedQuestion[] }
  | {
      ok: false;
      error: 'NO_QUESTIONS' | 'BLANK_NOT_FOUND' | 'DUPLICATE_QUESTION';
      message: string;
    };

export function parseGuidedNotes(sheets: SheetData[]): SelectResult {
  for (const sheet of sheets) {
    const result = parse(sheet.values, sheet.merges);
    if (!result.ok) {
      if (result.error === 'NO_QUESTIONS') continue;
      return { ok: false, error: result.error, message: result.message };
    }

    const seen = new Set<number>();
    for (const q of result.questions) {
      if (seen.has(q.number)) {
        return {
          ok: false,
          error: 'DUPLICATE_QUESTION',
          message: `題號 ${q.number} 重複出現，請確認 Guided Notes 的題號沒有重複。`,
        };
      }
      seen.add(q.number);
    }
    return { ok: true, gid: sheet.gid, questions: result.questions };
  }

  const none = parse([], []);
  return { ok: false, error: 'NO_QUESTIONS', message: none.ok ? '' : none.message };
}
