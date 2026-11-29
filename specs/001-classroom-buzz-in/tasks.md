# Tasks: 課堂搶答系統

**Input**: `/specs/001-classroom-buzz-in/` 下的 plan.md、spec.md、research.md、data-model.md、contracts/、quickstart.md

**Prerequisites**: plan.md、spec.md（皆已 merge）

**Tests**: 納入。constitution Principle VIII 要求測試涵蓋動態匯入匯出（IV）與搶答語意（V），且 research D12 已定義測試策略。每個 story 先寫測試並確認失敗，再實作。

**Organization**: 依 user story 分組。US1 與 US6 同屬子功能 A，US2–US5 依序對應 B、C、D、E。

**交付範圍**: **US1–US6 全部為必做**（課程 Required features 明列老師檢視狀態與結果、學生結束後檢視結果；constitution Principle V 的伺服器端資料隔離為 NON-NEGOTIABLE）。P1／P2 只表示實作順序，不表示可以放棄。

## 格式：`[ID] [P?] [Story] 描述（含檔案路徑）`

- **[P]**：可平行（不同檔案、無未完成的相依）
- **[Story]**：所屬 user story（US1–US6）；Setup、Foundational、Polish 不加
- 路徑依 plan.md：後端 `backend/src/`、前端 `frontend/src/`、圖表 `diagrams/`

## 子功能與分支對應

| Story | 子功能 | 建議分支 | Issue | 負責（plan.md 分工） |
| --- | --- | --- | --- | --- |
| Phase 1 | 共用基礎：骨架（PR-1） | `feat/scaffold` | — | 一人先完成並 merge |
| Phase 2 | 共用基礎：資料與身分（PR-2） | `feat/foundation-core` | — | 成員 2（T008–T016） |
| Phase 2 | 共用基礎：前端基礎（PR-3） | `feat/foundation-frontend` | — | 成員 1（T017–T021），與 PR-2 平行 |
| Phase 2 | 共用基礎：同步機制（PR-4） | `feat/sync-channel` | — | 成員 2（T022–T030），接在 PR-2 之後 |
| US1、US6 | A | `feat/guided-notes-sheets` | #3 | 成員 1 |
| US2 | B | `feat/session-phase-sync` | #4 | 成員 2 |
| US3 | C | `feat/student-buzz-in` | #5 | 成員 2 |
| US4 | D | `feat/teacher-monitor` | #6 | 成員 1（畫面）、成員 2（後端查詢） |
| US5 | E | `feat/student-results-isolation` | #7 | 成員 2 |

每個 PR 描述寫 `Closes #N`，審查依 constitution v1.1.0。共用基礎依 Principle II（PR 須小而專注）拆為上列 4 個 PR，而不是單一大 PR。PR 的檢查表須含「程式模組與圖表一致」（research D13）。

---

## Phase 1: Setup（共用骨架）

**Purpose**: 建立 `backend/` 與 `frontend/` 兩個套件與工具鏈（PR-1，分支 `feat/scaffold`，含 T002–T007）

- [X] T001 與 OpenSpec 組對齊功能決策（issue #8，**須在 PR-2 開始前完成**）：在 issue #8 列出本組已採用的決策——題組版面支援（一個題號多個填空、整題一次送出、以題號為單位判定順位）、所有題目同時開放、建立活動時設定老師密碼、本機持久化與重啟恢復、直接串接線上 Google Sheets、最多 100 組、答案上限 200 字——取得 OpenSpec 組回覆，並把結論記錄於 issue #8 與 spec 的 Clarifications；對方有不同決定時，先在 PR 討論再修改 spec（constitution Additional Constraints）（**已完成**：結論記錄於 issue #8 與 spec Clarifications〔2026-11-23〕，對應 PR #21、#22；尚待 OpenSpec 組確認的補充決定：不保留修改歷史、重送相同內容仍換新序號、老師端只顯示最新狀態）
- [X] T002 建立 `backend/package.json`、`backend/tsconfig.json`，安裝 fastify、@fastify/static、zod、googleapis、better-sqlite3、dotenv 與開發用 typescript、tsx、vitest、@types/node（Node 24；`better-sqlite3` 在 Windows 安裝失敗時改用 `node:sqlite`，記錄於 research D4）
- [X] T003 [P] 建立 `frontend/package.json`、`frontend/tsconfig.json`、`frontend/vite.config.ts`、`frontend/index.html`：React＋Vite＋TypeScript，開發伺服器 5173，`/api` 代理到 `http://localhost:3000`
- [X] T004 [P] 建立 `backend/src/config.ts` 與根目錄 `.env.example`：讀取 `PORT`（預設 3000）、`DB_PATH`、`GOOGLE_APPLICATION_CREDENTIALS`；**以模組位置（`import.meta.url`）解析 repo 根目錄的 `.env`，不依賴目前工作目錄**（`npm --prefix backend` 的 cwd 是 `backend/`，dotenv 預設路徑會找錯）；`DB_PATH` 與 `GOOGLE_APPLICATION_CREDENTIALS` 的相對路徑也以 repo 根目錄為基準；`.env.example` 只放變數名稱與範例，不含任何真實憑證
- [X] T005 [P] 設定 ESLint 與 Prettier（`backend/`、`frontend/`），並在兩個 `package.json` 加上 `dev`、`build`、`test`、`start` 指令（`backend` 另加 `test:load`，供負載與競爭測試使用），使 quickstart 的 `npm --prefix ... run ...` 皆可執行
- [X] T006 建立 `backend/src/server.ts`：組裝 Fastify、註冊路由樣板、提供 `frontend/dist` 靜態檔（展示模式單一 port；**以模組位置解析出絕對路徑**，指向 repo 根目錄下的 `frontend/dist`，不使用相對於 cwd 的路徑），並暴露可供 `inject()` 使用的 `buildApp()`
- [X] T007 啟動位置驗證 `backend/tests/integration/startup-cwd.test.ts`：分別以 repo 根目錄、`backend/`、系統暫存目錄為 cwd 啟動（含 `npm --prefix backend` 形式），皆能讀到 repo 根目錄 `.env` 的設定並提供 `frontend/dist`；任何一個 cwd 失敗即不通過（T004、T006 完成後）

