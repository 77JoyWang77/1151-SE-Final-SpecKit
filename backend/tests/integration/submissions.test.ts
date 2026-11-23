import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse } from '../helpers/sse-client.js';

// T049：POST /submissions（搶答、修改、鎖定、隔離、併發；quickstart V7、V8、V18）。

let app: FastifyInstance;
let base: string;
let sessionId: number;
let code: string;
let teacher: string;
let g1: string;
let g2: string;
let g3a: string;
let g3b: string;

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
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const submit = (token: string | undefined, question: number, answers: unknown) =>
  injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/submissions`,
    headers: token ? auth(token) : {},
    payload: { question, answers },
  });
const control = (path: 'start' | 'end') =>
  injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/${path}`,
    headers: auth(teacher),
  });
const state = (token: string) =>
  injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/state`,
    headers: auth(token),
  });
const session = () => app.repos.getSessionById(sessionId)!;
const rows = () => app.repos.listSubmissions(sessionId);

async function connect(token: string) {
  const t = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/events-ticket`,
    headers: auth(token),
  });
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
  g1 = issue('STUDENT', 1);
  g2 = issue('STUDENT', 2);
  g3a = issue('STUDENT', 3);
  g3b = issue('STUDENT', 3);
  addQuestion(1, 1);
  addQuestion(2, 3);
  await control('start');
});

afterEach(async () => {
  await app.close();
});

describe('首次送出與修改', () => {
  it('首次送出：201 {accepted, revised:false}；寫入一筆，seq 取自該交易內的新 version', async () => {
    const before = session().version;
    const res = await submit(g1, 1, ['答案甲']);
    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ accepted: true, revised: false });
    expect(session().version).toBe(before + 1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      question: 1,
      groupNumber: 1,
      answers: ['答案甲'],
      seq: before + 1,
    });
    expect(rows()[0]!.receivedAt).toBeGreaterThan(0);
  });

  it('修改：200 {revised:true}；整筆取代、只留一筆、換新的較大 seq', async () => {
    await submit(g1, 2, ['a', 'b', 'c']);
    const first = rows()[0]!.seq;
    const res = await submit(g1, 2, ['x', 'y', 'z']);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ accepted: true, revised: true });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.answers).toEqual(['x', 'y', 'z']);
    expect(rows()[0]!.seq).toBeGreaterThan(first);
  });

  it('相同內容重送仍視為修改，換新 seq', async () => {
    await submit(g1, 1, ['同']);
    const first = rows()[0]!.seq;
    const res = await submit(g1, 1, ['同']);
    expect(res.statusCode).toBe(200);
    expect(rows()[0]!.seq).toBeGreaterThan(first);
  });

  it('先送者修改後序號變大，可被後送者超越（勝者為有效 seq 最小者）', async () => {
    await submit(g1, 1, ['a']);
    await submit(g2, 1, ['b']);
    const winner = () => [...rows()].sort((x, y) => x.seq - y.seq)[0]!.groupNumber;
    expect(winner()).toBe(1);
    await submit(g1, 1, ['a2']);
    expect(winner()).toBe(2);
  });

  it('題組：整題一次送出，答案數量須等於 blankCount', async () => {
    expect((await submit(g1, 2, ['a', 'b', 'c'])).statusCode).toBe(201);
    expect(rows()[0]!.answers).toEqual(['a', 'b', 'c']);
  });

  it('同組多位成員：任一人送出都代表整組，只留一筆', async () => {
    expect((await submit(g3a, 1, ['由甲送'])).statusCode).toBe(201);
    expect((await submit(g3b, 1, ['由乙改'])).statusCode).toBe(200);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ groupNumber: 3, answers: ['由乙改'] });
  });

  it('答案去除前後空白後儲存', async () => {
    await submit(g1, 1, ['  內容  ']);
    expect(rows()[0]!.answers).toEqual(['內容']);
  });
});

