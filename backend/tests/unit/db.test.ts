import { describe, expect, it } from 'vitest';
import { openDb } from '../../src/store/db.js';

type Db = ReturnType<typeof openDb>;

function seedSession(db: Db, code: string, groupCount = 5): number {
  const info = db
    .prepare(
      `INSERT INTO sessions (code, teacher_password_hash, group_count, created_at)
       VALUES (?, 'hash', ?, 1)`,
    )
    .run(code, groupCount);
  return Number(info.lastInsertRowid);
}

function seedQuestion(db: Db, sessionId: number, number: number, cells: string[]): void {
  db.prepare(
    `INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count)
     VALUES (?, ?, 0, ?, ?)`,
  ).run(sessionId, number, JSON.stringify(cells), cells.length);
}

function insertSubmission(
  db: Db,
  sessionId: number,
  q: number,
  group: number,
  answers: string[],
  seq: number,
): void {
  db.prepare(
    `INSERT INTO submissions (session_id, question_number, group_number, answers, seq, received_at)
     VALUES (?, ?, ?, ?, ?, 1)`,
  ).run(sessionId, q, group, JSON.stringify(answers), seq);
}

describe('db schema (T008, data-model.md)', () => {
  it('sessions: 預設值、code 唯一、階段與組數約束', () => {
    const db = openDb(':memory:');
    const id = seedSession(db, 'AAAAAA');
    const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    expect(row.phase).toBe('NOT_STARTED');
    expect(row.version).toBe(0);
    expect(row.public_version).toBe(0);
    expect(row.sheet_url).toBeNull();

    expect(() => seedSession(db, 'AAAAAA')).toThrow(); // code unique
    expect(() => seedSession(db, 'BBBBBB', 0)).toThrow(); // group_count 1–100
    expect(() => seedSession(db, 'CCCCCC', 101)).toThrow();
    expect(() => db.prepare("UPDATE sessions SET phase = 'BOGUS' WHERE id = ?").run(id)).toThrow();
  });

  it('questions: 主鍵 (session_id, number)、blank_cells 至少一個且 blank_count 吻合', () => {
    const db = openDb(':memory:');
    const s = seedSession(db, 'AAAAAA');
    seedQuestion(db, s, 1, ['G5']);
    expect(() => seedQuestion(db, s, 1, ['G6'])).toThrow(); // 同題號重複
    expect(() => seedQuestion(db, s, 2, [])).toThrow(); // 至少一個錨點
    expect(() =>
      db
        .prepare(
          `INSERT INTO questions (session_id, number, sheet_gid, blank_cells, blank_count)
           VALUES (?, 3, 0, '["A1","A2"]', 1)`,
        )
        .run(s),
    ).toThrow(); // blank_count 須等於陣列長度
  });

  it('auth_tokens: token_hash 為主鍵，學生須有組別、老師不可有組別', () => {
    const db = openDb(':memory:');
    const s = seedSession(db, 'AAAAAA');
    const ins = db.prepare(
      'INSERT INTO auth_tokens (token_hash, session_id, role, group_number, created_at) VALUES (?, ?, ?, ?, 1)',
    );
    ins.run('h1', s, 'TEACHER', null);
    ins.run('h2', s, 'STUDENT', 3);
    expect(() => ins.run('h1', s, 'TEACHER', null)).toThrow(); // PK
    expect(() => ins.run('h3', s, 'STUDENT', null)).toThrow();
    expect(() => ins.run('h4', s, 'TEACHER', 2)).toThrow();
    expect(() => ins.run('h5', s, 'ADMIN', null)).toThrow();
  });

  it('submissions: 同組同題只存在一筆（主鍵）', () => {
    const db = openDb(':memory:');
    const s = seedSession(db, 'AAAAAA');
    seedQuestion(db, s, 1, ['G5']);
    insertSubmission(db, s, 1, 1, ['a'], 1);
    expect(() => insertSubmission(db, s, 1, 1, ['b'], 2)).toThrow();
  });

  it('submissions: seq 在同一活動內唯一，但兩個活動可以有相同 seq（不可是全庫 AUTOINCREMENT）', () => {
    const db = openDb(':memory:');
    const s1 = seedSession(db, 'AAAAAA');
    const s2 = seedSession(db, 'BBBBBB');
    for (const s of [s1, s2]) seedQuestion(db, s, 1, ['G5']);

    insertSubmission(db, s1, 1, 1, ['a'], 3);
    insertSubmission(db, s2, 1, 1, ['a'], 3); // 另一場活動可有相同 seq
    expect(() => insertSubmission(db, s1, 1, 2, ['b'], 3)).toThrow(); // 同活動內重複被拒
  });

  it('submissions: answers 須為 JSON 陣列且長度等於該題 blank_count、組別在 1..group_count、題號須存在', () => {
    const db = openDb(':memory:');
    const s = seedSession(db, 'AAAAAA', 5);
    seedQuestion(db, s, 1, ['G5']);
    seedQuestion(db, s, 2, ['G6', 'G7', 'G8']);
    expect(() => insertSubmission(db, s, 1, 1, ['a', 'b'], 1)).toThrow(); // 多送
    expect(() => insertSubmission(db, s, 2, 1, ['a', 'b'], 2)).toThrow(); // 少送
    insertSubmission(db, s, 2, 1, ['a', 'b', 'c'], 3); // 正好
    expect(() =>
      db
        .prepare(
          `INSERT INTO submissions (session_id, question_number, group_number, answers, seq, received_at)
           VALUES (?, 1, 1, 'not-json', 9, 1)`,
        )
        .run(s),
    ).toThrow();
    expect(() => insertSubmission(db, s, 1, 6, ['a'], 4)).toThrow(); // 組別超出 group_count
    expect(() => insertSubmission(db, s, 1, 0, ['a'], 5)).toThrow();
    expect(() => insertSubmission(db, s, 99, 1, ['a'], 6)).toThrow(); // 題號不存在
  });

  it('group_versions: 主鍵 (session_id, group_number)，own_version 預設 0', () => {
    const db = openDb(':memory:');
    const s = seedSession(db, 'AAAAAA');
    db.prepare('INSERT INTO group_versions (session_id, group_number) VALUES (?, 2)').run(s);
    const row = db
      .prepare('SELECT own_version FROM group_versions WHERE session_id = ?')
      .get(s) as {
      own_version: number;
    };
    expect(row.own_version).toBe(0);
    expect(() =>
      db.prepare('INSERT INTO group_versions (session_id, group_number) VALUES (?, 2)').run(s),
    ).toThrow();
  });

  it('重開同一個資料庫檔案時 migration 不會重複執行、資料仍在', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-db-'));
    const file = path.join(dir, 'a.sqlite');
    const db1 = openDb(file);
    seedSession(db1, 'AAAAAA');
    db1.close();
    const db2 = openDb(file);
    const n = db2.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number };
    expect(n.n).toBe(1);
    db2.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('questions.blank_layout：只接受 split／shared，舊資料可為 NULL（migration 2）', () => {
    const db = openDb(':memory:');
    const sid = seedSession(db, 'BBBBBB');
    seedQuestion(db, sid, 1, ['G5']);
    const row = db.prepare('SELECT blank_layout FROM questions').get() as { blank_layout: unknown };
    expect(row.blank_layout).toBeNull();
    db.prepare("UPDATE questions SET blank_layout = 'split'").run();
    expect(() => db.prepare("UPDATE questions SET blank_layout = 'other'").run()).toThrow();
    db.close();
  });

  it('既有的 v1 資料庫檔案升級後保留題目，blank_layout 為 NULL', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const Database = (await import('better-sqlite3')).default;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-db-'));
    const file = path.join(dir, 'v1.sqlite');
    const db1 = openDb(file);
    const sid = seedSession(db1, 'CCCCCC');
    seedQuestion(db1, sid, 1, ['G5']);
    db1.prepare('UPDATE questions SET blank_layout = NULL').run();
    db1.close();
    // 模擬 migration 2 之前的檔案：移除欄位並把版本退回 1。
    const raw = new Database(file);
    raw.exec('ALTER TABLE questions DROP COLUMN blank_layout');
    raw.pragma('user_version = 1');
    raw.close();
    const db2 = openDb(file);
    const row = db2.prepare('SELECT number, blank_layout FROM questions').get() as {
      number: number;
      blank_layout: unknown;
    };
    expect(row).toEqual({ number: 1, blank_layout: null });
    db2.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
