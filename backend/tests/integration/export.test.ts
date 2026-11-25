import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { FakeGuidedNotesGateway, parseA1 } from '../../src/guided-notes/fake-gateway.js';
import { GuidedNotesError, type SheetData } from '../../src/guided-notes/gateway.js';
import { toA1 } from '../../src/guided-notes/parser.js';
import { injectAndValidate, type ContractResult } from '../contract/helpers.js';
import { loadFixture } from '../helpers/fixtures.js';

// T066：POST /api/sessions/{code}/export（FR-005～FR-007、research D10、SC-005；quickstart V10、V11、V13）。
// 一律經 FakeGuidedNotesGateway，不接觸真實 Google。

const SINGLE_URL = 'https://docs.google.com/spreadsheets/d/export-single/edit';
const GROUP_URL = 'https://docs.google.com/spreadsheets/d/export-group/edit';

let app: FastifyInstance;
let gateway: FakeGuidedNotesGateway;
let code: string;
let teacher: string;
const students: Record<number, string> = {};

const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: object) =>
  injectAndValidate(app, {
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload ? { payload } : {}),
  });

const exportSheet = (token: string | null = teacher): Promise<ContractResult> =>
  call('POST', `/api/sessions/${code}/export`, token);

async function submit(group: number, question: number, answers: string[]) {
  const res = await call('POST', `/api/sessions/${code}/submissions`, students[group]!, {
    question,
    answers,
  });
  // 首次送出 201、修改 200（contracts/openapi.yaml）
  expect([200, 201]).toContain(res.statusCode);
}

/** 建立活動、匯入、三組加入並開始；回傳後階段為 IN_PROGRESS。 */
async function startSession(sheetUrl: string): Promise<void> {
  const created = await call('POST', '/api/sessions', null, {
    teacherPassword: 'secret-pass',
    groupCount: 3,
  });
  ({ code, teacherToken: teacher } = created.body as { code: string; teacherToken: string });
  expect(
    (await call('POST', `/api/sessions/${code}/import`, teacher, { sheetUrl })).statusCode,
  ).toBe(200);
  for (const g of [1, 2, 3]) {
    const joined = await call('POST', `/api/sessions/${code}/join`, null, { groupNumber: g });
    students[g] = (joined.body as { studentToken: string }).studentToken;
  }
  expect((await call('POST', `/api/sessions/${code}/start`, teacher)).statusCode).toBe(200);
}

async function endSession(): Promise<void> {
  expect((await call('POST', `/api/sessions/${code}/end`, teacher)).statusCode).toBe(200);
}

/** 讀取假 gateway 中目前的工作表內容（第一個工作表）。 */
async function sheetNow(url: string): Promise<SheetData> {
  return (await gateway.read(url))[0]!;
}

const cell = (sheet: SheetData, a1: string) => {
  const { row, col } = parseA1(a1);
  return sheet.values[row]?.[col] ?? '';
};

/** 除了指定儲存格以外，兩份工作表的內容完全相同。 */
function expectOnlyChanged(before: SheetData, after: SheetData, changed: string[]): void {
  const allowed = new Set(changed);
  const rows = Math.max(before.values.length, after.values.length);
  for (let r = 0; r < rows; r++) {
    const cols = Math.max(before.values[r]?.length ?? 0, after.values[r]?.length ?? 0);
    for (let c = 0; c < cols; c++) {
      const b = before.values[r]?.[c] ?? '';
      const a = after.values[r]?.[c] ?? '';
      if (b !== a) expect(allowed.has(toA1(r, c)), `非預期變動的儲存格 ${toA1(r, c)}`).toBe(true);
    }
  }
  expect(after.merges).toEqual(before.merges);
}

const sessionVersion = () =>
  (app.db.prepare('SELECT version FROM sessions WHERE code = ?').get(code) as { version: number })
    .version;

beforeEach(async () => {
  gateway = new FakeGuidedNotesGateway();
  gateway.load(SINGLE_URL, loadFixture('single-template.json'));
  gateway.load(GROUP_URL, loadFixture('group-template.json'));
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { gateway });
});

