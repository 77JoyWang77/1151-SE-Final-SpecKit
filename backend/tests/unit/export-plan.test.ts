import { describe, expect, it } from 'vitest';
import type { SheetData } from '../../src/guided-notes/gateway.js';
import { planExport, type WinnerAnswer } from '../../src/guided-notes/export-plan.js';
import { loadFixture } from '../helpers/fixtures.js';

// T064：匯出寫入計畫（純函式；research D10、FR-005～FR-007、SC-005）。
// 以三份版面不同的快照驗證；不涉及路由、資料庫或 gateway。

const single = loadFixture('single-template.json');
const group = loadFixture('group-template.json');
const variant = loadFixture('single-template-variant.json');
const gidOf = (sheets: SheetData[]) => sheets[0]!.gid;

/** 計畫中的寫入，以「儲存格 → 值」表示。 */
const cells = (plan: ReturnType<typeof planExport>) =>
  Object.fromEntries(plan.writes.map((w) => [w.cell, w.value]));

describe('planExport：單題範本', () => {
  it('每題勝者的答案寫入該題錨點，且只含這些儲存格；寫入目標為原工作表', () => {
    const winners: WinnerAnswer[] = [
      { question: 1, answers: ['甲'] },
      { question: 3, answers: ['丙'] },
      { question: 6, answers: ['己'] },
    ];
    const plan = planExport(single, gidOf(single), [1, 2, 3, 4, 5, 6], winners);
    expect(cells(plan)).toEqual({ G5: '甲', G9: '丙', G15: '己' });
    expect(plan.writes.every((w) => w.gid === gidOf(single))).toBe(true);
    expect(plan.written).toEqual([{ question: 1 }, { question: 3 }, { question: 6 }]);
  });

  it('無人作答的題不出現在寫入，並以 NO_SUBMISSION 回報', () => {
    const plan = planExport(single, gidOf(single), [1, 2, 3], [{ question: 2, answers: ['乙'] }]);
    expect(cells(plan)).toEqual({ G7: '乙' });
    expect(plan.skipped).toEqual([
      { question: 1, reason: 'NO_SUBMISSION' },
      { question: 3, reason: 'NO_SUBMISSION' },
    ]);
  });

  it.each(['=1+1', '+SUM(A1)', '-1', '@x', '=HYPERLINK("http://x")'])(
    '公式開頭的答案 %j 原樣放進寫入計畫（由 gateway 以 RAW 純文字寫入，FR-006）',
    (answer) => {
      const plan = planExport(single, gidOf(single), [1], [{ question: 1, answers: [answer] }]);
      expect(cells(plan)).toEqual({ G5: answer });
    },
  );
});

describe('planExport：題組範本', () => {
  it('第 i 個答案落在第 i 個填空，各題互不覆蓋（SC-005）', () => {
    const winners: WinnerAnswer[] = [
      { question: 1, answers: ['單題一'] },
      { question: 2, answers: ['子一', '子二', '子三'] },
      { question: 4, answers: ['四之一', '四之二'] },
    ];
    const plan = planExport(group, gidOf(group), [1, 2, 3, 4, 5], winners);
    expect(cells(plan)).toEqual({
      G5: '單題一',
      G7: '子一',
      G8: '子二',
      G9: '子三',
      G13: '四之一',
      G14: '四之二',
    });
    expect(new Set(plan.writes.map((w) => w.cell)).size).toBe(plan.writes.length);
  });

  it('填空數量與答案數量不一致（文件在匯入後被改過）→ 整題不寫入，以 CELL_NOT_FOUND 回報', () => {
    const plan = planExport(
      group,
      gidOf(group),
      [1, 2],
      [
        { question: 1, answers: ['一'] },
        { question: 2, answers: ['只有', '兩格'] },
      ],
    );
    expect(cells(plan)).toEqual({ G5: '一' });
    expect(plan.skipped).toEqual([{ question: 2, reason: 'CELL_NOT_FOUND' }]);
  });
});

