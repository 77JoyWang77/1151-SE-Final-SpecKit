import type { Phase } from '../api/types';
import type { RestoredSession } from '../api/session-store';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast, useDismissible } from './ui/Toast';

export const PHASE_LABEL: Record<Phase, string> = {
  NOT_STARTED: '尚未開始',
  IN_PROGRESS: '進行中',
  ENDED: '已結束',
};

/** 載入中與錯誤畫面；ready 時回傳 null 由頁面自行呈現。 */
export function SessionPending({ session }: { session: RestoredSession }) {
  // 錯誤以浮動訊息呈現，按 × 關閉；「重試」按鈕留在原處（002 FR-024）。
  const [errorShown, closeError] = useDismissible(session.status === 'error' ? session : null);
  if (session.status === 'loading') return <FeedbackMessage kind="busy">載入中…</FeedbackMessage>;
  if (session.status === 'error') {
    return (
      <div>
        {errorShown && (
          <Toast kind="error" role="alert" onClose={closeError}>
            {session.message}
          </Toast>
        )}
        <button type="button" onClick={session.retry}>
          重試
        </button>
      </div>
    );
  }
  return null;
}
