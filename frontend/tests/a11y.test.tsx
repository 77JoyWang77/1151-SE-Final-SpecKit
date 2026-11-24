import { afterEach, describe, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Home } from '../src/pages/Home';
import type { ApiClient } from '../src/api/client';
import { expectNoSeriousA11yIssues } from './helpers/axe';

// T005：各畫面的結構性無障礙檢查。此處檢查的是現有標記，預期直接通過；
// 後續各畫面的案例（老師端、學生端）隨各子功能加入。

afterEach(cleanup);

const api = { createSession: vi.fn(), join: vi.fn() } as unknown as ApiClient;

describe('a11y', () => {
  it('首頁沒有嚴重的無障礙問題', async () => {
    const { container } = render(<Home api={api} onEntered={() => {}} />);
    await expectNoSeriousA11yIssues(container);
  });
});