describe('planExport：版面不同的單題變體', () => {
  it('依變體的表頭與欄位定位（不依賴固定位置）', () => {
    const plan = planExport(
      variant,
      gidOf(variant),
      [1, 2, 3, 4],
      [1, 2, 3, 4].map((q) => ({ question: q, answers: [`答${q}`] })),
    );
    expect(cells(plan)).toEqual({ H9: '答1', H11: '答2', H14: '答3', H16: '答4' });
    expect(plan.writes.every((w) => w.gid === 42)).toBe(true);
  });
});

describe('planExport：重新定位（文件在匯入後被修改）', () => {
  /** 在表頭上方插入 n 列（模擬老師在匯入後移動了題目列）。 */
  function shiftRows(sheets: SheetData[], n: number): SheetData[] {
    return sheets.map((s) => ({
      ...s,
      values: [...Array.from({ length: n }, () => []), ...s.values],
      merges: s.merges.map((m) => ({ ...m, startRow: m.startRow + n, endRow: m.endRow + n })),
    }));
  }

  it('題目列移動後依目前版面寫入新位置', () => {
    const plan = planExport(
      shiftRows(single, 3),
      gidOf(single),
      [1, 2],
      [
        { question: 1, answers: ['甲'] },
        { question: 2, answers: ['乙'] },
      ],
    );
    expect(cells(plan)).toEqual({ G8: '甲', G10: '乙' });
  });

  it('某題號已從文件刪除 → CELL_NOT_FOUND，其他題照常寫入', () => {
    const [sheet] = structuredClone(single);
    const row = sheet!.values.findIndex((r) => r[1] === '3');
    sheet!.values[row]![1] = '';
    const plan = planExport(
      [sheet!],
      gidOf(single),
      [1, 3],
      [
        { question: 1, answers: ['甲'] },
        { question: 3, answers: ['丙'] },
      ],
    );
    expect(cells(plan)).toEqual({ G5: '甲' });
    expect(plan.skipped).toEqual([{ question: 3, reason: 'CELL_NOT_FOUND' }]);
  });

  it('某題號的填空格已不存在 → 只有該題 CELL_NOT_FOUND（不因此整份失敗）', () => {
    const [sheet] = structuredClone(single);
    const row = sheet!.values.findIndex((r) => r[1] === '2');
    sheet!.merges = sheet!.merges
      .filter((m) => !(m.startCol === 6 && m.startRow === row))
      .concat({ startRow: row - 1, endRow: row + 1, startCol: 6, endCol: 8 });
    const plan = planExport(
      [sheet!],
      gidOf(single),
      [1, 2, 3],
      [
        { question: 1, answers: ['甲'] },
        { question: 2, answers: ['乙'] },
        { question: 3, answers: ['丙'] },
      ],
    );
    expect(cells(plan)).toEqual({ G5: '甲', G9: '丙' });
    expect(plan.skipped).toEqual([{ question: 2, reason: 'CELL_NOT_FOUND' }]);
  });

  it('題號在文件中重複出現（無法判斷寫哪一個）→ CELL_NOT_FOUND', () => {
    const [sheet] = structuredClone(single);
    const row = sheet!.values.findIndex((r) => r[1] === '4');
    sheet!.values[row]![1] = '2';
    const plan = planExport([sheet!], gidOf(single), [2], [{ question: 2, answers: ['乙'] }]);
    expect(plan.writes).toEqual([]);
    expect(plan.skipped).toEqual([{ question: 2, reason: 'CELL_NOT_FOUND' }]);
  });

  it('匯入時的工作表已不存在或找不到表頭 → 所有有勝者的題目 CELL_NOT_FOUND', () => {
    const winners = [{ question: 1, answers: ['甲'] }];
    expect(planExport(single, 999, [1, 2], winners)).toEqual({
      writes: [],
      written: [],
      skipped: [
        { question: 1, reason: 'CELL_NOT_FOUND' },
        { question: 2, reason: 'NO_SUBMISSION' },
      ],
    });
    const blank: SheetData[] = [{ gid: 0, title: 'x', values: [['筆記']], merges: [] }];
    expect(planExport(blank, 0, [1], winners).skipped).toEqual([
      { question: 1, reason: 'CELL_NOT_FOUND' },
    ]);
  });

  it('只寫入指定的工作表，即使其他工作表也有相同題號', () => {
    const other = { ...single[0]!, gid: 7, title: '另一份' };
    const plan = planExport(
      [other, ...single],
      gidOf(single),
      [1],
      [{ question: 1, answers: ['甲'] }],
    );
    expect(plan.writes).toEqual([{ gid: gidOf(single), cell: 'G5', value: '甲' }]);
  });
});

