import type { FastifyInstance } from 'fastify';
import {
  generateSessionCode,
  generateToken,
  hashPassword,
  hashToken,
  PASSWORD_MAX,
  validateTeacherPassword,
  verifyPassword,
} from '../domain/access.js';
import { authenticate, sendError } from './auth.js';
import { buildState } from '../sync/state.js';

// POST /api/sessions、POST /teacher-login、POST /join（T016，contracts/openapi.yaml）。

const CODE_PATTERN = /^[A-Z0-9]{6}$/;

export function asRecord(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Error &&
    'code' in err &&
    String((err as { code: unknown }).code).startsWith('SQLITE_CONSTRAINT')
  );
}

export function registerSessionRoutes(app: FastifyInstance): void {
  // 重新整理與 SSE 連線／重連後的唯一快照端點（FR-011、FR-024）：依角色過濾，學生只看得到自己組別。
  app.get<{ Params: { code: string } }>(
    '/api/sessions/:code/state',
    { preHandler: authenticate },
    async (request, reply) => {
      const auth = request.auth!;
      const session = app.repos.getSessionById(auth.sessionId)!;
      return reply.code(200).send(buildState(app.repos, session, auth));
    },
  );

  // 建立活動：驗證密碼與組數，回 6 碼活動代碼與老師 token。
  app.post('/api/sessions', async (request, reply) => {
    const body = asRecord(request.body);
    const { teacherPassword, groupCount } = body;

    const pw = validateTeacherPassword(teacherPassword);
    if (!pw.ok) return sendError(reply, 422, 'VALIDATION_ERROR', pw.message);
    if (
      typeof groupCount !== 'number' ||
      !Number.isInteger(groupCount) ||
      groupCount < 1 ||
      groupCount > 100
    ) {
      return sendError(reply, 422, 'VALIDATION_ERROR', '組數必須是 1 至 100 的整數。');
    }

    const passwordHash = await hashPassword(teacherPassword as string);
    const teacherToken = generateToken();
    const now = Date.now();

    // 活動代碼衝突時重試；活動與老師 token 在同一交易內建立。
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateSessionCode();
      try {
        app.db.transaction(() => {
          const session = app.repos.createSession({
            code,
            teacherPasswordHash: passwordHash,
            groupCount,
            now,
          });
          app.repos.insertToken({
            tokenHash: hashToken(teacherToken),
            sessionId: session.id,
            role: 'TEACHER',
            groupNumber: null,
            now,
          });
        })();
        return reply.code(201).send({ code, teacherToken });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw new Error('無法產生不重複的活動代碼');
  });

  // 老師以密碼取得 token。
  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/teacher-login',
    async (request, reply) => {
      const { code } = request.params;
      const session = CODE_PATTERN.test(code) ? app.repos.getSessionByCode(code) : undefined;
      if (!session) return sendError(reply, 404, 'NOT_FOUND', '找不到這個活動。');

      const { password } = asRecord(request.body);
      // 長度上限避免超長輸入造成雜湊運算負擔。
      if (
        typeof password !== 'string' ||
        password.length === 0 ||
        [...password].length > PASSWORD_MAX
      ) {
        return sendError(reply, 401, 'INVALID_PASSWORD', '密碼錯誤。');
      }
      if (!(await verifyPassword(password, session.teacherPasswordHash))) {
        return sendError(reply, 401, 'INVALID_PASSWORD', '密碼錯誤。');
      }

      const teacherToken = generateToken();
      app.repos.insertToken({
        tokenHash: hashToken(teacherToken),
        sessionId: session.id,
        role: 'TEACHER',
        groupNumber: null,
        now: Date.now(),
      });
      return reply.code(200).send({ teacherToken });
    },
  );

  // 學生以組別編號加入或重新進入：任何階段皆可（FR-028；ENDED 時只提供結果檢視）。
  app.post<{ Params: { code: string } }>('/api/sessions/:code/join', async (request, reply) => {
    const { code } = request.params;
    const session = CODE_PATTERN.test(code) ? app.repos.getSessionByCode(code) : undefined;
    if (!session) return sendError(reply, 404, 'NOT_FOUND', '找不到這個活動。');

    const { groupNumber } = asRecord(request.body);
    if (
      typeof groupNumber !== 'number' ||
      !Number.isInteger(groupNumber) ||
      groupNumber < 1 ||
      groupNumber > session.groupCount
    ) {
      return sendError(
        reply,
        422,
        'VALIDATION_ERROR',
        `組別編號必須是 1 至 ${session.groupCount} 的整數。`,
      );
    }

    const studentToken = generateToken();
    app.repos.insertToken({
      tokenHash: hashToken(studentToken),
      sessionId: session.id,
      role: 'STUDENT',
      groupNumber,
      now: Date.now(),
    });
    return reply.code(200).send({ studentToken, groupNumber });
  });
}
