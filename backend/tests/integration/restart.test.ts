import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/server.js';
import { loadConfig } from '../../src/config.js';
import { generateToken, hashToken } from '../../src/domain/access.js';

// T051：寫入並修改提交後關閉並重開資料庫，最新答案、有效 seq 順位、階段與 version 完全一致（FR-024、SC-010、V12）。

describe('重啟恢復 (T051)', () => {
  it('關閉並重開資料庫後，提交、順位、階段與 version 完全一致，也不重複', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'submissions-restart-'));
    const dbPath = path.join(dir, 'buzz.sqlite');
    const config = { ...loadConfig(), dbPath };
    const first = await buildApp(config, { keepAliveMs: 60_000 });
    const tokens: Record<string, string> = {};
    let before: unknown;
    try {
      const s = first.repos.createSession({
        code: 'RESTRT',
        teacherPasswordHash: 'h',
        groupCount: 4,
        now: 1,
      });
      const issue = (name: string, role: 'TEACHER' | 'STUDENT', g: number | null) => {
        const t = generateToken();
        first.repos.insertToken({
          tokenHash: hashToken(t),
          sessionId: s.id,
          role,
          groupNumber: g,
          now: 1,
        });
        tokens[name] = t;
      };
      issue('teacher', 'TEACHER', null);
      issue('g1', 'STUDENT', 1);
      issue('g2', 'STUDENT', 2);
      const insQ = first.db.prepare(
        'INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count) VALUES (?, ?, 0, ?, ?)',
      );
      insQ.run(s.id, 1, JSON.stringify(['G5']), 1);
      insQ.run(s.id, 2, JSON.stringify(['G6', 'G7']), 2);

      const call = (name: string, p: string, payload?: unknown) =>
        first.inject({
          method: 'POST',
          url: `/api/sessions/RESTRT/${p}`,
          headers: { authorization: `Bearer ${tokens[name]}` },
          ...(payload ? { payload } : {}),
        });
      expect((await call('teacher', 'start')).statusCode).toBe(200);
      expect((await call('g1', 'submissions', { question: 1, answers: ['甲'] })).statusCode).toBe(
        201,
      );
      expect((await call('g2', 'submissions', { question: 1, answers: ['乙'] })).statusCode).toBe(
        201,
      );
      expect(
        (await call('g1', 'submissions', { question: 2, answers: ['a', 'b'] })).statusCode,
      ).toBe(201);
      // g1 修改第 1 題：新 seq 變大，勝者改為 g2。
      expect((await call('g1', 'submissions', { question: 1, answers: ['甲改'] })).statusCode).toBe(
        200,
      );

      before = {
        teacher: (
          await first.inject({
            method: 'GET',
            url: '/api/sessions/RESTRT/state',
            headers: { authorization: `Bearer ${tokens.teacher}` },
          })
        ).json(),
        g1: (
          await first.inject({
            method: 'GET',
            url: '/api/sessions/RESTRT/state',
            headers: { authorization: `Bearer ${tokens.g1}` },
          })
        ).json(),
      };
    } finally {
      await first.close();
    }

    const second = await buildApp(config, { keepAliveMs: 60_000 });
    try {
      const get = async (name: string) =>
        (
          await second.inject({
            method: 'GET',
            url: '/api/sessions/RESTRT/state',
            headers: { authorization: `Bearer ${tokens[name]}` },
          })
        ).json();
      const after = { teacher: await get('teacher'), g1: await get('g1') };
      expect(after).toEqual(before); // 答案、seq、階段、version 完全一致
      const t = after.teacher as {
        phase: string;
        submissions: Array<{
          question: number;
          groupNumber: number;
          answers: string[];
          seq: number;
        }>;
      };
      expect(t.phase).toBe('IN_PROGRESS');
      expect(t.submissions).toHaveLength(3); // 沒有重複
      const q1 = t.submissions.filter((x) => x.question === 1).sort((a, b) => a.seq - b.seq);
      expect(q1.map((x) => x.groupNumber)).toEqual([2, 1]); // 順位：g2 先、修改過的 g1 後
      expect(q1[1]!.answers).toEqual(['甲改']);

      // 重啟後仍可繼續搶答，且新 seq 接續（不重用舊序號）。
      const maxSeq = Math.max(...t.submissions.map((x) => x.seq));
      const res = await second.inject({
        method: 'POST',
        url: '/api/sessions/RESTRT/submissions',
        headers: { authorization: `Bearer ${tokens.g2}` },
        payload: { question: 2, answers: ['x', 'y'] },
      });
      expect(res.statusCode).toBe(201);
      const seq = second.repos
        .listSubmissions(1)
        .find((x) => x.groupNumber === 2 && x.question === 2)!.seq;
      expect(seq).toBeGreaterThan(maxSeq);
    } finally {
      await second.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
