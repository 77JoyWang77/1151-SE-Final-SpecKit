import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PhaseError, checkEnd, checkStart } from '../domain/session.js';
import type { Phase } from '../store/repositories.js';
import { commitChange } from '../sync/commit.js';
import { viewSubmissions } from '../domain/visibility-policy.js';
import { buildState } from '../sync/state.js';
import { requireTeacher, sendError } from './auth.js';

// 老師專屬操作（伺服器端授權，FR-010、SC-009）。T045：POST /start、POST /end。

export function registerTeacherRoutes(app: FastifyInstance): void {
  /**
   * 階段變更：前置條件檢查與寫入在同一個交易（BEGIN IMMEDIATE）內完成，
   * 失敗（階段不符、沒有題目）整個交易回復，version 不變、也不發布事件；
   * 成功時 commit 之後才發布 phase 事件。
   */
  function changePhase(decide: (phase: Phase, questionCount: number) => Phase) {
    return async (request: FastifyRequest<{ Params: { code: string } }>, reply: FastifyReply) => {
      const auth = request.auth!;
      try {
        commitChange(
          app,
          auth.sessionId,
          { public: true },
          () => {
            const session = app.repos.getSessionById(auth.sessionId)!;
            const next = decide(session.phase, app.repos.listQuestions(auth.sessionId).length);
            app.repos.setPhase(auth.sessionId, next);
            return next;
          },
          (r) => ({
            kind: 'phase',
            phase: r.result,
            version: r.version,
            publicVersion: r.publicVersion,
          }),
        );
      } catch (err) {
        if (err instanceof PhaseError) return sendError(reply, 409, err.code, err.message);
        throw err;
      }
      const session = app.repos.getSessionById(auth.sessionId)!;
      return reply.code(200).send(buildState(app.repos, session, auth));
    };
  }

  // T057：老師檢視全部提交（FR-019）。僅供畫面檢視，不是同步快照；唯讀，不改變 version。
  app.get<{ Params: { code: string }; Querystring: { question?: string; order?: string } }>(
    '/api/sessions/:code/submissions',
    { preHandler: requireTeacher },
    async (request, reply) => {
      const { question, order } = request.query;
      let questionFilter: number | undefined;
      if (question !== undefined) {
        if (!/^-?\d+$/.test(question)) {
          return sendError(reply, 422, 'VALIDATION_ERROR', '題號必須是整數。');
        }
        questionFilter = Number(question);
      }
      if (order !== undefined && order !== 'asc' && order !== 'desc') {
        return sendError(reply, 422, 'VALIDATION_ERROR', 'order 只能是 asc 或 desc。');
      }
      const all = app.repos.listSubmissions(request.auth!.sessionId);
      return reply.code(200).send({
        submissions: viewSubmissions(all, { question: questionFilter, order }),
      });
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/start',
    { preHandler: requireTeacher },
    changePhase((phase, count) => checkStart(phase, count)),
  );

  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/end',
    { preHandler: requireTeacher },
    changePhase((phase) => checkEnd(phase)),
  );
}
