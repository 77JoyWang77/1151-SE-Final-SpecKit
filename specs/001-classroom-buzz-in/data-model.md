# Data Model: 課堂搶答系統

**Feature**: `001-classroom-buzz-in` | **Date**: 2026-11-21

本文件對應 `diagrams/class.puml`。實體與欄位名稱以類別圖為準，儲存為 SQLite 資料表。

## 實體

### Session（活動）

| 欄位 | 型別 | 說明 / 規則 |
| --- | --- | --- |
| `id` | integer, PK | 內部識別 |
| `code` | text, unique | 活動代碼，6 碼，學生用來加入；建立時由伺服器產生 |
| `phase` | enum | `NOT_STARTED` / `IN_PROGRESS` / `ENDED`（見狀態轉換） |
| `teacher_password_hash` | text | `salt` 與 scrypt 雜湊，**不存明文**（FR-010） |
| `group_count` | integer | 1–100（FR-017） |
| `sheet_url` | text, nullable | 匯入成功後保存的 Guided Notes 連結 |
| `created_at` | integer | 伺服器時間（毫秒） |
| `version` | integer | **全域**事件版本號，初始 0；每次階段變更、題目匯入成功、接受提交（含修改）時，於**同一個資料庫交易內** +1。**僅老師端可見**，同時作為 `submissions.seq` 的來源；**學生端絕不可見**（它會隨他組的提交遞增，洩漏他組動態與自己的序號） |
| `public_version` | integer | 學生可見變更的計數，初始 0；只在階段變更與題目匯入成功時，於同一交易內 +1（這兩種變更對所有人可見） |

### GroupVersion（組別自己的變更計數）

| 欄位 | 型別 | 說明 / 規則 |
| --- | --- | --- |
| `session_id` | FK → Session | |
| `group_number` | integer | 1..`group_count`；`PRIMARY KEY(session_id, group_number)` |
| `own_version` | integer | 初始 0；**該組**每次提交被接受（含修改）時，於同一交易內 +1。只計算自己組別的變更，不受他組影響 |

**學生同步游標** = `sessions.public_version + group_versions.own_version`（讀取時推導，不另外儲存）。它只會因「對所有人可見的變更」與「自己組別的提交」遞增，因此學生無法從中推知他組動態，也與 `seq` 無關。老師端游標仍是 `sessions.version`。

### Question（題目）

| 欄位 | 型別 | 說明 / 規則 |
| --- | --- | --- |
| `session_id` | FK → Session | |
| `number` | integer | 題號，與 Guided Notes 一致（FR-003） |
| `sheet_gid` | integer | 該題所在工作表的識別 |
| `blank_cells` | text (JSON 陣列) | 匯入時解析出的填空儲存格錨點，依由上到下的填空順序排列（A1 表示法，例：`["G5"]`；題組例：`["G5","G6","G7"]`）；至少 1 個；**僅作為快取**，匯出時會重新解析（D10） |
| `blank_count` | integer | `blank_cells` 的長度，≥ 1；單題為 1，題組大於 1。學生提交的答案數量須等於此值 |
| `blank_layout` | text，可為 NULL | 匯入時判斷的作答格版面：`split`＝作答欄左格是「（n）」小題號、答案寫入右側獨立的答案格；`shared`＝答案寫入作答欄本身。匯出重新定位時沿用此值，不依已寫入的答案重新判斷（D9、D10）；此欄加入前匯入的題目為 NULL，匯出時依文件內容判斷 |

主鍵：`(session_id, number)`。同一活動內題號不得重複。

### Participant 憑證（auth_tokens）

| 欄位 | 型別 | 說明 / 規則 |
| --- | --- | --- |
| `token_hash` | text, PK | token 的 SHA-256，**不存原始 token** |
| `session_id` | FK → Session | |
| `role` | enum | `TEACHER` / `STUDENT` |
| `group_number` | integer, nullable | 學生必填，且 1 ≤ 值 ≤ `group_count`（FR-017）；老師為空 |
| `created_at` | integer | |

SSE 連線票券（ticket）**不入庫**：僅存於伺服器記憶體，有效 60 秒、單次使用，綁定原 token 的角色與組別（見 `contracts/sse-events.md`）。伺服器重啟時票券自然失效，客戶端重新取得即可。

Group（組別）不單獨建表：組別僅以 `1..group_count` 的編號表示，同一組別的多位成員各有各的 token，但提交一律歸屬於組別編號。

### Submission（提交）

| 欄位 | 型別 | 說明 / 規則 |
| --- | --- | --- |
| `seq` | integer, NOT NULL | **搶答順位唯一依據**（D5）：該筆提交被接受時，等於同一交易內 `sessions.version` 的新值，因此在同一活動內嚴格遞增且不重複；**每次被接受的送出（含修改）都會取得新的 `seq`**，即該組在此題的「有效序號」 |
| `session_id` | FK → Session | |
| `question_number` | integer | 需存在於該活動的 Question |
| `group_number` | integer | 1..`group_count` |
| `answers` | text (JSON 陣列) | 長度須等於該題的 `blank_count`，依填空順序排列；每個元素去除前後空白後 1–200 個字元（FR-018） |
| `received_at` | integer | 伺服器最後一次接受此提交時的毫秒時間，僅供顯示，不參與排序 |

