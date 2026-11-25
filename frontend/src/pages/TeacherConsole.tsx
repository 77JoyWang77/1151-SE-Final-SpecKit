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
import { currentStep } from './current-step';

// 老師端（T018 空殼＋T019 恢復＋T038 匯入＋T046 階段控制＋T058 監看＋T069／T083 匯出）。

/**
 * 流程步驟的區塊外觀（002 FR-009；data-model §2；ui-contract §2.4）：
 * current＝主色粗左框線＋陰影、done＝一般外框、upcoming＝虛線外框、無陰影、canvas 底色。
 * 只改區塊外框、陰影與底色，不改文字顏色、不使用 opacity，以免削弱對比（FR-014）。
 */
const STEP_CLASS =
  'relative data-[step=current]:[&>section]:border-l-8 data-[step=current]:[&>section]:border-l-primary data-[step=current]:[&>section]:shadow-md data-[step=upcoming]:[&>section]:border-dashed data-[step=upcoming]:[&>section]:bg-canvas data-[step=upcoming]:[&>section]:shadow-none';

/** 目前步驟的文字標籤（FR-009；TypeUI Status signals）：不只靠框線顏色區分，且不放進標題。 */
function NextStepLabel({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="absolute top-3 right-4 z-[1] rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-on-primary">
      下一步
    </span>
  );
}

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
      {/* 活動資訊（FR-008）：投影時活動代碼與階段要讓全班看清楚；寬螢幕時固定在頂端（session-info）。 */}
      <dl className="session-info grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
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
          <dd data-testid="phase">
            <PhaseBadge phase={state.phase} size="lg" />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">組數</dt>
          <dd className="text-xl tabular-nums">{state.groupCount}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">題數</dt>
          <dd data-testid="question-count" className="text-xl tabular-nums">
            {questions.length}
          </dd>
        </div>
      </dl>
      <div data-step={step.import} className={STEP_CLASS}>
        <NextStepLabel show={step.import === 'current'} />
        <QuestionImport
          api={api}
          identity={identity}
          phase={state.phase}
          questions={questions}
          onImported={(list) => setImported({ questions: list, atVersion: state.version })}
        />
      </div>
      <div data-step={step.phase} className={STEP_CLASS}>
        <NextStepLabel show={step.phase === 'current'} />
        <PhaseControl
          api={api}
          identity={identity}
          phase={state.phase}
          questionCount={questions.length}
          onChanged={adopt}
        />
      </div>
      {/* 提交狀況來自同步狀態（快照＋submission 事件），不呼叫 GET /submissions（T058）。 */}
      <div data-step={step.monitor} className={STEP_CLASS}>
        <NextStepLabel show={step.monitor === 'current'} />
        <SubmissionMonitor
          api={api}
          identity={identity}
          phase={state.phase}
          questions={questions}
          submissions={state.submissions ?? []}
        />
      </div>
      <div data-step={step.export} className={STEP_CLASS}>
        <NextStepLabel show={step.export === 'current'} />
        <ResultsExport api={api} identity={identity} phase={state.phase} />
      </div>
    </main>
  );
}
