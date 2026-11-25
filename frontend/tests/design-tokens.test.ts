import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// T004：設計 token 的淺色／深色值與對比契約（002 ui-contract §3；FR-014、FR-016、SC-005）。
// 讀取 tokens.css，依 WCAG 2.x 相對亮度公式計算每組「前景／背景」的對比。

// 測試從 frontend/ 目錄執行（npm --prefix frontend test）。
const TOKENS_PATH = join(process.cwd(), 'src', 'styles', 'tokens.css');

/** 取出以大括號括起的區塊內容（處理巢狀大括號）。 */
function blockAfter(source: string, opener: RegExp): string {
  const match = opener.exec(source);
  if (!match) throw new Error(`找不到區塊：${opener}`);
  let depth = 1;
  const start = match.index + match[0].length;
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i);
    }
  }
  throw new Error(`區塊沒有結尾：${opener}`);
}

function uiVariables(block: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const m of block.matchAll(/--ui-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    vars.set(m[1]!, m[2]!.trim());
  }
  return vars;
}

// 深色 media 區塊：使用者手動選擇淺色時（data-theme="light"）不套用（002 FR-022）。
const DARK_OPENER =
  /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme='light'\]\)\s*\{/;
/** 手動選擇深色時的區塊，內容須與深色 media 區塊完全相同。 */
const FORCED_DARK_OPENER = /(?:^|\})\s*:root\[data-theme='dark'\]\s*\{/m;

function load() {
  const css = readFileSync(TOKENS_PATH, 'utf8');
  const darkBlock = blockAfter(css, DARK_OPENER);
  // 淺色區塊 = 第一個 :root（深色 media 區塊在它之後）；先移除整個 media 區塊避免混入。
  const mediaStart = css.search(/@media\s*\(prefers-color-scheme:\s*dark\)/);
  const lightSource = mediaStart >= 0 ? css.slice(0, mediaStart) : css;
  const lightBlock = blockAfter(lightSource, /:root\s*\{/);
  return { css, light: uiVariables(lightBlock), dark: uiVariables(darkBlock) };
}

function channel(hex: string, start: number): number {
  const c = parseInt(hex.slice(start, start + 2), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** ui-contract §3 對比契約：[前景, 背景, 最低對比]。 */
const PAIRS: Array<[string, string, number]> = [
  ['ink', 'canvas', 4.5],
  ['ink', 'surface', 4.5],
  ['ink-muted', 'canvas', 4.5],
  ['ink-muted', 'surface', 4.5],
  ['on-primary', 'primary', 4.5],
  ['primary', 'surface', 4.5],
  ['phase-not-started-fg', 'phase-not-started-bg', 4.5],
  ['phase-in-progress-fg', 'phase-in-progress-bg', 4.5],
  ['phase-ended-fg', 'phase-ended-bg', 4.5],
  ['msg-success-fg', 'msg-success-bg', 4.5],
  ['msg-error-fg', 'msg-error-bg', 4.5],
  ['msg-notice-fg', 'msg-notice-bg', 4.5],
  ['msg-busy-fg', 'msg-busy-bg', 4.5],
  ['received-fg', 'received-bg', 4.5],
  ['not-sent-fg', 'surface', 4.5],
  ['focus', 'surface', 3],
  ['line', 'surface', 3],
];

describe('tokens.css', () => {
  const { css, light, dark } = load();

  it('淺色與深色的 --ui-* 變數名稱集合完全相同', () => {
    expect(light.size).toBeGreaterThan(0);
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
  });

  it('契約列出的顏色 token 都有定義，且值為 #rrggbb', () => {
    const names = new Set(PAIRS.flatMap(([fg, bg]) => [fg, bg]));
    names.add('canvas');
    for (const name of names) {
      expect(light.get(name), `淺色缺少 ${name}`).toMatch(HEX);
      expect(dark.get(name), `深色缺少 ${name}`).toMatch(HEX);
    }
  });

  it('提供字型、大字字級、圓角與觸控最小尺寸 token', () => {
    for (const name of ['font-sans', 'font-mono', 'text-display', 'radius', 'tap-min']) {
      expect(light.has(name), `缺少 ${name}`).toBe(true);
    }
    expect(light.get('tap-min')).toBe('2.75rem');
  });

  it('手動深色（data-theme="dark"）與系統深色使用完全相同的值，並宣告 color-scheme: dark（FR-022）', () => {
    // 多行值（字型清單）的縮排會因巢狀層級不同而不同，比較前把空白正規化。
    const normalize = (vars: Map<string, string>) =>
      [...vars.entries()].map(([k, v]) => [k, v.replace(/\s+/g, ' ')]).sort();
    const forced = uiVariables(blockAfter(css, FORCED_DARK_OPENER));
    expect(normalize(forced)).toEqual(normalize(dark));
    expect(blockAfter(css, FORCED_DARK_OPENER)).toMatch(/color-scheme:\s*dark/);
  });

  it('手動淺色（data-theme="light"）宣告 color-scheme: light', () => {
    expect(blockAfter(css, /:root\[data-theme='light'\]\s*\{/)).toMatch(/color-scheme:\s*light/);
  });

  it('宣告 color-scheme: light dark', () => {
    expect(css).toMatch(/color-scheme:\s*light dark/);
  });

  for (const scheme of ['淺色', '深色'] as const) {
    const vars = scheme === '淺色' ? light : dark;
    for (const [fg, bg, min] of PAIRS) {
      it(`${scheme}：${fg} 對 ${bg} 至少 ${min}:1`, () => {
        const f = vars.get(fg);
        const b = vars.get(bg);
        expect(f, `${scheme}缺少 ${fg}`).toMatch(HEX);
        expect(b, `${scheme}缺少 ${bg}`).toMatch(HEX);
        expect(contrast(f!, b!)).toBeGreaterThanOrEqual(min);
      });
    }
  }
});

// 002 FR-022：index.html 的內嵌腳本在樣式載入前套用保存的配色，避免閃現另一種配色。
describe('index.html 的配色內嵌腳本', () => {
  const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const inline = /<script>([\s\S]*?)<\/script>/.exec(head)?.[1];

  function run(stored: string | null, throwing = false) {
    document.documentElement.removeAttribute('data-theme');
    const storage = {
      getItem: (key: string) => {
        if (throwing) throw new Error('blocked');
        return key === 'buzz-in.theme' ? stored : null;
      },
    };
    new Function('localStorage', 'document', inline!)(storage, document);
    return document.documentElement.getAttribute('data-theme');
  }

  it('位於 <head>、在任何樣式與模組腳本之前', () => {
    expect(inline, '缺少內嵌腳本').toBeTruthy();
    const at = head.indexOf('<script>');
    for (const later of ['<link', '<script type="module"', '<style']) {
      const i = html.indexOf(later);
      if (i >= 0) expect(at).toBeLessThan(i);
    }
  });

  it('保存 light／dark 時設定 data-theme', () => {
    expect(run('dark')).toBe('dark');
    expect(run('light')).toBe('light');
  });

  it('尚未選擇、或值不合法（包含早期的 system）時不設定', () => {
    expect(run('system')).toBeNull();
    expect(run(null)).toBeNull();
    expect(run('purple')).toBeNull();
  });

  it('無法讀取 localStorage 時不出錯、不設定', () => {
    expect(run(null, true)).toBeNull();
  });
});

describe('index.html 的 theme-color（T002）', () => {
  it('兩個 theme-color 與 --ui-canvas 的淺色、深色值一致', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    const { light, dark } = load();
    const meta = (scheme: string) =>
      html
        .split('<meta')
        .find(
          (tag) => tag.includes('theme-color') && tag.includes(`(prefers-color-scheme: ${scheme})`),
        )
        ?.match(/content="(#[0-9a-f]{6})"/)?.[1];
    expect(meta('light')).toBe(light.get('canvas'));
    expect(meta('dark')).toBe(dark.get('canvas'));
  });
});
