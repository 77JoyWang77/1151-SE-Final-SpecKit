import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 002 FR-013（quickstart Q7）：鍵盤焦點隨時可見。
// 寬螢幕時活動資訊區固定在頂端；沒有保留捲動空間時，用 Shift+Tab 往回走的焦點會停在它下面而看不到。
// jsdom 不做版面配置，因此檢查樣式規則本身；實際行為以瀏覽器驗證（見 PR）。

const css = readFileSync(join(process.cwd(), 'src', 'styles', 'app.css'), 'utf8');

/** 活動資訊區固定在頂端的那個 @media 區塊（以大括號配對取出）。 */
function stickyMediaBlock(): string {
  const starts = [...css.matchAll(/@media \(min-width: 64rem\) \{/g)].map((m) => m.index);
  for (const start of starts) {
    let depth = 0;
    for (let i = css.indexOf('{', start); i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      if (css[i] === '}' && --depth === 0) {
        const block = css.slice(start, i + 1);
        if (/\.session-info\s*\{[^}]*position:\s*sticky/.test(block)) return block;
        break;
      }
    }
  }
  return '';
}

describe('固定的活動資訊區不遮住鍵盤焦點（002 FR-013）', () => {
  it('固定區塊之後的可聚焦元素保留捲動邊距，且大於資訊區最高的高度（202px）', () => {
    const block = stickyMediaBlock();
    expect(block, '找不到活動資訊區的 sticky 規則').not.toBe('');
    const rule = block.match(
      /\.session-info ~ \* :is\(([^)]*)\)\s*\{[^}]*scroll-margin-top:\s*([\d.]+)rem/,
    );
    expect(rule, '缺少 scroll-margin-top').not.toBeNull();
    // 表格的捲動區沒有 tabindex，但瀏覽器仍可讓它取得焦點，需一併涵蓋。
    for (const target of ['button', 'input', 'select', '[tabindex]', '.table-scroll']) {
      expect(rule![1]).toContain(target);
    }
    // 1920×1080 量得最高 202px；另需容納焦點框與外距。
    expect(Number(rule![2]) * 16).toBeGreaterThanOrEqual(210);
  });

  it('不使用整頁的 scroll-padding：焦點移到固定區塊內的按鈕時頁面會自行往上跳', () => {
    expect(css).not.toMatch(/scroll-padding(-top|-block)?\s*:/);
  });
});
