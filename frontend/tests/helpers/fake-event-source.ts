import { vi } from 'vitest';

// 測試用 EventSource：由測試決定何時 open、何時推送事件（不使用真實網路）。

type Listener = (e: { data?: string }) => void;

export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  closed = false;
  private listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.dispatch('open');
  }

  /** 模擬連線錯誤（斷線）。 */
  fail(): void {
    this.dispatch('error');
  }

  emit(type: string, data: unknown): void {
    this.dispatch(type, JSON.stringify(data));
  }

  private dispatch(type: string, data?: string): void {
    for (const l of this.listeners.get(type) ?? []) l({ data });
  }

  static install(): void {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  }

  /** 最新建立、尚未關閉的連線。 */
  static current(): FakeEventSource {
    const live = FakeEventSource.instances.filter((s) => !s.closed);
    const last = live[live.length - 1];
    if (!last) throw new Error('沒有開啟中的 EventSource');
    return last;
  }
}
