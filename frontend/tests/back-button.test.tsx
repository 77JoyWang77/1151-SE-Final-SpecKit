import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApiClient } from '../src/api/client';
import { App } from '../src/App';

// 002 FR-028：老師端與學生端有「返回首頁」，首頁沒有；按下只換頁，不清除此分頁的身分。

const api = new Proxy({}, { get: () => () => new Promise(() => {}) }) as unknown as ApiClient;
const IDENTITY = 'buzz-in.identity';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('返回首頁', () => {
  it('首頁不顯示', () => {
    render(<App api={api} />);
    expect(screen.queryByRole('button', { name: '返回首頁' })).toBeNull();
  });

  it.each(['/teacher', '/student'])('%s 按下後回到首頁，身分仍保留', (path) => {
    const identity = JSON.stringify({
      code: 'ABC123',
      role: path === '/teacher' ? 'TEACHER' : 'STUDENT',
      token: 't',
      groupNumber: path === '/teacher' ? null : 1,
    });
    sessionStorage.setItem(IDENTITY, identity);
    window.history.replaceState(null, '', path);
    render(<App api={api} />);
    fireEvent.click(screen.getByRole('button', { name: '返回首頁' }));
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByRole('button', { name: '返回首頁' })).toBeNull();
    expect(sessionStorage.getItem(IDENTITY)).toBe(identity);
  });
});
