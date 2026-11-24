import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { FakeGuidedNotesGateway } from '../../src/guided-notes/fake-gateway.js';
import {
  GuidedNotesError,
  type GuidedNotesGateway,
  type SheetData,
} from '../../src/guided-notes/gateway.js';
import { injectAndValidate, type ContractResult } from '../contract/helpers.js';
import { connectSse, type SseConnection } from '../helpers/sse-client.js';
import { loadFixture } from '../helpers/fixtures.js';

// T034：POST /api/sessions/{code}/import 的契約與整合測試
// （FR-001～FR-004、FR-012、SC-005、US1 情境 1／2／5／6、constitution IV）。
// 一律經 FakeGuidedNotesGateway，不接觸真實 Google。

const SINGLE_URL = 'https://docs.google.com/spreadsheets/d/single-template/edit';
const GROUP_URL = 'https://docs.google.com/spreadsheets/d/group-template/edit';
const VARIANT_URL = 'https://docs.google.com/spreadsheets/d/single-variant/edit';
const DENIED_URL = 'https://docs.google.com/spreadsheets/d/no-access/edit';
const NO_HEADER_URL = 'https://docs.google.com/spreadsheets/d/no-header/edit';
const NO_BLANK_URL = 'https://docs.google.com/spreadsheets/d/no-blank/edit';
const UNKNOWN_URL = 'https://docs.google.com/spreadsheets/d/does-not-exist/edit';

const SINGLE_QUESTIONS = [1, 2, 3, 4, 5, 6].map((number) => ({ number, blankCount: 1 }));
const GROUP_QUESTIONS = [
  { number: 1, blankCount: 1 },
  { number: 2, blankCount: 3 },
  { number: 3, blankCount: 1 },
  { number: 4, blankCount: 2 },
  { number: 5, blankCount: 1 },
];

let app: FastifyInstance;
let gateway: FakeGuidedNotesGateway;
let base: string;
let code: string;
let teacher: string;
let student: string;
const conns: SseConnection[] = [];

async function setup(gw: GuidedNotesGateway): Promise<void> {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { gateway: gw });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  const created = await injectAndValidate(app, {
    method: 'POST',
    url: '/api/sessions',
    payload: { teacherPassword: 'secret-pass', groupCount: 3 },
  });
  ({ code, teacherToken: teacher } = created.body as { code: string; teacherToken: string });
  const joined = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/join`,
    payload: { groupNumber: 1 },
  });
  student = (joined.body as { studentToken: string }).studentToken;
}

/** 以單題範本為底，讓題號 3 找不到填空格（BLANK_NOT_FOUND）。 */
function withoutBlankForQuestion3(sheets: SheetData[]): SheetData[] {
  const [sheet] = structuredClone(sheets);
  const row = sheet!.values.findIndex((r) => r[1] === '3');
  // 把題號 3 那一列的作答格改為「從上一列（分隔列）開始」的合併，使它不屬於本題範圍內的填空。
  sheet!.merges = sheet!.merges
    .filter((m) => !(m.startCol === 6 && m.startRow === row))
    .concat({ startRow: row - 1, endRow: row + 1, startCol: 6, endCol: 8 });
  return [sheet!];
}

beforeEach(async () => {
  gateway = new FakeGuidedNotesGateway();
  const single = loadFixture('single-template.json');
  gateway.load(SINGLE_URL, single);
  gateway.load(GROUP_URL, loadFixture('group-template.json'));
  gateway.load(VARIANT_URL, loadFixture('single-template-variant.json'));
  gateway.load(DENIED_URL, single);
  gateway.denyAccess(DENIED_URL);
  gateway.load(NO_HEADER_URL, [{ gid: 0, title: '空白', values: [['筆記'], ['1']], merges: [] }]);
  gateway.load(NO_BLANK_URL, withoutBlankForQuestion3(single));
  conns.length = 0;
  await setup(gateway);
});

afterEach(async () => {
  for (const c of conns) await c.close();
  await app.close();
});

function importSheet(sheetUrl: unknown, token: string | null = teacher): Promise<ContractResult> {
  return injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/import`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: { sheetUrl } as object,
  });
}

async function getState(token: string) {
  const res = await injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/state`,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return res.body as { version: number; questions: unknown[] };
}

async function openSse(token: string): Promise<SseConnection> {
  const res = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/events-ticket`,
    headers: { authorization: `Bearer ${token}` },
  });
  const { ticket } = res.body as { ticket: string };
  const c = await connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
  conns.push(c);
  return c;
}

