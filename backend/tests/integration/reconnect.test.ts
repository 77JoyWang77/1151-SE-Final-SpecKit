import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { commitChange } from '../../src/sync/commit.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse, type SseConnection } from '../helpers/sse-client.js';

// T042：連線中斷期間發生階段變更與匯入，重連後依 sse-events.md 的同步流程取得一致的狀態（V14、V16）。
// 流程：取新票券 → 建立連線並暫存事件 → GET /state 得 V → 以快照取代 → 只套用 version > V 的暫存事件。

let app: FastifyInstance;
let base: string;
let sessionId: number;
let code: string;
let teacherToken: string;
let studentToken: string;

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
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function connect(token: string): Promise<SseConnection> {
  const t = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/events-ticket`,
    headers: auth(token),
  });
  return connectSse(
    `${base}/api/sessions/${code}/events?ticket=${(t.body as { ticket: string }).ticket}`,
  );
}

async function snapshot(token: string) {
  const r = await injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/state`,
    headers: auth(token),
  });
  return r.body as {
    phase: string;
    version: number;
    questions: Array<{ number: number; blankCount: number }>;
  };
}

/** 模擬匯入成功：同交易寫入題目並遞增 version，commit 後發布 questions 事件（匯入路由屬於 US1）。 */
function importQuestions(numbers: number[]): void {
  commitChange(
    app,
    sessionId,
    { public: true },
    () => {
      app.db.prepare('DELETE FROM questions WHERE session_id = ?').run(sessionId);
      const ins = app.db.prepare(
        'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, 1)',
      );
      for (const n of numbers) ins.run(sessionId, n, JSON.stringify([`G${n + 4}`]));
    },
    (r) => ({
      kind: 'questions',
      questions: numbers.map((number) => ({ number, blankCount: 1 })),
      version: r.version,
      publicVersion: r.publicVersion,
    }),
  );
}

beforeEach(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { keepAliveMs: 60_000 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const s = app.repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  });
  sessionId = s.id;
  code = s.code;
  teacherToken = issue('TEACHER', null);
  studentToken = issue('STUDENT', 2);
});

afterEach(async () => {
  await app.close();
});

describe('斷線重連 (T042)', () => {
  it('斷線期間匯入並開啟、結束：重連後快照一致，沒有遺漏也沒有重複', async () => {
    // 初始：已連線並看過 questions 事件。
    const first = await connect(studentToken);
    importQuestions([1, 2]);
    const seen = (await first.next('questions'))!.json() as { version: number };
    expect(seen.version).toBeGreaterThan(0);

    // 斷線。期間：重新匯入、開啟、結束。
    await first.close();
    importQuestions([1, 2, 3]);
    await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/start`,
      headers: auth(teacherToken),
    });
    await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/end`,
      headers: auth(teacherToken),
    });

    // 重連：新票券與新連線，先暫存，再抓快照。
    const second = await connect(studentToken);
    const snap = await snapshot(studentToken);
    expect(snap.phase).toBe('ENDED');
    expect(snap.questions.map((q) => q.number)).toEqual([1, 2, 3]);

    // 重連後不補送舊事件（不依賴 Last-Event-ID）：快照之前的變更不會重複送來。
    await second.expectSilence(150);

    // 之後的新事件 version 大於快照 version。
    importQuestions([1, 2, 3, 4]);
    const next = (await second.next('questions'))!.json() as { version: number };
    expect(next.version).toBeGreaterThan(snap.version);
    expect((await snapshot(studentToken)).version).toBe(next.version);
    await second.close();
  });

  it('重連不補送舊事件，也不把已接受的提交當成新提交重送', async () => {
    importQuestions([1]);
    app.repos.withVersionBump(sessionId, { groupNumber: 2 }, (ctx) => {
      app.db.exec(`UPDATE sessions SET phase = 'IN_PROGRESS' WHERE id = ${sessionId}`);
      app.db
        .prepare(
          `INSERT INTO submissions (session_id, question_number, group_number, answers, seq, received_at)
           VALUES (?, 1, 2, ?, ?, 1)`,
        )
        .run(sessionId, JSON.stringify(['x']), ctx.version);
    });
    const conn = await connect(studentToken);
    await conn.expectSilence(150); // 連線後不收到任何歷史事件
    const snap = (await injectAndValidate(app, {
      method: 'GET',
      url: `/api/sessions/${code}/state`,
      headers: auth(studentToken),
    }).then((r) => r.body)) as { mySubmissions: Array<{ question: number; answers: string[] }> };
    expect(snap.mySubmissions).toEqual([{ question: 1, answers: ['x'] }]);
    await conn.close();
  });

  it('老師端重連也得到與伺服器一致的全域 version', async () => {
    const c = await connect(teacherToken);
    await c.close();
    importQuestions([1]);
    await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/start`,
      headers: auth(teacherToken),
    });
    const snap = await snapshot(teacherToken);
    expect(snap.version).toBe(app.repos.getSessionById(sessionId)!.version);
    expect(snap.phase).toBe('IN_PROGRESS');
  });
});