describe('planExport：輸出', () => {
  it('written 與 skipped 依題號排序；同樣輸入得到同樣計畫（冪等）；不修改輸入', () => {
    const winners: WinnerAnswer[] = [
      { question: 5, answers: ['戊'] },
      { question: 1, answers: ['甲'] },
    ];
    const before = structuredClone(single);
    const a = planExport(single, gidOf(single), [6, 5, 1, 2], winners);
    const b = planExport(single, gidOf(single), [6, 5, 1, 2], winners);
    expect(a).toEqual(b);
    expect(a.written).toEqual([{ question: 1 }, { question: 5 }]);
    expect(a.skipped.map((s) => s.question)).toEqual([2, 6]);
    expect(single).toEqual(before);
  });
});

describe('planExport：作答格版面沿用匯入時的判斷（research D9，PR #71 審查）', () => {
  // 題組範本、「作答」表頭橫跨 G:H。把題組列的 G:H 合併拆開，模擬「左格小題號、右格答案」的學習單。
  const sheet = group[0]!;
  const isLabel = (r: number) => /^（\d+）$/.test(sheet.values[r]?.[6] ?? '');
  const splitMerges = sheet.merges.filter(
    (m) => !(m.startCol === 6 && m.endCol === 8 && isLabel(m.startRow)),
  );
  const withCells = (base: string[][], set: Record<string, string>) => {
    const values = base.map((row) => [...row]);
    for (const [a1, v] of Object.entries(set)) {
      const col = a1.charCodeAt(0) - 65;
      const row = Number(a1.slice(1)) - 1;
      while (values[row]!.length <= col) values[row]!.push('');
      values[row]![col] = v;
    }
    return values;
  };
  const winners: WinnerAnswer[] = [{ question: 2, answers: ['(1)', '(2)', '(3)'] }];

  it('沒有小題號、作答格未合併的題組：匯入為 shared，答案恰為「(1)」…時重複匯出仍寫同一格', () => {
    const plain = sheet.values.map((row) => row.map((v) => (/^（\d+）$/.test(v) ? '' : v)));
    const sheets = (values: string[][]) => [{ ...sheet, values, merges: splitMerges }];
    const layouts = new Map([[2, 'shared' as const]]);
    const first = planExport(sheets(plain), sheet.gid, [2], winners, layouts);
    expect(cells(first)).toEqual({ G7: '(1)', G8: '(2)', G9: '(3)' });
    const afterFirst = withCells(plain, cells(first));
    const second = planExport(sheets(afterFirst), sheet.gid, [2], winners, layouts);
    expect(cells(second)).toEqual(cells(first));
  });

  it('分格版面：匯入為 split，答案寫右格；重複匯出（右格已是「(1)」…）仍寫右格', () => {
    const sheets = (values: string[][]) => [{ ...sheet, values, merges: splitMerges }];
    const layouts = new Map([[2, 'split' as const]]);
    const first = planExport(sheets(sheet.values), sheet.gid, [2], winners, layouts);
    expect(cells(first)).toEqual({ H7: '(1)', H8: '(2)', H9: '(3)' });
    const second = planExport(
      sheets(withCells(sheet.values, cells(first))),
      sheet.gid,
      [2],
      winners,
      layouts,
    );
    expect(cells(second)).toEqual(cells(first));
  });

  it('匯入時是 split、文件被改成沒有右側答案格：CELL_NOT_FOUND，不改寫小題號', () => {
    const layouts = new Map([[2, 'split' as const]]);
    const plan = planExport(group, sheet.gid, [2], winners, layouts);
    expect(plan.writes).toEqual([]);
    expect(plan.skipped).toEqual([{ question: 2, reason: 'CELL_NOT_FOUND' }]);
  });
});
