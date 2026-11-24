import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient } from './client';
import { clearIdentity } from './session-store';
import { navigate } from '../router';
import { SyncClient, browserEventSourceFactory } from './sync';
import type { Identity, SessionState } from './types';

// 把 SSE 同步客戶端（T029）接到畫面：以恢復時的快照為初始值，之後由同步事件即時更新
// （FR-011：階段與題號清單變更不需重新整理）。連線、重連與去重都在 SyncClient 內處理。

export interface LiveState {
  state: SessionState;
  /**
   * 採用 REST 回應的狀態（例如 POST /start 的回應），讓操作者立即看到結果；
   * 版本較舊者忽略，之後的同步事件仍會照 version 正常套用。
   */
  adopt: (next: SessionState) => void;
  /**
   * 以「目前最新的狀態」為基礎更新（例如送出成功後補上自己組別的答案）。
   * 與 adopt 不同，不會因為送出期間版本號已往前（收到其他事件）而被丟棄。
   */
  update: (fn: (current: SessionState) => SessionState) => void;
}

/** 身分失效（401）或活動不存在（404）：重連也無法恢復，與身分恢復時的處理一致。 */
const isIdentityLost = (err: unknown) =>
  err instanceof ApiError && (err.status === 401 || err.status === 404);

export function useLiveState(api: ApiClient, identity: Identity, initial: SessionState): LiveState {
  const [state, setState] = useState<SessionState>(initial);
  const { code, token, role } = identity;

  // 唯一的寫入點：版本較舊的狀態一律丟棄，不論來自同步事件、快照或 REST 回應。
  // SyncClient 只知道自己收到的事件，不知道 REST 已採用的新版本，所以防倒退必須在這裡做。
  const accept = useCallback((next: SessionState) => {
    setState((current) => (next.version >= current.version ? next : current));
  }, []);

  useEffect(() => {
    const client = new SyncClient({
      role,
      api: {
        getTicket: async () => (await api.getEventsTicket(code, token)).ticket,
        getState: () => api.getState(code, token),
      },
      createEventSource: browserEventSourceFactory(code),
      onState: accept,
      isFatal: isIdentityLost,
      onFatal: () => {
        clearIdentity();
        navigate('/', { replace: true });
      },
    });
    void client.start();
    return () => client.stop();
  }, [api, code, token, role, accept]);

  const update = useCallback((fn: (current: SessionState) => SessionState) => {
    setState((current) => fn(current));
  }, []);

  return { state, adopt: accept, update };
}