afterEach(async () => {
  await app.close();
});

describe('POST /export：成功', () => {
  it('200：各題勝者答案寫入原文件的錨點，無人作答的題回報 NO_SUBMISSION；填空以外不變', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['一組答一']);
    await submit(2, 1, ['二組答一']); // 較慢，非勝者
    await submit(2, 3, ['=1+1']);
    await endSession();
    const before = await sheetNow(SINGLE_URL);

    const res = await exportSheet();
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      written: [{ question: 1 }, { question: 3 }],
      skipped: [2, 4, 5, 6].map((question) => ({ question, reason: 'NO_SUBMISSION' })),
    });

    const after = await sheetNow(SINGLE_URL);
    expect(cell(after, 'G5')).toBe('一組答一');
    expect(cell(after, 'G9')).toBe('=1+1'); // 以純文字寫入（RAW），不是公式結果
    expectOnlyChanged(before, after, ['G5', 'G9']);
  });

  it('以單一批次寫入，且寫入目標為匯入時的工作表', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await submit(1, 2, ['乙']);
    await endSession();
    await exportSheet();
    expect(gateway.writes).toHaveLength(1);
    expect(gateway.writes[0]!.url).toBe(SINGLE_URL);
    expect(gateway.writes[0]!.writes).toEqual([
      { gid: 1167716485, cell: 'G5', value: '甲' },
      { gid: 1167716485, cell: 'G7', value: '乙' },
    ]);
  });

  it('勝者依有效序號：先送出者修改答案後序號變大，由他組勝出', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['一組舊答案']);
    await submit(2, 1, ['二組答案']);
    await submit(1, 1, ['一組新答案']); // 修改：新序號大於二組
    await endSession();
    await exportSheet();
    expect(cell(await sheetNow(SINGLE_URL), 'G5')).toBe('二組答案');
  });

  it('題組版面：第 i 個答案寫入第 i 個填空（SC-005）', async () => {
    await startSession(GROUP_URL);
    await submit(1, 2, ['子一', '子二', '子三']);
    await submit(3, 4, ['四之一', '四之二']);
    await endSession();
    const before = await sheetNow(GROUP_URL);
    const res = await exportSheet();
    expect(res.statusCode).toBe(200);
    const after = await sheetNow(GROUP_URL);
    expect(['G7', 'G8', 'G9', 'G13', 'G14'].map((a) => cell(after, a))).toEqual([
      '子一',
      '子二',
      '子三',
      '四之一',
      '四之二',
    ]);
    expectOnlyChanged(before, after, ['G7', 'G8', 'G9', 'G13', 'G14']);
  });

  it('沒有任何提交：不呼叫寫入，全部回報 NO_SUBMISSION', async () => {
    await startSession(SINGLE_URL);
    await endSession();
    const res = await exportSheet();
    expect(res.statusCode).toBe(200);
    expect((res.body as { written: unknown[] }).written).toEqual([]);
    expect(gateway.writes).toHaveLength(0);
  });

  it('重複匯出：回應與文件內容都與匯出一次相同（冪等，FR-007）', async () => {
    await startSession(GROUP_URL);
    await submit(1, 1, ['甲']);
    await submit(2, 2, ['子一', '子二', '子三']);
    await endSession();
    const first = await exportSheet();
    const once = await sheetNow(GROUP_URL);
    const second = await exportSheet();
    expect(second.body).toEqual(first.body);
    expect(await sheetNow(GROUP_URL)).toEqual(once);
  });

  it('分格學習單（左格小題號、右格答案）：寫入右格、不覆蓋小題號；答案是「(1)」時重複匯出仍相同（PR #71）', async () => {
    const SPLIT_URL = 'https://docs.google.com/spreadsheets/d/export-split/edit';
    const base = loadFixture('group-template.json');
    const sheet = base[0]!;
    const isLabel = (r: number) => /^（\d+）$/.test(sheet.values[r]?.[6] ?? '');
    gateway.load(SPLIT_URL, [
      {
        ...sheet,
        merges: sheet.merges.filter(
          (m) => !(m.startCol === 6 && m.endCol === 8 && isLabel(m.startRow)),
        ),
      },
    ]);
    await startSession(SPLIT_URL);
    const layouts = app.db
      .prepare('SELECT number, blank_layout FROM questions ORDER BY number')
      .all() as Array<{ number: number; blank_layout: string }>;
    expect(layouts.find((q) => q.number === 2)?.blank_layout).toBe('split');
    expect(layouts.find((q) => q.number === 1)?.blank_layout).toBe('shared');
    await submit(1, 2, ['(1)', '(2)', '(3)']);
    await endSession();
    const before = await sheetNow(SPLIT_URL);
    expect((await exportSheet()).statusCode).toBe(200);
    const once = await sheetNow(SPLIT_URL);
    expect(['G7', 'G8', 'G9'].map((a) => cell(once, a))).toEqual(['（1）', '（2）', '（3）']);
    expect(['H7', 'H8', 'H9'].map((a) => cell(once, a))).toEqual(['(1)', '(2)', '(3)']);
    expectOnlyChanged(before, once, ['H7', 'H8', 'H9']);
    expect((await exportSheet()).statusCode).toBe(200);
    expect(await sheetNow(SPLIT_URL)).toEqual(once);
  });

  it('匯出不改變活動資料：version 不變、階段仍為 ENDED（唯讀）', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await endSession();
    const v = sessionVersion();
    await exportSheet();
    expect(sessionVersion()).toBe(v);
    const state = await call('GET', `/api/sessions/${code}/state`, teacher);
    expect((state.body as { phase: string }).phase).toBe('ENDED');
  });
});

