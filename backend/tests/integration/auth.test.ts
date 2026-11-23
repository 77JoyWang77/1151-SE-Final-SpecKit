import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { requireStudent, requireTeacher } from '../../src/api/auth.js';
import { generateToken, hashToken } from '../../src/domain/access.js';

// T012：API preHandler。解析 Authorization: Bearer，注入 { sessionId, role, groupNumber }，
// 提供 requireTeacher / requireStudent，失敗回 401 / 403（SC-009）。

let app: FastifyInstance;
let sessionId: number;
let otherSessionId: number;
let teacherToken: string;
let studentToken: string;
let otherTeacherToken: string;

function issue(sid: number, role: 'TEACHER' | 'STUDENT', groupNumber: number | null): string {
  const token = generateToken();
  app.repos.insertToken({ tokenHash: hashToken(token), sessionId: sid, role, groupNumber, now: 1 });
  return token;
}

beforeEach(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' });
  app.get('/t/:code/teacher-only', { preHandler: requireTeacher }, async (req) => ({
    auth: req.auth,
  }));
  app.get('/t/:code/student-only', { preHandler: requireStudent }, async (req) => ({
    auth: req.auth,
  }));
  sessionId = app.repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  }).id;
  otherSessionId = app.repos.createSession({
    code: 'BBBBBB',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  }).id;
  teacherToken = issue(sessionId, 'TEACHER', null);
  studentToken = issue(sessionId, 'STUDENT', 3);
  otherTeacherToken = issue(otherSessionId, 'TEACHER', null);
});

afterEach(async () => {
  await app.close();
});

function get(url: string, authorization?: string) {
  return app.inject({ method: 'GET', url, headers: authorization ? { authorization } : {} });
}

describe('requireTeacher / requireStudent (T012)', () => {
  it('沒有 Authorization 標頭 → 401，且回應含 error 與 message', async () => {
    const res = await get('/t/AAAAAA/teacher-only');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: expect.any(String), message: expect.any(String) });
  });

  it.each(['Basic abc', 'Bearer', 'Bearer ', 'bearer x y', 'Token abc'])(
    '格式不符的標頭 %j → 401',
    async (h) => {
      expect((await get('/t/AAAAAA/teacher-only', h)).statusCode).toBe(401);
    },
  );

  it('不存在的 token → 401', async () => {
    expect((await get('/t/AAAAAA/teacher-only', 'Bearer nope')).statusCode).toBe(401);
  });

  it('老師 token 通過 requireTeacher，並注入 { sessionId, role, groupNumber }', async () => {
    const res = await get('/t/AAAAAA/teacher-only', `Bearer ${teacherToken}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ auth: { sessionId, role: 'TEACHER', groupNumber: null } });
  });

  it('學生 token 呼叫老師專屬路由 → 403（SC-009）', async () => {
    const res = await get('/t/AAAAAA/teacher-only', `Bearer ${studentToken}`);
    expect(res.statusCode).toBe(403);
  });

  it('學生 token 通過 requireStudent，並注入組別', async () => {
    const res = await get('/t/AAAAAA/student-only', `Bearer ${studentToken}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ auth: { sessionId, role: 'STUDENT', groupNumber: 3 } });
  });

  it('老師 token 呼叫學生專屬路由 → 403', async () => {
    expect((await get('/t/AAAAAA/student-only', `Bearer ${teacherToken}`)).statusCode).toBe(403);
  });

  it('別的活動的老師 token 不能操作這個活動（跨活動隔離）→ 401', async () => {
    const res = await get('/t/AAAAAA/teacher-only', `Bearer ${otherTeacherToken}`);
    expect(res.statusCode).toBe(401);
  });

  it('活動代碼不存在 → 404（已通過驗證才回 404，不洩漏活動是否存在給未登入者）', async () => {
    expect((await get('/t/ZZZZZZ/teacher-only', `Bearer ${teacherToken}`)).statusCode).toBe(404);
    expect((await get('/t/ZZZZZZ/teacher-only')).statusCode).toBe(401);
  });

  it('資料庫只存 token 的雜湊：原始 token 不出現在任何資料表', () => {
    const rows = app.db.prepare('SELECT token_hash FROM auth_tokens').all() as Array<{
      token_hash: string;
    }>;
    for (const r of rows) {
      expect(r.token_hash).not.toBe(teacherToken);
      expect(r.token_hash).not.toBe(studentToken);
    }
    expect(rows.map((r) => r.token_hash)).toContain(hashToken(teacherToken));
  });

  it('只認 Authorization 標頭：token 放在查詢字串無效', async () => {
    expect((await get(`/t/AAAAAA/teacher-only?token=${teacherToken}`)).statusCode).toBe(401);
  });
});
