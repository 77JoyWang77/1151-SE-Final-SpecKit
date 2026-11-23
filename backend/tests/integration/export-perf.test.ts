import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { FakeGuidedNotesGateway } from '../../src/guided-notes/fake-gateway.js';
import { injectAndValidate } from '../contract/helpers.js';
import { loadFixture } from '../helpers/fixtures.js';

// T065：50 題皆有勝者時的匯出效能（SC-008）。經 FakeGuidedNotesGateway 量測「重新讀取、解析、
// 批次寫入」；真實 Google Sheets 的耗時與 15 秒門檻由 T070（sheets-smoke）驗證。

const URL_50 = 'https://docs.google.com/spreadsheets/d/fifty-export/edit';
const LIMIT_MS = 15_000;

let app: FastifyInstance;
let gateway: FakeGuidedNotesGateway;

beforeEach(async () => {
  gateway = new FakeGuidedNotesGateway();
  gateway.load(URL_50, loadFixture('fifty-questions.json'));
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { gateway });
});

afterEach(async () => {
  await app.close();
});

it('50 題皆有勝者，匯出在 15 秒內完成，50 題全部寫入', async () => {
  const call = (url: string, token: string | null, payload?: object) =>
    injectAndValidate(app, {
      method: 'POST',
      url,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(payload ? { payload } : {}),
    });

  const created = await call('/api/sessions', null, {
    teacherPassword: 'secret-pass',
    groupCount: 2,
  });
  const { code, teacherToken } = created.body as { code: string; teacherToken: string };
  await call(`/api/sessions/${code}/import`, teacherToken, { sheetUrl: URL_50 });
  const joined = await call(`/api/sessions/${code}/join`, null, { groupNumber: 1 });
  const student = (joined.body as { studentToken: string }).studentToken;
  await call(`/api/sessions/${code}/start`, teacherToken);
  for (let q = 1; q <= 50; q++) {
    await call(`/api/sessions/${code}/submissions`, student, {
      question: q,
      answers: [`答案 ${q}`],
    });
  }
  await call(`/api/sessions/${code}/end`, teacherToken);

  const started = performance.now();
  const res = await call(`/api/sessions/${code}/export`, teacherToken);
  const elapsed = performance.now() - started;

  expect(res.statusCode).toBe(200);
  expect((res.body as { written: unknown[] }).written).toHaveLength(50);
  expect(gateway.writes).toHaveLength(1);
  expect(gateway.writes[0]!.writes).toHaveLength(50);
  expect(elapsed).toBeLessThan(LIMIT_MS);
});
