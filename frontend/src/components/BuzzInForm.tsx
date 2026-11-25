import { useEffect, useRef, useState } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import { clearIdentity } from '../api/session-store';
import type { Identity, MySubmission, Phase, QuestionInfo } from '../api/types';
import { navigate } from '../router';
import { FeedbackMessage } from './ui/FeedbackMessage';
import { Toast } from './ui/Toast';
import { ReceivedBadge } from './ui/ReceivedBadge';

// 學生端搶答表單（T054；US3、FR-013～FR-018、FR-024、FR-029）。
// - 單題一格、題組多格；全部填完才可一次送出整題（FR-018）。
// - 已送出的題目仍可編輯後重新送出；新的整筆答案取代舊答案（FR-015）。
// - 同組其他成員送出（ack）時，沒在編輯的畫面即時顯示最新答案。
// - 結束後鎖定。順序一律由伺服器決定；畫面不顯示、也拿不到 seq 或順位（FR-029）。
// 長度與階段的限制都由伺服器強制；這裡的檢查只是即時提示。

export const MAX_ANSWER_CHARS = 200;

/** 以 Unicode 字元（code point）計長度，與伺服器的規則一致。 */
const charCount = (s: string): number => [...s].length;

interface Draft {
  values: string[];
  /** 開始編輯當時已送出答案的快照；之後若不同，代表同組成員更新過。 */
  base: string;
}

interface Props {
  api: ApiClient;
  identity: Identity;
  phase: Phase;
  questions: QuestionInfo[];
  mySubmissions: MySubmission[];
  /** 目前的學生同步游標（`SessionState.version`），送出時記下，隨成功回應一併回報。 */
  syncVersion: number;
  /**
   * 送出成功後回報，讓畫面立即顯示已收到（不必等 ack）。`sentAt` 是送出當下的同步游標，
   * 讓上層判斷送出期間這題是否已被較新的更新（例如隊友的 ack）取代。
   */
  onAccepted: (question: number, answers: string[], sentAt: number) => void;
}

const snapshotOf = (submitted: MySubmission | undefined): string =>
  JSON.stringify(submitted ? submitted.answers : null);

