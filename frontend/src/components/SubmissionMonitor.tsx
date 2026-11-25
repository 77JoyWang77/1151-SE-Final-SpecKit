import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, Phase, QuestionInfo, ResultsResponse, SubmissionView } from '../api/types';
import { navigate } from '../router';
import { showAxisLabel, tipSide, useAxisStep, useChartFocus } from './chart-axis';
import { AnswerBlanks } from './ui/AnswerBlanks';
import { EmptyState } from './ui/EmptyState';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast, useDismissible } from './ui/Toast';

// 老師端監看（T058；FR-019、FR-020；quickstart V9）。
// 提交狀況來自頁面的同步狀態（GET /state 快照＋SSE submission 事件），不呼叫 GET /submissions；
// 篩選與排序只在畫面上進行。順位為該題所有提交依有效序號由小到大的位置。
// 結束後以 GET /results 顯示每題勝者（與學生端、匯出共用同一個伺服器計算）。
// 002 FR-020：老師端常投影給全班看，進行中作答狀況預設收起，老師點開才在自己的畫面顯示；
// 收起時內容不渲染（不是 CSS 隱藏），投影、螢幕閱讀器與複製貼上都取不到他組狀態（SC-007）。
// 切換只存在元件記憶體中，不呼叫 API、不保存，重新整理後恢復收起；結束後一律顯示。

interface Props {
  api: ApiClient;
  identity: Identity;
  phase: Phase;
  questions: QuestionInfo[];
  /** 組數，作為作答組數圖的上限；未提供時以最多作答組數為上限。 */
  groupCount?: number;
  submissions: SubmissionView[];
}

type Order = 'asc' | 'desc';
/** 結果查詢的回應，附上是第幾次查詢（attempt），用來判斷目前顯示的是否為最新一次。 */
type ResultsState =
  | { attempt: number; kind: 'done'; data: ResultsResponse }
  | { attempt: number; kind: 'error'; message: string };

const formatAnswers = (answers: string[]) => answers.join('／');

