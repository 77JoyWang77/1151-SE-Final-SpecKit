# UI Contract: 介面與使用體驗設計（002）

本功能不新增或改變任何 HTTP API 與 SSE 事件；001 `contracts/` 全部不變。
本文件定義的是**畫面層級的契約**：001 測試與使用者賴以操作的標記（必須維持不變），
以及本功能新增、讓樣式與測試共同依賴的屬性與 token。違反第 1 節即違反 FR-017。

## 1. 必須維持不變的標記（FR-017、SC-006）

### 1.1 `data-testid`

| testid | 位置 | `textContent` 規則 |
| --- | --- | --- |
| `session-code` | 老師端、學生端活動資訊 | 只有 6 碼活動代碼 |
| `phase` | 老師端、學生端活動資訊 | 只有「尚未開始／進行中／已結束」；色點以 `::before` 繪製，不得加入文字 |
| `question-count` | 老師端活動資訊 | 只有題數數字 |
| `group-number` | 學生端活動資訊 | 「第 N 組」 |
| `received-status` | 學生端作答區 | 只在該題已被接受時存在，文字為「已收到」；尚未送出時**不得**存在（001 測試以 `queryByTestId` 斷言為 null） |
| `own-status` | 學生端（進行中） | 「本組已送出 X / Y 題」 |

### 1.2 可存取名稱（role＋name）

| 角色 | 名稱 |
| --- | --- |
| button | 建立活動、老師重新登入、加入活動、匯入、開啟搶答、結束搶答、送出／重新送出、匯出至 Guided Notes、下載 CSV、重試 |
| list | 題號清單、各題作答組數、搶答結果、每題搶答成功、本組各題答案與順位 |
| table | 提交狀況 |
| heading | 各 `<h1>`–`<h3>` 現有文字（例如「老師端」「匯入題目」「階段控制」「作答狀況」「匯出結果」「搶答」「搶答結果」） |
| alert／status | 各既有訊息的角色與文字維持原樣；原本沒有 role 的提示文字不得新增 role |

表單控制項的 `<label>` 文字（例如「題號」「排序」「組別」「活動代碼」「第 N 格」等）不變。

依使用者要求改名（spec FR-017 例外 a、b）的名稱，以改名後為準且同樣不得再變動：

- 標籤（SC-006 例外 4）：建立活動的「組別數量」（原「組數」）與「活動密碼」（原「老師密碼」）；老師重新登入的「活動密碼」，可存取名稱為「重新登入活動密碼」（原「重新登入密碼」）。
- 標題與欄名：老師端 heading「各組成績」（結束後的成績區塊，原標題「搶答結果」）與「搶答結果」（篩選與表格的區塊）；表格 `提交狀況` 的欄名「排名」（原「名次」）；學生端 heading「本組的答案與排名」（原「本組的答案與順位」）；「每題搶答成功」小標移除，list「每題搶答成功」名稱不變。

## 2. 本功能新增的標記

### 2.1 狀態屬性（CSS 與測試共同依賴）

既有的 `role`、`aria-*` 與可存取名稱不得修改或刪除；本功能只**新增**下列屬性。可新增的 ARIA 屬性限於
`aria-live`（`PhaseBadge`，FR-015）、FR-020 切換按鈕的 `aria-expanded`、`aria-controls`，以及 FR-022 配色按鈕的 `aria-pressed`。

| 屬性 | 所在元素 | 值 | 對應 |
| --- | --- | --- | --- |
| `data-phase` | 階段標示（`PhaseBadge`） | `NOT_STARTED`／`IN_PROGRESS`／`ENDED` | FR-002 |
| `aria-live` | 階段標示（`PhaseBadge`） | `polite`（階段改變時播報；不加 role，`textContent` 不變） | FR-015 |
| `data-kind` | 訊息（`FeedbackMessage`） | `success`／`error`／`notice`／`busy` | FR-003 |
| `data-received` | 學生端作答狀態（`ReceivedBadge`） | `true`（即 `received-status` 元素）／`false`（另一個不帶 testid 的元素，文字「尚未送出」） | FR-012 |
| `data-result` | 老師端與學生端「搶答結果」清單的每一列 | `winner`／`none`（無人作答） | US4 情境 3 |
| `data-own` | 學生端「每題搶答成功」中勝者為本組的列 | `true` | US5 情境 1 |
| `data-theme` | `<html>` | `light`／`dark`；尚未切換過時**不存在**（依系統設定） | FR-022；`tokens.css` 依此覆寫配色 |

### 2.2 新增的可見文字與控制項（FR-020、FR-022）

