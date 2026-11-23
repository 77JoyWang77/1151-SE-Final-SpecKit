import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PhaseError, checkEnd, checkStart } from '../domain/session.js';
import { GuidedNotesError } from '../guided-notes/gateway.js';
import { parseGuidedNotes } from '../guided-notes/select-sheet.js';
import type { Phase } from '../store/repositories.js';
import { commitChange } from '../sync/commit.js';
import { viewSubmissions } from '../domain/visibility-policy.js';
import type { QuestionInfo } from '../sync/event-bus.js';
import { buildState } from '../sync/state.js';
import { requireTeacher, sendError } from './auth.js';
import { asRecord } from './sessions.routes.js';

// 老師專屬操作（伺服器端授權，FR-010、SC-009）。
// T037：POST /import；T045：POST /start、POST /end。

export const SHEET_URL_MAX = 2048;

const IMPORT_PHASE_MESSAGE = '只能在「尚未開始」階段匯入題目。';

/** 匯入時讀取 Google 的錯誤 → 契約的錯誤代碼。訊息為固定文字，不轉傳 gateway 或 Google 的內部訊息。 */
function readErrorResponse(err: unknown): { error: string; message: string } {
  const code = err instanceof GuidedNotesError ? err.code : 'READ_FAILED';
  switch (code) {
    case 'NO_ACCESS':
      return {
        error: 'PERMISSION_DENIED',
        message: '系統沒有存取這份 Guided Notes 的權限，請將文件共用給系統的服務帳戶後再試。',
      };
    case 'INVALID_URL':
      return {
        error: 'SHEET_UNREADABLE',
        message: '無法開啟這個連結，請確認是 Google 試算表形式的 Guided Notes 連結。',
      };
    default:
      return { error: 'SHEET_UNREADABLE', message: '讀取 Guided Notes 失敗，請稍後再試。' };
  }
}

function validSheetUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (url.length === 0 || url.length > SHEET_URL_MAX) return null;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function registerTeacherRoutes(app: FastifyInstance): void {
  /**
   * 匯入 Guided Notes（FR-001～FR-004、FR-012、research D9）。
   * 階段在讀取 Google 之前先檢查一次（不允許匯入時不存取 Google），讀取完成後在寫入的交易內
   * 再檢查一次（讀取期間階段可能已被改變）；寫入題目、連結與 version +1 同一交易，
   * commit 之後才發布 questions 事件。任何失敗都不寫入、不發布。
   */
  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/import',
    { preHandler: requireTeacher },
    async (request, reply) => {
      const { sessionId } = request.auth!;

      const sheetUrl = validSheetUrl(asRecord(request.body).sheetUrl);
      if (!sheetUrl) {
        return sendError(
          reply,
          422,
          'VALIDATION_ERROR',
          `請提供有效的 Guided Notes 連結（最長 ${SHEET_URL_MAX} 字元）。`,
        );
      }

      if (app.repos.getSessionById(sessionId)!.phase !== 'NOT_STARTED') {
        return sendError(reply, 409, 'INVALID_PHASE', IMPORT_PHASE_MESSAGE);
      }

      let sheets;
      try {
        sheets = await app.gateway.read(sheetUrl);
      } catch (err) {
        const res = readErrorResponse(err);
        // 只記錄錯誤分類，不記錄連結、Google 原始回應或憑證資訊。
        request.log.warn({ error: res.error }, 'guided notes import failed');
        return sendError(reply, 422, res.error, res.message);
      }

      const parsed = parseGuidedNotes(sheets);
      if (!parsed.ok) return sendError(reply, 422, parsed.error, parsed.message);

      const questions: QuestionInfo[] = parsed.questions
        .map((q) => ({ number: q.number, blankCount: q.blankCount }))
        .sort((a, b) => a.number - b.number);

      try {
        commitChange(
          app,
          sessionId,
          { public: true },
          () => {
            if (app.repos.getSessionById(sessionId)!.phase !== 'NOT_STARTED') {
              throw new PhaseError('INVALID_PHASE', IMPORT_PHASE_MESSAGE);
            }
            app.repos.replaceQuestions(sessionId, sheetUrl, parsed.gid, parsed.questions);
          },
          (r) => ({
            kind: 'questions',
            questions,
            version: r.version,
            publicVersion: r.publicVersion,
          }),
        );
      } catch (err) {
        if (err instanceof PhaseError) return sendError(reply, 409, err.code, err.message);
        throw err;
      }

      return reply.code(200).send({ questions });
    },
  );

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
