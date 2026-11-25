import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { ApiError, type ApiClient } from '../src/api/client';
import { STORAGE_KEY } from '../src/api/session-store';
import type { Identity, SessionState } from '../src/api/types';

// T021：重新整理後直接恢復角色、組別與階段；401 回 Home；老師密碼從不進入任何儲存空間；
// 老師重新登入與學生重新加入後，畫面內容與伺服器 GET /state 一致（FR-024、US2 情境 5）。

const PASSWORD = 'pw-Secret-42';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

function serverState(overrides: Partial<SessionState> = {}): SessionState {
  return {
    code: 'ABC123',
    version: 7,
    phase: 'IN_PROGRESS',
    groupCount: 5,
    questions: [
      { number: 1, blankCount: 1 },
      { number: 2, blankCount: 3 },
    ],
    ...overrides,
  };
}

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getState: vi.fn(async () => serverState()),
    createSession: vi.fn(async () => ({ code: 'ABC123', teacherToken: 'tok-created' })),
    teacherLogin: vi.fn(async () => ({ teacherToken: 'tok-relogin' })),
    join: vi.fn(async (_c: string, g: number) => ({ studentToken: 'tok-joined', groupNumber: g })),
    // 已結束時學生端與老師端會查詢結果；沒有這個方法會在測試中拋出未處理的錯誤。
    getResults: vi.fn(async () => ({ results: [], myResults: [] })),
    ...overrides,
  } as unknown as ApiClient;
}

function storeIdentity(identity: Identity) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
}

function renderAt(path: string, api: ApiClient) {
  window.history.replaceState(null, '', path);
  return render(createElement(App, { api }));
}

function allStorageText(): string {
  const dump = (s: Storage) =>
    Array.from({ length: s.length }, (_, i) => {
      const k = s.key(i)!;
      return `${k}=${s.getItem(k)}`;
    }).join('\n');
  return `${dump(sessionStorage)}\n${dump(localStorage)}\n${document.cookie}`;
}

const teacher: Identity = { code: 'ABC123', role: 'TEACHER', token: 'tok-t', groupNumber: null };
const student: Identity = { code: 'ABC123', role: 'STUDENT', token: 'tok-s', groupNumber: 3 };

