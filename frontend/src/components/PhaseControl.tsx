import { useEffect, useRef, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, Phase, SessionState } from '../api/types';
import { navigate } from '../router';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast } from './ui/Toast';

// 老師端階段控制（T046；US2、FR-009、FR-012、FR-011）。
// 只能依序 尚未開始 → 進行中 → 已結束，結束後沒有任何按鈕（不可重新開啟）。
// 「沒有題目不能開啟」與階段限制都由伺服器強制；畫面上的停用只是即時提示。

interface Props {
  api: ApiClient;
  identity: Identity;
  phase: Phase;
  questionCount: number;
  /** 伺服器回應的新狀態，讓畫面立即更新。 */
  onChanged: (state: SessionState) => void;
  /** inline：放在活動資訊卡片內（使用者要求），不另成卡片，標題只留給螢幕閱讀器。 */
  variant?: 'card' | 'inline';
}

export function PhaseControl({
  api,
  identity,
  phase,
  questionCount,
  onChanged,
  variant = 'card',
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 卸載後回來的回應一律忽略。
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function run(action: 'start' | 'end') {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next =
        action === 'start'
          ? await api.start(identity.code, identity.token)
          : await api.end(identity.code, identity.token);
      if (mounted.current) onChanged(next);
    } catch (err) {
      if (!mounted.current) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        clearIdentity();
        navigate('/', { replace: true });
        return;
      }
      setError(err instanceof ApiError ? err.message : '操作失敗，請稍後再試。');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const noQuestions = questionCount === 0;

  return (
    <section
      aria-labelledby="phase-heading"
      className={variant === 'card' ? 'card' : 'phase-inline'}
    >
      <h2 id="phase-heading" className={variant === 'inline' ? 'sr-only' : undefined}>
        階段控制
      </h2>
      {phase === 'NOT_STARTED' && (
        <>
          <button
            type="button"
            className="btn-primary"
            disabled={busy || noQuestions}
            onClick={() => void run('start')}
          >
            開啟搶答
          </button>
          {/* 「開啟搶答」停用的原因：依使用者要求不在畫面上顯示，只留給螢幕閱讀器（FR-004）。 */}
          {noQuestions && <p className="sr-only">請先匯入題目才能開啟搶答。</p>}
        </>
      )}
      {phase === 'IN_PROGRESS' && (
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => void run('end')}
        >
          結束搶答
        </button>
      )}
      {phase === 'ENDED' && (
        <FeedbackMessage kind="notice">搶答已結束，無法重新開啟。</FeedbackMessage>
      )}
      {error && (
        <Toast kind="error" role="alert" onClose={() => setError(null)}>
          {error}
        </Toast>
      )}
    </section>
  );
}
