import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Home } from '../src/pages/Home';
import { ApiError, type ApiClient } from '../src/api/client';

// T017：Home 建立活動（密碼欄位遮蔽）與加入活動（活動代碼＋組別編號下拉）。

afterEach(cleanup);

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    createSession: vi.fn(async () => ({ code: 'ABC123', teacherToken: 'teacher-tok' })),
    join: vi.fn(async (_code: string, groupNumber: number) => ({
      studentToken: 'student-tok',
      groupNumber,
    })),
    ...overrides,
  } as unknown as ApiClient;
}

function fillCreate(password: string, groupCount = '5') {
  fireEvent.change(screen.getByLabelText('老師密碼'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('組別數量'), { target: { value: groupCount } });
  fireEvent.click(screen.getByRole('button', { name: '建立活動' }));
}

function fillJoin(code: string, group: string) {
  fireEvent.change(screen.getByLabelText('活動代碼'), { target: { value: code } });
  fireEvent.change(screen.getByLabelText('組別編號'), { target: { value: group } });
  fireEvent.click(screen.getByRole('button', { name: '加入活動' }));
}

describe('Home：建立活動', () => {
  it('密碼欄位以遮蔽方式呈現', () => {
    render(<Home api={fakeApi()} onEntered={() => {}} />);
    expect((screen.getByLabelText('老師密碼') as HTMLInputElement).type).toBe('password');
  });

  it('成功後以老師身分進入，且清空密碼欄位', async () => {
    const api = fakeApi();
    const onEntered = vi.fn();
    render(<Home api={api} onEntered={onEntered} />);
    fillCreate('secret1', '5');

    await waitFor(() => expect(onEntered).toHaveBeenCalled());
    expect(api.createSession).toHaveBeenCalledWith({ teacherPassword: 'secret1', groupCount: 5 });
    expect(onEntered).toHaveBeenCalledWith({
      code: 'ABC123',
      role: 'TEACHER',
      token: 'teacher-tok',
      groupNumber: null,
    });
    // 身分資料不含密碼
    expect(JSON.stringify(onEntered.mock.calls)).not.toContain('secret1');
    expect((screen.getByLabelText('老師密碼') as HTMLInputElement).value).toBe('');
  });

  it.each([
    ['5 個字元', '12345'],
    ['65 個字元', 'a'.repeat(65)],
    ['全空白', '      '],
  ])('密碼不符 FR-025（%s）時提示且不送出', (_label, password) => {
    const api = fakeApi();
    render(<Home api={api} onEntered={() => {}} />);
    fillCreate(password);
    expect(screen.getByRole('alert').textContent).toMatch(/密碼/);
    expect(api.createSession).not.toHaveBeenCalled();
  });

  it('組數超出 1–100 時提示且不送出', () => {
    const api = fakeApi();
    render(<Home api={api} onEntered={() => {}} />);
    fillCreate('secret1', '101');
    expect(screen.getByRole('alert').textContent).toMatch(/組別數量/);
    expect(api.createSession).not.toHaveBeenCalled();
  });

  it('伺服器拒絕時顯示伺服器訊息', async () => {
    const api = fakeApi({
      createSession: vi.fn(async () => {
        throw new ApiError(422, 'VALIDATION_ERROR', '密碼不可僅由空白組成。');
      }),
    });
    render(<Home api={api} onEntered={() => {}} />);
    fillCreate('secret1');
    expect((await screen.findByRole('alert')).textContent).toBe('密碼不可僅由空白組成。');
  });
});

describe('Home：加入活動', () => {
  it('組別編號為 1–100 的下拉選單，不可自由輸入', () => {
    render(<Home api={fakeApi()} onEntered={() => {}} />);
    const select = screen.getByLabelText('組別編號') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    const values = [...select.options].map((o) => o.value);
    expect(values).toEqual(Array.from({ length: 100 }, (_, i) => String(i + 1)));
  });

  it('成功後以學生身分進入；活動代碼轉為大寫並去除空白', async () => {
    const api = fakeApi();
    const onEntered = vi.fn();
    render(<Home api={api} onEntered={onEntered} />);
    fillJoin('  abc123 ', '3');

    await waitFor(() => expect(onEntered).toHaveBeenCalled());
    expect(api.join).toHaveBeenCalledWith('ABC123', 3);
    expect(onEntered).toHaveBeenCalledWith({
      code: 'ABC123',
      role: 'STUDENT',
      token: 'student-tok',
      groupNumber: 3,
    });
  });

  it('活動代碼格式不符時提示且不送出', () => {
    const api = fakeApi();
    render(<Home api={api} onEntered={() => {}} />);
    fillJoin('AB12', '1');
    expect(screen.getByRole('alert').textContent).toMatch(/活動代碼/);
    expect(api.join).not.toHaveBeenCalled();
  });

  it('組別超出該活動組數時顯示伺服器的 422 訊息', async () => {
    const api = fakeApi({
      join: vi.fn(async () => {
        throw new ApiError(422, 'VALIDATION_ERROR', '組別編號必須是 1 至 5 的整數。');
      }),
    });
    const onEntered = vi.fn();
    render(<Home api={api} onEntered={onEntered} />);
    fillJoin('ABC123', '9');
    expect((await screen.findByRole('alert')).textContent).toBe('組別編號必須是 1 至 5 的整數。');
    expect(onEntered).not.toHaveBeenCalled();
  });

  it('找不到活動時提示', async () => {
    const api = fakeApi({
      join: vi.fn(async () => {
        throw new ApiError(404, 'NOT_FOUND', '找不到這個活動。');
      }),
    });
    render(<Home api={api} onEntered={() => {}} />);
    fillJoin('ZZZ999', '1');
    expect((await screen.findByRole('alert')).textContent).toBe('找不到這個活動。');
  });
});

// T020：老師重新登入（活動代碼＋密碼）與學生重新加入（活動代碼＋同一組別編號）。
describe('Home：老師重新登入', () => {
  function fillLogin(code: string, password: string) {
    fireEvent.change(screen.getByLabelText('重新登入活動代碼'), { target: { value: code } });
    fireEvent.change(screen.getByLabelText('重新登入活動密碼'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: '老師重新登入' }));
  }

  it('密碼欄位遮蔽；成功後以老師身分進入並清空密碼', async () => {
    const api = fakeApi({ teacherLogin: vi.fn(async () => ({ teacherToken: 'new-tok' })) });
    const onEntered = vi.fn();
    render(<Home api={api} onEntered={onEntered} />);
    expect((screen.getByLabelText('重新登入活動密碼') as HTMLInputElement).type).toBe('password');
    fillLogin(' abc123', 'secret1');

    await waitFor(() => expect(onEntered).toHaveBeenCalled());
    expect(api.teacherLogin).toHaveBeenCalledWith('ABC123', 'secret1');
    expect(onEntered).toHaveBeenCalledWith({
      code: 'ABC123',
      role: 'TEACHER',
      token: 'new-tok',
      groupNumber: null,
    });
    expect(JSON.stringify(onEntered.mock.calls)).not.toContain('secret1');
    expect((screen.getByLabelText('重新登入活動密碼') as HTMLInputElement).value).toBe('');
  });

  it('密碼錯誤時顯示伺服器訊息', async () => {
    const api = fakeApi({
      teacherLogin: vi.fn(async () => {
        throw new ApiError(401, 'INVALID_PASSWORD', '密碼錯誤。');
      }),
    });
    const onEntered = vi.fn();
    render(<Home api={api} onEntered={onEntered} />);
    fillLogin('ABC123', 'wrong');
    expect((await screen.findByRole('alert')).textContent).toBe('密碼錯誤。');
    expect(onEntered).not.toHaveBeenCalled();
  });

  it('未填密碼或代碼格式不符時不送出', () => {
    const api = fakeApi({ teacherLogin: vi.fn() });
    render(<Home api={api} onEntered={() => {}} />);
    fillLogin('ABC123', '');
    expect(screen.getByRole('alert').textContent).toMatch(/密碼/);
    fillLogin('AB', 'secret1');
    expect(screen.getByRole('alert').textContent).toMatch(/活動代碼/);
    expect(api.teacherLogin).not.toHaveBeenCalled();
  });
});

describe('Home：學生重新加入', () => {
  it('以同一組別編號重新加入會取得新 token（沿用加入表單，說明提交以組別為單位）', async () => {
    const api = fakeApi({
      join: vi.fn(async (_c: string, g: number) => ({ studentToken: 'tok-2', groupNumber: g })),
    });
    const onEntered = vi.fn();
    render(<Home api={api} onEntered={onEntered} />);
    expect(screen.getByText(/重新加入/)).toBeTruthy();
    fillJoin('ABC123', '2');
    await waitFor(() => expect(onEntered).toHaveBeenCalled());
    expect(onEntered).toHaveBeenCalledWith({
      code: 'ABC123',
      role: 'STUDENT',
      token: 'tok-2',
      groupNumber: 2,
    });
  });
});
