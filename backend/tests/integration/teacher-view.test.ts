import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { injectAndValidate } from '../contract/helpers.js';

// T055：GET /submissions（老師檢視）與 GET /results（老師與學生共用，僅 ENDED）。

let app: FastifyInstance;
let sessionId: number;
let code: string;
let teacher: string;
const students: string[] = []; // index = group - 1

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
function addQuestion(number: number, blanks: number): void {
  app.db
    .prepare(
      'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, ?)',
    )
    .run(
      sessionId,
      number,
      JSON.stringify(Array.from({ length: blanks }, (_, i) => `G${number * 10 + i}`)),
      blanks,
    );
}
const auth = (t?: string) => (t ? { authorization: `Bearer ${t}` } : {});
const submit = (group: number, question: number, answers: string[]) =>
  injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/submissions`,
    headers: auth(students[group - 1]),
    payload: { question, answers },
  });
const control = (path: 'start' | 'end') =>
  injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/${path}`,
    headers: auth(teacher),
  });
const list = (token: string | undefined, query = '') =>
  injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/submissions${query}`,
    headers: auth(token),
  });
const results = (token: string | undefined) =>
  injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/results`,
    headers: auth(token),
  });

type View = {
  question: number;
  groupNumber: number;
  answers: string[];
  seq: number;
  receivedAt: number;
};

beforeEach(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { keepAliveMs: 60_000 });
  const s = app.repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 100,
    now: 1,
  });
  sessionId = s.id;
  code = s.code;
  teacher = issue('TEACHER', null);
  students.length = 0;
  for (let g = 1; g <= 100; g++) students.push(issue('STUDENT', g));
  addQuestion(1, 1);
  addQuestion(2, 2);
  addQuestion(3, 1);
});

afterEach(async () => {
  await app.close();
});