---

## Phase 2: Foundational（阻擋所有 story）

**Purpose**: 資料庫、身分、契約骨架與**同步機制**。**未完成前不得開始任何 story。**

### 資料庫與身分（PR-2 `feat/foundation-core`：T008–T016）

- [X] T008 建立 `backend/src/store/db.ts`：開啟 SQLite 並以 migration 建立 `sessions`（含 `version`、`public_version`）、`questions`、`auth_tokens`、`submissions`、`group_versions`（主鍵 `(session_id, group_number)`、`own_version`），欄位與約束須逐字符合 data-model.md：`sessions.code` unique、`phase` 為 `NOT_STARTED`/`IN_PROGRESS`/`ENDED`、`teacher_password_hash`（不存明文）、`group_count` 1–100、`sheet_url` nullable、`version` 初始 0；`questions` 主鍵 `(session_id, number)`，含 `blank_cells`（JSON 陣列，≥1 個錨點）與 `blank_count`；`submissions.answers` 為 JSON 陣列，長度須等於該題 `blank_count`；`auth_tokens.token_hash` 為 PK（SHA-256，不存原始 token）；`submissions` 主鍵為 `(session_id, question_number, group_number)`（同組同題只存在一筆，修改時以 upsert 取代），`seq` 為 `INTEGER NOT NULL` 且 `UNIQUE(session_id, seq)`（**不可**是全資料庫唯一的 `AUTOINCREMENT` 主鍵：`seq` 取自各活動自己的 `sessions.version`，兩場活動的 `seq` 可以相同）；須有測試驗證兩個不同活動可各有 `seq` 相同的提交，而同一活動內 `seq` 重複會被拒
- [X] T009 建立 `backend/src/store/repositories.ts`：以資料表為單位的讀寫函式；提供「在單一交易內執行並遞增版本」的 `withVersionBump(sessionId, fn)`，供匯入成功、階段變更、接受提交三處共用（`version` 恆 +1；階段變更與匯入另使 `public_version` +1；接受提交另使該組 `group_versions.own_version` +1；`group_versions` 資料表由 T008 建立）；**函式只在交易成功 commit 後才回傳**，回傳值為已 commit 的 `version` 與事件資料，函式內部**絕不發布事件**（發布由呼叫它的 route 在收到回傳值之後進行，交易 rollback 時不會有任何事件）
- [X] T010 [P] 單元測試 `backend/tests/unit/access.test.ts`：密碼 6–64 字元且不得僅由空白組成（FR-025）；雜湊不等於明文；錯誤密碼驗證失敗；token 只存 SHA-256；先寫並確認失敗
- [X] T011 實作 `backend/src/domain/access.ts`：scrypt 加隨機 salt 雜湊與 `timingSafeEqual` 驗證、256 位元隨機 token 與其 SHA-256、角色檢查函式（FR-010、research D6）
- [X] T012 實作 API `preHandler`：解析 `Authorization: Bearer`，注入 `{ sessionId, role, groupNumber }`，並提供 `requireTeacher`、`requireStudent`，失敗回 `401`/`403`（SC-009）

### 契約骨架、Gateway 與前端基礎（T013–T016 屬 PR-2；T017–T021 屬 PR-3 `feat/foundation-frontend`）

- [X] T013 [P] 建立 `backend/src/guided-notes/gateway.ts`：`GuidedNotesGateway` 介面（讀取儲存格值與合併範圍、批次寫入錨點儲存格），為唯一與 Google 接觸的邊界
- [X] T014 [P] 建立 `backend/src/guided-notes/fake-gateway.ts`：記憶體內的 `FakeGuidedNotesGateway`，可載入表格快照並記錄寫入，供 US1–US6 離線測試
- [X] T015 建立契約測試工具 `backend/tests/contract/helpers.ts`：載入 `contracts/openapi.yaml`，提供「以 `inject()` 發請求並驗證回應符合 schema」的函式；工具把每一次「路徑＋方法＋狀態碼」的驗證結果以 append 方式寫成一行 JSON，存入 `backend/.contract-coverage/records.jsonl`（Vitest 預設讓各測試檔在隔離 worker 平行執行，記憶體內的模組狀態無法跨檔共用，所以改用檔案彙整）；並在 `backend/vitest.config.ts` 設 `globalSetup`，每次測試開始前清空該目錄；`.contract-coverage/` 加入 `.gitignore`
- [X] T016 建立 `backend/src/api/sessions.routes.ts`：`POST /api/sessions`（建立活動：驗證密碼與 `group_count` 1–100，回 `code` 與老師 token）、`POST /teacher-login`、`POST /join`（組別須在 1..`group_count`，回學生 token）；對應契約測試 `backend/tests/contract/sessions.contract.test.ts`（先寫、確認失敗），須涵蓋三個端點在契約中宣告的每一種狀態碼（成功、`401`、`404`、`422` 等）並驗證回應 schema
- [X] T017 [P] 建立 `frontend/src/api/client.ts`：封裝 contracts/openapi.yaml 全部端點與 `Authorization` 標頭；`frontend/src/pages/Home.tsx`：建立活動（密碼欄位遮蔽）與加入活動（活動代碼＋組別編號下拉）
- [X] T018 [P] 建立 `frontend/src/main.tsx` 與路由：`/`（Home）、`/teacher`（TeacherConsole 空殼）、`/student`（StudentBoard 空殼）
- [X] T019 建立 `frontend/src/api/session-store.ts`：把 `{ code, role, token, groupNumber }` 存在**該分頁的 `sessionStorage`**（不使用 `localStorage`，也**絕不儲存老師明文密碼**）；`/teacher`、`/student` 載入時讀取並直接呼叫 `GET /state` 恢復畫面；收到 `401` 時清除並回到 Home；`sessionStorage` 讀寫以 try/catch 包住，不可用時退回 Home
- [X] T020 擴充 `frontend/src/pages/Home.tsx`（接續 T017 建立的同一檔案，T017、T019 完成後）：加入「老師重新登入」（活動代碼＋密碼，呼叫 `POST /teacher-login`）與學生「重新加入」（活動代碼＋同一組別編號，取得新 token；提交以組別為單位，既有提交不受影響），使關閉分頁或 token 遺失後仍可恢復（FR-024、US2 情境 5）
- [X] T021 前端測試 `frontend/tests/session-restore.test.ts`（T019、T020 完成後；依賴其行為，不可平行）：老師與學生在 `/teacher`、`/student` 重新整理後，直接恢復正確角色、組別與階段；`401` 時回到 Home；老師密碼從不出現在任何儲存空間；老師重新登入與學生重新加入後 `GET /state` 內容與伺服器一致

