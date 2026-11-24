import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Home } from '../src/pages/Home';
import { ApiError, type ApiClient } from '../src/api/client';

// T019：首頁老師區／學生區分組、主要按鈕、訊息元件（002 FR-007、FR-003、FR-004、FR-017）。

afterEach(cleanup);

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    createSession: vi.fn(async () => ({ code: 'ABC123', teacherToken: 't' })),
    join: vi.fn(async (_c: string, g: number) => ({ studentToken: 's', groupNumber: g })),
    teacherLogin: vi.fn(async () => ({ teacherToken: 't' })),
    ...overrides,
  } as unknown as ApiClient;
}

function renderHome(props: { notice?: string | null; api?: ApiClient } = {}) {
  return render(<Home api={props.api ?? fakeApi()} onEntered={() => {}} notice={props.notice} />);
}

function sectionOf(headingText: string): HTMLElement {
  const h2 = screen.getByRole('heading', { level: 2, name: headingText });
  return h2.closest('section') as HTMLElement;
}

// 002 FR-007（使用者後續要求修改）：以「我是學生／我是老師」切換身分，老師再以分頁區分兩種方式。
describe('首頁身分切換（FR-007）', () => {
  const tab = (name: string) => screen.getByRole('tab', { name });
  const panelOf = (name: string) =>
    document.getElementById(tab(name).getAttribute('aria-controls')!)!;

  it('預設為學生：學生面板啟用，老師面板 inert', () => {
    renderHome();
    expect(tab('我是學生').getAttribute('aria-selected')).toBe('true');
    expect(tab('我是老師').getAttribute('aria-selected')).toBe('false');
    expect(panelOf('我是學生').hasAttribute('inert')).toBe(false);
    expect(panelOf('我是老師').hasAttribute('inert')).toBe(true);
    expect(panelOf('我是學生').contains(sectionOf('學生：加入活動'))).toBe(true);
  });

  it('切到老師：預設「建立新活動」，可切到「重新登入」', () => {
    renderHome();
    fireEvent.click(tab('我是老師'));
    expect(panelOf('我是老師').hasAttribute('inert')).toBe(false);
    expect(panelOf('我是學生').hasAttribute('inert')).toBe(true);
    expect(panelOf('建立新活動').contains(sectionOf('老師：建立活動'))).toBe(true);
    expect(panelOf('重新登入').hasAttribute('inert')).toBe(true);
    fireEvent.click(tab('重新登入'));
    expect(panelOf('重新登入').hasAttribute('inert')).toBe(false);
    expect(panelOf('重新登入').contains(sectionOf('老師：重新登入'))).toBe(true);
    expect(panelOf('建立新活動').hasAttribute('inert')).toBe(true);
  });

  it('方向鍵切換分頁並移動焦點；未選取的分頁不在 Tab 順序中', () => {
    renderHome();
    const student = tab('我是學生');
    expect(student.tabIndex).toBe(0);
    expect(tab('我是老師').tabIndex).toBe(-1);
    fireEvent.keyDown(student, { key: 'ArrowRight' });
    expect(tab('我是老師').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('我是老師'));
    fireEvent.keyDown(tab('我是老師'), { key: 'Home' });
    expect(tab('我是學生').getAttribute('aria-selected')).toBe('true');
  });

  it('切換分頁保留已輸入的內容', () => {
    renderHome();
    fireEvent.change(screen.getByLabelText('活動代碼'), { target: { value: 'ABC123' } });
    fireEvent.click(tab('我是老師'));
    fireEvent.click(tab('我是學生'));
    expect((screen.getByLabelText('活動代碼') as HTMLInputElement).value).toBe('ABC123');
  });

  it('不新增可見標題：維持一個 h1 與三個 h2（h2 由分頁取代，只留給螢幕閱讀器）', () => {
    renderHome();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3);
  });
});

describe('主要按鈕（FR-004）', () => {
  it('每個分頁的送出按鈕都是主要按鈕', () => {
    renderHome();
    for (const name of ['建立活動', '加入活動', '老師重新登入']) {
      expect(screen.getByRole('button', { name }).classList.contains('btn-primary')).toBe(true);
    }
  });
});

describe('訊息元件（FR-003、FR-017）', () => {
  it('notice 以 role=status、data-kind=notice 呈現', () => {
    renderHome({ notice: '無法保存登入狀態' });
    const el = screen.getByRole('status');
    expect(el.textContent).toBe('無法保存登入狀態');
    expect(el.getAttribute('data-kind')).toBe('notice');
  });

  it('各表單的錯誤以 role=alert、data-kind=error 呈現，且位於該表單內', async () => {
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: '建立活動' }));
    const createAlert = await screen.findByRole('alert');
    expect(createAlert.getAttribute('data-kind')).toBe('error');
    expect(createAlert.closest('form')).toBe(sectionOf('老師：建立活動').querySelector('form'));

    cleanup();
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: '老師重新登入' }));
    const loginAlert = await screen.findByRole('alert');
    expect(loginAlert.getAttribute('data-kind')).toBe('error');
    expect(loginAlert.closest('form')).toBe(sectionOf('老師：重新登入').querySelector('form'));

    cleanup();
    const api = fakeApi({
      join: vi.fn(async () => {
        throw new ApiError(404, 'SESSION_NOT_FOUND', '找不到活動');
      }),
    });
    renderHome({ api });
    fireEvent.change(screen.getByLabelText('活動代碼'), { target: { value: 'ABC123' } });
    fireEvent.click(screen.getByRole('button', { name: '加入活動' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('找不到活動'));
    expect(screen.getByRole('alert').getAttribute('data-kind')).toBe('error');
    expect(screen.getByRole('alert').closest('form')).toBe(
      sectionOf('學生：加入活動').querySelector('form'),
    );
  });
});
