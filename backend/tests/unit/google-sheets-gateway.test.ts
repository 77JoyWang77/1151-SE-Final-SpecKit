import { describe, expect, it } from 'vitest';
import type { sheets_v4 } from 'googleapis';
import { GuidedNotesError } from '../../src/guided-notes/gateway.js';
import {
  classifyReadError,
  GoogleSheetsGateway,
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
      questions: [{ number: 1, blanks: ['B2', 'B3'], blankCount: 2 }],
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

  it('未設定憑證 → READ_FAILED（GuidedNotesError），不嘗試連線', async () => {
    const read = new GoogleSheetsGateway(undefined).read(URL_OK);
    await expect(read).rejects.toBeInstanceOf(GuidedNotesError);
    await expect(new GoogleSheetsGateway(undefined).read(URL_OK)).rejects.toMatchObject({
      code: 'READ_FAILED',
    });
  });
});
