import { useState } from 'react';
import type { ApiClient } from '../api/client';
import { useLiveState } from '../api/live-state';
import { useRestoredSession } from '../api/session-store';
import type { Identity, QuestionInfo, SessionState } from '../api/types';
import { PhaseControl } from '../components/PhaseControl';
import { SessionPending } from '../components/SessionStatus';
import { PhaseBadge } from '../components/ui/PhaseBadge';
import { QuestionImport } from '../components/QuestionImport';
import { ResultsExport } from '../components/ResultsExport';
import { SubmissionMonitor } from '../components/SubmissionMonitor';
import { visibleSteps } from './current-step';

// 老師端（T018 空殼＋T019 恢復＋T038 匯入＋T046 階段控制＋T058 監看＋T069／T083 匯出）。

export function TeacherConsole({ api }: { api: ApiClient }) {
  const session = useRestoredSession('TEACHER', api);

  if (session.status !== 'ready') {
    return (
      <main>
        <h1 className="sr-only">老師端</h1>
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
  // 002 FR-009：每個階段只顯示當下會用到的區塊（依流程順序）；只影響呈現，不停用任何控制項。
  const shown = new Set(visibleSteps(state.phase));

  return (
    <main>
      <h1 className="sr-only">老師端</h1>
      {/* 活動資訊（FR-008）：投影時活動代碼與階段要讓全班看清楚；寬螢幕時固定在頂端（session-info）。 */}
      {/* 活動資訊與開始／結束按鈕同一張卡片（使用者要求）；寬螢幕時固定在頂端，按鈕隨時按得到。 */}
      <div className="session-info flex flex-col gap-4 md:flex-row md:items-center">
        <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
          <div className="col-span-2 min-w-0">
            <dt className="text-sm text-ink-muted">活動代碼</dt>
            <dd
              data-testid="session-code"
              className="font-mono text-display leading-none font-bold tracking-widest"
            >
              {state.code}
            </dd>
          </div>
          <div className="col-span-2 min-w-0 md:self-end">
            <dt className="text-sm text-ink-muted">階段</dt>
            <dd data-testid="phase" className="mt-1">
              <PhaseBadge phase={state.phase} />
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">組別數量</dt>
            <dd className="text-xl tabular-nums">{state.groupCount}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">題數</dt>
            <dd data-testid="question-count" className="text-xl tabular-nums">
              {questions.length}
            </dd>
          </div>
        </dl>
        {shown.has('phase') && (
          <PhaseControl
            api={api}
            identity={identity}
            phase={state.phase}
            questionCount={questions.length}
            onChanged={adopt}
            variant="inline"
          />
        )}
      </div>
      {shown.has('import') && (
        <QuestionImport
          api={api}
          identity={identity}
          phase={state.phase}
          questions={questions}
          onImported={(list) => setImported({ questions: list, atVersion: state.version })}
        />
      )}
      {/* 提交狀況來自同步狀態（快照＋submission 事件），不呼叫 GET /submissions（T058）。 */}
      {shown.has('monitor') && (
        <SubmissionMonitor
          api={api}
          identity={identity}
          phase={state.phase}
          questions={questions}
          groupCount={state.groupCount}
          submissions={state.submissions ?? []}
        />
      )}
      {shown.has('export') && <ResultsExport api={api} identity={identity} phase={state.phase} />}
    </main>
  );
}
