import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QuestionImport } from '../src/components/QuestionImport';
import { TeacherConsole } from '../src/pages/TeacherConsole';
import { ApiError, type ApiClient } from '../src/api/client';
import { loadIdentity, saveIdentity } from '../src/api/session-store';
import type { Identity, Phase, QuestionInfo, SessionState } from '../src/api/types';

// T038：老師端匯入畫面（US1 情境 1／5／6、FR-003、FR-004；quickstart V2–V4）。
// 貼上連結、匯入、顯示題號清單（含各題填空數量）與明確錯誤；重新匯入以新清單取代舊清單。

const URL_OK = 'https://docs.google.com/spreadsheets/d/abc/edit';
const identity: Identity = {
  code: 'ABC123',
  role: 'TEACHER',
  token: 'teacher-tok',
  groupNumber: null,
};

const GROUP: QuestionInfo[] = [
  { number: 1, blankCount: 1 },
  { number: 2, blankCount: 3 },
  { number: 3, blankCount: 1 },
];

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    importQuestions: vi.fn(async () => ({ questions: GROUP })),
    ...overrides,
  } as unknown as ApiClient;
}

function renderPanel(props: { api?: ApiClient; phase?: Phase; questions?: QuestionInfo[] } = {}) {
  const onImported = vi.fn();
  const api = props.api ?? fakeApi();
  const utils = render(
    <QuestionImport
      api={api}
      identity={identity}
      phase={props.phase ?? 'NOT_STARTED'}
      questions={props.questions ?? []}
      onImported={onImported}
    />,
  );
  return { ...utils, api, onImported };
}

function submit(url: string) {
  fireEvent.change(screen.getByLabelText('Guided Notes 連結'), { target: { value: url } });
  fireEvent.click(screen.getByRole('button', { name: '匯入' }));
}

const items = () =>
  within(screen.getByRole('list', { name: '題號清單' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/teacher');
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('QuestionImport：題號清單', () => {
  it('只顯示題號與填空數量（不顯示題目敘述）；題組顯示格數', () => {
    renderPanel({ questions: GROUP });
    expect(items()).toEqual(['第 1 題：1 格', '第 2 題：3 格', '第 3 題：1 格']);
  });

  it('尚未匯入時顯示提示', () => {
    renderPanel();
    expect(screen.getByText('尚未匯入題目。')).toBeTruthy();
    expect(screen.queryByRole('list', { name: '題號清單' })).toBeNull();
  });
});

describe('QuestionImport：匯入', () => {
  it('以活動代碼、老師 token 與去除前後空白的連結呼叫匯入；成功後回報新清單並顯示題數', async () => {
    const { api, onImported } = renderPanel();
    submit(`  ${URL_OK}  `);
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(GROUP));
    expect(api.importQuestions).toHaveBeenCalledWith('ABC123', 'teacher-tok', URL_OK);
    expect(screen.getByRole('status').textContent).toBe('已匯入 3 題。');
  });

  it('匯入中按鈕停用、不能重複送出；完成後恢復', async () => {
    const d = deferred<{ questions: QuestionInfo[] }>();
    const api = fakeApi({ importQuestions: vi.fn(() => d.promise) });
    renderPanel({ api });
    submit(URL_OK);
    const button = screen.getByRole('button', { name: '匯入' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(api.importQuestions).toHaveBeenCalledTimes(1);

    await act(async () => d.resolve({ questions: GROUP }));
    expect(button.disabled).toBe(false);
  });

  it('匯入中直接送出表單（例如按 Enter）也不會重複呼叫', async () => {
    const d = deferred<{ questions: QuestionInfo[] }>();
    const api = fakeApi({ importQuestions: vi.fn(() => d.promise) });
    renderPanel({ api });
    submit(URL_OK);
    fireEvent.submit(screen.getByLabelText('Guided Notes 連結').closest('form')!);
    expect(api.importQuestions).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve({ questions: GROUP }));
  });

  it('連結空白時不送出，並提示', () => {
    const { api } = renderPanel();
    submit('   ');
    expect(api.importQuestions).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('請貼上 Guided Notes 的連結。');
  });

  it('失敗時顯示伺服器的明確原因，且不回報新清單', async () => {
    const api = fakeApi({
      importQuestions: vi.fn(async () => {
        throw new ApiError(422, 'BLANK_NOT_FOUND', '題號 3 找不到作答儲存格。');
      }),
    });
    const { onImported } = renderPanel({ api, questions: GROUP });
    submit(URL_OK);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('題號 3 找不到作答儲存格。'),
    );
    expect(onImported).not.toHaveBeenCalled();
    expect(items()).toHaveLength(3);
  });

  it('再次匯入成功後清除先前的錯誤訊息', async () => {
    const importQuestions = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(422, 'PERMISSION_DENIED', '沒有存取權限。'))
      .mockResolvedValueOnce({ questions: GROUP });
    renderPanel({ api: fakeApi({ importQuestions }) });
    submit(URL_OK);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    submit(URL_OK);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('已匯入 3 題。'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('非 ApiError 的失敗顯示通用訊息', async () => {
    const api = fakeApi({
      importQuestions: vi.fn(async () => {
        throw new TypeError('boom');
      }),
    });
    renderPanel({ api });
    submit(URL_OK);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('匯入失敗，請稍後再試。'),
    );
  });

  it('401：身分失效，清除身分並回到 Home', async () => {
    saveIdentity(identity);
    const api = fakeApi({
      importQuestions: vi.fn(async () => {
        throw new ApiError(401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');
      }),
    });
    renderPanel({ api });
    submit(URL_OK);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(loadIdentity()).toBeNull();
  });

  it.each(['IN_PROGRESS', 'ENDED'] as const)(
    '階段為 %s 時停用匯入並說明原因（伺服器仍會拒絕）',
    (phase) => {
      const { api } = renderPanel({ phase });
      expect((screen.getByLabelText('Guided Notes 連結') as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByRole('button', { name: '匯入' }) as HTMLButtonElement).disabled).toBe(
        true,
      );
      expect(screen.getByText('只有尚未開始的活動可以匯入題目。')).toBeTruthy();
      expect(api.importQuestions).not.toHaveBeenCalled();
    },
  );
});

describe('TeacherConsole：匯入與題目清單', () => {
  function state(questions: QuestionInfo[]): SessionState {
    return { code: 'ABC123', phase: 'NOT_STARTED', groupCount: 3, questions, version: 1 };
  }

  it('恢復後顯示既有題目；重新匯入以新清單取代舊清單，題數同步更新', async () => {
    saveIdentity(identity);
    const api = fakeApi({
      getState: vi.fn(async () =>
        state([
          { number: 1, blankCount: 1 },
          { number: 9, blankCount: 1 },
        ]),
      ),
    });
    render(<TeacherConsole api={api} />);
    await waitFor(() => expect(items()).toEqual(['第 1 題：1 格', '第 9 題：1 格']));
    expect(screen.getByTestId('question-count').textContent).toBe('2');

    submit(URL_OK);
    await waitFor(() =>
      expect(items()).toEqual(['第 1 題：1 格', '第 2 題：3 格', '第 3 題：1 格']),
    );
    expect(screen.getByTestId('question-count').textContent).toBe('3');
  });
});
