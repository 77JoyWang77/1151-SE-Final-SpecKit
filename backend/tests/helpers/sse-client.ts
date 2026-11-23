// 測試用 SSE 客戶端：以 fetch 讀取串流（inject() 無法處理不結束的串流），解析 id / event / data 與註解行。

export interface SseMessage {
  id?: string;
  event?: string;
  data?: string;
  json: () => Record<string, unknown>;
}

export interface SseConnection {
  status: number;
  headers: Headers;
  messages: SseMessage[];
  comments: string[];
  /** 取得下一則（尚未被取走的）符合條件的事件；逾時回傳 undefined。 */
  next: (event?: string, timeoutMs?: number) => Promise<SseMessage | undefined>;
  /** 在 ms 毫秒內不應再收到任何（未取走的）事件。 */
  expectSilence: (ms: number) => Promise<void>;
  close: () => Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function connectSse(url: string): Promise<SseConnection> {
  const abort = new AbortController();
  const res = await fetch(url, { signal: abort.signal, headers: { accept: 'text/event-stream' } });

  const messages: SseMessage[] = [];
  const comments: string[] = [];
  let cursor = 0;

  if (res.ok && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const msg: { id?: string; event?: string; data?: string } = {};
            let isComment = false;
            for (const line of block.split('\n')) {
              if (line.startsWith(':')) {
                comments.push(line.slice(1).trim());
                isComment = true;
              } else if (line.startsWith('id:')) msg.id = line.slice(3).trim();
              else if (line.startsWith('event:')) msg.event = line.slice(6).trim();
              else if (line.startsWith('data:')) msg.data = (msg.data ?? '') + line.slice(5).trim();
            }
            if (!isComment || msg.event) {
              messages.push({ ...msg, json: () => JSON.parse(msg.data ?? '{}') });
            }
          }
        }
      } catch {
        // 連線被中止
      }
    })();
  } else {
    await res.body?.cancel().catch(() => undefined);
  }

  const next: SseConnection['next'] = async (event, timeoutMs = 2000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      for (let i = cursor; i < messages.length; i++) {
        const m = messages[i]!;
        if (!event || m.event === event) {
          cursor = i + 1;
          return m;
        }
      }
      if (Date.now() > deadline) return undefined;
      await sleep(10);
    }
  };

  return {
    status: res.status,
    headers: res.headers,
    messages,
    comments,
    next,
    expectSilence: async (ms) => {
      // 等待一段時間後，不應有任何「尚未被取走」的事件（包含在呼叫之前就已到達的）。
      await sleep(ms);
      if (messages.length > cursor) {
        throw new Error(
          `預期靜默，卻收到事件：${JSON.stringify(messages.slice(cursor).map((m) => m.event))}`,
        );
      }
    },
    close: async () => {
      abort.abort();
      await sleep(20);
    },
  };
}
