import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { sheets_v4 } from 'googleapis';
import { GuidedNotesError } from '../../src/guided-notes/gateway.js';
import {
  classifyReadError,
  classifyWriteError,
  createSheetsClient,
  GoogleSheetsGateway,
  loadServiceAccount,
  quoteSheetTitle,
  spreadsheetIdFromUrl,
  toSheetData,
} from '../../src/guided-notes/google-sheets-gateway.js';
import { parse } from '../../src/guided-notes/parser.js';

// T036：GoogleSheetsGateway 的讀取部分。以假的 Sheets 用戶端離線測試，不接觸網路；
// 真實 Google Sheets 的讀取由 T039（sheets-smoke）驗證。

const URL_OK = 'https://docs.google.com/spreadsheets/d/1AbC-d_E2/edit#gid=0';

/** 只實作 spreadsheets.get 的假用戶端，並記錄呼叫參數。 */
function fakeClient(get: (params: unknown) => Promise<{ data: sheets_v4.Schema$Spreadsheet }>) {
  const calls: unknown[] = [];
  const client = {
    spreadsheets: {
      get: (params: unknown) => {
        calls.push(params);
        return get(params);
      },
    },
  } as unknown as sheets_v4.Sheets;
  return { client, calls };
}

const cells = (...xs: Array<string | undefined>) => ({
  values: xs.map((formattedValue) => (formattedValue === undefined ? {} : { formattedValue })),
});

describe('spreadsheetIdFromUrl', () => {
  it.each([
    ['https://docs.google.com/spreadsheets/d/1AbC-d_E2/edit#gid=0', '1AbC-d_E2'],
    ['https://docs.google.com/spreadsheets/d/1AbC-d_E2/edit?usp=sharing', '1AbC-d_E2'],
    ['https://docs.google.com/spreadsheets/d/1AbC-d_E2', '1AbC-d_E2'],
  ])('%s → %s', (url, id) => {
    expect(spreadsheetIdFromUrl(url)).toBe(id);
  });

  it.each([
    'not a url',
    'http://docs.google.com/spreadsheets/d/1AbC/edit',
    'https://evil.example.com/spreadsheets/d/1AbC/edit',
    'https://docs.google.com/document/d/1AbC/edit',
    'https://docs.google.com/spreadsheets/u/0/',
  ])('非 Google 試算表連結 → null：%s', (url) => {
    expect(spreadsheetIdFromUrl(url)).toBeNull();
  });
});

describe('toSheetData', () => {
  it('轉為顯示值與 0 起算、結尾不含的合併範圍；缺漏的儲存格為空字串', () => {
    const sheet = toSheetData({
      properties: { sheetId: 123, title: '學習單' },
      merges: [
        { sheetId: 123, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 2, endColumnIndex: 4 },
      ],
      data: [
        {
          rowData: [cells('', '題號', undefined, '作答'), {}, cells(undefined, '1', 'Q1')],
        },
      ],
    });
    expect(sheet.gid).toBe(123);
    expect(sheet.title).toBe('學習單');
    expect(sheet.values).toEqual([['', '題號', '', '作答'], [], ['', '1', 'Q1']]);
    expect(sheet.merges).toEqual([{ startRow: 1, endRow: 2, startCol: 2, endCol: 4 }]);
  });

  it('GridData 帶起始列欄時，值放到正確位置', () => {
    const sheet = toSheetData({
      properties: { sheetId: 0 },
      data: [{ startRow: 2, startColumn: 1, rowData: [cells('題號', '作答')] }],
    });
    expect(sheet.values).toEqual([[], [], ['', '題號', '作答']]);
  });

  it('轉換結果可直接交給解析器', () => {
    const sheet = toSheetData({
      properties: { sheetId: 5 },
      merges: [
        { startRowIndex: 1, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 1 },
        { startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 3 },
        { startRowIndex: 2, endRowIndex: 3, startColumnIndex: 1, endColumnIndex: 3 },
      ],
      data: [{ rowData: [cells('題號', '作答'), cells('1'), cells()] }],
    });
    expect(parse(sheet.values, sheet.merges)).toEqual({
      ok: true,
      questions: [{ number: 1, blanks: ['B2', 'B3'], blankCount: 2, layout: 'shared' }],
    });
  });
});

describe('classifyReadError', () => {
  it.each([
    [{ response: { status: 404 } }, 'INVALID_URL'],
    [{ status: 400 }, 'INVALID_URL'],
    [{ code: 403 }, 'NO_ACCESS'],
    [{ code: '401' }, 'NO_ACCESS'],
    [{ response: { status: 500 } }, 'READ_FAILED'],
    [new Error('ECONNRESET'), 'READ_FAILED'],
    ['weird', 'READ_FAILED'],
  ])('%j → %s', (err, code) => {
    expect(classifyReadError(err).code).toBe(code);
  });

  it('訊息為固定文字，不含 Google 原始回應', () => {
    const err = classifyReadError({
      response: { status: 403, data: 'caller does not have permission: sa@proj.iam' },
    });
    expect(err.message).not.toContain('sa@proj.iam');
  });
});

