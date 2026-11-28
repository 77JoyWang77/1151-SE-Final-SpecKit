# Tasks: 介面與使用體驗設計

**Input**: `/specs/002-ui-ux-design/` 下的 plan.md、spec.md、research.md、data-model.md、contracts/ui-contract.md、quickstart.md

**Prerequisites**: plan.md、spec.md

**Tests**: 納入。constitution Principle VIII 要求測試；research U-D9 定義了對比、axe 與新行為的測試。新行為（FR-020、`currentStep`、狀態元件）先寫測試並確認失敗，再實作。
純樣式調整以「001 既有測試照常通過＋axe 檢查＋quickstart 手動情境」驗證。

**Organization**: 依 user story 分組（US1–US5）。分支依子功能 U1–U4 切分（plan「分工與 PR 切分」），同一子功能的多個 story 可在同一個 PR。

**共同規則**（每個任務都適用，不再逐條重複）：

- **不得改變**既有文字、`role`、`aria-*`、`data-testid`、表單標籤與可存取名稱（FR-017、[ui-contract §1](contracts/ui-contract.md#1-必須維持不變的標記fr-017sc-006)）。
- 顏色只用 `--ui-*` 對應的主題 utility（`bg-surface`、`text-ink`、`bg-phase-in-progress-bg` 等），**不得**用任意色碼（`bg-[#…]`）或 Tailwind 內建調色盤（`bg-green-600`）（[ui-contract §3](contracts/ui-contract.md#3-設計-tokenfrontendsrcstylestokenscss)）。
- 原本是 `<p role="alert">`／`<p role="status">` 的訊息改用 `FeedbackMessage` 並保留原角色；原本沒有 role 的提示文字改用 `FeedbackMessage` 時**不加** role（data-model §5）。
- 學生端不得顯示任何原本看不到的資料（FR-018）。
- 每個 PR 完成前執行 `npm --prefix frontend test`、`npm --prefix frontend run lint`、`npm --prefix frontend run build`。

## 格式：`[ID] [P?] [Story] 描述（含檔案路徑）`

- **[P]**：可平行（不同檔案、無未完成的相依）
- **[Story]**：所屬 user story（US1–US5）；Setup、Foundational、Polish 不加
- 路徑依 plan.md：前端 `frontend/src/`、測試 `frontend/tests/`、圖表 `diagrams/`；`backend/` 不變

## 子功能與分支對應

| 範圍 | 子功能 | 建議分支 | 任務 | 依賴 |
| --- | --- | --- | --- | --- |
| Phase 1、Phase 2 | U1 共用視覺基礎 | `feat/ui-foundation` | T001–T014 | — |
| US2 的 FR-020 | U3（投影不洩漏） | `feat/monitor-collapse` | T023–T026 | 無（可與 U1 平行；最優先合併） |
| US1 的首頁 | U2 首頁 | `feat/ui-home` | T019 | U1 |
| US1 的老師端、US2 的活動資訊、US4 | U3 老師端 | `feat/ui-teacher-console` | T015–T018、T020–T022、T027–T029、T036–T040 | U1、`feat/monitor-collapse` |
| US3、US5 | U4 學生端 | `feat/ui-student-board` | T030–T035、T041–T044 | U1 |
| Phase 9（FR-022） | U1 配色切換 | `feat/theme-toggle` | T052–T057 | `feat/ui-palette` |
| Phase 12（FR-007～FR-009） | U2–U4 依階段顯示與圖表 | `feat/ui-polish` | T070–T074 | — |
| Phase 11（FR-019） | U1–U4 單一色系與簡化 | `feat/ui-polish` | T065–T068 | `feat/ui-motion` |
| Phase 10（FR-023） | U1、U3 動畫與準則 | `feat/ui-motion` | T058–T064 | `feat/theme-toggle` |

每個 PR 描述對應 spec 的 user story 與 FR，審查依 constitution v1.1.0，檢查表含「程式模組與 plan 元件對應表一致」。

---

## Phase 1: Setup（Tailwind 與測試工具）

**Purpose**: 安裝 Tailwind CSS v4 與 `axe-core`，讓前端能編譯 utility 並執行無障礙檢查（分支 `feat/ui-foundation`）

- [X] T001 在 `frontend/package.json` 新增 devDependencies `tailwindcss@^4.3`、`@tailwindcss/vite@^4.3`、`axe-core`（以 `npm --prefix frontend install -D` 安裝，更新 `frontend/package-lock.json`）；在 `frontend/vite.config.ts` 的 `plugins` 加入 `tailwindcss()`，保留既有的 `react()`、`server.port`、`server.proxy` 與 `test.environment: 'jsdom'`（research U-D1）
- [X] T002 [P] 修改 `frontend/index.html`：在 `<head>` 加 `<meta name="color-scheme" content="light dark" />` 與兩個 `<meta name="theme-color">`（`media="(prefers-color-scheme: light)"` 與 `media="(prefers-color-scheme: dark)"`，值與 T006 的 `--ui-canvas` 淺色／深色一致）；viewport 維持 `width=device-width, initial-scale=1.0`，**不得**加 `user-scalable=no` 或 `maximum-scale`（research U-D3、U-D8）
- [X] T003 建立 `frontend/src/styles/app.css`（第一行 `@import "tailwindcss";`），並在 `frontend/src/main.tsx` 最上方 `import './styles/app.css';`；執行 `npm --prefix frontend run build` 確認產出含 CSS，並執行 `npm --prefix frontend test` 確認 001 前端測試全數通過（jsdom 不載入 CSS，測試不應受影響）

**Checkpoint**: 建置成功、001 測試全過；此時畫面只套用 Preflight，外觀會比原本更平，預期中（plan 風險「Preflight」），由 Phase 2 補回。

---

## Phase 2: Foundational（U1 共用視覺基礎，阻擋所有 story）

**Purpose**: 設計 token、淺色／深色、元素基礎樣式與 `ui-class` 圖的四個狀態元件（分支 `feat/ui-foundation`）

**⚠️ CRITICAL**: US1–US5 的樣式任務都依賴本 phase；FR-020（T023–T026）除外。

### Tests（先寫、確認失敗）

- [X] T004 [P] 撰寫 `frontend/tests/design-tokens.test.ts`：以 `node:fs` 讀取 `frontend/src/styles/tokens.css`，解析 `:root { … }` 內的淺色 `--ui-*` 與 `@media (prefers-color-scheme: dark) { :root { … } }` 內的深色 `--ui-*`（值限定為 `#rrggbb`）；斷言（1）兩組的變數名稱集合完全相同；（2）依 WCAG 2.x 相對亮度公式，[ui-contract §3 對比契約](contracts/ui-contract.md#3-設計-tokenfrontendsrcstylestokenscss)表中每一列在淺色與深色下都達到該列的最低對比（文字 4.5:1、`focus` 與 `line` 對 `surface` 3:1）。檔案不存在時測試應失敗（FR-014、FR-016、SC-005）
- [X] T005 [P] 建立 `frontend/tests/helpers/axe.ts`：匯出 `expectNoSeriousA11yIssues(container: Element)`，以 `axe-core` 的 `axe.run(container, { rules: { 'color-contrast': { enabled: false } } })` 執行（jsdom 無法計算顏色，對比由 T004 負責），把 `impact` 為 `serious` 或 `critical` 的違規列出 `id` 與節點後斷言為空；並建立 `frontend/tests/a11y.test.tsx`，先放首頁（`Home`）一個案例。此案例檢查的是現有標記，**預期直接通過**（不屬於先失敗的測試）；它的作用是讓後續各畫面的案例有共用的檢查工具（research U-D9、SC-005）
- [X] T006 [P] 撰寫 `frontend/tests/ui-status.test.tsx`：
  - `PhaseBadge` 三種階段：`textContent` 恰為「尚未開始／進行中／已結束」，`data-phase` 等於階段值，且有 `aria-live="polite"`、沒有 role 屬性（FR-015）。
  - `FeedbackMessage`：`kind="error"` 搭配 `role="alert"` 時有 alert 角色與 `data-kind="error"`；未傳 `role` 時沒有任何 role 屬性。
  - `ReceivedBadge`：`received` 為 true 時輸出 `role="status"`、`data-testid="received-status"`、`data-received="true"`、文字「已收到」；false 時輸出文字「尚未送出」、`data-received="false"`，**沒有** testid 與 role。
  - `EmptyState`：輸出傳入的文字。

  元件尚未建立，測試應失敗（data-model §1、§4、§5；ui-contract §2.1）。

### Implementation

- [X] T007 建立 `frontend/src/styles/tokens.css`：在 `:root` 定義 [ui-contract §3](contracts/ui-contract.md#3-設計-tokenfrontendsrcstylestokenscss) 列出的全部 `--ui-*` 淺色值。
  - 中性色、主色、`focus`。
  - 階段：尚未開始＝slate 系、進行中＝green 系、已結束＝indigo 系。
  - 訊息：成功綠、錯誤紅、提醒琥珀、處理中＝主色系。
  - 已收到：`received-*`、`not-sent-fg`。
  - `--ui-font-sans`：`"DM Sans Variable", "Noto Sans TC Variable", "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", system-ui, sans-serif`。
  - `--ui-font-heading`：`"Space Grotesk Variable", "Noto Sans TC Variable", "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", system-ui, sans-serif`。
  - `--ui-font-num`（對齊用的等寬數字，T079）：`"Inter Variable", "Noto Sans TC Variable", "Noto Sans TC", system-ui, sans-serif`。
  - 上述打包字型以 devDependency `@fontsource-variable/dm-sans`、`space-grotesk`、`noto-sans-tc`、`inter` 安裝並在 `frontend/src/main.tsx` 匯入，由本機伺服器提供；不得連到外部字型服務（research U-D4）。
  - `--ui-font-mono`：`ui-monospace, "Cascadia Mono", Consolas, monospace`。
  - `--ui-text-display`：`clamp(2.5rem, 6vw, 5rem)`。
  - `--ui-radius`。
  - `--ui-tap-min`：`2.75rem`（44px）。

  在 `@media (prefers-color-scheme: dark) { :root { … } }` 覆寫同名顏色變數（同色相、提高亮度），並在 `:root` 設 `color-scheme: light dark`。調整色值直到 T004 通過（FR-006、FR-014、FR-016、FR-019；research U-D3、U-D4、U-D5）。
- [X] T008 完成 `frontend/src/styles/app.css`，依序寫入下列內容（FR-001、FR-013、FR-019；research U-D1、U-D8）：
  1. `@import "tailwindcss";` 與 `@import "./tokens.css";`。
  2. `@theme inline`：把每個顏色 `--ui-X` 對應為 `--color-X: var(--ui-X)`；`--font-sans`、`--font-heading`、`--font-mono` 對應字型變數；`--text-display` 對應大字字級；`--radius-ui` 對應圓角。
  3. `@layer base`：
     - `body`：`bg-canvas text-ink font-sans`。
     - `h1`–`h3`：字級與粗細層次（Preflight 已清除）。
     - `ul`、`ol`：清單的間距。
     - `table`、`th`、`td`：框線、內距，以及數字欄的 `tabular-nums`。
     - `label`：區塊顯示，文字在上、控制項在下。
     - `input`、`select`、`textarea`：明確指定 `bg-surface text-ink border-line`、`min-height: var(--ui-tap-min)`、寬度 100%、`min-width: 0`。
     - `button`：`min-height: var(--ui-tap-min)`、次要按鈕外觀；`:disabled` 時降低對比並設 `cursor: not-allowed`。
     - `:focus-visible`：`outline: 3px solid var(--ui-focus); outline-offset: 2px`，全站不得出現沒有替代樣式的 `outline: none`。
     - `p`、`li`、`td`、`dd`：`overflow-wrap: anywhere`。
     - `a`、`button`、`input`、`select`、`label`：`touch-action: manipulation`。
     - `[aria-invalid="true"]`：錯誤框線。
     - `main`：置中 `max-width: 72rem`、左右內距 1rem。
  4. `@layer components`：
     - `card`：`bg-surface`、邊框、圓角、內距。
     - `table-scroll`：`overflow-x: auto`。
     - `session-info`：活動資訊區；在 `min-width: 64rem` 時 `position: sticky; top: 0`。
     - `home-grid`：單欄，在 `min-width: 48rem` 時兩欄。
     - `btn-primary`：主色底、`on-primary` 文字。

  轉場只用 `transition-colors` 並加 `motion-reduce:transition-none`，不得使用 `transition-all`。
- [X] T009 [P] 建立 `frontend/src/components/ui/PhaseBadge.tsx`：`PhaseBadge({ phase }: { phase: Phase })` 輸出 `<span data-phase={phase} aria-live="polite">`（階段改變時由螢幕閱讀器播報，FR-015；不加 role），文字取自 `components/SessionStatus.tsx` 的 `PHASE_LABEL`；以 `before:` 變體繪製色點（`before:content-['']`），色彩依 `data-[phase=…]:` 變體套用 `phase-*-bg`／`phase-*-fg`，**不得**在 DOM 中加入任何額外文字（`textContent` 必須恰為階段文字）（FR-002、FR-015；research U-D5、ui-contract §1.1、§2.1）
- [X] T010 [P] 建立 `frontend/src/components/ui/FeedbackMessage.tsx`：`FeedbackMessage({ kind, role, children })`，`kind` 為 `'success' | 'error' | 'notice' | 'busy'`，`role` 為選填的 `'alert' | 'status'`；輸出 `<p data-kind={kind} role={role}>`（未傳 `role` 時不輸出 role 屬性），樣式依 `data-[kind=…]:` 套用 `msg-*-bg`／`msg-*-fg` 與左側色條（data-model §5）
- [X] T011 [P] 建立 `frontend/src/components/ui/ReceivedBadge.tsx`：`ReceivedBadge({ received })`；true 時輸出 `<p role="status" data-testid="received-status" data-received="true">已收到</p>`（`received-bg`／`received-fg` 實心標籤），false 時輸出 `<p data-received="false">尚未送出</p>`（`not-sent-fg` 外框標籤，**不帶** testid 與 role）（data-model §4、ui-contract §2.1、§2.2）
- [X] T012 [P] 建立 `frontend/src/components/ui/EmptyState.tsx`：`EmptyState({ children })` 輸出 `<p>`，以 `text-ink-muted` 與虛線框呈現空狀態（FR-005）
- [X] T013 修改 `frontend/src/components/SessionStatus.tsx`：`SessionPending` 的「載入中…」改用 `FeedbackMessage kind="busy"`（不加 role），錯誤改用 `FeedbackMessage kind="error" role="alert"`，「重試」按鈕維持原文字；`PHASE_LABEL` 不變
- [X] T014 執行 `npm --prefix frontend test`（T004、T006 應通過，001 測試全數通過）、`npm --prefix frontend run lint`、`npm --prefix frontend run build`；在瀏覽器以 DevTools 切換 `prefers-color-scheme` 確認淺色／深色都套用，`<select>` 沒有白底白字（quickstart Q6 的前置檢查）

**Checkpoint**: token、基礎樣式與四個狀態元件就緒，`feat/ui-foundation` 可開 PR。

---

## Phase 3: US1 — 老師第一次使用就能開始搶答（P1）🎯 MVP，子功能 U2、U3

**Goal**: 首頁一眼分出老師與學生入口；老師端依流程排序並凸顯目前該做的步驟（FR-004、FR-007、FR-009、FR-021）

**Independent Test**: quickstart Q1（第一次使用者 3 分鐘內從首頁到開啟搶答）；`current-step` 與老師端流程測試通過

### Tests（先寫、確認失敗）

- [X] T015 [P] [US1] 撰寫 `frontend/tests/current-step.test.ts`：依 [data-model §2](data-model.md#2-流程步驟強弱老師端) 的表格逐列斷言 `currentStep(phase, questionCount)` 的回傳（`questionCount = 0`→匯入、`> 0` 且 `NOT_STARTED`→階段控制、`IN_PROGRESS`→階段控制、`ENDED`→匯出），並斷言各步驟的 `current`／`upcoming`／`done` 對應；特別斷言 `IN_PROGRESS` 時作答狀況為 `done`（一般強度，不變淡）
- [X] T016 [P] [US1] 在 `frontend/tests/a11y.test.tsx` 加入老師端案例（`TeacherConsole`，`NOT_STARTED`、尚無題目），並撰寫 `frontend/tests/teacher-flow.test.tsx`：以既有的老師端測試方式渲染（參考 `tests/teacher-import.test.tsx` 的假 API），斷言「匯入題目」標題在 DOM 中位於「階段控制」標題之前（FR-009），且無題目時匯入區塊的外層 `data-step="current"`、有題目且未開始時階段控制區塊為 `current`

### Implementation

- [X] T017 [US1] 建立 `frontend/src/pages/current-step.ts`：匯出型別 `Step = 'import' | 'phase' | 'monitor' | 'export'` 與純函式 `currentStep(phase: Phase, questionCount: number)`，回傳每個步驟的 `'current' | 'upcoming' | 'done'`，規則依 data-model §2（`upcoming` 只改變區塊外觀，不停用任何控制項）；不呼叫 API、不讀寫任何儲存（research U-D6）
- [X] T018 [US1] 修改 `frontend/src/pages/TeacherConsole.tsx` 的 `LiveConsole`：把 `<QuestionImport>` 移到 `<PhaseControl>` 之前（FR-009）；四個流程元件各包一層 `<div data-step={…}>`，值由 `currentStep(state.phase, questions.length)` 推導；三種狀態的區塊樣式為：`current`＝主色粗左框線＋陰影、`done`＝一般實線外框、`upcoming`＝虛線外框、無陰影、底色用 `bg-canvas`（其餘為 `bg-surface`）；以區塊外框、陰影與底色區分，**不得**用 `opacity`、`filter` 或改變文字顏色降低強度（透明度會連文字、錯誤訊息與焦點外框一起淡化，使實際對比低於 FR-014，而 T004 只檢查原始 token）；元件的 props 與內容不變
- [X] T019 [US1] 修改 `frontend/src/pages/Home.tsx`（分支 `feat/ui-home`）：
  - 「老師：建立活動」與「老師：重新登入」包在一個老師區容器，「學生：加入活動」放在學生區容器，兩者以 `home-grid` 排列（FR-007）。
  - 各容器上方加一行非標題的小字說明（例如「老師使用」「學生使用」），不新增 heading，避免改變既有標題層級。
  - 每個 `<section>` 加 `card`。
  - 「建立活動」與「加入活動」按鈕加 `btn-primary`，「老師重新登入」維持次要樣式。
  - `notice` 改用 `FeedbackMessage kind="notice" role="status"`；各表單錯誤改用 `FeedbackMessage kind="error" role="alert"`，位置維持在表單內。
  - 360px 寬時兩區上下排列、整頁不水平捲動（FR-021）。
- [X] T020 [US1] 修改 `frontend/src/components/QuestionImport.tsx`：
  - 外層 `<section>` 加 `card`，「匯入」按鈕加 `btn-primary`。
  - 錯誤與成功訊息改用 `FeedbackMessage`，分別為 `kind="error" role="alert"` 與 `kind="success" role="status"`。
  - 匯入中的提示（若有）用 `kind="busy"`。
  - 題號清單改為可換行的標籤排列（`flex flex-wrap gap-2`），每項 `tabular-nums`，項目文字不變。
  - 連結輸入欄寬度 100%，長連結自動換行（FR-003、Edge Cases）。
- [X] T021 [US1] 修改 `frontend/src/components/PhaseControl.tsx`：外層 `<section>` 加 `card`；「開啟搶答」「結束搶答」加 `btn-primary`；停用說明「請先匯入題目才能開啟搶答。」與「搶答已結束，無法重新開啟。」改用 `FeedbackMessage kind="notice"`（**不加** role），文字不變；錯誤改用 `FeedbackMessage kind="error" role="alert"`（FR-004）
- [X] T022 [US1] 執行 `npm --prefix frontend test`（T015、T016 通過、001 測試全過），在瀏覽器走一次「建立 → 匯入 → 開啟」確認目前步驟的凸顯隨狀態移動（`ui-sequence-first-use` 圖的流程）

**Checkpoint**: 首頁與老師端主流程有清楚引導；`feat/ui-home` 可開 PR，`feat/ui-teacher-console` 繼續加入 US2、US4。

---

## Phase 4: US2 — 投影時全班看得清楚（P1），子功能 U3

**Goal**: 活動代碼與階段投影可讀；搶答進行中作答狀況預設收起，投影不揭露他組狀態（FR-002、FR-008、FR-020、SC-002、SC-007）

**Independent Test**: quickstart Q2（8 公尺外讀出代碼與階段）、Q3（未展開時畫面上沒有任何他組狀態）；`teacher-monitor` 收起相關測試通過

### FR-020：作答狀況預設收起（分支 `feat/monitor-collapse`，可與 Phase 2 平行，最優先合併）

- [X] T023 [US2] 在 `frontend/tests/teacher-monitor.test.tsx` 新增 `describe('進行中預設收起（FR-020、SC-007）')`，先寫、確認失敗：
  - **預設收起**：`IN_PROGRESS` 且有 2 組以上提交時，畫面有文字「搶答進行中，作答狀況已隱藏。」與 button「顯示作答狀況」（`aria-expanded="false"`）。不存在 `table`「提交狀況」、list「各題作答組數」，也沒有「題號」與「排序」下拉選單。元件的 `textContent` 不含任何「第 N 組」、任何提交答案字串或名次（SC-007）。
  - **展開後**：點擊後出現表格與清單，按鈕變為「隱藏作答狀況」（`aria-expanded="true"`，`aria-controls` 指向內容區的 `id`）。
  - **再收起**：再點一次即恢復收起。
  - **重新掛載**：卸載後重新渲染時恢復收起（不保存）。
  - **已結束**：`ENDED` 時直接顯示完整內容，沒有切換按鈕。
  - **尚未開始**：`NOT_STARTED` 時照常顯示空狀態，沒有切換按鈕。
- [X] T024 [US2] 修改 `frontend/tests/teacher-monitor.test.tsx` 既有以 `IN_PROGRESS` 渲染、並檢查作答組數／篩選／排序／表格的案例：在斷言前加一步 `fireEvent.click(screen.getByRole('button', { name: '顯示作答狀況' }))`，**不得修改任何斷言**（spec SC-006 的唯一例外；research U-D7）
- [X] T025 [US2] 修改 `frontend/src/components/SubmissionMonitor.tsx`：
  - 新增 `const [revealed, setRevealed] = useState(false)`（不寫入任何儲存）與 `const hidden = phase === 'IN_PROGRESS' && !revealed`。
  - `IN_PROGRESS` 時在標題下顯示切換按鈕：文字依 `revealed` 為「顯示作答狀況」／「隱藏作答狀況」，帶 `aria-expanded={revealed}` 與 `aria-controls="monitor-body"`。
  - `hidden` 時只渲染說明「搶答進行中，作答狀況已隱藏。」與按鈕。作答組數清單、題號與排序下拉、空狀態文字與表格全部包在 `<div id="monitor-body">` 內，且**不渲染**（不是 CSS 隱藏）。
  - `ENDED` 的搶答結果區塊不受影響。
  - 不呼叫任何 API（FR-020、FR-017；data-model §3）。
- [X] T026 [US2] 更新 `specs/001-classroom-buzz-in/quickstart.md` 的 V9 步驟：註明「進行中須先點『顯示作答狀況』」（預期結果不變），並在同一 PR 執行 `npm --prefix frontend test` 確認全數通過

### 活動資訊區（分支 `feat/ui-teacher-console`）

- [X] T027 [US2] 修改 `frontend/src/pages/TeacherConsole.tsx` 的活動資訊 `<dl>`：
  - `<dl>` 加 `session-info card`，以 grid 排列四組 `dt`／`dd`。
  - `data-testid="session-code"` 的 `<dd>` 加 `font-mono text-display tracking-widest`。
  - `data-testid="phase"` 的 `<dd>` 內容改為 `<PhaseBadge phase={state.phase} />`，以大字顯示；`dd` 的 `textContent` 仍恰為階段文字。
  - 組數與題數加 `tabular-nums`。
  - 標題「老師端」不變（FR-002、FR-008、FR-015、research U-D6）。
- [X] T028 [P] [US2] 在 `frontend/tests/a11y.test.tsx` 加入老師端 `IN_PROGRESS`（作答狀況收起）案例，斷言沒有 serious／critical 問題
- [ ] T029 [US2] 依 quickstart Q2 在 1920×1080 全螢幕下、淺色與深色各檢查一次活動代碼與階段的大小與對比；不足時只調整 `frontend/src/styles/tokens.css` 的 `--ui-text-display` 或階段色值（T004 須仍通過），並把結果記錄於 PR「驗證」段落（SC-002）
  - **部分完成**（2026-11-28）：已在 1920×1080 瀏覽器量測淺色與深色的尺寸與對比（PR #74）。**未做 Q2 遠距實測**（考量截止時間）。SC-002 **未經驗證**；階段標示僅 14px（FR-008 規定與學生端同尺寸），約 8 公尺外有讀不清楚的疑慮。

**Checkpoint**: 投影情境安全且可讀；`feat/monitor-collapse` 可先開 PR。

---

## Phase 5: US3 — 學生用手機也能完整作答（P1），子功能 U4

**Goal**: 學生端在 360px 寬完整可用，「已收到」與「尚未送出」一眼可辨，不能作答時清楚說明（FR-011、FR-012）

**Independent Test**: quickstart Q4（學生流程）、Q5；`buzz-in-form` 與學生端 a11y 測試通過

### Tests（先寫、確認失敗）

- [X] T030 [P] [US3] 在 `frontend/tests/buzz-in-form.test.tsx` 新增：進行中、目前題目尚未送出時，畫面有文字「尚未送出」且其元素 `data-received="false"`，同時 `queryByTestId('received-status')` 仍為 null；送出成功後 `getByTestId('received-status')` 的 `data-received` 為 `"true"` 且「尚未送出」消失
- [X] T031 [P] [US3] 在 `frontend/tests/a11y.test.tsx` 加入學生端 `NOT_STARTED`、`IN_PROGRESS`（含題組 3 格）兩個案例

### Implementation

- [X] T032 [US3] 修改 `frontend/src/components/BuzzInForm.tsx`：
  - 外層 `<section>` 加 `card`。
  - 既有的 `{submitted && <p role="status" data-testid="received-status">已收到</p>}` 改為 `<ReceivedBadge received />`。
  - 在 `editable && !submitted` 時加入 `<ReceivedBadge received={false} />`。
  - 「本組未作答此題。」、每格字數、「每格最多…」「每一格都要填寫才能送出。」「重新送出後…」「同組成員剛更新…」改用 `FeedbackMessage kind="notice"`（不加 role），文字不變。
  - 錯誤改用 `FeedbackMessage kind="error" role="alert"`。
  - 每格的 `<div>` 以 grid 排列標籤、輸入欄與字數，字數加 `tabular-nums`。
  - 送出按鈕加 `btn-primary`，在 360px 寬時為全寬。
  - 下拉選單的 option 文字（含「（已收到）」）不變（FR-011、FR-012）。
- [X] T033 [US3] 修改 `frontend/src/components/QuestionList.tsx`：清單改為可換行的標籤排列，項目文字「第 N 題：M 格」不變；「老師尚未匯入題目。」改用 `EmptyState`
- [X] T034 [US3] 修改 `frontend/src/pages/StudentBoard.tsx` 的 `LiveBoard`：
  - 活動資訊 `<dl>` 加 `session-info card`。
  - `data-testid="phase"` 的 `<dd>` 內容改為 `<PhaseBadge phase={state.phase} />`。
  - 「等待老師開始搶答。」與「搶答已結束，僅提供結果檢視。」改用 `FeedbackMessage kind="notice"`（不加 role），文字不變。
  - `data-testid="own-status"` 加 `tabular-nums`，文字不變。
  - 不新增任何他組資訊（FR-002、FR-012、FR-015、FR-018）。
- [X] T035 [US3] 執行 `npm --prefix frontend test`（T030、T031 通過，001 測試全過），並依 quickstart Q4 的學生流程在 DevTools 360×740 下走一次，包含載入中與錯誤畫面（T013 的 `SessionPending`），確認整頁沒有水平捲動（SC-003、FR-011）

**Checkpoint**: 學生端主流程在手機寬度可用；`feat/ui-student-board` 繼續加入 US5。

---

## Phase 6: US4 — 老師即時監看與處理結果（P2），子功能 U3

**Goal**: 展開後的監看表格易讀且在區塊內捲動；結果中勝者與「無人作答」明顯不同；匯出操作明顯（FR-010、US4 情境 1、3、4）

**Independent Test**: quickstart Q4（老師流程）、Q8（50 題、多組、長答案）；老師端 `ENDED` 的 a11y 測試通過

### Tests（先寫、確認失敗）

- [X] T036 [P] [US4] 在 `frontend/tests/teacher-monitor.test.tsx` 新增：`ENDED` 時「搶答結果」清單中有勝者的列 `data-result="winner"`、無人作答的列 `data-result="none"`；並在 `frontend/tests/a11y.test.tsx` 加入老師端 `ENDED`（含結果與匯出區）案例（data-model §6）

### Implementation

- [X] T037 [US4] 修改 `frontend/src/components/SubmissionMonitor.tsx` 的樣式：
  - 外層 `<section>` 加 `card`。
  - 「各題作答組數」清單改為可換行的標籤排列，數字 `tabular-nums`。
  - 「題號」「排序」兩個下拉選單在寬螢幕並排、360px 時上下排列。
  - 「提交狀況」表格外包 `<div className="table-scroll">`，表頭固定（`sticky top-0`），數字欄 `tabular-nums`，答案欄允許換行。
  - 空狀態文字改用 `EmptyState`；「載入結果中…」改用 `FeedbackMessage kind="busy"`（不加 role）；結果錯誤改用 `FeedbackMessage kind="error" role="alert"`。
  - 「搶答結果」清單的每個 `<li>` 加 `data-result={r.winner ? 'winner' : 'none'}`：`winner` 以 `received-*` 色標示、`none` 以 `text-ink-muted` 呈現，文字不變。
  - 不得改動 T025 的收起邏輯（FR-010、US4 情境 3）。
- [X] T038 [US4] 修改 `frontend/src/components/ResultsExport.tsx`：外層 `<section>` 加 `card`；「匯出至 Guided Notes」加 `btn-primary`、「下載 CSV」為次要按鈕；成功訊息改用 `FeedbackMessage kind="success" role="status"`、錯誤改用 `FeedbackMessage kind="error" role="alert"`、匯出中的提示改用 `kind="busy"`（依原本有無 role）；部分題目找不到填空等多則訊息各自成行可分辨（Edge Cases）
- [X] T039 [US4] 以 50 題、多組、接近 200 字答案的資料（001 `backend/scripts/sheets-smoke.ts --prepare-fifty` 或手動造資料）檢查老師端：表格在區塊內捲動、整頁無水平捲動、長答案換行（quickstart Q8）
- [X] T040 [US4] 執行 `npm --prefix frontend test`（T036 通過、001 測試全過），並依 quickstart Q4 的老師流程在 360×740 下走一次（含首頁建立活動、展開作答狀況、匯出、下載 CSV）（SC-003、FR-021）

**Checkpoint**: 老師端完整；`feat/ui-teacher-console` 可開 PR。

---

## Phase 7: US5 — 學生結束後查看結果（P2），子功能 U4

**Goal**: 結束後的結果清楚，自己組別的資訊明顯區隔；進行中不出現任何他組資訊（US5 情境 1、2）

**Independent Test**: quickstart Q4 的學生結果步驟；`student-results` 測試全過

### Tests（先寫、確認失敗）

- [X] T041 [P] [US5] 在 `frontend/tests/student-results.test.tsx` 新增：「每題搶答成功」清單中勝者為本組的列有 `data-own="true"`、其他列沒有；有勝者的列 `data-result="winner"`、無人作答 `data-result="none"`；並在 `frontend/tests/a11y.test.tsx` 加入學生端 `ENDED` 案例

### Implementation

- [X] T042 [US5] 修改 `frontend/src/components/StudentResults.tsx`：
  - 外層 `<section>` 加 `card`。
  - 「每題搶答成功」的 `<li>` 加 `data-result`，勝者為本組時再加 `data-own="true"`，以主色左框線與粗體標示；文字（含「（本組）」）不變。
  - 「本組的答案與順位」清單以淡色底區塊與其他資訊區隔。
  - 「載入結果中…」改用 `FeedbackMessage kind="busy"`（不加 role），錯誤改用 `FeedbackMessage kind="error" role="alert"`。
  - 「沒有任何題目或結果。」與「本組沒有作答任何題目。」改用 `EmptyState`（data-model §6、FR-018）。
- [X] T043 [US5] 確認 `frontend/tests/student-phase.test.tsx` 的「頁面不含 seq、rank 或順位」與 `student-results.test.tsx` 既有隔離測試全數通過；若任何樣式改動導致失敗，修正樣式而非測試（FR-018）
- [X] T044 [US5] 執行 `npm --prefix frontend test`、`lint`、`build`，並依 quickstart Q4 的學生結果步驟在 360×740 下檢查

**Checkpoint**: 學生端完整；`feat/ui-student-board` 可開 PR。

---

## Phase 8: Polish 與跨功能

- [X] T045 以 web-design-guidelines 審查 `frontend/src/` 與 `frontend/src/styles/`（例如沒有替代樣式的 `outline: none`、`transition-all`、缺少 `min-width: 0`、`<select>` 未指定顏色、數字欄未用 `tabular-nums`、含文字的區塊使用 `opacity-*` 或 `filter`／`brightness-*`），把發現與修正記錄於 PR；停用中的控制項不受此限（WCAG 對比要求不適用於停用元件）
- [X] T046 Diagram First 比對（constitution I）：依 plan「元件對應表」逐列確認 `diagrams/ui-component.puml`、`ui-class.puml`、`ui-sequence-first-use.puml` 的每個元素都對應到實際程式位置；不一致時於同一 PR 更新 `.puml` 並重新產生同名 PNG
- [X] T047 [P] 搜尋 `frontend/src` 中是否有任意色碼或內建調色盤 utility（例如 `rg "\[#|bg-(red|green|blue|gray|slate)-[0-9]" frontend/src`），全部改為 `--ui-*` 主題 utility（ui-contract §3）
- [X] T048 執行 `npm --prefix backend test`、`npm --prefix frontend test`、`npm --prefix frontend run lint`、`npm --prefix frontend run build`，全部通過（SC-006）
- [ ] T049 依 `specs/002-ui-ux-design/quickstart.md` 完成手動情境 Q1–Q9（Q1 與 001 T073 共用同一份紀錄、Q2 需 3 位觀察者、Q6 兩種配色各跑一次 Lighthouse 或 axe DevTools），結果記錄於最後一個 PR 的「驗證」段落。對應：Q1→SC-001、Q2→SC-002、Q3→SC-007／FR-020、Q4→SC-003／FR-011／FR-021、Q5→SC-004、Q6→SC-005／FR-014／FR-016、Q7→SC-005／FR-013、Q8→FR-010 與 Edge Cases、Q9→SC-006
  - **部分完成**（2026-11-28）。考量截止時間，不進行外部受測者測試。
    - 未執行：Q1（SC-001）、Q2（SC-002）、Q5（SC-004），這三項成功標準**未經驗證**。
    - 通過：Q3（瀏覽器檢查，PR #74）。
    - 部分：Q4 只量測 360×740 的版面與控制項高度，未在該寬度以介面走完整流程（PR #74）；Q6 以瀏覽器內的 axe-core 掃描 26 次無違規，未用 Lighthouse 或 axe DevTools，且在 PR #75 的樣式修正前執行；Q7 鍵盤操作未實際完成成功匯入、匯出與下載 CSV；Q8 檢查長答案、長連結錯誤、50 題與模擬 200% 縮放，其中老師端 200% 只測進行中（PR #74、#75）。Q7、Q8 發現的兩個缺陷已於 PR #75 修正。
    - 部分：Q9 於套用 002 的版本重跑 001 V1–V20（PR #76）：V2、V3、V4、V10、V11、V13、V17 為真實 Google Sheets 的畫面操作，V9、V14 以瀏覽器檢查；其餘以腳本對 API／SSE 驗證，未逐一做畫面操作。
- [X] T050 [P] 於 issue #8 告知 OpenSpec 組：002 為外觀調整，不屬功能一致性範圍；唯一新增操作為 FR-020「作答狀況預設收起」（投影時不揭露他組狀態），供對方參考
- [X] T051 [P] 另開 docs PR 更新根目錄 `AGENTS.md`：Project Context 補上 `specs/002-ui-ux-design/`，技術棧加入 Tailwind CSS v4；更新 `README.md` 的技術棧說明（若有列出）

---

## Phase 9: 追加——配色切換（FR-022，U1）

**Goal**: 使用者可在畫面右上角以太陽／月亮圖示按鈕切換淺色與深色（使用者後續要求，見 spec Clarifications）

**Independent Test**: 按「深色」後整頁改為深色、重新整理仍為深色且沒有閃現；尚未切換過時依系統設定；停用網站資料時切換仍有效

分支 `feat/theme-toggle`（接在 `feat/ui-palette` 之後，兩者都改 `tokens.css`）。

### Tests（先寫、確認失敗）

- [X] T052 [P] 撰寫 `frontend/tests/theme-toggle.test.tsx`：只有一個 button「深色模式」（`aria-pressed` 表示是否為深色，圖示 `aria-hidden`）；尚未切換過時依 `prefers-color-scheme` 決定初始狀態且 `<html>` 沒有 `data-theme`；按一下 → `data-theme` 切到另一種並保存於 `localStorage` 的 `buzz-in.theme`；再按一下切回；重新掛載時依保存值還原；保存值不合法（包含舊的 `system`）或 `localStorage` 拋出例外時視為尚未選擇且不出錯；切換不發出網路請求（data-model §7、ui-contract §2.2）
- [X] T053 [P] 擴充 `frontend/tests/design-tokens.test.ts`：深色 media 區塊的選擇器為 `:root:not([data-theme='light'])`，且 `:root[data-theme='dark']` 區塊的 `--ui-*` 與深色 media 區塊**完全相同**；並以 jsdom 執行 `frontend/index.html` 的內嵌腳本，斷言保存 `dark` 時在樣式載入前即設定 `data-theme`、保存不合法值時不設定（research U-D3）

### Implementation

- [X] T054 建立 `frontend/src/theme.ts`：型別 `ThemeChoice = 'light' | 'dark'`（沒有 `system`）、`readTheme()`（try/catch；沒有保存值、不合法（包含舊的 `system`）或讀取失敗回傳 `null`，代表尚未選擇、依系統設定）、`systemTheme()`、`onSystemThemeChange(listener)`、`applyTheme(choice)`（設定 `<html>` 的 `data-theme`）、`saveTheme(choice)`（try/catch，失敗回傳 false）（data-model §7）
- [X] T055 修改 `frontend/src/styles/tokens.css`：深色 media 區塊改為 `:root:not([data-theme='light'])`，新增內容相同的 `:root[data-theme='dark']`（含 `color-scheme: dark`），並加 `:root[data-theme='light'] { color-scheme: light; }`；在 `frontend/index.html` `<head>` 最前面加內嵌腳本（只讀 `buzz-in.theme`，`light`／`dark` 才設定屬性，全部包在 try/catch）
- [X] T056 建立 `frontend/src/components/ui/ThemeToggle.tsx`：單一圓形圖示按鈕（淺色顯示太陽、深色顯示月亮，SVG 以 `currentColor` 繪製並 `aria-hidden`），`aria-label="深色模式"`＋`aria-pressed`，`title` 提示「切換為深色／淺色」；尚未切換過時跟著系統設定變化；並在 `frontend/src/App.tsx` 於各頁內容之上加一列靠右的工具列放置它（不放進各頁的 `<main>`，不改變各頁既有結構）（FR-022、FR-013）
- [X] T057 在 `frontend/tests/a11y.test.tsx` 加入含配色切換的首頁案例；執行全部前端測試、lint、build；在瀏覽器確認三種選擇、重新整理不閃現、隱私視窗中切換仍有效

**Checkpoint**: 配色切換完成；同步更新 `diagrams/ui-component.puml`、`ui-class.puml` 並重新產生 PNG（constitution I），並於 issue #8 告知 OpenSpec 組新增的配色切換（T050 已告知 FR-020，FR-022 須另行補充）。

---

## Phase 10: 追加——互動動畫與 TypeUI 準則（FR-023、FR-009，U1、U3）

**Goal**: 四種低調的互動回饋，以及診斷後確認的三項準則修正（research U-D11）

**Independent Test**: 作答狀況展開時由上而下長出、收起立即消失；Tab 移動時焦點框立即出現並收斂；切換配色時圖示淡入淡出；按下按鈕有回饋且版面不動；系統開啟「減少動態效果」時以上全部改為立即呈現；老師端目前步驟顯示「下一步」

分支 `feat/ui-motion`（接在 `feat/theme-toggle` 之後）。

### Tests（先寫、確認失敗）

- [X] T058 [P] 撰寫 `frontend/tests/motion-budget.test.ts`：讀取 `frontend/src/styles/app.css` 與 `frontend/src/**/*.tsx`，斷言所有 `ms`／`s` 時間值與 `duration-*` 都 ≤ 200ms、沒有 `transition: all` 或 `transition-all`、有 `prefers-reduced-motion: reduce` 區塊且其中關閉 `animation` 與 `transition`（ui-contract §2.5）
- [X] T059 [P] 在 `frontend/tests/teacher-flow.test.tsx` 新增：每種階段下「下一步」恰好出現一次且位於 `data-step="current"` 的區塊內，區塊標題的可存取名稱不變（FR-009、ui-contract §2.6）；在 `frontend/tests/teacher-monitor.test.tsx` 新增：切換按鈕內的箭頭圖示 `aria-hidden`、按鈕名稱仍為「顯示作答狀況」，收起後內容立即不在 DOM（FR-023 第 1 點）

### Implementation

- [X] T060 修改 `frontend/src/styles/app.css`：焦點框 bloom（只動 `outline-offset`）、按鈕 `:active` 靜態按下樣式＋`scale(0.98)`、一般 `.card` 移除陰影（陰影只留給目前步驟與 `session-info`）、展開用 keyframe 與 `.reveal` 類別、全站 `prefers-reduced-motion` 關閉動畫與轉場（FR-023、research U-D11）
- [X] T061 修改 `frontend/src/components/SubmissionMonitor.tsx`：展開時內容外層加 `.reveal`，切換按鈕加旋轉箭頭（`aria-hidden`）；收起邏輯不變
- [X] T062 修改 `frontend/src/components/ui/ThemeToggle.tsx`：太陽與月亮疊放、以 `opacity` 交替（150ms）
- [X] T063 修改 `frontend/src/pages/TeacherConsole.tsx`：`current` 區塊右上角加「下一步」標籤；`STEP_CLASS` 改為只作用於區塊本身（`[&>section]`），標籤不受框線樣式影響
- [X] T064 執行全部前端測試、lint、build；在瀏覽器以一般與「減少動態效果」兩種設定檢查四種動畫，並同步更新 `diagrams/ui-component.puml`（重新產生 PNG）

---

## Phase 11: 追加——單一色系與畫面簡化（FR-019，U1–U4）

**Goal**: 配色只用中性灰＋靛藍，兩種配色風格一致，畫面簡潔（使用者後續要求；research U-D5）

分支 `feat/ui-polish`（接在 `feat/ui-motion` 之後）。

- [X] T065 [P] 新增 `frontend/tests/tailwind-classes.test.ts`：Tailwind `data-[…=值]` 的值不得含未跳脫的底線，且 `app.css` 為三種階段都定義 `.phase-badge` 顏色（回歸：「進行中」「尚未開始」原本沒有顏色）
- [X] T066 改寫 `frontend/src/styles/tokens.css` 為單一色系並移除 `primary-2`；`app.css` 移除漸層與背景光暈、停用按鈕改實線淡底、新增 `.phase-badge` 與 `.chip-list`；`design-tokens.test.ts` 移除 `primary-2` 對比
- [X] T067 `PhaseBadge` 改用 `.phase-badge`；`QuestionImport`、`QuestionList`、`SubmissionMonitor` 的標籤改用 `.chip-list`；監看表格的題號、組別、名次不換行；勝者列改主色淡底；學生端活動資訊改為與老師端相同的版面
- [X] T069 `frontend/src/pages/StudentBoard.tsx`：題號清單只在「尚未開始」時顯示於畫面，之後外層加 `sr-only`（仍在 DOM）；「本組已送出 X / Y 題」移到搶答表單之前；`frontend/tests/student-phase.test.tsx` 新增對應測試（research U-D12）
- [X] T068 以無頭 Chrome 或瀏覽器重新截圖檢查淺色、深色與 390px 寬度，並更新 `diagrams/ui-class.puml`（若圖上的狀態說明需配合調整）

---

## Phase 12: 追加——依階段顯示、圖表化結果與首頁分頁（FR-007～FR-009，U2–U4）

**Goal**: 依使用者逐項回饋簡化畫面（research U-D13）

- [X] T070 `frontend/src/pages/current-step.ts` 改為 `visibleSteps(phase)`；`TeacherConsole.tsx` 只顯示該階段的區塊，移除「下一步」與步驟強弱樣式；階段標示與學生端同大小；測試 `current-step.test.ts`、`teacher-flow.test.tsx` 改寫；001 的 3 處斷言改為「不顯示」（spec SC-006）
- [X] T071 `SubmissionMonitor.tsx`：作答組數直條圖、各組搶答成功題數橫條圖、可點選看答案的結果格子；結束後結果在作答明細之前；表格捲動區與下一區塊的間距；`teacher-monitor.test.tsx` 新增點選測試
- [X] T072 學生端：結束後不顯示作答表單（001 的 2 處斷言改為「沒有作答表單」）、「本組的答案與順位」獨立且表格式排列、「每題搶答成功」點選看答案、「搶答已結束」只留給螢幕閱讀器；提醒訊息底色加深（淺色下與頁面底色區分）
- [X] T073 首頁：`components/ui/Tabs.tsx`（WAI-ARIA tabs）＋「我是學生／我是老師」與「建立新活動／重新登入」；`home-layout.test.tsx` 改寫並新增分頁、方向鍵、保留輸入的測試
- [X] T075 搶答結果改為下拉選單選題查看（老師端與學生端）；老師端拆成搶答結果、作答狀況、作答明細三個區塊；學生端「本組」只以顏色區分、移除「每題搶答成功」小標；頁面標題只留給螢幕閱讀器；老師端階段間距；`teacher-monitor.test.tsx` 改寫選題測試
- [X] T074 重新截圖檢查（淺色、深色、390px）並更新 `diagrams/ui-component.puml`（首頁分頁、老師端依階段顯示），重新產生 PNG
- [X] T076 浮動訊息與提示（FR-024～FR-026）：`components/ui/Toast.tsx`（匯入／匯出的進行中與完成訊息，× 關閉、完成 5 秒自動消失）；「請先匯入題目才能開啟搶答。」只留給螢幕閱讀器；「重新送出」提示改為 hover／焦點浮現；`components/chart-axis.ts` 依寬度決定軸標籤間隔；匯入欄位與按鈕對齊（`.inline-form`）；新增 `toast.test.tsx`、`chart-axis.test.ts`；更新 `diagrams/ui-class.puml`
- [X] T077 訊息與答案（FR-003、FR-024、FR-027）：所有錯誤改為浮動訊息（不自動消失、`useDismissible`）；`FeedbackMessage` 改為一行小字；`components/ui/AnswerBlanks.tsx` 統一老師端與學生端答案（題組每個小題一行、前面標「(n)」）；建立活動的「老師密碼」改名「活動密碼」；老師端結束後搶答結果表格顯示答案欄；新增 `answer-blanks.test.tsx` 與 `teacher-monitor.test.tsx` 答案欄測試
- [X] T078 PR #70 審查與返回鍵：進行中展開後搶答結果表格顯示答案欄（001 FR-019）；改名的標籤列入 FR-017 例外與 `ui-contract.md` §1.2（AGENTS.md 同步）；直條圖 roving tabindex＋焦點提示（SC-005）；老師端、學生端「返回首頁」（FR-028，`back-button.test.tsx`）
- [X] T079 用語與數字：畫面上「名次／順位」統一為「排名」，學生端排名只顯示數字；需要對齊的數字改用 Inter 等寬數字（`--ui-font-num`）；題組小題號固定寬度
- [X] T080 自我審查（PR #70）：結束後最後一刻送出的拒絕仍顯示錯誤（`BuzzInForm` 保持掛載，`buzz-in-late-error.test.tsx`）；觸控裝置固定顯示送出按鈕的提示（`@media (hover: none)`）；浮動訊息共用右下角容器、可同時多則（portal `#toast-stack`）；學生端本組加「（本組）」文字；`index.html` theme-color 與 canvas 一致並加測試；改名列入 FR-017 例外 b；plan、quickstart、data-model、ui-contract 移除 `data-step`／`currentStep`／`home-grid`／`.win-bars` 的過時描述；`ui-component.puml` 依實際區塊順序更新

---

## 相依與執行順序

### Phase 相依

- **Phase 1 → Phase 2**：同一分支 `feat/ui-foundation`，依序完成。
- **Phase 2 → Phase 3、4（活動資訊）、5、6、7**：所有樣式任務都依賴 token、`app.css` 與 `components/ui/*`。
- **FR-020（T023–T026）**：不依賴 Phase 1、2，可最先開始並最先合併。
- **Phase 8**：所有 story 完成後。

### Story 相依

- US1（T015–T022）：依賴 Phase 2。T019（首頁）與老師端任務分屬不同分支，可平行。
- US2：T023–T026 無依賴；T027–T029 依賴 Phase 2 與 T018（同一檔案 `TeacherConsole.tsx`）。
- US3（T030–T035）：依賴 Phase 2，與 US1、US2 平行。
- US4（T036–T040）：依賴 T025（同一檔案 `SubmissionMonitor.tsx`，須在 `feat/monitor-collapse` 合併後進行）。
- US5（T041–T044）：依賴 Phase 2；與 US3 同分支，接在 US3 之後。

### 同一檔案的衝突注意

| 檔案 | 任務 | 處理方式 |
| --- | --- | --- |
| `frontend/src/components/SubmissionMonitor.tsx` | T025（收起）、T037（樣式） | T037 在 `feat/monitor-collapse` 合併後，從最新 main 開分支 |
| `frontend/tests/teacher-monitor.test.tsx` | T023、T024、T036 | 同上 |
| `frontend/src/pages/TeacherConsole.tsx` | T018、T027 | 同一分支 `feat/ui-teacher-console`，依序進行 |
| `frontend/tests/a11y.test.tsx` | T005、T016、T028、T031、T036、T041 | 各分支只新增自己的 `describe`，合併時保留兩邊 |
| `frontend/src/pages/StudentBoard.tsx` | T034 | — |

### 平行機會

- Phase 2：T004、T005、T006 三個測試可平行；T009–T012 四個元件可平行。
- `feat/monitor-collapse` 與 `feat/ui-foundation` 可由兩人同時進行。
- Phase 2 合併後，`feat/ui-home`、`feat/ui-teacher-console`、`feat/ui-student-board` 可由不同人同時進行。

### 平行範例：Phase 2

```text
同時進行：
  T004 frontend/tests/design-tokens.test.ts
  T005 frontend/tests/helpers/axe.ts + frontend/tests/a11y.test.tsx
  T006 frontend/tests/ui-status.test.tsx
接著同時進行：
  T009 PhaseBadge.tsx ／ T010 FeedbackMessage.tsx ／ T011 ReceivedBadge.tsx ／ T012 EmptyState.tsx
```

## 實作策略

### 最先交付

1. `feat/monitor-collapse`（T023–T026）：修正投影洩漏他組狀態（PR #53 審查的 P0），不依賴樣式。
2. `feat/ui-foundation`（T001–T014）：合併後全站已有一致的基礎外觀與深色模式。
3. US1（MVP）：首頁與老師端主流程引導，支撐 SC-001。

### 漸進交付

US2 活動資訊 → US3 學生端 → US4 監看與結果 → US5 學生結果；每個 PR 合併後畫面都可正常使用，001 測試都須全過。

### 時程提示（截止 2026-11-30 00:00，今天 11-24）

- 11-24～11-25：`feat/monitor-collapse`、`feat/ui-foundation`。
- 11-26～11-27：`feat/ui-home`、`feat/ui-teacher-console`、`feat/ui-student-board`。
- 11-28：Phase 8 與手動驗證（與 001 T072、T072 一起進行），之後錄製 Demo（001 T078）。

## 備註

- 本功能不改 `backend/`，若任何任務需要改後端或 API，即超出範圍，須先更新 spec。
- 測試若因樣式調整而失敗，優先修正樣式；只有 T024 允許修改 001 測試（加一步展開、不改斷言）。
- 每完成一個任務即把 `- [ ]` 改為 `- [X]`。
