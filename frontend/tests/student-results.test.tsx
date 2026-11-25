import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StudentBoard } from '../src/pages/StudentBoard';
import { ApiError, type ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import type { Identity, ResultsResponse, SessionState } from '../src/api/types';
import { FakeEventSource } from './helpers/fake-event-source';

// T063：學生端結果畫面（US5、FR-020～FR-022、FR-028、FR-029；quickstart V18）。
// 進行中只顯示自己組別的狀態；ENDED 顯示每題勝者與自己組別各題的答案與順位；
// 沒有結果、或某題無人作答時顯示空狀態。畫面不得出現 seq 或 receivedAt。

const identity: Identity = { code: 'ABC123', role: 'STUDENT', token: 'stu', groupNumber: 2 };

function state(overrides: Partial<SessionState> = {}): SessionState {
  return {
    code: 'ABC123',
    version: 10,
    phase: 'ENDED',
    groupCount: 4,
    questions: [
      { number: 1, blankCount: 1 },
      { number: 2, blankCount: 3 },
      { number: 3, blankCount: 1 },
    ],
    mySubmissions: [],
    ...overrides,
  };
}

const RESULTS: ResultsResponse = {
  results: [
    { question: 1, winner: { groupNumber: 3, answers: ['CPU'] } },
    { question: 2, winner: { groupNumber: 2, answers: ['甲', '乙', '丙'] } },
    { question: 3, winner: null },
  ],
  myResults: [
    { question: 1, answers: ['記憶體'], rank: 2 },
    { question: 2, answers: ['甲', '乙', '丙'], rank: 1 },
  ],
};

function fakeApi(initial: SessionState, overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getState: vi.fn(async () => initial),
    getEventsTicket: vi.fn(async () => ({ ticket: 't', expiresInSeconds: 60 })),
    getResults: vi.fn(async () => RESULTS),
    ...overrides,
  } as unknown as ApiClient;
}

async function renderBoard(initial: SessionState = state(), overrides: Partial<ApiClient> = {}) {
  const api = fakeApi(initial, overrides);
  render(<StudentBoard api={api} />);
  await screen.findByTestId('phase');
  await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
  await act(async () => FakeEventSource.current().open());
  return api;
}

const emit = (type: string, data: unknown) =>
  act(async () => FakeEventSource.current().emit(type, data));