describe('拒絕不改變既有資料', () => {
  async function expectUntouched(res: { statusCode: number }, status: number) {
    expect(res.statusCode).toBe(status);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ answers: ['原答案'], seq: original.seq });
    expect(session().version).toBe(original.version);
  }
  let original: { seq: number; version: number };

  beforeEach(async () => {
    await submit(g1, 1, ['原答案']);
    original = { seq: rows()[0]!.seq, version: session().version };
  });

  it('空白 → 422，原答案與 seq、version 不變', async () => {
    await expectUntouched(await submit(g1, 1, ['   ']), 422);
  });
  it('超長（201 字）→ 422', async () => {
    await expectUntouched(await submit(g1, 1, ['a'.repeat(201)]), 422);
  });
  it('答案數量不符 → 422', async () => {
    await expectUntouched(await submit(g1, 1, ['a', 'b']), 422);
  });
  it('題號不存在 → 404', async () => {
    await expectUntouched(await submit(g1, 99, ['a']), 404);
  });
  it('型別錯誤（answers 不是陣列、question 不是整數）→ 422', async () => {
    await expectUntouched(await submit(g1, 1, 'a'), 422);
    await expectUntouched(
      await injectAndValidate(app, {
        method: 'POST',
        url: `/api/sessions/${code}/submissions`,
        headers: auth(g1),
        payload: { question: '1', answers: ['a'] },
      }),
      422,
    );
  });
  it('結束後修改 → 409 INVALID_PHASE，答案與 seq 不變', async () => {
    await control('end');
    original.version = session().version;
    const res = await submit(g1, 1, ['想改']);
    expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
    await expectUntouched(res, 409);
  });
});

