import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse } from '../helpers/sse-client.js';

// T041：POST /start、POST /end（quickstart V1、V5、V6）。

let app: FastifyInstance;
let base: string;
let sessionId: number;
let code: string;
let teacherToken: string;
let studentToken: string;

function issue(role: 'TEACHER' | 'STUDENT', group: number | null): string {
  const token = generateToken();
  app.repos.insertToken({
    tokenHash: hashToken(token),
    sessionId,
    role,
    groupNumber: group,
    now: 1,
  });
  return token;
}

function addQuestion(number: number): void {
  app.db
    .prepare(
      'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, 1)',
    )
    .run(sessionId, number, JSON.stringify([`G${number + 4}`]));
}

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const post = (path: string, token?: string) =>
  injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/${path}`,
    headers: token ? auth(token) : {},
  });
const state = (token: string) =>
  injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/state`,
    headers: auth(token),
  });
const phaseOf = () => app.repos.getSessionById(sessionId)!.phase;
const versionOf = () => app.repos.getSessionById(sessionId)!.version;

async function connect(token: string) {
  const t = await injectAndValidate(app, {
    method: 'POST',
    url: `/api/sessions/${code}/events-ticket`,
    headers: auth(token),
  });
  const ticket = (t.body as { ticket: string }).ticket;
  return connectSse(`${base}/api/sessions/${code}/events?ticket=${ticket}`);
}

beforeEach(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' }, { keepAliveMs: 60_000 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const s = app.repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  });
  sessionId = s.id;
  code = s.code;
  teacherToken = issue('TEACHER', null);
  studentToken = issue('STUDENT', 3);
});

afterEach(async () => {
  await app.close();
});

describe('POST /start', () => {
  it('老師開啟：200、階段 IN_PROGRESS、version +1，回應符合 SessionState 契約', async () => {
    addQuestion(1);
    const before = versionOf();
    const res = await post('start', teacherToken);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ phase: 'IN_PROGRESS', version: before + 1 });
    expect(phaseOf()).toBe('IN_PROGRESS');
    expect(versionOf()).toBe(before + 1);
  });

  it('沒有匯入題目：409 NO_QUESTIONS_IMPORTED，階段與 version 不變', async () => {
    const before = versionOf();
    const res = await post('start', teacherToken);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ error: 'NO_QUESTIONS_IMPORTED' });
    expect(phaseOf()).toBe('NOT_STARTED');
    expect(versionOf()).toBe(before);
  });

  it('已在進行中再開啟：409 INVALID_PHASE，version 不變', async () => {
    addQuestion(1);
    await post('start', teacherToken);
    const before = versionOf();
    const res = await post('start', teacherToken);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
    expect(versionOf()).toBe(before);
  });

  it('已結束不可重新開啟：409 INVALID_PHASE，階段仍為 ENDED', async () => {
    addQuestion(1);
    await post('start', teacherToken);
    await post('end', teacherToken);
    const res = await post('start', teacherToken);
    expect(res.statusCode).toBe(409);
    expect(phaseOf()).toBe('ENDED');
  });

  it('學生 token：403 且階段不變（SC-009、V6）', async () => {
    addQuestion(1);
    const before = versionOf();
    const res = await post('start', studentToken);
    expect(res.statusCode).toBe(403);
    expect(phaseOf()).toBe('NOT_STARTED');
    expect(versionOf()).toBe(before);
  });

  it('沒有 token：401 且階段不變', async () => {
    addQuestion(1);
    const res = await post('start');
    expect(res.statusCode).toBe(401);
    expect(phaseOf()).toBe('NOT_STARTED');
  });
});

describe('POST /end', () => {
  it('老師結束：200、階段 ENDED、version +1', async () => {
    addQuestion(1);
    await post('start', teacherToken);
    const before = versionOf();
    const res = await post('end', teacherToken);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ phase: 'ENDED', version: before + 1 });
    expect(phaseOf()).toBe('ENDED');
  });

  it('尚未開始就結束：409 INVALID_PHASE', async () => {
    const res = await post('end', teacherToken);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ error: 'INVALID_PHASE' });
    expect(phaseOf()).toBe('NOT_STARTED');
  });

  it('重複結束：409 INVALID_PHASE，version 不變', async () => {
    addQuestion(1);
    await post('start', teacherToken);
    await post('end', teacherToken);
    const before = versionOf();
    const res = await post('end', teacherToken);
    expect(res.statusCode).toBe(409);
    expect(versionOf()).toBe(before);
  });

  it('學生 token：403；沒有 token：401；階段不變', async () => {
    addQuestion(1);
    await post('start', teacherToken);
    expect((await post('end', studentToken)).statusCode).toBe(403);
    expect((await post('end')).statusCode).toBe(401);
    expect(phaseOf()).toBe('IN_PROGRESS');
  });
});

