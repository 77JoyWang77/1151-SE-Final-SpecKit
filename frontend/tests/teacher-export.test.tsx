import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ResultsExport } from '../src/components/ResultsExport';
import { TeacherConsole } from '../src/pages/TeacherConsole';
import { ApiError, type ApiClient } from '../src/api/client';
import { loadIdentity, saveIdentity } from '../src/api/session-store';
import type { ExportResponse, Identity, Phase, SessionState } from '../src/api/types';

// T069：老師端匯出按鈕與結果訊息（成功、部分題目無法定位、授權或網路錯誤與「重試」）。
// T083：「下載 CSV」按鈕（僅 ENDED；以 fetch 帶 Authorization 取得 Blob 下載，token 不放進網址）。

const identity: Identity = {
  code: 'ABC123',
  role: 'TEACHER',
  token: 'teacher-secret-token',
  groupNumber: null,
};

const OK: ExportResponse = {
  written: [{ question: 1 }, { question: 3 }],
  skipped: [
    { question: 2, reason: 'NO_SUBMISSION' },
    { question: 4, reason: 'CELL_NOT_FOUND' },
    { question: 5, reason: 'NO_SUBMISSION' },
  ],
};

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    exportToSheet: vi.fn(async () => OK),
    downloadCsv: vi.fn(async () => new Blob(['﻿question,group\r\n'], { type: 'text/csv' })),
    ...overrides,
  } as unknown as ApiClient;
}

function renderPanel(props: { api?: ApiClient; phase?: Phase } = {}) {
  const api = props.api ?? fakeApi();
  render(<ResultsExport api={api} identity={identity} phase={props.phase ?? 'ENDED'} />);
  return api;
}

const exportButton = () => screen.getByRole('button', { name: '匯出至 Guided Notes' });
const csvButton = () => screen.getByRole('button', { name: '下載 CSV' });

