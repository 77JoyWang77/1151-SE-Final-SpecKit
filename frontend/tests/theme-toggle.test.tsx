import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeToggle } from '../src/components/ui/ThemeToggle';

// 002 T052：配色切換（FR-022；data-model §7；ui-contract §2.2）。
// 右上角一個圖示按鈕，按一下在淺色與深色之間切換；沒有「跟隨系統」選項，尚未切換過時依系統設定。

const KEY = 'buzz-in.theme';
const html = () => document.documentElement;
const button = () => screen.getByRole('button', { name: '深色模式' });
const isDark = () => button().getAttribute('aria-pressed') === 'true';

/** 模擬系統配色；回傳可改變系統設定並通知監聽者的函式。 */
function mockSystem(dark: boolean) {
  let matches = dark;
  const listeners = new Set<(e: { matches: boolean }) => void>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return matches;
      },
      addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) =>
        listeners.delete(fn),
    })),
  );
  return (next: boolean) => {
    matches = next;
    listeners.forEach((fn) => fn({ matches: next }));
  };
}

beforeEach(() => {
  window.localStorage.clear();
  html().removeAttribute('data-theme');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  html().removeAttribute('data-theme');
});

describe('ThemeToggle', () => {
  it('只有一個按鈕，圖示不被讀出；沒有「跟隨系統」選項', () => {
    mockSystem(false);
    const { container } = render(<ThemeToggle />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByText('跟隨系統')).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('尚未切換過：依系統設定（淺色），<html> 沒有 data-theme', () => {
    mockSystem(false);
    render(<ThemeToggle />);
    expect(isDark()).toBe(false);
    expect(button().getAttribute('title')).toBe('切換為深色');
    expect(html().hasAttribute('data-theme')).toBe(false);
  });

  it('尚未切換過：依系統設定（深色）', () => {
    mockSystem(true);
    render(<ThemeToggle />);
    expect(isDark()).toBe(true);
    expect(button().getAttribute('title')).toBe('切換為淺色');
  });

  it('尚未切換過時，系統設定改變會跟著更新', () => {
    const setSystem = mockSystem(false);
    render(<ThemeToggle />);
    act(() => setSystem(true));
    expect(isDark()).toBe(true);
  });

  it('按一下切到另一種並保存；再按一下切回', () => {
    mockSystem(false);
    render(<ThemeToggle />);
    fireEvent.click(button());
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem(KEY)).toBe('dark');
    expect(isDark()).toBe(true);
    fireEvent.click(button());
    expect(html().getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem(KEY)).toBe('light');
    expect(isDark()).toBe(false);
  });

  it('切換過後，系統設定改變不再影響', () => {
    const setSystem = mockSystem(false);
    render(<ThemeToggle />);
    fireEvent.click(button()); // 選深色
    act(() => setSystem(false));
    expect(isDark()).toBe(true);
    expect(html().getAttribute('data-theme')).toBe('dark');
  });

  it('重新掛載時依保存值還原（不論系統設定）', () => {
    mockSystem(true);
    window.localStorage.setItem(KEY, 'light');
    render(<ThemeToggle />);
    expect(isDark()).toBe(false);
    expect(html().getAttribute('data-theme')).toBe('light');
  });

  it('保存值不合法（包含早期的 system）時視為尚未選擇', () => {
    mockSystem(true);
    for (const bad of ['system', 'purple']) {
      window.localStorage.setItem(KEY, bad);
      const { unmount } = render(<ThemeToggle />);
      expect(isDark()).toBe(true);
      expect(html().hasAttribute('data-theme')).toBe(false);
      unmount();
    }
  });

  it('localStorage 無法存取時不出錯，切換在本次頁面仍生效', () => {
    mockSystem(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<ThemeToggle />);
    fireEvent.click(button());
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(isDark()).toBe(true);
  });

  it('沒有 matchMedia 的環境視為淺色，不出錯', () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<ThemeToggle />);
    expect(isDark()).toBe(false);
  });

  it('切換不發出網路請求', () => {
    mockSystem(false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<ThemeToggle />);
    fireEvent.click(button());
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