describe('POST /export：重新定位（文件在匯入後被修改）', () => {
  it('題目列被移動：重新解析後寫入新位置', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await submit(1, 2, ['乙']);
    await endSession();
    // 老師在匯入後於表頭上方插入 2 列
    const [sheet] = loadFixture('single-template.json');
    gateway.load(SINGLE_URL, [
      {
        ...sheet!,
        values: [[], [], ...sheet!.values],
        merges: sheet!.merges.map((m) => ({
          ...m,
          startRow: m.startRow + 2,
          endRow: m.endRow + 2,
        })),
      },
    ]);
    const res = await exportSheet();
    expect((res.body as { written: unknown[] }).written).toEqual([
      { question: 1 },
      { question: 2 },
    ]);
    const after = await sheetNow(SINGLE_URL);
    expect([cell(after, 'G7'), cell(after, 'G9')]).toEqual(['甲', '乙']);
    expect(cell(after, 'G5')).toBe('');
  });

  it('某題號已從文件刪除：整份中止，502 並指出題號，文件完全不變', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await submit(1, 3, ['丙']);
    await endSession();
    const [sheet] = loadFixture('single-template.json');
    const row = sheet!.values.findIndex((r) => r[1] === '3');
    sheet!.values[row]![1] = '';
    gateway.load(SINGLE_URL, [sheet!]);
    const before = await sheetNow(SINGLE_URL);
    const res = await exportSheet();
    expect(res.statusCode).toBe(502);
    expect(res.body).toMatchObject({ error: 'SHEETS_WRITE_FAILED' });
    expect((res.body as { message: string }).message).toContain('第 3 題');
    expect(gateway.writes).toHaveLength(0);
    expect(await sheetNow(SINGLE_URL)).toEqual(before);
  });

  it('被刪除的題目無人作答：沒有東西要寫，不中止，其他題照常寫入', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await endSession();
    const [sheet] = loadFixture('single-template.json');
    const row = sheet!.values.findIndex((r) => r[1] === '3');
    sheet!.values[row]![1] = '';
    gateway.load(SINGLE_URL, [sheet!]);
    const res = await exportSheet();
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ written: [{ question: 1 }] });
    expect(cell(await sheetNow(SINGLE_URL), 'G5')).toBe('甲');
  });

  it('題組填空數量與答案數量不一致：整份中止（其他題也不寫入），502 並指出題號', async () => {
    await startSession(GROUP_URL);
    await submit(1, 2, ['子一', '子二', '子三']);
    await submit(1, 1, ['甲']);
    await endSession();
    // 匯入後題號 2 的三個填空被改成兩個（第 9 列的作答格併入第 8 列）
    const [sheet] = loadFixture('group-template.json');
    sheet!.merges = sheet!.merges
      .filter((m) => !(m.startCol === 6 && (m.startRow === 7 || m.startRow === 8)))
      .concat({ startRow: 7, endRow: 9, startCol: 6, endCol: 8 });
    gateway.load(GROUP_URL, [sheet!]);
    const before = await sheetNow(GROUP_URL);
    const res = await exportSheet();
    expect(res.statusCode).toBe(502);
    expect((res.body as { message: string }).message).toContain('第 2 題');
    expect(gateway.writes).toHaveLength(0);
    expect(await sheetNow(GROUP_URL)).toEqual(before);
  });
});

