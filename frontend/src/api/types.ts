// 對應 contracts/openapi.yaml 的 components.schemas 與各端點回應。

export type Phase = 'NOT_STARTED' | 'IN_PROGRESS' | 'ENDED';
export type Role = 'TEACHER' | 'STUDENT';

/** 分頁目前的身分；絕不包含老師密碼。 */
export interface Identity {
  code: string;
  role: Role;
  token: string;
  /** 學生的組別；老師為 null。 */
  groupNumber: number | null;
}

export interface QuestionInfo {
  number: number;
  /** 該題填空數量；單題為 1，題組大於 1。 */
  blankCount: number;
}

export interface SubmissionView {
  question: number;
  groupNumber: number;
  answers: string[];
  /** 有效序號，越小越快；修改後會變大。 */
  seq: number;
  /** 伺服器最後一次接受的時間（毫秒），僅供顯示。 */
  receivedAt: number;
}

export interface MySubmission {
  question: number;
  answers: string[];
}

export interface SessionState {
  code: string;
  /** 該角色的同步游標：老師為全域版本號，學生為學生游標。 */
  version: number;
  phase: Phase;
  groupCount: number;
  questions: QuestionInfo[];
  /** 僅老師。 */
  submissions?: SubmissionView[];
  /** 僅學生，只含自己組別。 */
  mySubmissions?: MySubmission[];
  /**
   * 僅學生、只存在於本分頁（不是 API 欄位）：每題最後一次從伺服器（快照或 ack）得知答案時的學生游標。
   * 送出的成功回應較晚抵達時，用來判斷這題是否已被較新的提交取代；只比答案內容無法分辨
   * 「隊友改回原本答案」的情況。
   */
  myAnswerVersions?: Record<number, number>;
}

export interface QuestionResult {
  question: number;
  winner: { groupNumber: number; answers: string[] } | null;
}

export interface MyResult {
  question: number;
  answers: string[];
  rank: number;
}

export interface ResultsResponse {
  results: QuestionResult[];
  /** 僅學生。 */
  myResults?: MyResult[];
}

export interface ExportResponse {
  written: { question: number }[];
  skipped: { question: number; reason: 'NO_SUBMISSION' | 'CELL_NOT_FOUND' }[];
}
