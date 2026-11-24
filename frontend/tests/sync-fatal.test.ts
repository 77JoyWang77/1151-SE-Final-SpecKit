import { describe, expect, it, vi } from 'vitest';
import {
  SyncClient,
  type EventSourceLike,
  type SessionState,
  type SyncDeps,
} from '../src/api/sync';

// 審查後加強：身分失效或活動不存在（無法靠重試恢復）時，SyncClient 停止重連並通知頁面，
// 而不是無限重試讓畫面靜默凍結。一般的連線錯誤仍照原本的退避重連。

const state: SessionState = {
  code: 'AAAAAA',
  phase: 'IN_PROGRESS',
  groupCount: 3,
  questions: [],
  version: 5,
};

class Fatal extends Error {}

let sources: Array<{ closed: boolean }> = [];

function openSource(): EventSourceLike {
  const record = { closed: false };
  sources.push(record);
  const handlers = new Map<string, Array<(e: { data?: string }) => void>>();
  const es: EventSourceLike = {
    addEventListener: (type, fn) => handlers.set(type, [...(handlers.get(type) ?? []), fn]),
    close: () => {
      record.closed = true;
    },
  };
  queueMicrotask(() => handlers.get('open')?.forEach((fn) => fn({})));
  return es;
}

function harness(api: SyncDeps['api'], withFatal = true) {
  sources = [];
  const schedule = vi.fn((...args: [() => void, number]) => ({ args }));
  const onFatal = vi.fn();
  const onState = vi.fn();
  const client = new SyncClient({
    role: 'STUDENT',
    api,
    createEventSource: () => openSource(),
    onState,
    schedule,
    cancel: () => undefined,
    ...(withFatal ? { isFatal: (err: unknown) => err instanceof Fatal, onFatal } : {}),
  });
  return { client, schedule, onFatal, onState };
}

describe('SyncClient：無法恢復的錯誤', () => {
  it('取得票券時發生無法恢復的錯誤：通知頁面一次，不再排程重連', async () => {
    const err = new Fatal('401');
    const h = harness({ getTicket: vi.fn(async () => Promise.reject(err)), getState: vi.fn() });
    await h.client.start();
    expect(h.onFatal).toHaveBeenCalledTimes(1);
    expect(h.onFatal).toHaveBeenCalledWith(err);
    expect(h.schedule).not.toHaveBeenCalled();
  });

  it('抓快照時發生無法恢復的錯誤：同樣通知頁面、不再重連', async () => {
    const getState = vi.fn(async () => Promise.reject(new Fatal('404')));
    const h = harness({ getTicket: async () => 't1', getState });
    await h.client.start();
    await vi.waitFor(() => expect(h.onFatal).toHaveBeenCalledTimes(1));
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.onState).not.toHaveBeenCalled();
    // 已開啟的 SSE 連線要關閉，不可留著。
    expect(sources).toHaveLength(1);
    expect(sources[0]!.closed).toBe(true);
  });

  it('一般錯誤（例如網路中斷）仍退避重連，不通知頁面', async () => {
    const h = harness({
      getTicket: vi.fn(async () => Promise.reject(new Error('network'))),
      getState: async () => state,
    });
    await h.client.start();
    expect(h.schedule).toHaveBeenCalledTimes(1);
    expect(h.onFatal).not.toHaveBeenCalled();
  });

  it('沒有設定 isFatal 時維持原本行為：任何錯誤都重連', async () => {
    const h = harness(
      { getTicket: vi.fn(async () => Promise.reject(new Fatal('401'))), getState: vi.fn() },
      false,
    );
    await h.client.start();
    expect(h.schedule).toHaveBeenCalledTimes(1);
  });
});
