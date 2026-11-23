import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { navigate, resolveRoute } from '../src/router';
import type { ApiClient } from '../src/api/client';

// T018：路由 `/`（Home）、`/teacher`（TeacherConsole）、`/student`（StudentBoard）。
// 身分恢復（T019）另見 session-restore.test.ts；此處只驗證路由本身。

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const api = {} as ApiClient;

describe('resolveRoute', () => {
  it.each([
    ['/', 'home'],
    ['/teacher', 'teacher'],
    ['/teacher/', 'teacher'],
    ['/student', 'student'],
    ['/student/', 'student'],
    ['/anything', 'home'],
    ['/teacherX', 'home'],
  ])('%s → %s', (path, route) => {
    expect(resolveRoute(path)).toBe(route);
  });
});

describe('路由', () => {
  it('`/` 顯示 Home', () => {
    window.history.replaceState(null, '', '/');
    render(<App api={api} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('課堂搶答系統');
  });

  it('未知路徑退回 Home', () => {
    window.history.replaceState(null, '', '/nope');
    render(<App api={api} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('課堂搶答系統');
  });

  it('navigate 會更新網址並切換頁面；上一頁可返回', () => {
    window.history.replaceState(null, '', '/');
    render(<App api={api} />);
    act(() => navigate('/nope-again'));
    expect(window.location.pathname).toBe('/nope-again');

    act(() => navigate('/', { replace: true }));
    expect(window.location.pathname).toBe('/');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('課堂搶答系統');
  });
});
