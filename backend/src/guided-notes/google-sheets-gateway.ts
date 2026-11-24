import fs from 'node:fs';
import type { sheets_v4 } from 'googleapis';
import {
  GuidedNotesError,
  type CellMerge,
  type CellWrite,
  type GuidedNotesGateway,
  type SheetData,
} from './gateway.js';

// 真實的 Google Sheets gateway（T036：讀取部分；寫入屬 US6）。research D9、D10、FR-001。
//
// 以 service account 直接讀取線上試算表（不下載檔案），一次取得所有工作表的儲存格顯示值與合併範圍。
// 錯誤只分類成 GuidedNotesError，不把 Google 的原始回應、憑證內容或試算表網址往外傳。

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

/** 只取解析需要的欄位：工作表識別、合併範圍、各儲存格的顯示值。 */
const READ_FIELDS =
  'sheets(properties(sheetId,title),merges,data(startRow,startColumn,rowData(values(formattedValue))))';

export interface ServiceAccount {
  email: string;
  key: string;
}

/**
 * 讀取 service account 金鑰檔，只取出 email 與私鑰。
 * 檔案不存在、不是合法 JSON 或不是 service account 時回 AUTH_FAILED；
 * 錯誤訊息為固定文字，絕不包含檔案內容或路徑。
 */
export function loadServiceAccount(credentialsPath: string): ServiceAccount {
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
  } catch {
    throw new GuidedNotesError('AUTH_FAILED', '伺服器的 Google 憑證無法讀取。');
  }
  const j = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
  if (
    j.type !== 'service_account' ||
    typeof j.client_email !== 'string' ||
    typeof j.private_key !== 'string' ||
    j.client_email === '' ||
    j.private_key === ''
  ) {
    throw new GuidedNotesError('AUTH_FAILED', '伺服器的 Google 憑證格式不正確。');
  }
  return { email: j.client_email, key: j.private_key };
}

/**
 * 以 service account 建立 Sheets 用戶端。直接建構 JWT 用戶端，而不是把金鑰檔路徑或內容交給
 * GoogleAuth（`keyFile`／`credentials` 選項已被 google-auth-library 標為 deprecated）。
 * googleapis 延遲載入：體積大，且只有真正連 Google 時才需要。
 */
export async function createSheetsClient(account: ServiceAccount): Promise<sheets_v4.Sheets> {
  const { google } = await import('googleapis');
  const auth = new google.auth.JWT({ email: account.email, key: account.key, scopes: SCOPES });
  return google.sheets({ version: 'v4', auth });
}

/** 從試算表網址取出 spreadsheetId；不是 Google 試算表網址時回 null。 */
export function spreadsheetIdFromUrl(sheetUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(sheetUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;
  const m = /^\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname);
  return m ? m[1]! : null;
}

/** Google API 的 Sheet → SheetData（值為顯示文字；合併範圍沿用 0 起算、結尾不含）。 */
export function toSheetData(sheet: sheets_v4.Schema$Sheet): SheetData {
  const values: string[][] = [];
  for (const grid of sheet.data ?? []) {
    const row0 = grid.startRow ?? 0;
    const col0 = grid.startColumn ?? 0;
    (grid.rowData ?? []).forEach((rowData, i) => {
      const r = row0 + i;
      while (values.length <= r) values.push([]);
      const line = values[r]!;
      (rowData.values ?? []).forEach((cell, j) => {
        const c = col0 + j;
        while (line.length <= c) line.push('');
        line[c] = cell.formattedValue ?? '';
      });
    });
  }

  const merges: CellMerge[] = (sheet.merges ?? []).map((m) => ({
    startRow: m.startRowIndex ?? 0,
    endRow: m.endRowIndex ?? 0,
    startCol: m.startColumnIndex ?? 0,
    endCol: m.endColumnIndex ?? 0,
  }));

  return {
    gid: sheet.properties?.sheetId ?? 0,
    title: sheet.properties?.title ?? '',
    values,
    merges,
  };
}

function httpStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  for (const s of [e.response?.status, e.status, e.code]) {
    if (typeof s === 'number') return s;
    if (typeof s === 'string' && /^\d{3}$/.test(s)) return Number(s);
  }
  return undefined;
}

const OAUTH_ERRORS = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client']);

/**
 * 是否為伺服器憑證的問題（OAuth token 交換失敗），而非試算表本身的問題。
 * 實測：金鑰被刪除或帳號不存在時，Google 以 400 invalid_grant 回應 oauth2.googleapis.com/token；
 * 這類錯誤若只看狀態碼，會被誤判成「連結無效」或「無權存取」。
 */
export function isCredentialError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { response?: { data?: unknown }; config?: { url?: unknown } };
  const data = e.response?.data as { error?: unknown } | undefined;
  if (typeof data?.error === 'string' && OAUTH_ERRORS.has(data.error)) return true;
  return typeof e.config?.url === 'string' && e.config.url.includes('oauth2.googleapis.com/token');
}

