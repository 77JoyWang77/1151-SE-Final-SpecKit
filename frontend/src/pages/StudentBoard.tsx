import type { ApiClient } from '../api/client';
import { useLiveState } from '../api/live-state';
import { useRestoredSession } from '../api/session-store';
import type { Identity, SessionState } from '../api/types';
import { QuestionList } from '../components/QuestionList';
import { PHASE_LABEL, SessionPending } from '../components/SessionStatus';

// 學生端（T018 空殼＋T019 恢復＋T047 階段與題號即時更新）：作答與結果檢視由 US3、US5 補上。

export function StudentBoard({ api }: { api: ApiClient }) {
  const session = useRestoredSession('STUDENT', api);

  return (
    <main>
      <h1>學生端</h1>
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
  const { state } = useLiveState(api, identity, initial);

  return (
    <>
      <dl>
        <dt>活動代碼</dt>
        <dd data-testid="session-code">{state.code}</dd>
        <dt>組別</dt>
        <dd data-testid="group-number">第 {identity.groupNumber} 組</dd>
        <dt>階段</dt>
        <dd data-testid="phase">{PHASE_LABEL[state.phase]}</dd>
      </dl>
      {state.phase === 'NOT_STARTED' && <p>等待老師開始搶答。</p>}
      {state.phase === 'ENDED' && <p>搶答已結束，僅提供結果檢視。</p>}
      <QuestionList questions={state.questions} />
    </>
  );
}
