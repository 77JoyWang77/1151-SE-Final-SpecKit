import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TeacherConsole } from '../src/pages/TeacherConsole';
import { ApiError, type ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import type { Identity, SessionState } from '../src/api/types';
import { FakeEventSource } from './helpers/fake-event-source';

// T046：老師端開啟／結束按鈕與即時階段顯示（US2、FR-009、FR-011、FR-012；quickstart V5）。

const identity: Identity = { code: 'ABC123', role: 'TEACHER', token: 'tok', groupNumber: null };

function state(overrides: Partial<SessionState> = {}): SessionState {
  return {
    code: 'ABC123',
    version: 5,
    phase: 'NOT_STARTED',
    groupCount: 4,
    questions: [{ number: 1, blankCount: 1 }],
    submissions: [],
    ...overrides,
  };
}

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getState: vi.fn(async () => state()),
    getEventsTicket: vi.fn(async () => ({ ticket: 't', expiresInSeconds: 60 })),
    start: vi.fn(async () => state({ version: 6, phase: 'IN_PROGRESS' })),
    end: vi.fn(async () => state({ version: 7, phase: 'ENDED' })),
    ...overrides,
  } as unknown as ApiClient;
}

async function renderConsole(api: ApiClient) {
  render(<TeacherConsole api={api} />);
  await screen.findByTestId('phase');
  // 等同步連線建立後開啟，讓 SyncClient 取得快照。
  await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
  await act(async () => FakeEventSource.current().open());
}

const phaseText = () => screen.getByTestId('phase').textContent;

