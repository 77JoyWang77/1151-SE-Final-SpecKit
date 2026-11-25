import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SubmissionMonitor } from '../src/components/SubmissionMonitor';
import { TeacherConsole } from '../src/pages/TeacherConsole';
import { ApiError, type ApiClient } from '../src/api/client';
import { saveIdentity } from '../src/api/session-store';
import { FakeEventSource } from './helpers/fake-event-source';
import type {
  Identity,
  Phase,
  QuestionInfo,
  ResultsResponse,
  SessionState,
  SubmissionView,
} from '../src/api/types';

// T058：老師端監看畫面（FR-019、FR-020；quickstart V9）。
// 每題各組提交狀況、題號篩選、搶答順序排序、submission 事件即時更新；結束後顯示每題勝者與「無人作答」；
// 畫面資料以快照與 SSE 事件為準（不呼叫 GET /submissions）；沒有任何提交時顯示空狀態。

const identity: Identity = {
  code: 'ABC123',
  role: 'TEACHER',
  token: 'teacher-tok',
  groupNumber: null,
};

const QUESTIONS: QuestionInfo[] = [
  { number: 1, blankCount: 1 },
  { number: 2, blankCount: 2 },
  { number: 3, blankCount: 1 },
];

const sub = (
  question: number,
  groupNumber: number,
  seq: number,
  answers: string[],
): SubmissionView => ({ question, groupNumber, seq, answers, receivedAt: 1_700_000_000_000 + seq });

const SUBS: SubmissionView[] = [
  sub(1, 2, 3, ['二組答一']),
  sub(2, 1, 4, ['子一', '子二']),
  sub(1, 1, 7, ['一組答一']),
  sub(1, 3, 9, ['三組答一']),
];

const RESULTS: ResultsResponse = {
  results: [
    { question: 1, winner: { groupNumber: 2, answers: ['二組答一'] } },
    { question: 2, winner: { groupNumber: 1, answers: ['子一', '子二'] } },
    { question: 3, winner: null },
  ],
};

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getResults: vi.fn(async () => RESULTS),
    listSubmissions: vi.fn(async () => ({ submissions: [] })),
    ...overrides,
  } as unknown as ApiClient;
}

function renderMonitor(
  props: { api?: ApiClient; phase?: Phase; submissions?: SubmissionView[] } = {},
) {
  const api = props.api ?? fakeApi();
  const utils = render(
    <SubmissionMonitor
      api={api}
      identity={identity}
      phase={props.phase ?? 'IN_PROGRESS'}
      questions={QUESTIONS}
      submissions={props.submissions ?? SUBS}
    />,
  );
  return { ...utils, api };
}

/** 監看表格的資料列（不含標題列），每列為各欄文字。 */
function rows(): string[][] {
  const table = screen.getByRole('table', { name: '提交狀況' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) =>
      within(r)
        .getAllByRole('cell')
        .map((c) => c.textContent ?? ''),
    );
}