const winnerRows = () =>
  within(screen.getByRole('list', { name: '每題搶答成功' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);
const mineRows = () =>
  within(screen.getByRole('list', { name: '本組各題答案與順位' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

beforeEach(() => {
  FakeEventSource.install();
  window.sessionStorage.clear();
  saveIdentity(identity);
  window.history.replaceState(null, '', '/student');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('進行中與尚未開始：沒有結果', () => {
  it('進行中只顯示自己組別的送出狀態，不呼叫結果端點', async () => {
    const api = await renderBoard(
      state({ phase: 'IN_PROGRESS', mySubmissions: [{ question: 1, answers: ['a'] }] }),
    );
    expect(screen.getByTestId('own-status').textContent).toBe('本組已送出 1 / 3 題');
    expect(screen.queryByText('搶答結果')).toBeNull();
    expect(api.getResults).not.toHaveBeenCalled();
  });

  it('進行中送出後，自己組別的狀態即時更新（ack）', async () => {
    await renderBoard(state({ phase: 'IN_PROGRESS' }));
    expect(screen.getByTestId('own-status').textContent).toBe('本組已送出 0 / 3 題');
    await emit('ack', { version: 11, question: 2, answers: ['a', 'b', 'c'], revised: false });
    expect(screen.getByTestId('own-status').textContent).toBe('本組已送出 1 / 3 題');
  });

  it('送出狀態只計算目前題目清單內的題號', async () => {
    await renderBoard(
      state({
        phase: 'IN_PROGRESS',
        mySubmissions: [
          { question: 1, answers: ['a'] },
          { question: 99, answers: ['不存在的題'] },
        ],
      }),
    );
    expect(screen.getByTestId('own-status').textContent).toBe('本組已送出 1 / 3 題');
  });

  it('尚未開始：沒有結果也沒有送出狀態', async () => {
    const api = await renderBoard(state({ phase: 'NOT_STARTED' }));
    expect(screen.queryByTestId('own-status')).toBeNull();
    expect(screen.queryByText('搶答結果')).toBeNull();
    expect(api.getResults).not.toHaveBeenCalled();
  });
});

describe('已結束：每題勝者（FR-022）', () => {
  it('以學生 token 取得結果，列出每題勝者組別與答案；無人作答明確標示', async () => {
    const api = await renderBoard();
    await screen.findByRole('list', { name: '每題搶答成功' });
    expect(api.getResults).toHaveBeenCalledWith('ABC123', 'stu');
    expect(winnerRows()).toEqual([
      '第 1 題：第 3 組　答案：「CPU」',
      '第 2 題：第 2 組（本組）　答案：「甲」「乙」「丙」',
      '第 3 題：無人作答',
    ]);
  });

  it('選題查看：本組搶到的題目除了底色，也以「（本組）」文字標示（FR-002、FR-013）', async () => {
    await renderBoard();
    const select = (await screen.findByLabelText('選擇題目查看結果')) as HTMLSelectElement;
    const detail = () => document.querySelector('.result-detail')!;
    expect(detail().textContent).not.toContain('（本組）');
    fireEvent.change(select, { target: { value: '2' } });
    expect(detail().getAttribute('data-own')).toBe('true');
    expect(detail().textContent).toContain('第 2 組搶答成功（本組）');
  });

  it('進行中途收到 phase=ENDED：先顯示載入，之後自動出現結果，不需重新整理', async () => {
    let release!: (r: ResultsResponse) => void;
    const getResults = vi.fn(() => new Promise<ResultsResponse>((r) => (release = r)));
    await renderBoard(state({ phase: 'IN_PROGRESS' }), {
      getResults,
    } as unknown as Partial<ApiClient>);
    await emit('phase', { version: 11, phase: 'ENDED' });
    expect(screen.getByText('載入結果中…')).toBeTruthy();
    await act(async () => release(RESULTS));
    expect(winnerRows()).toHaveLength(3);
    expect(screen.queryByText('載入結果中…')).toBeNull();
    expect(screen.queryByTestId('own-status')).toBeNull();
  });

  it('結果只取一次：之後的其他事件不會重複呼叫', async () => {
    const api = await renderBoard();
    await screen.findByRole('list', { name: '每題搶答成功' });
    await emit('questions', { version: 11, questions: [{ number: 1, blankCount: 1 }] });
    expect(api.getResults).toHaveBeenCalledTimes(1);
  });
});

describe('已結束：自己組別的答案與順位（FR-022）', () => {
  it('列出本組各題答案與順位', async () => {
    await renderBoard();
    await screen.findByRole('list', { name: '本組各題答案與順位' });
    expect(mineRows()).toEqual([
      '第 1 題：「記憶體」　順位：第 2 名',
      '第 2 題：「甲」「乙」「丙」　順位：第 1 名',
    ]);
  });

  it('本組沒有作答任何題目：顯示空狀態', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => ({ ...RESULTS, myResults: [] })),
    } as unknown as Partial<ApiClient>);
    expect(await screen.findByText('本組沒有作答任何題目。')).toBeTruthy();
    expect(screen.queryByRole('list', { name: '本組各題答案與順位' })).toBeNull();
  });

  it('沒有任何題目：顯示空狀態', async () => {
    await renderBoard(state({ questions: [] }), {
      getResults: vi.fn(async () => ({ results: [], myResults: [] })),
    } as unknown as Partial<ApiClient>);
    expect(await screen.findByText('沒有任何題目或結果。')).toBeTruthy();
  });

  it('結束後才加入的組別（FR-028）：看得到結果，本組為空', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => ({ results: RESULTS.results, myResults: [] })),
    } as unknown as Partial<ApiClient>);
    await screen.findByRole('list', { name: '每題搶答成功' });
    expect(screen.getByText('本組沒有作答任何題目。')).toBeTruthy();
  });
});

