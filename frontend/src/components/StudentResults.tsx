import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, ResultsResponse } from '../api/types';
import { navigate } from '../router';
import { AnswerBlanks } from './ui/AnswerBlanks';
import { EmptyState } from './ui/EmptyState';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast, useDismissible } from './ui/Toast';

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
  // 錯誤以浮動訊息呈現，按 × 關閉；重試失敗會產生新的錯誤而再次出現（002 FR-024）。
  const [errorShown, closeError] = useDismissible(loaded.status === 'error' ? loaded : null);
  return (
    <>
      {/* 本組的答案與排名（畫面用語，使用者要求；001 的「順位」）：學生最關心的資訊，獨立成一個區塊放在最上面（使用者要求）。 */}
      {ready && ready.results.length > 0 && <OwnResults data={ready} />}
      <section aria-labelledby="results-heading" className="card">
        <h2 id="results-heading">搶答結果</h2>
        {loaded.status === 'loading' && <FeedbackMessage kind="busy">載入結果中…</FeedbackMessage>}
        {loaded.status === 'error' && (
          <div>
            {errorShown && (
              <Toast kind="error" role="alert" onClose={closeError}>
                {loaded.message}
              </Toast>
            )}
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
      <h2 id="own-results-heading">本組的答案與排名</h2>
      {mine.length === 0 ? (
        <EmptyState>本組沒有作答任何題目。</EmptyState>
      ) : (
        <>
          {/* 表格式排列（使用者要求）；仍是清單，每列文字與原本相同（題號：答案（全形空白）順位：第 M 名）。 */}
          <div className="own-table-head" aria-hidden="true">
            <span>題號</span>
            <span>答案</span>
            <span>排名</span>
          </div>
          <ul aria-label="本組各題答案與順位" className="own-table">
            {mine.map((m) => (
              <li key={m.question}>
                <span className="tabular-nums">第 {m.question} 題</span>
                <span className="sr-only">：</span>
                <span className="break-words">
                  <AnswerBlanks answers={m.answers} text={quoted(m.answers)} />
                </span>
                <span className="sr-only">{GAP}</span>
                <span className="tabular-nums">
                  {/* 畫面上只顯示數字（使用者要求）；「順位：第 … 名」留給螢幕閱讀器，文字內容不變。 */}
                  <span className="sr-only">順位：第 </span>
                  {m.rank}
                  <span className="sr-only"> 名</span>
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
  const current = data.results.find((r) => r.question === picked) ?? data.results[0] ?? null;
  if (data.results.length === 0) return <EmptyState>沒有任何題目或結果。</EmptyState>;

  return (
    <>
      {/* 以下拉選單選題查看（使用者要求）；選項已寫出搶到的組別。本組以底色（data-own）加上「（本組）」文字標示。 */}
      <div className="result-picker">
        <label>
          選擇題目查看結果
          <select
            value={current?.question ?? ''}
            onChange={(e) => setPicked(Number(e.target.value))}
          >
            {data.results.map((r) => (
              <option key={r.question} value={r.question}>
                第 {r.question} 題（
                {r.winner ? `第 ${r.winner.groupNumber} 組` : '無人作答'}）
              </option>
            ))}
          </select>
        </label>
        {current && (
          <div
            aria-live="polite"
            className="result-detail"
            data-result={current.winner ? 'winner' : 'none'}
            data-own={current.winner?.groupNumber === identity.groupNumber ? 'true' : undefined}
          >
            <span className="result-who">
              {current.winner ? `第 ${current.winner.groupNumber} 組搶答成功` : '無人作答'}
              {/* 本組不只用顏色區分（FR-002、FR-013，自我審查）：加上文字。 */}
              {current.winner?.groupNumber === identity.groupNumber && '（本組）'}
            </span>
            {current.winner && (
              <span className="result-detail-answer">
                <AnswerBlanks answers={current.winner.answers} text={quoted(current.winner.answers)} />
              </span>
            )}
          </div>
        )}
      </div>
      {/* 逐題清單：文字不變，只留給螢幕閱讀器。 */}
      <ul aria-label="每題搶答成功" className="sr-only">
        {data.results.map((r) =>
          r.winner ? (
            <li
              key={r.question}
              data-result="winner"
              data-own={r.winner.groupNumber === identity.groupNumber ? 'true' : undefined}
            >
              第 {r.question} 題：第 {r.winner.groupNumber} 組
              {r.winner.groupNumber === identity.groupNumber ? '（本組）' : ''}
              {GAP}答案：{quoted(r.winner.answers)}
            </li>
          ) : (
            <li key={r.question} data-result="none">
              第 {r.question} 題：無人作答
            </li>
          ),
        )}
      </ul>
    </>
  );
}
