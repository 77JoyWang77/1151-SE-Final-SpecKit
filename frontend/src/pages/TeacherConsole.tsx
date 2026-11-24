import { useState } from 'react';
import type { ApiClient } from '../api/client';
import { useLiveState } from '../api/live-state';
import { useRestoredSession } from '../api/session-store';
import type { Identity, QuestionInfo, SessionState } from '../api/types';
import { PhaseControl } from '../components/PhaseControl';
import { PHASE_LABEL, SessionPending } from '../components/SessionStatus';
import { QuestionImport } from '../components/QuestionImport';
import { ResultsExport } from '../components/ResultsExport';
import { SubmissionMonitor } from '../components/SubmissionMonitor';
import { currentStep } from './current-step';

// 老師端（T018 空殼＋T019 恢復＋T038 匯入＋T046 階段控制＋T058 監看＋T069／T083 匯出）。

export function TeacherConsole({ api }: { api: ApiClient }) {
  const session = useRestoredSession('TEACHER', api);

  if (session.status !== 'ready') {
    return (
      <main>
        <h1>老師端</h1>
        <SessionPending session={session} />
      </main>
    );
  }
  return <LiveConsole api={api} identity={session.identity} initial={session.state} />;
}

function LiveConsole({
  api,
  identity,
  initial,
}: {
  api: ApiClient;
  identity: Identity;
  initial: SessionState;
}) {
  // 階段與題號清單由同步事件即時更新（FR-011）；操作的回應也立即採用。
  const { state, adopt } = useLiveState(api, identity, initial);
  // 匯入回應的清單，只在同步事件尚未帶來更新的版本時優先顯示。
  const [imported, setImported] = useState<{ questions: QuestionInfo[]; atVersion: number } | null>(
    null,
  );

  const questions =
    imported && state.version <= imported.atVersion ? imported.questions : state.questions;
  // 002 FR-009：依流程排列，並以 data-step 標出目前該做的步驟（只影響外觀，不停用任何控制項）。
  const step = currentStep(state.phase, questions.length);

  return (
    <main>
      <h1>老師端</h1>
      <dl>
        <dt>活動代碼</dt>
        <dd data-testid="session-code">{state.code}</dd>
        <dt>階段</dt>
        <dd data-testid="phase">{PHASE_LABEL[state.phase]}</dd>
        <dt>組數</dt>
        <dd>{state.groupCount}</dd>
        <dt>題數</dt>
        <dd data-testid="question-count">{questions.length}</dd>
      </dl>
      <div data-step={step.import}>
        <QuestionImport
          api={api}
          identity={identity}
          phase={state.phase}
          questions={questions}
          onImported={(list) => setImported({ questions: list, atVersion: state.version })}
        />
      </div>
      <div data-step={step.phase}>
        <PhaseControl
          api={api}
          identity={identity}
          phase={state.phase}
          questionCount={questions.length}
          onChanged={adopt}
        />
      </div>
      {/* 提交狀況來自同步狀態（快照＋submission 事件），不呼叫 GET /submissions（T058）。 */}
      <div data-step={step.monitor}>
        <SubmissionMonitor
          api={api}
          identity={identity}
          phase={state.phase}
          questions={questions}
          submissions={state.submissions ?? []}
        />
      </div>
      <div data-step={step.export}>
        <ResultsExport api={api} identity={identity} phase={state.phase} />
      </div>
    </main>
  );
}
