import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PhaseError, checkEnd, checkStart } from '../domain/session.js';
import { GuidedNotesError } from '../guided-notes/gateway.js';
import { parseGuidedNotes } from '../guided-notes/select-sheet.js';
import type { Phase } from '../store/repositories.js';
import { commitChange } from '../sync/commit.js';
import { buildResults, viewSubmissions } from '../domain/visibility-policy.js';
import { planExport } from '../guided-notes/export-plan.js';
import type { QuestionInfo } from '../sync/event-bus.js';
import { buildResultsCsv } from '../domain/csv-export.js';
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
    case 'AUTH_FAILED':
      return {
        error: 'SHEET_UNREADABLE',
        message:
          '伺服器的 Google 憑證無效或未設定，無法讀取 Guided Notes；請管理者檢查 service account 金鑰。',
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

/**
 * 匯出時與 Google 互動失敗（重新讀取或寫入）→ 502 SHEETS_WRITE_FAILED（契約唯一的錯誤代碼），
 * 以訊息區分原因；皆可重試，重試不會造成重複或錯置（寫入為覆寫）。訊息為固定文字。
 */
function exportErrorMessage(err: unknown): string {
  const code = err instanceof GuidedNotesError ? err.code : 'WRITE_FAILED';
  switch (code) {
    case 'NO_ACCESS':
      return '系統沒有寫入這份 Guided Notes 的權限，請以「編輯者」身分共用給系統的服務帳戶後重試。';
    case 'AUTH_FAILED':
      return '伺服器的 Google 憑證無效或未設定，無法寫入 Guided Notes；請管理者檢查 service account 金鑰後重試。';
    case 'INVALID_URL':
      return '找不到原本的 Guided Notes，請確認文件仍存在後重試。';
    default:
      return '寫入 Guided Notes 失敗，請稍後重試。';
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
   * 匯出搶答成功答案至原 Guided Notes（T068；FR-005～FR-007、research D10、sequence-export）。
   * 階段須為 ENDED（終態，之後不會再有提交）。勝者與 GET /results 同一個函式計算。
   * 重新讀取並重新解析匯入時的工作表，依題號比對後以單一批次寫入；無法定位或填空數量不一致的題目
   * 整題不寫入並回報。只寫入 Google，本系統資料不變：不 bump version、不發布事件。
   */
  app.post<{ Params: { code: string } }>(
    '/api/sessions/:code/export',
    { preHandler: requireTeacher },
    async (request, reply) => {
      const { sessionId } = request.auth!;
      const source = app.repos.readTransaction(() => {
        const session = app.repos.getSessionById(sessionId)!;
        if (session.phase !== 'ENDED') return null;
        const numbers = app.repos.listQuestions(sessionId).map((q) => q.number);
        const { results } = buildResults(
          numbers.map((number) => ({ number })),
          app.repos.listSubmissions(sessionId),
          { role: 'TEACHER', groupNumber: null },
        );
        return {
          sheetUrl: session.sheetUrl,
          sheetGid: app.repos.getQuestionSheetGid(sessionId),
          layouts: app.repos.getBlankLayouts(sessionId),
          numbers,
          winners: results.flatMap((r) =>
            r.winner ? [{ question: r.question, answers: r.winner.answers }] : [],
          ),
        };
      });
      if (!source) {
        return sendError(reply, 409, 'INVALID_PHASE', '搶答結束後才能匯出。');
      }
      if (!source.sheetUrl || source.sheetGid === undefined) {
        return reply.code(200).send({ written: [], skipped: [] });
      }

      try {
        const sheets = await app.gateway.read(source.sheetUrl);
        const plan = planExport(
          sheets,
          source.sheetGid,
          source.numbers,
          source.winners,
          source.layouts,
        );
        // 任何一題在重新解析後找不到對應填空格（或填空數量對不上）→ 整份中止、零寫入，
        // 避免文件變成一半新一半舊（與 OpenSpec 組統一，2026-11-24）。
        const unlocatable = plan.skipped.filter((s) => s.reason === 'CELL_NOT_FOUND');
        if (unlocatable.length > 0) {
          const list = unlocatable.map((s) => `第 ${s.question} 題`).join('、');
          request.log.warn({ error: 'LAYOUT_CHANGED' }, 'guided notes export aborted');
          return sendError(
            reply,
            502,
            'SHEETS_WRITE_FAILED',
            `${list}在文件中找不到對應的填空格（文件版面可能已被修改）。為避免文件只更新一部分，本次沒有寫入任何內容；請確認文件版面後重試。`,
          );
        }
        // 沒有可寫入的題目時不呼叫 Google 寫入。
        if (plan.writes.length > 0) await app.gateway.writeCells(source.sheetUrl, plan.writes);
        return reply.code(200).send({ written: plan.written, skipped: plan.skipped });
      } catch (err) {
        // 只記錄錯誤分類，不記錄連結、Google 原始回應或憑證資訊。
        const code = err instanceof GuidedNotesError ? err.code : 'UNKNOWN';
        request.log.warn({ error: code }, 'guided notes export failed');
        return sendError(reply, 502, 'SHEETS_WRITE_FAILED', exportErrorMessage(err));
      }
    },
  );

  /**
   * 下載活動結果 CSV（T082；FR-026、FR-027）。僅限老師、僅限階段 ENDED；唯讀：
   * 不變更資料、不 bump version、不發布事件。階段與提交在同一個讀取交易中取得。
   */
  app.get<{ Params: { code: string } }>(
    '/api/sessions/:code/export.csv',
    { preHandler: requireTeacher },
    async (request, reply) => {
      const { sessionId } = request.auth!;
      const result = app.repos.readTransaction(() => {
        const session = app.repos.getSessionById(sessionId)!;
        if (session.phase !== 'ENDED') return null;
        return { code: session.code, csv: buildResultsCsv(app.repos.listSubmissions(sessionId)) };
      });
      if (!result) return sendError(reply, 409, 'INVALID_PHASE', '搶答結束後才能下載 CSV。');
      // 檔名取自資料庫中的活動代碼（只含英數字），不直接使用網址參數。
      return reply
        .code(200)
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="buzz-in-${result.code}-results.csv"`)
        .send(result.csv);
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
