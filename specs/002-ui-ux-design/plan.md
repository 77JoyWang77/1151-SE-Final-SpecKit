# Implementation Plan: 介面與使用體驗設計

**Branch**: `002-ui-ux-design`（功能代號；實際分支見「分工與 PR 切分」） | **Date**: 2026-11-24 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-ui-ux-design/spec.md`

## Summary

為已完成的 001 課堂搶答系統加上一致、清楚、可及的介面：首頁分出老師區與學生區；老師端依流程排序並標出目前該做的步驟，
活動代碼與階段以投影可讀的大字顯示，搶答進行中作答狀況預設收起（投影不洩漏他組狀態）；學生端在 360px 手機寬度完整可用，
「已收到」一眼可辨。所有畫面依系統設定自動切換淺色／深色，兩種配色都符合對比要求。

技術做法（詳見 [research.md](research.md)）：Tailwind CSS v4＋設計 token（U-D1），在既有元素上加 utility className、以 data 屬性表示狀態（U-D2），
`prefers-color-scheme` 自動切換（U-D3），打包進前端的英文字型與思源黑體、由本機伺服器提供（U-D4）。`ui-class` 圖的四種狀態標示各為一個小型展示元件（U-D10）。
唯一的行為新增是作答狀況的本機顯示切換（U-D7）。對比以 token 單元測試、結構性無障礙以 `axe-core` 自動檢查（U-D9）。
不改任何 API、資料、文字或可存取名稱。

## Technical Context

**Language/Version**: TypeScript 5.x（沿用 001），CSS（原生，含自訂屬性與 media query）

**Primary Dependencies**: React 19、Vite（沿用 001）；新增 devDependency `tailwindcss`、`@tailwindcss/vite`（4.3.x，建置期，U-D1）、`@fontsource-variable/dm-sans`、`space-grotesk`、`noto-sans-tc`、`inter`（字型檔打包進前端，U-D4；Inter 供等寬數字，見 research「等寬數字」）與 `axe-core`（僅測試用，U-D9）。不新增執行期依賴

**Storage**: N/A（不新增或改變資料；作答狀況的顯示切換只存在於元件記憶體，見 [data-model.md](data-model.md) §3）

**Testing**: Vitest＋Testing Library（jsdom，沿用 001）；新增對比 token 測試、axe 結構檢查、`visibleSteps` 與作答狀況收起的測試

**Target Platform**: Chrome、Edge、Firefox、Safari 最新兩版；360px 手機到 1920×1080 投影；淺色與深色系統設定

**Project Type**: web-application（只改 `frontend/`；`backend/` 不變）

**Performance Goals**: 不向外部服務發出請求；不從外部字型服務或圖片來源載入資源（打包的字型檔由本機伺服器提供，離線可用）；狀態變化不依賴動畫（Edge Cases）

**Constraints**: 不改 001 的行為、API、資料、文字與可存取名稱（FR-017）；學生端不多顯示任何資料（FR-018）；不引入元件庫，Tailwind 僅作建置期樣式工具（constitution VII）；對比 4.5:1／3:1（FR-014）；可點按元件約 44×44px（FR-011、FR-021）

**Scale/Scope**: 3 個畫面、約 10 個既有元件＋4 個新增展示元件、2 個樣式檔；資料量以 50 題、100 組驗證版面

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原則 | 檢查 | 設計前 | 設計後 |
| --- | --- | --- | --- |
| I. Diagram First | `ui-component`、`ui-class`、`ui-sequence-first-use` 已在 `diagrams/` 並轉 PNG；plan 以圖為藍圖；001 架構圖不受影響 | 通過 | 通過：見「元件對應表」；implement 後由 tasks 的比對任務逐項確認 |
| II. GitHub 協作 | 功能分支＋PR、審查依 v1.1.0、小 PR | 通過 | 通過：U1–U4 與 FR-020 各自成 PR，見「分工與 PR 切分」 |
| III. 子功能拆分 | U1–U4 各有 user story 與驗收條件 | 通過 | 通過：見「子功能對應」 |
| IV. 動態匯入匯出 | 不涉及；匯入匯出邏輯與後端不變 | 不適用 | 不適用：只改畫面樣式，`backend/` 無變更 |
| V. 公平且安全的搶答語意 | 學生端不多顯示資料；老師端投影不揭露他組狀態 | 通過 | 通過：FR-018 由既有伺服器端隔離保證，畫面只呈現既有資料；FR-020 收起時內容不在 DOM（U-D7），SC-007 有自動化測試 |
| VI. 機敏資料 | 不新增設定或憑證 | 通過 | 通過：無新設定檔；不載入外部資源 |
| VII. 本機優先、簡單 | 不引入元件庫或外部字型服務；新增依賴須說明理由 | 通過 | 通過：Tailwind 為建置期 devDependency、不是元件庫，產物只含用到的 class，執行期零依賴且離線可用（U-D1）；字型以 `@fontsource-variable` devDependency 打包、由本機伺服器提供，不依賴外部字型服務（U-D4）；`axe-core` 僅測試用（U-D9） |
| VIII. 已驗證的 AI 輔助開發 | Spec Kit 流程；自動化測試＋人工驗證 | 通過 | 通過：U-D9；[quickstart.md](quickstart.md) Q1–Q9 |

**結論**：無違規，Complexity Tracking 不需填寫。

## 元件對應表（Diagram First）

下表把 002 的三張畫面圖對應到程式位置。程式與圖表不一致時，須於同一個 PR 更新圖表並重新產生 PNG。

### `diagrams/ui-component.puml`

| 圖表元素 | 程式位置 | 子功能 |
| --- | --- | --- |
| 首頁 → 我是學生／我是老師（建立新活動、重新登入） | `frontend/src/pages/Home.tsx`（`components/ui/Tabs.tsx` 的身分分頁與老師分頁） | U2 |
| 首頁 → 學生區（加入活動） | `frontend/src/pages/Home.tsx`（學生 `<section>`） | U2 |
| 老師端 → 活動資訊（大字代碼＋階段） | `frontend/src/pages/TeacherConsole.tsx` 的 `session-info` 區、`PhaseBadge` | U3 |
| 老師端 → 匯入題目與題號清單 | `frontend/src/components/QuestionImport.tsx` | U3 |
| 老師端 → 開始／結束搶答 | `frontend/src/components/PhaseControl.tsx` | U3 |
| 老師端 → 作答狀況（進行中預設收起） | `frontend/src/components/SubmissionMonitor.tsx`（`revealed` 切換，U-D7） | U3 |
| 老師端 → 各組成績（已結束） | `SubmissionMonitor.tsx` 的 `WinsByGroup`、`components/chart-axis.ts` | U3 |
| 老師端 → 結果與匯出 | `SubmissionMonitor.tsx` 的搶答結果區、`frontend/src/components/ResultsExport.tsx` | U3 |
| 老師端依階段顯示的區塊 | `TeacherConsole.tsx`＋`frontend/src/pages/current-step.ts`（`visibleSteps`） | U3 |
| 學生端 → 組別與階段 | `frontend/src/pages/StudentBoard.tsx` 的 `session-info` 區、`PhaseBadge` | U4 |
| 學生端 → 作答表單 | `frontend/src/components/BuzzInForm.tsx` | U4 |
| 學生端 → 已收到／尚未送出 | `BuzzInForm.tsx` 內的 `ReceivedBadge` | U4 |
| 學生端 → 結果 | `frontend/src/components/StudentResults.tsx` | U4 |
| 共用 → 階段標示 | `frontend/src/components/ui/PhaseBadge.tsx` | U1 |
| 共用 → 浮動訊息（錯誤、匯入／匯出進行中與完成） | `frontend/src/components/ui/Toast.tsx` | U1、U3 |
| 共用 → 一行小字（狀態說明、載入中） | `frontend/src/components/ui/FeedbackMessage.tsx` | U1 |
| 共用 → 答案呈現 | `frontend/src/components/ui/AnswerBlanks.tsx` | U3、U4 |
| 共用 → 返回首頁（老師端、學生端） | `frontend/src/App.tsx` 的 `back-button` | U1 |
| 共用 → 載入中與空狀態 | `frontend/src/components/ui/EmptyState.tsx`、`SessionStatus.tsx`（載入中） | U1 |
| 共用 → 按鈕、輸入欄、下拉選單、表格、區塊 | `frontend/src/styles/app.css`（`@layer base`／`@layer components`） | U1 |
| 共用 → 字體、字級、色彩、間距 | `frontend/src/styles/tokens.css`（`--ui-*`）→ `app.css` 的 `@theme inline` | U1 |
| 共用 → 互動動畫（FR-023） | `frontend/src/styles/app.css`（焦點框、按下、減少動態效果）、`SubmissionMonitor.tsx`（展開）、`ThemeToggle.tsx`（圖示淡入淡出） | U1、U3 |
| 共用 → 配色切換（淺色／深色圖示按鈕） | `frontend/src/components/ui/ThemeToggle.tsx`、`frontend/src/theme.ts`、`frontend/index.html` 內嵌腳本、`App.tsx` | U1 |

### `diagrams/ui-class.puml`

| 圖表元素 | 程式位置 |
| --- | --- |
| `StatusIndicator`（呈現規則：文字必有、顏色輔助、對比、螢幕閱讀器） | `app.css` 的 `@layer components` 共用標籤樣式；對比由 `tests/design-tokens.test.ts` 檢查 |
| `Phase` 列舉 | 001 既有型別 `frontend/src/api/types.ts` 的 `Phase`（不變） |
| `PhaseBadge` | `components/ui/PhaseBadge.tsx`（`data-phase`、`aria-live`） |
| `FeedbackKind`／`FeedbackMessage` | `components/ui/FeedbackMessage.tsx`（`data-kind`；error→`alert`，其餘→`status`） |
| `ReceivedState`／`ReceivedBadge` | `components/ui/ReceivedBadge.tsx`（`data-received`） |
| `EmptyState` | `components/ui/EmptyState.tsx` |
| `Toast` | `components/ui/Toast.tsx`（`data-kind`；錯誤→`alert`，完成→`status`；`useDismissible`） |
| `ThemeChoice`／`ThemeToggle` | `frontend/src/theme.ts`（偏好讀寫與套用）、`components/ui/ThemeToggle.tsx` |
| `ResultKind`／`ResultRow` | `SubmissionMonitor.tsx` 與 `StudentResults.tsx` 結果清單 `<li>` 的 `data-result`（`winner`／`none`）與學生端的 `data-own` |

### `diagrams/ui-sequence-first-use.puml`

| 圖表步驟 | 程式位置 |
| --- | --- |
| 首頁以身分分頁區分老師與學生 | `Home.tsx`（`components/ui/Tabs.tsx`） |
| 浮動錯誤訊息 | `components/ui/Toast.tsx`（`kind="error"`、`role="alert"`） |
| 尚未匯入：只顯示活動資訊與匯入區塊；「開啟搶答」停用 | `visibleSteps('NOT_STARTED')`；停用原因只給螢幕閱讀器（`PhaseControl`） |
| 浮動訊息「匯入中…」、成功顯示題數與題號清單 | `QuestionImport.tsx` 的既有狀態＋`Toast kind="busy"／"success"` |
| 匯入後「開啟搶答」可按 | `PhaseControl`（活動資訊卡片內，`variant="inline"`） |
| 階段標示文字與顏色同時改變 | `PhaseBadge`（`data-phase`） |
| 作答狀況預設收起 | `SubmissionMonitor` 的 `revealed`（U-D7） |

## Project Structure

### Documentation (this feature)

```text
specs/002-ui-ux-design/
├── spec.md              # /speckit-specify、/speckit-clarify 產出
├── plan.md              # 本文件
├── research.md          # Phase 0：U-D1～U-D10
├── data-model.md        # Phase 1：只有推導出的呈現狀態，無新資料
├── quickstart.md        # Phase 1：自動化與手動驗證（Q1～Q9）
├── contracts/
│   └── ui-contract.md   # Phase 1：不可變的標記、新增屬性、token 與對比契約
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks 產出（本命令不建立）

