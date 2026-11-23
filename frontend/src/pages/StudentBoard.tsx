import type { ApiClient } from '../api/client';
import { useRestoredSession } from '../api/session-store';
import { PHASE_LABEL, SessionPending } from '../components/SessionStatus';

// 學生端（T018 空殼＋T019 恢復）：作答與結果檢視由 US3、US5 補上。

export function StudentBoard({ api }: { api: ApiClient }) {
  const session = useRestoredSession('STUDENT', api);

  return (
    <main>
      <h1>學生端</h1>
      {session.status === 'ready' ? (
        <>
          <dl>
            <dt>活動代碼</dt>
            <dd data-testid="session-code">{session.state.code}</dd>
            <dt>組別</dt>
            <dd data-testid="group-number">第 {session.identity.groupNumber} 組</dd>
            <dt>階段</dt>
            <dd data-testid="phase">{PHASE_LABEL[session.state.phase]}</dd>
          </dl>
          {session.state.phase === 'NOT_STARTED' && <p>等待老師開始搶答。</p>}
          {session.state.phase === 'ENDED' && <p>搶答已結束，僅提供結果檢視。</p>}
        </>
      ) : (
        <SessionPending session={session} />
      )}
    </main>
  );
}