function sessionRow() {
  return app.db
    .prepare('SELECT version, public_version, sheet_url, phase FROM sessions WHERE code = ?')
    .get(code) as {
    version: number;
    public_version: number;
    sheet_url: string | null;
    phase: string;
  };
}

function questionRows() {
  return app.db
    .prepare(
      `SELECT q.number, q.sheet_gid, q.blank_cells, q.blank_count
       FROM questions q JOIN sessions s ON s.id = q.session_id
       WHERE s.code = ? ORDER BY q.number`,
    )
    .all(code) as Array<{
    number: number;
    sheet_gid: number;
    blank_cells: string;
    blank_count: number;
  }>;
}

function setPhase(phase: 'IN_PROGRESS' | 'ENDED'): void {
  app.db.prepare('UPDATE sessions SET phase = ? WHERE code = ?').run(phase, code);
}

/** 失敗的匯入不得建立或變更活動（FR-004）：版本、連結、題目清單都與呼叫前相同。 */
async function expectUnchanged(
  before: { session: ReturnType<typeof sessionRow>; questions: ReturnType<typeof questionRows> },
  watchers: SseConnection[] = [],
): Promise<void> {
  expect(sessionRow()).toEqual(before.session);
  expect(questionRows()).toEqual(before.questions);
  for (const c of watchers) await c.expectSilence(200);
}

const snapshot = () => ({ session: sessionRow(), questions: questionRows() });

describe('POST /api/sessions/{code}/import：成功', () => {
  it('200：單題範本回 6 個題號，各 1 個填空；回應符合契約', async () => {
    const res = await importSheet(SINGLE_URL);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ questions: SINGLE_QUESTIONS });
  });

  it('寫入資料庫：sheet_url、各題的工作表 gid 與填空錨點（依由上到下）', async () => {
    await importSheet(SINGLE_URL);
    expect(sessionRow().sheet_url).toBe(SINGLE_URL);
    const rows = questionRows();
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows.map((r) => JSON.parse(r.blank_cells))).toEqual([
      ['G5'],
      ['G7'],
      ['G9'],
      ['G11'],
      ['G13'],
      ['G15'],
    ]);
    expect(new Set(rows.map((r) => r.sheet_gid))).toEqual(new Set([1167716485]));
    expect(rows.every((r) => r.blank_count === 1)).toBe(true);
  });

  it('version 恰好 +1、public_version +1（公開變更）', async () => {
    const before = sessionRow();
    await importSheet(SINGLE_URL);
    const after = sessionRow();
    expect(after.version).toBe(before.version + 1);
    expect(after.public_version).toBe(before.public_version + 1);
    expect(after.phase).toBe('NOT_STARTED');
  });

  it('題組版面：回傳的題號與 blankCount 與快照一致，錨點依由上到下（SC-005）', async () => {
    const res = await importSheet(GROUP_URL);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ questions: GROUP_QUESTIONS });
    expect(
      Object.fromEntries(questionRows().map((r) => [r.number, JSON.parse(r.blank_cells)])),
    ).toEqual({
      1: ['G5'],
      2: ['G7', 'G8', 'G9'],
      3: ['G11'],
      4: ['G13', 'G14'],
      5: ['G16'],
    });
  });

  it('版面不同的單題變體也能匯入（不依賴固定位置，constitution IV）', async () => {
    const res = await importSheet(VARIANT_URL);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      questions: [1, 2, 3, 4].map((number) => ({ number, blankCount: 1 })),
    });
    expect(questionRows().map((r) => r.sheet_gid)).toEqual([42, 42, 42, 42]);
  });

  it('GET /state 的題號清單與匯入回應一致（老師與學生）', async () => {
    await importSheet(GROUP_URL);
    expect((await getState(teacher)).questions).toEqual(GROUP_QUESTIONS);
    expect((await getState(student)).questions).toEqual(GROUP_QUESTIONS);
  });

  it('重新匯入：以新清單取代舊清單，舊題號不殘留，version 再 +1', async () => {
    await importSheet(GROUP_URL);
    const mid = sessionRow();
    const res = await importSheet(VARIANT_URL);
    expect(res.statusCode).toBe(200);
    expect(questionRows().map((r) => r.number)).toEqual([1, 2, 3, 4]);
    expect(questionRows().every((r) => r.blank_count === 1)).toBe(true);
    expect(sessionRow().sheet_url).toBe(VARIANT_URL);
    expect(sessionRow().version).toBe(mid.version + 1);
  });
});

