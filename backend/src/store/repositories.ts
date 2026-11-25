import type { BlankLayout } from '../guided-notes/parser.js';
import type { Db } from './db.js';

export type Role = 'TEACHER' | 'STUDENT';
export type Phase = 'NOT_STARTED' | 'IN_PROGRESS' | 'ENDED';

export interface SessionRow {
  id: number;
  code: string;
  phase: Phase;
  teacherPasswordHash: string;
  groupCount: number;
  sheetUrl: string | null;
  createdAt: number;
  version: number;
  publicVersion: number;
}

export interface TokenRow {
  tokenHash: string;
  sessionId: number;
  role: Role;
  groupNumber: number | null;
  createdAt: number;
}

/** 版本遞增選項。version 恆 +1；public 另使 public_version +1；groupNumber 另使該組 own_version +1。 */
export interface BumpOptions {
  public?: boolean;
  groupNumber?: number;
}

/** fn 在交易內收到的內容：version 為本次遞增後的新值（可作為 submissions.seq）。 */
export interface BumpContext {
  version: number;
  publicVersion: number;
  ownVersion: number | undefined;
}

export interface BumpResult<T> extends BumpContext {
  result: T;
}

interface RawSession {
  id: number;
  code: string;
  phase: Phase;
  teacher_password_hash: string;
  group_count: number;
  sheet_url: string | null;
  created_at: number;
  version: number;
  public_version: number;
}

function toSession(r: RawSession): SessionRow {
  return {
    id: r.id,
    code: r.code,
    phase: r.phase,
    teacherPasswordHash: r.teacher_password_hash,
    groupCount: r.group_count,
    sheetUrl: r.sheet_url,
    createdAt: r.created_at,
    version: r.version,
    publicVersion: r.public_version,
  };
}

export interface QuestionRow {
  number: number;
  blankCount: number;
}

export interface SubmissionRow {
  question: number;
  groupNumber: number;
  answers: string[];
  seq: number;
  receivedAt: number;
}

export class Repositories {
  constructor(private readonly db: Db) {}

  /** 在單一讀取交易內執行 fn，使其中的多次查詢看到同一個一致的快照。 */
  readTransaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  listQuestions(sessionId: number): QuestionRow[] {
    return (
      this.db
        .prepare('SELECT number, blank_count FROM questions WHERE session_id = ? ORDER BY number')
        .all(sessionId) as Array<{ number: number; blank_count: number }>
    ).map((r) => ({ number: r.number, blankCount: r.blank_count }));
  }

  /** 題目所在工作表的 gid（匯入時記錄；同一活動的題目來自同一工作表）。尚未匯入時回 undefined。 */
  /** 匯入時判斷的作答格版面（依題號）；本欄位加入前匯入的題目不在結果中。 */
  getBlankLayouts(sessionId: number): Map<number, BlankLayout> {
    const rows = this.db
      .prepare(
        'SELECT number, blank_layout FROM questions WHERE session_id = ? AND blank_layout IS NOT NULL',
      )
      .all(sessionId) as Array<{ number: number; blank_layout: BlankLayout }>;
    return new Map(rows.map((r) => [r.number, r.blank_layout]));
  }

  getQuestionSheetGid(sessionId: number): number | undefined {
    const r = this.db
      .prepare('SELECT sheet_gid FROM questions WHERE session_id = ? LIMIT 1')
      .get(sessionId) as { sheet_gid: number } | undefined;
    return r?.sheet_gid;
  }

  /** 寫入階段；必須在 withVersionBump 的交易內呼叫（前置條件檢查與寫入同一個交易）。 */
  setPhase(sessionId: number, phase: Phase): void {
    this.db.prepare('UPDATE sessions SET phase = ? WHERE id = ?').run(phase, sessionId);
  }

  /** 題目的填空數；題號不存在回 undefined。 */
  getBlankCount(sessionId: number, questionNumber: number): number | undefined {
    const r = this.db
      .prepare('SELECT blank_count FROM questions WHERE session_id = ? AND number = ?')
      .get(sessionId, questionNumber) as { blank_count: number } | undefined;
    return r?.blank_count;
  }

  /**
   * 寫入或整筆取代同組同題的提交（只保留最新一筆）；回傳是否為修改（已存在舊答案）。
   * 必須在 withVersionBump 的交易內呼叫，seq 傳入該交易內的新 version。
   */
  upsertSubmission(args: {
    sessionId: number;
    question: number;
    groupNumber: number;
    answers: string[];
    seq: number;
    receivedAt: number;
  }): boolean {
    const existed = this.db
      .prepare(
        'SELECT 1 FROM submissions WHERE session_id = ? AND question_number = ? AND group_number = ?',
      )
      .get(args.sessionId, args.question, args.groupNumber);
    this.db
      .prepare(
        `INSERT INTO submissions (session_id, question_number, group_number, answers, seq, received_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (session_id, question_number, group_number)
         DO UPDATE SET answers = excluded.answers, seq = excluded.seq, received_at = excluded.received_at`,
      )
      .run(
        args.sessionId,
        args.question,
        args.groupNumber,
        JSON.stringify(args.answers),
        args.seq,
        args.receivedAt,
      );
    return existed !== undefined;
  }

