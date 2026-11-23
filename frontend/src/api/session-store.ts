import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient } from './client';
import type { Identity, Role, SessionState } from './types';
import { navigate } from '../router';

// 分頁身分與畫面恢復（T019，FR-024、US2 情境 5）。
//
// - 只存在「該分頁」的 sessionStorage：同一瀏覽器可開多個分頁模擬不同角色與組別，
//   且關閉分頁即失效。不使用 localStorage，也絕不保存老師明文密碼。
// - 重新整理 /teacher、/student 時讀回身分並直接呼叫 GET /state，以伺服器快照恢復畫面。
// - 收到 401 代表 token 無效：清除身分並回到 Home。
// - sessionStorage 不可用（隱私模式、被封鎖）時一律視為無身分，退回 Home。

export const STORAGE_KEY = 'buzz-in.identity';

function isIdentity(value: unknown): value is Identity {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.code !== 'string' || !/^[A-Z0-9]{6}$/.test(v.code)) return false;
  if (typeof v.token !== 'string' || v.token.length === 0) return false;
  if (v.role === 'TEACHER') return v.groupNumber === null;
  if (v.role === 'STUDENT') {
    return (
      typeof v.groupNumber === 'number' && Number.isInteger(v.groupNumber) && v.groupNumber >= 1
    );
  }
  return false;
}

/** 回傳是否成功保存；失敗時呼叫者應提示使用者並留在 Home。 */
export function saveIdentity(identity: Identity): boolean {
  // 明確挑出欄位，避免把其他資料（例如密碼）一併寫入。
  const { code, role, token, groupNumber } = identity;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ code, role, token, groupNumber }));
    return true;
  } catch {
    return false;
  }
}

export function loadIdentity(): Identity | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isIdentity(parsed)) return parsed;
  } catch {
    // 落到下方清除
  }
  clearIdentity();
  return null;
}

export function clearIdentity(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 無法使用時沒有東西可清
  }
}

export type RestoredSession =
  | { status: 'loading' }
  | { status: 'ready'; identity: Identity; state: SessionState }
  | { status: 'error'; message: string; retry: () => void };

/**
 * 頁面載入時恢復身分與伺服器快照。沒有身分時回 Home；身分屬於另一個角色時
 * 轉到該角色的頁面；token 無效（401）或活動不存在（404）時清除身分並回 Home。
 */
export function useRestoredSession(role: Role, api: ApiClient): RestoredSession {
  const [result, setResult] = useState<RestoredSession>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setResult({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const identity = loadIdentity();
    if (!identity) {
      navigate('/', { replace: true });
      return;
    }
    if (identity.role !== role) {
      navigate(identity.role === 'TEACHER' ? '/teacher' : '/student', { replace: true });
      return;
    }

    // 卸載或重試後，較早請求的回應一律忽略。
    let current = true;
    api.getState(identity.code, identity.token).then(
      (state) => {
        if (current) setResult({ status: 'ready', identity, state });
      },
      (err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          clearIdentity();
          navigate('/', { replace: true });
          return;
        }
        const message = err instanceof ApiError ? err.message : '無法取得活動狀態。';
        setResult({ status: 'error', message, retry });
      },
    );
    return () => {
      current = false;
    };
  }, [role, api, attempt, retry]);

  return result;
}
