import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PhaseBadge } from '../src/components/ui/PhaseBadge';
import { FeedbackMessage } from '../src/components/ui/FeedbackMessage';
import { ReceivedBadge } from '../src/components/ui/ReceivedBadge';
import { EmptyState } from '../src/components/ui/EmptyState';

// T006：狀態元件（002 data-model §1、§4、§5；ui-contract §2.1）。

afterEach(cleanup);

describe('PhaseBadge', () => {
  it.each([
    ['NOT_STARTED', '尚未開始'],
    ['IN_PROGRESS', '進行中'],
    ['ENDED', '已結束'],
  ] as const)(
    '%s：textContent 恰為「%s」，帶 data-phase 與 aria-live，沒有 role',
    (phase, text) => {
      const { container } = render(<PhaseBadge phase={phase} />);
      const el = container.firstElementChild as HTMLElement;
      expect(el.textContent).toBe(text);
      expect(el.getAttribute('data-phase')).toBe(phase);
      expect(el.getAttribute('aria-live')).toBe('polite');
      expect(el.hasAttribute('role')).toBe(false);
    },
  );

  it('size="lg"（老師端投影用）：只放大外觀，文字、data-phase 與 aria-live 不變', () => {
    const { container } = render(<PhaseBadge phase="IN_PROGRESS" size="lg" />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.textContent).toBe('進行中');
    expect(el.getAttribute('data-phase')).toBe('IN_PROGRESS');
    expect(el.getAttribute('aria-live')).toBe('polite');
    expect(el.className).toContain('text-3xl');
    expect(container.innerHTML).not.toBe(
      render(<PhaseBadge phase="IN_PROGRESS" />).container.innerHTML,
    );
  });
});

describe('FeedbackMessage', () => {
  it('kind="error" 搭配 role="alert"：有 alert 角色與 data-kind', () => {
    render(
      <FeedbackMessage kind="error" role="alert">
        出錯了
      </FeedbackMessage>,
    );
    const el = screen.getByRole('alert');
    expect(el.textContent).toBe('出錯了');
    expect(el.getAttribute('data-kind')).toBe('error');
  });

  it('role="status" 會輸出 status 角色', () => {
    render(
      <FeedbackMessage kind="success" role="status">
        完成
      </FeedbackMessage>,
    );
    expect(screen.getByRole('status').getAttribute('data-kind')).toBe('success');
  });

  it('未傳 role 時不輸出任何 role 屬性', () => {
    const { container } = render(<FeedbackMessage kind="busy">載入中…</FeedbackMessage>);
    const el = container.firstElementChild as HTMLElement;
    expect(el.hasAttribute('role')).toBe(false);
    expect(el.getAttribute('data-kind')).toBe('busy');
    expect(el.textContent).toBe('載入中…');
  });
});

describe('ReceivedBadge', () => {
  it('received=true：status 角色、received-status testid、「已收到」', () => {
    render(<ReceivedBadge received />);
    const el = screen.getByTestId('received-status');
    expect(el.textContent).toBe('已收到');
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('data-received')).toBe('true');
  });

  it('received=false：「尚未送出」，沒有 testid 也沒有 role', () => {
    const { container } = render(<ReceivedBadge received={false} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.textContent).toBe('尚未送出');
    expect(el.getAttribute('data-received')).toBe('false');
    expect(el.hasAttribute('role')).toBe(false);
    expect(el.hasAttribute('data-testid')).toBe(false);
    expect(screen.queryByTestId('received-status')).toBeNull();
  });
});

describe('EmptyState', () => {
  it('輸出傳入的文字', () => {
    render(<EmptyState>老師尚未匯入題目。</EmptyState>);
    expect(screen.getByText('老師尚未匯入題目。')).toBeTruthy();
  });
});
