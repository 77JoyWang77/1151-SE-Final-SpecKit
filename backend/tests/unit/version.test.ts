import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../../src/store/db.js';
import { Repositories } from '../../src/store/repositories.js';
import { EventBus, type SyncChange } from '../../src/sync/event-bus.js';
import { commitChange } from '../../src/sync/commit.js';

function setup() {
  const db = openDb(':memory:');
  const repos = new Repositories(db);
  const bus = new EventBus();
  const session = repos.createSession({
    code: 'AAAAAA',
    teacherPasswordHash: 'h',
    groupCount: 5,
    now: 1,
  });
  const published: Array<{ sessionId: number; change: SyncChange; committedVersion: number }> = [];
  bus.subscribe(session.id, (change) => {
    // 事件只在 commit 後發布：發布當下資料庫裡的版本必須已經是新值。
    published.push({
      sessionId: session.id,
      change,
      committedVersion: repos.getSessionById(session.id)!.version,
    });
  });
  const deps = { repos, bus };
  return { db, repos, bus, session, deps, published };
}

const phaseChange = (r: { version: number; publicVersion: number }): SyncChange => ({
  kind: 'phase',
  phase: 'IN_PROGRESS',
  version: r.version,
  publicVersion: r.publicVersion,
});

describe('版本與事件發布 (T022)', () => {
  it('階段變更、匯入成功各使 version 與 public_version 恰好 +1', () => {
    const { deps, repos, session } = setup();
    commitChange(deps, session.id, { public: true }, () => 0, phaseChange); // 匯入
    commitChange(deps, session.id, { public: true }, () => 0, phaseChange); // 階段變更
    const s = repos.getSessionById(session.id)!;
    expect(s.version).toBe(2);
    expect(s.publicVersion).toBe(2);
  });

  it('接受提交使 version 與該組 own_version 各 +1，public_version 不變', () => {
    const { deps, repos, session } = setup();
    const submission = (r: {
      version: number;
      publicVersion: number;
      ownVersion?: number;
    }): SyncChange => ({
      kind: 'submission',
      question: 1,
      groupNumber: 2,
      answers: ['a'],
      seq: r.version,
      revised: false,
      receivedAt: 1,
      version: r.version,
      publicVersion: r.publicVersion,
      ownVersion: r.ownVersion!,
    });
    commitChange(deps, session.id, { groupNumber: 2 }, () => 0, submission);
    commitChange(deps, session.id, { groupNumber: 2 }, () => 0, submission);
    const s = repos.getSessionById(session.id)!;
    expect(s.version).toBe(2);
    expect(s.publicVersion).toBe(0);
    expect(repos.studentCursor(session.id, 2)).toBe(2);
  });

  it('學生游標不因他組的提交而改變', () => {
    const { deps, repos, session } = setup();
    commitChange(deps, session.id, { public: true }, () => 0, phaseChange);
    const before = repos.studentCursor(session.id, 4);
    for (let i = 0; i < 6; i++) {
      commitChange(
        deps,
        session.id,
        { groupNumber: 1 },
        () => 0,
        (r) => ({
          kind: 'submission',
          question: 1,
          groupNumber: 1,
          answers: ['x'],
          seq: r.version,
          revised: i > 0,
          receivedAt: 1,
          version: r.version,
          publicVersion: r.publicVersion,
          ownVersion: r.ownVersion!,
        }),
      );
    }
    expect(repos.studentCursor(session.id, 4)).toBe(before);
  });

  it('commit 成功後才發布事件：每次變更恰好發布一次，且發布時資料已寫入', () => {
    const { deps, session, published } = setup();
    const r = commitChange(deps, session.id, { public: true }, () => 'ok', phaseChange);
    expect(r.result).toBe('ok');
    expect(published).toHaveLength(1);
    expect(published[0]!.change).toMatchObject({ kind: 'phase', version: 1 });
    expect(published[0]!.committedVersion).toBe(1);
  });

  it('交易 rollback（callback 拋錯）時不發布任何事件，version 與計數也不遞增', () => {
    const { deps, repos, session, published } = setup();
    expect(() =>
      commitChange(
        deps,
        session.id,
        { groupNumber: 1 },
        () => {
          throw new Error('injected failure');
        },
        phaseChange,
      ),
    ).toThrow('injected failure');
    expect(published).toHaveLength(0);
    expect(repos.getSessionById(session.id)!.version).toBe(0);
    expect(repos.studentCursor(session.id, 1)).toBe(0);
  });

  it('組事件的函式拋錯時（commit 之後）不會讓已 commit 的資料回復', () => {
    const { deps, repos, session } = setup();
    expect(() =>
      commitChange(
        deps,
        session.id,
        { public: true },
        () => 0,
        () => {
          throw new Error('bad mapper');
        },
      ),
    ).toThrow('bad mapper');
    // 資料已 commit，version 已遞增（事件發布失敗不得回滾資料）
    expect(repos.getSessionById(session.id)!.version).toBe(1);
  });

  it('某個訂閱者拋錯不影響資料，也不阻擋其他訂閱者', () => {
    const { deps, bus, repos, session } = setup();
    const ok = vi.fn();
    bus.subscribe(session.id, () => {
      throw new Error('listener failed');
    });
    bus.subscribe(session.id, ok);
    commitChange(deps, session.id, { public: true }, () => 0, phaseChange);
    expect(ok).toHaveBeenCalledTimes(1);
    expect(repos.getSessionById(session.id)!.version).toBe(1);
  });

  it('事件只發給訂閱同一個活動的監聽者', () => {
    const { deps, bus, session } = setup();
    const other = vi.fn();
    bus.subscribe(session.id + 999, other);
    commitChange(deps, session.id, { public: true }, () => 0, phaseChange);
    expect(other).not.toHaveBeenCalled();
  });
});
