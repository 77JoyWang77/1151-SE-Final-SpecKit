import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse, type SseConnection } from '../helpers/sse-client.js';
import { STUDENT_FORBIDDEN_KEYS, allKeys, expectNoKeys } from '../helpers/leak.js';

// T059：進行中以學生 token 呼叫「每一個」端點，回應與事件都不得含他組的組別、順序或答案（SC-004）。

let app: FastifyInstance;
let base: string;
let sessionId: number;
let code: string;
let teacher: string;
let me: string; // 第 1 組（觀察者）
let other2: string;
let other3: string;

const SECRET_2 = '第二組的祕密答案';
const SECRET_3 = '第三組的祕密答案';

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
  me = issue('STUDENT', 1);
  other2 = issue('STUDENT', 2);
  other3 = issue('STUDENT', 3);
  app.db
    .prepare(
      'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, 1)',
    )
    .run(sessionId, 1, JSON.stringify(['G5']));
  await call('POST', 'start', teacher);
});

afterEach(async () => {
  await app.close();
});

describe('進行中：學生呼叫每一個端點，都看不到他組資料', () => {
  async function othersSubmit() {
    await submit(other2, 1, [SECRET_2]);
    await submit(other3, 1, [SECRET_3]);
    await submit(other2, 1, [SECRET_2 + '（改）']); // 修改也不得被察覺
  }

  function expectClean(body: unknown, label: string) {
    const text = JSON.stringify(body);
    expect(text, `${label} 含他組答案`).not.toContain('祕密答案');
    expect(expectNoKeys(body, STUDENT_FORBIDDEN_KEYS), `${label} 含不該有的欄位`).toEqual([]);
    expect(allKeys(body).has('groupNumber'), `${label} 含組別欄位`).toBe(false);
  }

  it('GET /state：只有自己的資料，不含他組的組別、順序、答案，也沒有 submissions', async () => {
    await othersSubmit();
    const res = await call('GET', 'state', me);
    expect(res.statusCode).toBe(200);
    expectClean(res.body, 'state');
    expect(res.body).not.toHaveProperty('submissions');
    expect((res.body as { mySubmissions: unknown[] }).mySubmissions).toEqual([]);
  });

  it('GET /my-submissions：只有自己組別，不含他組資料', async () => {
    await othersSubmit();
    await submit(me, 1, ['我的答案']);
    const res = await call('GET', 'my-submissions', me);
    expect(res.statusCode).toBe(200);
    expectClean(res.body, 'my-submissions');
    expect(res.body).toEqual({ submissions: [{ question: 1, answers: ['我的答案'] }] });
  });

  it('GET /submissions：學生被拒（403），回應不含任何提交', async () => {
    await othersSubmit();
    const res = await call('GET', 'submissions', me);
    expect(res.statusCode).toBe(403);
    expectClean(res.body, 'submissions');
  });

  it('GET /results：進行中回 403 RESULTS_NOT_AVAILABLE，不含任何答案', async () => {
    await othersSubmit();
    const res = await call('GET', 'results', me);
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ error: 'RESULTS_NOT_AVAILABLE' });
    expectClean(res.body, 'results');
  });

  it('POST /submissions 的回應只有 accepted 與 revised', async () => {
    await othersSubmit();
    const res = await submit(me, 1, ['我的']);
    expect(Object.keys(res.body as object).sort()).toEqual(['accepted', 'revised']);
    expectClean(res.body, 'submit');
  });

  it('錯誤回應也不洩漏他組資料（空白、超長、題號不存在）', async () => {
    await othersSubmit();
    for (const [q, a] of [
      [1, ['   ']],
      [1, ['x'.repeat(201)]],
      [99, ['a']],
    ] as const) {
      const res = await submit(me, q, [...a]);
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expectClean(res.body, `錯誤 ${q}`);
    }
  });

  it('SSE 事件流：他組的提交與修改完全收不到任何事件', async () => {
    const c = await connect(me);
    await othersSubmit();
    await c.expectSilence(200);
    expect(c.messages.filter((m) => m.event === 'submission')).toHaveLength(0);
    await c.close();
  });

  it('SSE：自己送出只收到 ack，且 ack 內容乾淨；他組動作之間不夾帶任何事件', async () => {
    const c = await connect(me);
    await othersSubmit();
    await submit(me, 1, ['我的答案']);
    const ack = (await c.next('ack'))!.json();
    expect(ack).toMatchObject({ question: 1, answers: ['我的答案'], revised: false });
    expectClean(ack, 'ack');
    expect(c.messages.map((m) => m.event)).toEqual(['ack']);
    await c.close();
  });

  it('SSE：phase 與 questions 學生收得到，但不含 seq 與他組資訊', async () => {
    const c = await connect(me);
    await othersSubmit();
    await call('POST', 'end', teacher);
    const phase = (await c.next('phase'))!.json();
    expect(phase).toMatchObject({ phase: 'ENDED' });
    expectClean(phase, 'phase');
    await c.close();
  });

  it('對照：老師同樣的操作確實看得到他組資料（證明上面不是因為資料不存在）', async () => {
    await othersSubmit();
    const res = await call('GET', 'submissions', teacher);
    expect(JSON.stringify(res.body)).toContain('祕密答案');
  });

  it('他組學生 token 不能冒用：token 綁定組別，無法讀取別組的 my-submissions', async () => {
    await submit(other2, 1, [SECRET_2]);
    const mine = await call('GET', 'my-submissions', me);
    expect(JSON.stringify(mine.body)).not.toContain(SECRET_2);
    const theirs = await call('GET', 'my-submissions', other2);
    expect(JSON.stringify(theirs.body)).toContain(SECRET_2);
  });
});