diagrams/
├── ui-component.puml / .png
├── ui-class.puml / .png
└── ui-sequence-first-use.puml / .png
```

### Source Code (repository root)

```text
frontend/
├── index.html                    # 加 color-scheme 與兩個 theme-color meta（U-D3）
├── vite.config.ts                # 加入 @tailwindcss/vite 外掛（U-D1）
├── package.json                  # devDependencies：tailwindcss、@tailwindcss/vite、axe-core
├── src/
│   ├── main.tsx                  # 匯入 styles/app.css
│   ├── styles/
│   │   ├── tokens.css            # --ui-* 原始值；深色覆寫（U-D1、U-D3、U-D5）
│   │   └── app.css               # @import "tailwindcss"、@theme inline、@layer base／components（U-D1、U-D8）
│   ├── components/
│   │   ├── ui/
│   │   │   ├── PhaseBadge.tsx
│   │   │   ├── FeedbackMessage.tsx
│   │   │   ├── ReceivedBadge.tsx
│   │   │   └── EmptyState.tsx
│   │   └── （既有元件：只加屬性、className 與改用 ui/ 元件，文字不變）
│   └── pages/
│       ├── current-step.ts       # 純函式 visibleSteps(phase)（FR-009）
│       └── （Home、TeacherConsole、StudentBoard：版面與區塊順序）
└── tests/
    ├── design-tokens.test.ts     # 兩種配色的對比（U-D9）
    ├── helpers/axe.ts            # axe 檢查工具（U-D9）
    ├── a11y.test.tsx             # axe 結構檢查（U-D9）
    ├── ui-status.test.tsx        # 四個狀態元件（U-D10）
    ├── teacher-flow.test.tsx     # 老師端依階段顯示的區塊（FR-009）
    ├── current-step.test.ts
    └── teacher-monitor.test.tsx  # 新增收起／展開案例；既有進行中案例加一步展開

