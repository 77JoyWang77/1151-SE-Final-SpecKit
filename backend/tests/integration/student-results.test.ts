import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse, type SseConnection } from '../helpers/sse-client.js';
import { STUDENT_FORBIDDEN_KEYS, expectNoKeys } from '../helpers/leak.js';

// T060：學生結果檢視（FR-022、FR-028、FR-029）。

let app: FastifyInstance;
let base: string;
let sessionId: number;
let code: string;
let teacher: string;
const g: Record<number, string> = {};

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
const auth = (t?: string) => (t ? { authorization: `Bearer ${t}` } : {});
const call = (method: 'GET' | 'POST', path: string, token?: string, payload?: unknown) =>
  injectAndValidate(app, {
    method,
    url: `/api/sessions/${code}/${path}`,
    headers: auth(token),
    ...(payload ? { payload } : {}),
  });
const submit = (token: string, question: number, answers: string[]) =>
  call('POST', 'submissions', token, { question, answers });

async function connect(token: string): Promise<SseConnection> {
  const t = await call('POST', 'events-ticket', token);
  return connectSse(
    `${base}/api/sessions/${code}/events?ticket=${(t.body as { ticket: string }).ticket}`,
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
  teacher = issue('TEACHER', null);
  for (const n of [1, 2, 3]) g[n] = issue('STUDENT', n);
  const ins = app.db.prepare(
    'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, ?)',
  );
  ins.run(sessionId, 1, JSON.stringify(['G5']), 1);
  ins.run(sessionId, 2, JSON.stringify(['G6', 'G7']), 2);
  await call('POST', 'start', teacher);
});

afterEach(async () => {
  await app.close();
});

describe('結束前：學生看不到任何順位或序號（FR-029）', () => {
  it('送出回應、GET /state、GET /my-submissions 都不含 rank、seq（遍歷所有欄位）', async () => {
    const submitted = await submit(g[1]!, 1, ['a']);
    const revised = await submit(g[1]!, 1, ['b']);
    const state = await call('GET', 'state', g[1]);
    const mine = await call('GET', 'my-submissions', g[1]);
    for (const [label, res] of Object.entries({ submitted, revised, state, mine })) {
      expect(expectNoKeys(res.body, STUDENT_FORBIDDEN_KEYS), label).toEqual([]);
    }
  });

  it('SSE ack 不含 rank、seq', async () => {
    const c = await connect(g[1]!);
    await submit(g[1]!, 1, ['a']);
    const ack = (await c.next('ack'))!.json();
    expect(expectNoKeys(ack, STUDENT_FORBIDDEN_KEYS)).toEqual([]);
    await c.close();
  });

  it('側通道：他組送出多筆並修改後，觀察者的 version、ack 與 GET /state 完全不變', async () => {
    await submit(g[1]!, 1, ['我的']);
    const c = await connect(g[1]!);
    const before = (await call('GET', 'state', g[1])).body;
    const beforeMine = (await call('GET', 'my-submissions', g[1])).body;

    for (let i = 0; i < 4; i++) await submit(g[2]!, 1, [`二-${i}`]);
    await submit(g[3]!, 1, ['三']);
    await submit(g[3]!, 2, ['x', 'y']);
    await submit(g[3]!, 1, ['三改']);

    expect((await call('GET', 'state', g[1])).body).toEqual(before); // 內容與 version 一模一樣
    expect((await call('GET', 'my-submissions', g[1])).body).toEqual(beforeMine);
    await c.expectSilence(200); // 一個事件也沒有
    await c.close();
  });

  it('先送者被超越後，學生端回應仍無任何變化（超越者看不出自己已領先）', async () => {
    await submit(g[1]!, 1, ['一']); // 第 1 組先送
    await submit(g[2]!, 1, ['二']); // 第 2 組後送
    const stateBefore = (await call('GET', 'state', g[2])).body;
    const c = await connect(g[2]!);
    await submit(g[1]!, 1, ['一改']); // 第 1 組修改 → 序號變大，被第 2 組超越
    expect((await call('GET', 'state', g[2])).body).toEqual(stateBefore);
    await c.expectSilence(200);
    await c.close();
  });

  it('GET /results 對學生回 403 RESULTS_NOT_AVAILABLE，且不含 myResults 或順位', async () => {
    await submit(g[1]!, 1, ['a']);
    const res = await call('GET', 'results', g[1]);
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ error: 'RESULTS_NOT_AVAILABLE' });
    expect(res.body).not.toHaveProperty('myResults');
  });
});