export function SubmissionMonitor({
  api,
  identity,
  phase,
  questions,
  groupCount,
  submissions,
}: Props) {
  const [question, setQuestion] = useState<number | 'all'>('all');
  const [order, setOrder] = useState<Order>('asc');
  const [results, setResults] = useState<ResultsState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [revealed, setRevealed] = useState(false);
  // 搶答結果：以下拉選單選題查看（使用者要求）；未選時顯示第一題。
  const [picked, setPicked] = useState<number | null>(null);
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

  // 順位：同一題依有效序號由小到大（與修改後換新序號的規則一致）。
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
  // 取得結果失敗的訊息以浮動訊息呈現，按 × 關閉（002 FR-024）。
  const [errorShown, closeError] = useDismissible(shown?.kind === 'error' ? shown : null);
  // 作答組數圖的上限：組數；未提供時用最多的作答組數（至少 1，避免除以 0）。
  const chartMax = Math.max(groupCount ?? 0, ...questions.map((q) => countOf(q.number)), 1);
  // 軸標籤間隔依圖表寬度與題數決定，放得下就每題都標（使用者要求）。
  const questionKeys = useChartFocus(questions.length);
  const [questionAxisRef, questionStep, questionChartWidth] = useAxisStep(
    questions.length,
    Math.max(0, ...questions.map((q) => q.number)),
  );

  // 老師點開時由上而下展開（FR-023①）；已結束自動顯示時不加動畫。
  const reveal = phase === 'IN_PROGRESS' ? 'reveal' : undefined;
  return (
    <>
      {/* 已結束：搶答結果獨立成一個區塊，放在最前面（使用者要求）。 */}
      {phase === 'ENDED' && (
        <section aria-labelledby="teacher-results-heading" className="card">
          <h2 id="teacher-results-heading">各組成績</h2>
          {!shown && <FeedbackMessage kind="busy">載入結果中…</FeedbackMessage>}
          {shown?.kind === 'error' && (
            <div>
              {errorShown && (
                <Toast kind="error" role="alert" onClose={closeError}>
                  {shown.message}
                </Toast>
              )}
              <button type="button" onClick={retry}>
                重試
              </button>
            </div>
          )}
          {shown?.kind === 'done' && (
            <>
              <WinsByGroup results={shown.data.results} groupCount={groupCount} />
              {/* 逐題清單：文字不變，只留給螢幕閱讀器（畫面上以選單選題查看）。 */}
              <ul aria-label="搶答結果" className="sr-only">
                {shown.data.results.map((r) => (
                  <li key={r.question} data-result={r.winner ? 'winner' : 'none'}>
                    第 {r.question} 題：
                    {r.winner
                      ? `第 ${r.winner.groupNumber} 組（${formatAnswers(r.winner.answers)}）`
                      : '無人作答'}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section aria-labelledby="monitor-heading" className="card">
        <h2 id="monitor-heading">作答狀況</h2>
        {phase === 'IN_PROGRESS' && (
          <button
            type="button"
            aria-expanded={revealed}
            aria-controls="monitor-body monitor-detail"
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

        {/* 收起時只有「顯示作答狀況」按鈕（使用者要求移除說明文字；按鈕的 aria-expanded 已表示狀態）。 */}

        {!hidden && (
          <div className={reveal}>
            <div id="monitor-body">
              {/* 各題作答組數：直條圖（每題一根，高度＝作答組數／組數）。文字仍在每個項目中（畫面上隱藏），
                    供螢幕閱讀器與既有測試使用；精確數字在滑鼠提示與下方的提交表格。 */}
              <div className="mt-3 flex items-baseline justify-between text-sm text-ink-muted">
                <span>各題作答組數</span>
                <span className="tabular-nums">最多 {chartMax} 組</span>
              </div>
              <ul
                ref={questionAxisRef}
                aria-label="各題作答組數"
                className="answer-chart"
                onKeyDown={questionKeys.onKeyDown}
              >
                {questions.map((q, i) => {
                  const count = countOf(q.number);
                  const label = showAxisLabel(i + 1, questions.length, questionStep);
                  return (
                    <li
                      key={q.number}
                      tabIndex={questionKeys.tabIndexOf(i)}
                      data-side={tipSide(i, questions.length, questionChartWidth)}
                      data-tip={`第 ${q.number} 題：${count} 組`}
                      data-axis={label ? String(q.number) : undefined}
                      style={{ '--bar': `${(count / chartMax) * 100}%` } as CSSProperties}
                    >
                      <span className="bar" aria-hidden="true" />
                      <span className="sr-only">
                        第 {q.number} 題：{count} 組
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
        {/* 已結束：逐題查看結果放在各題作答組數下方（同屬「每一題」的資訊，使用者要求）。 */}
        {phase === 'ENDED' && shown?.kind === 'done' && (
          <ResultPicker
            results={shown.data.results}
            picked={picked ?? shown.data.results[0]?.question ?? null}
            onPick={setPicked}
          />
        )}
      </section>

      {/* 搶答結果（篩選、排序、提交表格；答案欄只在畫面上隱藏，改由「選擇題目查看結果」查看）獨立成一個區塊；進行中同樣預設收起（FR-020），收起時不渲染。 */}
      {!hidden && (
        <section aria-labelledby="monitor-detail-heading" className="card">
          <h2 id="monitor-detail-heading">搶答結果</h2>
          <div className={reveal}>
            <div id="monitor-detail">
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
                <div className="table-scroll mb-2 max-h-[70vh] overflow-y-auto border-b border-line-subtle">
                  <table aria-label="提交狀況">
                    <thead className="sticky top-0">
                      <tr>
                        {/* 題號、組別、順位不換行並縮到內容寬，答案欄佔其餘空間（長答案在此換行）。 */}
                        <th className="w-0 whitespace-nowrap">題號</th>
                        {/* 答案欄：表格只在老師展開或結束後渲染，展開即可看各組答案（001 FR-019）。 */}
                        <th className="w-0 whitespace-nowrap">組別</th>
                        <th>答案</th>
                        <th className="w-0 whitespace-nowrap">排名</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((s) => (
                        <tr key={`${s.question}-${s.groupNumber}`}>
                          <td className="whitespace-nowrap tabular-nums">{s.question}</td>
                          <td className="whitespace-nowrap tabular-nums">第 {s.groupNumber} 組</td>
                          <td>
                            <AnswerBlanks answers={s.answers} text={formatAnswers(s.answers)} />
                          </td>
                          <td className="whitespace-nowrap tabular-nums">{rankOf.get(s)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

/**
 * 各組搶答成功題數（結束後）：與「各題作答組數」相同的直條圖，每組一根（0 題的組也列出）。
 * 單一資料系列用主色；精確數字在滑鼠提示，文字（「第 N 組：M 題」）只留給螢幕閱讀器。
 */
function WinsByGroup({
  results,
  groupCount,
}: {
  results: ResultsResponse['results'];
  groupCount?: number;
}) {
  const wins = new Map<number, number>();
  for (const r of results) {
    if (r.winner) wins.set(r.winner.groupNumber, (wins.get(r.winner.groupNumber) ?? 0) + 1);
  }
  const groups = Math.max(groupCount ?? 0, ...wins.keys(), 0);
  // 軸標籤間隔依圖表寬度與組數決定，放得下就每組都標（使用者要求）。
  const [groupAxisRef, groupStep, groupChartWidth] = useAxisStep(groups);
  const groupKeys = useChartFocus(groups);
  if (groups === 0) return null;
  const unanswered = results.filter((r) => !r.winner).length;
  const max = Math.max(...wins.values(), 1);
  const numbers = Array.from({ length: groups }, (_, i) => i + 1);
  return (
    <div className="my-3">
      <div className="flex items-baseline justify-between text-sm text-ink-muted">
        <span>各組搶答成功題數</span>
        <span className="tabular-nums">無人作答 {unanswered} 題</span>
      </div>
      <ul
        ref={groupAxisRef}
        aria-label="各組搶答成功題數"
        className="answer-chart"
        onKeyDown={groupKeys.onKeyDown}
      >
        {numbers.map((group, i) => {
          const count = wins.get(group) ?? 0;
          const label = showAxisLabel(i + 1, numbers.length, groupStep);
          return (
            <li
              key={group}
              tabIndex={groupKeys.tabIndexOf(i)}
              data-side={tipSide(i, numbers.length, groupChartWidth)}
              data-tip={`第 ${group} 組：${count} 題`}
              data-axis={label ? String(group) : undefined}
              style={{ '--bar': `${(count / max) * 100}%` } as CSSProperties}
            >
              <span className="bar" aria-hidden="true" />
              <span className="sr-only">
                第 {group} 組：{count} 題
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 選題查看：下拉選單（選項已寫出搶到的組別）＋所選題目的組別與完整答案。 */
function ResultPicker({
  results,
  picked,
  onPick,
}: {
  results: ResultsResponse['results'];
  picked: number | null;
  onPick: (question: number) => void;
}) {
  const result = results.find((r) => r.question === picked) ?? null;
  return (
    <div className="result-picker">
      <label>
        選擇題目查看結果
        <select value={picked ?? ''} onChange={(e) => onPick(Number(e.target.value))}>
          {results.map((r) => (
            <option key={r.question} value={r.question}>
              第 {r.question} 題（{r.winner ? `第 ${r.winner.groupNumber} 組` : '無人作答'}）
            </option>
          ))}
        </select>
      </label>
      {result && (
        <div
          aria-live="polite"
          className="result-detail"
          data-result={result.winner ? 'winner' : 'none'}
        >
          <span className="result-who">
            {result.winner ? `第 ${result.winner.groupNumber} 組搶答成功` : '無人作答'}
          </span>
          {result.winner && (
            <span className="result-detail-answer">
              <AnswerBlanks
                answers={result.winner.answers}
                text={formatAnswers(result.winner.answers)}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
