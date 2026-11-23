import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { FakeGuidedNotesGateway } from '../../src/guided-notes/fake-gateway.js';
import { injectAndValidate } from '../contract/helpers.js';
import { loadFixture } from '../helpers/fixtures.js';

// T081：GET /api/sessions/{code}/export.csv（FR-026、FR-027；quickstart V19）。

const GROUP_URL = 'https://docs.google.com/spreadsheets/d/csv-group/edit';
const BOM = '﻿';

let app: FastifyInstance;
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

const downloadCsv = (token: string | null = teacher) =>
  call('GET', `/api/sessions/${code}/export.csv`, token);

async function submit(group: number, question: number, answers: string[]) {
  const res = await call('POST', `/api/sessions/${code}/submissions`, students[group]!, {
    question,
    answers,
  });
  // 首次送出 201、修改 200（contracts/openapi.yaml）
  expect([200, 201]).toContain(res.statusCode);
}

const snapshotDb = () => ({
  session: app.db
    .prepare('SELECT phase, version, public_version FROM sessions WHERE code = ?')
    .get(code),
  submissions: app.db.prepare('SELECT * FROM submissions ORDER BY seq').all(),
  groupVersions: app.db.prepare('SELECT * FROM group_versions ORDER BY group_number').all(),
});

beforeEach(async () => {
  const gateway = new FakeGuidedNotesGateway();
  gateway.load(GROUP_URL, loadFixture('group-template.json'));
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { gateway });

  const created = await call('POST', '/api/sessions', null, {
    teacherPassword: 'secret-pass',
    groupCount: 3,
  });
  ({ code, teacherToken: teacher } = created.body as { code: string; teacherToken: string });
  await call('POST', `/api/sessions/${code}/import`, teacher, { sheetUrl: GROUP_URL });
  for (const g of [1, 2, 3]) {
    const joined = await call('POST', `/api/sessions/${code}/join`, null, { groupNumber: g });
    students[g] = (joined.body as { studentToken: string }).studentToken;
  }
  await call('POST', `/api/sessions/${code}/start`, teacher);
});

afterEach(async () => {
  await app.close();
});

describe('GET /export.csv：成功', () => {
  it('200：UTF-8 含 BOM 的 CSV，內容與資料庫提交一致（順位、題組每格一列、危險開頭加單引號）', async () => {
    await submit(2, 1, ['二組答一']);
    await submit(1, 1, ['=1+1']);
    await submit(3, 2, ['子一', '子二', '子三']);
    await submit(2, 1, ['二組改答']); // 修改：新序號，名次落到一組之後
    await call('POST', `/api/sessions/${code}/end`, teacher);

    const res = await downloadCsv();
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['content-type'])).toMatch(/^text\/csv; charset=utf-8/);
    expect(String(res.headers['content-disposition'])).toMatch(
      /^attachment; filename="[^"]+\.csv"$/,
    );
    expect(res.raw.startsWith(BOM)).toBe(true);
    expect(res.raw).toBe(
      BOM +
        [
          'question,group,blank_index,answer,rank',
          "1,1,1,'=1+1,1",
          '1,2,1,二組改答,2',
          '2,3,1,子一,1',
          '2,3,2,子二,1',
          '2,3,3,子三,1',
        ].join('\r\n') +
        '\r\n',
    );
  });

  it('唯讀：下載前後 version、階段、提交與組別版本皆不變；重複下載結果相同', async () => {
    await submit(1, 1, ['甲']);
    await call('POST', `/api/sessions/${code}/end`, teacher);
    const before = snapshotDb();
    const first = await downloadCsv();
    const second = await downloadCsv();
    expect(snapshotDb()).toEqual(before);
    expect(second.raw).toBe(first.raw);
  });

  it('沒有任何提交：只有標題列', async () => {
    await call('POST', `/api/sessions/${code}/end`, teacher);
    const res = await downloadCsv();
    expect(res.statusCode).toBe(200);
    expect(res.raw).toBe(`${BOM}question,group,blank_index,answer,rank\r\n`);
  });
});

describe('GET /export.csv：拒絕時不回傳任何作答資料', () => {
  it.each(['NOT_STARTED', 'IN_PROGRESS'] as const)(
    '409 INVALID_PHASE：階段為 %s',
    async (phase) => {
      await submit(1, 1, ['秘密答案']);
      if (phase === 'NOT_STARTED') {
        app.db.prepare('UPDATE sessions SET phase = ? WHERE code = ?').run(phase, code);
      }
      const res = await downloadCsv();
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
      expect(res.raw).not.toContain('秘密答案');
    },
  );

  it('403：學生 token（即使已結束）', async () => {
    await submit(1, 1, ['秘密答案']);
    await call('POST', `/api/sessions/${code}/end`, teacher);
    const res = await downloadCsv(students[1]!);
    expect(res.statusCode).toBe(403);
    expect(res.raw).not.toContain('秘密答案');
  });

  it('401：沒有 token', async () => {
    await submit(1, 1, ['秘密答案']);
    await call('POST', `/api/sessions/${code}/end`, teacher);
    const res = await downloadCsv(null);
    expect(res.statusCode).toBe(401);
    expect(res.raw).not.toContain('秘密答案');
  });

  it('401：另一個活動的老師 token', async () => {
    await call('POST', `/api/sessions/${code}/end`, teacher);
    const other = await call('POST', '/api/sessions', null, {
      teacherPassword: 'other-pass',
      groupCount: 2,
    });
    const res = await downloadCsv((other.body as { teacherToken: string }).teacherToken);
    expect(res.statusCode).toBe(401);
  });

  it('404：活動代碼不存在', async () => {
    const res = await call('GET', '/api/sessions/ZZZZZZ/export.csv', teacher);
    expect(res.statusCode).toBe(404);
  });
});
