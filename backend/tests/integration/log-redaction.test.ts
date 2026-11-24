import { Writable } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { FakeGuidedNotesGateway } from '../../src/guided-notes/fake-gateway.js';
import { GuidedNotesError, type GuidedNotesGateway } from '../../src/guided-notes/gateway.js';
import { loadFixture } from '../helpers/fixtures.js';

// T076：日誌不含密碼、token、試算表連結與作答內容（FR-008、FR-010、constitution Principle VI）。
// 走完整流程（含錯誤密碼、格式錯誤的請求、Google 讀取與寫入失敗），收集伺服器實際寫出的所有日誌後檢查。
// SSE 票券與查詢字串由 events-ticket.test.ts 另行檢查。

const PASSWORD = 'pw-Do-Not-Log-91';
const WRONG_PASSWORD = 'wrong-Do-Not-Log-37';
const SHEET_ID = '1PrivateSheetId_DoNotLog_abcdefghijk';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;
const ANSWER = '組內答案-DoNotLog';

const logs: string[] = [];
let app: FastifyInstance;
let gateway: FakeGuidedNotesGateway;

async function start(gw: GuidedNotesGateway): Promise<void> {
  const stream = new Writable({
    write(chunk, _enc, done) {
      logs.push(chunk.toString());
      done();
    },
  });
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { logStream: stream, gateway: gw });
}

beforeEach(async () => {
  logs.length = 0;
  gateway = new FakeGuidedNotesGateway();
  gateway.load(SHEET_URL, loadFixture('single-template.json'));
  await start(gateway);
});

afterEach(async () => {
  await app.close();
});

const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: unknown) =>
  app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

/** 等到某個請求的日誌真的寫出（日誌在回應結束後才非同步寫出）。 */
const waitForLog = (pattern: RegExp) =>
  vi.waitFor(() => expect(logs.join('\n')).toMatch(pattern), { timeout: 2000 });

function expectNoSecrets(secrets: string[]): void {
  const all = logs.join('\n');
  for (const secret of secrets)
    expect(all, `日誌含有不該出現的內容：${secret}`).not.toContain(secret);
}

it('完整流程的日誌不含密碼、老師與學生 token、試算表連結與作答內容', async () => {
  const created = await call('POST', '/api/sessions', undefined, {
    teacherPassword: PASSWORD,
    groupCount: 2,
  });
  const { code, teacherToken } = created.json() as { code: string; teacherToken: string };
  const base = `/api/sessions/${code}`;

  expect(
    (await call('POST', `${base}/teacher-login`, undefined, { password: WRONG_PASSWORD }))
      .statusCode,
  ).toBe(401);
  const relogin = await call('POST', `${base}/teacher-login`, undefined, { password: PASSWORD });
  const { teacherToken: reloginToken } = relogin.json() as { teacherToken: string };

  const joined = await call('POST', `${base}/join`, undefined, { groupNumber: 1 });
  const { studentToken } = joined.json() as { studentToken: string };

  expect(
    (await call('POST', `${base}/import`, teacherToken, { sheetUrl: SHEET_URL })).statusCode,
  ).toBe(200);
  await call('POST', `${base}/start`, teacherToken);
  await call('POST', `${base}/submissions`, studentToken, { question: 1, answers: [ANSWER] });
  // 格式錯誤的請求（本文不是合法 JSON）與錯誤的 token 也不應把內容寫進日誌
  await app.inject({
    method: 'POST',
    url: `${base}/submissions`,
    headers: { authorization: `Bearer ${studentToken}`, 'content-type': 'application/json' },
    payload: `{"answers":["${ANSWER}"`,
  });
  await call('GET', `${base}/state`, `${teacherToken}x`);
  await call('POST', `${base}/end`, teacherToken);
  await call('POST', `${base}/export`, teacherToken);
  await call('GET', `${base}/export.csv`, teacherToken);

  await waitForLog(/export\.csv/);
  expect(logs.join('\n')).toContain('/api/sessions'); // 確實有寫出請求日誌，檢查才有意義
  expectNoSecrets([
    PASSWORD,
    WRONG_PASSWORD,
    teacherToken,
    reloginToken,
    studentToken,
    SHEET_URL,
    SHEET_ID,
    ANSWER,
  ]);
});

it('Google 讀取失敗時（匯入），日誌只記錄錯誤分類，不含連結或 Google 的原始訊息', async () => {
  await app.close();
  logs.length = 0;
  const leaky = `quota exceeded for ${SHEET_URL} sa@proj.iam`;
  const failing: GuidedNotesGateway = {
    read: async () => {
      throw new GuidedNotesError('READ_FAILED', leaky);
    },
    writeCells: async () => {
      throw new GuidedNotesError('WRITE_FAILED', leaky);
    },
  };
  await start(failing);

  const created = await call('POST', '/api/sessions', undefined, {
    teacherPassword: PASSWORD,
    groupCount: 2,
  });
  const { code, teacherToken } = created.json() as { code: string; teacherToken: string };
  const res = await call('POST', `/api/sessions/${code}/import`, teacherToken, {
    sheetUrl: SHEET_URL,
  });
  expect(res.statusCode).toBe(422);

  await waitForLog(/guided notes import failed/);
  expect(logs.join('\n')).toContain('SHEET_UNREADABLE'); // 只記錄錯誤分類
  expectNoSecrets([SHEET_URL, SHEET_ID, 'sa@proj.iam', 'quota exceeded', PASSWORD, teacherToken]);
});

it('Google 寫入失敗時（匯出），日誌只記錄錯誤分類，不含連結或 Google 的原始訊息', async () => {
  // 讀取正常（真的走到寫入），只有 writeCells 拋出含敏感內容的錯誤。
  await app.close();
  logs.length = 0;
  const leaky = `permission denied writing ${SHEET_URL} as sa@proj.iam`;
  const writeCells = vi.fn(async () => {
    throw new GuidedNotesError('WRITE_FAILED', leaky);
  });
  await start({ read: (url) => gateway.read(url), writeCells });

  const created = await call('POST', '/api/sessions', undefined, {
    teacherPassword: PASSWORD,
    groupCount: 2,
  });
  const { code, teacherToken } = created.json() as { code: string; teacherToken: string };
  const base = `/api/sessions/${code}`;
  expect(
    (await call('POST', `${base}/import`, teacherToken, { sheetUrl: SHEET_URL })).statusCode,
  ).toBe(200);
  const joined = await call('POST', `${base}/join`, undefined, { groupNumber: 1 });
  const { studentToken } = joined.json() as { studentToken: string };
  await call('POST', `${base}/start`, teacherToken);
  await call('POST', `${base}/submissions`, studentToken, { question: 1, answers: [ANSWER] });
  await call('POST', `${base}/end`, teacherToken);

  const res = await call('POST', `${base}/export`, teacherToken);
  expect(res.statusCode).toBe(502);
  expect(writeCells).toHaveBeenCalledTimes(1);

  await waitForLog(/guided notes export failed/);
  expect(logs.join('\n')).toContain('WRITE_FAILED'); // 只記錄錯誤分類
  expectNoSecrets([
    SHEET_URL,
    SHEET_ID,
    'sa@proj.iam',
    'permission denied',
    ANSWER,
    PASSWORD,
    teacherToken,
    studentToken,
  ]);
});
