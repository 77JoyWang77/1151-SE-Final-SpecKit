import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 002 FR-010（quickstart Q8）：大量資料時清單與表格在區塊內捲動。
// 表格內有給螢幕閱讀器的隱藏文字（AnswerBlanks 的 sr-only，絕對定位）。捲動區本身沒有定位時，
// 它們的定位基準是整個頁面，不受捲動區裁切，會把頁面撐出數千像素的空白。
// jsdom 不做版面配置，因此檢查樣式規則本身；實際行為以瀏覽器驗證（見 PR）。

const css = readFileSync(join(process.cwd(), 'src', 'styles', 'app.css'), 'utf8');

describe('表格捲動區裁切其中的絕對定位內容（002 FR-010）', () => {
  it('.table-scroll 是定位基準', () => {
    const rule = css.match(/\.table-scroll\s*\{([^}]*)\}/);
    expect(rule, '找不到 .table-scroll 規則').not.toBeNull();
    expect(rule![1]).toMatch(/position:\s*relative/);
  });
});
