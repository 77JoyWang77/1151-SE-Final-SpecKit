import { describe, expect, it } from 'vitest';
import { visibleSteps } from '../src/pages/current-step';

// 002 T015（修訂）：老師端每個階段只顯示當下會用到的區塊（FR-009；data-model §2）。

describe('visibleSteps', () => {
  it('尚未開始：匯入題目、開啟搶答', () => {
    expect(visibleSteps('NOT_STARTED')).toEqual(['import', 'phase']);
  });

  it('進行中：結束搶答、作答狀況（不顯示匯入與匯出）', () => {
    expect(visibleSteps('IN_PROGRESS')).toEqual(['phase', 'monitor']);
  });

  it('已結束：搶答結果、匯出（不顯示匯入與階段控制）', () => {
    expect(visibleSteps('ENDED')).toEqual(['monitor', 'export']);
  });

  it('每次回傳新陣列，呼叫端修改不影響之後的結果', () => {
    const a = visibleSteps('ENDED');
    a.pop();
    expect(visibleSteps('ENDED')).toEqual(['monitor', 'export']);
  });
});
