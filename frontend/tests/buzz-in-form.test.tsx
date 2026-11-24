import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StudentBoard } from '../src/pages/StudentBoard';
import { ApiError, type ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import type { Identity, SessionState } from '../src/api/types';
import { FakeEventSource } from './helpers/fake-event-source';

// T054：學生端搶答表單（US3、FR-013～FR-018、FR-024、FR-029；quickstart V7）。
// 單題一格、題組多格；全部填完才可一次送出；已送出可編輯後重送；同組其他成員的 ack 即時同步；
// 結束後鎖定；各種錯誤提示。畫面不得出現 seq、順位或他組資訊。

const identity: Identity = { code: 'ABC123', role: 'STUDENT', token: 'stu', groupNumber: 2 };

function state(overrides: Partial<SessionState> = {}): SessionState {
  return {
    code: 'ABC123',
    version: 10,
    phase: 'IN_PROGRESS',
    groupCount: 4,
    questions: [
      { number: 1, blankCount: 1 },
      { number: 2, blankCount: 3 },
    ],
    mySubmissions: [],
    ...overrides,
  };
}

function fakeApi(initial: SessionState, overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getState: vi.fn(async () => initial),
    getEventsTicket: vi.fn(async () => ({ ticket: 't', expiresInSeconds: 60 })),
    getResults: vi.fn(async () => ({ results: [], myResults: [] })),
    submit: vi.fn(async () => ({ accepted: true as const, revised: false })),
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

const inputs = () => screen.queryAllByLabelText(/^第 \d+ 格$/) as HTMLInputElement[];
const values = () => inputs().map((i) => i.value);
const fill = (...answers: string[]) =>
  answers.forEach((a, i) => fireEvent.change(inputs()[i]!, { target: { value: a } }));
const select = (n: number) =>
  fireEvent.change(screen.getByLabelText('選擇題號'), { target: { value: String(n) } });
const submitButton = () =>
  (screen.queryByRole('button', { name: /^(送出|重新送出)$/ }) ?? null) as HTMLButtonElement | null;
const emit = (type: string, data: unknown) =>
  act(async () => FakeEventSource.current().emit(type, data));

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

describe('表單顯示', () => {
  it('尚未開始：沒有搶答表單', async () => {
    await renderBoard(state({ phase: 'NOT_STARTED' }));
    expect(screen.queryByLabelText('選擇題號')).toBeNull();
    expect(inputs()).toHaveLength(0);
  });

  it('進行中：預設第一題，單題只有一格', async () => {
    await renderBoard();
    expect(inputs()).toHaveLength(1);
    expect(submitButton()?.textContent).toBe('送出');
  });

  it('切換到題組：依該題 blankCount 顯示 3 格', async () => {
    await renderBoard();
    select(2);
    expect(inputs()).toHaveLength(3);
  });

  it('各題的草稿分開保存，切換回來不遺失', async () => {
    await renderBoard();
    fill('第一題草稿');
    select(2);
    fill('a', 'b', 'c');
    select(1);
    expect(values()).toEqual(['第一題草稿']);
    select(2);
    expect(values()).toEqual(['a', 'b', 'c']);
  });
});

describe('送出前驗證（FR-018）', () => {
  it('全部填完才可送出；任何一格空白或只有空白字元都不行', async () => {
    await renderBoard();
    select(2);
    expect(submitButton()!.disabled).toBe(true);
    fill('a', 'b');
    expect(submitButton()!.disabled).toBe(true);
    fill('a', 'b', '   ');
    expect(submitButton()!.disabled).toBe(true);
    fill('a', 'b', 'c');
    expect(submitButton()!.disabled).toBe(false);
  });

  it('每格上限 200 個 Unicode 字元：200 個表情符號可送，201 個不行，並提示上限', async () => {
    await renderBoard();
    fill('😀'.repeat(200));
    expect(submitButton()!.disabled).toBe(false);
    fill('😀'.repeat(201));
    expect(submitButton()!.disabled).toBe(true);
    expect(screen.getByText(/最多 200 字/)).toBeTruthy();
  });

  it('前後空白不計入長度：200 字加前後空白仍可送出', async () => {
    await renderBoard();
    fill('  ' + 'a'.repeat(200) + '  ');
    expect(submitButton()!.disabled).toBe(false);
  });

  it('顯示每格目前字數與上限提示', async () => {
    await renderBoard();
    fill('abc');
    expect(screen.getByText('3/200')).toBeTruthy();
  });
});

describe('送出與修改（FR-015）', () => {
  it('以組別 token 送出整題答案（去除前後空白），不帶任何時間或順序', async () => {
    const api = await renderBoard();
    select(2);
    fill(' 甲 ', '乙', '丙');
    fireEvent.click(submitButton()!);
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
    expect(api.submit).toHaveBeenCalledWith('ABC123', 'stu', {
      question: 2,
      answers: ['甲', '乙', '丙'],
    });
  });

  it('送出成功：顯示「已收到」、保留內容、按鈕變「重新送出」，不需等 ack', async () => {
    await renderBoard();
    fill('答案一');
    fireEvent.click(submitButton()!);
    await waitFor(() => expect(screen.getByTestId('received-status').textContent).toBe('已收到'));
    expect(values()).toEqual(['答案一']);
    expect(submitButton()?.textContent).toBe('重新送出');
    expect(inputs()[0]!.disabled).toBe(false);
  });

  it('已送出後仍可編輯並重新送出：再次呼叫 submit，內容為新答案', async () => {
    const submit = vi
      .fn()
      .mockResolvedValueOnce({ accepted: true, revised: false })
      .mockResolvedValueOnce({ accepted: true, revised: true });
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('舊');
    fireEvent.click(submitButton()!);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    await screen.findByText('已收到');
    fill('新');
    fireEvent.click(submitButton()!);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit).toHaveBeenLastCalledWith('ABC123', 'stu', { question: 1, answers: ['新'] });
    await waitFor(() => expect(values()).toEqual(['新']));
  });

  it('重新送出前提示順序以最後一次送出為準（不顯示任何序號）', async () => {
    await renderBoard(state({ mySubmissions: [{ question: 1, answers: ['已有'] }] }));
    expect(screen.getByText(/以最後一次送出為準/)).toBeTruthy();
  });

  it('題號下拉選單標示哪些題已收到', async () => {
    await renderBoard(state({ mySubmissions: [{ question: 2, answers: ['a', 'b', 'c'] }] }));
    const options = within(screen.getByLabelText('選擇題號')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['第 1 題', '第 2 題（已收到）']);
  });

  it('送出期間按鈕停用，避免連點重複送出', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('x');
    const button = submitButton()!;
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => release({ accepted: true, revised: false }));
  });

  it('等待回應期間繼續編輯：成功回應不會吃掉尚未送出的新草稿', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('A');
    fireEvent.click(submitButton()!);
    fill('B'); // 回應還沒回來，學生又改了內容
    await act(async () => release({ accepted: true, revised: false }));
    expect(values()).toEqual(['B']); // 新草稿保留
    expect(screen.getByTestId('received-status').textContent).toBe('已收到'); // A 已被接受
    expect(screen.queryByText(/同組成員剛更新/)).toBeNull(); // 這是自己的送出，不是隊友
    expect(submitButton()?.textContent).toBe('重新送出');
    expect(submitButton()!.disabled).toBe(false);
  });

  it('等待回應期間沒有編輯：成功後草稿清除，改由已送出的答案顯示', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill(' A ');
    fireEvent.click(submitButton()!);
    await act(async () => release({ accepted: true, revised: false }));
    expect(values()).toEqual(['A']);
    // 之後隊友的 ack 能同步進來（代表草稿確實已清除，不再被視為編輯中）。
    await emit('ack', { version: 11, question: 1, answers: ['隊友'], revised: true });
    expect(values()).toEqual(['隊友']);
  });

  it('用 Enter 觸發表單送出時，答案未填完也不會送出', async () => {
    const api = await renderBoard();
    select(2);
    fill('a', 'b');
    fireEvent.submit(inputs()[0]!.closest('form')!);
    await act(async () => {});
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('送出期間再次觸發表單送出，也只會呼叫一次', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('x');
    const form = inputs()[0]!.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => release({ accepted: true, revised: false }));
  });
});

