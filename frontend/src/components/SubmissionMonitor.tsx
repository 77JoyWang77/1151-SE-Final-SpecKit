import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, Phase, QuestionInfo, ResultsResponse, SubmissionView } from '../api/types';
import { navigate } from '../router';
import { EmptyState } from './ui/EmptyState';
import { FeedbackMessage } from './ui/FeedbackMessage';

// 老師端監看（T058；FR-019、FR-020；quickstart V9）。
// 提交狀況來自頁面的同步狀態（GET /state 快照＋SSE submission 事件），不呼叫 GET /submissions；
// 篩選與排序只在畫面上進行。名次為該題所有提交依有效序號由小到大的位置。
// 結束後以 GET /results 顯示每題勝者（與學生端、匯出共用同一個伺服器計算）。
// 002 FR-020：老師端常投影給全班看，進行中作答狀況預設收起，老師點開才在自己的畫面顯示；
// 收起時內容不渲染（不是 CSS 隱藏），投影、螢幕閱讀器與複製貼上都取不到他組狀態（SC-007）。
// 切換只存在元件記憶體中，不呼叫 API、不保存，重新整理後恢復收起；結束後一律顯示。

interface Props {
  api: ApiClient;
  identity: Identity;
  phase: Phase;
  questions: QuestionInfo[];
  submissions: SubmissionView[];
}

type Order = 'asc' | 'desc';
/** 結果查詢的回應，附上是第幾次查詢（attempt），用來判斷目前顯示的是否為最新一次。 */
type ResultsState =
  | { attempt: number; kind: 'done'; data: ResultsResponse }
  | { attempt: number; kind: 'error'; message: string };

const formatAnswers = (answers: string[]) => answers.join('／');