約束：`PRIMARY KEY(session_id, question_number, group_number)`，保證同組同題只存在一筆（只保留最新一筆，不保留修改歷史）；`UNIQUE(session_id, seq)`，保證序號不重複。

寫入規則（FR-015）：在**單一資料庫交易**內，依序 (1) 檢查階段為 `IN_PROGRESS`、(2) 驗證題號與答案、(3) `sessions.version` +1 並使該組 `group_versions.own_version` +1、(4) 以 upsert 寫入該組該題：不存在則新增，已存在則整筆取代 `answers`，兩者都把 `seq` 設為新的 `version`、`received_at` 設為現在。任一步驟失敗整個交易回復，既有答案與 `seq` 不變。階段檢查與寫入在同一交易內，因此「結束搶答」與送出／修改不會交錯（交易序列化）。

### QuestionResult（搶答結果，衍生）

不獨立儲存，由查詢推導：每個 `(session_id, question_number)` 中有效序號 `seq` 最小的 Submission 即為搶答成功者（先送者修改後 `seq` 變大，可能被後送者超過）；沒有任何提交時為「無人作答」。

## 狀態轉換

```text
NOT_STARTED ──start()──▶ IN_PROGRESS ──end()──▶ ENDED
```

| 轉換 | 前置條件 | 失敗時 |
| --- | --- | --- |
| `import` | 階段為 `NOT_STARTED` | `409 INVALID_PHASE` |
| `start()` | 階段為 `NOT_STARTED`，且至少匯入一題（FR-012） | `409 NO_QUESTIONS_IMPORTED` / `409 INVALID_PHASE` |
| `end()` | 階段為 `IN_PROGRESS` | `409 INVALID_PHASE` |
| `export` | 階段為 `ENDED` | `409 INVALID_PHASE` |

階段只能前進，不可倒退或重開（FR-009）。

匯入成功與每次階段轉換都屬於狀態變更：都會使 `sessions.version` 與 `sessions.public_version` 各 +1，並透過 SSE 通知所有連線（`questions`、`phase` 事件，見 `contracts/sse-events.md`）。接受一筆提交（含修改）使 `sessions.version` 與該組 `group_versions.own_version` 各 +1；`public_version` 不變。

## 驗證規則

| 規則 | 對應需求 |
| --- | --- |
| 老師密碼 6–64 字元、不得僅由空白組成 | FR-025 |
| `group_count` 為 1–100 的整數 | FR-017 |
| 學生選擇的組別編號須在 1..`group_count` | FR-017、邊界案例 |
| 每個填空答案去除前後空白後須為 1–200 字元（以 Unicode 字元計） | FR-018 |
| 提交的答案數量須等於該題 `blank_count`（缺少或多出皆拒絕，整筆不接受） | FR-018 |
| 僅 `IN_PROGRESS` 接受提交 | FR-014 |
| 同組同題只保留最新一筆；`IN_PROGRESS` 可修改（整筆取代並換新 `seq`），`ENDED` 後拒絕；被拒絕的送出不改變既有答案與 `seq` | FR-015 |
| 題號須存在於該活動 | FR-003 |

## 可見性規則（FR-021、FR-022）

| 資料 | 老師 | 學生（`IN_PROGRESS` 前與進行中） | 學生（`ENDED`） |
| --- | --- | --- | --- |
| 活動階段、題號清單、組數 | 可見 | 可見 | 可見 |
| 全部組別的提交（組別、順序、答案） | 可見 | **不可見** | 不可見（僅見結果） |
| 自己組別的提交（答案、送出狀態） | 可見 | 可見（不含順位） | 可見（含自己組別各題順位） |
| 每題搶答成功的組別與答案 | `ENDED` 後可見 | **不可見** | 可見 |
| 老師密碼雜湊、token 雜湊 | 不可見 | 不可見 | 不可見 |

所有過濾在**伺服器端**完成，API 與 SSE 都不得回傳不該看到的資料。

## 與類別圖的對應

| `class.puml` | 資料表／程式 |
| --- | --- |
| `Session` | `sessions` |
| `GuidedNotesSource` | `sessions.sheet_url` + `guided-notes/` gateway |
| `Question` + `BlankLocation`（一對多） | `questions`（`sheet_gid`、`blank_cells`、`blank_count`、`blank_layout`） |
| `Group` | `group_count` 與組別編號 |
| `Participant`、`Role` | `auth_tokens` |
| `Submission` | `submissions` |
| `QuestionResult` | 查詢推導 |
| `SubmissionPolicy`、`VisibilityPolicy` | `domain/` 內對應模組 |