// 審查後加強：送出期間版本號已往前（例如收到隊友的 ack），已收到的狀態不可被丟掉。
describe('送出期間有其他更新', () => {
  it('送出期間收到隊友對另一題的 ack：成功後仍顯示已收到與剛送出的答案', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('我的答案');
    fireEvent.click(submitButton()!);
    // 自己的 ack 還沒到（例如 SSE 正在重連），隊友對第 2 題的 ack 先到，版本號往前。
    await emit('ack', { version: 11, question: 2, answers: ['a', 'b', 'c'], revised: false });
    await act(async () => release({ accepted: true, revised: false }));
    expect(screen.getByTestId('received-status').textContent).toBe('已收到');
    expect(values()).toEqual(['我的答案']);
    select(2);
    expect(values()).toEqual(['a', 'b', 'c']); // 隊友的答案也還在
  });

  it('送出期間隊友對同一題的較新 ack 先到：舊的送出回應不可把畫面改回自己的舊答案', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('我的答案');
    fireEvent.click(submitButton()!);
    // 伺服器先接受我的答案，再接受隊友的修改；隊友修改的 ack 比我的 REST 回應先到。
    await emit('ack', { version: 12, question: 1, answers: ['隊友較新'], revised: true });
    await act(async () => release({ accepted: true, revised: false }));
    expect(screen.getByTestId('received-status').textContent).toBe('已收到');
    expect(values()).toEqual(['隊友較新']);
  });

  it('隊友把同一題改回原本的答案（A→B→A），舊的送出回應仍不可覆蓋', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state({ mySubmissions: [{ question: 1, answers: ['原答案'] }] }), {
      submit,
    } as unknown as Partial<ApiClient>);
    fill('我的修改');
    fireEvent.click(submitButton()!);
    // 伺服器先接受我的修改，隊友再改回「原答案」；隊友的 ack 先到，內容恰好與送出前相同。
    await emit('ack', { version: 12, question: 1, answers: ['原答案'], revised: true });
    await act(async () => release({ accepted: true, revised: true }));
    expect(values()).toEqual(['原答案']);
  });

  it('修改快照中已有的答案、之後沒有任何事件：成功回應仍立即顯示修改後的答案', async () => {
    const submit = vi.fn(async () => ({ accepted: true as const, revised: true }));
    await renderBoard(state({ mySubmissions: [{ question: 1, answers: ['舊答案'] }] }), {
      submit,
    } as unknown as Partial<ApiClient>);
    fill('新答案');
    await act(async () => fireEvent.click(submitButton()!));
    expect(screen.getByTestId('received-status').textContent).toBe('已收到');
    expect(values()).toEqual(['新答案']);
  });

  it('自己的 ack 先到、REST 回應後到：顯示已收到與自己的答案', async () => {
    let release!: (v: { accepted: true; revised: boolean }) => void;
    const submit = vi.fn(
      () => new Promise<{ accepted: true; revised: boolean }>((r) => (release = r)),
    );
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('我的答案');
    fireEvent.click(submitButton()!);
    await emit('ack', { version: 11, question: 1, answers: ['我的答案'], revised: false });
    await act(async () => release({ accepted: true, revised: false }));
    expect(screen.getByTestId('received-status').textContent).toBe('已收到');
    expect(values()).toEqual(['我的答案']);
  });
});