describe('POST /api/sessions/{code}/import：SSE questions 事件', () => {
  it('老師與學生都收到 questions 事件（含 blankCount），各帶自己角色的游標', async () => {
    const t = await openSse(teacher);
    const s = await openSse(student);
    await importSheet(GROUP_URL);

    const te = await t.next('questions');
    const se = await s.next('questions');
    expect(te).toBeDefined();
    expect(se).toBeDefined();
    expect(te!.json().questions).toEqual(GROUP_QUESTIONS);
    expect(se!.json().questions).toEqual(GROUP_QUESTIONS);

    // 老師帶全域 version；學生帶 public_version + 該組 own_version（不是全域 version）。
    const row = sessionRow();
    expect(te!.json().version).toBe(row.version);
    expect(Number(te!.id)).toBe(row.version);
    const studentState = await getState(student);
    expect(se!.json().version).toBe(studentState.version);
    expect(Number(se!.id)).toBe(studentState.version);
  });

  it('收到事件後立即 GET /state，其 version 不小於事件的 version（commit 後才發布）', async () => {
    const t = await openSse(teacher);
    await importSheet(SINGLE_URL);
    const ev = await t.next('questions');
    expect(ev).toBeDefined();
    const st = await getState(teacher);
    expect(st.version).toBeGreaterThanOrEqual(ev!.json().version as number);
    expect(st.questions).toEqual(SINGLE_QUESTIONS);
  });
});

describe('POST /api/sessions/{code}/import：失敗時不建立或變更活動（FR-004）', () => {
  it.each([
    ['無效連結（文件不存在）', UNKNOWN_URL, 'SHEET_UNREADABLE'],
    ['無權存取', DENIED_URL, 'PERMISSION_DENIED'],
    ['找不到表頭或題號', NO_HEADER_URL, 'NO_QUESTIONS'],
  ])('422：%s → $2，資料與事件皆不變', async (_label, url, error) => {
    const t = await openSse(teacher);
    const s = await openSse(student);
    const before = snapshot();
    const res = await importSheet(url);
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ error });
    expect((res.body as { message: string }).message).not.toBe('');
    await expectUnchanged(before, [t, s]);
  });

  it('422 BLANK_NOT_FOUND：message 指出找不到填空格的題號', async () => {
    const before = snapshot();
    const res = await importSheet(NO_BLANK_URL);
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ error: 'BLANK_NOT_FOUND' });
    expect((res.body as { message: string }).message).toContain('3');
    await expectUnchanged(before);
  });

  it('已有題目時匯入失敗：保留原本的題目清單與連結', async () => {
    await importSheet(GROUP_URL);
    const t = await openSse(teacher);
    const before = snapshot();
    const res = await importSheet(NO_BLANK_URL);
    expect(res.statusCode).toBe(422);
    await expectUnchanged(before, [t]);
    expect(sessionRow().sheet_url).toBe(GROUP_URL);
  });

  it.each(['IN_PROGRESS', 'ENDED'] as const)(
    '409 INVALID_PHASE：階段為 %s 時拒絕，且不讀取 Google（FR-012）',
    async (phase) => {
      await importSheet(SINGLE_URL);
      setPhase(phase);
      const read = vi.spyOn(gateway, 'read');
      const before = snapshot();
      const res = await importSheet(GROUP_URL);
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
      expect(read).not.toHaveBeenCalled();
      await expectUnchanged(before);
    },
  );
});

describe('POST /api/sessions/{code}/import：輸入驗證', () => {
  it.each([
    ['缺少 sheetUrl', undefined],
    ['sheetUrl 不是字串', 123],
    ['sheetUrl 為空字串', ''],
    ['sheetUrl 超過 2048 字元', `https://docs.google.com/spreadsheets/d/${'a'.repeat(2048)}/edit`],
  ])('422：%s，且不讀取 Google', async (_label, sheetUrl) => {
    const read = vi.spyOn(gateway, 'read');
    const before = snapshot();
    const res = await importSheet(sheetUrl);
    expect(res.statusCode).toBe(422);
    expect(read).not.toHaveBeenCalled();
    await expectUnchanged(before);
  });
});

describe('POST /api/sessions/{code}/import：授權（伺服器端強制，FR-010、SC-009）', () => {
  it('401：沒有 token，且不讀取 Google', async () => {
    const read = vi.spyOn(gateway, 'read');
    const before = snapshot();
    const res = await importSheet(SINGLE_URL, null);
    expect(res.statusCode).toBe(401);
    expect(read).not.toHaveBeenCalled();
    await expectUnchanged(before);
  });

  it('403：學生 token 不可匯入，且不讀取 Google', async () => {
    const read = vi.spyOn(gateway, 'read');
    const before = snapshot();
    const res = await importSheet(SINGLE_URL, student);
    expect(res.statusCode).toBe(403);
    expect(read).not.toHaveBeenCalled();
    await expectUnchanged(before);
  });

  it('401：另一個活動的老師 token 不可匯入這個活動', async () => {
    const other = await injectAndValidate(app, {
      method: 'POST',
      url: '/api/sessions',
      payload: { teacherPassword: 'other-pass', groupCount: 2 },
    });
    const otherTeacher = (other.body as { teacherToken: string }).teacherToken;
    const before = snapshot();
    const res = await importSheet(SINGLE_URL, otherTeacher);
    expect(res.statusCode).toBe(401);
    await expectUnchanged(before);
  });
});

