import type { ApiClient } from '../api/client';
import { useLiveState } from '../api/live-state';
import { useRestoredSession } from '../api/session-store';
import type { Identity, SessionState } from '../api/types';
import { BuzzInForm } from '../components/BuzzInForm';
import { QuestionList } from '../components/QuestionList';
import { StudentResults } from '../components/StudentResults';
import { SessionPending } from '../components/SessionStatus';
import { FeedbackMessage } from '../components/ui/FeedbackMessage';
import { PhaseBadge } from '../components/ui/PhaseBadge';

// 學生端（T018 空殼＋T019 恢復＋T047 階段與題號即時更新）：作答與結果檢視由 US3、US5 補上。

export function StudentBoard({ api }: { api: ApiClient }) {
  const session = useRestoredSession('STUDENT', api);

  return (
    <main>
      <h1 className="sr-only">學生端</h1>
      {session.status === 'ready' ? (
        <LiveBoard api={api} identity={session.identity} initial={session.state} />
      ) : (
        <SessionPending session={session} />
      )}
    </main>
  );
}

function LiveBoard({
  api,
  identity,
  initial,
}: {
  api: ApiClient;
  identity: Identity;
  initial: SessionState;
}) {
  // 階段與題號清單由同步事件即時更新，不需重新整理（V5、V16）。
  const { state, update } = useLiveState(api, identity, initial);

  // 送出成功後立即顯示已收到：以「目前最新的狀態」補上自己組別的答案。送出期間版本號可能已因
  // 其他事件（例如隊友的 ack）往前，若用送出當下的狀態會被防倒退機制丟棄。之後的 ack 或快照照常取代。
  // 進行中只顯示自己組別的狀態（FR-021、FR-029）：已送出幾題，不含任何他組資訊。
  const questionNumbers = new Set(state.questions.map((q) => q.number));
  const submittedCount = (state.mySubmissions ?? []).filter((s) =>
    questionNumbers.has(s.question),
  ).length;

  function handleAccepted(question: number, answers: string[], sentAt: number) {
    update((current) => {
      const mine = current.mySubmissions ?? [];
      // 送出後這題又從伺服器得到更新（隊友較新的 ack、自己的 ack 或新快照）：以目前狀態為準，
      // 否則較晚抵達的 REST 回應會把畫面改回舊答案，與伺服器只保留的最新提交不一致。
      // 以版本判斷而非答案內容：隊友恰好改回原答案時內容相同，但仍是較新的提交。
      // 若該更新其實早於本次提交，本次提交的 ack 隨後仍會抵達並更正畫面。
      if ((current.myAnswerVersions?.[question] ?? -Infinity) > sentAt) return current;
      return {
        ...current,
        mySubmissions: [...mine.filter((s) => s.question !== question), { question, answers }].sort(
          (a, b) => a.question - b.question,
        ),
      };
    });
  }

  return (
    <>
      {/* 與老師端相同的活動資訊版面（風格一致），學生端字級較小。 */}
      <dl className="session-info card grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-sm text-ink-muted">活動代碼</dt>
          <dd data-testid="session-code" className="font-mono text-xl font-bold tracking-widest">
            {state.code}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-ink-muted">組別</dt>
          <dd data-testid="group-number" className="text-xl font-bold">
            第 {identity.groupNumber} 組
          </dd>
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <dt className="text-sm text-ink-muted">階段</dt>
          <dd data-testid="phase" className="mt-1">
            <PhaseBadge phase={state.phase} />
          </dd>
        </div>
      </dl>
      {state.phase === 'NOT_STARTED' && (
        <FeedbackMessage kind="notice">等待老師開始搶答。</FeedbackMessage>
      )}
      {/* 已結束：階段標示已說明，這段文字只留給螢幕閱讀器（使用者要求不在畫面上重複）。 */}
      {state.phase === 'ENDED' && <p className="sr-only">搶答已結束，僅提供結果檢視。</p>}
      {/* 等待時列出題號與格數（001 V16）；開始後下拉選單已列出題號，只在畫面上隱藏以免重複，
          清單仍在 DOM，螢幕閱讀器與 001 的重連檢查不受影響（research U-D12）。 */}
      <div data-question-list className={state.phase === 'NOT_STARTED' ? undefined : 'sr-only'}>
        <QuestionList questions={state.questions} />
      </div>
      {state.phase === 'IN_PROGRESS' && (
        <p
          data-testid="own-status"
          className="my-3 text-sm font-semibold text-ink-muted tabular-nums"
        >
          本組已送出 {submittedCount} / {state.questions.length} 題
        </p>
      )}
      {/* 結束後不再顯示作答表單：本組的答案與順位改由下方結果區塊呈現（使用者要求）。 */}
      {state.phase !== 'ENDED' && (
        <BuzzInForm
          api={api}
          identity={identity}
          phase={state.phase}
          questions={state.questions}
          mySubmissions={state.mySubmissions ?? []}
          syncVersion={state.version}
          onAccepted={handleAccepted}
        />
      )}
      {state.phase === 'ENDED' && <StudentResults api={api} identity={identity} />}
    </>
  );
}
