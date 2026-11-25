import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 002 T058：互動動畫的限制（FR-023；ui-contract §2.5）。
// 只允許 200ms 以內的動畫、禁止 transition: all，且使用者偏好減少動態效果時全部關閉。

const SRC = join(process.cwd(), 'src');
const css = readFileSync(join(SRC, 'styles', 'app.css'), 'utf8');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}
const tsx = tsxFiles(SRC).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

/** CSS 中的時間值（毫秒）：150ms、0.2s、.15s。 */
function cssDurations(text: string): number[] {
  return [...text.matchAll(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)].map(([, n, unit]) =>
    unit === 'ms' ? Number(n) : Number(n) * 1000,
  );
}

describe('FR-023 動畫限制', () => {
  it('app.css 的每個時間值都不超過 200ms', () => {
    const durations = cssDurations(css);
    expect(durations.length).toBeGreaterThan(0);
    for (const d of durations) expect(d).toBeLessThanOrEqual(200);
  });

  it('元件 className 的 duration-* 都不超過 200ms', () => {
    for (const { path, text } of tsx) {
      for (const [, n] of text.matchAll(/\bduration-(\d+)\b/g)) {
        expect(Number(n), path).toBeLessThanOrEqual(200);
      }
    }
  });

  it('不使用 transition: all 或 transition-all', () => {
    expect(css).not.toMatch(/transition(-property)?\s*:\s*all\b/);
    for (const { path, text } of tsx) expect(text, path).not.toMatch(/\btransition-all\b/);
  });

  it('偏好減少動態效果時關閉所有 animation 與 transition', () => {
    const at = css.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(at, '缺少 prefers-reduced-motion 區塊').toBeGreaterThanOrEqual(0);
    const block = css.slice(at, at + 600);
    expect(block).toMatch(/animation:\s*none/);
    expect(block).toMatch(/transition:\s*none/);
  });
});

describe('展開動畫不削弱文字對比（002 FR-014；ui-contract §2.4）', () => {
  it('reveal-down 只做高度展開，keyframes 內沒有 opacity、filter 或混合模式', () => {
    // .reveal 的內容含組數、答案與名次，容器淡入會降低文字的實際對比。
    const start = css.indexOf('@keyframes reveal-down');
    expect(start, '缺少 reveal-down keyframes').toBeGreaterThanOrEqual(0);
    const block = css.slice(start, css.indexOf('@layer components', start));
    expect(block).toMatch(/grid-template-rows/);
    expect(block).not.toMatch(/\b(opacity|filter|mix-blend-mode)\s*:/);
  });
});
