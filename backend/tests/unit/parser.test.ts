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

  it('作答格未合併的單題，已寫入「(1)」這類答案後重複匯出仍是同一格（PR #71 審查）', () => {
    const merges = sheet.merges.filter((m) => !(m.startCol === 6 && m.startRow >= 4));
    const before = anchors(run({ values: sheet.values, merges }));
    const values = sheet.values.map((row) => [...row]);
    for (const [, cells] of Object.entries(before)) {
      const m = /^([A-Z]+)(\d+)$/.exec(cells[0]!)!;
      const r = Number(m[2]) - 1;
      const c = m[1]!.charCodeAt(0) - 65;
      while (values[r]!.length <= c) values[r]!.push('');
      values[r]![c] = '(1)';
    }
    expect(anchors(run({ values, merges }))).toEqual(before);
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
      { number: 1, blanks: ['G5'], blankCount: 1, layout: 'shared' },
      { number: 2, blanks: ['G7', 'G8', 'G9'], blankCount: 3, layout: 'shared' },
      { number: 3, blanks: ['G11'], blankCount: 1, layout: 'shared' },
      { number: 4, blanks: ['G13', 'G14'], blankCount: 2, layout: 'shared' },
      { number: 5, blanks: ['G16'], blankCount: 1, layout: 'shared' },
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

describe('小題號放在作答欄左側、答案格在右側（實際學習單版面）', () => {
  // 「作答」表頭橫跨兩欄；題組每列左格是「（1）」小題號、右格才是答案格（兩格不合併）。
  // 舊規則把答案寫進小題號那一格，匯出後小題號被答案取代。
  const sheet = fixture('group-template.json');
  const isLabel = (r: number) => /^（\d+）$/.test(sheet.values[r]?.[6] ?? '');
  const merges = sheet.merges.filter(
    (m) => !(m.startCol === 6 && m.endCol === 8 && isLabel(m.startRow)),
  );

  it('題組的答案格是小題號右側那一格；單題仍是作答欄合併格', () => {
    expect(anchors(run({ values: sheet.values, merges }))).toEqual({
      1: ['G5'],
      2: ['H7', 'H8', 'H9'],
      3: ['G11'],
      4: ['H13', 'H14'],
      5: ['G16'],
    });
  });

  it('答案格已有答案（重複匯出）時仍定位到同一格', () => {
    const values = sheet.values.map((row, r) =>
      isLabel(r) ? row.map((v, c) => (c === 7 ? '舊答案' : v)) : row,
    );
    expect(anchors(run({ values, merges }))[2]).toEqual(['H7', 'H8', 'H9']);
  });

  it('答案本身是「(1)」「（2）」這類文字時，重複匯出仍寫回右格，不覆蓋小題號（PR #71 審查）', () => {
    const answers = ['(1)', '（2）', '(3)'];
    let k = 0;
    const values = sheet.values.map((row, r) =>
      isLabel(r) ? row.map((v, c) => (c === 7 ? answers[k++ % answers.length]! : v)) : row,
    );
    const located = anchors(run({ values, merges }));
    expect(located[2]).toEqual(['H7', 'H8', 'H9']);
    expect(located[4]).toEqual(['H13', 'H14']);
  });

  it('全形或半形括號的小題號都能辨識', () => {
    const values = sheet.values.map((row) =>
      row.map((v) => v.replace('（', '(').replace('）', ')')),
    );
    expect(anchors(run({ values, merges }))[4]).toEqual(['H13', 'H14']);
  });
});

describe('分格版面的其他結構（PR #71 審查）', () => {
  const sheet = fixture('group-template.json');
  const isLabel = (r: number) => /^（\d+）$/.test(sheet.values[r]?.[6] ?? '');
  const splitMerges = sheet.merges.filter(
    (m) => !(m.startCol === 6 && m.endCol === 8 && isLabel(m.startRow)),
  );
  const layoutOf = (result: ParseResult, n: number) =>
    result.ok ? result.questions.find((q) => q.number === n)?.layout : undefined;

  it('匯入結果記錄版面：分格題組為 split，其餘為 shared', () => {
    const result = run({ values: sheet.values, merges: splitMerges });
    expect(layoutOf(result, 2)).toBe('split');
    expect(layoutOf(result, 4)).toBe('split');
    expect(layoutOf(result, 1)).toBe('shared');
    expect(layoutOf(run(sheet), 2)).toBe('shared');
  });

  it('「作答」表頭沒有合併（右邊是空的表頭格）時，分格版面同樣寫右格', () => {
    const merges = splitMerges.filter((m) => !(m.startRow === 3 && m.startCol === 6));
    expect(anchors(run({ values: sheet.values, merges }))[2]).toEqual(['H7', 'H8', 'H9']);
  });

  it('題目文字被清空的分格題組仍算一題（作答格未合併，以小題號辨識）', () => {
    const values = sheet.values.map((row, r) =>
      r === 6 ? row.map((v, c) => (c === 2 ? '' : v)) : row,
    );
    expect(anchors(run({ values, merges: splitMerges }))[2]).toEqual(['H7', 'H8', 'H9']);
  });

  it('右側答案區跨列合併（無法一格對一題）：BLANK_NOT_FOUND，不改寫小題號', () => {
    const merges = splitMerges.concat({ startRow: 6, endRow: 9, startCol: 7, endCol: 8 });
    const result = run({ values: sheet.values, merges });
    expect(result).toMatchObject({ ok: false, error: 'BLANK_NOT_FOUND', question: 2 });
  });
});

describe('單題變體（版面不同）', () => {
  it('表頭在第 8 列、欄位右移、含分隔列與跨列題目，仍正確解析', () => {
    const result = run(fixture('single-template-variant.json'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.questions).toEqual([
      { number: 1, blanks: ['H9'], blankCount: 1, layout: 'shared' },
      { number: 2, blanks: ['H11'], blankCount: 1, layout: 'shared' },
      { number: 3, blanks: ['H14'], blankCount: 1, layout: 'shared' },
      { number: 4, blanks: ['H16'], blankCount: 1, layout: 'shared' },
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

// 審查後加強：表格下方的數字不是題目、說明列不會被誤認成表頭（research D9 第 2、6 步）。
describe('表格範圍與表頭判斷', () => {
  const sheet = fixture('single-template.json');
  const SIX = { 1: ['G5'], 2: ['G7'], 3: ['G9'], 4: ['G11'], 5: ['G13'], 6: ['G15'] };

  /** 在工作表最下方加一列（例如頁尾），只在題號欄放值。 */
  function withRowBelow(value: string, extra: Partial<Record<number, string>> = {}): SheetData {
    const width = sheet.values[0]!.length;
    const row = Array.from({ length: width }, (_, c) => (c === 1 ? value : (extra[c] ?? '')));
    return { ...sheet, values: [...sheet.values, [], [], row] };
  }

  it('表格下方題號欄的頁碼（題目欄空白）不視為題目', () => {
    expect(anchors(run(withRowBelow('7')))).toEqual(SIX);
  });

  it('頁碼與既有題號相同時也不會造成重複題號', () => {
    expect(anchors(run(withRowBelow('2')))).toEqual(SIX);
  });

  it('表格下方若是真的題目（有題目文字），仍視為題目', () => {
    expect(anchors(run(withRowBelow('7', { 2: '補充題：請作答。' })))).toEqual({
      ...SIX,
      7: [`G${sheet.values.length + 3}`],
    });
  });

  it('題組的子題列題目欄空白不影響（只要題號範圍內有題目文字即可）', () => {
    expect(anchors(run(fixture('group-template.json')))[2]).toEqual(['G7', 'G8', 'G9']);
  });

  it('題目文字被清空、但作答格仍是合併儲存格的題目仍視為題目（FR-003 題數一致）', () => {
    const [copy] = structuredClone([sheet]);
    const row = copy!.values.findIndex((r) => r[1] === '1');
    copy!.values[row]![2] = '';
    expect(anchors(run(copy!))).toEqual(SIX);
  });

  it('所有題目的題目文字都被清空時，題數仍與文件一致', () => {
    const values = sheet.values.map((r, i) => (i > 3 ? r.map((v, c) => (c === 2 ? '' : v)) : r));
    expect(anchors(run({ values, merges: sheet.merges }))).toEqual(SIX);
  });

  it('表頭沒有「題目」欄的學習單維持原本規則：題號欄的數字即為題目', () => {
    const values = sheet.values.map((r) => r.map((v) => (v === '題目' ? '' : v)));
    const result = run({ values, merges: sheet.merges });
    expect(result.ok && result.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('說明列只是「包含」關鍵字（依題號順序／作答時間 10 分鐘）不會被當成表頭', () => {
    const shifted = shiftRows(sheet, 2);
    shifted.values[0] = ['請依題號順序', '', '', '作答時間 10 分鐘', '', '', '', ''];
    expect(anchors(run(shifted))).toEqual({
      1: ['G7'],
      2: ['G9'],
      3: ['G11'],
      4: ['G13'],
      5: ['G15'],
      6: ['G17'],
    });
  });

  it.each([
    ['題號只是被包含', ['', '請依題號順序', '作答時間 10 分鐘', '', '', '', '', '']],
    ['作答只是被包含', ['', '題號（請依序）', '請於右欄作答', '', '', '', '', '']],
  ])(
    '說明列的關鍵字落在題號欄與題目欄（%s）時不可被當成表頭，否則填空會被抓成題目欄',
    (_label, instruction) => {
      const shifted = shiftRows(sheet, 2);
      shifted.values[0] = instruction as string[];
      expect(anchors(run(shifted))).toEqual({
        1: ['G7'],
        2: ['G9'],
        3: ['G11'],
        4: ['G13'],
        5: ['G15'],
        6: ['G17'],
      });
    },
  );

  it('說明列以關鍵字開頭但其下找不到題目時，改用下一個候選表頭', () => {
    const shifted = shiftRows(sheet, 2);
    shifted.values[0] = ['題號說明：見下表', '', '', '', '', '', '作答時間 10 分鐘', ''];
    expect(anchors(run(shifted))[1]).toEqual(['G7']);
  });
});