### 同步機制（PR-4 `feat/sync-channel`：T022–T030；SSE，須測試先行）

**Purpose**: 這是 PR #14 三輪審查的核心，涉及 `version`、票券、快照與重連；先寫測試，再實作。

- [X] T022 [P] 單元測試 `backend/tests/unit/version.test.ts`：三種狀態變更（階段變更、匯入成功、接受提交）各使 `sessions.version` **恰好 +1**；失敗交易不遞增；階段變更與匯入使 `public_version` +1、接受提交使該組 `own_version` +1 而 `public_version` 不變；**學生游標（`public_version + own_version`）不因他組的提交而改變**（讓他組提交多次後，該學生游標數值不變）；**交易 rollback 時不發布任何事件**（以注入失敗的 callback 驗證）；先寫並確認失敗
- [X] T023 [P] 整合測試 `backend/tests/integration/events-ticket.test.ts`：票券 60 秒有效、僅能使用一次（第二次 `401`）、逾時 `401`、無效 `401`；票券綁定原 token 的角色與組別；日誌不含完整查詢字串；先寫並確認失敗（對應 quickstart V15）；`POST /events-ticket` 的成功與 `401` 回應須符合 openapi.yaml schema；`GET /events` 另驗證 `Content-Type: text/event-stream` 與事件格式（對照 sse-events.md）
- [X] T024 [P] 整合測試 `backend/tests/integration/sse-visibility.test.ts`：學生連線收不到 `submission` 事件，只收到自己組別的 `ack`；`phase`、`questions` 兩種事件老師與學生皆收到；**收到任一事件後立即呼叫 `GET /state`，其 `version` 必須 ≥ 該事件的 `version`（同一角色的游標）**；**學生收到的所有事件與 `GET /state` 都不含全域 `sessions.version`，且學生游標在他組提交前後不變**（事件只在 commit 後發布）；先寫並確認失敗；另加：進行中以學生 token 呼叫 `GET /state`，回應不得含他組的組別、順序或答案（完整的逐端點隔離測試仍在 T059，此處先擋住基礎設施層的洩漏）
- [X] T025 建立 `backend/src/sync/event-bus.ts`：事件型別 `phase`、`questions`、`submission`、`ack`，每個事件都帶**該連線角色的同步游標**（老師為 `sessions.version`，學生為 `public_version + own_version`）作為 `version`，並以 `id:` 欄位送出；不得把全域 `version` 或 `seq` 送給學生
- [X] T026 建立 `backend/src/sync/sse-hub.ts`：管理連線、依角色與組別過濾、每 15 秒送 `: keep-alive`、移除斷線連線
- [X] T027 建立 `backend/src/api/events.routes.ts`：`POST /events-ticket`（Bearer 換取 60 秒單次票券，僅存記憶體）與 `GET /events?ticket=`（票券驗證後建立 SSE）；日誌序列化器不得記錄查詢字串
- [X] T028 建立 `GET /api/sessions/{code}/state`（放在 `backend/src/api/sessions.routes.ts`）：單一資料庫交易內讀取，回傳 `version`（老師為全域版本號，學生為學生游標）、階段、題號清單與組數；老師附 `submissions`、學生附 `mySubmissions`，其餘不得回傳（可見性細節在 US5 補測試）
- [X] T029 建立前端 `frontend/src/api/sync.ts`：依 sse-events.md 的「連線與同步流程」實作——先暫存事件、再抓 `GET /state`、取代本地狀態、只套用 `version > V` 者、之後僅套用大於本地最新 `version` 者；收到 `error` 一律 `close()`、重新取得票券並重連，退避 1→10 秒，同步成功後歸零，不依賴原生自動重連與 `Last-Event-ID`
- [X] T030 [P] 前端單元測試 `frontend/tests/sync.test.ts`：快照 `V` 之前的事件被丟棄、之後的被套用、亂序與重複被丟棄、`ack` 版本不連號仍可套用、重連前先 `close()`；以假 `EventSource` 與假 API 驗證

**Checkpoint**: PR-1 至 PR-4 都 merge 後，各 story 才能全面平行開發（例外：US1 的 T031、T032、T035——範本快照、解析器單元測試、解析器純函式——只依賴 PR-1，可在 PR-2 至 PR-4 進行期間先做；T033、T034、T036 以後的任務需要 `FakeGuidedNotesGateway`、資料庫與路由，須等 PR-2 至 PR-4 merge）。

---

## Phase 3: US1 — 老師匯入 Guided Notes 題目（P1）🎯 MVP，子功能 A

**Goal**: 直接讀取線上 Google Sheets，動態解析題號與填空位置，建立題目清單。

**Independent Test**: 以兩份範本快照匯入，題號與題數與文件一致；題組版面（一題號多填空）正確辨識；quickstart V2–V4。

### Tests（先寫、確認失敗）

