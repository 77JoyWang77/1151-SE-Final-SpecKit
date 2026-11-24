import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { TeacherConsole } from '../src/pages/TeacherConsole';
import type { ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import type { Identity, Phase, QuestionInfo, SessionState } from '../src/api/types';
import { FakeEventSource } from './helpers/fake-event-source';

// 002 T016：老師端依流程排列並標出目前步驟（FR-009；data-model §2；research U-D6）。

const identity: Identity = { code: 'ABC123', role: 'TEACHER', token: 't', groupNumber: null };
const QUESTIONS: QuestionInfo[] = [{ number: 1, blankCount: 1 }];

function snapshot(phase: Phase, questions: QuestionInfo[]): SessionState {
  return { code: 'ABC123', phase, groupCount: 3, questions, version: 5, submissions: [] };
}

async function renderConsole(phase: Phase, questions: QuestionInfo[] = QUESTIONS) {
  const api = {
    getState: vi.fn(async () => snapshot(phase, questions)),
    getEventsTicket: vi.fn(async () => ({ ticket: 'tk', expiresInSeconds: 60 })),
    getResults: vi.fn(async () => ({ results: [] })),
  } as unknown as ApiClient;
  render(<TeacherConsole api={api} />);
  await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
  await act(async () => FakeEventSource.current().open());
  await screen.findByTestId('phase');
}

const heading = (name: string) => screen.getByRole('heading', { level: 2, name });

beforeEach(() => {
  FakeEventSource.install();
  saveIdentity(identity);
  window.history.replaceState(null, '', '/teacher');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

const HEADINGS = ['匯入題目', '階段控制', '作答狀況', '匯出結果'] as const;
const shownHeadings = () =>
  HEADINGS.filter((name) => screen.queryByRole('heading', { level: 2, name }) !== null);

describe('老師端每個階段只顯示會用到的區塊（FR-009）', () => {
  it.each([
    ['NOT_STARTED', ['匯入題目', '階段控制']],
    ['IN_PROGRESS', ['階段控制', '作答狀況']],
    ['ENDED', ['作答狀況', '匯出結果']],
  ] as const)('%s：只顯示 %j', async (phase, expected) => {
    await renderConsole(phase);
    expect(shownHeadings()).toEqual(expected);
  });

  it('開始／結束按鈕在最上方的活動資訊卡片內，其餘區塊在其後（使用者要求）', async () => {
    await renderConsole('NOT_STARTED');
    const info = screen.getByTestId('session-code').closest('.session-info')!;
    expect(info.contains(heading('階段控制'))).toBe(true);
    expect(info.contains(screen.getByRole('button', { name: '開啟搶答' }))).toBe(true);
    expect(
      info.compareDocumentPosition(heading('匯入題目')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('不再顯示「下一步」標籤', async () => {
    await renderConsole('NOT_STARTED', []);
    expect(screen.queryByText('下一步')).toBeNull();
  });

  it('尚未匯入：「開啟搶答」仍顯示，停用並說明原因（US1 情境 2）', async () => {
    await renderConsole('NOT_STARTED', []);
    expect((screen.getByRole('button', { name: '匯入' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('請先匯入題目才能開啟搶答。')).toBeTruthy();
  });
});