let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;
let clicked: HTMLAnchorElement[];
/** 每次點擊當下：連結是否已在頁面上、檔案網址是否已被釋放。 */
let atClick: Array<{ inDocument: boolean; revokedRightAfter?: boolean }>;

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/teacher');
  // jsdom 沒有實作 Blob URL 與下載；以假函式記錄。
  createObjectURL = vi.fn(() => 'blob:fake-url');
  revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  clicked = [];
  atClick = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this);
    const entry: { inDocument: boolean; revokedRightAfter?: boolean } = {
      inDocument: this.isConnected,
    };
    atClick.push(entry);
    // 點擊後同一段程式若立刻釋放檔案網址，到下一個 microtask 時就已被呼叫。
    queueMicrotask(() => {
      entry.revokedRightAfter = revokeObjectURL.mock.calls.length > 0;
    });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('ResultsExport：階段', () => {
  it.each(['NOT_STARTED', 'IN_PROGRESS'] as const)(
    '階段為 %s 時兩個按鈕都停用並說明原因（伺服器仍會拒絕）',
    (phase) => {
      const api = renderPanel({ phase });
      expect((exportButton() as HTMLButtonElement).disabled).toBe(true);
      expect((csvButton() as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText('搶答結束後才能匯出結果。')).toBeTruthy();
      fireEvent.click(exportButton());
      fireEvent.click(csvButton());
      expect(api.exportToSheet).not.toHaveBeenCalled();
      expect(api.downloadCsv).not.toHaveBeenCalled();
    },
  );

  it('ENDED 時兩個按鈕都可用', () => {
    renderPanel();
    expect((exportButton() as HTMLButtonElement).disabled).toBe(false);
    expect((csvButton() as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('ResultsExport：匯出至 Guided Notes（T069）', () => {
  it('成功：顯示寫入題數，並分別列出無法定位與無人作答的題號', async () => {
    const api = renderPanel();
    fireEvent.click(exportButton());
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已寫入 2 題'));
    expect(api.exportToSheet).toHaveBeenCalledWith('ABC123', 'teacher-secret-token');
    expect(
      screen.getByText('第 4 題在文件中找不到對應的填空格，未寫入，請確認文件版面。'),
    ).toBeTruthy();
    expect(screen.getByText('第 2、5 題無人作答，保持原狀。')).toBeTruthy();
    // 部分題目無法定位不是錯誤，不顯示重試
    expect(screen.queryByRole('button', { name: '重試' })).toBeNull();
  });

  it('全部寫入時不顯示略過的說明', async () => {
    renderPanel({
      api: fakeApi({
        exportToSheet: vi.fn(async () => ({ written: [{ question: 1 }], skipped: [] })),
      }),
    });
    fireEvent.click(exportButton());
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已寫入 1 題'));
    expect(screen.queryByText(/找不到對應的填空格/)).toBeNull();
    expect(screen.queryByText(/無人作答/)).toBeNull();
  });

  it('匯出中按鈕停用、不能重複送出', async () => {
    const d = deferred<ExportResponse>();
    const api = renderPanel({ api: fakeApi({ exportToSheet: vi.fn(() => d.promise) }) });
    fireEvent.click(exportButton());
    expect((exportButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(exportButton());
    expect(api.exportToSheet).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve(OK));
    expect((exportButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('502（授權或 Google 錯誤）：顯示伺服器訊息與「重試」；重試成功後清除錯誤', async () => {
    const exportToSheet = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(502, 'SHEETS_WRITE_FAILED', '系統沒有寫入這份 Guided Notes 的權限。'),
      )
      .mockResolvedValueOnce(OK);
    renderPanel({ api: fakeApi({ exportToSheet }) });
    fireEvent.click(exportButton());
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        '系統沒有寫入這份 Guided Notes 的權限。',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: '重試' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已寫入 2 題'));
    expect(exportToSheet).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: '重試' })).toBeNull();
  });

  it('關閉「匯出中…」後匯出失敗，錯誤仍會顯示（002 FR-024，PR #70 審查）', async () => {
    let reject!: (e: unknown) => void;
    const exportToSheet = vi.fn(() => new Promise<ExportResponse>((_, rej) => (reject = rej)));
    renderPanel({ api: fakeApi({ exportToSheet }) });
    fireEvent.click(exportButton());
    expect(screen.getByText('匯出中…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '關閉訊息' }));
    expect(screen.queryByText('匯出中…')).toBeNull();
    await act(async () => reject(new ApiError(502, 'GOOGLE_ERROR', '無法寫入試算表。')));
    expect(screen.getByRole('alert').textContent).toBe('無法寫入試算表。');
    // 關閉這次的錯誤後重試再失敗，新的錯誤仍會出現。
    fireEvent.click(screen.getByRole('button', { name: '關閉訊息' }));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重試' }));
    await act(async () => reject(new ApiError(502, 'GOOGLE_ERROR', '無法寫入試算表。')));
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('網路錯誤：顯示訊息與「重試」', async () => {
    renderPanel({
      api: fakeApi({
        exportToSheet: vi.fn(async () => {
          throw new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。');
        }),
      }),
    });
    fireEvent.click(exportButton());
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('無法連線到伺服器。'),
    );
    expect(screen.getByRole('button', { name: '重試' })).toBeTruthy();
  });

  it('非 ApiError 的失敗顯示通用訊息與「重試」', async () => {
    renderPanel({
      api: fakeApi({
        exportToSheet: vi.fn(async () => {
          throw new TypeError('boom');
        }),
      }),
    });
    fireEvent.click(exportButton());
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('匯出失敗，請稍後重試。'),
    );
    expect(screen.getByRole('button', { name: '重試' })).toBeTruthy();
  });

  it('401：身分失效，清除身分並回到 Home', async () => {
    saveIdentity(identity);
    renderPanel({
      api: fakeApi({
        exportToSheet: vi.fn(async () => {
          throw new ApiError(401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');
        }),
      }),
    });
    fireEvent.click(exportButton());
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(loadIdentity()).toBeNull();
  });
});

describe('ResultsExport：下載 CSV（T083）', () => {
  it('以 fetch 取得 Blob 後下載；連結為 Blob URL，不含 token；完成後釋放', async () => {
    const api = renderPanel();
    fireEvent.click(csvButton());
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(api.downloadCsv).toHaveBeenCalledWith('ABC123', 'teacher-secret-token');
    const a = clicked[0]!;
    expect(a.href).toBe('blob:fake-url');
    expect(a.download).toBe('buzz-in-ABC123-results.csv');
    expect(a.href).not.toContain('teacher-secret-token');
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url'));
  });

  it('點擊時連結已加入頁面、檔案網址尚未釋放（部分瀏覽器否則不會下載）；之後移除連結並釋放', async () => {
    renderPanel();
    fireEvent.click(csvButton());
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(atClick[0]).toEqual({ inDocument: true, revokedRightAfter: false });
    expect(clicked[0]!.isConnected).toBe(false);
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url'));
  });

  it('下載中按鈕停用、不能重複下載', async () => {
    const d = deferred<Blob>();
    const api = renderPanel({ api: fakeApi({ downloadCsv: vi.fn(() => d.promise) }) });
    fireEvent.click(csvButton());
    expect((csvButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(csvButton());
    expect(api.downloadCsv).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve(new Blob(['x'])));
    expect((csvButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('CSV 失敗後未關閉錯誤就匯出：兩則訊息在同一個堆疊中各自可見、可關閉（FR-024，PR #70 審查）', async () => {
    renderPanel({
      api: fakeApi({
        downloadCsv: vi.fn(async () => {
          throw new ApiError(502, 'CSV_FAILED', '下載 CSV 失敗。');
        }),
      }),
    });
    fireEvent.click(csvButton());
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('下載 CSV 失敗。'));
    fireEvent.click(exportButton());
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已寫入 2 題'));
    const stack = document.getElementById('toast-stack')!;
    const toasts = Array.from(stack.querySelectorAll('.toast'));
    expect(toasts).toHaveLength(2);
    // 兩則都在同一個堆疊容器內依序排列（.toast-stack 為 flex 直排），各有自己的關閉按鈕。
    expect(stack.contains(screen.getByRole('alert'))).toBe(true);
    expect(stack.contains(screen.getByRole('status'))).toBe(true);
    expect(screen.getAllByRole('button', { name: '關閉訊息' })).toHaveLength(2);
  });

  it('失敗時顯示錯誤訊息，不觸發下載', async () => {
    renderPanel({
      api: fakeApi({
        downloadCsv: vi.fn(async () => {
          throw new ApiError(409, 'INVALID_PHASE', '搶答結束後才能下載 CSV。');
        }),
      }),
    });
    fireEvent.click(csvButton());
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('搶答結束後才能下載 CSV。'),
    );
    expect(clicked).toHaveLength(0);
  });

  it('再次下載成功後清除先前的錯誤訊息', async () => {
    const downloadCsv = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器。'))
      .mockResolvedValueOnce(new Blob(['x']));
    renderPanel({ api: fakeApi({ downloadCsv }) });
    fireEvent.click(csvButton());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    fireEvent.click(csvButton());
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('401：身分失效，清除身分並回到 Home', async () => {
    saveIdentity(identity);
    renderPanel({
      api: fakeApi({
        downloadCsv: vi.fn(async () => {
          throw new ApiError(401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');
        }),
      }),
    });
    fireEvent.click(csvButton());
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(loadIdentity()).toBeNull();
  });
});

describe('TeacherConsole：匯出區塊', () => {
  it('恢復後顯示匯出區塊，並依目前階段啟用', async () => {
    saveIdentity(identity);
    const state: SessionState = {
      code: 'ABC123',
      phase: 'ENDED',
      groupCount: 3,
      questions: [{ number: 1, blankCount: 1 }],
      version: 5,
    };
    render(<TeacherConsole api={fakeApi({ getState: vi.fn(async () => state) })} />);
    await waitFor(() => expect((exportButton() as HTMLButtonElement).disabled).toBe(false));
    expect((csvButton() as HTMLButtonElement).disabled).toBe(false);
  });
});
