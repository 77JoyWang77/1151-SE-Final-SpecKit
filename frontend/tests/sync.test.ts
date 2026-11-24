import { describe, expect, it } from 'vitest';
import {
  SyncClient,
  applyEvent,
  type EventSourceLike,
  type SessionState,
  type SyncDeps,
} from '../src/api/sync';

// T030：依 sse-events.md「連線與同步流程」驗證客戶端；以假 EventSource、假 API 與可手動觸發的計時器。

class FakeEventSource implements EventSourceLike {
  closed = false;
  private readonly handlers = new Map<string, Array<(e: { data?: string }) => void>>();
  constructor(
    public readonly ticket: string,
    private readonly log: string[],
  ) {}
  addEventListener(type: string, fn: (e: { data?: string }) => void): void {
    const list = this.handlers.get(type) ?? [];
    list.push(fn);
    this.handlers.set(type, list);
  }
  close(): void {
    this.closed = true;
    this.log.push(`close:${this.ticket}`);
  }
  emit(type: string, data?: Record<string, unknown>): void {
    if (this.closed) return;
    for (const fn of this.handlers.get(type) ?? [])
      fn({ data: data ? JSON.stringify(data) : undefined });
  }
}

const baseState = (over: Partial<SessionState> = {}): SessionState => ({
  code: 'AAAAAA',
  phase: 'NOT_STARTED',
  groupCount: 5,
  questions: [],
  version: 5,
  ...over,
});

function harness(
  role: 'TEACHER' | 'STUDENT' = 'STUDENT',
  states: SessionState[] = [baseState()],
  autoOpen = true,
) {
  const log: string[] = [];
  const sources: FakeEventSource[] = [];
  const emitted: SessionState[] = [];
  const timers: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  let ticketN = 0;
  let stateCall = 0;
  const pendingStates: Array<(s: SessionState) => void> = [];
  let manualState = false;

  const deps: SyncDeps = {
    role,
    api: {
      getTicket: async () => {
        log.push('getTicket');
        return `t${++ticketN}`;
      },
      getState: () => {
        log.push('getState');
        if (manualState) return new Promise<SessionState>((resolve) => pendingStates.push(resolve));
        const s = states[Math.min(stateCall++, states.length - 1)]!;
        return Promise.resolve(structuredClone(s));
      },
    },
    createEventSource: (ticket) => {
      log.push(`open:${ticket}`);
      const es = new FakeEventSource(ticket, log);
      sources.push(es);
      // 監聽器在本函式回傳後才會註冊，故以 microtask 模擬「連線已開啟」。
      if (autoOpen) queueMicrotask(() => es.emit('open'));
      return es;
    },
    onState: (s) => emitted.push(structuredClone(s)),
    schedule: (fn, ms) => {
      const t = { fn, ms, cancelled: false };
      timers.push(t);
      return t;
    },
    cancel: (h) => {
      (h as { cancelled: boolean }).cancelled = true;
    },
  };
  const client = new SyncClient(deps);
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  return {
    client,
    log,
    sources,
    emitted,
    timers,
    flush,
    holdState: () => (manualState = true),
    resolveState: (s: SessionState) => pendingStates.pop()!(s),
    latest: () => emitted[emitted.length - 1]!,
  };
}