describe('階段事件與快照', () => {
  it('開啟與結束都推送 phase 事件給老師與學生；事件 version 與各自游標一致', async () => {
    addQuestion(1);
    const t = await connect(teacherToken);
    const s = await connect(studentToken);

    await post('start', teacherToken);
    const te = await t.next('phase');
    const se = await s.next('phase');
    expect(te!.json()).toMatchObject({ phase: 'IN_PROGRESS' });
    expect(se!.json()).toMatchObject({ phase: 'IN_PROGRESS' });
    // 事件發布時資料已 commit：立刻抓快照，version 必須不小於事件 version。
    const ts = (await state(teacherToken)).body as { version: number };
    const ss = (await state(studentToken)).body as { version: number };
    expect(ts.version).toBeGreaterThanOrEqual(te!.json().version as number);
    expect(ss.version).toBeGreaterThanOrEqual(se!.json().version as number);

    await post('end', teacherToken);
    expect((await t.next('phase'))!.json()).toMatchObject({ phase: 'ENDED' });
    expect((await s.next('phase'))!.json()).toMatchObject({ phase: 'ENDED' });
    await t.close();
    await s.close();
  });

  it('失敗的操作不推送任何事件', async () => {
    const t = await connect(teacherToken);
    await post('start', teacherToken); // 沒有題目：失敗
    await post('end', teacherToken); // 尚未開始：失敗
    await t.expectSilence(150);
    await t.close();
  });

  it('學生的 phase 事件不含全域版本：階段變更後學生游標只多 1（public_version）', async () => {
    addQuestion(1);
    const before = (await state(studentToken)).body as { version: number };
    await post('start', teacherToken);
    const after = (await state(studentToken)).body as { version: number };
    expect(after.version).toBe(before.version + 1);
  });

  it('新連線與重新整理立即取得目前階段（老師與學生）', async () => {
    addQuestion(1);
    await post('start', teacherToken);
    expect((await state(teacherToken)).body).toMatchObject({ phase: 'IN_PROGRESS' });
    expect((await state(studentToken)).body).toMatchObject({ phase: 'IN_PROGRESS' });
    await post('end', teacherToken);
    expect((await state(studentToken)).body).toMatchObject({ phase: 'ENDED' });
  });
});

describe('併發', () => {
  it('同時送出兩次 start：只有一次成功，version 只 +1', async () => {
    addQuestion(1);
    const before = versionOf();
    const results = await Promise.all([post('start', teacherToken), post('start', teacherToken)]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    expect(versionOf()).toBe(before + 1);
  });

  it('同時 start 與 end 不會產生不可能的狀態', async () => {
    addQuestion(1);
    await Promise.all([post('start', teacherToken), post('end', teacherToken)]);
    expect(['NOT_STARTED', 'IN_PROGRESS', 'ENDED']).toContain(phaseOf());
    // 若 end 先到會失敗（尚未開始），因此不可能停在 ENDED 而沒經過 IN_PROGRESS 的版本跳躍。
    const v = versionOf();
    expect(v === 1 || v === 2).toBe(true);
  });
});

describe('重啟恢復', () => {
  it('以檔案資料庫：開啟後關閉伺服器、重新啟動，階段與 version 不變，原 token 仍有效', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-restart-'));
    const dbPath = path.join(dir, 'buzz.sqlite');
    const first = await buildApp({ ...loadConfig(), dbPath }, { keepAliveMs: 60_000 });
    try {
      const s = first.repos.createSession({
        code: 'RESTRT',
        teacherPasswordHash: 'h',
        groupCount: 3,
        now: 1,
      });
      const token = generateToken();
      first.repos.insertToken({
        tokenHash: hashToken(token),
        sessionId: s.id,
        role: 'TEACHER',
        groupNumber: null,
        now: 1,
      });
      first.db
        .prepare(
          'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, 1, 0, ?, 1)',
        )
        .run(s.id, JSON.stringify(['G5']));
      const started = await first.inject({
        method: 'POST',
        url: '/api/sessions/RESTRT/start',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(started.statusCode).toBe(200);
      const before = started.json() as { phase: string; version: number };
      await first.close();

      const second = await buildApp({ ...loadConfig(), dbPath }, { keepAliveMs: 60_000 });
      try {
        const res = await second.inject({
          method: 'GET',
          url: '/api/sessions/RESTRT/state',
          headers: { authorization: `Bearer ${token}` },
        });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toMatchObject({ phase: 'IN_PROGRESS', version: before.version });
        // 重啟後不可重開已結束的活動，也不可重複開啟進行中的活動。
        const again = await second.inject({
          method: 'POST',
          url: '/api/sessions/RESTRT/start',
          headers: { authorization: `Bearer ${token}` },
        });
        expect(again.statusCode).toBe(409);
      } finally {
        await second.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
