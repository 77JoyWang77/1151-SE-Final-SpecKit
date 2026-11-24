// GuidedNotesGateway：唯一與 Google 接觸的邊界（plan.md、research D9／D10）。
// 解析器與匯出邏輯只依賴這個介面，因此可用 FakeGuidedNotesGateway 離線測試。

/** 合併範圍，沿用 Google GridRange 慣例：列與欄皆為 0 起算、結尾不含（exclusive）。 */
export interface CellMerge {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

/** 單一工作表的儲存格值（列優先；缺漏的儲存格為空字串或不存在）與合併範圍。 */
export interface SheetData {
  gid: number;
  title: string;
  values: string[][];
  merges: CellMerge[];
}

/** 要寫入的單一儲存格：A1 表示法（不含工作表名稱），以純文字寫入，絕不當公式（FR-006）。 */
export interface CellWrite {
  gid: number;
  cell: string;
  value: string;
}

export type GuidedNotesErrorCode =
  | 'INVALID_URL' // 無效連結
  | 'NO_ACCESS' // 無權存取
  | 'READ_FAILED' // 讀取失敗
  | 'AUTH_FAILED' // 伺服器的 Google 憑證未設定、格式錯誤、已失效或被撤銷
  | 'WRITE_FAILED'; // 寫入失敗（可重試）

export class GuidedNotesError extends Error {
  constructor(
    public readonly code: GuidedNotesErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'GuidedNotesError';
  }
}

export interface GuidedNotesGateway {
  /** 讀取試算表網址對應的全部工作表。失敗時拋出 GuidedNotesError。 */
  read(sheetUrl: string): Promise<SheetData[]>;
  /**
   * 以單一批次請求把所有儲存格以純文字（RAW）寫入。
   * 重複寫入相同內容須為冪等；失敗時須不留下部分寫入，且可重試。
   */
  writeCells(sheetUrl: string, writes: CellWrite[]): Promise<void>;
}
