import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { Home } from '../src/pages/Home';
import { StudentBoard } from '../src/pages/StudentBoard';
import { TeacherConsole } from '../src/pages/TeacherConsole';
import type { ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import type { Identity, Phase, QuestionInfo, SessionState } from '../src/api/types';
import { expectNoSeriousA11yIssues } from './helpers/axe';
import { FakeEventSource } from './helpers/fake-event-source';

// T005：各畫面的結構性無障礙檢查。此處檢查的是現有標記，預期直接通過；
// 後續各畫面的案例（老師端、學生端）隨各子功能加入。

afterEach(cleanup);

const api = { createSession: vi.fn(), join: vi.fn() } as unknown as ApiClient;

describe('a11y', () => {
  it('首頁連同配色切換（App 層級）沒有嚴重的無障礙問題（FR-022）', async () => {
    window.history.replaceState(null, '', '/');
    const { container } = render(<App api={api} />);
    await expectNoSeriousA11yIssues(container);
  });

  it('首頁沒有嚴重的無障礙問題', async () => {
    const { container } = render(<Home api={api} onEntered={() => {}} />);
    await expectNoSeriousA11yIssues(container);
  });
});

// T016：老師端（002 U3）。各階段的畫面結構都不得有嚴重的無障礙問題。
describe('a11y：老師端', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  async function renderTeacher(phase: Phase, questions: QuestionInfo[]) {
    FakeEventSource.install();
    saveIdentity({ code: 'ABC123', role: 'TEACHER', token: 't', groupNumber: null });
    window.history.replaceState(null, '', '/teacher');
    const state: SessionState = {
      code: 'ABC123',
      phase,
      groupCount: 3,
      questions,
      version: 5,
      submissions: [],
    };
    const teacherApi = {
      getState: vi.fn(async () => state),
      getEventsTicket: vi.fn(async () => ({ ticket: 'tk', expiresInSeconds: 60 })),
      getResults: vi.fn(async () => ({ results: [] })),
    } as unknown as ApiClient;
    const utils = render(<TeacherConsole api={teacherApi} />);
    await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
    await act(async () => FakeEventSource.current().open());
    await screen.findByTestId('phase');
    return utils;
  }

  it('尚未開始、尚無題目', async () => {
    const { container } = await renderTeacher('NOT_STARTED', []);
    await expectNoSeriousA11yIssues(container);
  });

  it('尚未開始、已匯入題目', async () => {
    const { container } = await renderTeacher('NOT_STARTED', [{ number: 1, blankCount: 2 }]);
    await expectNoSeriousA11yIssues(container);
  });

  it('進行中：作答狀況收起，以及展開後（T028）', async () => {
    const { container } = await renderTeacher('IN_PROGRESS', [{ number: 1, blankCount: 1 }]);
    await expectNoSeriousA11yIssues(container);
    act(() => screen.getByRole('button', { name: '顯示作答狀況' }).click());
    await expectNoSeriousA11yIssues(container);
  });

  it('已結束（結果與匯出區）', async () => {
    const { container } = await renderTeacher('ENDED', [{ number: 1, blankCount: 1 }]);
    await screen.findByRole('list', { name: '搶答結果' }).catch(() => undefined);
    await expectNoSeriousA11yIssues(container);
  });
});

// T031、T041：學生端各階段（NOT_STARTED、IN_PROGRESS 含題組 3 格、ENDED）。
describe('a11y：學生端', () => {
  const identity: Identity = { code: 'ABC123', role: 'STUDENT', token: 'stu', groupNumber: 2 };

  function studentState(overrides: Partial<SessionState> = {}): SessionState {
    return {
      code: 'ABC123',
      version: 10,
      phase: 'IN_PROGRESS',
      groupCount: 4,
      questions: [
        { number: 1, blankCount: 1 },
        { number: 2, blankCount: 3 },
      ],
      mySubmissions: [{ question: 1, answers: ['CPU'] }],
      ...overrides,
    };
  }

  async function renderStudent(initial: SessionState) {
    const studentApi = {
      getState: vi.fn(async () => initial),
      getEventsTicket: vi.fn(async () => ({ ticket: 't', expiresInSeconds: 60 })),
      getResults: vi.fn(async () => ({
        results: [
          { question: 1, winner: { groupNumber: 2, answers: ['CPU'] } },
          { question: 2, winner: null },
        ],
        myResults: [{ question: 1, answers: ['CPU'], rank: 1 }],
      })),
    } as unknown as ApiClient;
    const view = render(<StudentBoard api={studentApi} />);
    await screen.findByTestId('phase');
    await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
    await act(async () => FakeEventSource.current().open());
    return view;
  }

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

  it('NOT_STARTED 沒有嚴重的無障礙問題', async () => {
    const { container } = await renderStudent(studentState({ phase: 'NOT_STARTED' }));
    await expectNoSeriousA11yIssues(container);
  });

  it('IN_PROGRESS（題組 3 格）沒有嚴重的無障礙問題', async () => {
    const { container } = await renderStudent(studentState());
    fireEvent.change(screen.getByLabelText('選擇題號'), { target: { value: '2' } });
    expect(screen.getAllByLabelText(/^第 \d+ 格$/)).toHaveLength(3);
    await expectNoSeriousA11yIssues(container);
  });

  it('ENDED 沒有嚴重的無障礙問題', async () => {
    const { container } = await renderStudent(studentState({ phase: 'ENDED' }));
    await screen.findByRole('list', { name: '每題搶答成功' });
    await expectNoSeriousA11yIssues(container);
  });
});
