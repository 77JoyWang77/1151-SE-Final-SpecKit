import { describe, expect, it } from 'vitest';
import { openDb } from '../../src/store/db.js';
import { Repositories } from '../../src/store/repositories.js';

function setup() {
  const db = openDb(':memory:');
  const repos = new Repositories(db);
  const session = repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  });
  return { db, repos, session };
}

describe('withVersionBump (T009, data-model.md)', () => {
  it('公開變更：version 與 public_version 各 +1，不動任何組別計數', () => {
    const { repos, session } = setup();
    const r = repos.withVersionBump(session.id, { public: true }, () => 'ok');
    expect(r.version).toBe(1);
    expect(r.publicVersion).toBe(1);
    expect(r.ownVersion).toBeUndefined();
    expect(r.result).toBe('ok');
    const s = repos.getSessionById(session.id)!;
    expect(s.version).toBe(1);
    expect(s.publicVersion).toBe(1);
  });

  it('提交：version 與該組 own_version 各 +1，public_version 不變，他組游標不變', () => {
    const { repos, session } = setup();
    repos.withVersionBump(session.id, { public: true }, () => 0); // 例如匯入
    const a = repos.withVersionBump(session.id, { groupNumber: 1 }, () => 0);
    const b = repos.withVersionBump(session.id, { groupNumber: 2 }, () => 0);
    const a2 = repos.withVersionBump(session.id, { groupNumber: 1 }, () => 0);

    expect([a.version, b.version, a2.version]).toEqual([2, 3, 4]);
    expect([a.ownVersion, b.ownVersion, a2.ownVersion]).toEqual([1, 1, 2]);
    expect(repos.getSessionById(session.id)!.publicVersion).toBe(1);

    // 學生游標 = public_version + own_version：只受自己組別影響
    expect(repos.studentCursor(session.id, 1)).toBe(1 + 2);
    expect(repos.studentCursor(session.id, 2)).toBe(1 + 1);
    expect(repos.studentCursor(session.id, 3)).toBe(1 + 0);
  });

  it('側通道：他組提交多次，某組學生游標完全不變', () => {
    const { repos, session } = setup();
    repos.withVersionBump(session.id, { public: true }, () => 0);
    const before = repos.studentCursor(session.id, 3);
    for (let i = 0; i < 5; i++) repos.withVersionBump(session.id, { groupNumber: 1 }, () => 0);
    expect(repos.studentCursor(session.id, 3)).toBe(before);
  });

  it('fn 拋錯時整個交易回復：version、計數都不遞增，錯誤原樣拋出', () => {
    const { repos, session } = setup();
    expect(() =>
      repos.withVersionBump(session.id, { groupNumber: 1 }, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(repos.getSessionById(session.id)!.version).toBe(0);
    expect(repos.studentCursor(session.id, 1)).toBe(0);
  });

  it('fn 在交易內可看到新的 version（供 seq 使用），commit 後才回傳', () => {
    const { repos, session } = setup();
    let seen = -1;
    const r = repos.withVersionBump(session.id, { groupNumber: 1 }, (ctx) => {
      seen = ctx.version;
      return ctx.version;
    });
    expect(seen).toBe(1);
    expect(r.result).toBe(1);
    expect(repos.getSessionById(session.id)!.version).toBe(1);
  });

  it('不提供任何 public/groupNumber 也恆使 version +1', () => {
    const { repos, session } = setup();
    expect(repos.withVersionBump(session.id, {}, () => 0).version).toBe(1);
  });
});

describe('repositories 基本讀寫', () => {
  it('以 code 取得活動、儲存與以 hash 取回 token', () => {
    const { repos, session } = setup();
    expect(repos.getSessionByCode('AAAAAA')?.id).toBe(session.id);
    expect(repos.getSessionByCode('ZZZZZZ')).toBeUndefined();
    repos.insertToken({
      tokenHash: 'th',
      sessionId: session.id,
      role: 'STUDENT',
      groupNumber: 2,
      now: 1,
    });
    expect(repos.getToken('th')).toMatchObject({
      sessionId: session.id,
      role: 'STUDENT',
      groupNumber: 2,
    });
    expect(repos.getToken('nope')).toBeUndefined();
  });

  it('code 重複時 createSession 拋錯', () => {
    const { repos } = setup();
    expect(() =>
      repos.createSession({ code: 'AAAAAA', teacherPasswordHash: 'h', groupCount: 1, now: 1 }),
    ).toThrow();
  });
});
