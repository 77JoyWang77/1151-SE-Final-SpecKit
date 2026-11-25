import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { ExportResponse, Identity, Phase } from '../api/types';
import { navigate } from '../router';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast, useDismissible } from './ui/Toast';

// 老師端匯出結果（T069：匯出至 Guided Notes；T083：下載 CSV）。FR-005～FR-007、FR-026。
// 兩者都只在 ENDED 可用；按鈕停用只是即時提示，階段與權限一律由伺服器判定。
// CSV 以 fetch 帶 Authorization 標頭取得 Blob 後下載，token 絕不放進網址。

interface Props {
  api: ApiClient;
  identity: Identity;
  phase: Phase;
}

type ExportState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'done'; result: ExportResponse }
  | { kind: 'error'; message: string };

const questionList = (numbers: number[]) => numbers.join('、');

/** 身分失效或活動不存在：與重新整理時的身分恢復一致，清除身分並回 Home。 */
function isIdentityLost(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 404);
}

export function ResultsExport({ api, identity, phase }: Props) {
  const [exportState, setExportState] = useState<ExportState>({ kind: 'idle' });
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  // 浮動訊息被關閉（按 × 或自動消失）後，到下一次匯出前不再顯示。
  // 進度與結果的關閉狀態分開（PR #70 審查）：關掉「匯出中…」不影響之後的完成或錯誤訊息。
  const [busyHidden, setBusyHidden] = useState(false);
  const hideBusy = useCallback(() => setBusyHidden(true), []);

  // 卸載後回來的回應一律忽略。
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // 每次匯出的結果（完成或錯誤）是新的物件：關閉這一次的訊息，不影響下一次。
  const [resultShown, closeResult] = useDismissible(
    exportState.kind === 'done' || exportState.kind === 'error' ? exportState : null,
  );
  const ended = phase === 'ENDED';
  const exporting = exportState.kind === 'busy';

  function handleIdentityLost(): void {
    clearIdentity();
    navigate('/', { replace: true });
  }

  async function runExport(): Promise<void> {
    if (!ended || exporting) return;
    setBusyHidden(false);
    setExportState({ kind: 'busy' });
    try {
      const result = await api.exportToSheet(identity.code, identity.token);
      if (mounted.current) setExportState({ kind: 'done', result });
    } catch (err) {
      if (!mounted.current) return;
      if (isIdentityLost(err)) return handleIdentityLost();
      const message = err instanceof ApiError ? err.message : '匯出失敗，請稍後重試。';
      setExportState({ kind: 'error', message });
    }
  }

  async function downloadCsv(): Promise<void> {
    if (!ended || csvBusy) return;
    setCsvBusy(true);
    setCsvError(null);
    try {
      const blob = await api.downloadCsv(identity.code, identity.token);
      if (!mounted.current) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `buzz-in-${identity.code}-results.csv`;
      // 部分瀏覽器（例如 Firefox）只會對已加入頁面的連結觸發下載；點擊後才移除。
      document.body.appendChild(a);
      a.click();
      a.remove();
      // 下載是非同步開始的：立刻釋放檔案網址可能讓瀏覽器還沒讀取就失效，因此延後釋放。
      setTimeout(() => URL.revokeObjectURL(url), 100);
    } catch (err) {
      if (!mounted.current) return;
      if (isIdentityLost(err)) return handleIdentityLost();
      setCsvError(err instanceof ApiError ? err.message : '下載 CSV 失敗，請稍後重試。');
    } finally {
      if (mounted.current) setCsvBusy(false);
    }
  }

  const result = exportState.kind === 'done' ? exportState.result : null;
  const notFound = result?.skipped.filter((s) => s.reason === 'CELL_NOT_FOUND') ?? [];
  const noSubmission = result?.skipped.filter((s) => s.reason === 'NO_SUBMISSION') ?? [];

  return (
    <section aria-labelledby="export-heading" className="card">
      <h2 id="export-heading">匯出結果</h2>
      {!ended && <FeedbackMessage kind="notice">搶答結束後才能匯出結果。</FeedbackMessage>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          onClick={runExport}
          disabled={!ended || exporting}
        >
          匯出至 Guided Notes
        </button>
        <button type="button" onClick={downloadCsv} disabled={!ended || csvBusy}>
          下載 CSV
        </button>
      </div>

      {/* 進行中與完成訊息以浮動訊息呈現，可按 × 關閉（002 FR-024）；未寫入的題目仍留在原處說明。 */}
      {exporting && !busyHidden && (
        <Toast kind="busy" onClose={hideBusy}>
          匯出中…
        </Toast>
      )}
      {result && (
        <div>
          {resultShown && (
            <Toast kind="success" role="status" autoHide onClose={closeResult}>
              已寫入 {result.written.length} 題。
            </Toast>
          )}
          {notFound.length > 0 && (
            <FeedbackMessage kind="notice">
              第 {questionList(notFound.map((s) => s.question))}{' '}
              題在文件中找不到對應的填空格，未寫入，請確認文件版面。
            </FeedbackMessage>
          )}
          {noSubmission.length > 0 && (
            <FeedbackMessage kind="notice">
              第 {questionList(noSubmission.map((s) => s.question))} 題無人作答，保持原狀。
            </FeedbackMessage>
          )}
        </div>
      )}
      {exportState.kind === 'error' && (
        <div>
          {resultShown && (
            <Toast kind="error" role="alert" onClose={closeResult}>
              {exportState.message}
            </Toast>
          )}
          <button type="button" onClick={runExport}>
            重試
          </button>
        </div>
      )}
      {csvError && (
        <Toast kind="error" role="alert" onClose={() => setCsvError(null)}>
          {csvError}
        </Toast>
      )}
    </section>
  );
}