backend/                          # 不變
```

**Structure Decision**: 沿用 001 的 web-application 結構，只修改 `frontend/`。token 與 Tailwind 設定集中在 `frontend/src/styles/`，版面與狀態樣式以 utility 寫在元件上；
狀態標示的展示元件集中在 `frontend/src/components/ui/`，與 `ui-class` 圖一一對應。

## 子功能對應

| 子功能 | User Story | 主要需求 | 主要檔案 | 驗證 |
| --- | --- | --- | --- | --- |
| U1 共用視覺基礎與狀態標示 | US1–US5 的前提 | FR-001～FR-006、FR-013～FR-016、FR-019 | Tailwind 設定、`styles/*`、`components/ui/*`、`index.html` | design-tokens、a11y 測試；Q6、Q7 |
| U2 首頁 | US1 | FR-007、FR-021 | `pages/Home.tsx` | a11y 測試；Q1、Q4 |
| U3 老師端 | US1、US2、US4 | FR-008～FR-010、FR-020、FR-021 | `pages/TeacherConsole.tsx`、`current-step.ts`、`SubmissionMonitor.tsx`、`QuestionImport.tsx`、`PhaseControl.tsx`、`ResultsExport.tsx` | current-step、teacher-monitor 測試；Q1–Q3、Q8 |
| U4 學生端 | US3、US5 | FR-011、FR-012、FR-018 | `pages/StudentBoard.tsx`、`BuzzInForm.tsx`、`StudentResults.tsx` | a11y 測試；Q4、Q5 |

## 分工與 PR 切分

依 constitution II、III，每個 PR 只含一個子功能；U1 是其他子功能的前提，須先合併。

| 順序 | 分支 | 內容 | 依賴 |
| --- | --- | --- | --- |
| 1 | `feat/ui-foundation` | U1：安裝 Tailwind 與 `axe-core`、`vite.config.ts`、`styles/*`、`components/ui/*`、`index.html`、`design-tokens` 與 `a11y` 測試 | — |
| 2 | `feat/monitor-collapse` | FR-020：`SubmissionMonitor` 收起／展開、`teacher-monitor` 測試、001 quickstart V9 註記 | 可與 1 平行（不依賴樣式） |
| 3 | `feat/ui-home` | U2：首頁版面 | 1 |
| 3 | `feat/ui-teacher-console` | U3：依階段顯示的區塊（`visibleSteps`）、`session-info`、各區樣式 | 1、2 |
| 3 | `feat/ui-student-board` | U4：學生端版面、`ReceivedBadge` | 1 |
| 4 | — | 人工驗證 Q1–Q9、Diagram First 比對、web-design-guidelines 審查 | 全部 |

FR-020 優先：它修正投影時洩漏他組狀態的問題（PR #53 審查的 P0），即使樣式尚未完成也應先合併。

## 風險與待辦

- **001 測試的調整**：`teacher-monitor.test.tsx` 進行中的案例須加一步「顯示作答狀況」（U-D7）；其餘 001 測試不應需要任何修改，若需要即表示違反 FR-017。
- **投影實測**：SC-002 的字高依經驗值估算，須以 Q2 實測；不足時只調整 `--text-display`。
- **深色投影**：老師電腦為深色設定時投影可能偏暗（Edge Cases）；Q2 須在兩種配色下各測一次。
- **OpenSpec 知會**：FR-020 是畫面上的新操作，雖不屬功能一致性範圍，仍須於 issue #8 告知 OpenSpec 組。
- **AGENTS.md**：目前寫「只有 001」，且技術棧未列 Tailwind，須另開 docs PR 補上 002。
- **Preflight**：Tailwind 會清除瀏覽器預設樣式，未加樣式的元素（例如清單符號、標題字級）會變平；U1 須在 `@layer base` 先補齊，避免後續子功能合併前畫面退化。

## Complexity Tracking

> 無違規，不需填寫。
