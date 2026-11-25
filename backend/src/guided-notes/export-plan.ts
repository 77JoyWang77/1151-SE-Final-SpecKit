import type { CellWrite, SheetData } from './gateway.js';
import { locateQuestions, type BlankLayout } from './parser.js';

// 匯出寫入計畫（T064／T068；research D10、FR-005～FR-007、SC-005）。純函式，不接觸 Google 或資料庫。
//
// 以「匯出當下重新讀取」的文件內容重新定位每題的填空（文件可能在匯入後被修改），只看匯入時的
// 那個工作表（sheetGid），依題號比對：
// - 無人作答 → NO_SUBMISSION，不放進寫入；
// - 題號已不在文件、題號重複、找不到填空，或填空數量與答案數量不一致 → CELL_NOT_FOUND，
//   該題不放進寫入；呼叫端（匯出路由）只要看到任何 CELL_NOT_FOUND 就整份中止、零寫入；
// - 其餘：第 i 個答案寫入第 i 個填空。答案原樣放進計畫，由 gateway 以 RAW 純文字寫入（FR-006）。
// 同樣的輸入必得同樣的計畫，因此重複匯出結果相同（FR-007）。
// 作答格版面（小題號＋答案格，或共用一格）沿用匯入時的判斷（layouts），不依已寫入的答案重新判斷，
// 答案長得像小題號也不會讓下一次匯出改寫別的格子；版面結構已不符時視為 CELL_NOT_FOUND。

export interface WinnerAnswer {
  question: number;
  answers: string[];
}

export type SkipReason = 'NO_SUBMISSION' | 'CELL_NOT_FOUND';

export interface ExportPlan {
  writes: CellWrite[];
  written: Array<{ question: number }>;
  skipped: Array<{ question: number; reason: SkipReason }>;
}

export function planExport(
  sheets: SheetData[],
  sheetGid: number,
  questionNumbers: number[],
  winners: WinnerAnswer[],
  layouts: ReadonlyMap<number, BlankLayout> = new Map(),
): ExportPlan {
  const sheet = sheets.find((s) => s.gid === sheetGid);
  const located = sheet
    ? (locateQuestions(sheet.values, sheet.merges, (n) => layouts.get(n)) ?? [])
    : [];

  // 題號 → 目前文件中的填空；同一題號出現多次時無法判斷寫哪一個，視為找不到。
  const blanksOf = new Map<number, string[] | null>();
  for (const q of located) {
    blanksOf.set(q.number, blanksOf.has(q.number) ? null : q.blanks);
  }
  const winnerOf = new Map(winners.map((w) => [w.question, w.answers]));

  const plan: ExportPlan = { writes: [], written: [], skipped: [] };
  for (const question of [...new Set(questionNumbers)].sort((a, b) => a - b)) {
    const answers = winnerOf.get(question);
    if (!answers) {
      plan.skipped.push({ question, reason: 'NO_SUBMISSION' });
      continue;
    }
    const blanks = blanksOf.get(question);
    if (!blanks || blanks.length === 0 || blanks.length !== answers.length) {
      plan.skipped.push({ question, reason: 'CELL_NOT_FOUND' });
      continue;
    }
    blanks.forEach((cell, i) => plan.writes.push({ gid: sheetGid, cell, value: answers[i]! }));
    plan.written.push({ question });
  }
  return plan;
}