| 元素 | 角色與名稱 | 出現條件 |
| --- | --- | --- |
| 切換按鈕 | button「顯示作答狀況」（`aria-expanded="false"`）／「隱藏作答狀況」（`aria-expanded="true"`），`aria-controls` 指向內容區 | 僅 `IN_PROGRESS` |
| 作答狀態文字 | 「尚未送出」（`data-received="false"`，不帶 testid、不帶 role） | 學生端進行中、目前選取的題目尚未送出 |
| 配色切換 | 一個 button「深色模式」（`aria-label`），`aria-pressed="true"` 表示目前為深色；內容只有太陽或月亮圖示（`aria-hidden`），`title` 為「切換為深色」或「切換為淺色」 | 所有畫面右上角（`App` 層級，各頁共用） |

收起時，作答組數清單、題號篩選、排序與「提交狀況」表格**不存在於 DOM**。

### 2.3 className

樣式以 Tailwind utility 撰寫，utility 組合本身**不是**契約（可隨設計調整，測試不得依賴）。
下列語意 className 定義於 `app.css` 的 `@layer components`，作為穩定的版面掛點：

| className | 用途 |
| --- | --- |
| `card` | 區塊外框（首頁三區、老師端各步驟、學生端各區） |
| `table-scroll` | 表格外層，表格過寬時在區塊內水平捲動（FR-010） |
| `session-info` | 活動資訊區（大字代碼＋階段；寬螢幕時 sticky） |
| `tab-panels`／`tab-panel` | 首頁身分與老師登入方式的分頁面板（FR-007）；未選取的面板 `inert` 並隱藏，疊在同一格以固定卡片大小 |
| `btn-primary` | 每個區塊的主要按鈕（FR-004）；其餘按鈕為次要樣式 |
| `phase-badge` | 階段標示；顏色依 `data-phase` 由 `app.css` 決定（不用 Tailwind 的 `data-[…]`，見 research U-D5） |
| `chip-list` | 題號清單、各題作答組數等大量小標籤的網格 |
| `sr-only`（學生端題號清單外層，`data-question-list`） | 進行中與已結束時只在畫面上隱藏題號清單，清單仍在 DOM（research U-D12） |

### 2.4 對比不得被樣式削弱

含文字的元素與其祖先**不得**使用 `opacity`（`opacity-*`）、`filter`（例如 `brightness-*`、`grayscale`）或混合模式降低強度；
需要區分強弱時，改用外框、陰影與 token 底色。原因：token 對比測試（T004）只檢查原始色值，無法檢查透明度合成後的實際對比。
停用中的控制項（`:disabled`）不在此限。

### 2.5 動畫（FR-023）

- 只允許 FR-023 列出的五種動畫（第五種為浮動訊息滑入 `@keyframes toast-in`，只動 `transform`）；每個 `transition`／`animation` 的時間 MUST ≤ 200ms，不得使用 `transition: all`。
- `@media (prefers-reduced-motion: reduce)` MUST 關閉全部 `animation` 與 `transition`。
- 資料內容（數字、名次、清單項目）的變化不得加動畫；收起作答狀況不得以動畫延後移除內容。
- 動畫只是呈現：測試與 001 的行為不依賴任何動畫完成。

### 2.6 新增的版面與控制項（U-D13）

