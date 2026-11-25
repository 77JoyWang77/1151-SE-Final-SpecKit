import type { CellMerge } from './gateway.js';

// Guided Notes 動態解析（T035，research D9；FR-002、FR-003、FR-004；constitution IV）。
//
// 純函式：輸入單一工作表的儲存格值與合併範圍，輸出題目清單或明確錯誤。不呼叫 Google、
// 不寫死任何列號、欄位或儲存格位址：
//   1. 在前 HEADER_SCAN_ROWS 列找同時含「題號」與「作答」文字的表頭列，決定題號欄與作答欄。
//   2. 表頭下方，題號欄為數字的儲存格即一題；該題的列範圍為題號儲存格的合併範圍（未合併為單列）。
//   3. 列範圍內，作答欄每個合併範圍的左上角（未合併則為該儲存格）即一個填空，由上到下排序。
//      只有一個填空即單題，多個即題組；題數與填空數不看「（1）」等標記。
//      標記只用來判斷版面：題組各填空列的作答欄左格依序為「（1）」…「（n）」、右側另有獨立的
//      答案格時為「分格版面」（split），答案寫入右格；其餘為「共用版面」（shared），寫入作答欄本身。
//      版面在匯入時判斷並保存，匯出時沿用（不再依答案內容重新判斷，research D9）。
//   4. 找不到表頭或題號 → NO_QUESTIONS；某題範圍內沒有作答儲存格 → BLANK_NOT_FOUND（指出題號）。

/** 表頭只在前幾列尋找，避免把正文中的「題號」字樣誤判為表頭。 */
export const HEADER_SCAN_ROWS = 50;

/** 題目的作答格版面：split＝小題號在左格、答案在右格；shared＝答案寫入作答欄本身。 */
export type BlankLayout = 'split' | 'shared';

export interface ParsedQuestion {
  number: number;
  /** 填空錨點（A1 表示法），由上到下排序；第 i 個答案寫入第 i 個填空。 */
  blanks: string[];
  blankCount: number;
  layout: BlankLayout;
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
  layout: BlankLayout;
}

/**
 * 匯出時提供匯入當下判斷的版面（依題號）。有值時照用、不看答案格內容；
 * 回 undefined（例如本規則之前匯入的資料）時依文件內容判斷。
 */
export type LayoutHint = (question: number) => BlankLayout | undefined;

/**
 * 逐題定位題號與填空錨點，不因單一題找不到填空而整份失敗（匯出重新定位時使用，research D10）。
 * 找不到表頭時回 null。parse() 以此為基礎，再套用匯入的嚴格規則。
 */
export function locateQuestions(
  values: string[][],
  merges: CellMerge[],
  layoutHint: LayoutHint = () => undefined,
): LocatedQuestion[] | null {
  const text = (row: number, col: number) => normalize(values[row]?.[col]);
  const mergeAt = (row: number, col: number): CellMerge | undefined =>
    merges.find((m) => row >= m.startRow && row < m.endRow && col >= m.startCol && col < m.endCol);
  /** 儲存格所屬合併範圍的起始欄（未合併則為自身）。 */
  const colSpan = (row: number, col: number): Span => {
    const m = mergeAt(row, col);
    return m ? { start: m.startCol, end: m.endCol } : { start: col, end: col + 1 };
  };

  // 依序嘗試每個候選表頭，採用第一個「其下真的找得到題目」的表頭；說明列即使以關鍵字開頭，
  // 其下沒有題目也不會被採用。
  const headers = findHeaders(values, text, colSpan);
  if (headers.length === 0) return null;
  for (const header of headers) {
    const questions = scanQuestions(values, merges, header, text, mergeAt, layoutHint);
    if (questions.length > 0) return questions;
  }
  return [];
}