describe('結束後：結果與自己的順位（FR-020、FR-022）', () => {
  beforeEach(async () => {
    await submit(g[3]!, 1, ['三']); // seq 最小
    await submit(g[1]!, 1, ['一']);
    await submit(g[2]!, 1, ['二']);
    await submit(g[1]!, 2, ['p', 'q']);
    await submit(g[3]!, 1, ['三改']); // 第 3 組修改 → 被超越，最後
    await call('POST', 'end', teacher);
  });

  it('學生取得每題勝者組別與答案；無人作答的題 winner 為 null（Q3 不存在，所以只有兩題）', async () => {
    const res = await call('GET', 'results', g[2]);
    expect(res.statusCode).toBe(200);
    expect((res.body as { results: unknown[] }).results).toEqual([
      { question: 1, winner: { groupNumber: 1, answers: ['一'] } },
      { question: 2, winner: { groupNumber: 1, answers: ['p', 'q'] } },
    ]);
  });

  it('myResults 含自己組別各題的答案與順位', async () => {
    const mine = (id: number) =>
      call('GET', 'results', g[id]).then((r) => (r.body as { myResults: unknown[] }).myResults);
    expect(await mine(1)).toEqual([
      { question: 1, answers: ['一'], rank: 1 },
      { question: 2, answers: ['p', 'q'], rank: 1 },
    ]);
    expect(await mine(2)).toEqual([{ question: 1, answers: ['二'], rank: 2 }]);
    expect(await mine(3)).toEqual([{ question: 1, answers: ['三改'], rank: 3 }]); // 修改後排最後
  });

  it('GET /my-submissions 結束後仍可看自己組別各題提交（不含順位）', async () => {
    const res = await call('GET', 'my-submissions', g[1]);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      submissions: [
        { question: 1, answers: ['一'] },
        { question: 2, answers: ['p', 'q'] },
      ],
    });
  });

  it('結束後送出與修改回 409 INVALID_PHASE，結果不變', async () => {
    const before = (await call('GET', 'results', g[1])).body;
    const res = await submit(g[2]!, 1, ['想翻盤']);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
    expect((await call('GET', 'results', g[1])).body).toEqual(before);
  });

  it('結果不含 seq 或他組的順位欄位', async () => {
    const res = await call('GET', 'results', g[2]);
    expect(expectNoKeys(res.body, ['seq', 'receivedAt'])).toEqual([]);
  });
});

describe('結束後加入（FR-028）', () => {
  it('從未加入的新學生以活動代碼與組別編號加入成功，可看結果，但送出與修改回 409', async () => {
    await submit(g[1]!, 1, ['一']);
    await call('POST', 'end', teacher);

    const join = await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/join`,
      payload: { groupNumber: 4 },
    });
    expect(join.statusCode).toBe(200);
    const token = (join.body as { studentToken: string }).studentToken;

    const results = await call('GET', 'results', token);
    expect(results.statusCode).toBe(200);
    expect(
      (results.body as { results: Array<{ winner: unknown }> }).results[0]!.winner,
    ).toMatchObject({ groupNumber: 1, answers: ['一'] });
    expect((results.body as { myResults: unknown[] }).myResults).toEqual([]); // 第 4 組沒作答

    const mine = await call('GET', 'my-submissions', token);
    expect(mine.body).toEqual({ submissions: [] });

    const late = await submit(token, 1, ['太晚']);
    expect(late.statusCode).toBe(409);
    expect(late.body).toMatchObject({ error: 'INVALID_PHASE' });
  });

  it('結束後重新加入同一組：取得新 token，仍看得到自己組別的結果與順位', async () => {
    await submit(g[2]!, 1, ['二']);
    await call('POST', 'end', teacher);
    const join = await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/join`,
      payload: { groupNumber: 2 },
    });
    const token = (join.body as { studentToken: string }).studentToken;
    const res = await call('GET', 'results', token);
    expect((res.body as { myResults: unknown[] }).myResults).toEqual([
      { question: 1, answers: ['二'], rank: 1 },
    ]);
  });
});

describe('GET /my-submissions 授權', () => {
  it('老師 token → 403；沒有 token → 401', async () => {
    expect((await call('GET', 'my-submissions', teacher)).statusCode).toBe(403);
    expect((await call('GET', 'my-submissions')).statusCode).toBe(401);
  });

  it('唯讀：不改變 version', async () => {
    await submit(g[1]!, 1, ['a']);
    const before = app.repos.getSessionById(sessionId)!.version;
    await call('GET', 'my-submissions', g[1]);
    expect(app.repos.getSessionById(sessionId)!.version).toBe(before);
  });
});
