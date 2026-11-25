import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '../src/api/client';
import type { Identity, Phase } from '../src/api/types';
import { BuzzInForm } from '../src/components/BuzzInForm';

// 002（自我審查）：結束後不顯示作答表單，但最後一刻送出的請求若在結束後才被拒絕，錯誤仍須顯示。

afterEach(cleanup);

const identity: Identity = { code: 'ABC123', role: 'STUDENT', token: 'stu', groupNumber: 1 };

describe('BuzzInForm：結束後才回來的拒絕', () => {
  it('送出中階段變為已結束、伺服器拒絕 → 表單不顯示，但錯誤以浮動訊息出現', async () => {
    let reject!: (e: unknown) => void;
    const api = {
      submit: vi.fn(() => new Promise((_, rej) => (reject = rej))),
    } as unknown as ApiClient;
    const props = (phase: Phase) => ({
      api,
      identity,
      phase,
      questions: [{ number: 1, blankCount: 1 }],
      mySubmissions: [],
      syncVersion: 1,
      onAccepted: vi.fn(),
    });
    const { rerender } = render(<BuzzInForm {...props('IN_PROGRESS')} />);
    fireEvent.change(screen.getByLabelText('第 1 格'), { target: { value: '答' } });
    fireEvent.click(screen.getByRole('button', { name: '送出' }));
    rerender(<BuzzInForm {...props('ENDED')} />);
    expect(screen.queryByRole('button', { name: /送出/ })).toBeNull();
    await act(async () => reject(new ApiError(409, 'PHASE_ENDED', '搶答已結束，未送出。')));
    expect(screen.getByRole('alert').textContent).toBe('搶答已結束，未送出。');
    expect(screen.queryByLabelText('第 1 格')).toBeNull();
  });
});