/** 在表頭之下逐題定位。 */
function scanQuestions(
  values: string[][],
  merges: CellMerge[],
  header: Header,
  text: (row: number, col: number) => string,
  mergeAt: (row: number, col: number) => CellMerge | undefined,
  layoutHint: LayoutHint,
): LocatedQuestion[] {
  const { row: headerRow, questionCol, answerCol, answerEnd, textCol } = header;
  /** 第 r 列在「作答」表頭橫跨的欄位中各自獨立的儲存格（合併範圍只算左上角），由左到右。 */
  const anchorsOf = (r: number): number[] => {
    const anchors: number[] = [];
    for (let c = answerCol; c < answerEnd; c++) {
      const m = mergeAt(r, c);
      if (!m || (m.startRow === r && m.startCol === c)) anchors.push(c);
    }
    return anchors;
  };
  /** 這些填空列的作答欄左格是否由上到下恰為「(1)」「(2)」…「(n)」（題組才算）。 */
  const hasLabelSequence = (blankRows: number[]) =>
    blankRows.length >= 2 &&
    blankRows.every((r, i) => blankLabelNumber(text(r, answerCol)) === i + 1);
  /**
   * 依版面決定各填空列的答案欄；結構不符時回 null（呼叫端視為找不到填空格，匯入報錯、匯出整份中止，
   * 不猜測、不覆蓋小題號）。
   * - 有 hint（匯出）：照匯入時的判斷；split 要求每列右側都還有獨立的答案格。
   * - 沒有 hint（匯入，或舊資料）：有小題號序列且每列右側都有獨立答案格 → split；
   *   有小題號序列但右側的答案區跨列合併（無法一格對一題）→ null；其餘 → shared。
   */
  const resolveLayout = (
    number: number,
    blankRows: number[],
  ): { layout: BlankLayout; cols: number[] } | null => {
    const anchors = blankRows.map(anchorsOf);
    const rightOk = anchors.every((a) => a.length >= 2);
    const split = (): { layout: BlankLayout; cols: number[] } | null =>
      rightOk ? { layout: 'split', cols: anchors.map((a) => a[1]!) } : null;
    const shared = { layout: 'shared' as const, cols: blankRows.map(() => answerCol) };
    const hint = layoutHint(number);
    if (hint === 'split') return split();
    if (hint === 'shared') return shared;
    if (!hasLabelSequence(blankRows)) return shared;
    if (rightOk) return split();
    // 小題號佔滿整個作答欄（標記與答案共用同一格，例：範本的合併格）→ 共用版面；
    // 右側另有跨列合併的答案區 → 無法一格對一題。
    const rightCovered = blankRows.some((r) => {
      const own = mergeAt(r, answerCol);
      const next = own ? own.endCol : answerCol + 1;
      if (next >= answerEnd) return false;
      const m = mergeAt(r, next);
      return m !== undefined && m.startRow !== r;
    });
    return rightCovered ? null : shared;
  };
  /** 題目欄在這些列中是否有文字（被合併蓋住的儲存格看合併範圍左上角）。 */
  const hasQuestionText = (rows: Span) => {
    for (let r = rows.start; r < rows.end; r++) {
      const m = mergeAt(r, textCol!);
      if (text(m ? m.startRow : r, m ? m.startCol : textCol!) !== '') return true;
    }
    return false;
  };
  /**
   * 作答欄在這些列中是否有「有結構」的作答格：從作答欄開始、跨欄或跨列的合併儲存格。
   * 課程範本的作答格都是合併儲存格，老師即使清空題目文字，作答格仍在；頁尾的頁碼列則沒有。
   */
  const hasStructuredAnswer = (rows: Span) =>
    merges.some(
      (m) =>
        m.startCol === answerCol &&
        m.startRow >= rows.start &&
        m.startRow < rows.end &&
        (m.endCol - m.startCol > 1 || m.endRow - m.startRow > 1),
    ) || hasLabelInRows(rows);
  /** 分格版面的作答格不合併，改以作答欄的小題號「（1）」辨識（題目文字被清空時仍算一題）。 */
  const hasLabelInRows = (rows: Span) => {
    for (let r = rows.start; r < rows.end; r++) {
      if (blankLabelNumber(text(r, answerCol)) !== null) return true;
    }
    return false;
  };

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

    // 表頭有「題目」欄時，排除表格下方的頁碼、分數等數字（否則匯出會把答案寫到頁尾那一列）：
    // 題目欄有文字，或作答欄有合併的作答格，才算一題。只看其中一項會誤刪題目文字被清空的題目
    // （FR-003 題數須與文件一致）。沒有「題目」欄的學習單維持原規則。
    if (textCol !== undefined && !hasQuestionText(rows) && !hasStructuredAnswer(rows)) {
      row = rows.end;
      continue;
    }

    const blankRows: number[] = [];
    for (let r = rows.start; r < rows.end; r++) {
      const m = mergeAt(r, answerCol);
      // 只有在本題列範圍內、且從作答欄開始的合併範圍才是填空；
      // 從題目欄延伸過來或從範圍外開始的合併都不算。
      if (!m || (m.startRow === r && m.startCol === answerCol)) blankRows.push(r);
    }
    const resolved = resolveLayout(number, blankRows);
    const blanks = resolved ? blankRows.map((r, i) => toA1(r, resolved.cols[i]!)) : [];

    questions.push({ number, blanks, layout: resolved?.layout ?? 'shared' });
    row = rows.end;
  }
  return questions;
}

