import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

// 依 data-model.md 建表。以 PRAGMA user_version 記錄已套用的 migration，重開同一個檔案不會重複執行。
// 所有約束放在資料庫層（constitution：順位、唯一性與合法性由伺服器端與資料庫保證）。
const MIGRATIONS: string[] = [
  `
  CREATE TABLE sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    phase TEXT NOT NULL DEFAULT 'NOT_STARTED'
      CHECK (phase IN ('NOT_STARTED', 'IN_PROGRESS', 'ENDED')),
    teacher_password_hash TEXT NOT NULL,
    group_count INTEGER NOT NULL CHECK (group_count BETWEEN 1 AND 100),
    sheet_url TEXT,
    created_at INTEGER NOT NULL,
    -- 全域事件版本號：僅老師端可見，同時是 submissions.seq 的來源（學生端絕不可見）。
    version INTEGER NOT NULL DEFAULT 0,
    -- 學生可見變更的計數：只在階段變更與匯入成功時遞增。
    public_version INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE group_versions (
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    group_number INTEGER NOT NULL CHECK (group_number >= 1),
    own_version INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (session_id, group_number)
  );

  CREATE TABLE questions (
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    sheet_gid INTEGER NOT NULL,
    blank_cells TEXT NOT NULL
      CHECK (json_valid(blank_cells) AND json_type(blank_cells) = 'array' AND json_array_length(blank_cells) >= 1),
    blank_count INTEGER NOT NULL CHECK (blank_count >= 1),
    PRIMARY KEY (session_id, number),
    CHECK (blank_count = json_array_length(blank_cells))
  );

  CREATE TABLE auth_tokens (
    token_hash TEXT PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('TEACHER', 'STUDENT')),
    group_number INTEGER,
    created_at INTEGER NOT NULL,
    CHECK (
      (role = 'STUDENT' AND group_number IS NOT NULL AND group_number >= 1) OR
      (role = 'TEACHER' AND group_number IS NULL)
    )
  );

  -- 主鍵保證同組同題只存在一筆（修改時以 upsert 取代，只保留最新一筆）。
  -- seq 取自各活動自己的 sessions.version：同一活動內不重複，不同活動可以相同，
  -- 因此不能是全資料庫唯一的 AUTOINCREMENT 主鍵。
  CREATE TABLE submissions (
    session_id INTEGER NOT NULL,
    question_number INTEGER NOT NULL,
    group_number INTEGER NOT NULL CHECK (group_number >= 1),
    answers TEXT NOT NULL CHECK (json_valid(answers) AND json_type(answers) = 'array'),
    seq INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    PRIMARY KEY (session_id, question_number, group_number),
    UNIQUE (session_id, seq),
    FOREIGN KEY (session_id, question_number) REFERENCES questions(session_id, number) ON DELETE CASCADE
  );

  -- 跨表約束：答案數量須等於該題 blank_count，組別須在 1..group_count。
  CREATE TRIGGER submissions_validate_insert BEFORE INSERT ON submissions
  BEGIN
    SELECT RAISE(ABORT, 'answers length must equal question blank_count')
    WHERE json_array_length(NEW.answers) <>
      (SELECT blank_count FROM questions WHERE session_id = NEW.session_id AND number = NEW.question_number);
    SELECT RAISE(ABORT, 'group_number out of range')
    WHERE NEW.group_number > (SELECT group_count FROM sessions WHERE id = NEW.session_id);
  END;

  CREATE TRIGGER submissions_validate_update BEFORE UPDATE ON submissions
  BEGIN
    SELECT RAISE(ABORT, 'answers length must equal question blank_count')
    WHERE json_array_length(NEW.answers) <>
      (SELECT blank_count FROM questions WHERE session_id = NEW.session_id AND number = NEW.question_number);
    SELECT RAISE(ABORT, 'group_number out of range')
    WHERE NEW.group_number > (SELECT group_count FROM sessions WHERE id = NEW.session_id);
  END;
  `,
  // 2：題目的作答格版面（split＝小題號在左格、答案在右格；shared＝寫入作答欄本身），匯入時判斷、
  // 匯出時沿用（research D9）。之前匯入的題目為 NULL，匯出時依文件內容判斷。
  `
  ALTER TABLE questions ADD COLUMN blank_layout TEXT CHECK (blank_layout IN ('split', 'shared'));
  `,
];

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  if (file !== ':memory:') db.pragma('journal_mode = WAL');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