- [X] T031 [P] [US1] 建立範本快照 `backend/tests/fixtures/single-template.json`、`group-template.json`（儲存格值＋合併範圍；內容取自兩份課程範本的結構，不含任何個資或金鑰），以及 `single-template-variant.json`（**單題但版面不同**的變體：表頭列位置不同、題數不同、題與題之間有分隔列），用來證明解析與匯出不依賴固定位置（SC-005、constitution IV）；題組快照須含單題與題組混合的題號
- [X] T032 [P] [US1] 解析器單元測試 `backend/tests/unit/parser.test.ts`：單題範本得 6 題、每題 1 個填空且錨點為作答欄合併範圍左上角（例 `G5`）；表頭列位置移動、新增題目後仍正確（FR-002）；題組快照：題號儲存格垂直合併者得多個填空，錨點依由上到下排序，`blankCount` 正確，單題與題組混合時各題互不影響；作答欄有無「（1）」標記都能解析；某題號列範圍內無作答儲存格 → `BLANK_NOT_FOUND`（指出題號）；無表頭或無題號 → `NO_QUESTIONS`；單題範本、題組範本與 `single-template-variant.json` 都須正確解析出各自的題號與錨點
  - 補充（修正題組匯出寫錯格）：小題號「（n）」在作答欄左格、答案格在右格時，錨點為右格（例 `H7`），重複匯出仍定位同一格
- [X] T033 [P] [US1] 效能測試 `backend/tests/integration/import-perf.test.ts`：以自行建立的 `backend/tests/fixtures/fifty-questions.json`（50 題的快照，供 US6 效能測試共用）經 `FakeGuidedNotesGateway` 匯入，斷言解析與寫入資料庫在 10 秒內（SC-001）；真實 Google Sheets 的 50 題耗時與 10 秒門檻由 T039 驗證
- [X] T034 [P] [US1] 契約與整合測試 `backend/tests/integration/import.test.ts`：`POST /import` 成功回題號清單、`version` +1 並對所有連線推送 `questions` 事件；階段非 `NOT_STARTED` 回 `409 INVALID_PHASE`；無效連結、無權存取回明確錯誤且不建立或變更活動；**題組版面**：以 `group-template.json` 快照（經 `FakeGuidedNotesGateway`）匯入，回傳的題號與 `blankCount` 與快照一致，且 `questions` 事件含 `blankCount`（SC-005）；某題號找不到填空格回 `422 BLANK_NOT_FOUND` 且不建立或變更活動；回應須符合 `contracts/openapi.yaml` 的 schema（使用 T015 的工具）

### Implementation

- [X] T035 [US1] 實作 `backend/src/guided-notes/parser.ts`：純函式 `parse(grid, merges)`；先在前 N 列找同時含「題號」與「作答」文字的表頭列決定欄位；其下題號欄為數字的儲存格即一題，列範圍為該儲存格的合併範圍；範圍內作答欄的每個合併範圍左上角即一個填空，由上到下排序，輸出每題 `blanks` 與 `blankCount`；不寫死欄位或列號（research D9）
  - 補充（題組分格版面）：小題號序列＋右側獨立答案格判為 `split`，答案寫右格；版面存入 `questions.blank_layout`（migration 2），匯出沿用、不依答案內容重新判斷；右側答案區跨列合併 → `BLANK_NOT_FOUND`（research D9）
- [X] T036 [US1] 實作 `backend/src/guided-notes/google-sheets-gateway.ts` 的讀取部分：以 service account 讀取試算表網址對應的儲存格值與合併範圍；錯誤分類為「無效連結」「無權存取」「讀取失敗」
- [X] T037 [US1] 實作 `POST /api/sessions/{code}/import`（`backend/src/api/teacher.routes.ts`）：`requireTeacher`、階段須為 `NOT_STARTED`、`sheetUrl` 最長 2048、呼叫 gateway 與 parser、成功時以 `withVersionBump` 在同一交易內寫入 `questions` 與 `sheet_url`，**commit 後**才依回傳值推送 `questions` 事件；失敗不寫入任何資料，也不發布事件
- [X] T038 [P] [US1] 老師端匯入畫面 `frontend/src/pages/TeacherConsole.tsx`：貼上連結、匯入、顯示題號清單與明確錯誤；題號清單顯示各題填空數量；重新匯入以新清單取代舊清單
- [X] T039 [P] [US1] 撰寫 `backend/scripts/sheets-smoke.ts`（與 googleapis、tsx 同在 `backend/` 套件內，並在 `backend/package.json` 加 `smoke` 指令，從 repo 根目錄以 `npm --prefix backend run smoke` 執行）：以真實憑證讀取與寫入範本副本的作答儲存格（含合併儲存格、`=1+1` 以純文字寫入）；另須對一份**真實的 50 題 Google Sheet**（以單題範本副本擴充到 50 題，由使用者準備）走完整匯入流程（讀取、解析、列出題號），量測並印出耗時，**超過 10 秒即視為不通過**（SC-001），結果記錄於 issue #9；本機執行、不進自動化測試（對應 issue #9；**憑證由使用者本機提供，不得 commit**）；另對**真實的題組範本副本**執行匯入，須正確列出各題號與填空數量，並對其題組題號寫入與讀回每個子題格，確認寫入位置正確（驗證 SC-005 的題組部分）

**Checkpoint**: US1 可獨立驗證（V2–V4）。

---

## Phase 4: US2 — 開啟／結束搶答，全體階段同步（P1），子功能 B

**Goal**: 老師控制階段，所有連線 2 秒內一致。

**Independent Test**: 一個老師視窗＋兩個學生視窗，依序開啟、結束，階段同步；quickstart V1、V5、V6、V14、V16。

### Tests（先寫、確認失敗）

- [X] T040 [P] [US2] 單元測試 `backend/tests/unit/session.test.ts`：狀態機 `NOT_STARTED → IN_PROGRESS → ENDED` 只能前進；`start()` 需至少一題（`409 NO_QUESTIONS_IMPORTED`）與階段正確（`409 INVALID_PHASE`）；`end()` 階段須為 `IN_PROGRESS`
- [X] T041 [P] [US2] 整合測試 `backend/tests/integration/phase.test.ts`：開啟與結束使 `version` +1 並推送 `phase` 事件；學生 token 或無 token 呼叫 `start`/`end` 回 `403`/`401` 且階段不變（SC-009、V6）；新連線與重新整理立即取得目前階段；回應須符合 `contracts/openapi.yaml` 的 schema（使用 T015 的工具）；`GET /state` 的老師版與學生版回應也須各自符合 `SessionState` schema
- [X] T042 [P] [US2] 整合測試 `backend/tests/integration/reconnect.test.ts`：連線中斷期間發生階段變更與匯入，重連後依同步流程得到與伺服器一致的快照與 `version`，無遺漏無重複（V14、V16）
- [X] T043 [P] [US2] 負載測試 `backend/tests/load/sse-fanout.test.ts`：500 條 SSE 連線，量測階段變更到全部收到的延遲，斷言 ≤ 2 秒（SC-002）；以 `npm --prefix backend run test:load` 執行