| 元素 | 角色與名稱 | 說明 |
| --- | --- | --- |
| 首頁身分切換 | tablist「身分」：tab「我是學生」「我是老師」 | 未選取的 tabpanel 設 `inert` 並隱藏 |
| 老師登入方式 | tablist「老師」：tab「建立新活動」「重新登入」 | 同上 |
| 作答組數圖 | list「各題作答組數」（每項文字「第 N 題：M 組」只留給螢幕閱讀器） | `.answer-chart`，高度由 `--bar` 決定 |
| 各組搶答成功題數 | list「各組搶答成功題數」 | `.answer-chart`（與各題作答組數同一種直條圖） |
| 搶答結果選題 | label「選擇題目查看結果」的下拉選單；`.result-detail`（`aria-live="polite"`）顯示所選題目的組別與完整答案（學生端本組另加「（本組）」） | list「搶答結果」／「每題搶答成功」保留原文字，只留給螢幕閱讀器（`sr-only`） |
| 老師端區塊 | 活動資訊卡片內含「階段控制」（開啟／結束按鈕，標題只留給螢幕閱讀器）；section「各組成績」（已結束：各組搶答成功題數圖）、「作答狀況」（各題作答組數圖；已結束時下方為選題查看結果）、「搶答結果」（篩選、排序、表格：題號、組別、答案、排名；答案欄展開後即顯示，FR-027） | 「顯示作答狀況」的 `aria-controls` 指向作答狀況與搶答結果兩個區塊 |
| 本組答案表 | list「本組各題答案與順位」＋`aria-hidden` 的欄名列 | `.own-table` |
| 浮動訊息（FR-024） | `.toast[data-kind=success\|busy\|error]`；文字在 `<p data-kind>`（完成訊息 `role="status"`、錯誤 `role="alert"`）；button「關閉訊息」 | `components/ui/Toast.tsx`；完成訊息 5 秒後自動關閉；錯誤不自動關閉（`useDismissible`：關閉後下一次失敗仍會出現） |
| 答案（FR-027） | 原文字放在 `sr-only`；畫面上的 `.answer-blanks`（`aria-hidden`）每格一個 `.answer-blank[data-answer]`，題組加 `data-multi`，每格一行並以 CSS counter 標「(n)」小題號 | `components/ui/AnswerBlanks.tsx`；老師端結束後表格答案欄、選題查看、學生端本組答案表共用 |
| 送出按鈕提示（FR-025） | `role="tooltip"` 內的 `#resubmit-hint`、`#stale-hint`，由「送出／重新送出」按鈕的 `aria-describedby` 引用 | `.hint-wrap` 內的 `.hover-tip`，滑鼠移入或焦點在按鈕時 `visibility: visible` |
| 直條圖鍵盤操作（SC-005） | 每根 `li` 的 `tabIndex`：目前那根為 0、其餘 -1（roving tabindex）；`ul` 處理 ←→↑↓、Home、End | `useChartFocus`（`components/chart-axis.ts`）；柱子為空的 `.bar`（`aria-hidden`），`li:hover`／`li:focus-visible` 的 `::before` 顯示 `data-tip`，`::after` 的軸標籤同時保留；提示一律置中在柱子上方，只有置中會被裁切的邊緣柱子由 `tipSide()` 標上 `li[data-side=start|end]`、改為貼齊該側 |
| 返回首頁（FR-028） | button「返回首頁」，只在老師端與學生端 | `App.tsx` 工具列左側 `.back-button`；`navigate('/')`，不清除身分 |
| 直條圖軸標籤（FR-026） | `li[data-axis]`（只是呈現，螢幕閱讀器讀每項的 sr-only 文字） | 間隔由 `components/chart-axis.ts` 依 `<ul>` 寬度計算 |
| 下拉選單箭頭 | `select` 外觀改為 `appearance: none`，箭頭為 token `--ui-select-chevron`（淺色、深色各一，顏色同 `ink-muted`），距右緣 1rem | 高對比模式（`forced-colors`）改回原生箭頭；選單的角色與名稱不變 |
| 匯入列 | 「Guided Notes 連結」欄位與「匯入」按鈕同一列 | `.inline-form`：標籤不留下邊距，按鈕與輸入框底邊對齊 |

## 3. 設計 token（`frontend/src/styles/tokens.css`）

原始值以 `--ui-` 為前綴：淺色值定義於 `:root`，深色值在 `@media (prefers-color-scheme: dark)` 內覆寫**同名**變數。
`app.css` 以 `@theme inline` 把 `--ui-<名稱>` 對應為 Tailwind 主題值 `<名稱>`（顏色 `--ui-surface` → `bg-surface`、`text-surface`、`border-surface`；
字型 `--ui-font-sans` → `font-sans`）。元件只能使用這些主題 utility，不得使用任意色碼（`bg-[#…]`）或 Tailwind 內建調色盤（`bg-green-600` 等），
否則深色模式與對比檢查都會失效。下表省略 `--ui-` 前綴。

| 群組 | token |
| --- | --- |
| 中性色 | `canvas`、`surface`、`ink`、`ink-muted`、`line`（輸入欄等需 3:1 的外框）、`line-subtle`（卡片與表格的裝飾線，不得用於輸入欄外框）、`shadow-card` |
| 主色與焦點 | `primary`（單一色系的主色）、`on-primary`（主色上的文字）、`focus` |
| 階段 | `phase-not-started-bg`／`-fg`、`phase-in-progress-bg`／`-fg`、`phase-ended-bg`／`-fg` |
| 訊息 | `msg-success-bg`／`-fg`、`msg-error-bg`／`-fg`、`msg-notice-bg`／`-fg`、`msg-busy-bg`／`-fg` |
| 已收到 | `received-bg`／`-fg`、`not-sent-fg` |
| 字型與字級 | `font-sans`、`font-heading`（標題）、`font-mono`、`text-display`（活動代碼大字）；其餘字級使用 Tailwind 預設尺度 |
| 間距與形狀 | 使用 Tailwind 預設間距尺度；`radius`（按鈕、輸入欄）、`radius-lg`（卡片）、`tap-min`（44px，觸控最小尺寸） |

**對比契約**（由 `frontend/tests/design-tokens.test.ts` 於兩種配色下檢查）：

| 前景 | 背景 | 最低對比 |
| --- | --- | --- |
| `ink`、`ink-muted` | `canvas`、`surface` | 4.5:1 |
| `on-primary` | `primary` | 4.5:1 |
| `primary`（次要按鈕滑過時的文字） | `surface` | 4.5:1 |
| 各 `phase-*-fg` | 對應 `phase-*-bg` | 4.5:1 |
| 各 `msg-*-fg` | 對應 `msg-*-bg` | 4.5:1 |
| `received-fg` | `received-bg` | 4.5:1 |
| `not-sent-fg` | `surface` | 4.5:1 |
| `focus`、`line`（輸入欄外框） | `surface` | 3:1 |
