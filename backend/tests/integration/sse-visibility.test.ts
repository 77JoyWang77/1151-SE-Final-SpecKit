import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';
import { commitChange } from '../../src/sync/commit.js';
import type { SyncChange } from '../../src/sync/event-bus.js';
import { injectAndValidate } from '../contract/helpers.js';
import { connectSse, type SseConnection } from '../helpers/sse-client.js';

// T024：SSE 事件的角色與組別過濾，以及快照與事件的版本一致性（sse-events.md、FR-021、FR-029）。

let app: FastifyInstance;
let base: string;
let sessionId: number;
let code: string;
const tokens: Record<string, string> = {};
const conns: SseConnection[] = [];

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

async function state(token: string) {
  const res = await injectAndValidate(app, {
    method: 'GET',
    url: `/api/sessions/${code}/state`,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return res.body as Record<string, unknown> & { version: number };
}

// 模擬 US3 的提交寫入：同一交易內寫入，seq = 該交易的新 version；commit 後才發布事件。
function submit(group: number, question: number, answers: string[]) {
  return commitChange(
    { repos: app.repos, bus: app.bus },
    sessionId,
    { groupNumber: group },
    (ctx) => {
      const existing = app.db
        .prepare(
          'SELECT 1 FROM submissions WHERE session_id = ? AND question_number = ? AND group_number = ?',
        )
        .get(sessionId, question, group);
      app.db
        .prepare(
          `INSERT INTO submissions (session_id, question_number, group_number, answers, seq, received_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (session_id, question_number, group_number)
           DO UPDATE SET answers = excluded.answers, seq = excluded.seq, received_at = excluded.received_at`,
        )
        .run(sessionId, question, group, JSON.stringify(answers), ctx.version, 1);
      return { revised: Boolean(existing) };
    },
    (r): SyncChange => ({
      kind: 'submission',
      question,
      groupNumber: group,
      answers,
      seq: r.version,
      revised: r.result.revised,
      receivedAt: 1,
      version: r.version,
      publicVersion: r.publicVersion,
      ownVersion: r.ownVersion!,
    }),
  );
}

function changePhase(phase: 'IN_PROGRESS' | 'ENDED') {
  return commitChange(
    { repos: app.repos, bus: app.bus },
    sessionId,
    { public: true },
    () => app.db.prepare('UPDATE sessions SET phase = ? WHERE id = ?').run(phase, sessionId),
    (r): SyncChange => ({
      kind: 'phase',
      phase,
      version: r.version,
      publicVersion: r.publicVersion,
    }),
  );
}

beforeEach(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' });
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
  tokens.teacher = issue('TEACHER', null);
  tokens.g1 = issue('STUDENT', 1);
  tokens.g1b = issue('STUDENT', 1); // 同組另一位成員
  tokens.g2 = issue('STUDENT', 2);
  for (const [n, cells] of [
    [1, ['G5']],
    [2, ['G6', 'G7']],
  ] as const) {
    app.db
      .prepare(
        'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, ?)',
      )
      .run(sessionId, n, JSON.stringify(cells), cells.length);
  }
  conns.length = 0;
});

afterEach(async () => {
  for (const c of conns) await c.close();
  await app.close();
});

describe('SSE 事件的角色與組別過濾 (T024)', () => {
  it('phase 事件老師與學生皆收到', async () => {
    const t = await openSse(tokens.teacher!);
    const s1 = await openSse(tokens.g1!);
    const s2 = await openSse(tokens.g2!);
    changePhase('IN_PROGRESS');
    for (const c of [t, s1, s2]) {
      const m = await c.next('phase');
      expect(m?.json()).toMatchObject({ phase: 'IN_PROGRESS' });
    }
  });

  it('questions 事件老師與學生皆收到，並帶完整題號清單', async () => {
    const t = await openSse(tokens.teacher!);
    const s1 = await openSse(tokens.g1!);
    commitChange(
      { repos: app.repos, bus: app.bus },
      sessionId,
      { public: true },
      () => 0,
      (r): SyncChange => ({
        kind: 'questions',
        questions: [
          { number: 1, blankCount: 1 },
          { number: 2, blankCount: 2 },
        ],
        version: r.version,
        publicVersion: r.publicVersion,
      }),
    );
    for (const c of [t, s1]) {
      const m = await c.next('questions');
      expect(m?.json().questions).toEqual([
        { number: 1, blankCount: 1 },
        { number: 2, blankCount: 2 },
      ]);
    }
  });

  it('提交：老師收到 submission，該組（含同組其他成員）收到 ack，他組什麼都收不到', async () => {
    changePhase('IN_PROGRESS');
    const t = await openSse(tokens.teacher!);
    const s1 = await openSse(tokens.g1!);
    const s1b = await openSse(tokens.g1b!);
    const s2 = await openSse(tokens.g2!);

    submit(1, 2, ['CPU', 'RAM']);

    const sub = await t.next('submission');
    expect(sub?.json()).toMatchObject({
      question: 2,
      groupNumber: 1,
      answers: ['CPU', 'RAM'],
      revised: false,
    });
    expect(sub?.json().seq).toEqual(expect.any(Number));

    for (const c of [s1, s1b]) {
      const ack = await c.next('ack');
      expect(ack?.json()).toMatchObject({ question: 2, answers: ['CPU', 'RAM'], revised: false });
    }
    await s2.expectSilence(150);
    expect(t.messages.some((m) => m.event === 'ack')).toBe(false);
    expect(s1.messages.some((m) => m.event === 'submission')).toBe(false);
  });

  it('修改：submission 帶 revised: true；ack 帶最新答案', async () => {
    changePhase('IN_PROGRESS');
    const t = await openSse(tokens.teacher!);
    const s1 = await openSse(tokens.g1!);
    submit(1, 1, ['a']);
    await t.next('submission');
    await s1.next('ack');
    submit(1, 1, ['b']);
    expect((await t.next('submission'))?.json()).toMatchObject({ answers: ['b'], revised: true });
    expect((await s1.next('ack'))?.json()).toMatchObject({ answers: ['b'], revised: true });
  });

  it('學生收到的事件不含全域 version、seq、rank、他組資訊（逐欄位檢查）', async () => {
    changePhase('IN_PROGRESS');
    const s1 = await openSse(tokens.g1!);
    submit(2, 1, ['other-group-secret']); // 他組提交，不得有任何跡象
    submit(1, 1, ['mine']);
    const ack = await s1.next('ack');
    expect(Object.keys(ack!.json()).sort()).toEqual(['answers', 'question', 'revised', 'version']);
    for (const m of s1.messages) {
      const text = m.data ?? '';
      expect(text).not.toContain('seq');
      expect(text).not.toContain('rank');
      expect(text).not.toContain('groupNumber');
      expect(text).not.toContain('other-group-secret');
    }
  });

  it('側通道：他組提交多次，學生收到的事件版本與 GET /state 的 version 完全不變', async () => {
    changePhase('IN_PROGRESS');
    const s2Before = await state(tokens.g2!);
    const s2 = await openSse(tokens.g2!);
    for (let i = 0; i < 5; i++) submit(1, 1, [`a${i}`]);
    await s2.expectSilence(150);
    const s2After = await state(tokens.g2!);
    expect(s2After.version).toBe(s2Before.version);
  });
});

describe('快照與事件的版本一致性 (T024)', () => {
  it('收到任一事件後立即呼叫 GET /state，其 version 必須 ≥ 該事件的 version（同一角色的游標）', async () => {
    const t = await openSse(tokens.teacher!);
    const s1 = await openSse(tokens.g1!);
    changePhase('IN_PROGRESS');
    submit(1, 1, ['a']);
    submit(2, 1, ['b']);
    submit(1, 1, ['c']);
    changePhase('ENDED');

    for (const [conn, token] of [
      [t, tokens.teacher!],
      [s1, tokens.g1!],
    ] as const) {
      // 取走該連線目前所有事件，逐一比對快照
      await new Promise((r) => setTimeout(r, 100));
      for (const m of conn.messages) {
        const snap = await state(token);
        expect(snap.version).toBeGreaterThanOrEqual(Number(m.json().version));
        expect(Number(m.id)).toBe(Number(m.json().version)); // id: 欄位等於 version
      }
    }
  });

  it('每位學生的事件版本單調遞增，且同一次階段變更後與 GET /state 一致', async () => {
    const s1 = await openSse(tokens.g1!);
    changePhase('IN_PROGRESS');
    submit(1, 1, ['a']);
    changePhase('ENDED');
    await new Promise((r) => setTimeout(r, 150));
    const versions = s1.messages.map((m) => Number(m.json().version));
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(versions.length);
    const snap = await state(tokens.g1!);
    expect(snap.version).toBe(versions[versions.length - 1]);
  });
});

describe('GET /state 的資料隔離 (T028、T024)', () => {
  beforeEach(() => {
    changePhase('IN_PROGRESS');
    submit(1, 1, ['alpha']);
    submit(2, 1, ['beta-secret']);
    submit(2, 2, ['x', 'y']);
  });

  it('老師：附全部提交（含 seq）與全域 version', async () => {
    const st = await state(tokens.teacher!);
    expect(st.submissions).toHaveLength(3);
    expect(st.mySubmissions).toBeUndefined();
    expect(st.version).toBe(app.repos.getSessionById(sessionId)!.version);
    for (const s of st.submissions as Array<Record<string, unknown>>) {
      expect(s).toHaveProperty('seq');
      expect(s).toHaveProperty('groupNumber');
    }
  });

  it('學生：只附自己組別的提交，不含他組的組別、順序或答案，也沒有 seq', async () => {
    const st = await state(tokens.g1!);
    expect(st.mySubmissions).toEqual([{ question: 1, answers: ['alpha'] }]);
    expect(st.submissions).toBeUndefined();
    const text = JSON.stringify(st);
    expect(text).not.toContain('beta-secret');
    expect(text).not.toContain('seq');
    expect(text).not.toContain('groupNumber');
  });

  it('學生的 version 是學生游標，不是全域 version', async () => {
    const st = await state(tokens.g1!);
    expect(st.version).toBe(app.repos.studentCursor(sessionId, 1));
    expect(st.version).not.toBe(app.repos.getSessionById(sessionId)!.version);
  });

  it('回傳階段、題號清單（含 blankCount）、組數與代碼，符合契約', async () => {
    const st = await state(tokens.g1!);
    expect(st).toMatchObject({
      code: 'AAAAAA',
      phase: 'IN_PROGRESS',
      groupCount: 5,
      questions: [
        { number: 1, blankCount: 1 },
        { number: 2, blankCount: 2 },
      ],
    });
  });

  it('401：沒有 token；404：活動代碼不存在（已驗證 token）', async () => {
    expect(
      (await injectAndValidate(app, { method: 'GET', url: `/api/sessions/${code}/state` }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await injectAndValidate(app, {
          method: 'GET',
          url: '/api/sessions/ZZZZZ9/state',
          headers: { authorization: `Bearer ${tokens.teacher}` },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('新連線的使用者立刻取得目前權威階段（FR-011）', async () => {
    changePhase('ENDED');
    expect((await state(tokens.g2!)).phase).toBe('ENDED');
  });
});
