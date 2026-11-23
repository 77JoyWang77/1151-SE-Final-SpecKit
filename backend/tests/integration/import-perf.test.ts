import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { FakeGuidedNotesGateway } from '../../src/guided-notes/fake-gateway.js';
import { injectAndValidate } from '../contract/helpers.js';
import { loadFixture } from '../helpers/fixtures.js';

// T033：50 題匯入效能（SC-001）。經 FakeGuidedNotesGateway 量測「解析＋寫入資料庫」；
// 真實 Google Sheets 的 50 題耗時與 10 秒門檻由 T039（sheets-smoke）驗證。

const URL_50 = 'https://docs.google.com/spreadsheets/d/fifty-questions/edit';
const LIMIT_MS = 10_000;

let app: FastifyInstance;

beforeEach(async () => {
  const gateway = new FakeGuidedNotesGateway();
  gateway.load(URL_50, loadFixture('fifty-questions.json'));
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { gateway });
});

afterEach(async () => {
  await app.close();
});

it('50 題快照在 10 秒內完成匯入，題號 1–50 全部寫入資料庫', async () => {
  const created = await injectAndValidate(app, {
    method: 'POST',
    url: '/api/sessions',
    payload: { teacherPassword: 'secret-pass', groupCount: 3 },
  });
  const { code, teacherToken } = created.body as { code: string; teacherToken: string };

  const started = performance.now();
  const res = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/import`,
    headers: { authorization: `Bearer ${teacherToken}` },
    payload: { sheetUrl: URL_50 },
  });
  const elapsed = performance.now() - started;

  expect(res.statusCode).toBe(200);
  const { questions } = res.body as { questions: Array<{ number: number; blankCount: number }> };
  expect(questions.map((q) => q.number)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  expect(questions.every((q) => q.blankCount === 1)).toBe(true);

  const rows = app.db
    .prepare(
      `SELECT COUNT(*) AS n FROM questions q JOIN sessions s ON s.id = q.session_id WHERE s.code = ?`,
    )
    .get(code) as { n: number };
  expect(rows.n).toBe(50);
  expect(elapsed).toBeLessThan(LIMIT_MS);
});