### Implementation

- [X] T044 [US2] 實作 `backend/src/domain/session.ts`：階段狀態機與前置條件，錯誤碼 `INVALID_PHASE`、`NO_QUESTIONS_IMPORTED`
- [X] T045 [US2] 實作 `POST /start`、`POST /end`（`backend/src/api/teacher.routes.ts`）：`requireTeacher`，以 `withVersionBump` 變更階段，**commit 後**才透過 `event-bus` 推送 `phase`
- [X] T046 [P] [US2] 老師端 `frontend/src/pages/TeacherConsole.tsx` 加入開啟／結束按鈕與目前階段顯示（使用 `frontend/src/api/sync.ts`）
- [X] T047 [P] [US2] 學生端 `frontend/src/pages/StudentBoard.tsx`：階段為 `NOT_STARTED` 顯示等待畫面；題號清單由 `questions` 事件即時更新，不需重新整理（V16）

**Checkpoint**: US1 與 US2 合起來可演示「匯入→開啟→結束」。

---

## Phase 5: US3 — 學生以組別搶答並送出答案（P1），子功能 C

**Goal**: 以伺服器端序號判定順位；搶答中同組同題可修改（整筆取代並換新序號），結束後鎖定。

**Independent Test**: 兩組對同一題送出，順位正確；先送者修改後序號變大、可能被超越；結束後修改被拒；quickstart V7、V18。

### Tests（先寫、確認失敗）

- [X] T048 [P] [US3] 單元測試 `backend/tests/unit/submission-policy.test.ts`：僅 `IN_PROGRESS` 接受（FR-014）；每個填空答案去除前後空白後須為「1–200 個字元（以 Unicode 字元計）」，空白與超長皆拒；答案數量須等於該題 `blankCount`，少送或多送皆拒且整筆不接受（FR-018）；題號須存在於該活動；同組同題重送在 `IN_PROGRESS` 被接受並整筆取代、換新 `seq`（FR-015）；不合法的重送（少送、空白、超長）整筆拒絕且原答案與原 `seq` 不變；`ENDED` 後送出或修改被拒；相同內容重送仍換新 `seq`；每題勝者為有效序號（最後一次被接受的 `seq`）最小者，先送者修改後可被後送者超越（FR-016）
- [X] T049 [P] [US3] 整合測試 `backend/tests/integration/submissions.test.ts`：被接受的提交使老師的 `version` +1 與該組學生游標 +1，老師收到 `submission`、該組學生收到 `ack`；**兩者的 `version` 各自依自己的規則計算（老師為全域 `version`、學生為 `public_version + own_version`），數值可能偶然相等（例如尚無他組提交時），測試不得斷言兩者不同**；學生端任何回應都無法推算出 `seq` 或他組的提交次數（他組提交前後，該學生的游標與 `GET /state` 的 `version` 不變）；同組多位成員任一人送出皆代表整組；結束後送出或修改被拒；首次送出回 `201`（`revised:false`）、修改回 `200`（`revised:true`），修改的 `submission` 事件帶 `revised:true` 且 `ack` 含最新答案；**結束與送出／修改交錯**：並行執行 `end` 與多筆提交與修改，斷言 `end` 生效之後沒有任何提交或修改被接受（spec 邊界案例）；同組多位成員同時對同一題重送：只留一筆，`seq` 不重複，最後被接受者為最終答案；重連後快照的答案與 `seq` 不變、不被當成新送出；回應須符合 `contracts/openapi.yaml` 的 schema（使用 T015 的工具）
- [X] T050 [P] [US3] 競爭測試 `backend/tests/load/race.test.ts`：100 組同時對同一題送出，勝者必為有效序號最小者，且與請求的客戶端時間無關（SC-003）；另加情境：部分組別在途中修改答案後，勝者仍為最終有效序號最小者
- [X] T051 [P] [US3] 重啟恢復測試 `backend/tests/integration/restart.test.ts`：寫入並修改提交後關閉並重開資料庫，最新答案、有效 `seq` 順位、階段與 `version` 完全一致（FR-024、SC-010、V12）

### Implementation

- [X] T052 [US3] 實作 `backend/src/domain/submission-policy.ts`：驗證規則與錯誤碼（`INVALID_PHASE`、`EMPTY_ANSWER`、`ANSWER_TOO_LONG`、`UNKNOWN_QUESTION`；不再有 `DUPLICATE`，同組同題重送視為修改）
- [X] T053 [US3] 實作 `POST /api/sessions/{code}/submissions`（`backend/src/api/student.routes.ts`）：`requireStudent`；以 `withVersionBump` 在同一交易內檢查階段須為 `IN_PROGRESS`、驗證答案，並以 upsert 寫入 `submissions`（不存在則新增，已存在則整筆取代 `answers`），`seq` 設為該交易內 `sessions.version` 的新值（data-model）；**commit 後**才推送 `submission`（老師，帶 `revised`）與 `ack`（該組，含最新答案）；首次回 `201`、修改回 `200`；記錄伺服器端 `received_at`；任何拒絕都不得改變既有答案與 `seq`
- [X] T054 [P] [US3] 學生端 `frontend/src/pages/StudentBoard.tsx` 加入搶答表單：選題、依該題 `blankCount` 顯示對應數量的輸入欄（題組多格、單題一格，每格上限 200 字提示）、全部填完才可一次送出、送出，已送出的題目顯示「已收到」並**仍可編輯後重新送出**（搶答中），收到 `ack` 時同組其他成員的畫面同步顯示最新答案；`ENDED` 後表單鎖定；各種錯誤提示

