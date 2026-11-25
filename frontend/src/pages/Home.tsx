import { useState, type FormEvent } from 'react';
import { ApiError, type ApiClient } from '../api/client';
import type { Identity } from '../api/types';
import { FeedbackMessage } from '../components/ui/FeedbackMessage';
import { Toast } from '../components/ui/Toast';
import { Tabs } from '../components/ui/Tabs';

// T017：建立活動（老師）與加入活動（學生）。
// 畫面上的檢查只為了即時提示；有效條件一律由伺服器再驗證（FR-025、FR-017）。

const PASSWORD_MIN = 6;
const PASSWORD_MAX = 64;
const GROUP_MAX = 100;
const CODE_PATTERN = /^[A-Z0-9]{6}$/;
// 加入前無法得知活動組數（契約沒有未登入可用的查詢端點），先列 1–100；
// 超出該活動組數時由伺服器回 422，畫面顯示其訊息。
const GROUP_OPTIONS = Array.from({ length: GROUP_MAX }, (_, i) => i + 1);

export function checkTeacherPassword(password: string): string | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN || length > PASSWORD_MAX) {
    return `密碼長度須為 ${PASSWORD_MIN} 至 ${PASSWORD_MAX} 個字元。`;
  }
  if (password.trim().length === 0) return '密碼不可僅由空白組成。';
  return null;
}

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : '發生未預期的錯誤，請再試一次。';
}

interface FormProps {
  api: ApiClient;
  onEntered: (identity: Identity) => void;
}

interface HomeProps extends FormProps {
  /** App 層級的提示（例如無法保存登入狀態）。 */
  notice?: string | null;
}

export function Home({ api, onEntered, notice }: HomeProps) {
  // 002 FR-007（使用者要求修改）：以「學生／老師」切換身分；老師再以分頁區分建立活動與重新登入。
  // 預設為學生（課堂上大多數使用者）；切換只改變畫面，三份表單都留在 DOM，輸入內容在切換間保留。
  const [role, setRole] = useState<'student' | 'teacher'>('student');
  const [teacherMode, setTeacherMode] = useState<'create' | 'login'>('create');
  return (
    <main className="home">
      <h1>課堂搶答系統</h1>
      {notice && (
        <FeedbackMessage kind="notice" role="status">
          {notice}
        </FeedbackMessage>
      )}
      <div className="home-card">
        <Tabs
          label="身分"
          value={role}
          onChange={setRole}
          items={[
            {
              value: 'student',
              label: '我是學生',
              content: <JoinSessionForm api={api} onEntered={onEntered} />,
            },
            {
              value: 'teacher',
              label: '我是老師',
              content: (
                <Tabs
                  label="老師"
                  variant="underline"
                  value={teacherMode}
                  onChange={setTeacherMode}
                  items={[
                    {
                      value: 'create',
                      label: '建立新活動',
                      content: <CreateSessionForm api={api} onEntered={onEntered} />,
                    },
                    {
                      value: 'login',
                      label: '重新登入',
                      content: <TeacherLoginForm api={api} onEntered={onEntered} />,
                    },
                  ]}
                />
              ),
            },
          ]}
        />
      </div>
    </main>
  );
}

// T020：關閉分頁或 token 遺失後，老師以活動代碼＋密碼重新取得 token（FR-024）。
function TeacherLoginForm({ api, onEntered }: FormProps) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeCode(code);
    if (!CODE_PATTERN.test(normalized)) return setError('活動代碼為 6 碼英文字母或數字。');
    if (password.length === 0) return setError('請輸入活動密碼。');

    setError(null);
    setBusy(true);
    const submitted = password;
    setPassword('');
    try {
      const res = await api.teacherLogin(normalized, submitted);
      onEntered({ code: normalized, role: 'TEACHER', token: res.teacherToken, groupNumber: null });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="home-form">
      <h2>老師：重新登入</h2>
      <form onSubmit={handleSubmit} noValidate>
        {/* 畫面上只顯示「活動代碼」「活動密碼」（使用者要求）；前面的「重新登入」只給螢幕閱讀器，
            與學生表單的「活動代碼」區分（三份表單都在 DOM 中）。 */}
        <label>
          <span className="sr-only">重新登入</span>活動代碼
          <input
            type="text"
            autoComplete="off"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <label>
          <span className="sr-only">重新登入</span>活動密碼
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-primary" disabled={busy}>
          老師重新登入
        </button>
        {error && (
          <Toast kind="error" role="alert" onClose={() => setError(null)}>
            {error}
          </Toast>
        )}
      </form>
    </section>
  );
}

function CreateSessionForm({ api, onEntered }: FormProps) {
  const [password, setPassword] = useState('');
  const [groupCount, setGroupCount] = useState('4');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const pwError = checkTeacherPassword(password);
    if (pwError) return setError(pwError);
    const count = Number(groupCount);
    if (!Number.isInteger(count) || count < 1 || count > GROUP_MAX) {
      return setError(`組別數量必須是 1 至 ${GROUP_MAX} 的整數。`);
    }

    setError(null);
    setBusy(true);
    // 送出後立即清空，明文密碼不留在畫面狀態中。
    const submitted = password;
    setPassword('');
    try {
      const res = await api.createSession({ teacherPassword: submitted, groupCount: count });
      onEntered({ code: res.code, role: 'TEACHER', token: res.teacherToken, groupNumber: null });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="home-form">
      <h2>老師：建立活動</h2>
      <form onSubmit={handleSubmit} noValidate>
        <label>
          活動密碼
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label>
          組別數量
          <input
            type="number"
            min={1}
            max={GROUP_MAX}
            value={groupCount}
            onChange={(e) => setGroupCount(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-primary" disabled={busy}>
          建立活動
        </button>
        {error && (
          <Toast kind="error" role="alert" onClose={() => setError(null)}>
            {error}
          </Toast>
        )}
      </form>
    </section>
  );
}

function JoinSessionForm({ api, onEntered }: FormProps) {
  const [code, setCode] = useState('');
  const [groupNumber, setGroupNumber] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeCode(code);
    if (!CODE_PATTERN.test(normalized)) {
      return setError('活動代碼為 6 碼英文字母或數字。');
    }

    setError(null);
    setBusy(true);
    try {
      const res = await api.join(normalized, Number(groupNumber));
      onEntered({
        code: normalized,
        role: 'STUDENT',
        token: res.studentToken,
        groupNumber: res.groupNumber,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="home-form">
      <h2>學生：加入活動</h2>
      {/* T020：重新加入與首次加入是同一個動作，伺服器簽發新 token；提交以組別為單位，既有答案不受影響。
          說明文字依使用者要求不在畫面上顯示，只留給螢幕閱讀器（001 T020 要求保留此說明）。 */}
      <p className="sr-only">
        關閉分頁後，以相同活動代碼與組別編號重新加入即可；本組已送出的答案不會受影響。
      </p>
      <form onSubmit={handleSubmit} noValidate>
        <label>
          活動代碼
          <input
            type="text"
            autoComplete="off"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <label>
          組別編號
          <select value={groupNumber} onChange={(e) => setGroupNumber(e.target.value)}>
            {GROUP_OPTIONS.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-primary" disabled={busy}>
          加入活動
        </button>
        {error && (
          <Toast kind="error" role="alert" onClose={() => setError(null)}>
            {error}
          </Toast>
        )}
      </form>
    </section>
  );
}
