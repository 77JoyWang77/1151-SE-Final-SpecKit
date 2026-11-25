import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOAST_HIDE_MS, Toast, useDismissible } from '../src/components/ui/Toast';

// 002 FR-024：浮動訊息可按 × 提前關閉；完成訊息自動消失，進行中的訊息不會自己消失。

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Toast', () => {
  it('按 × 立即關閉', () => {
    const onClose = vi.fn();
    render(
      <Toast kind="success" role="status" onClose={onClose}>
        已匯入 3 題。
      </Toast>,
    );
    expect(screen.getByRole('status').textContent).toBe('已匯入 3 題。');
    fireEvent.click(screen.getByRole('button', { name: '關閉訊息' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('autoHide 時停留一段時間後自動關閉', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Toast kind="success" role="status" autoHide onClose={onClose}>
        已匯入 3 題。
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(TOAST_HIDE_MS - 1));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('進行中的訊息不會自動消失', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Toast kind="busy" onClose={onClose}>
        匯入中…
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(TOAST_HIDE_MS * 3));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('useDismissible（錯誤浮動訊息）', () => {
  function Probe({ error }: { error: { message: string } | null }) {
    const [shown, close] = useDismissible(error);
    return shown ? (
      <Toast kind="error" role="alert" onClose={close}>
        {error!.message}
      </Toast>
    ) : null;
  }

  it('錯誤不自動消失；按 × 關閉後，下一次失敗會再出現', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Probe error={{ message: '匯出失敗' }} />);
    act(() => vi.advanceTimersByTime(TOAST_HIDE_MS * 3));
    expect(screen.getByRole('alert').textContent).toBe('匯出失敗');
    fireEvent.click(screen.getByRole('button', { name: '關閉訊息' }));
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<Probe error={{ message: '匯出失敗' }} />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
