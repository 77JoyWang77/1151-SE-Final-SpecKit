import type { CellMerge } from './gateway.js';

// Guided Notes 動態解析（T035，research D9；FR-002、FR-003、FR-004；constitution IV）。
//
// 純函式：輸入單一工作表的儲存格值與合併範圍，輸出題目清單或明確錯誤。不呼叫 Google、
// 不寫死任何列號、欄位或儲存格位址：
//   1. 在前 HEADER_SCAN_ROWS 列找同時含「題號」與「作答」文字的表頭列，決定題號欄與作答欄。
//   2. 表頭下方，題號欄為數字的儲存格即一題；該題的列範圍為題號儲存格的合併範圍（未合併為單列）。
//   3. 列範圍內，作答欄每個合併範圍的左上角（未合併則為該儲存格）即一個填空，由上到下排序。
//      只有一個填空即單題，多個即題組；「（1）」等標記不是判定依據。
//   4. 找不到表頭或題號 → NO_QUESTIONS；某題範圍內沒有作答儲存格 → BLANK_NOT_FOUND（指出題號）。

/** 表頭只在前幾列尋找，避免把正文中的「題號」字樣誤判為表頭。 */
export const HEADER_SCAN_ROWS = 50;

export interface ParsedQuestion {
  number: number;
  /** 填空錨點（A1 表示法），由上到下排序；第 i 個答案寫入第 i 個填空。 */
  blanks: string[];
  blankCount: number;
}

export type ParseResult =
  | { ok: true; questions: ParsedQuestion[] }
  | { ok: false; error: 'NO_QUESTIONS'; message: string }
  | { ok: false; error: 'BLANK_NOT_FOUND'; question: number; message: string };

/** 0 起算的列、欄 → A1 表示法（例：(4, 6) → G5）。 */
export function toA1(row: number, col: number): string {
  let letters = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return `${letters}${row + 1}`;
}

/** 全形轉半形並去除前後空白，使「１」「 題號 」等寫法也能辨識。 */
function normalize(value: string | undefined): string {
  return (value ?? '').normalize('NFKC').trim();
}

interface Span {
  start: number;
  /** 結尾不含。 */
  end: number;
}

/** 逐題定位結果：blanks 為空陣列代表該題號找不到任何填空格。 */
export interface LocatedQuestion {
  number: number;
  blanks: string[];
}

/**
 * 逐題定位題號與填空錨點，不因單一題找不到填空而整份失敗（匯出重新定位時使用，research D10）。
 * 找不到表頭時回 null。parse() 以此為基礎，再套用匯入的嚴格規則。
 */
export function locateQuestions(values: string[][], merges: CellMerge[]): LocatedQuestion[] | null {
  const text = (row: number, col: number) => normalize(values[row]?.[col]);
  const mergeAt = (row: number, col: number): CellMerge | undefined =>
    merges.find((m) => row >= m.startRow && row < m.endRow && col >= m.startCol && col < m.endCol);
  /** 儲存格所屬合併範圍的起始欄（未合併則為自身）。 */
  const colSpan = (row: number, col: number): Span => {
    const m = mergeAt(row, col);
    return m ? { start: m.startCol, end: m.endCol } : { start: col, end: col + 1 };
  };

  const header = findHeader(values, text, colSpan);
  if (!header) return null;
  const { row: headerRow, questionCol, answerCol } = header;

  const questions: LocatedQuestion[] = [];
  let row = headerRow + 1;
  while (row < values.length) {
    // Google 只在合併範圍的左上角放值，被合併蓋住的儲存格一律是空字串，不會被當成題號。
    const raw = text(row, questionCol);
    if (!/^\d+$/.test(raw) || Number(raw) < 1) {
      row++;
      continue;
    }

    const number = Number(raw);
    const numberMerge = mergeAt(row, questionCol);
    const rows: Span = numberMerge
      ? { start: numberMerge.startRow, end: numberMerge.endRow }
      : { start: row, end: row + 1 };

    const blanks: string[] = [];
    for (let r = rows.start; r < rows.end; r++) {
      const m = mergeAt(r, answerCol);
      if (!m) {
        blanks.push(toA1(r, answerCol));
        continue;
      }
      // 只有在本題列範圍內、且從作答欄開始的合併範圍才是填空；
      // 從題目欄延伸過來或從範圍外開始的合併都不算。
      const startsHere = m.startRow === r && m.startCol === answerCol;
      if (startsHere) blanks.push(toA1(r, answerCol));
    }

    questions.push({ number, blanks });
    row = rows.end;
  }
  return questions;
}

export function parse(values: string[][], merges: CellMerge[]): ParseResult {
  const located = locateQuestions(values, merges);
  if (!located || located.length === 0) return noQuestions();
  const questions: ParsedQuestion[] = [];
  for (const { number, blanks } of located) {
    if (blanks.length === 0) {
      return {
        ok: false,
        error: 'BLANK_NOT_FOUND',
        question: number,
        message: `題號 ${number} 找不到作答儲存格，請確認該題的「作答」欄。`,
      };
    }
    questions.push({ number, blanks, blankCount: blanks.length });
  }
  return { ok: true, questions };
}

function noQuestions(): ParseResult {
  return {
    ok: false,
    error: 'NO_QUESTIONS',
    message: '找不到可辨識的題號：請確認工作表有含「題號」與「作答」的表頭列，且其下有數字題號。',
  };
}

function findHeader(
  values: string[][],
  text: (row: number, col: number) => string,
  colSpan: (row: number, col: number) => Span,
): { row: number; questionCol: number; answerCol: number } | null {
  const limit = Math.min(values.length, HEADER_SCAN_ROWS);
  for (let row = 0; row < limit; row++) {
    const width = values[row]?.length ?? 0;
    let questionCol = -1;
    let answerCol = -1;
    for (let col = 0; col < width; col++) {
      const value = text(row, col);
      if (questionCol < 0 && value.includes('題號')) questionCol = colSpan(row, col).start;
      if (answerCol < 0 && value.includes('作答')) answerCol = colSpan(row, col).start;
    }
    if (questionCol >= 0 && answerCol >= 0 && questionCol !== answerCol) {
      return { row, questionCol, answerCol };
    }
  }
  return null;
}
