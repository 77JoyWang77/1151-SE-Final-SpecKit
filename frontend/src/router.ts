import { useSyncExternalStore } from 'react';

// 三個頁面的極簡路由（T018）：只需要 history API，不引入路由套件（constitution VII）。
// 展示模式下伺服器對非 /api/ 路徑回 index.html，重新整理 /teacher、/student 仍會載入此程式。

export type Route = 'home' | 'teacher' | 'student';

export function resolveRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/teacher') return 'teacher';
  if (path === '/student') return 'student';
  return 'home';
}

export function pathFor(route: Route): string {
  return route === 'home' ? '/' : `/${route}`;
}

const NAVIGATE_EVENT = 'app:navigate';

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (options.replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(NAVIGATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(NAVIGATE_EVENT, onChange);
  };
}

export function useRoute(): Route {
  return resolveRoute(useSyncExternalStore(subscribe, () => window.location.pathname));
}