**Checkpoint**: US1–US3 為 P1 主流程，可演示「匯入→開啟→搶答→結束」。

---

## Phase 6: US4 — 老師端監看作答與結果（P2），子功能 D

**Goal**: 老師即時看到各題各組提交，結束後看到勝者。

**Independent Test**: 多筆提交下，依題號篩選與依順序排序正確；結束後顯示勝者與「無人作答」；quickstart V9。

### Tests（先寫、確認失敗）

- [X] T055 [P] [US4] 整合測試 `backend/tests/integration/teacher-view.test.ts`：`GET /submissions` 可依題號篩選、依 `seq` 由小到大排序，100 組時只回該題提交，學生呼叫回 `403`；`GET /results`（老師與學生共用的**單一** endpoint）每題 `winner` 欄位必填，無人作答時為 `null`；階段非 `ENDED` 時**依契約回 `403 RESULTS_NOT_AVAILABLE`**（老師與學生皆同）；回應須符合 `contracts/openapi.yaml` 的 schema（使用 T015 的工具）

### Implementation

- [X] T056 [US4] 實作 `backend/src/domain/visibility-policy.ts` 的老師部分：`ENDED` 後老師可見每題勝者；進行中老師可見全部提交
- [X] T057 [US4] 實作 `GET /submissions`（篩選與排序，`backend/src/api/teacher.routes.ts`），以及**唯一一個** `GET /results`（`backend/src/api/results.routes.ts`，老師與學生共用，由 `visibility-policy.ts` 決定內容；階段非 `ENDED` 回 `403 RESULTS_NOT_AVAILABLE`，與 `contracts/openapi.yaml` 一致）。此路由只註冊一次，避免 Fastify duplicate route
- [X] T058 [P] [US4] 老師端監看畫面 `frontend/src/pages/TeacherConsole.tsx`：每題各組提交狀況、題號篩選、搶答順序排序、`submission` 事件 2 秒內更新（FR-019）；結束後顯示每題勝者與「無人作答」（FR-020）；畫面資料以快照與事件為準，`GET /submissions` 僅供檢視；沒有任何提交時顯示空狀態

**Checkpoint**: 老師端功能完整。

---

## Phase 7: US5 — 學生端結果檢視與資料隔離（P2），子功能 E

**Goal**: 結束前學生取不到任何他組資料（SC-004）；結束後可看結果。

**Independent Test**: 以學生 token 嘗試所有途徑取他組資料皆失敗；結束後可看結果；quickstart V8。

### Tests（先寫、確認失敗）

- [X] T059 [P] [US5] 資料隔離測試 `backend/tests/integration/isolation.test.ts`：進行中以學生 token 呼叫**每一個**端點（`state`、`my-submissions`、`submissions`、`results`、SSE 事件流），斷言回應與事件中不含他組的組別、順序或答案；`GET /submissions` 被拒、進行中的 `GET /results` 回 `403 RESULTS_NOT_AVAILABLE`；SSE 完全收不到 `submission`（SC-004）
- [X] T060 [P] [US5] 整合測試 `backend/tests/integration/student-results.test.ts`：`ENDED` 後全新學生（從未加入）以有效活動代碼與組別編號 `POST /join` 成功並可看結果、但送出與修改回 `409`（FR-028）；**`IN_PROGRESS` 時學生的送出回應、`GET /state`、`GET /my-submissions`、SSE `ack` 都不含 `rank`、`seq`**（遍歷回應物件的所有欄位斷言，FR-029）；**另須斷言學生可見的任何數值都無法推得 `seq`**：讓他組送出多筆並修改後，該學生的 `version`、`ack` 與 `GET /state` 內容完全不變（側通道測試，FR-029）；先送者被超越後學生端回應仍無任何變化；`ENDED` 後學生可取得每題勝者組別與答案，以及自己組別各題提交；`ENDED` 前 `GET /results` 對學生回 `403 RESULTS_NOT_AVAILABLE`；`ENDED` 後學生的 `myResults` 含自己組別各題的答案與順位（`rank`），結束前不含任何順位；`GET /results`、`GET /my-submissions` 的成功與錯誤回應須符合 openapi.yaml schema（使用 T015 的工具）

### Implementation

- [X] T061 [US5] 擴充 `backend/src/domain/visibility-policy.ts` 的學生部分，並讓 `GET /state` 與 SSE 事件過濾都通過同一個模組，符合 data-model「可見性規則」表；所有過濾在伺服器端完成
- [X] T062 [US5] 實作 `GET /my-submissions`（`backend/src/api/student.routes.ts`）；`GET /results` 已由 T057 的共用路由提供，此處不得重複註冊，只需確認學生角色的回應經過 `visibility-policy.ts`
- [X] T063 [P] [US5] 學生端結果畫面 `frontend/src/pages/StudentBoard.tsx`：進行中只顯示自己組別的狀態；`ENDED` 顯示每題勝者與自己組別各題的答案與順位；沒有任何結果、或某題無人作答時顯示空狀態

**Checkpoint**: 學生端與隔離完成。

---

## Phase 8: US6 — 匯出搶答成功答案至原 Guided Notes（P1），子功能 A

**Goal**: 結束後把各題勝者答案寫回原線上文件的填空格，可重複執行。

**Independent Test**: 結束後匯出，開啟原文件確認答案在正確格子、其他內容未變；quickstart V10、V11、V13。

### Tests（先寫、確認失敗）