  /**
   * 以新匯入的題目清單取代舊清單，並記錄連結（T037）。須在 withVersionBump 的交易內呼叫，
   * 確保「刪除舊題、寫入新題、更新連結、版本 +1」全部一起成功或一起回復。
   */
  replaceQuestions(
    sessionId: number,
    sheetUrl: string,
    sheetGid: number,
    questions: Array<{ number: number; blanks: string[]; layout: BlankLayout }>,
  ): void {
    this.db.prepare('DELETE FROM questions WHERE session_id = ?').run(sessionId);
    const insert = this.db.prepare(
      `INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count, blank_layout)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const q of questions) {
      insert.run(
        sessionId,
        q.number,
        sheetGid,
        JSON.stringify(q.blanks),
        q.blanks.length,
        q.layout,
      );
    }
    this.db.prepare('UPDATE sessions SET sheet_url = ? WHERE id = ?').run(sheetUrl, sessionId);
  }

  /** 全部組別的提交（僅供老師端；呼叫者負責授權）。 */
  listSubmissions(sessionId: number): SubmissionRow[] {
    return this.mapSubmissions(
      this.db
        .prepare(
          `SELECT question_number, group_number, answers, seq, received_at
           FROM submissions WHERE session_id = ? ORDER BY seq`,
        )
        .all(sessionId),
    );
  }

  /** 單一組別自己的提交（學生端只能取得自己組別）。 */
  listGroupSubmissions(sessionId: number, groupNumber: number): SubmissionRow[] {
    return this.mapSubmissions(
      this.db
        .prepare(
          `SELECT question_number, group_number, answers, seq, received_at
           FROM submissions WHERE session_id = ? AND group_number = ? ORDER BY question_number`,
        )
        .all(sessionId, groupNumber),
    );
  }

  private mapSubmissions(rows: unknown[]): SubmissionRow[] {
    return (
      rows as Array<{
        question_number: number;
        group_number: number;
        answers: string;
        seq: number;
        received_at: number;
      }>
    ).map((r) => ({
      question: r.question_number,
      groupNumber: r.group_number,
      answers: JSON.parse(r.answers) as string[],
      seq: r.seq,
      receivedAt: r.received_at,
    }));
  }

  createSession(input: {
    code: string;
    teacherPasswordHash: string;
    groupCount: number;
    now: number;
  }): SessionRow {
    const info = this.db
      .prepare(
        `INSERT INTO sessions (code, teacher_password_hash, group_count, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(input.code, input.teacherPasswordHash, input.groupCount, input.now);
    return this.getSessionById(Number(info.lastInsertRowid))!;
  }

  getSessionById(id: number): SessionRow | undefined {
    const r = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
      RawSession | undefined;
    return r && toSession(r);
  }

  getSessionByCode(code: string): SessionRow | undefined {
    const r = this.db.prepare('SELECT * FROM sessions WHERE code = ?').get(code) as
      RawSession | undefined;
    return r && toSession(r);
  }

  insertToken(input: {
    tokenHash: string;
    sessionId: number;
    role: Role;
    groupNumber: number | null;
    now: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO auth_tokens (token_hash, session_id, role, group_number, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.tokenHash, input.sessionId, input.role, input.groupNumber, input.now);
  }

  getToken(tokenHash: string): TokenRow | undefined {
    const r = this.db
      .prepare(
        'SELECT token_hash, session_id, role, group_number, created_at FROM auth_tokens WHERE token_hash = ?',
      )
      .get(tokenHash) as
      | {
          token_hash: string;
          session_id: number;
          role: Role;
          group_number: number | null;
          created_at: number;
        }
      | undefined;
    return (
      r && {
        tokenHash: r.token_hash,
        sessionId: r.session_id,
        role: r.role,
        groupNumber: r.group_number,
        createdAt: r.created_at,
      }
    );
  }

  /**
   * 學生同步游標 = public_version + 該組 own_version（讀取時推導）。
   * 只會因公開變更與自己組別的提交遞增，與他組提交、全域 version、seq 無關。
   */
  studentCursor(sessionId: number, groupNumber: number): number {
    const r = this.db
      .prepare(
        `SELECT s.public_version + COALESCE(g.own_version, 0) AS cursor
         FROM sessions s
         LEFT JOIN group_versions g ON g.session_id = s.id AND g.group_number = ?
         WHERE s.id = ?`,
      )
      .get(groupNumber, sessionId) as { cursor: number } | undefined;
    return r?.cursor ?? 0;
  }

  /**
   * 在單一資料庫交易內遞增版本並執行 fn。
   * - 只在交易成功 commit 後才回傳；fn 拋錯則整個交易回復，version 與計數都不變，錯誤原樣拋出。
   * - 函式內部絕不發布事件：發布由呼叫者在收到回傳值（已 commit）之後進行。
   * - fn 必須是同步函式（better-sqlite3 的交易不能跨 await）。
   */
  withVersionBump<T>(
    sessionId: number,
    opts: BumpOptions,
    fn: (ctx: BumpContext) => T,
  ): BumpResult<T> {
    const run = this.db.transaction((): BumpResult<T> => {
      const updated = this.db
        .prepare(
          `UPDATE sessions
           SET version = version + 1,
               public_version = public_version + ?
           WHERE id = ?
           RETURNING version, public_version`,
        )
        .get(opts.public ? 1 : 0, sessionId) as
        { version: number; public_version: number } | undefined;
      if (!updated) throw new Error(`session ${sessionId} not found`);

      let ownVersion: number | undefined;
      if (opts.groupNumber !== undefined) {
        const g = this.db
          .prepare(
            `INSERT INTO group_versions (session_id, group_number, own_version)
             VALUES (?, ?, 1)
             ON CONFLICT (session_id, group_number) DO UPDATE SET own_version = own_version + 1
             RETURNING own_version`,
          )
          .get(sessionId, opts.groupNumber) as { own_version: number };
        ownVersion = g.own_version;
      }

      const ctx: BumpContext = {
        version: updated.version,
        publicVersion: updated.public_version,
        ownVersion,
      };
      return { ...ctx, result: fn(ctx) };
    });
    return run.immediate();
  }
}
