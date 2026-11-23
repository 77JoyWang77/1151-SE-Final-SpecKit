import type { SubmissionLike } from './visibility-policy.js';

// 活動結果 CSV（T082；FR-026、FR-027；contracts/openapi.yaml export.csv）。純函式，不接觸資料庫。
//
// - UTF-8 含 BOM（讓 Excel 正確顯示中文），列以 CRLF 結尾（RFC 4180）。
// - 欄位：question,group,blank_index,answer,rank；每題每個有答案的組別的每個填空一列。
// - rank：該題所有有答案的組別依有效序號（seq）由小到大的名次，1 起算；同一組的各填空名次相同。
// - 排序：題號、名次、填空序號；無人作答的題目自然不會出現。
// - 答案以 = + - @ Tab CR LF 開頭時前面加 '（防公式注入），再依 RFC 4180 處理逗號、雙引號與換行。

export const CSV_HEADER = 'question,group,blank_index,answer,rank';

const BOM = '﻿';
const CRLF = '\r\n';
const FORMULA_START = /^[=+\-@\t\r\n]/;
const NEEDS_QUOTES = /[",\r\n]/;

/** 單一答案欄位：先防公式注入，再依 RFC 4180 加引號與跳脫。 */
export function csvAnswerField(answer: string): string {
  const safe = FORMULA_START.test(answer) ? `'${answer}` : answer;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildResultsCsv(submissions: readonly SubmissionLike[]): string {
  const rows: string[] = [CSV_HEADER];
  const questions = [...new Set(submissions.map((s) => s.question))].sort((a, b) => a - b);
  for (const question of questions) {
    const ranked = submissions.filter((s) => s.question === question).sort((a, b) => a.seq - b.seq);
    ranked.forEach((s, i) => {
      s.answers.forEach((answer, j) => {
        rows.push(`${question},${s.groupNumber},${j + 1},${csvAnswerField(answer)},${i + 1}`);
      });
    });
  }
  return BOM + rows.join(CRLF) + CRLF;
}
