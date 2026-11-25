// 002 FR-022：配色偏好（data-model §7；research U-D3）。
// 只在淺色與深色之間切換，沒有「跟隨系統」選項；尚未切換過時依系統設定。
// 只保存在這個瀏覽器的 localStorage，不送到伺服器；無法存取時視為尚未選擇，切換在本次頁面仍生效。
// index.html 的內嵌腳本以相同的鍵與規則在樣式載入前套用，兩處須一致。

export type ThemeChoice = 'light' | 'dark';

export const THEME_KEY = 'buzz-in.theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** 讀取保存的選擇；沒有、不合法（例如早期版本的 'system'）或無法讀取時回傳 null。 */
export function readTheme(): ThemeChoice | null {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

/** 系統目前的配色；不支援 matchMedia 的環境視為淺色。 */
export function systemTheme(): ThemeChoice {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
    ? 'dark'
    : 'light';
}

/** 監聽系統配色變化；回傳取消監聽的函式。 */
export function onSystemThemeChange(listener: (theme: ThemeChoice) => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(DARK_QUERY);
  const handler = (e: { matches: boolean }) => listener(e.matches ? 'dark' : 'light');
  query.addEventListener('change', handler);
  return () => query.removeEventListener('change', handler);
}

/** 套用使用者的選擇到 <html data-theme>，覆寫系統設定。 */
export function applyTheme(choice: ThemeChoice): void {
  document.documentElement.setAttribute('data-theme', choice);
}

/** 保存選擇；無法寫入時回傳 false（不拋出）。 */
export function saveTheme(choice: ThemeChoice): boolean {
  try {
    window.localStorage.setItem(THEME_KEY, choice);
    return true;
  } catch {
    return false;
  }
}