const credentialError = () =>
  new GuidedNotesError(
    'AUTH_FAILED',
    '伺服器的 Google 憑證無效或已被撤銷，請管理者檢查 service account 金鑰。',
  );

/** Google API 錯誤 → 憑證問題／無效連結／無權存取／讀取失敗。訊息為固定文字，不含原始回應。 */
export function classifyReadError(err: unknown): GuidedNotesError {
  if (err instanceof GuidedNotesError) return err;
  if (isCredentialError(err)) return credentialError();
  const status = httpStatus(err);
  if (status === 404 || status === 400) {
    return new GuidedNotesError('INVALID_URL', '找不到這份 Guided Notes，請確認連結是否正確。');
  }
  if (status === 401 || status === 403) {
    return new GuidedNotesError(
      'NO_ACCESS',
      '系統沒有存取這份 Guided Notes 的權限，請將文件共用給系統的服務帳戶。',
    );
  }
  return new GuidedNotesError('READ_FAILED', '讀取 Guided Notes 失敗，請稍後再試。');
}

/** 寫入時的 Google API 錯誤 → 無效連結／無權存取／寫入失敗（可重試）。訊息為固定文字。 */
export function classifyWriteError(err: unknown): GuidedNotesError {
  if (err instanceof GuidedNotesError) return err;
  if (isCredentialError(err)) return credentialError();
  const status = httpStatus(err);
  if (status === 404) {
    return new GuidedNotesError('INVALID_URL', '找不到這份 Guided Notes，請確認連結是否正確。');
  }
  if (status === 401 || status === 403) {
    return new GuidedNotesError(
      'NO_ACCESS',
      '系統沒有寫入這份 Guided Notes 的權限，請以「編輯者」身分共用給系統的服務帳戶。',
    );
  }
  return new GuidedNotesError('WRITE_FAILED', '寫入 Guided Notes 失敗，請稍後重試。');
}

/** A1 表示法的工作表名稱一律加單引號，名稱內的單引號以兩個單引號跳脫。 */
export function quoteSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export class GoogleSheetsGateway implements GuidedNotesGateway {
  private client: sheets_v4.Sheets | undefined;

  /**
   * @param credentialsPath service account 金鑰檔路徑（來自 GOOGLE_APPLICATION_CREDENTIALS，不 commit）。
   * @param client 測試用：注入假的 Sheets 用戶端，不接觸網路。
   */
  constructor(
    private readonly credentialsPath: string | undefined,
    client?: sheets_v4.Sheets,
  ) {
    this.client = client;
  }

  private async api(): Promise<sheets_v4.Sheets> {
    if (this.client) return this.client;
    if (!this.credentialsPath) {
      throw new GuidedNotesError('AUTH_FAILED', '伺服器尚未設定 Google 憑證。');
    }
    this.client = await createSheetsClient(loadServiceAccount(this.credentialsPath));
    return this.client;
  }

  async read(sheetUrl: string): Promise<SheetData[]> {
    const spreadsheetId = spreadsheetIdFromUrl(sheetUrl);
    if (!spreadsheetId) {
      throw new GuidedNotesError('INVALID_URL', '這不是 Google 試算表的連結。');
    }
    const api = await this.api();
    let res: { data: sheets_v4.Schema$Spreadsheet };
    try {
      res = await api.spreadsheets.get({
        spreadsheetId,
        includeGridData: true,
        fields: READ_FIELDS,
      });
    } catch (err) {
      throw classifyReadError(err);
    }
    return (res.data.sheets ?? []).map(toSheetData);
  }

  /**
   * 匯出（T067，research D10）：以單一 values.batchUpdate、valueInputOption RAW 寫入各填空錨點，
   * `=`、`+`、`-`、`@` 開頭的答案以純文字保存，不會被當成公式（FR-006）。
   * 對同一儲存格覆寫相同內容為冪等操作（FR-007）；單一請求由 Google 整批套用。
   */
  async writeCells(sheetUrl: string, writes: CellWrite[]): Promise<void> {
    if (writes.length === 0) return;
    const spreadsheetId = spreadsheetIdFromUrl(sheetUrl);
    if (!spreadsheetId) {
      throw new GuidedNotesError('INVALID_URL', '這不是 Google 試算表的連結。');
    }
    const api = await this.api();
    try {
      // A1 範圍需要工作表名稱；CellWrite 只帶 gid，先查出 gid → 名稱。
      const meta = await api.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets(properties(sheetId,title))',
      });
      const titles = new Map(
        (meta.data.sheets ?? []).map((s) => [
          s.properties?.sheetId ?? 0,
          s.properties?.title ?? '',
        ]),
      );
      const data = writes.map((w) => {
        const title = titles.get(w.gid);
        if (title === undefined) {
          throw new GuidedNotesError('WRITE_FAILED', '找不到要寫入的工作表，文件可能已被修改。');
        }
        return { range: `${quoteSheetTitle(title)}!${w.cell}`, values: [[w.value]] };
      });
      await api.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: { valueInputOption: 'RAW', data },
      });
    } catch (err) {
      throw classifyWriteError(err);
    }
  }
}
