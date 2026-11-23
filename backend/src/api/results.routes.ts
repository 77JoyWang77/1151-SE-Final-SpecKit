import type { FastifyInstance } from 'fastify';
import { buildResults } from '../domain/visibility-policy.js';
import { authenticate, sendError } from './auth.js';

// GET /results（T057）：老師與學生共用的唯一路由，只註冊一次；內容由 visibility-policy 決定。
// 僅限階段 ENDED，否則 403 RESULTS_NOT_AVAILABLE（FR-020、FR-029）。唯讀，不改變 version。

export function registerResultsRoutes(app: FastifyInstance): void {
  app.get<{ Params: { code: string } }>(
    '/api/sessions/:code/results',
    { preHandler: authenticate },
    async (request, reply) => {
      const auth = request.auth!;
      // 單一讀取交易：階段與提交取自同一個一致的快照。
      const view = app.repos.readTransaction(() => {
        const session = app.repos.getSessionById(auth.sessionId)!;
        if (session.phase !== 'ENDED') return undefined;
        return buildResults(
          app.repos.listQuestions(auth.sessionId).map((q) => ({ number: q.number })),
          app.repos.listSubmissions(auth.sessionId),
          { role: auth.role, groupNumber: auth.groupNumber },
        );
      });
      if (!view) {
        return sendError(reply, 403, 'RESULTS_NOT_AVAILABLE', '搶答結束後才能查看結果。');
      }
      return reply.code(200).send(view);
    },
  );
}