beforeEach(() => {
  FakeEventSource.install();
  window.sessionStorage.clear();
  saveIdentity(identity);
  window.history.replaceState(null, '', '/teacher');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('老師端階段按鈕', () => {
  it('尚未開始：只有「開啟搶答」可用，沒有「結束搶答」', async () => {
    await renderConsole(fakeApi());
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole('button', { name: '結束搶答' })).toBeNull();
  });

  it('按下開啟 → 以老師 token 呼叫 start，畫面立即顯示進行中並換成「結束搶答」', async () => {
    const api = fakeApi();
    await renderConsole(api);
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    await waitFor(() => expect(phaseText()).toBe('進行中'));
    expect(api.start).toHaveBeenCalledWith('ABC123', 'tok');
    expect((screen.getByRole('button', { name: '結束搶答' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole('button', { name: '開啟搶答' })).toBeNull();
  });

  it('進行中按下結束 → 呼叫 end，顯示已結束，兩個按鈕都消失（不可重新開啟）', async () => {
    const api = fakeApi({ getState: vi.fn(async () => state({ phase: 'IN_PROGRESS' })) });
    await renderConsole(api);
    fireEvent.click(screen.getByRole('button', { name: '結束搶答' }));
    await waitFor(() => expect(phaseText()).toBe('已結束'));
    expect(api.end).toHaveBeenCalledWith('ABC123', 'tok');
    expect(screen.queryByRole('button', { name: '開啟搶答' })).toBeNull();
    expect(screen.queryByRole('button', { name: '結束搶答' })).toBeNull();
    // 002 FR-009：已結束時不再顯示階段控制區塊（原本只顯示「無法重新開啟」說明），仍無法重新開啟。
    expect(screen.queryByRole('heading', { name: '階段控制' })).toBeNull();
  });

  it('操作回應比同步事件舊時不會把畫面倒退回舊階段', async () => {
    let release!: (s: SessionState) => void;
    const api = fakeApi({
      start: vi.fn(() => new Promise<SessionState>((r) => (release = r))),
    });
    await renderConsole(api);
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    // 回應還沒回來，同步事件已先送達：開啟（6）、結束（7）。
    await act(async () => {
      FakeEventSource.current().emit('phase', { version: 6, phase: 'IN_PROGRESS' });
      FakeEventSource.current().emit('phase', { version: 7, phase: 'ENDED' });
    });
    await act(async () => release(state({ version: 6, phase: 'IN_PROGRESS' })));
    expect(phaseText()).toBe('已結束');
  });

  it('尚未匯入題目：開啟按鈕停用並提示，不會呼叫 start（V5）', async () => {
    const api = fakeApi({ getState: vi.fn(async () => state({ questions: [] })) });
    await renderConsole(api);
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('請先匯入題目才能開啟搶答。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    expect(api.start).not.toHaveBeenCalled();
  });

  it('送出期間按鈕停用，避免連點重複送出', async () => {
    let release!: (s: SessionState) => void;
    const api = fakeApi({
      start: vi.fn(() => new Promise<SessionState>((r) => (release = r))),
    });
    await renderConsole(api);
    const button = screen.getByRole('button', { name: '開啟搶答' });
    fireEvent.click(button);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(api.start).toHaveBeenCalledTimes(1);
    await act(async () => release(state({ version: 6, phase: 'IN_PROGRESS' })));
  });

  it('伺服器拒絕（409）時顯示伺服器訊息，階段不變，可再試', async () => {
    const api = fakeApi({
      start: vi.fn(async () => {
        throw new ApiError(409, 'NO_QUESTIONS_IMPORTED', '尚未匯入任何題目。');
      }),
    });
    await renderConsole(api);
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    expect((await screen.findByRole('alert')).textContent).toBe('尚未匯入任何題目。');
    expect(phaseText()).toBe('尚未開始');
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('錯誤後重試成功，舊的錯誤訊息消失', async () => {
    const start = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(409, 'NO_QUESTIONS_IMPORTED', '尚未匯入任何題目。'))
      .mockResolvedValueOnce(state({ version: 6, phase: 'IN_PROGRESS' }));
    await renderConsole(fakeApi({ start } as unknown as Partial<ApiClient>));
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    await waitFor(() => expect(phaseText()).toBe('進行中'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('網路失敗時顯示一般錯誤訊息', async () => {
    const api = fakeApi({
      start: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    await renderConsole(api);
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/失敗|稍後/);
  });

  it('401：清除身分並回 Home', async () => {
    const api = fakeApi({
      start: vi.fn(async () => {
        throw new ApiError(401, 'UNAUTHORIZED', '未登入');
      }),
    });
    await renderConsole(api);
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(window.sessionStorage.getItem('buzz-in.identity')).toBeNull();
  });
});

describe('REST 回應先到、舊的同步資料後到（不可倒退，constitution V）', () => {
  async function endedViaRest() {
    const api = fakeApi();
    await renderConsole(api); // 同步端目前 version 5
    fireEvent.click(screen.getByRole('button', { name: '開啟搶答' }));
    await waitFor(() => expect(phaseText()).toBe('進行中')); // REST 回應 v6
    fireEvent.click(screen.getByRole('button', { name: '結束搶答' }));
    await waitFor(() => expect(phaseText()).toBe('已結束')); // REST 回應 v7
    return api;
  }

  it('延遲抵達的舊 phase 事件（version 6）不會把已結束的畫面倒退成進行中', async () => {
    await endedViaRest();
    await act(async () =>
      FakeEventSource.current().emit('phase', { version: 6, phase: 'IN_PROGRESS' }),
    );
    expect(phaseText()).toBe('已結束');
    expect(screen.queryByRole('button', { name: '結束搶答' })).toBeNull();
  });

  it('延遲抵達的舊 questions 事件也不會覆蓋較新的狀態', async () => {
    await endedViaRest();
    await act(async () =>
      FakeEventSource.current().emit('questions', {
        version: 6,
        questions: [
          { number: 7, blankCount: 1 },
          { number: 8, blankCount: 1 },
          { number: 9, blankCount: 1 },
        ],
      }),
    );
    expect(screen.getByTestId('question-count').textContent).toBe('1');
  });

  it('重連時較舊的快照（version 5）不會覆蓋已採用的 REST 結果', async () => {
    const api = await endedViaRest();
    (api.getState as ReturnType<typeof vi.fn>).mockResolvedValue(state({ version: 5 }));
    const first = FakeEventSource.current();
    vi.useFakeTimers();
    await act(async () => {
      first.fail();
      await vi.advanceTimersByTimeAsync(1100);
    });
    vi.useRealTimers();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(2));
    await act(async () => FakeEventSource.current().open());
    await waitFor(() => expect(api.getState).toHaveBeenCalledTimes(3));
    expect(phaseText()).toBe('已結束');
  });

  it('更新的同步事件（version 8）仍會正常套用', async () => {
    await endedViaRest();
    await act(async () =>
      FakeEventSource.current().emit('questions', {
        version: 8,
        questions: [
          { number: 1, blankCount: 1 },
          { number: 2, blankCount: 1 },
        ],
      }),
    );
    expect(screen.getByTestId('question-count').textContent).toBe('2');
  });
});

describe('階段控制與匯出（US6）的整合', () => {
  const exportButtons = () =>
    ['匯出至 Guided Notes', '下載 CSV'].map(
      (name) => screen.getByRole('button', { name }) as HTMLButtonElement,
    );

  it('進行中匯出與下載 CSV 都停用；老師按下結束後，不需重新整理就變可用', async () => {
    await renderConsole(fakeApi({ getState: vi.fn(async () => state({ phase: 'IN_PROGRESS' })) }));
    // 002 FR-009：進行中不顯示匯出區塊（原本為停用），結束前仍無法匯出。
    expect(screen.queryByRole('button', { name: '匯出至 Guided Notes' })).toBeNull();
    expect(screen.queryByRole('button', { name: '下載 CSV' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '結束搶答' }));
    await waitFor(() => expect(phaseText()).toBe('已結束'));
    expect(exportButtons().map((b) => b.disabled)).toEqual([false, false]);
  });

  it('其他裝置結束搶答（phase 事件）時，匯出按鈕同樣即時變可用', async () => {
    await renderConsole(fakeApi({ getState: vi.fn(async () => state({ phase: 'IN_PROGRESS' })) }));
    await act(async () => FakeEventSource.current().emit('phase', { version: 6, phase: 'ENDED' }));
    expect(exportButtons().map((b) => b.disabled)).toEqual([false, false]);
  });
});

describe('老師端即時同步（FR-011）', () => {
  it('其他分頁或裝置造成的 phase 事件，不需重新整理就更新階段與按鈕', async () => {
    await renderConsole(fakeApi());
    await act(async () =>
      FakeEventSource.current().emit('phase', { version: 6, phase: 'IN_PROGRESS' }),
    );
    expect(phaseText()).toBe('進行中');
    expect((screen.getByRole('button', { name: '結束搶答' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('questions 事件更新題數，並讓原本停用的開啟按鈕變可用', async () => {
    const api = fakeApi({ getState: vi.fn(async () => state({ questions: [] })) });
    await renderConsole(api);
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await act(async () =>
      FakeEventSource.current().emit('questions', {
        version: 6,
        questions: [{ number: 1, blankCount: 2 }],
      }),
    );
    expect(screen.getByTestId('question-count').textContent).toBe('1');
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('卸載時關閉同步連線', async () => {
    render(<TeacherConsole api={fakeApi()} />);
    await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
    const source = FakeEventSource.current();
    cleanup();
    expect(source.closed).toBe(true);
  });

  it('同步連線網址只含一次性 ticket，不含長效 token', async () => {
    await renderConsole(fakeApi());
    const url = FakeEventSource.current().url;
    expect(url).toContain('ticket=t');
    expect(url).not.toContain('tok');
  });
});
