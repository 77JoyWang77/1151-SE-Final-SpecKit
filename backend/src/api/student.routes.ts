import type { FastifyInstance } from 'fastify';
import { SubmissionError, validateSubmission } from '../domain/submission-policy.js';
import { mySubmissionsView } from '../domain/visibility-policy.js';
import { commitChange } from '../sync/commit.js';
import { requireStudent, sendError } from './auth.js';

// 學生專屬操作（T053）：POST /submissions，以組別為單位送出或修改答案。

export function registerStudentRoutes(app: FastifyInstance): void {
  // T062：學生檢視自己組別的提交（FR-022）。只含題號與答案，不含順位或序號；唯讀。
  app.get<{ Params: { code: string } }>(
    '/api/sessions/:code/my-submissions',
    { preHandler: requireStudent },
    async (request, reply) => {
      const { sessionId, groupNumber } = request.auth!;
      const mine = app.repos.listGroupSubmissions(sessionId, groupNumber!);
      return reply.code(200).send({ submissions: mySubmissionsView(mine, groupNumber!) });
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/submissions',
    { preHandler: requireStudent },
    async (request, reply) => {
      // 組別一律取自 token，絕不信任請求本文中的任何組別欄位。
      const { sessionId, groupNumber } = request.auth!;
      const body =
        typeof request.body === 'object' && request.body !== null && !Array.isArray(request.body)
          ? (request.body as Record<string, unknown>)
          : {};
      const question = body.question;
      if (typeof question !== 'number' || !Number.isInteger(question)) {
        return sendError(reply, 422, 'VALIDATION_ERROR', '題號必須是整數。');
      }

      let revised = false;
      try {
        // 階段檢查、驗證、upsert 與 version 遞增都在同一個 BEGIN IMMEDIATE 交易內：
        // 與「結束」互斥，結束生效之後不可能再有提交或修改被接受。
        commitChange(
          app,
          sessionId,
          { groupNumber: groupNumber! },
          (ctx) => {
            const session = app.repos.getSessionById(sessionId)!;
            const answers = validateSubmission({
              phase: session.phase,
              blankCount: app.repos.getBlankCount(sessionId, question),
              answers: body.answers,
            });
            const receivedAt = Date.now();
            revised = app.repos.upsertSubmission({
              sessionId,
              question,
              groupNumber: groupNumber!,
              answers,
              seq: ctx.version,
              receivedAt,
            });
            return { answers, seq: ctx.version, receivedAt };
          },
          (r) => ({
            kind: 'submission',
            question,
            groupNumber: groupNumber!,
            answers: r.result.answers,
            seq: r.result.seq,
            revised,
            receivedAt: r.result.receivedAt,
            version: r.version,
            publicVersion: r.publicVersion,
            ownVersion: r.ownVersion!,
          }),
        );
      } catch (err) {
        if (err instanceof SubmissionError) {
          return sendError(reply, err.status, err.code, err.message);
        }
        throw err;
      }
      // 不回傳順位或序號，避免洩漏他組資訊。
      return reply.code(revised ? 200 : 201).send({ accepted: true, revised });
    },
  );
}
