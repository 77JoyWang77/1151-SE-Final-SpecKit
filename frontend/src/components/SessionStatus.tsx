import type { Phase } from '../api/types';
import type { RestoredSession } from '../api/session-store';
import { FeedbackMessage } from './ui/FeedbackMessage';

export const PHASE_LABEL: Record<Phase, string> = {
  NOT_STARTED: '尚未開始',
  IN_PROGRESS: '進行中',
  ENDED: '已結束',
};

/** 載入中與錯誤畫面；ready 時回傳 null 由頁面自行呈現。 */
export function SessionPending({ session }: { session: RestoredSession }) {
  if (session.status === 'loading') return <FeedbackMessage kind="busy">載入中…</FeedbackMessage>;
  if (session.status === 'error') {
    return (
      <div>
        <FeedbackMessage kind="error" role="alert">
          {session.message}
        </FeedbackMessage>
        <button type="button" onClick={session.retry}>
          重試
        </button>
      </div>
    );
  }
  return null;
}
