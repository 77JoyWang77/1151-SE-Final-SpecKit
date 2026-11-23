import type { ApiClient } from '../api/client';
import { useRestoredSession } from '../api/session-store';
import { PHASE_LABEL, SessionPending } from '../components/SessionStatus';

// 老師端（T018 空殼＋T019 恢復）：匯入、開始／結束、監看與匯出由 US1、US2、US4、US6 補上。

export function TeacherConsole({ api }: { api: ApiClient }) {
  const session = useRestoredSession('TEACHER', api);

  return (
    <main>
      <h1>老師端</h1>
      {session.status === 'ready' ? (
        <dl>
          <dt>活動代碼</dt>
          <dd data-testid="session-code">{session.state.code}</dd>
          <dt>階段</dt>
          <dd data-testid="phase">{PHASE_LABEL[session.state.phase]}</dd>
          <dt>組數</dt>
          <dd>{session.state.groupCount}</dd>
          <dt>題數</dt>
          <dd>{session.state.questions.length}</dd>
        </dl>
      ) : (
        <SessionPending session={session} />
      )}
    </main>
  );
}
