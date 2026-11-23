import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { hashToken, verifyPassword } from '../../src/domain/access.js';
import { injectAndValidate } from './helpers.js';

// T016：POST /api/sessions、POST /teacher-login、POST /join。
// 涵蓋三個端點在契約中宣告的每一種狀態碼，並驗證回應 schema。

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' });
});

afterEach(async () => {
  await app.close();
});

const post = (url: string, payload: unknown) =>
  injectAndValidate(app, { method: 'POST', url, payload: payload as object });

async function createSession(groupCount = 5, password = 'secret-pass') {
  const res = await post('/api/sessions', { teacherPassword: password, groupCount });
  return res.body as { code: string; teacherToken: string };
}

describe('POST /api/sessions', () => {
  it('201：建立活動，回 6 碼代碼與老師 token；資料庫存的是雜湊而非明文', async () => {
    const res = await post('/api/sessions', { teacherPassword: 'secret-pass', groupCount: 5 });
    expect(res.statusCode).toBe(201);
    const body = res.body as { code: string; teacherToken: string };
    expect(body.code).toMatch(/^[A-Z0-9]{6}$/);

    const row = app.db.prepare('SELECT * FROM sessions WHERE code = ?').get(body.code) as {
      teacher_password_hash: string;
      group_count: number;
      phase: string;
    };
    expect(row.teacher_password_hash).not.toContain('secret-pass');
    expect(await verifyPassword('secret-pass', row.teacher_password_hash)).toBe(true);
    expect(row.group_count).toBe(5);
    expect(row.phase).toBe('NOT_STARTED');

    const tok = app.repos.getToken(hashToken(body.teacherToken));
    expect(tok).toMatchObject({ role: 'TEACHER', groupNumber: null });
  });

  it('兩次建立得到不同的活動代碼', async () => {
    const a = await createSession();
    const b = await createSession();
    expect(a.code).not.toBe(b.code);
  });

  it.each([
    ['密碼 5 字元', { teacherPassword: '12345', groupCount: 5 }],
    ['密碼 65 字元', { teacherPassword: 'a'.repeat(65), groupCount: 5 }],
    ['密碼全空白', { teacherPassword: '        ', groupCount: 5 }],
    ['組數 0', { teacherPassword: 'secret-pass', groupCount: 0 }],
    ['組數 101', { teacherPassword: 'secret-pass', groupCount: 101 }],
    ['組數非整數', { teacherPassword: 'secret-pass', groupCount: 2.5 }],
    ['組數為字串', { teacherPassword: 'secret-pass', groupCount: '5' }],
    ['缺少密碼', { groupCount: 5 }],
    ['缺少組數', { teacherPassword: 'secret-pass' }],
    ['密碼非字串', { teacherPassword: 123456, groupCount: 5 }],
  ])('422：%s，且不建立活動', async (_name, payload) => {
    const before = (app.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
    const res = await post('/api/sessions', payload);
    expect(res.statusCode).toBe(422);
    expect((app.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n).toBe(
      before,
    );
  });

  it('422：請求本文不是合法 JSON', async () => {
    const res = await injectAndValidate(app, {
      method: 'POST',
      url: '/api/sessions',
      headers: { 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(res.statusCode).toBe(422);
  });

  it('422 的錯誤訊息不得回顯密碼', async () => {
    const res = await post('/api/sessions', { teacherPassword: 'abc', groupCount: 5 });
    expect(res.raw).not.toContain('"abc"');
  });
});

describe('POST /api/sessions/{code}/teacher-login', () => {
  it('200：正確密碼取得新的老師 token（與建立時不同），舊 token 仍有效', async () => {
    const { code, teacherToken } = await createSession();
    const res = await post(`/api/sessions/${code}/teacher-login`, { password: 'secret-pass' });
    expect(res.statusCode).toBe(200);
    const { teacherToken: t2 } = res.body as { teacherToken: string };
    expect(t2).not.toBe(teacherToken);
    expect(app.repos.getToken(hashToken(t2))).toMatchObject({ role: 'TEACHER' });
    expect(app.repos.getToken(hashToken(teacherToken))).toBeDefined();
  });

  it('401：密碼錯誤，且不發出 token', async () => {
    const { code } = await createSession();
    const before = (app.db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get() as { n: number })
      .n;
    const res = await post(`/api/sessions/${code}/teacher-login`, { password: 'wrong-pass' });
    expect(res.statusCode).toBe(401);
    expect((app.db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get() as { n: number }).n).toBe(
      before,
    );
  });

  it('401：缺少密碼或型別錯誤也視為驗證失敗', async () => {
    const { code } = await createSession();
    expect((await post(`/api/sessions/${code}/teacher-login`, {})).statusCode).toBe(401);
    expect((await post(`/api/sessions/${code}/teacher-login`, { password: 123 })).statusCode).toBe(
      401,
    );
  });

  it('404：活動代碼不存在', async () => {
    const res = await post('/api/sessions/ZZZZZ9/teacher-login', { password: 'secret-pass' });
    expect(res.statusCode).toBe(404);
  });

  it('404：活動代碼格式不符也是 404', async () => {
    const res = await post('/api/sessions/abc/teacher-login', { password: 'secret-pass' });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/sessions/{code}/join', () => {
  it('200：加入成功，取得綁定該組別的學生 token', async () => {
    const { code } = await createSession(5);
    const res = await post(`/api/sessions/${code}/join`, { groupNumber: 3 });
    expect(res.statusCode).toBe(200);
    const body = res.body as { studentToken: string; groupNumber: number };
    expect(body.groupNumber).toBe(3);
    expect(app.repos.getToken(hashToken(body.studentToken))).toMatchObject({
      role: 'STUDENT',
      groupNumber: 3,
    });
  });

  it('同組再次加入（重新加入）取得新 token，兩個 token 都有效', async () => {
    const { code } = await createSession(5);
    const a = (await post(`/api/sessions/${code}/join`, { groupNumber: 2 })).body as {
      studentToken: string;
    };
    const b = (await post(`/api/sessions/${code}/join`, { groupNumber: 2 })).body as {
      studentToken: string;
    };
    expect(a.studentToken).not.toBe(b.studentToken);
    expect(app.repos.getToken(hashToken(a.studentToken))).toBeDefined();
    expect(app.repos.getToken(hashToken(b.studentToken))).toBeDefined();
  });

  it('階段為 ENDED 時任何人仍可加入（FR-028：只提供結果檢視）', async () => {
    const { code } = await createSession(5);
    app.db.prepare("UPDATE sessions SET phase = 'ENDED' WHERE code = ?").run(code);
    expect((await post(`/api/sessions/${code}/join`, { groupNumber: 1 })).statusCode).toBe(200);
  });

  it('組別可以剛好是 1 或 groupCount', async () => {
    const { code } = await createSession(7);
    expect((await post(`/api/sessions/${code}/join`, { groupNumber: 1 })).statusCode).toBe(200);
    expect((await post(`/api/sessions/${code}/join`, { groupNumber: 7 })).statusCode).toBe(200);
  });

  it.each([
    ['0', { groupNumber: 0 }],
    ['超出該活動組數', { groupNumber: 6 }],
    ['超過 100', { groupNumber: 101 }],
    ['負數', { groupNumber: -1 }],
    ['非整數', { groupNumber: 1.5 }],
    ['字串', { groupNumber: '2' }],
    ['缺少', {}],
  ])('422：組別 %s，且不發出 token', async (_n, payload) => {
    const { code } = await createSession(5);
    const before = (app.db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get() as { n: number })
      .n;
    const res = await post(`/api/sessions/${code}/join`, payload);
    expect(res.statusCode).toBe(422);
    expect((app.db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get() as { n: number }).n).toBe(
      before,
    );
  });

  it('404：活動代碼不存在', async () => {
    const res = await post('/api/sessions/ZZZZZ9/join', { groupNumber: 1 });
    expect(res.statusCode).toBe(404);
  });
});
