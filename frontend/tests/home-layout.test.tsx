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

describe('首頁分組（FR-007）', () => {
  it('老師區含「建立活動」「重新登入」兩個區塊，學生區含「加入活動」，且位於 home-grid 內', () => {
    const { container } = renderHome();
    const grid = container.querySelector('.home-grid') as HTMLElement;
    expect(grid).not.toBeNull();
    const areas = Array.from(grid.children) as HTMLElement[];
    expect(areas).toHaveLength(2);
    const [teacherArea, studentArea] = areas as [HTMLElement, HTMLElement];

    const create = sectionOf('老師：建立活動');
    const login = sectionOf('老師：重新登入');
    const join = sectionOf('學生：加入活動');
    expect(teacherArea.contains(create)).toBe(true);
    expect(teacherArea.contains(login)).toBe(true);
    expect(teacherArea.contains(join)).toBe(false);
    expect(studentArea.contains(join)).toBe(true);
  });

  it('兩區上方各有一行非標題的小字說明', () => {
    const { container } = renderHome();
    const [teacherArea, studentArea] = Array.from(
      (container.querySelector('.home-grid') as HTMLElement).children,
    ) as [HTMLElement, HTMLElement];
    const teacherHint = screen.getByText('老師使用');
    const studentHint = screen.getByText('學生使用');
    expect(teacherArea.contains(teacherHint)).toBe(true);
    expect(studentArea.contains(studentHint)).toBe(true);
    for (const el of [teacherHint, studentHint]) {
      expect(el.closest('h1,h2,h3,h4,h5,h6')).toBeNull();
    }
  });

  it('不新增標題：維持一個 h1 與三個 h2', () => {
    renderHome();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3);
    expect(screen.getAllByRole('heading')).toHaveLength(4);
  });

  it('三個 section 都套用 card', () => {
    renderHome();
    for (const name of ['老師：建立活動', '老師：重新登入', '學生：加入活動']) {
      expect(sectionOf(name).classList.contains('card')).toBe(true);
    }
  });
});

describe('主要按鈕（FR-004）', () => {
  it('「建立活動」「加入活動」為主要按鈕；「老師重新登入」不是', () => {
    renderHome();
    expect(screen.getByRole('button', { name: '建立活動' }).classList.contains('btn-primary')).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: '加入活動' }).classList.contains('btn-primary')).toBe(
      true,
    );
    expect(
      screen.getByRole('button', { name: '老師重新登入' }).classList.contains('btn-primary'),
    ).toBe(false);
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
