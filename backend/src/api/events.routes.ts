import type { FastifyInstance } from 'fastify';
import { authenticate, sendError } from './auth.js';
import { TICKET_TTL_SECONDS } from '../sync/tickets.js';

// POST /events-ticket 與 GET /events?ticket=（T027、contracts/sse-events.md）。
// 日誌序列化器不記錄查詢字串（見 server.ts），票券不會進入日誌。

export function registerEventRoutes(app: FastifyInstance): void {
  // 以 Bearer 換取一次性票券；綁定原 token 的角色與組別。
  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/events-ticket',
    { preHandler: authenticate },
    async (request, reply) => {
      const auth = request.auth!;
      const ticket = app.tickets.issue({
        sessionId: auth.sessionId,
        role: auth.role,
        groupNumber: auth.groupNumber,
      });
      return reply.code(200).send({ ticket, expiresInSeconds: TICKET_TTL_SECONDS });
    },
  );

  // 以票券建立 SSE 連線；票券無效、逾期、已使用或屬於別的活動一律 401。
  app.get<{ Params: { code: string }; Querystring: { ticket?: string } }>(
    '/api/sessions/:code/events',
    async (request, reply) => {
      const binding = app.tickets.consume(request.query.ticket);
      const session = app.repos.getSessionByCode(request.params.code);
      if (!binding || !session || binding.sessionId !== session.id) {
        return sendError(reply, 401, 'UNAUTHORIZED', '票券無效、已逾期或已使用。');
      }

      reply.hijack();
      const raw = reply.raw;
      const conn = {
        sessionId: binding.sessionId,
        role: binding.role,
        groupNumber: binding.groupNumber,
        write: (chunk: string) => {
          if (raw.destroyed || raw.writableEnded) throw new Error('closed');
          raw.write(chunk);
        },
        end: () => raw.end(),
      };
      // 先登記連線，再送出標頭：客戶端看到 open 時，伺服器必定已開始轉發事件。
      app.hub.add(conn);
      raw.on('close', () => app.hub.remove(conn));
      raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      raw.write(': connected\n\n');
      return reply;
    },
  );
}
