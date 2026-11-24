import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, ResultsResponse } from '../api/types';
import { navigate } from '../router';
import { EmptyState } from './ui/EmptyState';
import { FeedbackMessage } from './ui/FeedbackMessage';

// 學生端結果畫面（T063；US5、FR-020～FR-022、FR-028、FR-029）。
// 只在階段為 ENDED 時掛載；結果由伺服器的 GET /results 提供，內容已依角色過濾：
// 每題勝者（無人作答為 null），以及自己組別各題的答案與順位。
// 結束前沒有任何順位資料可顯示，畫面也拿不到 seq；答案一律以純文字顯示。

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; data: ResultsResponse }
  | { status: 'error'; message: string };

// 欄位之間的全形空格。
const GAP = '\u3000';

/** 答案逐格以「」包起來，避免答案本身含頓號、逗號時分不清格子。 */
const quoted = (answers: string[]): string => answers.map((a) => `「${a}」`).join('');

export function StudentResults({ api, identity }: { api: ApiClient; identity: Identity }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setLoaded({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    // 卸載或重試後，較早請求的回應一律忽略。
    let current = true;
    api.getResults(identity.code, identity.token).then(
      (data) => {
        if (current) setLoaded({ status: 'ready', data });
      },
      (err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          // 與重新整理時的身分恢復一致：身分失效或活動不存在 → 清除並回 Home。
          clearIdentity();
          navigate('/', { replace: true });
          return;
        }
        setLoaded({
          status: 'error',
          message: err instanceof ApiError ? err.message : '取得結果失敗，請稍後再試。',
        });
      },
    );
    return () => {
      current = false;
    };
  }, [api, identity.code, identity.token, attempt]);

  const ready = loaded.status === 'ready' ? loaded.data : null;
  return (
    <>
      {/* 本組的答案與順位：學生最關心的資訊，獨立成一個區塊放在最上面（使用者要求）。 */}
      {ready && ready.results.length > 0 && <OwnResults data={ready} />}
      <section aria-labelledby="results-heading" className="card">
        <h2 id="results-heading">搶答結果</h2>
        {loaded.status === 'loading' && <FeedbackMessage kind="busy">載入結果中…</FeedbackMessage>}
        {loaded.status === 'error' && (
          <div>
            <FeedbackMessage kind="error" role="alert">
              {loaded.message}
            </FeedbackMessage>
            <button type="button" onClick={retry}>
              重試
            </button>
          </div>
        )}
        {ready && <ResultsBody data={ready} identity={identity} />}
      </section>
    </>
  );
}

function OwnResults({ data }: { data: ResultsResponse }) {
  const mine = data.myResults ?? [];
  return (
    <section aria-labelledby="own-results-heading" className="card">
      <h2 id="own-results-heading">本組的答案與順位</h2>
      {mine.length === 0 ? (
        <EmptyState>本組沒有作答任何題目。</EmptyState>
      ) : (
        <>
          {/* 表格式排列（使用者要求）；仍是清單，每列文字與原本相同（題號：答案（全形空白）順位：第 M 名）。 */}
          <div className="own-table-head" aria-hidden="true">
            <span>題號</span>
            <span>答案</span>
            <span>順位</span>
          </div>
          <ul aria-label="本組各題答案與順位" className="own-table">
            {mine.map((m) => (
              <li key={m.question}>
                <span className="tabular-nums">第 {m.question} 題</span>
                <span className="sr-only">：</span>
                <span className="break-words">{quoted(m.answers)}</span>
                <span className="sr-only">{GAP}</span>
                <span className="tabular-nums">
                  <span className="sr-only">順位：</span>第 {m.rank} 名
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ResultsBody({ data, identity }: { data: ResultsResponse; identity: Identity }) {
  // 點選某一題才在下方顯示完整答案（使用者要求）。
  const [picked, setPicked] = useState<number | null>(null);
  if (data.results.length === 0) return <EmptyState>沒有任何題目或結果。</EmptyState>;

  return (
    <>
      <h3>每題搶答成功</h3>
      <p className="mt-0 mb-2 text-sm text-ink-muted">點選題目查看答案</p>
      <ul aria-label="每題搶答成功" className="result-grid" data-mode="compact">
        {data.results.map((r) => {
          const own = r.winner?.groupNumber === identity.groupNumber;
          return (
            <li
              key={r.question}
              data-result={r.winner ? 'winner' : 'none'}
              data-own={r.winner && own ? 'true' : undefined}
            >
              <button
                type="button"
                className="result-tile"
                aria-pressed={picked === r.question}
                onClick={() => setPicked((p) => (p === r.question ? null : r.question))}
              >
                <span className="result-q">第 {r.question} 題</span>
                <span className="sr-only">：</span>
                {r.winner ? (
                  <>
                    <span className="result-who">
                      第 {r.winner.groupNumber} 組{own ? '（本組）' : ''}
                    </span>
                    <span className="sr-only">{GAP}</span>
                    <span className="result-answer">答案：{quoted(r.winner.answers)}</span>
                  </>
                ) : (
                  <span className="result-who result-none">無人作答</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {(() => {
        const r = data.results.find((x) => x.question === picked) ?? null;
        return (
          <div aria-live="polite" className="result-detail" data-empty={r ? undefined : ''}>
            {r && (
              <>
                <span className="result-q">第 {r.question} 題</span>
                <span className="result-who">
                  {r.winner
                    ? `第 ${r.winner.groupNumber} 組${r.winner.groupNumber === identity.groupNumber ? '（本組）' : ''}`
                    : '無人作答'}
                </span>
                {r.winner && (
                  <span className="result-detail-answer">{quoted(r.winner.answers)}</span>
                )}
              </>
            )}
          </div>
        );
      })()}
    </>
  );
}
