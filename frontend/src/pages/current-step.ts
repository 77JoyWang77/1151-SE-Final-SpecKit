import type { Phase } from '../api/types';

// 002 FR-009（使用者後續要求修改）：老師端每個階段只顯示當下會用到的區塊，依流程順序排列。
// 只由既有的階段推導，不呼叫 API、不讀寫任何儲存；按鈕能否按仍由各元件既有的邏輯決定。

/** 老師端依流程排列的四個區塊（活動資訊區永遠顯示，不在此列）。 */
export type Step = 'import' | 'phase' | 'monitor' | 'export';

const ORDER: Step[] = ['import', 'phase', 'monitor', 'export'];

const VISIBLE: Record<Phase, ReadonlySet<Step>> = {
  // 尚未開始：匯入題目、開啟搶答（沒有題目時按鈕停用並說明原因）。
  NOT_STARTED: new Set(['import', 'phase']),
  // 進行中：結束搶答、監看作答狀況（預設收起，FR-020）。
  IN_PROGRESS: new Set(['phase', 'monitor']),
  // 已結束：搶答結果（作答狀況區塊）與匯出。
  ENDED: new Set(['monitor', 'export']),
};

/** 該階段要顯示的區塊，依流程順序。 */
export function visibleSteps(phase: Phase): Step[] {
  return ORDER.filter((step) => VISIBLE[phase].has(step));
}
