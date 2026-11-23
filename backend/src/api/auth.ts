import type { FastifyReply, FastifyRequest } from 'fastify';
import { hashToken, isStudent, isTeacher, type AuthContext } from '../domain/access.js';
import type { Db } from '../store/db.js';
import type { GuidedNotesGateway } from '../guided-notes/gateway.js';
import type { Repositories } from '../store/repositories.js';
import type { EventBus } from '../sync/event-bus.js';
import type { SseHub } from '../sync/sse-hub.js';
import type { TicketStore } from '../sync/tickets.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** 通過驗證後注入：{ sessionId, role, groupNumber }。 */
    auth?: AuthContext;
  }
  interface FastifyInstance {
    db: Db;
    repos: Repositories;
    bus: EventBus;
    hub: SseHub;
    tickets: TicketStore;
    gateway: GuidedNotesGateway;
  }
}

export function sendError(
  reply: FastifyReply,
  status: number,
  error: string,
  message: string,
): FastifyReply {
  return reply.code(status).send({ error, message });
}

// 只認 Authorization 標頭；token 不從網址或本文讀取（避免出現在日誌、歷史紀錄）。
const BEARER = /^Bearer ([A-Za-z0-9_-]+)$/i;

/**
 * 解析 `Authorization: Bearer`，注入 request.auth。
 * - 缺少、格式不符或不存在的 token → 401
 * - 路徑中的活動代碼不存在 → 404（已通過 token 驗證後才回，不向未登入者洩漏活動是否存在）
 * - token 屬於另一個活動 → 401（憑證對此資源無效，不透露活動存在）
 */
export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  const header = request.headers.authorization;
  const match = typeof header === 'string' ? BEARER.exec(header) : null;
  if (!match) return sendError(reply, 401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');

  const repos = request.server.repos;
  const token = repos.getToken(hashToken(match[1]!));
  if (!token) return sendError(reply, 401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');

  const code = (request.params as { code?: string } | undefined)?.code;
  if (code !== undefined) {
    const session = repos.getSessionByCode(code);
    if (!session) return sendError(reply, 404, 'NOT_FOUND', '找不到這個活動。');
    if (session.id !== token.sessionId)
      return sendError(reply, 401, 'UNAUTHORIZED', '缺少或無效的身分憑證。');
  }

  request.auth = { sessionId: token.sessionId, role: token.role, groupNumber: token.groupNumber };
  return undefined;
}

/** 老師專屬操作的授權（伺服器端強制，FR-010、SC-009）：未驗證 401、非老師 403。 */
export async function requireTeacher(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  const failed = await authenticate(request, reply);
  if (failed) return failed;
  if (!isTeacher(request.auth))
    return sendError(reply, 403, 'FORBIDDEN', '只有老師可以執行這個操作。');
  return undefined;
}

/** 學生專屬操作的授權：未驗證 401、非學生 403。 */
export async function requireStudent(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  const failed = await authenticate(request, reply);
  if (failed) return failed;
  if (!isStudent(request.auth))
    return sendError(reply, 403, 'FORBIDDEN', '只有學生可以執行這個操作。');
  return undefined;
}
