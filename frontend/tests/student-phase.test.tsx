import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { StudentBoard } from '../src/pages/StudentBoard';
import type { ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import type { Identity, SessionState } from '../src/api/types';
import { FakeEventSource } from './helpers/fake-event-source';

// T047：學生端等待畫面與即時更新（US2、FR-011、FR-024；quickstart V5、V16）。

const identity: Identity = { code: 'ABC123', role: 'STUDENT', token: 'stu', groupNumber: 2 };

function state(overrides: Partial<SessionState> = {}): SessionState {
  return {
    code: 'ABC123',
    version: 3,
    phase: 'NOT_STARTED',
    groupCount: 4,
    questions: [],
    mySubmissions: [],
    ...overrides,
  };
}

function fakeApi(initial: SessionState): ApiClient {
  return {
    getState: vi.fn(async () => initial),
    getEventsTicket: vi.fn(async () => ({ ticket: 't', expiresInSeconds: 60 })),
    getResults: vi.fn(async () => ({ results: [], myResults: [] })),
  } as unknown as ApiClient;
}

async function renderBoard(initial: SessionState = state()) {
  const api = fakeApi(initial);
  render(<StudentBoard api={api} />);
  await screen.findByTestId('phase');
  await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
  await act(async () => FakeEventSource.current().open());
  return api;
}

const emit = (type: string, data: unknown) =>
  act(async () => FakeEventSource.current().emit(type, data));
const phaseText = () => screen.getByTestId('phase').textContent;
const questionItems = () =>
  within(screen.getByRole('list', { name: '題號清單' }))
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

describe('學生端等待畫面', () => {
  it('尚未開始：顯示等待畫面，不顯示結束提示', async () => {
    await renderBoard();
    expect(phaseText()).toBe('尚未開始');
    expect(screen.getByText('等待老師開始搶答。')).toBeTruthy();
    expect(screen.queryByText(/搶答已結束/)).toBeNull();
  });

  it('老師開啟搶答 → 不需重新整理，等待畫面消失並顯示進行中', async () => {
    await renderBoard();
    await emit('phase', { version: 4, phase: 'IN_PROGRESS' });
    expect(phaseText()).toBe('進行中');
    expect(screen.queryByText('等待老師開始搶答。')).toBeNull();
  });

  it('老師結束搶答 → 顯示已結束提示', async () => {
    await renderBoard(state({ phase: 'IN_PROGRESS' }));
    await emit('phase', { version: 4, phase: 'ENDED' });
    expect(phaseText()).toBe('已結束');
    expect(screen.getByText(/搶答已結束/)).toBeTruthy();
  });

  it('重新整理後直接顯示目前階段（快照）', async () => {
    await renderBoard(state({ phase: 'IN_PROGRESS' }));
    expect(phaseText()).toBe('進行中');
    expect(screen.queryByText('等待老師開始搶答。')).toBeNull();
  });
});

describe('學生端題號清單（V16）', () => {
  it('學生先加入、題目清單為空：顯示尚無題目', async () => {
    await renderBoard();
    expect(screen.getByText('老師尚未匯入題目。')).toBeTruthy();
  });

  it('老師匯入後 questions 事件自動出現題號與格數，不需重新整理', async () => {
    await renderBoard();
    await emit('questions', {
      version: 4,
      questions: [
        { number: 1, blankCount: 1 },
        { number: 2, blankCount: 3 },
      ],
    });
    expect(questionItems()).toEqual(['第 1 題：1 格', '第 2 題：3 格']);
    expect(screen.queryByText('老師尚未匯入題目。')).toBeNull();
  });

  it('重新匯入以新清單取代舊清單', async () => {
    await renderBoard(state({ questions: [{ number: 1, blankCount: 1 }] }));
    await emit('questions', { version: 4, questions: [{ number: 7, blankCount: 2 }] });
    expect(questionItems()).toEqual(['第 7 題：2 格']);
  });

  it('過期或重複的事件（version 不大於目前）被忽略', async () => {
    await renderBoard(state({ version: 5, questions: [{ number: 1, blankCount: 1 }] }));
    await emit('questions', { version: 5, questions: [{ number: 9, blankCount: 1 }] });
    await emit('phase', { version: 2, phase: 'ENDED' });
    expect(questionItems()).toEqual(['第 1 題：1 格']);
    expect(phaseText()).toBe('尚未開始');
  });

  it('斷線重連後以新快照取代，仍顯示最新題號清單與階段（V16 重連）', async () => {
    const api = fakeApi(state());
    render(<StudentBoard api={api} />);
    await screen.findByTestId('phase');
    await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
    await act(async () => FakeEventSource.current().open());

    // 斷線期間老師匯入並開始；重連時伺服器快照已是新狀態。
    (api.getState as ReturnType<typeof vi.fn>).mockResolvedValue(
      state({ version: 9, phase: 'IN_PROGRESS', questions: [{ number: 1, blankCount: 2 }] }),
    );
    const first = FakeEventSource.current();
    vi.useFakeTimers();
    await act(async () => {
      first.fail();
      await vi.advanceTimersByTimeAsync(1100);
    });
    vi.useRealTimers();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(2));
    await act(async () => FakeEventSource.current().open());
    await waitFor(() => expect(phaseText()).toBe('進行中'));
    expect(questionItems()).toEqual(['第 1 題：2 格']);
    expect(first.closed).toBe(true);
  });
});

describe('學生端資料隔離', () => {
  it('頁面不含 seq、rank 或順位', async () => {
    await renderBoard(state({ phase: 'IN_PROGRESS', questions: [{ number: 1, blankCount: 1 }] }));
    const text = document.body.textContent ?? '';
    for (const forbidden of ['seq', 'rank', '順位']) expect(text).not.toContain(forbidden);
  });

  it('卸載時關閉同步連線', async () => {
    await renderBoard();
    const source = FakeEventSource.current();
    cleanup();
    expect(source.closed).toBe(true);
  });
});

// 002（使用者要求，research U-D12）：開始後下拉選單已列出題號，畫面上不再重複列出 50 個標籤；
// 清單仍留在 DOM（只在畫面上隱藏），001 的 V16 與螢幕閱讀器不受影響。
describe('學生端題號清單只在等待時顯示於畫面', () => {
  const listBox = () =>
    screen.getByRole('list', { name: '題號清單' }).closest('[data-question-list]');
  const QS = [
    { number: 1, blankCount: 1 },
    { number: 2, blankCount: 3 },
  ];

  it('尚未開始：清單顯示在畫面上', async () => {
    await renderBoard(state({ questions: QS }));
    expect(listBox()?.classList.contains('sr-only')).toBe(false);
  });

  it('進行中與已結束：清單只在畫面上隱藏，內容不變', async () => {
    await renderBoard(state({ phase: 'IN_PROGRESS', questions: QS }));
    expect(listBox()?.classList.contains('sr-only')).toBe(true);
    expect(questionItems()).toEqual(['第 1 題：1 格', '第 2 題：3 格']);
    await emit('phase', { version: 4, phase: 'ENDED' });
    expect(listBox()?.classList.contains('sr-only')).toBe(true);
  });

  it('進行中：本組進度（含總題數）在搶答表單之前', async () => {
    await renderBoard(state({ phase: 'IN_PROGRESS', questions: QS }));
    const status = screen.getByTestId('own-status');
    const form = screen.getByRole('heading', { name: '搶答' });
    expect(status.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
