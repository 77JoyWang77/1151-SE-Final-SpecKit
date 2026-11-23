import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CellMerge, SheetData } from '../../src/guided-notes/gateway.js';
import { parse, toA1, type ParseResult } from '../../src/guided-notes/parser.js';

// T032：解析器單元測試（research D9、FR-002、FR-004、US1 情境 2／5／6、SC-005、constitution IV）。

function fixture(name: string): SheetData {
  const url = new URL(`../fixtures/${name}`, import.meta.url);
  const data = JSON.parse(fs.readFileSync(fileURLToPath(url), 'utf8')) as { sheets: SheetData[] };
  return data.sheets[0]!;
}

function run(sheet: Pick<SheetData, 'values' | 'merges'>): ParseResult {
  return parse(sheet.values, sheet.merges);
}

/** 解析成功時回 { 題號: 錨點[] }，方便比對。 */
function anchors(result: ParseResult): Record<number, string[]> {
  if (!result.ok) throw new Error(`parse failed: ${result.error}`);
  return Object.fromEntries(result.questions.map((q) => [q.number, q.blanks]));
}

/** 在最上方插入 n 列空白（模擬表頭列位置移動）。 */
function shiftRows(sheet: SheetData, n: number): SheetData {
  return {
    ...sheet,
    values: [...Array.from({ length: n }, () => []), ...sheet.values],
    merges: sheet.merges.map((m) => ({ ...m, startRow: m.startRow + n, endRow: m.endRow + n })),
  };
}

/** 在最左方插入 n 欄空白（模擬欄位位置移動）。 */
function shiftCols(sheet: SheetData, n: number): SheetData {
  return {
    ...sheet,
    values: sheet.values.map((row) => [...Array.from({ length: n }, () => ''), ...row]),
    merges: sheet.merges.map((m) => ({ ...m, startCol: m.startCol + n, endCol: m.endCol + n })),
  };
}

const isMerge = (m: CellMerge, r: number, c: number) => m.startRow === r && m.startCol === c;

describe('toA1', () => {
  it.each([
    [0, 0, 'A1'],
    [4, 6, 'G5'],
    [15, 7, 'H16'],
    [0, 25, 'Z1'],
    [9, 26, 'AA10'],
    [0, 701, 'ZZ1'],
    [0, 702, 'AAA1'],
  ])('(%i, %i) → %s', (row, col, a1) => {
    expect(toA1(row, col)).toBe(a1);
  });
});

describe('單題範本', () => {
  const sheet = fixture('single-template.json');

  it('得 6 題，每題 1 個填空，錨點為作答欄合併範圍左上角', () => {
    const result = run(sheet);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.questions.every((q) => q.blankCount === 1)).toBe(true);
    expect(anchors(result)).toEqual({
      1: ['G5'],
      2: ['G7'],
      3: ['G9'],
      4: ['G11'],
      5: ['G13'],
      6: ['G15'],
    });
  });

  it('表頭列位置移動後仍正確（不依賴固定列號）', () => {
    expect(anchors(run(shiftRows(sheet, 3)))).toEqual({
      1: ['G8'],
      2: ['G10'],
      3: ['G12'],
      4: ['G14'],
      5: ['G16'],
      6: ['G18'],
    });
  });

  it('欄位位置移動後仍正確（不依賴固定欄位）', () => {
    expect(anchors(run(shiftCols(sheet, 2)))[1]).toEqual(['I5']);
  });

  it('新增題目後題數隨之增加', () => {
    const values = sheet.values.map((r) => [...r]);
    values.push(['', '', '', '', '', '', '', '']); // 分隔列（第 16 列）
    values.push(['', '7', '新增的題目', '', '', '', '', '']); // 第 17 列
    const merges = [
      ...sheet.merges,
      { startRow: 15, endRow: 16, startCol: 1, endCol: 8 },
      { startRow: 16, endRow: 17, startCol: 2, endCol: 6 },
      { startRow: 16, endRow: 17, startCol: 6, endCol: 8 },
    ];
    const result = run({ values, merges });
    expect(anchors(result)[7]).toEqual(['G17']);
    expect(result.ok && result.questions.length).toBe(7);
  });

  it('Google API 省略列尾空白格時仍可解析', () => {
    const values = sheet.values.map((row) => {
      const r = [...row];
      while (r.length > 0 && r[r.length - 1] === '') r.pop();
      return r;
    });
    expect(anchors(run({ values, merges: sheet.merges }))[6]).toEqual(['G15']);
  });

  it('作答格未合併時以該儲存格本身為錨點', () => {
    const merges = sheet.merges.filter((m) => !(m.startCol === 6 && m.startRow >= 4));
    expect(anchors(run({ values: sheet.values, merges }))[3]).toEqual(['G9']);
  });

  it('作答格內有佔位符或已有答案時不影響解析', () => {
    const values = sheet.values.map((r) => [...r]);
    values[4]![6] = '$q_1$';
    values[6]![6] = '=1+1';
    expect(anchors(run({ values, merges: sheet.merges }))).toMatchObject({
      1: ['G5'],
      2: ['G7'],
    });
  });

  it('解析不修改輸入', () => {
    const before = JSON.stringify(sheet);
    run(sheet);
    expect(JSON.stringify(sheet)).toBe(before);
  });
});