describe('POST /export：錯誤', () => {
  it('502 SHEETS_WRITE_FAILED：寫入失敗時文件不變；重試成功且結果正確', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await endSession();
    const before = await sheetNow(SINGLE_URL);
    gateway.failNextWrite();
    const failed = await exportSheet();
    expect(failed.statusCode).toBe(502);
    expect(failed.body).toMatchObject({ error: 'SHEETS_WRITE_FAILED' });
    expect(await sheetNow(SINGLE_URL)).toEqual(before);

    const retried = await exportSheet();
    expect(retried.statusCode).toBe(200);
    expect(cell(await sheetNow(SINGLE_URL), 'G5')).toBe('甲');
  });

  it('502：重新讀取時已無存取權限，訊息說明原因，不洩漏內部訊息', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await endSession();
    gateway.denyAccess(SINGLE_URL);
    const res = await exportSheet();
    expect(res.statusCode).toBe(502);
    expect(res.body).toMatchObject({ error: 'SHEETS_WRITE_FAILED' });
    expect((res.body as { message: string }).message).toContain('權限');
    expect(gateway.writes).toHaveLength(0);
  });

  it('502：伺服器憑證失效時訊息說明是憑證問題', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await endSession();
    vi.spyOn(gateway, 'read').mockRejectedValueOnce(
      new GuidedNotesError('AUTH_FAILED', 'invalid_grant: account not found'),
    );
    const res = await exportSheet();
    expect(res.statusCode).toBe(502);
    expect(res.body).toMatchObject({ error: 'SHEETS_WRITE_FAILED' });
    expect((res.body as { message: string }).message).toContain('憑證');
    expect(res.raw).not.toContain('account not found');
  });

  it.each(['NOT_STARTED', 'IN_PROGRESS'] as const)(
    '409 INVALID_PHASE：階段為 %s 時拒絕，且不存取 Google',
    async (phase) => {
      await startSession(SINGLE_URL);
      if (phase === 'NOT_STARTED') {
        app.db.prepare('UPDATE sessions SET phase = ? WHERE code = ?').run(phase, code);
      }
      const read = vi.spyOn(gateway, 'read');
      const res = await exportSheet();
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
      expect(read).not.toHaveBeenCalled();
      expect(gateway.writes).toHaveLength(0);
    },
  );

  it('403：學生 token 不可匯出；401：沒有 token；皆不存取 Google', async () => {
    await startSession(SINGLE_URL);
    await submit(1, 1, ['甲']);
    await endSession();
    const read = vi.spyOn(gateway, 'read');
    expect((await exportSheet(students[1]!)).statusCode).toBe(403);
    expect((await exportSheet(null)).statusCode).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(gateway.writes).toHaveLength(0);
  });

  it('404：活動代碼不存在', async () => {
    await startSession(SINGLE_URL);
    const res = await call('POST', '/api/sessions/ZZZZZZ/export', teacher);
    expect(res.statusCode).toBe(404);
  });
});
