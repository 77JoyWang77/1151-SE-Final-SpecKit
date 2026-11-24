import type { Phase } from '../api/types';

// 002 T017：老師端「目前該做哪一步」（FR-009；data-model §2；research U-D6）。
// 只由既有的階段與題數推導，不呼叫 API、不讀寫任何儲存。結果只用來決定區塊外觀（data-step），
// 不停用任何控制項——按鈕能否按仍完全由各元件既有的邏輯決定。

/** 老師端依流程排列的四個步驟（活動資訊區不參與）。 */
export type Step = 'import' | 'phase' | 'monitor' | 'export';

/**
 * current：目前該做的步驟，最顯眼。
 * done：已完成，或可隨時使用的區塊（例如進行中的作答狀況），一般強度。
 * upcoming：目前還不能操作的步驟。
 */
export type StepState = 'current' | 'done' | 'upcoming';

export function currentStep(phase: Phase, questionCount: number): Record<Step, StepState> {
  switch (phase) {
    case 'NOT_STARTED':
      return questionCount === 0
        ? { import: 'current', phase: 'upcoming', monitor: 'upcoming', export: 'upcoming' }
        : { import: 'done', phase: 'current', monitor: 'upcoming', export: 'upcoming' };
    case 'IN_PROGRESS':
      // 作答狀況是老師正在監看的區塊：一般強度，不可變淡。
      return { import: 'done', phase: 'current', monitor: 'done', export: 'upcoming' };
    case 'ENDED':
      return { import: 'done', phase: 'done', monitor: 'done', export: 'current' };
  }
}
