import { useEffect, useState } from 'react';
import {
  applyTheme,
  onSystemThemeChange,
  readTheme,
  saveTheme,
  systemTheme,
  type ThemeChoice,
} from '../../theme';

// 002 FR-022：右上角的配色切換按鈕（ui-contract §2.2）。
// 淺色顯示太陽、深色顯示月亮；按一下在淺色與深色之間切換，沒有「跟隨系統」選項。
// 尚未切換過時依系統設定（且跟著系統變化）；只改畫面配色，不呼叫任何 API。

export function ThemeToggle() {
  // chosen：使用者的選擇（null＝尚未切換過）；system：目前的系統配色。
  const [chosen, setChosen] = useState<ThemeChoice | null>(() => {
    const saved = readTheme();
    // 與 index.html 內嵌腳本對齊：有保存值就套用；沒有時清掉不合法值可能留下的屬性。
    if (saved) applyTheme(saved);
    else document.documentElement.removeAttribute('data-theme');
    return saved;
  });
  const [system, setSystem] = useState<ThemeChoice>(systemTheme);

  useEffect(() => onSystemThemeChange(setSystem), []);

  const theme = chosen ?? system;
  const dark = theme === 'dark';

  function toggle() {
    const next: ThemeChoice = dark ? 'light' : 'dark';
    applyTheme(next);
    saveTheme(next);
    setChosen(next);
  }

  return (
    <button
      type="button"
      aria-label="深色模式"
      aria-pressed={dark}
      title={dark ? '切換為淺色' : '切換為深色'}
      onClick={toggle}
      className="inline-flex size-11 items-center justify-center rounded-full border-line-subtle p-0 text-ink-muted shadow-sm"
    >
      {/* 太陽與月亮疊在同一位置淡入淡出（FR-023③），按鈕尺寸不變。 */}
      <span className="relative block size-[22px]">
        <span
          className={`absolute inset-0 transition-opacity duration-150 ${dark ? 'opacity-0' : 'opacity-100'}`}
        >
          <SunIcon />
        </span>
        <span
          className={`absolute inset-0 transition-opacity duration-150 ${dark ? 'opacity-100' : 'opacity-0'}`}
        >
          <MoonIcon />
        </span>
      </span>
    </button>
  );
}

const ICON = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

function SunIcon() {
  return (
    <svg {...ICON}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg {...ICON}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
    </svg>
  );
}
