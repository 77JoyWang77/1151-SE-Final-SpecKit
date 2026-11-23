import { useState } from 'react';
import type { ApiClient } from '../api/client';
import { useRestoredSession } from '../api/session-store';
import type { QuestionInfo } from '../api/types';
import { PHASE_LABEL, SessionPending } from '../components/SessionStatus';
import { QuestionImport } from '../components/QuestionImport';
import { ResultsExport } from '../components/ResultsExport';

// 老師端（T018 空殼＋T019 恢復＋T038 匯入＋T069／T083 匯出）：開始／結束與監看由 US2、US4 補上。

export function TeacherConsole({ api }: { api: ApiClient }) {
  const session = useRestoredSession('TEACHER', api);
  // 匯入成功後的新清單；尚未匯入過則沿用恢復時伺服器快照的清單。
  const [imported, setImported] = useState<QuestionInfo[] | null>(null);

  if (session.status !== 'ready') {
    return (
      <main>
        <h1>老師端</h1>
        <SessionPending session={session} />
      </main>
    );
  }

  const questions = imported ?? session.state.questions;

  return (
    <main>
      <h1>老師端</h1>
      <dl>
        <dt>活動代碼</dt>
        <dd data-testid="session-code">{session.state.code}</dd>
        <dt>階段</dt>
        <dd data-testid="phase">{PHASE_LABEL[session.state.phase]}</dd>
        <dt>組數</dt>
        <dd>{session.state.groupCount}</dd>
        <dt>題數</dt>
        <dd data-testid="question-count">{questions.length}</dd>
      </dl>
      <QuestionImport
        api={api}
        identity={session.identity}
        phase={session.state.phase}
        questions={questions}
        onImported={setImported}
      />
      <ResultsExport api={api} identity={session.identity} phase={session.state.phase} />
    </main>
  );
}