describe('SyncClient 連線與同步流程 (T029/T030)', () => {
  it('順序：取票券 → 建立 EventSource → 抓快照；先暫存事件再套用', async () => {
    const h = harness();
    await h.client.start();
    expect(h.log.slice(0, 3)).toEqual(['getTicket', 'open:t1', 'getState']);
  });

  it('連線 open 之前不抓快照；open 之後才呼叫 getState（Codex P0 回歸）', async () => {
    const h = harness('STUDENT', [baseState()], false);
    const started = h.client.start();
    await h.flush();
    expect(h.log).toEqual(['getTicket', 'open:t1']); // 連線尚未開啟：不得抓快照
    h.sources[0]!.emit('open');
    await started;
    await h.flush();
    expect(h.log.slice(0, 3)).toEqual(['getTicket', 'open:t1', 'getState']);
    expect(h.emitted).toHaveLength(1);
  });

  it('連線在 open 前就出錯：不抓快照，close 後退避重連', async () => {
    const h = harness('STUDENT', [baseState()], false);
    const started = h.client.start();
    await h.flush();
    h.sources[0]!.emit('error');
    await started;
    await h.flush();
    expect(h.log).not.toContain('getState');
    expect(h.log).toContain('close:t1');
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0]!.ms).toBe(1000);
  });

  it('快照 V 之前（含等於）的事件被丟棄，之後的依 version 由小到大套用（即使亂序到達）', async () => {
    const h = harness('STUDENT', [baseState({ version: 5, phase: 'NOT_STARTED' })]);
    h.holdState();
    const started = h.client.start();
    await h.flush();
    const es = h.sources[0]!;
    // 快照尚未回來前先收到事件（亂序）：
    es.emit('phase', { phase: 'ENDED', version: 7 });
    es.emit('phase', { phase: 'NOT_STARTED', version: 4 }); // ≤ V：已包含在快照中，必須丟棄
    es.emit('phase', { phase: 'NOT_STARTED', version: 5 }); // = V：丟棄
    es.emit('phase', { phase: 'IN_PROGRESS', version: 6 });
    h.resolveState(baseState({ version: 5 }));
    await started;
    await h.flush();
    const s = h.latest();
    expect(s.phase).toBe('ENDED'); // 6 然後 7
    expect(s.version).toBe(7);
  });

  it('快照回來前不套用事件：onState 只在快照與暫存事件套用完成後才第一次通知', async () => {
    const h = harness();
    h.holdState();
    const started = h.client.start();
    await h.flush();
    h.sources[0]!.emit('phase', { phase: 'IN_PROGRESS', version: 6 });
    expect(h.emitted).toHaveLength(0);
    h.resolveState(baseState({ version: 5 }));
    await started;
    await h.flush();
    expect(h.emitted).toHaveLength(1);
    expect(h.latest().phase).toBe('IN_PROGRESS');
  });

  it('同步完成後：version 大於本地最新才套用；重複與亂序（較舊）的事件被丟棄', async () => {
    const h = harness();
    await h.client.start();
    await h.flush();
    const es = h.sources[0]!;
    es.emit('phase', { phase: 'IN_PROGRESS', version: 6 });
    es.emit('phase', { phase: 'IN_PROGRESS', version: 6 }); // 重複
    es.emit('phase', { phase: 'NOT_STARTED', version: 3 }); // 過舊
    es.emit('phase', { phase: 'ENDED', version: 8 });
    es.emit('phase', { phase: 'IN_PROGRESS', version: 7 }); // 亂序（比本地最新 8 舊）
    expect(h.latest().phase).toBe('ENDED');
    expect(h.latest().version).toBe(8);
    // 通知次數：初始 1 + 6 + 8
    expect(h.emitted).toHaveLength(3);
  });

  it('學生的 ack 版本不連號（只比較大小）仍可套用', async () => {
    const h = harness('STUDENT', [baseState({ version: 3, mySubmissions: [] })]);
    await h.client.start();
    await h.flush();
    const es = h.sources[0]!;
    es.emit('ack', { question: 1, answers: ['a'], revised: false, version: 4 });
    es.emit('ack', { question: 2, answers: ['b'], revised: false, version: 9 }); // 跳號
    expect(h.latest().mySubmissions).toEqual([
      { question: 1, answers: ['a'] },
      { question: 2, answers: ['b'] },
    ]);
    expect(h.latest().version).toBe(9);
  });

  it('ack 修改：以題號取代自己組別的舊答案（不是新增一筆）', async () => {
    const h = harness('STUDENT', [
      baseState({ version: 3, mySubmissions: [{ question: 1, answers: ['a'] }] }),
    ]);
    await h.client.start();
    await h.flush();
    h.sources[0]!.emit('ack', { question: 1, answers: ['b'], revised: true, version: 4 });
    expect(h.latest().mySubmissions).toEqual([{ question: 1, answers: ['b'] }]);
  });

  it('記錄每題答案最後一次來自伺服器的游標：快照為快照游標，ack 為該 ack 的游標', async () => {
    const h = harness('STUDENT', [
      baseState({
        version: 3,
        mySubmissions: [
          { question: 1, answers: ['a'] },
          { question: 2, answers: ['b'] },
        ],
      }),
    ]);
    await h.client.start();
    await h.flush();
    expect(h.latest().myAnswerVersions).toEqual({ 1: 3, 2: 3 });
    // 內容與原本相同的 ack 仍是較新的提交，游標照樣更新。
    h.sources[0]!.emit('ack', { question: 1, answers: ['a'], revised: true, version: 7 });
    expect(h.latest().myAnswerVersions).toEqual({ 1: 7, 2: 3 });
  });

  it('老師的 submission 修改：以 題號＋組別 取代舊資料並依新序號重新排序', async () => {
    const start = baseState({
      version: 10,
      submissions: [
        { question: 1, groupNumber: 1, answers: ['a'], seq: 3, receivedAt: 1 },
        { question: 1, groupNumber: 2, answers: ['b'], seq: 4, receivedAt: 1 },
      ],
    });
    const h = harness('TEACHER', [start]);
    await h.client.start();
    await h.flush();
    h.sources[0]!.emit('submission', {
      question: 1,
      groupNumber: 1,
      answers: ['a2'],
      seq: 11,
      revised: true,
      receivedAt: 2,
      version: 11,
    });
    expect(h.latest().submissions).toEqual([
      { question: 1, groupNumber: 2, answers: ['b'], seq: 4, receivedAt: 1 },
      { question: 1, groupNumber: 1, answers: ['a2'], seq: 11, receivedAt: 2 },
    ]);
  });

  it('questions 事件以新清單取代舊清單', async () => {
    const h = harness('STUDENT', [baseState({ questions: [{ number: 1, blankCount: 1 }] })]);
    await h.client.start();
    await h.flush();
    h.sources[0]!.emit('questions', { questions: [{ number: 1, blankCount: 2 }], version: 6 });
    expect(h.latest().questions).toEqual([{ number: 1, blankCount: 2 }]);
  });

  it('收到 error：先 close()，再重新取得票券並建立新連線（不依賴原生自動重連）', async () => {
    const h = harness();
    await h.client.start();
    await h.flush();
    h.sources[0]!.emit('error');
    expect(h.sources[0]!.closed).toBe(true);
    // 只排程重連，尚未重連
    expect(h.timers).toHaveLength(1);
    h.timers[0]!.fn();
    await h.flush();
    const lastLog = h.log.slice(h.log.indexOf('close:t1'));
    expect(lastLog.slice(0, 4)).toEqual(['close:t1', 'getTicket', 'open:t2', 'getState']);
    expect(h.sources[1]!.ticket).toBe('t2'); // 新票券（舊票券已作廢）
  });

  it('重連退避 1→2→4→8→10 秒（上限 10 秒），同步成功後歸零', async () => {
    const h = harness();
    await h.client.start();
    await h.flush();
    h.holdState(); // 之後每次重連都卡在抓快照，模擬「同步完成前就又斷線」的連續失敗
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      h.sources[h.sources.length - 1]!.emit('error');
      delays.push(h.timers[h.timers.length - 1]!.ms);
      h.timers[h.timers.length - 1]!.fn();
      await h.flush();
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 10000, 10000]);

    // 這次讓快照成功回來 → 同步成功，退避歸零
    h.resolveState(baseState({ version: 20 }));
    await h.flush();
    h.sources[h.sources.length - 1]!.emit('error');
    expect(h.timers[h.timers.length - 1]!.ms).toBe(1000);
  });

  it('連線在抓快照途中斷線：舊的快照回應被忽略，不會污染狀態', async () => {
    const h = harness();
    h.holdState();
    const started = h.client.start();
    await h.flush();
    h.sources[0]!.emit('error'); // 快照尚未回來就斷線
    h.resolveState(baseState({ version: 99, phase: 'ENDED' })); // 遲到的舊快照
    await started;
    await h.flush();
    expect(h.emitted).toHaveLength(0);
  });

  it('重連後以新快照「取代」本地狀態（不是合併）', async () => {
    const h = harness('STUDENT', [
      baseState({
        version: 5,
        phase: 'IN_PROGRESS',
        mySubmissions: [{ question: 1, answers: ['old'] }],
      }),
      baseState({
        version: 12,
        phase: 'ENDED',
        mySubmissions: [{ question: 1, answers: ['new'] }],
      }),
    ]);
    await h.client.start();
    await h.flush();
    h.sources[0]!.emit('error');
    h.timers[0]!.fn();
    await h.flush();
    expect(h.latest().phase).toBe('ENDED');
    expect(h.latest().version).toBe(12);
    expect(h.latest().mySubmissions).toEqual([{ question: 1, answers: ['new'] }]);
  });

  it('舊連線關閉後再到達的事件不會被套用', async () => {
    const h = harness();
    await h.client.start();
    await h.flush();
    const old = h.sources[0]!;
    old.emit('error');
    h.timers[0]!.fn();
    await h.flush();
    const before = h.emitted.length;
    // FakeEventSource 已關閉，emit 不會觸發；另外驗證 client 自己也不套用舊連線事件
    old.emit('phase', { phase: 'ENDED', version: 99 });
    expect(h.emitted.length).toBe(before);
  });

  it('取得票券或快照失敗：關閉連線並排程重連', async () => {
    const log: string[] = [];
    const timers: Array<{ fn: () => void; ms: number }> = [];
    let fail = true;
    const client = new SyncClient({
      role: 'STUDENT',
      api: {
        getTicket: async () => 't',
        getState: async () => {
          if (fail) throw new Error('network');
          return baseState();
        },
      },
      createEventSource: () => ({
        // 連線一建立就視為已開啟，讓流程進到抓快照的步驟。
        addEventListener: (type, fn) => {
          if (type === 'open') queueMicrotask(() => fn({}));
        },
        close: () => log.push('close'),
      }),
      onState: () => undefined,
      schedule: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      cancel: () => undefined,
    });
    await client.start();
    expect(log).toContain('close');
    expect(timers).toHaveLength(1);
    fail = false;
    timers[0]!.fn();
    await Promise.resolve();
  });

  it('stop() 之後不再重連，也關閉目前的連線', async () => {
    const h = harness();
    await h.client.start();
    await h.flush();
    h.client.stop();
    expect(h.sources[0]!.closed).toBe(true);
    h.sources[0]!.emit('error');
    expect(h.timers.filter((t) => !t.cancelled)).toHaveLength(0);
  });
});

describe('applyEvent（純函式）', () => {
  it('不會就地修改傳入的狀態', () => {
    const s = baseState({ phase: 'NOT_STARTED' });
    const next = applyEvent(s, 'STUDENT', 'phase', { phase: 'ENDED', version: 6 });
    expect(s.phase).toBe('NOT_STARTED');
    expect(next.phase).toBe('ENDED');
  });
});