describe('GoogleSheetsGateway.read', () => {
  it('以 spreadsheetId 一次讀取所有工作表的格線資料與合併範圍', async () => {
    const { client, calls } = fakeClient(async () => ({
      data: {
        sheets: [
          { properties: { sheetId: 1, title: '說明' }, data: [{ rowData: [cells('說明')] }] },
          { properties: { sheetId: 2, title: '學習單' }, data: [{ rowData: [cells('題號')] }] },
        ],
      },
    }));
    const sheets = await new GoogleSheetsGateway(undefined, client).read(URL_OK);
    expect(sheets.map((s) => [s.gid, s.title])).toEqual([
      [1, '說明'],
      [2, '學習單'],
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ spreadsheetId: '1AbC-d_E2', includeGridData: true });
    expect((calls[0] as { fields: string }).fields).toContain('merges');
  });

  it('非 Google 試算表連結 → INVALID_URL，且不呼叫 API', async () => {
    const { client, calls } = fakeClient(async () => ({ data: {} }));
    const read = new GoogleSheetsGateway(undefined, client).read('https://example.com/sheet');
    await expect(read).rejects.toMatchObject({ code: 'INVALID_URL' });
    expect(calls).toHaveLength(0);
  });

  it('API 回 403 → NO_ACCESS', async () => {
    const { client } = fakeClient(async () => {
      throw Object.assign(new Error('forbidden'), { response: { status: 403 } });
    });
    await expect(new GoogleSheetsGateway(undefined, client).read(URL_OK)).rejects.toMatchObject({
      code: 'NO_ACCESS',
    });
  });

  it('未設定憑證 → AUTH_FAILED（GuidedNotesError），不嘗試連線', async () => {
    const read = new GoogleSheetsGateway(undefined).read(URL_OK);
    await expect(read).rejects.toBeInstanceOf(GuidedNotesError);
    await expect(new GoogleSheetsGateway(undefined).read(URL_OK)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
  });
});

// 金鑰檔讀取與用戶端建立：只用暫存資料夾裡的假金鑰檔，絕不讀取真實憑證。
describe('loadServiceAccount / createSheetsClient', () => {
  let dir: string;
  const FAKE = {
    type: 'service_account',
    client_email: 'fake@example.iam.gserviceaccount.com',
    private_key: 'FAKE-KEY-FOR-TESTS-ONLY',
    project_id: 'fake-project',
  };
  const write = (name: string, content: string) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, content);
    return file;
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-test-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('只取出 email 與私鑰', () => {
    const file = write('sa.json', JSON.stringify(FAKE));
    expect(loadServiceAccount(file)).toEqual({
      email: FAKE.client_email,
      key: FAKE.private_key,
    });
  });

  it.each([
    ['檔案不存在', null],
    ['不是合法 JSON', '{not json'],
    ['不是 service account', JSON.stringify({ ...FAKE, type: 'authorized_user' })],
    ['缺少私鑰', JSON.stringify({ ...FAKE, private_key: undefined })],
    ['email 為空字串', JSON.stringify({ ...FAKE, client_email: '' })],
    ['JSON 不是物件', '"just a string"'],
  ])('%s → AUTH_FAILED，訊息不含檔案內容與路徑', (_label, content) => {
    const file = content === null ? path.join(dir, 'missing.json') : write('bad.json', content);
    let caught: unknown;
    try {
      loadServiceAccount(file);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(GuidedNotesError);
    const err = caught as GuidedNotesError;
    expect(err.code).toBe('AUTH_FAILED');
    expect(err.message).not.toContain(dir);
    expect(err.message).not.toContain(FAKE.private_key);
    expect(err.message).not.toContain(FAKE.client_email);
  });

  it('建立 Sheets 用戶端時不觸發 google-auth-library 的 deprecated 警告（不使用 keyFile／credentials）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const client = await createSheetsClient({ email: FAKE.client_email, key: FAKE.private_key });
    expect(client.spreadsheets).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
    // 首次載入 googleapis 體積大，整套測試平行執行時可能超過預設 5 秒。
  }, 30_000);

  it('gateway 讀取時憑證格式錯誤 → AUTH_FAILED，且不嘗試連線', async () => {
    const file = write('bad.json', JSON.stringify({ ...FAKE, type: 'other' }));
    await expect(new GoogleSheetsGateway(file).read(URL_OK)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
  });
});

// T067：寫入部分。以假的 Sheets 用戶端驗證請求內容，不接觸網路。
describe('GoogleSheetsGateway.writeCells', () => {
  function writeClient(opts: { fail?: unknown } = {}) {
    const batches: unknown[] = [];
    const client = {
      spreadsheets: {
        get: async () => ({
          data: {
            sheets: [
              { properties: { sheetId: 1, title: '說明' } },
              { properties: { sheetId: 2, title: "老師's 學習單" } },
            ],
          },
        }),
        values: {
          batchUpdate: async (params: unknown) => {
            if (opts.fail) throw opts.fail;
            batches.push(params);
            return { data: {} };
          },
        },
      },
    } as unknown as sheets_v4.Sheets;
    return { client, batches };
  }

  it('以單一 batchUpdate、valueInputOption RAW 寫入；範圍帶正確的工作表名稱', async () => {
    const { client, batches } = writeClient();
    await new GoogleSheetsGateway(undefined, client).writeCells(URL_OK, [
      { gid: 2, cell: 'G5', value: '=1+1' },
      { gid: 2, cell: 'G7', value: '@x' },
    ]);
    expect(batches).toEqual([
      {
        spreadsheetId: '1AbC-d_E2',
        requestBody: {
          valueInputOption: 'RAW',
          data: [
            { range: "'老師''s 學習單'!G5", values: [['=1+1']] },
            { range: "'老師''s 學習單'!G7", values: [['@x']] },
          ],
        },
      },
    ]);
  });

  it('沒有要寫入的儲存格時不呼叫 API', async () => {
    const { client, batches } = writeClient();
    await new GoogleSheetsGateway(undefined, client).writeCells(URL_OK, []);
    expect(batches).toHaveLength(0);
  });

  it('工作表已不存在 → WRITE_FAILED，且不寫入任何儲存格（不做部分寫入）', async () => {
    const { client, batches } = writeClient();
    const write = new GoogleSheetsGateway(undefined, client).writeCells(URL_OK, [
      { gid: 2, cell: 'G5', value: '甲' },
      { gid: 99, cell: 'G7', value: '乙' },
    ]);
    await expect(write).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    expect(batches).toHaveLength(0);
  });

  it.each([
    [{ response: { status: 403 } }, 'NO_ACCESS'],
    [{ response: { status: 404 } }, 'INVALID_URL'],
    [{ response: { status: 429 } }, 'WRITE_FAILED'],
    [new Error('ECONNRESET'), 'WRITE_FAILED'],
  ])('API 錯誤 %j → %s', async (fail, code) => {
    const { client } = writeClient({ fail });
    const write = new GoogleSheetsGateway(undefined, client).writeCells(URL_OK, [
      { gid: 2, cell: 'G5', value: '甲' },
    ]);
    await expect(write).rejects.toMatchObject({ code });
  });

  it('非 Google 試算表連結 → INVALID_URL', async () => {
    const { client } = writeClient();
    await expect(
      new GoogleSheetsGateway(undefined, client).writeCells('https://example.com/x', [
        { gid: 2, cell: 'G5', value: '甲' },
      ]),
    ).rejects.toMatchObject({ code: 'INVALID_URL' });
  });

  it('classifyWriteError 的訊息為固定文字，不含 Google 原始回應', () => {
    const err = classifyWriteError({ response: { status: 403, data: 'sa@proj.iam denied' } });
    expect(err.message).not.toContain('sa@proj.iam');
  });

  it('quoteSheetTitle 跳脫單引號', () => {
    expect(quoteSheetTitle("a'b")).toBe("'a''b'");
  });
});

// 審查後加強：伺服器憑證失效（例如金鑰被刪除）不可被誤報為「連結無效」或「請共用文件」。
// 錯誤格式取自實測：Google 以 400 invalid_grant 回應 OAuth token 端點。
describe('憑證錯誤的分類', () => {
  const tokenError = (error: string, status = 400) => ({
    status,
    response: { status, data: { error, error_description: 'Invalid grant: account not found' } },
    config: { url: 'https://oauth2.googleapis.com/token' },
    message: `${error}: Invalid grant: account not found`,
  });

  it.each([
    ['invalid_grant（金鑰被刪除或撤銷）', tokenError('invalid_grant')],
    ['invalid_client', tokenError('invalid_client', 401)],
    ['unauthorized_client', tokenError('unauthorized_client', 401)],
    [
      'token 端點的其他錯誤',
      { response: { status: 400 }, config: { url: 'https://oauth2.googleapis.com/token' } },
    ],
  ])('%s → 讀取與寫入都歸為 AUTH_FAILED', (_label, err) => {
    expect(classifyReadError(err).code).toBe('AUTH_FAILED');
    expect(classifyWriteError(err).code).toBe('AUTH_FAILED');
  });

  it('一般的 Sheets API 400／403 不受影響', () => {
    const sheetsUrl = { url: 'https://sheets.googleapis.com/v4/spreadsheets/x' };
    expect(classifyReadError({ response: { status: 400 }, config: sheetsUrl }).code).toBe(
      'INVALID_URL',
    );
    expect(classifyReadError({ response: { status: 403 }, config: sheetsUrl }).code).toBe(
      'NO_ACCESS',
    );
  });

  it('訊息說明是伺服器憑證的問題，且不含 Google 的原始回應', () => {
    const err = classifyReadError(tokenError('invalid_grant'));
    expect(err.message).toContain('憑證');
    expect(err.message).not.toContain('account not found');
  });
});