describe('錯誤處理', () => {
  it('網路失敗：顯示錯誤與重試按鈕，重試成功後出現結果、錯誤消失', async () => {
    const getResults = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。'))
      .mockResolvedValueOnce(RESULTS);
    await renderBoard(state(), { getResults } as unknown as Partial<ApiClient>);
    expect((await screen.findByRole('alert')).textContent).toBe('無法連線到伺服器。');
    fireEvent.click(screen.getByRole('button', { name: '重試' }));
    await screen.findByRole('list', { name: '每題搶答成功' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(getResults).toHaveBeenCalledTimes(2);
  });

  it('按下重試後立即顯示載入中並收起舊錯誤，避免誤以為沒反應', async () => {
    let release!: (r: ResultsResponse) => void;
    const getResults = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。'))
      .mockImplementationOnce(() => new Promise<ResultsResponse>((r) => (release = r)));
    await renderBoard(state(), { getResults } as unknown as Partial<ApiClient>);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '重試' }));
    expect(screen.getByText('載入結果中…')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => release(RESULTS));
    expect(winnerRows()).toHaveLength(3);
  });

  it('403 RESULTS_NOT_AVAILABLE：顯示伺服器訊息，不顯示任何結果', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => {
        throw new ApiError(403, 'RESULTS_NOT_AVAILABLE', '搶答結束後才能查看結果。');
      }),
    } as unknown as Partial<ApiClient>);
    expect((await screen.findByRole('alert')).textContent).toBe('搶答結束後才能查看結果。');
    expect(screen.queryByRole('list', { name: '每題搶答成功' })).toBeNull();
  });

  it('非預期錯誤：顯示通用訊息', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => {
        throw new Error('boom');
      }),
    } as unknown as Partial<ApiClient>);
    expect((await screen.findByRole('alert')).textContent).toMatch(/失敗|稍後/);
  });

  it('401：清除身分並回 Home', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => {
        throw new ApiError(401, 'UNAUTHORIZED', '未登入');
      }),
    } as unknown as Partial<ApiClient>);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(window.sessionStorage.getItem('buzz-in.identity')).toBeNull();
  });

  it('離開頁面後才回來的 401：不會清除身分或導頁（身分仍有效，只是頁面已卸載）', async () => {
    let fail!: (e: unknown) => void;
    const getResults = vi.fn(() => new Promise<ResultsResponse>((_, rej) => (fail = rej)));
    await renderBoard(state(), { getResults } as unknown as Partial<ApiClient>);
    cleanup();
    window.history.replaceState(null, '', '/student');
    await act(async () => fail(new ApiError(401, 'UNAUTHORIZED', '未登入')));
    expect(window.location.pathname).toBe('/student');
    expect(window.sessionStorage.getItem('buzz-in.identity')).not.toBeNull();
  });

  it('回應抵達前離開頁面：不報錯也不更新', async () => {
    let release!: (r: ResultsResponse) => void;
    const getResults = vi.fn(() => new Promise<ResultsResponse>((r) => (release = r)));
    await renderBoard(state(), { getResults } as unknown as Partial<ApiClient>);
    cleanup();
    await act(async () => release(RESULTS));
    expect(document.body.textContent).toBe('');
  });
});

describe('資料隔離與安全（FR-029）', () => {
  it('畫面不出現 seq、receivedAt 或順序欄位', async () => {
    await renderBoard();
    await screen.findByRole('list', { name: '每題搶答成功' });
    const text = document.body.textContent ?? '';
    for (const forbidden of ['seq', 'receivedAt', '序號']) expect(text).not.toContain(forbidden);
  });

  it('答案以純文字顯示：HTML 與公式字元不會被當成標記或指令', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => ({
        results: [{ question: 1, winner: { groupNumber: 3, answers: ['<b>粗體</b>', '=1+1'] } }],
        myResults: [],
      })),
    } as unknown as Partial<ApiClient>);
    await screen.findByRole('list', { name: '每題搶答成功' });
    expect(document.querySelector('b')).toBeNull();
    expect(winnerRows()[0]).toContain('「<b>粗體</b>」「=1+1」');
  });
});

// T041：結果清單的狀態標記（002 US5；ui-contract §2.1）。
describe('結果清單標記（002 U4）', () => {
  it('勝者列 data-result="winner"、無人作答列 "none"；勝者為本組的列才有 data-own', async () => {
    await renderBoard();
    const list = await screen.findByRole('list', { name: '每題搶答成功' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.getAttribute('data-result'))).toEqual(['winner', 'winner', 'none']);
    // 第 1 題勝者是第 3 組、第 2 題是本組（第 2 組）
    expect(rows.map((r) => r.getAttribute('data-own'))).toEqual([null, 'true', null]);
    expect(rows[1]!.textContent).toContain('（本組）');
  });

  it('結果區塊為 card；載入中為 busy 訊息且沒有 role', async () => {
    let release!: (r: ResultsResponse) => void;
    await renderBoard(state(), {
      getResults: vi.fn(
        () =>
          new Promise<ResultsResponse>((resolve) => {
            release = resolve;
          }),
      ),
    } as unknown as Partial<ApiClient>);
    const loading = screen.getByText('載入結果中…');
    expect(loading.getAttribute('data-kind')).toBe('busy');
    expect(loading.hasAttribute('role')).toBe(false);
    const section = screen.getByRole('heading', { name: '搶答結果' }).closest('section')!;
    expect(section.classList.contains('card')).toBe(true);
    await act(async () => release(RESULTS));
  });

  it('取得失敗：error＋alert', async () => {
    await renderBoard(state(), {
      getResults: vi.fn(async () => {
        throw new ApiError(500, 'HTTP_ERROR', '伺服器忙碌');
      }),
    } as unknown as Partial<ApiClient>);
    const alert = await screen.findByRole('alert');
    expect(alert.getAttribute('data-kind')).toBe('error');
    expect(alert.textContent).toBe('伺服器忙碌');
  });
});