export function SubmissionMonitor({ api, identity, phase, questions, submissions }: Props) {
  const [question, setQuestion] = useState<number | 'all'>('all');
  const [order, setOrder] = useState<Order>('asc');
  const [results, setResults] = useState<ResultsState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const hidden = phase === 'IN_PROGRESS' && !revealed;

  // 結束後才查詢結果；重試會重新查詢。卸載或階段改變後回來的回應一律忽略。
  useEffect(() => {
    if (phase !== 'ENDED') return;
    let current = true;
    // 以 Promise 包住呼叫，同步拋出的錯誤也會變成錯誤訊息，而不是讓整個頁面崩潰。
    Promise.resolve()
      .then(() => api.getResults(identity.code, identity.token))
      .then(
        (data) => {
          if (current) setResults({ attempt, kind: 'done', data });
        },
        (err: unknown) => {
          if (!current) return;
          if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
            clearIdentity();
            navigate('/', { replace: true });
            return;
          }
          const message = err instanceof ApiError ? err.message : '無法取得搶答結果。';
          setResults({ attempt, kind: 'error', message });
        },
      );
    return () => {
      current = false;
    };
  }, [api, identity.code, identity.token, phase, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // 尚未收到本次查詢的回應時顯示載入中（不在 effect 內直接設定狀態）。
  const shown = results?.attempt === attempt ? results : null;

  // 名次：同一題依有效序號由小到大（與修改後換新序號的規則一致）。
  const rankOf = new Map<SubmissionView, number>();
  for (const q of new Set(submissions.map((s) => s.question))) {
    submissions
      .filter((s) => s.question === q)
      .sort((a, b) => a.seq - b.seq)
      .forEach((s, i) => rankOf.set(s, i + 1));
  }
  const visible = submissions
    .filter((s) => question === 'all' || s.question === question)
    .sort((a, b) => (order === 'asc' ? a.seq - b.seq : b.seq - a.seq));
  const countOf = (n: number) => submissions.filter((s) => s.question === n).length;

  return (
    <section aria-labelledby="monitor-heading" className="card">
      <h2 id="monitor-heading">作答狀況</h2>

      {phase === 'IN_PROGRESS' && (
        <button
          type="button"
          aria-expanded={revealed}
          aria-controls="monitor-body"
          onClick={() => setRevealed((r) => !r)}
        >
          {revealed ? '隱藏作答狀況' : '顯示作答狀況'}
          {/* 展開狀態的箭頭（FR-023①）；純裝飾，名稱由文字提供。 */}
          <svg
            aria-hidden="true"
            focusable="false"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`ms-2 inline-block align-[-2px] transition-transform duration-200 ${revealed ? 'rotate-180' : ''}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}

      {hidden ? (
        <FeedbackMessage kind="notice">搶答進行中，作答狀況已隱藏。</FeedbackMessage>
      ) : (
        // 老師點開時由上而下展開（FR-023①）；已結束自動顯示時不加動畫。
        <div className={phase === 'IN_PROGRESS' ? 'reveal' : undefined}>
          <div id="monitor-body">
            <ul aria-label="各題作答組數" className="chip-list">
              {questions.map((q) => (
                <li key={q.number}>
                  第 {q.number} 題：{countOf(q.number)} 組
                </li>
              ))}
            </ul>

            <div className="grid gap-x-4 sm:grid-cols-2">
              <label>
                題號
                <select
                  value={question}
                  onChange={(e) =>
                    setQuestion(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                >
                  <option value="all">全部題目</option>
                  {questions.map((q) => (
                    <option key={q.number} value={q.number}>
                      第 {q.number} 題
                    </option>
                  ))}
                </select>
              </label>
              <label>
                排序
                <select value={order} onChange={(e) => setOrder(e.target.value as Order)}>
                  <option value="asc">先送出在前</option>
                  <option value="desc">後送出在前</option>
                </select>
              </label>
            </div>

            {submissions.length === 0 ? (
              <EmptyState>目前還沒有任何提交。</EmptyState>
            ) : visible.length === 0 ? (
              <EmptyState>第 {question} 題目前還沒有任何提交。</EmptyState>
            ) : (
              <div className="table-scroll max-h-[70vh] overflow-y-auto">
                <table aria-label="提交狀況">
                  <thead className="sticky top-0">
                    <tr>
                      {/* 題號、組別、名次不換行並縮到內容寬，答案欄佔其餘空間（長答案在此換行）。 */}
                      <th className="w-0 whitespace-nowrap">題號</th>
                      <th className="w-0 whitespace-nowrap">組別</th>
                      <th>答案</th>
                      <th className="w-0 whitespace-nowrap">名次</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((s) => (
                      <tr key={`${s.question}-${s.groupNumber}`}>
                        <td className="whitespace-nowrap">{s.question}</td>
                        <td className="whitespace-nowrap">第 {s.groupNumber} 組</td>
                        <td>{formatAnswers(s.answers)}</td>
                        <td className="whitespace-nowrap">{rankOf.get(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {phase === 'ENDED' && (
        <div>
          <h3>搶答結果</h3>
          {!shown && <FeedbackMessage kind="busy">載入結果中…</FeedbackMessage>}
          {shown?.kind === 'error' && (
            <div>
              <FeedbackMessage kind="error" role="alert">
                {shown.message}
              </FeedbackMessage>
              <button type="button" onClick={retry}>
                重試
              </button>
            </div>
          )}
          {shown?.kind === 'done' && (
            <ul aria-label="搶答結果" className="flex list-none flex-col gap-2 ps-0">
              {shown.data.results.map((r) => (
                <li
                  key={r.question}
                  data-result={r.winner ? 'winner' : 'none'}
                  className="rounded-ui px-3 py-2 data-[result=none]:text-ink-muted data-[result=winner]:bg-msg-success-bg data-[result=winner]:font-semibold data-[result=winner]:text-msg-success-fg"
                >
                  第 {r.question} 題：
                  {r.winner
                    ? `第 ${r.winner.groupNumber} 組（${formatAnswers(r.winner.answers)}）`
                    : '無人作答'}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
