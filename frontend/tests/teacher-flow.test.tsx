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
/** 某區塊所在的流程步驟狀態（外層 data-step）。 */
const stepOf = (name: string) => heading(name).closest('[data-step]')?.getAttribute('data-step');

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

describe('老師端流程順序（FR-009）', () => {
  it('區塊依 匯入題目 → 階段控制 → 作答狀況 → 匯出結果 排列', async () => {
    await renderConsole('NOT_STARTED');
    const order = ['匯入題目', '階段控制', '作答狀況', '匯出結果'].map(heading);
    for (let i = 1; i < order.length; i++) {
      // 後一個區塊必須在前一個之後（DOCUMENT_POSITION_FOLLOWING）。
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });
});

describe('目前步驟（data-step，data-model §2）', () => {
  it('尚未匯入：匯入為 current，其餘為 upcoming', async () => {
    await renderConsole('NOT_STARTED', []);
    expect(stepOf('匯入題目')).toBe('current');
    expect(stepOf('階段控制')).toBe('upcoming');
    expect(stepOf('作答狀況')).toBe('upcoming');
    expect(stepOf('匯出結果')).toBe('upcoming');
  });

  it('有題目、尚未開始：階段控制為 current，匯入為 done', async () => {
    await renderConsole('NOT_STARTED');
    expect(stepOf('匯入題目')).toBe('done');
    expect(stepOf('階段控制')).toBe('current');
  });

  it('有題目、尚未開始：「開啟搶答」可按（data-step 不影響控制項）', async () => {
    await renderConsole('NOT_STARTED');
    // 有題目、尚未開始：開啟搶答所在區塊為 current，按鈕可按。
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('進行中：階段控制為 current，作答狀況為 done（一般強度）', async () => {
    await renderConsole('IN_PROGRESS');
    expect(stepOf('階段控制')).toBe('current');
    expect(stepOf('作答狀況')).toBe('done');
    expect(stepOf('匯出結果')).toBe('upcoming');
  });

  it('已結束：匯出為 current', async () => {
    await renderConsole('ENDED');
    expect(stepOf('匯出結果')).toBe('current');
    expect(stepOf('階段控制')).toBe('done');
  });

  it('upcoming 不停用控制項：尚未匯入時「開啟搶答」的停用與否仍由既有邏輯決定', async () => {
    await renderConsole('NOT_STARTED', []);
    // 匯入在 current 區塊、可以使用；開啟搶答在 upcoming 區塊，它的停用來自既有的「尚無題目」規則。
    expect((screen.getByRole('button', { name: '匯入' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect((screen.getByRole('button', { name: '開啟搶答' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('請先匯入題目才能開啟搶答。')).toBeTruthy();
  });
});

describe('「下一步」標籤（FR-009、ui-contract §2.6）', () => {
  it.each([
    ['NOT_STARTED', 0, '匯入題目'],
    ['NOT_STARTED', 1, '階段控制'],
    ['IN_PROGRESS', 1, '階段控制'],
    ['ENDED', 1, '匯出結果'],
  ] as const)('%s、%i 題：只在目前步驟「%s」出現一次', async (phase, count, current) => {
    await renderConsole(phase, QUESTIONS.slice(0, count));
    const labels = screen.getAllByText('下一步');
    expect(labels).toHaveLength(1);
    const block = labels[0]!.closest('[data-step]');
    expect(block?.getAttribute('data-step')).toBe('current');
    expect(block?.contains(heading(current))).toBe(true);
    // 標籤不在標題裡：標題的可存取名稱不變。
    expect(heading(current).textContent).not.toContain('下一步');
  });
});
