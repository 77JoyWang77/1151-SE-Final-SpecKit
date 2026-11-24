import { useEffect, useRef, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { ExportResponse, Identity, Phase } from '../api/types';
import { navigate } from '../router';
import { FeedbackMessage } from './ui/FeedbackMessage';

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

  // 卸載後回來的回應一律忽略。
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const ended = phase === 'ENDED';
  const exporting = exportState.kind === 'busy';

  function handleIdentityLost(): void {
    clearIdentity();
    navigate('/', { replace: true });
  }

  async function runExport(): Promise<void> {
    if (!ended || exporting) return;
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

      {exporting && <FeedbackMessage kind="busy">匯出中…</FeedbackMessage>}
      {result && (
        <div>
          <FeedbackMessage kind="success" role="status">
            已寫入 {result.written.length} 題。
          </FeedbackMessage>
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
          <FeedbackMessage kind="error" role="alert">
            {exportState.message}
          </FeedbackMessage>
          <button type="button" onClick={runExport}>
            重試
          </button>
        </div>
      )}
      {csvError && (
        <FeedbackMessage kind="error" role="alert">
          {csvError}
        </FeedbackMessage>
      )}
    </section>
  );
}
