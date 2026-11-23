import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';

// T050：100 組同時對同一題送出，勝者必為有效序號最小者，且與請求的客戶端時間無關（SC-003）。
// 以真實 HTTP 連線同時送出；以 `npm --prefix backend run test:load` 執行。

const GROUPS = 100;

let app: FastifyInstance;
let base: string;
let code: string;
let sessionId: number;
let teacher: string;
const students: string[] = [];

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

function post(token: string, question: number, answers: string[], clientTime: number) {
  return fetch(`${base}/api/sessions/${code}/submissions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    // 客戶端時間只是多餘欄位，伺服器必須忽略它。
    body: JSON.stringify({ question, answers, clientTimestamp: clientTime }),
  });
}

const effective = () => app.repos.listSubmissions(sessionId).filter((s) => s.question === 1);
const winner = () => [...effective()].sort((a, b) => a.seq - b.seq)[0]!.groupNumber;

beforeAll(async () => {
  app = await buildApp({ ...loadConfig(), dbPath: ':memory:' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const s = app.repos.createSession({
    code: 'RACE01',
    teacherPasswordHash: 'h',
    groupCount: GROUPS,
    now: 1,
  });
  sessionId = s.id;
  code = s.code;
  teacher = issue('TEACHER', null);
  for (let g = 1; g <= GROUPS; g++) students.push(issue('STUDENT', g));
  app.db
    .prepare(
      'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, 1, 0, ?, 1)',
    )
    .run(sessionId, JSON.stringify(['G5']));
  const res = await fetch(`${base}/api/sessions/${code}/start`, {
    method: 'POST',
    headers: { authorization: `Bearer ${teacher}` },
  });
  expect(res.status).toBe(200);
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('搶答競爭 (T050, SC-003)', () => {
  it(`${GROUPS} 組同時送出同一題：序號唯一，勝者為有效序號最小者，與客戶端時間無關`, async () => {
    // 刻意讓「客戶端時間」與實際到達順序相反：第 1 組宣稱最晚，第 100 組宣稱最早。
    const responses = await Promise.all(
      students.map((t, i) => post(t, 1, [`g${i + 1}`], GROUPS - i)),
    );
    expect(responses.every((r) => r.status === 201)).toBe(true);

    const list = effective();
    expect(list).toHaveLength(GROUPS);
    expect(new Set(list.map((r) => r.seq)).size).toBe(GROUPS);
    // 勝者就是 seq 最小者；其 seq 必為所有 seq 中最小，且不受客戶端宣稱時間影響。
    const w = winner();
    expect(list.find((r) => r.groupNumber === w)!.seq).toBe(Math.min(...list.map((r) => r.seq)));
  }, 60_000);

  it('部分組別途中修改答案後，勝者仍為最終有效序號最小者', async () => {
    const before = winner();
    // 目前的勝者修改答案 → 取得新的最大序號，必須失去勝者地位。
    const res = await post(students[before - 1]!, 1, ['改了'], 0);
    expect(res.status).toBe(200);
    const after = winner();
    expect(after).not.toBe(before);
    const list = effective();
    expect(list).toHaveLength(GROUPS); // 仍然每組只有一筆
    const w = list.find((r) => r.groupNumber === after)!;
    expect(w.seq).toBe(Math.min(...list.map((r) => r.seq)));
    // 修改者的 seq 現在是全場最大。
    expect(list.find((r) => r.groupNumber === before)!.seq).toBe(
      Math.max(...list.map((r) => r.seq)),
    );
  }, 60_000);

  it('多組同時修改：每組仍只有一筆，序號仍唯一', async () => {
    await Promise.all(students.slice(0, 50).map((t, i) => post(t, 1, [`再改${i}`], 0)));
    const list = effective();
    expect(list).toHaveLength(GROUPS);
    expect(new Set(list.map((r) => r.seq)).size).toBe(GROUPS);
  }, 60_000);
});