- [X] T064 [P] [US6] 單元測試 `backend/tests/unit/export-plan.test.ts`：以兩份快照產生寫入計畫，答案落在各題錨點儲存格且不含其他儲存格；題組快照的第 *i* 個答案落在第 *i* 個填空，各題互不覆蓋（SC-005）；無人作答的題不出現在請求；`=1+1`、`+SUM(A1)`、`-1`、`@x` 皆以 `RAW` 純文字寫入（FR-006）；寫入計畫須以 `single-template.json`、`group-template.json` 與 `single-template-variant.json` 三份**版面不同**的快照驗證；本任務只測純函式，不涉及路由、資料庫或 gateway
- [X] T065 [P] [US6] 效能測試 `backend/tests/integration/export-perf.test.ts`：50 題皆有勝者時，匯出流程（重新讀取、解析、批次寫入）在 15 秒內完成（SC-008，使用 fake gateway）；真實 Google Sheets 的耗時與 15 秒門檻由 T070 驗證
- [X] T066 [P] [US6] 整合測試 `backend/tests/integration/export.test.ts`：`ENDED` 以外回 `409 INVALID_PHASE`；匯出前文件被改動（題目列被移動）時**重新解析**後仍寫入正確位置，無法定位的題目明確回報；題組題號重新解析後填空數量與提交的答案數量不一致時，整份匯出中止、零寫入並回報題號；重複匯出結果與一次相同（冪等）；gateway 失敗回明確錯誤且可重試；學生 token 回 `403`；回應須符合 `contracts/openapi.yaml` 的 schema（使用 T015 的工具）

### Implementation

- [X] T067 [US6] 實作 `backend/src/guided-notes/google-sheets-gateway.ts` 的寫入部分：以單一 `spreadsheets.values.batchUpdate`，`valueInputOption: RAW`，目標為各題的每個填空錨點儲存格；錯誤分類同讀取（research D10）
- [X] T068 [US6] 實作匯出流程與 `POST /api/sessions/{code}/export`（`backend/src/api/teacher.routes.ts`）：`requireTeacher`、階段須為 `ENDED`、重新讀取並重新解析、依題號比對、只寫入有勝者的題目；題組題號依序寫入各個填空，填空數量不一致或找不到時整份中止、零寫入並回報題號；回傳每題寫入狀態
- [X] T069 [P] [US6] 老師端匯出按鈕與結果訊息 `frontend/src/pages/TeacherConsole.tsx`：顯示成功、部分題目無法定位、授權或網路錯誤與「重試」
- [X] T080 [P] [US6] 單元測試 `backend/tests/unit/csv-export.test.ts`：標題列與欄位順序；題組每個填空一列且填空序號正確；順位為該題各組依有效序號的名次；無人作答的題目不列出；`=`、`+`、`-`、`@`、Tab、CR、LF 開頭的答案前加 `'`；含逗號、雙引號、換行的答案依 RFC 4180 處理；輸出為 UTF-8 且含 BOM；先寫並確認失敗（FR-026、FR-027）
- [X] T081 [P] [US6] 整合測試 `backend/tests/integration/export-csv.test.ts`：`ENDED` 以外回 `409 INVALID_PHASE`；學生 token 回 `403`、無 token 回 `401`，且不回傳任何作答資料；`ENDED` 後老師取得 CSV，內容與資料庫提交一致；下載前後 `version` 與資料不變（唯讀）；重複下載結果相同；回應須符合 `contracts/openapi.yaml`（使用 T015 的工具）
- [X] T082 [US6] 實作純函式 `backend/src/domain/csv-export.ts` 與 `GET /api/sessions/{code}/export.csv`（`backend/src/api/teacher.routes.ts`）：`requireTeacher`、階段須為 `ENDED`、參數化查詢、依有效序號計算名次、輸出 UTF-8 含 BOM；不變更任何資料、不 bump `version`、不發布事件
- [X] T083 [P] [US6] 老師端 `frontend/src/pages/TeacherConsole.tsx` 加「下載 CSV」按鈕：僅 `ENDED` 可用，以 `fetch` 帶 `Authorization` 取得後以 Blob 下載（token 不放進網址），並顯示錯誤訊息
- [X] T070 [US6] 使用 T039 的 `backend/scripts/sheets-smoke.ts`（`npm --prefix backend run smoke`）在真實範本副本驗證匯出（含合併作答格與 `=1+1`）；並對上述真實 50 題 Sheet，在 50 題**皆有勝者**的情況下走完整批次匯出（重新讀取、解析、單一 `batchUpdate`），量測並記錄耗時，**超過 15 秒即視為不通過**（SC-008）；結果記錄於 issue #9（**需使用者先完成 GCP 設定與金鑰；若寫入失敗，依 research D8 改用 OAuth 並通知 OpenSpec 組**）

**Checkpoint**: 六個 story 全部完成。

---

## Phase 9: Polish 與跨功能

**Purpose**: 整合、驗證與繳交材料

- [X] T071 契約覆蓋檢查 `backend/scripts/check-contract-coverage.ts`：解析 `contracts/openapi.yaml`，列出每個「路徑 × 方法 × 宣告的狀態碼」，與 T015 寫入的 `records.jsonl` 比對，每一項都須至少被一個契約測試以符合 schema 的方式驗證過；有任何缺漏即以非零結束碼失敗並列出缺漏項目（SSE 端點由 T023 另行驗證）。`backend/package.json` 的 `test` 指令改為 `vitest run && tsx scripts/check-contract-coverage.ts`，使完整測試後必定執行此檢查（只跑部分測試時不執行）；另以 `backend/tests/unit/contract-coverage-check.test.ts` 對檢查器本身做單元測試（缺漏時失敗、齊全時通過）
- [X] T072 端到端串接真實 Google Sheets：以 quickstart 手動情境 V1–V20 全跑一次，結果記錄於 PR 或 issue
- [ ] T073 第一次使用者驗證（SC-007）：找一位**未參與開發**的人，不給任何說明，計時其從「建立活動」到「匯入題目並開啟搶答」，須在 3 分鐘內；結果（人數、耗時、卡住的地方）記錄於 `docs/usability-check.md`
  - **未執行**（2026-11-28）：考量截止時間，不進行外部受測者測試。SC-007「首次使用者 3 分鐘內開啟搶答」**未經驗證**。
- [ ] T074 [P] （選做）Playwright E2E `frontend/tests/e2e/flow.spec.ts`：老師＋兩個學生視窗完成「匯入→開啟→搶答→結束→檢視→匯出」（SC-006），支援 Demo 影片
  - **未執行**（2026-11-28）：選做項目，考量截止時間略過。