/** 002 FR-020：進行中的作答狀況預設收起，檢查內容前先展開（只多這一步，斷言不變）。 */
const expand = () => fireEvent.click(screen.getByRole('button', { name: '顯示作答狀況' }));

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('SubmissionMonitor：提交狀況', () => {
  it('沒有任何提交時顯示空狀態', () => {
    renderMonitor({ submissions: [] });
    expand();
    expect(screen.getByText('目前還沒有任何提交。')).toBeTruthy();
    expect(screen.queryByRole('table', { name: '提交狀況' })).toBeNull();
  });

  it('預設依搶答順序（有效序號由小到大）列出：題號、組別、答案、該題名次', () => {
    renderMonitor();
    expand();
    expect(rows()).toEqual([
      ['1', '第 2 組', '二組答一', '1'],
      ['2', '第 1 組', '子一／子二', '1'],
      ['1', '第 1 組', '一組答一', '2'],
      ['1', '第 3 組', '三組答一', '3'],
    ]);
  });

  it('可改為由大到小（後送出在前）', () => {
    renderMonitor();
    expand();
    fireEvent.change(screen.getByLabelText('排序'), { target: { value: 'desc' } });
    expect(rows().map((r) => r[1])).toEqual(['第 3 組', '第 1 組', '第 1 組', '第 2 組']);
  });

  it('依題號篩選，只列出該題的提交（名次不變）', () => {
    renderMonitor();
    expand();
    fireEvent.change(screen.getByLabelText('題號'), { target: { value: '1' } });
    expect(rows()).toEqual([
      ['1', '第 2 組', '二組答一', '1'],
      ['1', '第 1 組', '一組答一', '2'],
      ['1', '第 3 組', '三組答一', '3'],
    ]);
  });

  it('篩選的題目沒有提交時顯示該題的空狀態', () => {
    renderMonitor();
    expand();
    fireEvent.change(screen.getByLabelText('題號'), { target: { value: '3' } });
    expect(screen.getByText('第 3 題目前還沒有任何提交。')).toBeTruthy();
  });

  it('每題顯示已作答組數（含 0 組）', () => {
    renderMonitor();
    expand();
    const summary = within(screen.getByRole('list', { name: '各題作答組數' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(summary).toEqual(['第 1 題：3 組', '第 2 題：1 組', '第 3 題：0 組']);
  });

  it('進行中不查詢結果，也不呼叫 GET /submissions（畫面以快照與事件為準）', () => {
    const { api } = renderMonitor();
    expect(api.getResults).not.toHaveBeenCalled();
    expect(api.listSubmissions).not.toHaveBeenCalled();
    expect(screen.queryByRole('list', { name: '搶答結果' })).toBeNull();
  });
});

describe('SubmissionMonitor：結束後的結果（FR-020）', () => {
  it('ENDED 時顯示每題勝者與「無人作答」', async () => {
    const { api } = renderMonitor({ phase: 'ENDED' });
    await waitFor(() => expect(screen.getByRole('list', { name: '搶答結果' })).toBeTruthy());
    expect(api.getResults).toHaveBeenCalledWith('ABC123', 'teacher-tok');
    const items = within(screen.getByRole('list', { name: '搶答結果' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual([
      '第 1 題：第 2 組（二組答一）',
      '第 2 題：第 1 組（子一／子二）',
      '第 3 題：無人作答',
    ]);
  });

  it('結果列以 data-result 區分有勝者與無人作答（002 data-model §6），文字不變', async () => {
    renderMonitor({ phase: 'ENDED' });
    const list = await screen.findByRole('list', { name: '搶答結果' });
    const kinds = within(list)
      .getAllByRole('listitem')
      .map((li) => li.getAttribute('data-result'));
    expect(kinds).toEqual(['winner', 'winner', 'none']);
  });

  it('各組搶答成功題數：每組一根（含 0 題的組），文字只留給螢幕閱讀器', async () => {
    render(
      <SubmissionMonitor
        api={fakeApi()}
        identity={identity}
        phase="ENDED"
        questions={QUESTIONS}
        groupCount={3}
        submissions={SUBS}
      />,
    );
    const list = await screen.findByRole('list', { name: '各組搶答成功題數' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['第 1 組：1 題', '第 2 組：1 題', '第 3 組：0 題']);
    expect(list.classList.contains('answer-chart')).toBe(true);
  });

  it('以下拉選單選題查看結果：預設第一題，選項寫出搶到的組別（使用者要求）', async () => {
    renderMonitor({ phase: 'ENDED' });
    const select = (await screen.findByLabelText('選擇題目查看結果')) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      '第 1 題（第 2 組）',
      '第 2 題（第 1 組）',
      '第 3 題（無人作答）',
    ]);
    const detail = () => document.querySelector('.result-detail')!;
    expect(detail().textContent).toContain('第 2 組搶答成功');
    expect(detail().textContent).toContain('二組答一');
    fireEvent.change(select, { target: { value: '2' } });
    expect(detail().textContent).toContain('第 1 組搶答成功');
    expect(detail().textContent).toContain('子一／子二');
    fireEvent.change(select, { target: { value: '3' } });
    expect(detail().textContent).toContain('無人作答');
    // 逐題清單只在畫面上隱藏，文字不變。
    expect(screen.getByRole('list', { name: '搶答結果' }).classList.contains('sr-only')).toBe(true);
  });

  it('圖表可用鍵盤查看：只佔一個 Tab 停留點，方向鍵移動焦點（SC-005）', () => {
    renderMonitor();
    fireEvent.click(screen.getByRole('button', { name: '顯示作答狀況' }));
    const bars = within(screen.getByRole('list', { name: '各題作答組數' })).getAllByRole('listitem');
    expect(bars.map((b) => b.tabIndex)).toEqual(bars.map((_, i) => (i === 0 ? 0 : -1)));
    bars[0]!.focus();
    fireEvent.keyDown(bars[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(bars[1]);
    expect(bars[1]!.getAttribute('data-tip')).toMatch(/^第 \d+ 題：\d+ 組$/);
    fireEvent.keyDown(bars[1]!, { key: 'End' });
    expect(document.activeElement).toBe(bars[bars.length - 1]);
    fireEvent.keyDown(bars[bars.length - 1]!, { key: 'Home' });
    expect(document.activeElement).toBe(bars[0]);
    // 提示朝圖表內側展開，最左、最右的柱子提示不會被裁切（PR #70 審查）。
    expect(bars[0]!.getAttribute('data-side')).toBe('start');
    expect(bars[bars.length - 1]!.getAttribute('data-side')).toBe('end');
  });

  it('答案欄：進行中老師展開後即顯示（001 FR-019），結束後也顯示', async () => {
    const { unmount } = renderMonitor();
    fireEvent.click(screen.getByRole('button', { name: '顯示作答狀況' }));
    const header = () => within(screen.getByRole('table', { name: '提交狀況' })).getByText('答案');
    expect(header().classList.contains('sr-only')).toBe(false);
    unmount();
    renderMonitor({ phase: 'ENDED' });
    await screen.findByLabelText('選擇題目查看結果');
    expect(header().classList.contains('sr-only')).toBe(false);
    const table = screen.getByRole('table', { name: '提交狀況' });
    expect(table.querySelectorAll('.answer-blanks').length).toBeGreaterThan(0);
  });

  it('取得結果失敗時顯示訊息與「重試」', async () => {
    const getResults = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。'))
      .mockResolvedValueOnce(RESULTS);
    renderMonitor({ phase: 'ENDED', api: fakeApi({ getResults }) });
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('無法連線到伺服器。'),
    );
    fireEvent.click(screen.getByRole('button', { name: '重試' }));
    await waitFor(() => expect(screen.getByRole('list', { name: '搶答結果' })).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('階段由進行中變為已結束時才查詢結果', async () => {
    const api = fakeApi();
    const { rerender } = render(
      <SubmissionMonitor
        api={api}
        identity={identity}
        phase="IN_PROGRESS"
        questions={QUESTIONS}
        submissions={SUBS}
      />,
    );
    expect(api.getResults).not.toHaveBeenCalled();
    rerender(
      <SubmissionMonitor
        api={api}
        identity={identity}
        phase="ENDED"
        questions={QUESTIONS}
        submissions={SUBS}
      />,
    );
    await waitFor(() => expect(api.getResults).toHaveBeenCalledTimes(1));
  });
});

// ---- 002 FR-020、SC-007：進行中作答狀況預設收起（投影時不揭露他組狀態） ----

describe('進行中預設收起（FR-020、SC-007）', () => {
  const toggle = (name: '顯示作答狀況' | '隱藏作答狀況') => screen.getByRole('button', { name });

  it('預設收起：只有說明與「顯示作答狀況」，看不到任何組別的作答狀況', () => {
    const { container } = renderMonitor();
    // 收起時不另顯示說明文字（使用者要求），只有切換按鈕。
    expect(screen.queryByText('搶答進行中，作答狀況已隱藏。')).toBeNull();
    expect(toggle('顯示作答狀況').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('table', { name: '提交狀況' })).toBeNull();
    expect(screen.queryByRole('list', { name: '各題作答組數' })).toBeNull();
    expect(screen.queryByLabelText('題號')).toBeNull();
    expect(screen.queryByLabelText('排序')).toBeNull();
    // SC-007：整個區塊的文字不含組別、答案、名次或作答組數（不是 CSS 隱藏，而是不存在於 DOM）。
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/第 \d+ 組/);
    for (const s of SUBS) for (const a of s.answers) expect(text).not.toContain(a);
    expect(text).not.toMatch(/\d+ 組/);
  });

  it('點擊後展開（aria-expanded、aria-controls），再點一次收起', () => {
    renderMonitor();
    const button = toggle('顯示作答狀況');
    fireEvent.click(button);
    expect(screen.getByRole('table', { name: '提交狀況' })).toBeTruthy();
    expect(screen.getByRole('list', { name: '各題作答組數' })).toBeTruthy();
    const hide = toggle('隱藏作答狀況');
    expect(hide.getAttribute('aria-expanded')).toBe('true');
    // aria-controls 指向作答狀況（圖）與作答明細（表格）兩個區塊。
    const controls = hide.getAttribute('aria-controls')!.split(' ');
    expect(controls).toHaveLength(2);
    const regions = controls.map((id) => document.getElementById(id));
    expect(regions.some((el) => el?.contains(screen.getByRole('table')))).toBe(true);
    expect(
      regions.some((el) => el?.contains(screen.getByRole('list', { name: '各題作答組數' }))),
    ).toBe(true);
    fireEvent.click(hide);
    expect(screen.queryByRole('table', { name: '提交狀況' })).toBeNull();
    expect(toggle('顯示作答狀況').getAttribute('aria-expanded')).toBe('false');
  });

  it('不保存：重新掛載後恢復收起', () => {
    const first = renderMonitor();
    expand();
    first.unmount();
    renderMonitor();
    expect(screen.queryByRole('table', { name: '提交狀況' })).toBeNull();
    expect(toggle('顯示作答狀況')).toBeTruthy();
  });

  it('已結束：自動展開，沒有切換按鈕', async () => {
    renderMonitor({ phase: 'ENDED' });
    expect(screen.getByRole('table', { name: '提交狀況' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /作答狀況/ })).toBeNull();
    await waitFor(() => expect(screen.getByRole('list', { name: '搶答結果' })).toBeTruthy());
  });

  it('進行中收起後階段變為已結束：自動展開', () => {
    const api = fakeApi();
    const { rerender } = render(
      <SubmissionMonitor
        api={api}
        identity={identity}
        phase="IN_PROGRESS"
        questions={QUESTIONS}
        submissions={SUBS}
      />,
    );
    expect(screen.queryByRole('table', { name: '提交狀況' })).toBeNull();
    rerender(
      <SubmissionMonitor
        api={api}
        identity={identity}
        phase="ENDED"
        questions={QUESTIONS}
        submissions={SUBS}
      />,
    );
    expect(screen.getByRole('table', { name: '提交狀況' })).toBeTruthy();
  });

  it('尚未開始：照常顯示（空狀態），沒有切換按鈕', () => {
    renderMonitor({ phase: 'NOT_STARTED', submissions: [] });
    expect(screen.getByText('目前還沒有任何提交。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /作答狀況/ })).toBeNull();
  });

  it('切換按鈕的箭頭圖示不被讀出，名稱維持「顯示作答狀況」；收起後內容立即不在 DOM（FR-023）', () => {
    renderMonitor();
    const button = screen.getByRole('button', { name: '顯示作答狀況' });
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: '隱藏作答狀況' }));
    expect(screen.queryByRole('table', { name: '提交狀況' })).toBeNull();
    expect(document.getElementById('monitor-body')).toBeNull();
  });

  it('切換只在畫面上，不呼叫任何 API', () => {
    const { api } = renderMonitor();
    expand();
    fireEvent.click(toggle('隱藏作答狀況'));
    expect(api.getResults).not.toHaveBeenCalled();
    expect(api.listSubmissions).not.toHaveBeenCalled();
  });
});

// ---- TeacherConsole：SSE 即時同步 ----

describe('TeacherConsole：以 SSE 即時更新（T058）', () => {
  beforeEach(() => {
    FakeEventSource.install();
    saveIdentity(identity);
    window.history.replaceState(null, '', '/teacher');
  });

  const snapshot = (overrides: Partial<SessionState> = {}): SessionState => ({
    code: 'ABC123',
    phase: 'IN_PROGRESS',
    groupCount: 3,
    questions: QUESTIONS,
    version: 10,
    submissions: [sub(1, 2, 3, ['二組答一'])],
    ...overrides,
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function connect(api: ApiClient) {
    const utils = render(<TeacherConsole api={api} />);
    await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
    await act(async () => FakeEventSource.current().open());
    return utils;
  }

  it('submission 事件一到就更新提交狀況（修改以新序號取代舊列）', async () => {
    const api = fakeApi({
      getState: vi.fn(async () => snapshot()),
      getEventsTicket: vi.fn(async () => ({ ticket: 'tk-1', expiresInSeconds: 60 })),
    });
    await connect(api);
    fireEvent.click(await screen.findByRole('button', { name: '顯示作答狀況' }));
    await waitFor(() => expect(rows()).toEqual([['1', '第 2 組', '二組答一', '1']]));

    await act(async () =>
      FakeEventSource.current().emit('submission', {
        question: 1,
        groupNumber: 1,
        answers: ['一組答一'],
        seq: 11,
        revised: false,
        receivedAt: 1,
        version: 11,
      }),
    );
    expect(rows()).toEqual([
      ['1', '第 2 組', '二組答一', '1'],
      ['1', '第 1 組', '一組答一', '2'],
    ]);

    // 第 2 組修改答案：新序號大於第 1 組，名次互換，且不是新增一列
    await act(async () =>
      FakeEventSource.current().emit('submission', {
        question: 1,
        groupNumber: 2,
        answers: ['二組改答'],
        seq: 12,
        revised: true,
        receivedAt: 2,
        version: 12,
      }),
    );
    expect(rows()).toEqual([
      ['1', '第 1 組', '一組答一', '1'],
      ['1', '第 2 組', '二組改答', '2'],
    ]);
    expect(api.getEventsTicket).toHaveBeenCalledWith('ABC123', 'teacher-tok');
  });

  it('phase 事件變為已結束：顯示結果，匯出按鈕也隨即可用', async () => {
    const api = fakeApi({
      getState: vi.fn(async () => snapshot()),
      getEventsTicket: vi.fn(async () => ({ ticket: 'tk-1', expiresInSeconds: 60 })),
    });
    await connect(api);
    await waitFor(() => expect(screen.getByTestId('phase').textContent).toBe('進行中'));
    // 002 FR-009：進行中不顯示匯出區塊（原本為停用），結束前仍無法匯出。
    expect(screen.queryByRole('button', { name: '匯出至 Guided Notes' })).toBeNull();

    await act(async () => FakeEventSource.current().emit('phase', { phase: 'ENDED', version: 11 }));
    expect(screen.getByTestId('phase').textContent).toBe('已結束');
    await waitFor(() => expect(screen.getByRole('list', { name: '搶答結果' })).toBeTruthy());
    expect(
      (screen.getByRole('button', { name: '匯出至 Guided Notes' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('離開頁面時關閉 SSE 連線', async () => {
    const api = fakeApi({
      getState: vi.fn(async () => snapshot()),
      getEventsTicket: vi.fn(async () => ({ ticket: 'tk-1', expiresInSeconds: 60 })),
    });
    const { unmount } = await connect(api);
    const es = FakeEventSource.current();
    unmount();
    expect(es.closed).toBe(true);
  });
});