describe('身分失效（審查後加強）', () => {
  it('同步時取得票券回 401：清除身分並回 Home，而不是無限重試讓畫面凍結', async () => {
    render(
      <StudentBoard
        api={fakeApi(state(), {
          getEventsTicket: vi.fn(async () => {
            throw new ApiError(401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');
          }),
        })}
      />,
    );
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(window.sessionStorage.getItem('buzz-in.identity')).toBeNull();
  });

  it('同步時連線失敗（非身分問題）：留在頁面，背景重連', async () => {
    const getEventsTicket = vi.fn(async () => {
      throw new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。');
    });
    render(<StudentBoard api={fakeApi(state(), { getEventsTicket })} />);
    await screen.findByTestId('phase');
    await waitFor(() => expect(getEventsTicket).toHaveBeenCalled());
    expect(window.location.pathname).toBe('/student');
    expect(window.sessionStorage.getItem('buzz-in.identity')).not.toBeNull();
  });
});

describe('重新整理與同組同步（FR-024、US3）', () => {
  it('重新整理後以快照還原：顯示已收到與先前送出的答案', async () => {
    await renderBoard(state({ mySubmissions: [{ question: 2, answers: ['甲', '乙', '丙'] }] }));
    select(2);
    expect(screen.getByTestId('received-status').textContent).toBe('已收到');
    expect(values()).toEqual(['甲', '乙', '丙']);
  });

  it('同組其他成員送出（ack）：沒在編輯的畫面即時顯示最新答案', async () => {
    await renderBoard();
    await emit('ack', { version: 11, question: 1, answers: ['隊友的答案'], revised: false });
    expect(screen.getByTestId('received-status').textContent).toBe('已收到');
    expect(values()).toEqual(['隊友的答案']);
    await emit('ack', { version: 12, question: 1, answers: ['隊友改過'], revised: true });
    expect(values()).toEqual(['隊友改過']);
  });

  it('正在編輯時收到隊友的 ack：不覆蓋自己的草稿，但提示送出會覆蓋', async () => {
    await renderBoard();
    fill('我打到一半');
    await emit('ack', { version: 11, question: 1, answers: ['隊友的'], revised: false });
    expect(values()).toEqual(['我打到一半']);
    expect(screen.getByText(/同組成員剛更新/)).toBeTruthy();
  });

  it('編輯過程中隊友更新後，繼續打字提示仍在（以開始編輯時的版本為基準）', async () => {
    await renderBoard();
    fill('我先打');
    await emit('ack', { version: 11, question: 1, answers: ['隊友的'], revised: false });
    expect(screen.getByText(/同組成員剛更新/)).toBeTruthy();
    fill('我先打完');
    expect(screen.getByText(/同組成員剛更新/)).toBeTruthy();
  });

  it('沒有更新時不顯示覆蓋提示', async () => {
    await renderBoard(state({ mySubmissions: [{ question: 1, answers: ['舊'] }] }));
    fill('改');
    expect(screen.queryByText(/同組成員剛更新/)).toBeNull();
  });
});

describe('錯誤處理', () => {
  const failWith = (err: unknown) =>
    ({
      submit: vi.fn(async () => {
        throw err;
      }),
    }) as unknown as Partial<ApiClient>;

  it('409 INVALID_PHASE（已結束或尚未開始）：顯示伺服器訊息，內容保留', async () => {
    await renderBoard(
      state(),
      failWith(new ApiError(409, 'INVALID_PHASE', '目前不是進行中，無法送出。')),
    );
    fill('我的答案');
    fireEvent.click(submitButton()!);
    expect((await screen.findByRole('alert')).textContent).toBe('目前不是進行中，無法送出。');
    expect(values()).toEqual(['我的答案']);
    expect(screen.queryByTestId('received-status')).toBeNull();
  });

  it('422：顯示伺服器的驗證訊息', async () => {
    await renderBoard(state(), failWith(new ApiError(422, 'ANSWER_TOO_LONG', '答案過長。')));
    fill('x');
    fireEvent.click(submitButton()!);
    expect((await screen.findByRole('alert')).textContent).toBe('答案過長。');
  });

  it('網路失敗：顯示一般訊息，可再試，不會誤報已收到', async () => {
    await renderBoard(state(), failWith(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。')));
    fill('x');
    fireEvent.click(submitButton()!);
    expect((await screen.findByRole('alert')).textContent).toBe('無法連線到伺服器。');
    expect(screen.queryByTestId('received-status')).toBeNull();
    expect(submitButton()!.disabled).toBe(false);
  });

  it('非預期錯誤：顯示通用訊息', async () => {
    await renderBoard(state(), failWith(new Error('boom')));
    fill('x');
    fireEvent.click(submitButton()!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/失敗|稍後/);
  });

  it('401：清除身分並回 Home', async () => {
    await renderBoard(state(), failWith(new ApiError(401, 'UNAUTHORIZED', '未登入')));
    fill('x');
    fireEvent.click(submitButton()!);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(window.sessionStorage.getItem('buzz-in.identity')).toBeNull();
  });

  it('404 UNKNOWN_QUESTION（題號清單過期）：顯示伺服器訊息，不登出，其他題草稿保留', async () => {
    await renderBoard(state(), failWith(new ApiError(404, 'UNKNOWN_QUESTION', '找不到這個題號。')));
    select(2);
    fill('題組一', '題組二', '題組三');
    select(1);
    fill('第一題');
    fireEvent.click(submitButton()!);
    expect((await screen.findByRole('alert')).textContent).toBe('找不到這個題號。');
    expect(window.location.pathname).toBe('/student');
    expect(window.sessionStorage.getItem('buzz-in.identity')).not.toBeNull();
    expect(values()).toEqual(['第一題']);
    select(2);
    expect(values()).toEqual(['題組一', '題組二', '題組三']);
  });

  it('404 NOT_FOUND（活動不存在）：清除身分並回 Home', async () => {
    await renderBoard(state(), failWith(new ApiError(404, 'NOT_FOUND', '找不到這個活動。')));
    fill('x');
    fireEvent.click(submitButton()!);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(window.sessionStorage.getItem('buzz-in.identity')).toBeNull();
  });

  it('錯誤後重試成功，舊錯誤訊息消失', async () => {
    const submit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。'))
      .mockResolvedValueOnce({ accepted: true, revised: false });
    await renderBoard(state(), { submit } as unknown as Partial<ApiClient>);
    fill('x');
    fireEvent.click(submitButton()!);
    await screen.findByRole('alert');
    fireEvent.click(submitButton()!);
    await screen.findByText('已收到');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('結束後鎖定（FR-015、FR-028）', () => {
  it('以已結束階段載入：輸入欄全部停用、沒有送出按鈕，顯示已送出的答案', async () => {
    await renderBoard(
      state({ phase: 'ENDED', mySubmissions: [{ question: 1, answers: ['最終答案'] }] }),
    );
    // 002（使用者要求）：結束後不再顯示作答表單（原為鎖定的表單）；本組答案改由結果區塊的
    // 「本組各題答案與順位」呈現（student-results 測試涵蓋）。結束後仍無法作答。
    expect(screen.queryByRole('heading', { name: '本組送出的答案' })).toBeNull();
    expect(inputs()).toEqual([]);
    expect(submitButton()).toBeNull();
  });

  it('進行中途收到 phase=ENDED：立即鎖定，未送出的草稿不再可送', async () => {
    await renderBoard();
    fill('還沒送');
    await emit('phase', { version: 11, phase: 'ENDED' });
    expect(submitButton()).toBeNull();
    expect(inputs().every((i) => i.disabled)).toBe(true);
  });

  it('結束後沒有作答的題：不再顯示作答表單（未作答由結果區塊呈現）', async () => {
    await renderBoard(state({ phase: 'ENDED' }));
    // 002（使用者要求）：原本在鎖定表單中顯示「本組未作答此題。」；表單移除後不再出現。
    expect(screen.queryByText('本組未作答此題。')).toBeNull();
    expect(submitButton()).toBeNull();
  });
});

describe('資料隔離（FR-029）', () => {
  it('送出與修改後，頁面不出現 seq、rank、順位或他組資訊', async () => {
    await renderBoard();
    fill('a');
    fireEvent.click(submitButton()!);
    await screen.findByText('已收到');
    const text = document.body.textContent ?? '';
    for (const forbidden of ['seq', 'rank', '順位', '序號', '第 1 組', '第 3 組']) {
      expect(text).not.toContain(forbidden);
    }
  });
});

// T030：作答狀態標示（002 FR-012；ui-contract §2.1、§2.2）。
describe('作答狀態標示（002 FR-012）', () => {
  it('進行中、目前題目尚未送出：顯示「尚未送出」，且 received-status 不存在', async () => {
    await renderBoard(state());
    const notSent = screen.getByText('尚未送出');
    expect(notSent.getAttribute('data-received')).toBe('false');
    expect(notSent.hasAttribute('data-testid')).toBe(false);
    expect(notSent.hasAttribute('role')).toBe(false);
    expect(screen.queryByTestId('received-status')).toBeNull();
  });

  it('送出成功後：received-status 的 data-received 為 true，「尚未送出」消失', async () => {
    await renderBoard(state());
    fill('CPU');
    fireEvent.click(submitButton()!);
    const received = await screen.findByTestId('received-status');
    expect(received.getAttribute('data-received')).toBe('true');
    expect(received.textContent).toBe('已收到');
    expect(screen.queryByText('尚未送出')).toBeNull();
  });

  it('已送出的題目一開始就顯示已收到，不顯示「尚未送出」', async () => {
    await renderBoard(state({ mySubmissions: [{ question: 1, answers: ['CPU'] }] }));
    expect(screen.getByTestId('received-status').getAttribute('data-received')).toBe('true');
    expect(screen.queryByText('尚未送出')).toBeNull();
  });

  it('已結束：未作答的題目不顯示「尚未送出」（只在可編輯時顯示）', async () => {
    await renderBoard(state({ phase: 'ENDED' }));
    expect(screen.queryByText('尚未送出')).toBeNull();
  });
});

// T032–T034：學生端畫面使用共用元件與版面掛點（002 FR-003、FR-004、FR-017）。
describe('學生端共用元件（002 U4）', () => {
  it('搶答區塊套用 card，送出按鈕為主要按鈕', async () => {
    await renderBoard(state());
    const section = screen.getByRole('heading', { name: '搶答' }).closest('section')!;
    expect(section.classList.contains('card')).toBe(true);
    expect(submitButton()!.classList.contains('btn-primary')).toBe(true);
  });

  it('活動資訊為 session-info card，階段以 PhaseBadge 呈現且 textContent 不變', async () => {
    await renderBoard(state());
    const dl = screen.getByTestId('session-code').closest('dl')!;
    expect(dl.classList.contains('session-info')).toBe(true);
    expect(dl.classList.contains('card')).toBe(true);
    const phase = screen.getByTestId('phase');
    expect(phase.textContent).toBe('進行中');
    expect(phase.querySelector('[data-phase="IN_PROGRESS"]')).not.toBeNull();
  });

  it('提示文字以 notice 呈現且沒有 role；錯誤以 error＋alert 呈現', async () => {
    await renderBoard(state(), {
      submit: vi.fn(async () => {
        throw new ApiError(422, 'VALIDATION_ERROR', '格式錯誤');
      }),
    });
    // 「每一格都要填寫」改為只給螢幕閱讀器（使用者要求）；以字數上限的提示檢查 notice 樣式。
    expect(screen.getByText('每一格都要填寫才能送出。').classList.contains('sr-only')).toBe(true);
    fill('字'.repeat(201));
    const hint = screen.getByText(/每格最多/);
    expect(hint.getAttribute('data-kind')).toBe('notice');
    expect(hint.hasAttribute('role')).toBe(false);

    fill('CPU');
    fireEvent.click(submitButton()!);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('格式錯誤');
    expect(alert.getAttribute('data-kind')).toBe('error');
  });

  it('等待提示以 notice 呈現且沒有 role', async () => {
    await renderBoard(state({ phase: 'NOT_STARTED' }));
    const wait = screen.getByText('等待老師開始搶答。');
    expect(wait.getAttribute('data-kind')).toBe('notice');
    expect(wait.hasAttribute('role')).toBe(false);
  });

  it('尚無題目：空狀態文字不變', async () => {
    await renderBoard(state({ phase: 'NOT_STARTED', questions: [] }));
    expect(screen.getByText('老師尚未匯入題目。')).toBeTruthy();
  });
});