describe('重新整理後恢復', () => {
  it('老師在 /teacher 重新整理：以保存的 token 取快照，顯示正確階段', async () => {
    storeIdentity(teacher);
    const api = fakeApi();
    renderAt('/teacher', api);

    expect((await screen.findByTestId('phase')).textContent).toBe('進行中');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('老師端');
    expect(screen.getByTestId('session-code').textContent).toBe('ABC123');
    expect(api.getState).toHaveBeenCalledWith('ABC123', 'tok-t');
  });

  it('學生在 /student 重新整理：恢復組別與階段', async () => {
    storeIdentity(student);
    const api = fakeApi({ getState: vi.fn(async () => serverState({ phase: 'NOT_STARTED' })) });
    renderAt('/student', api);

    expect((await screen.findByTestId('phase')).textContent).toBe('尚未開始');
    expect(screen.getByTestId('group-number').textContent).toBe('第 3 組');
    expect(screen.getByText('等待老師開始搶答。')).toBeTruthy();
    expect(api.getState).toHaveBeenCalledWith('ABC123', 'tok-s');
  });

  it('已結束時學生畫面顯示已結束', async () => {
    storeIdentity(student);
    renderAt('/student', fakeApi({ getState: vi.fn(async () => serverState({ phase: 'ENDED' })) }));
    expect((await screen.findByTestId('phase')).textContent).toBe('已結束');
  });

  it('收到 401：清除身分並回到 Home', async () => {
    storeIdentity(teacher);
    const api = fakeApi({
      getState: vi.fn(async () => {
        throw new ApiError(401, 'UNAUTHORIZED', 'token 無效。');
      }),
    });
    renderAt('/teacher', api);

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('課堂搶答系統');
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('其他錯誤（如連線失敗）保留身分並可重試', async () => {
    storeIdentity(student);
    const getState = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。'))
      .mockResolvedValueOnce(serverState());
    renderAt('/student', fakeApi({ getState }));

    expect((await screen.findByRole('alert')).textContent).toBe('無法連線到伺服器。');
    expect(sessionStorage.getItem(STORAGE_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重試' }));
    expect((await screen.findByTestId('phase')).textContent).toBe('進行中');
  });

  it('較早發出、較晚回來的快照回應會被忽略，不覆蓋較新的畫面', async () => {
    storeIdentity(teacher);
    let resolveOld!: (s: SessionState) => void;
    const oldApi = fakeApi({
      getState: vi.fn(() => new Promise<SessionState>((r) => (resolveOld = r))),
    });
    const newApi = fakeApi({ getState: vi.fn(async () => serverState({ phase: 'IN_PROGRESS' })) });

    const view = renderAt('/teacher', oldApi);
    view.rerender(createElement(App, { api: newApi }));
    expect((await screen.findByTestId('phase')).textContent).toBe('進行中');

    resolveOld(serverState({ phase: 'NOT_STARTED' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId('phase').textContent).toBe('進行中');
  });

  it('沒有身分時直接進入 /teacher、/student 會回到 Home，不呼叫 API', async () => {
    const api = fakeApi();
    renderAt('/student', api);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(api.getState).not.toHaveBeenCalled();
  });

  it('身分屬於另一個角色時轉到該角色的頁面', async () => {
    storeIdentity(student);
    renderAt('/teacher', fakeApi());
    await waitFor(() => expect(window.location.pathname).toBe('/student'));
    expect((await screen.findByTestId('group-number')).textContent).toBe('第 3 組');
  });

  it('sessionStorage 無法使用時退回 Home', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const api = fakeApi();
    renderAt('/teacher', api);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(api.getState).not.toHaveBeenCalled();
  });

  it('進入時無法保存身分：留在 Home 並提示', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'QuotaExceededError');
    });
    renderAt('/', fakeApi());
    fireEvent.change(screen.getByLabelText('活動代碼'), { target: { value: 'ABC123' } });
    fireEvent.click(screen.getByRole('button', { name: '加入活動' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/無法保存登入狀態/);
    expect(window.location.pathname).toBe('/');
  });
});

describe('老師密碼從不出現在任何儲存空間', () => {
  it('建立活動後', async () => {
    const api = fakeApi();
    renderAt('/', api);
    fireEvent.change(screen.getByLabelText('活動密碼'), { target: { value: PASSWORD } });
    fireEvent.change(screen.getByLabelText('組別數量'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: '建立活動' }));

    expect((await screen.findByTestId('phase')).textContent).toBe('進行中');
    expect(window.location.pathname).toBe('/teacher');
    expect(allStorageText()).toContain('tok-created');
    expect(allStorageText()).not.toContain(PASSWORD);
  });

  it('老師重新登入後', async () => {
    renderAt('/', fakeApi());
    fireEvent.change(screen.getByLabelText('重新登入活動代碼'), { target: { value: 'ABC123' } });
    fireEvent.change(screen.getByLabelText('重新登入活動密碼'), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: '老師重新登入' }));

    await screen.findByTestId('phase');
    expect(allStorageText()).not.toContain(PASSWORD);
  });
});

describe('重新登入與重新加入後與伺服器一致', () => {
  it('老師重新登入：以新 token 取快照，畫面與 GET /state 一致', async () => {
    const state = serverState({ phase: 'ENDED', groupCount: 8 });
    const api = fakeApi({ getState: vi.fn(async () => state) });
    renderAt('/', api);
    fireEvent.change(screen.getByLabelText('重新登入活動代碼'), { target: { value: 'abc123' } });
    fireEvent.change(screen.getByLabelText('重新登入活動密碼'), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: '老師重新登入' }));

    expect((await screen.findByTestId('phase')).textContent).toBe('已結束');
    expect(api.getState).toHaveBeenCalledWith('ABC123', 'tok-relogin');
    expect(screen.getByText('8')).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY)!)).toEqual({
      code: 'ABC123',
      role: 'TEACHER',
      token: 'tok-relogin',
      groupNumber: null,
    });
  });

  it('學生以同一組別重新加入：取得新 token，恢復同一組別', async () => {
    storeIdentity({ ...student, token: 'tok-old' });
    const api = fakeApi();
    renderAt('/', api);
    fireEvent.change(screen.getByLabelText('活動代碼'), { target: { value: 'ABC123' } });
    fireEvent.change(screen.getByLabelText('組別編號'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '加入活動' }));

    expect((await screen.findByTestId('group-number')).textContent).toBe('第 3 組');
    expect(api.join).toHaveBeenCalledWith('ABC123', 3);
    expect(api.getState).toHaveBeenCalledWith('ABC123', 'tok-joined');
    expect(screen.getByTestId('phase').textContent).toBe('進行中');
  });
});
