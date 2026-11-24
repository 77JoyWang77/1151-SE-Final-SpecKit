import { describe, expect, it } from 'vitest';
import { currentStep } from '../src/pages/current-step';

// 002 T015：老師端目前該做的步驟（FR-009；data-model §2）。
// current＝最顯眼、done＝一般強度、upcoming＝目前還不能操作的步驟；只改變區塊外觀，不停用任何控制項。

describe('currentStep（data-model §2）', () => {
  it('尚未匯入題目：匯入為目前步驟，其餘都還不能操作', () => {
    expect(currentStep('NOT_STARTED', 0)).toEqual({
      import: 'current',
      phase: 'upcoming',
      monitor: 'upcoming',
      export: 'upcoming',
    });
  });

  it('只有 1 題也算已匯入：開啟搶答為目前步驟', () => {
    expect(currentStep('NOT_STARTED', 1).import).toBe('done');
    expect(currentStep('NOT_STARTED', 1).phase).toBe('current');
  });

  it('已有題目、尚未開始：開啟搶答為目前步驟，匯入已完成', () => {
    expect(currentStep('NOT_STARTED', 3)).toEqual({
      import: 'done',
      phase: 'current',
      monitor: 'upcoming',
      export: 'upcoming',
    });
  });

  it('進行中：結束搶答為目前步驟；作答狀況是老師監看的區塊，為一般強度（done）而非變淡', () => {
    expect(currentStep('IN_PROGRESS', 3)).toEqual({
      import: 'done',
      phase: 'current',
      monitor: 'done',
      export: 'upcoming',
    });
  });

  it('已結束：匯出為目前步驟，其餘皆已完成（作答狀況顯示結果）', () => {
    expect(currentStep('ENDED', 3)).toEqual({
      import: 'done',
      phase: 'done',
      monitor: 'done',
      export: 'current',
    });
  });

  it('只依階段與題數推導，同樣輸入永遠得到同樣結果，且回傳新物件', () => {
    const a = currentStep('IN_PROGRESS', 5);
    const b = currentStep('IN_PROGRESS', 5);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('題數只影響尚未開始的階段（進行中與已結束不會因題數變為匯入）', () => {
    expect(currentStep('IN_PROGRESS', 1)).toEqual(currentStep('IN_PROGRESS', 50));
    expect(currentStep('ENDED', 1)).toEqual(currentStep('ENDED', 50));
  });
});