describe('階段與授權', () => {
  it('尚未開始 → 409 INVALID_PHASE，沒有任何資料寫入', async () => {
    const s2 = app.repos.createSession({
      code: 'BBBBBB',
      teacherPasswordHash: 'h',
      groupCount: 2,
      now: 1,
    });
    const t = generateToken();
    app.repos.insertToken({
      tokenHash: hashToken(t),
      sessionId: s2.id,
      role: 'STUDENT',
      groupNumber: 1,
      now: 1,
    });
    app.db
      .prepare(
        'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, 1, 0, ?, 1)',
      )
      .run(s2.id, JSON.stringify(['G5']));
    const res = await injectAndValidate(app, {
      method: 'POST',
      url: '/api/sessions/BBBBBB/submissions',
      headers: auth(t),
      payload: { question: 1, answers: ['a'] },
    });
    expect(res.statusCode).toBe(409);
    expect(app.repos.listSubmissions(s2.id)).toHaveLength(0);
  });

  it('老師 token → 403；沒有 token → 401；都不寫入', async () => {
    expect((await submit(teacher, 1, ['a'])).statusCode).toBe(403);
    expect((await submit(undefined, 1, ['a'])).statusCode).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it('組別以 token 為準：請求本文帶別組編號也不能代送', async () => {
    const res = await injectAndValidate(app, {
      method: 'POST',
      url: `/api/sessions/${code}/submissions`,
      headers: auth(g1),
      payload: { question: 1, answers: ['a'], groupNumber: 2, group: 2 },
    });
    expect(res.statusCode).toBe(201);
    expect(rows()[0]!.groupNumber).toBe(1);
  });
});

describe('版本、事件與資料隔離', () => {
  it('接受提交：老師 version +1、該組學生游標 +1、他組學生游標不變', async () => {
    const t0 = session().version;
    const c1 = app.repos.studentCursor(sessionId, 1);
    const c2 = app.repos.studentCursor(sessionId, 2);
    await submit(g1, 1, ['a']);
    expect(session().version).toBe(t0 + 1);
    expect(app.repos.studentCursor(sessionId, 1)).toBe(c1 + 1);
    expect(app.repos.studentCursor(sessionId, 2)).toBe(c2);
  });

  it('老師收到 submission（含 seq、revised）；同組學生收到 ack；他組學生收不到任何事件', async () => {
    const t = await connect(teacher);
    const own = await connect(g1);
    const own2 = await connect(g1); // 同組另一位成員
    const other = await connect(g2);

    await submit(g1, 1, ['第一版']);
    const te = (await t.next('submission'))!.json();
    expect(te).toMatchObject({ question: 1, groupNumber: 1, revised: false, answers: ['第一版'] });
    expect(typeof te.seq).toBe('number');
    for (const c of [own, own2]) {
      const ack = (await c.next('ack'))!.json();
      expect(ack).toMatchObject({ question: 1, answers: ['第一版'], revised: false });
      expect(ack).not.toHaveProperty('seq');
      expect(ack).not.toHaveProperty('groupNumber');
    }
    await other.expectSilence(150);

    await submit(g1, 1, ['第二版']);
    expect((await t.next('submission'))!.json()).toMatchObject({
      revised: true,
      answers: ['第二版'],
    });
    expect((await own2.next('ack'))!.json()).toMatchObject({ revised: true, answers: ['第二版'] });
    for (const c of [t, own, own2, other]) await c.close();
  });

  it('被拒絕的提交不推送任何事件', async () => {
    const t = await connect(teacher);
    const own = await connect(g1);
    await submit(g1, 1, ['   ']);
    await submit(g1, 99, ['a']);
    await t.expectSilence(150);
    await own.expectSilence(10);
    await t.close();
    await own.close();
  });

  it('學生端回應與狀態推算不出 seq 或他組提交次數', async () => {
    const before = (await state(g2)).body as { version: number };
    await submit(g1, 1, ['a']);
    await submit(g1, 1, ['b']);
    await submit(g3a, 1, ['c']);
    const afterBody = (await state(g2)).body as Record<string, unknown>;
    expect(afterBody.version).toBe(before.version); // 他組提交前後，游標不變
    expect(JSON.stringify(afterBody)).not.toContain('seq');
    expect(afterBody).not.toHaveProperty('submissions');
    expect(afterBody.mySubmissions).toEqual([]);

    const mine = (await state(g1)).body as { mySubmissions: unknown[] };
    expect(mine.mySubmissions).toEqual([{ question: 1, answers: ['b'] }]);
    expect(JSON.stringify(mine)).not.toContain('seq');
  });

  it('老師快照含最新答案與 seq；修改只留一筆', async () => {
    await submit(g1, 1, ['a']);
    await submit(g1, 1, ['b']);
    const snap = (await state(teacher)).body as {
      submissions: Array<{ question: number; groupNumber: number; answers: string[]; seq: number }>;
    };
    expect(snap.submissions).toHaveLength(1);
    expect(snap.submissions[0]).toMatchObject({ groupNumber: 1, answers: ['b'] });
  });

  it('重連後快照的答案與 seq 不變，也不補送成新提交', async () => {
    await submit(g1, 1, ['a']);
    const seq = rows()[0]!.seq;
    const c = await connect(g1);
    await c.expectSilence(150);
    expect(rows()[0]!.seq).toBe(seq);
    expect(
      ((await state(teacher)).body as { submissions: Array<{ seq: number }> }).submissions[0]!.seq,
    ).toBe(seq);
    await c.close();
  });
});

describe('併發', () => {
  it('同組多位成員同時對同一題重送：只留一筆、seq 不重複、最後被接受者為最終答案', async () => {
    const before = session().version;
    const tokens = [g3a, g3b, g3a, g3b, g3a, g3b];
    const results = await Promise.all(tokens.map((t, i) => submit(t, 1, [`v${i}`])));
    expect(results.every((r) => r.statusCode === 201 || r.statusCode === 200)).toBe(true);
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(1); // 只有一次是「首次」
    expect(rows()).toHaveLength(1);
    expect(session().version).toBe(before + tokens.length);
    // 最後被接受的提交取得最大的 version，且就是留下來的那一筆。
    expect(rows()[0]!.seq).toBe(session().version);
    const seqs = app.db.prepare('SELECT seq FROM submissions').all() as Array<{ seq: number }>;
    expect(new Set(seqs.map((s) => s.seq)).size).toBe(seqs.length);
  });

  it('各組同時送出：每筆 seq 唯一，且順序與 version 一致', async () => {
    const before = session().version;
    await Promise.all([g1, g2, g3a].map((t, i) => submit(t, 1, [`g${i}`])));
    const list = rows();
    expect(list).toHaveLength(3);
    expect(new Set(list.map((r) => r.seq)).size).toBe(3);
    expect(Math.max(...list.map((r) => r.seq))).toBe(before + 3);
  });

  it('結束與送出／修改交錯：end 生效之後沒有任何提交或修改被接受', async () => {
    const jobs: Array<Promise<{ statusCode: number }>> = [];
    for (let i = 0; i < 20; i++) {
      jobs.push(submit([g1, g2, g3a][i % 3]!, 1, [`n${i}`]));
      if (i === 8) jobs.push(control('end'));
    }
    const results = await Promise.all(jobs);
    const endRes = results.find(
      (r) => (r as { body?: { phase?: string } }).body?.phase === 'ENDED',
    ) as { statusCode: number; body: { version: number } } | undefined;
    expect(endRes?.statusCode).toBe(200);
    const endVersion = endRes!.body.version;
    // 任何被保留下來的提交，其 seq 都小於 end 的 version（end 之後沒有被接受的寫入）。
    for (const r of rows()) expect(r.seq).toBeLessThan(endVersion);
    expect(session().version).toBe(endVersion); // end 之後 version 不再變動
    expect(session().phase).toBe('ENDED');
    // 之後的送出與修改一律被拒。
    expect((await submit(g1, 1, ['太晚'])).statusCode).toBe(409);
    // 其餘狀態碼只可能是接受或階段拒絕。
    for (const r of results) expect([200, 201, 409]).toContain(r.statusCode);
  });
});