describe('Gateway 憑證失效', () => {
  it('422 SHEET_UNREADABLE：伺服器憑證失效時訊息說明是憑證問題，而非連結或共用設定', async () => {
    await app.close();
    const failing: GuidedNotesGateway = {
      read: async () => {
        throw new GuidedNotesError('AUTH_FAILED', 'invalid_grant: account not found');
      },
      writeCells: async () => undefined,
    };
    await setup(failing);
    const res = await importSheet(SINGLE_URL);
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ error: 'SHEET_UNREADABLE' });
    expect((res.body as { message: string }).message).toContain('憑證');
    expect(res.raw).not.toContain('account not found');
  });
});

describe('Gateway 讀取失敗', () => {
  it('422 SHEET_UNREADABLE：讀取失敗（READ_FAILED）時回明確錯誤，不洩漏內部訊息', async () => {
    await app.close();
    const failing: GuidedNotesGateway = {
      read: async () => {
        throw new GuidedNotesError('READ_FAILED', 'internal: socket hang up at 10.0.0.1');
      },
      writeCells: async () => undefined,
    };
    await setup(failing);
    const before = snapshot();
    const res = await importSheet(SINGLE_URL);
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ error: 'SHEET_UNREADABLE' });
    expect(res.raw).not.toContain('10.0.0.1');
    await expectUnchanged(before);
  });
});

describe('POST /api/sessions/{code}/import：多個工作表、重複題號與競爭', () => {
  it('多個工作表：略過沒有表頭的說明頁，採用第一個找得到題號的工作表', async () => {
    const url = 'https://docs.google.com/spreadsheets/d/multi-sheet/edit';
    const intro: SheetData = { gid: 7, title: '說明', values: [['請先閱讀以下說明']], merges: [] };
    gateway.load(url, [intro, ...loadFixture('group-template.json')]);
    const res = await importSheet(url);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ questions: GROUP_QUESTIONS });
    expect(new Set(questionRows().map((r) => r.sheet_gid))).toEqual(new Set([0]));
  });

  it('422 DUPLICATE_QUESTION：同一工作表題號重複時拒絕，message 指出題號', async () => {
    const url = 'https://docs.google.com/spreadsheets/d/duplicate/edit';
    const [sheet] = loadFixture('single-template.json');
    const row = sheet!.values.findIndex((r) => r[1] === '4');
    sheet!.values[row]![1] = '2';
    gateway.load(url, [sheet!]);
    const before = snapshot();
    const res = await importSheet(url);
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ error: 'DUPLICATE_QUESTION' });
    expect((res.body as { message: string }).message).toContain('2');
    await expectUnchanged(before);
  });

  it('409：讀取 Google 期間階段已被改為進行中 → 整筆回復，不寫入也不發布事件', async () => {
    await app.close();
    const slow: GuidedNotesGateway = {
      read: async (url) => {
        // 模擬老師在另一個分頁於讀取期間開始搶答。
        app.db.prepare('UPDATE sessions SET phase = ? WHERE code = ?').run('IN_PROGRESS', code);
        return gateway.read(url);
      },
      writeCells: async () => undefined,
    };
    await setup(slow);
    const t = await openSse(teacher);
    const before = snapshot();
    const res = await importSheet(SINGLE_URL);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
    await expectUnchanged({ ...before, session: { ...before.session, phase: 'IN_PROGRESS' } }, [t]);
  });

  it('404：活動代碼不存在', async () => {
    const res = await injectAndValidate(app, {
      method: 'POST',
      url: '/api/sessions/ZZZZZZ/import',
      headers: { authorization: `Bearer ${teacher}` },
      payload: { sheetUrl: SINGLE_URL },
    });
    expect(res.statusCode).toBe(404);
  });

  it.each(['not a url', 'ftp://docs.google.com/spreadsheets/d/x/edit', '   '])(
    '422 VALIDATION_ERROR：sheetUrl = %j',
    async (sheetUrl) => {
      const res = await importSheet(sheetUrl);
      expect(res.statusCode).toBe(422);
      expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR' });
    },
  );
});
