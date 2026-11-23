import { useCallback, useEffect, useState } from 'react';
import type { ApiClient } from './client';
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
}

export function useLiveState(api: ApiClient, identity: Identity, initial: SessionState): LiveState {
  const [state, setState] = useState<SessionState>(initial);
  const { code, token, role } = identity;

  useEffect(() => {
    const client = new SyncClient({
      role,
      api: {
        getTicket: async () => (await api.getEventsTicket(code, token)).ticket,
        getState: () => api.getState(code, token),
      },
      createEventSource: browserEventSourceFactory(code),
      onState: setState,
    });
    void client.start();
    return () => client.stop();
  }, [api, code, token, role]);

  const adopt = useCallback((next: SessionState) => {
    setState((current) => (next.version >= current.version ? next : current));
  }, []);

  return { state, adopt };
}