export function BuzzInForm({
  api,
  identity,
  phase,
  questions,
  mySubmissions,
  syncVersion,
  onAccepted,
}: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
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

  const current =
    questions.find((q) => q.number === selected) ?? (questions.length > 0 ? questions[0] : null);
  if (!current) return null;

  const submittedOf = (n: number) => mySubmissions.find((s) => s.question === n);
  const submitted = submittedOf(current.number);
  const locked = phase === 'ENDED';
  const editable = phase === 'IN_PROGRESS';
  if (!editable && !locked) return null; // 尚未開始：沒有表單

  const pad = (answers: string[]) =>
    Array.from({ length: current.blankCount }, (_, i) => answers[i] ?? '');
  const draft = drafts[current.number];
  const shown = locked
    ? pad(submitted?.answers ?? [])
    : (draft?.values ?? pad(submitted?.answers ?? []));

  const trimmed = shown.map((v) => v.trim());
  const allFilled = trimmed.every((v) => v.length > 0);
  const tooLong = trimmed.some((v) => charCount(v) > MAX_ANSWER_CHARS);
  const canSubmit = editable && !busy && allFilled && !tooLong;
  const staleBase = draft !== undefined && draft.base !== snapshotOf(submitted);

  function edit(index: number, value: string) {
    const n = current!.number;
    setDrafts((all) => {
      const existing = all[n];
      const values = [...(existing?.values ?? pad(submitted?.answers ?? []))];
      values[index] = value;
      return { ...all, [n]: { values, base: existing?.base ?? snapshotOf(submitted) } };
    });
  }

  async function send() {
    if (!canSubmit) return;
    const question = current!.number;
    const answers = trimmed;
    const sentAt = syncVersion;
    setBusy(true);
    setError(null);
    try {
      await api.submit(identity.code, identity.token, { question, answers });
      if (!mounted.current) return;
      onAccepted(question, answers, sentAt);
      setDrafts((all) => {
        const draftNow = all[question];
        if (!draftNow) return all;
        const unchanged =
          draftNow.values.length === answers.length &&
          draftNow.values.every((v, i) => v.trim() === answers[i]);
        if (unchanged) {
          // 草稿已成為伺服器上的答案：改由已送出的答案顯示（之後 ack 或修改都以它為準）。
          const rest = { ...all };
          delete rest[question];
          return rest;
        }
        // 等待回應期間又改了內容：保留新草稿，不可吃掉；基準換成自己剛送出的版本，
        // 避免把自己的送出誤判成「同組成員剛更新」。
        return { ...all, [question]: { ...draftNow, base: JSON.stringify(answers) } };
      });
    } catch (err) {
      if (!mounted.current) return;
      // 與重新整理時的身分恢復一致：身分失效或活動不存在 → 清除並回 Home。
      // 送出時的 404 也可能是 UNKNOWN_QUESTION（題號清單過期），那只是這一題的錯誤，
      // 不能因此登出（否則學生要重新加入，其他題未送出的草稿也會遺失），改為顯示伺服器訊息。
      const identityLost =
        err instanceof ApiError &&
        (err.status === 401 || (err.status === 404 && err.code === 'NOT_FOUND'));
      if (identityLost) {
        clearIdentity();
        navigate('/', { replace: true });
        return;
      }
      setError(err instanceof ApiError ? err.message : '送出失敗，請稍後再試。');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  // 結束後不顯示作答表單（使用者要求），但元件保持掛載：最後一刻送出的回應若在結束後才回來
  // （例如伺服器以已結束拒絕），錯誤仍會以浮動訊息顯示，學生不會誤以為已送出。
  if (locked) {
    return error ? (
      <Toast kind="error" role="alert" onClose={() => setError(null)}>
        {error}
      </Toast>
    ) : null;
  }

  return (
    <section aria-labelledby="buzz-heading" className="card">
      <h2 id="buzz-heading">{locked ? '本組送出的答案' : '搶答'}</h2>
      <label>
        選擇題號
        <select
          value={current.number}
          onChange={(e) => {
            setSelected(Number(e.target.value));
            setError(null);
          }}
        >
          {questions.map((q) => (
            <option key={q.number} value={q.number}>
              第 {q.number} 題{submittedOf(q.number) ? '（已收到）' : ''}
            </option>
          ))}
        </select>
      </label>

      {submitted && <ReceivedBadge received />}
      {editable && !submitted && <ReceivedBadge received={false} />}
      {locked && !submitted && <FeedbackMessage kind="notice">本組未作答此題。</FeedbackMessage>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {shown.map((value, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2">
            <label className="col-span-2">
              第 {i + 1} 格
              <input
                type="text"
                value={value}
                disabled={!editable}
                aria-invalid={charCount(value.trim()) > MAX_ANSWER_CHARS}
                onChange={(e) => edit(i, e.target.value)}
              />
            </label>
            {editable && (
              <span className="col-span-2 text-end text-sm tabular-nums text-ink-muted">
                {charCount(value.trim())}/{MAX_ANSWER_CHARS}
              </span>
            )}
          </div>
        ))}
        {editable && (
          <>
            {tooLong && (
              <FeedbackMessage kind="notice">
                每格最多 {MAX_ANSWER_CHARS} 字，請縮短後再送出。
              </FeedbackMessage>
            )}
            {/* 「送出」停用的原因：依使用者要求不在畫面上顯示，只留給螢幕閱讀器（FR-004）。 */}
            {!allFilled && <p className="sr-only">每一格都要填寫才能送出。</p>}
            {/* 「重新送出」與「同組成員剛更新」的提醒改為滑鼠移到按鈕上（或按鈕取得焦點）才浮現（使用者要求）；
                文字仍在頁面中，並以 aria-describedby 作為按鈕的說明，螢幕閱讀器照樣讀得到。 */}
            <span className="hint-wrap">
              <button
                type="submit"
                className="btn-primary w-full sm:w-auto"
                disabled={!canSubmit}
                aria-describedby={
                  [submitted && 'resubmit-hint', staleBase && 'stale-hint']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              >
                {submitted ? '重新送出' : '送出'}
              </button>
              {(submitted || staleBase) && (
                <span role="tooltip" className="hover-tip">
                  {staleBase && (
                    <span id="stale-hint" className="block">
                      同組成員剛更新了這題的答案；送出後會覆蓋他們的版本。
                    </span>
                  )}
                  {submitted && (
                    <span id="resubmit-hint" className="block">
                      重新送出後，搶答順序以最後一次送出為準。
                    </span>
                  )}
                </span>
              )}
            </span>
          </>
        )}
      </form>
      {error && (
        <Toast kind="error" role="alert" onClose={() => setError(null)}>
          {error}
        </Toast>
      )}
    </section>
  );
}