describe('GET /submissions（老師檢視，FR-019）', () => {
  beforeEach(async () => {
    await control('start');
  });

  it('進行中老師可見全部提交，預設依 seq 由小到大，符合契約', async () => {
    await submit(5, 1, ['e']);
    await submit(2, 1, ['b']);
    await submit(9, 2, ['x', 'y']);
    const res = await list(teacher);
    expect(res.statusCode).toBe(200);
    const subs = (res.body as { submissions: View[] }).submissions;
    expect(subs.map((s) => [s.groupNumber, s.question])).toEqual([
      [5, 1],
      [2, 1],
      [9, 2],
    ]);
    const seqs = subs.map((s) => s.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(subs[2]).toMatchObject({ answers: ['x', 'y'] });
    expect(typeof subs[0]!.receivedAt).toBe('number');
  });

  it('依題號篩選：100 組都送出時只回該題的提交', async () => {
    for (let g = 1; g <= 100; g++) await submit(g, 1, [`a${g}`]);
    await submit(1, 3, ['q3']);
    const q1 = (await list(teacher, '?question=1')).body as { submissions: View[] };
    expect(q1.submissions).toHaveLength(100);
    expect(q1.submissions.every((s) => s.question === 1)).toBe(true);
    const q3 = (await list(teacher, '?question=3')).body as { submissions: View[] };
    expect(q3.submissions).toHaveLength(1);
    const none = (await list(teacher, '?question=2')).body as { submissions: View[] };
    expect(none.submissions).toEqual([]);
  });

  it('order=desc 由大到小；order=asc 與預設相同', async () => {
    await submit(1, 1, ['a']);
    await submit(2, 1, ['b']);
    await submit(3, 1, ['c']);
    const desc = (await list(teacher, '?order=desc')).body as { submissions: View[] };
    expect(desc.submissions.map((s) => s.groupNumber)).toEqual([3, 2, 1]);
    const asc = (await list(teacher, '?order=asc')).body as { submissions: View[] };
    expect(asc.submissions.map((s) => s.groupNumber)).toEqual([1, 2, 3]);
  });

  it('修改後只顯示最新答案，順序反映新的有效序號', async () => {
    await submit(1, 1, ['舊']);
    await submit(2, 1, ['乙']);
    await submit(1, 1, ['新']);
    const subs = ((await list(teacher, '?question=1')).body as { submissions: View[] }).submissions;
    expect(subs.map((s) => [s.groupNumber, s.answers[0]])).toEqual([
      [2, '乙'],
      [1, '新'],
    ]);
  });

  it('沒有任何提交時回空陣列', async () => {
    expect((await list(teacher)).body).toEqual({ submissions: [] });
  });

  it('學生 token → 403；沒有 token → 401（不洩漏任何提交）', async () => {
    await submit(1, 1, ['a']);
    const forbidden = await list(students[0]);
    expect(forbidden.statusCode).toBe(403);
    expect(JSON.stringify(forbidden.body)).not.toContain('"a"');
    expect((await list(undefined)).statusCode).toBe(401);
  });

  it('不合法的查詢參數 → 422', async () => {
    expect((await list(teacher, '?question=abc')).statusCode).toBe(422);
    expect((await list(teacher, '?question=1.5')).statusCode).toBe(422);
    expect((await list(teacher, '?order=sideways')).statusCode).toBe(422);
  });

  it('唯讀：檢視不會改變 version 或任何資料', async () => {
    await submit(1, 1, ['a']);
    const before = app.repos.getSessionById(sessionId)!.version;
    await list(teacher);
    await list(teacher, '?question=1&order=desc');
    expect(app.repos.getSessionById(sessionId)!.version).toBe(before);
  });
});

describe('GET /results（老師與學生共用，FR-020、FR-022）', () => {
  it('階段非 ENDED：老師與學生都回 403 RESULTS_NOT_AVAILABLE（尚未開始與進行中）', async () => {
    for (const phase of ['NOT_STARTED', 'IN_PROGRESS'] as const) {
      if (phase === 'IN_PROGRESS') await control('start');
      for (const token of [teacher, students[0]]) {
        const res = await results(token);
        expect(res.statusCode).toBe(403);
        expect(res.body).toMatchObject({ error: 'RESULTS_NOT_AVAILABLE' });
      }
    }
  });

  it('沒有 token → 401', async () => {
    expect((await results(undefined)).statusCode).toBe(401);
  });

  it('進行中即使有提交，/results 也不洩漏任何答案或組別', async () => {
    await control('start');
    await submit(1, 1, ['祕密答案']);
    const res = await results(students[1]);
    expect(res.statusCode).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('祕密答案');
  });

  async function endedWithSubmissions() {
    await control('start');
    await submit(3, 1, ['丙']); // seq 最小 → Q1 勝者
    await submit(1, 1, ['甲']);
    await submit(2, 1, ['乙']);
    await submit(1, 2, ['a', 'b']);
    await submit(3, 1, ['丙改']); // 先送者修改後被超越 → Q1 勝者換成第 1 組
    await control('end');
  }

  it('ENDED：老師看到每題 winner；winner 必填，無人作答為 null；符合契約', async () => {
    await endedWithSubmissions();
    const res = await results(teacher);
    expect(res.statusCode).toBe(200);
    const body = res.body as {
      results: Array<{
        question: number;
        winner: { groupNumber: number; answers: string[] } | null;
      }>;
    };
    expect(body.results).toEqual([
      { question: 1, winner: { groupNumber: 1, answers: ['甲'] } },
      { question: 2, winner: { groupNumber: 1, answers: ['a', 'b'] } },
      { question: 3, winner: null },
    ]);
    expect(body).not.toHaveProperty('myResults');
  });

  it('ENDED：學生看到同樣的勝者，另有自己組別各題的答案與順位', async () => {
    await endedWithSubmissions();
    const body = (await results(students[2]!)).body as {
      results: unknown[];
      myResults: Array<{ question: number; answers: string[]; rank: number }>;
    };
    expect(body.results).toHaveLength(3);
    // 第 3 組在 Q1：甲(第 1 組)、乙(第 2 組)、丙改(第 3 組，最後送) → 名次 3。
    expect(body.myResults).toEqual([{ question: 1, answers: ['丙改'], rank: 3 }]);
    const g1 = (await results(students[0]!)).body as {
      myResults: Array<{ question: number; rank: number }>;
    };
    expect(g1.myResults.map((r) => [r.question, r.rank])).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });

  it('ENDED：沒有任何提交的組別 myResults 為空，且不含他組的 seq 或答案', async () => {
    await endedWithSubmissions();
    const res = await results(students[50]!);
    const body = res.body as { myResults: unknown[] };
    expect(body.myResults).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain('seq');
  });

  it('唯讀：查看結果不改變 version', async () => {
    await endedWithSubmissions();
    const before = app.repos.getSessionById(sessionId)!.version;
    await results(teacher);
    await results(students[0]);
    expect(app.repos.getSessionById(sessionId)!.version).toBe(before);
  });

  it('全部題目都無人作答：每題 winner 皆為 null', async () => {
    await control('start');
    await control('end');
    const body = (await results(teacher)).body as { results: Array<{ winner: null }> };
    expect(body.results).toHaveLength(3);
    expect(body.results.every((r) => r.winner === null)).toBe(true);
  });
});
