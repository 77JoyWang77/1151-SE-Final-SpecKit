import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, Phase, QuestionInfo } from '../api/types';
import { navigate } from '../router';
import { EmptyState } from './ui/EmptyState';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast } from './ui/Toast';

// 老師端匯入 Guided Notes（T038；US1、FR-003、FR-004、FR-012）。
// 只顯示題號與各題填空數量，不顯示題目敘述。是否允許匯入、連結是否有效都由伺服器判定；
// 畫面上的停用與空白檢查只是即時提示。

interface Props {
  api: ApiClient;
  identity: Identity;
  phase: Phase;
  questions: QuestionInfo[];
  /** 匯入成功後回報新的題號清單（取代舊清單）。 */
  onImported: (questions: QuestionInfo[]) => void;
}

type Feedback = { kind: 'error' | 'success'; text: string } | null;

export function QuestionImport({ api, identity, phase, questions, onImported }: Props) {
  const [sheetUrl, setSheetUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  // 「匯入中」浮動訊息被按 × 關掉後，這次匯入結束前不再顯示（002 FR-024）。
  const [busyHidden, setBusyHidden] = useState(false);
  const closeSuccess = useCallback(() => setFeedback(null), []);

  // 卸載後回來的回應一律忽略。
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const canImport = phase === 'NOT_STARTED';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !canImport) return;
    const url = sheetUrl.trim();
    if (url === '') {
      setFeedback({ kind: 'error', text: '請貼上 Guided Notes 的連結。' });
      return;
    }

    setBusy(true);
    setBusyHidden(false);
    setFeedback(null);
    try {
      const res = await api.importQuestions(identity.code, identity.token, url);
      if (!mounted.current) return;
      onImported(res.questions);
      setFeedback({ kind: 'success', text: `已匯入 ${res.questions.length} 題。` });
    } catch (err) {
      if (!mounted.current) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        // 與重新整理時的身分恢復一致：身分失效或活動不存在 → 清除並回 Home。
        clearIdentity();
        navigate('/', { replace: true });
        return;
      }
      const text = err instanceof ApiError ? err.message : '匯入失敗，請稍後再試。';
      setFeedback({ kind: 'error', text });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section aria-labelledby="import-heading" className="card">
      <h2 id="import-heading">匯入題目</h2>
      <form onSubmit={handleSubmit} className="inline-form">
        <label className="min-w-0 flex-1">
          Guided Notes 連結
          <input
            type="url"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/…"
            disabled={!canImport}
          />
        </label>
        <button type="submit" disabled={busy || !canImport} className="btn-primary">
          匯入
        </button>
      </form>
      {!canImport && (
        <FeedbackMessage kind="notice">只有尚未開始的活動可以匯入題目。</FeedbackMessage>
      )}
      {busy && !busyHidden && (
        <Toast kind="busy" onClose={() => setBusyHidden(true)}>
          匯入中…
        </Toast>
      )}
      {feedback?.kind === 'error' && (
        <Toast kind="error" role="alert" onClose={closeSuccess}>
          {feedback.text}
        </Toast>
      )}
      {feedback?.kind === 'success' && (
        <Toast kind="success" role="status" autoHide onClose={closeSuccess}>
          {feedback.text}
        </Toast>
      )}

      {questions.length === 0 ? (
        <EmptyState>尚未匯入題目。</EmptyState>
      ) : (
        <ul aria-label="題號清單" className="chip-list">
          {questions.map((q) => (
            <li key={q.number}>
              第 {q.number} 題：{q.blankCount} 格
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