/** 小題號標記「（1）」「(2)」（全形會先轉成半形）的數字；不是標記時回 null。 */
function blankLabelNumber(value: string): number | null {
  const m = /^\(\s*(\d+)\s*\)$/.exec(value);
  return m ? Number(m[1]) : null;
}

export function parse(values: string[][], merges: CellMerge[]): ParseResult {
  const located = locateQuestions(values, merges);
  if (!located || located.length === 0) return noQuestions();
  const questions: ParsedQuestion[] = [];
  for (const { number, blanks, layout } of located) {
    if (blanks.length === 0) {
      return {
        ok: false,
        error: 'BLANK_NOT_FOUND',
        question: number,
        message: `題號 ${number} 找不到作答儲存格，請確認該題的「作答」欄。`,
      };
    }
    questions.push({ number, blanks, blankCount: blanks.length, layout });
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

interface Header {
  row: number;
  questionCol: number;
  answerCol: number;
  /** 「作答」表頭橫跨的欄位結尾（不含）；表頭未合併而右邊緊鄰空的表頭格時多算一欄。 */
  answerEnd: number;
  /** 「題目」欄；表頭沒有此欄時為 undefined。 */
  textCol: number | undefined;
}

/**
 * 前 HEADER_SCAN_ROWS 列中所有候選表頭列，由上到下：同列有以「題號」開頭與以「作答」開頭的
 * 不同儲存格（例：「題號」「作答」「作答區」）。只是「包含」關鍵字的說明文字（例：「請依題號順序」）不算。
 */
function findHeaders(
  values: string[][],
  text: (row: number, col: number) => string,
  colSpan: (row: number, col: number) => Span,
): Header[] {
  const headers: Header[] = [];
  const limit = Math.min(values.length, HEADER_SCAN_ROWS);
  for (let row = 0; row < limit; row++) {
    const width = values[row]?.length ?? 0;
    let questionCol = -1;
    let answerCol = -1;
    let answerEnd = -1;
    let textCol: number | undefined;
    for (let col = 0; col < width; col++) {
      const value = text(row, col);
      if (questionCol < 0 && value.startsWith('題號')) questionCol = colSpan(row, col).start;
      if (answerCol < 0 && value.startsWith('作答')) {
        const span = colSpan(row, col);
        answerCol = span.start;
        answerEnd = span.end;
        // 「作答」表頭沒有合併、右邊緊鄰的表頭格是空的未合併格時，也把它算進作答範圍，
        // 讓「小題號＋答案格」兩欄的版面在表頭未合併時同樣能辨識（只有出現小題號序列才會用到）。
        const next = colSpan(row, span.end);
        if (
          span.end - span.start === 1 &&
          next.end - next.start === 1 &&
          text(row, span.end) === ''
        ) {
          answerEnd = span.end + 1;
        }
      }
      if (textCol === undefined && value.startsWith('題目')) textCol = colSpan(row, col).start;
    }
    if (questionCol >= 0 && answerCol >= 0 && questionCol !== answerCol) {
      headers.push({ row, questionCol, answerCol, answerEnd, textCol });
    }
  }
  return headers;
}