describe('題組範本（單題與題組混合）', () => {
  const sheet = fixture('group-template.json');

  it('題號垂直合併者得多個填空，錨點由上到下，blankCount 正確', () => {
    const result = run(sheet);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.questions).toEqual([
      { number: 1, blanks: ['G5'], blankCount: 1 },
      { number: 2, blanks: ['G7', 'G8', 'G9'], blankCount: 3 },
      { number: 3, blanks: ['G11'], blankCount: 1 },
      { number: 4, blanks: ['G13', 'G14'], blankCount: 2 },
      { number: 5, blanks: ['G16'], blankCount: 1 },
    ]);
  });

  it('作答欄沒有「（n）」標記也能解析出相同結果', () => {
    const values = sheet.values.map((row) => row.map((v) => (/^（\d+）$/.test(v) ? '' : v)));
    expect(run({ values, merges: sheet.merges })).toEqual(run(sheet));
  });

  it('單題與題組互不影響：某題組少一個填空，其他題不變', () => {
    // 把題號 4（第 13–14 列）的兩個作答格合併成一個
    const merges = sheet.merges
      .filter((m) => !(m.startCol === 6 && (m.startRow === 12 || m.startRow === 13)))
      .concat({ startRow: 12, endRow: 14, startCol: 6, endCol: 8 });
    expect(anchors(run({ values: sheet.values, merges }))).toEqual({
      1: ['G5'],
      2: ['G7', 'G8', 'G9'],
      3: ['G11'],
      4: ['G13'],
      5: ['G16'],
    });
  });
});

describe('單題變體（版面不同）', () => {
  it('表頭在第 8 列、欄位右移、含分隔列與跨列題目，仍正確解析', () => {
    const result = run(fixture('single-template-variant.json'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.questions).toEqual([
      { number: 1, blanks: ['H9'], blankCount: 1 },
      { number: 2, blanks: ['H11'], blankCount: 1 },
      { number: 3, blanks: ['H14'], blankCount: 1 },
      { number: 4, blanks: ['H16'], blankCount: 1 },
    ]);
  });
});

describe('題號辨識', () => {
  const sheet = fixture('single-template.json');

  it('題號欄的非數字內容（分隔文字、備註）不視為題目', () => {
    const values = sheet.values.map((r) => [...r]);
    values[5]![1] = '例'; // 分隔列寫了字
    values[14]![1] = '6a'; // 不是純數字
    const result = run({ values, merges: sheet.merges });
    expect(result.ok && result.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
  });

  it('全形數字題號與前後空白皆可辨識', () => {
    const values = sheet.values.map((r) => [...r]);
    values[4]![1] = ' １ ';
    expect(anchors(run({ values, merges: sheet.merges }))[1]).toEqual(['G5']);
  });

  it('表頭文字可含其他字（例如「作答區」）', () => {
    const values = sheet.values.map((r) => [...r]);
    values[3]![6] = '作答區';
    values[3]![1] = '題號 No.';
    expect(run({ values, merges: sheet.merges }).ok).toBe(true);
  });

  it('依文件中的位置順序輸出題目', () => {
    const values = sheet.values.map((r) => [...r]);
    values[4]![1] = '2';
    values[6]![1] = '1';
    const result = run({ values, merges: sheet.merges });
    expect(result.ok && result.questions.map((q) => q.number)).toEqual([2, 1, 3, 4, 5, 6]);
  });
});

describe('錯誤', () => {
  const sheet = fixture('single-template.json');

  it('某題號列範圍內沒有作答儲存格 → BLANK_NOT_FOUND 並指出題號', () => {
    // 題號 3（第 9 列）的題目合併延伸到作答欄，作答格消失
    const merges = sheet.merges
      .filter((m) => !(m.startRow === 8 && (m.startCol === 2 || m.startCol === 6)))
      .concat({ startRow: 8, endRow: 9, startCol: 2, endCol: 8 });
    const result = run({ values: sheet.values, merges });
    expect(result).toMatchObject({ ok: false, error: 'BLANK_NOT_FOUND', question: 3 });
    expect(!result.ok && result.message).toContain('3');
  });

  it('作答格屬於從題目列範圍以外開始的合併 → BLANK_NOT_FOUND', () => {
    // 題號 2（第 7 列）的作答格被上一列開始的垂直合併蓋住
    const merges = sheet.merges
      .filter((m) => !(m.startCol === 6 && (m.startRow === 6 || m.startRow === 5)))
      .filter((m) => !isMerge(m, 5, 1))
      .concat({ startRow: 5, endRow: 7, startCol: 6, endCol: 8 });
    expect(run({ values: sheet.values, merges })).toMatchObject({
      ok: false,
      error: 'BLANK_NOT_FOUND',
      question: 2,
    });
  });

  it('找不到表頭 → NO_QUESTIONS', () => {
    const values = sheet.values.map((r) => r.map((v) => (v === '題號' || v === '作答' ? '' : v)));
    expect(run({ values, merges: sheet.merges })).toMatchObject({
      ok: false,
      error: 'NO_QUESTIONS',
    });
  });

  it('表頭只有「題號」沒有「作答」 → NO_QUESTIONS', () => {
    const values = sheet.values.map((r) => r.map((v) => (v === '作答' ? '' : v)));
    expect(run({ values, merges: sheet.merges })).toMatchObject({
      ok: false,
      error: 'NO_QUESTIONS',
    });
  });

  it('有表頭但沒有任何題號 → NO_QUESTIONS', () => {
    const values = sheet.values.map((r, i) => (i > 3 ? r.map((v, c) => (c === 1 ? '' : v)) : r));
    expect(run({ values, merges: sheet.merges })).toMatchObject({
      ok: false,
      error: 'NO_QUESTIONS',
    });
  });

  it('空白工作表 → NO_QUESTIONS', () => {
    expect(run({ values: [], merges: [] })).toMatchObject({ ok: false, error: 'NO_QUESTIONS' });
  });
});
