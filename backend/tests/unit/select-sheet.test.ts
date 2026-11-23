import { describe, expect, it } from 'vitest';
import type { SheetData } from '../../src/guided-notes/gateway.js';
import { parseGuidedNotes } from '../../src/guided-notes/select-sheet.js';
import { loadFixture } from '../helpers/fixtures.js';

// T037：從整份試算表選出題目所在的工作表，並檢查題號不重複（research D9 步驟 6）。

const intro: SheetData = { gid: 9, title: '說明', values: [['說明文字'], ['1']], merges: [] };

describe('parseGuidedNotes', () => {
  it('單一工作表：回傳該工作表的 gid 與題目', () => {
    const result = parseGuidedNotes(loadFixture('single-template-variant.json'));
    expect(result).toMatchObject({ ok: true, gid: 42 });
    if (result.ok) expect(result.questions.map((q) => q.number)).toEqual([1, 2, 3, 4]);
  });

  it('略過沒有表頭的工作表，採用第一個找得到題號的工作表', () => {
    const result = parseGuidedNotes([
      intro,
      ...loadFixture('group-template.json'),
      ...loadFixture('single-template.json'),
    ]);
    expect(result).toMatchObject({ ok: true, gid: 0 });
    if (result.ok) expect(result.questions.map((q) => q.blankCount)).toEqual([1, 3, 1, 2, 1]);
  });

  it('BLANK_NOT_FOUND 直接回報，不改用後面的工作表', () => {
    // 題號 3 的作答格改為「從上一列（分隔列）開始」的合併，使它不屬於本題範圍內的填空。
    const [broken] = loadFixture('single-template.json');
    const row = broken!.values.findIndex((r) => r[1] === '3');
    broken!.merges = broken!.merges
      .filter((m) => !(m.startCol === 6 && m.startRow === row))
      .concat({ startRow: row - 1, endRow: row + 1, startCol: 6, endCol: 8 });
    const result = parseGuidedNotes([broken!, ...loadFixture('group-template.json')]);
    expect(result).toMatchObject({ ok: false, error: 'BLANK_NOT_FOUND' });
  });

  it('題號重複 → DUPLICATE_QUESTION，訊息指出題號', () => {
    const [sheet] = loadFixture('single-template.json');
    const row = sheet!.values.findIndex((r) => r[1] === '5');
    sheet!.values[row]![1] = '1';
    const result = parseGuidedNotes([sheet!]);
    expect(result).toMatchObject({ ok: false, error: 'DUPLICATE_QUESTION' });
    if (!result.ok) expect(result.message).toContain('1');
  });

  it.each([
    ['沒有工作表', []],
    ['所有工作表都沒有表頭', [intro, { ...intro, gid: 10 }]],
  ])('%s → NO_QUESTIONS', (_label, sheets) => {
    const result = parseGuidedNotes(sheets as SheetData[]);
    expect(result).toMatchObject({ ok: false, error: 'NO_QUESTIONS' });
    if (!result.ok) expect(result.message).not.toBe('');
  });
});
