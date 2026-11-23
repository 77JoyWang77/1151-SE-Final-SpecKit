import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';

// T043：500 條 SSE 連線，階段變更到「全部收到」的延遲須 ≤ 2 秒（SC-002）。
// 以 `npm --prefix backend run test:load` 執行；不納入預設的 `npm test`。

const CONNECTIONS = 500;
const LIMIT_MS = 2000;

let app: FastifyInstance;
let base: string;
let code: string;
let sessionId: number;
let teacherToken: string;
const aborts: AbortController[] = [];

function issue(role: 'TEACHER' | 'STUDENT', group: number | null): string {
  const token = generateToken();
  app.repos.insertToken({
    tokenHash: hashToken(token),
    sessionId,
    role,
    groupNumber: group,
    now: 1,
  });
  return token;
}

/** 建立一條 SSE 連線；回傳一個在收到指定階段事件時 resolve 的 Promise。 */
async function open(token: string, phase: string): Promise<{ arrival: Promise<number> }> {
  const ticket = (
    (await app
      .inject({
        method: 'POST',
        url: `/api/sessions/${code}/events-ticket`,
        headers: { authorization: `Bearer ${token}` },
      })
      .then((r) => r.json())) as { ticket: string }
  ).ticket;
  const abort = new AbortController();
  aborts.push(abort);
  const res = await fetch(`${base}/api/sessions/${code}/events?ticket=${ticket}`, {
    signal: abort.signal,
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const arrival = (async () => {
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('stream closed before phase event');
      buf += decoder.decode(value, { stream: true });
      if (buf.includes('event: phase') && buf.includes(`"phase":"${phase}"`))
        return performance.now();
    }
  })();
  arrival.catch(() => undefined); // 避免在被 await 之前出現未處理的拒絕
  return { arrival };
}

beforeAll(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const s = app.repos.createSession({
    code: 'LOAD01',
    teacherPasswordHash: 'h',
    groupCount: 100,
    now: 1,
  });
  sessionId = s.id;
  code = s.code;
  teacherToken = issue('TEACHER', null);
  app.db
    .prepare(
      'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, 1, 0, ?, 1)',
    )
    .run(sessionId, JSON.stringify(['G5']));
}, 60_000);

afterAll(async () => {
  for (const a of aborts) a.abort();
  await app.close();
});

describe('SSE 扇出負載 (T043, SC-002)', () => {
  it(`${CONNECTIONS} 條連線在階段變更後 ${LIMIT_MS} ms 內全部收到`, async () => {
    const arrivals: Array<Promise<number>> = [];
    for (let i = 0; i < CONNECTIONS; i++) {
      const token = i === 0 ? teacherToken : issue('STUDENT', (i % 100) + 1);
      arrivals.push((await open(token, 'IN_PROGRESS')).arrival);
    }
    expect(app.hub.size()).toBe(CONNECTIONS);

    const t0 = performance.now();
    const res = await app.inject({
      method: 'POST',
      url: `/api/sessions/${code}/start`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(res.statusCode).toBe(200);

    const times = await Promise.all(arrivals);
    const worst = Math.max(...times) - t0;
    console.log(`SSE fan-out：${CONNECTIONS} 條連線，最慢 ${worst.toFixed(0)} ms`);
    expect(times).toHaveLength(CONNECTIONS);
    expect(worst).toBeLessThanOrEqual(LIMIT_MS);
  }, 60_000);
});