- [X] T075 Diagram First 全面比對：依 plan.md「元件對應表」逐項確認程式模組與 `diagrams/*.puml` 一致；不一致者於同一個 PR 更新 `.puml` 並以 `java -jar plantuml.jar "./diagrams/*.puml"` 重新產生 PNG（constitution Principle I、research D13）
- [X] T076 [P] 安全檢查：`git grep` 確認無金鑰或密碼進 repo、日誌不含密碼與 token、`.gitignore` 涵蓋 `.env`、`.secrets/`、`service-account*.json`（FR-008、constitution Principle VI）
- [X] T077 [P] 撰寫根目錄 `README.md`：啟動方式（對照 quickstart 指令）、Google 授權設定步驟、專案結構
- [X] T078 錄製 Demo 影片（issue #10）：依 SC-006 的 5 分鐘流程
- [X] T079 彙整繳交材料（issue #11）：AI 對話紀錄、repo 連結、Demo 影片；最後確認兩組實作的功能行為仍然一致，差異記錄於 issue #8

---

## 相依與執行順序

### Phase 相依

- **Phase 1 → Phase 2**：Setup 完成才開始 Foundational。
- **Phase 2 阻擋所有 story**：PR-1 至 PR-4 都 merge 之後才能全面平行開發；PR-2 與 PR-3 可由兩人同時進行，PR-4 接在 PR-2 之後。
- **Phase 3–8**：全部相依 Phase 2，彼此以下列規則排序。
- **Phase 9** 相依所有想交付的 story。

### Story 相依

| Story | 相依 | 說明 |
| --- | --- | --- |
| US1 | Phase 2 | 以 `FakeGuidedNotesGateway` 獨立開發；真實 Google 僅影響 T036、T039 |
| US2 | Phase 2 | `start()` 需有題目，測試以資料庫直接放入題目即可，不必等 US1 |
| US3 | Phase 2；測試需 US2 的階段 | 測試可直接把活動設為 `IN_PROGRESS`，不必等 US2 的 API |
| US4 | Phase 2；與 US3 共用提交資料 | 後端查詢可獨立；畫面整合需 US3；`GET /results` 單一路由在此建立，US5 沿用 |
| US5 | Phase 2；需 US4 的 `GET /results` 路由；與 US3、US4 共用 `visibility-policy.ts` | **T061 與 T056 修改同一檔案，須先後進行，不可平行** |
| US6 | US1（解析器）、US2、US3、US4（勝者資料） | 寫入需有解析結果與勝者 |

### 同一檔案的衝突注意

- `backend/src/api/teacher.routes.ts`：T037、T045、T057、T068、T082 先後修改，由同一人依序處理或各自分 PR 後再 rebase。
- `frontend/src/pages/TeacherConsole.tsx`：T038、T046、T058、T069、T083；`StudentBoard.tsx`：T047、T054、T063。這些任務標 [P] 僅表示與**其他檔案**無相依，同檔任務請依序。
- `backend/src/domain/visibility-policy.ts`：T056 → T061。
- `frontend/src/pages/Home.tsx`：T017 → T020（身分恢復任務 T019 → T020 → T021 必須依序）。

### 每個 story 內

- 測試先寫並確認失敗 → domain → API → 前端。
- 同步機制（T022–T030）須先有測試；實作順序為 T025 → T026 → T027 → T028 → T029。

### 平行機會

- Phase 1：T003、T004、T005 可平行。
- Phase 2：T010、T013、T014、T017、T018、T022–T024、T030 可平行（不同檔案）。
- PR-1 至 PR-4 merge 後：成員 1 做 US1→US6 與 US4 畫面；成員 2 做 US2→US3→US5 與 US4 後端。
- 各 story 內標 [P] 的測試任務可同時撰寫。

### 平行範例：US3 測試

```text
T048 backend/tests/unit/submission-policy.test.ts
T049 backend/tests/integration/submissions.test.ts
T050 backend/tests/load/race.test.ts
T051 backend/tests/integration/restart.test.ts
```

---

## 實作策略

### 最早可展示的切片（不是交付範圍）

1. 完成 Phase 1、Phase 2。
2. 完成 US1（匯入）、US2（階段）、US3（搶答）：可先演示「匯入→開啟→搶答→結束」。
3. **停下來驗證**：quickstart V1–V8、V12。
4. 接著完成 US6（匯出）、US4、US5。**US1–US6 全部是必做**，沒有任何一個 story 可以在交付時省略；上述 3 個 story 的組合只是「最早可展示的切片」，用來儘早驗證主流程與提早暴露風險，不是交付範圍。

### 時程提示（截止 2026-11-30 00:00，今天 11-21）

| 日期 | 目標 |
| --- | --- |
| 11-21 ~ 11-22 | analyze 修正 PR merge；T001（與 OpenSpec 組對齊）；PR-1 骨架；使用者完成 GCP 設定（issue #9） |
| 11-23 ~ 11-24 | PR-2 與 PR-3 平行；PR-4 同步機制接續；成員 1 同時開始 US1 解析器（T031、T032、T035） |
| 11-25 ~ 11-27 | US1、US2、US3、US6 平行；US4、US5 接續（US5 的隔離涉及 NON-NEGOTIABLE，不得壓縮） |
| 11-28 | 整合、真實 Google Sheets 驗證（T070、T072）、Polish |
| 11-29 | 全流程驗證、Demo 影片、繳交材料 |

選做的 Playwright（T074）只在 11-28 前其他任務全部完成時才做。

### 風險

- 若 T070 發現 service account 無法寫入合併儲存格，改用 OAuth 會增加工作量，須提早驗證（T039 可在 Phase 2 期間先做）。
- 同步機制複雜，T022–T030 的測試必須先於實作，避免重蹈審查多輪的狀況。

## 備註

- 任務細節若與 contracts、data-model 衝突，以後兩者為準，並開 PR 同步修正文件。
- 每完成一個邏輯單位提交一次，不要一個任務一個 commit。
- 憑證、金鑰、`.env` 絕不 commit。
