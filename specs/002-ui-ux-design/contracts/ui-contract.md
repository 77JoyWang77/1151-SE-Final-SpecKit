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
| `received-status` | 學生端作答區 | 「已收到」或「尚未送出」 |
| `own-status` | 學生端（進行中） | 「本組已送出 X / Y 題」 |

### 1.2 可存取名稱（role＋name）

| 角色 | 名稱 |
| --- | --- |
| button | 建立活動、老師重新登入、加入活動、匯入、開啟搶答、結束搶答、送出／重新送出、匯出至 Guided Notes、下載 CSV、重試 |
| list | 題號清單、各題作答組數、搶答結果、每題搶答成功、本組各題答案與順位 |
| table | 提交狀況 |
| heading | 各 `<h1>`–`<h3>` 現有文字（例如「老師端」「匯入題目」「階段控制」「作答狀況」「匯出結果」「搶答」「搶答結果」） |
| alert／status | 各既有訊息的角色與文字（錯誤為 `alert`，成功與提示為 `status`） |

表單控制項的 `<label>` 文字（例如「題號」「排序」「組別」「活動代碼」「老師密碼」「第 N 格」等）不變。

## 2. 本功能新增的標記

### 2.1 狀態屬性（CSS 與測試共同依賴）

| 屬性 | 所在元素 | 值 | 對應 |
| --- | --- | --- | --- |
| `data-phase` | 階段標示（`PhaseBadge`） | `NOT_STARTED`／`IN_PROGRESS`／`ENDED` | FR-002 |
| `data-step` | 老師端各流程區塊 `<section>` | `current`／`upcoming`／`done` | FR-009；推導規則見 data-model §2 |
| `data-kind` | 訊息（`FeedbackMessage`） | `success`／`error`／`notice`／`busy` | FR-003 |
| `data-received` | 學生端作答狀態（`ReceivedBadge`） | `true`／`false` | FR-012 |

### 2.2 新增的可見文字與控制項（FR-020）

| 元素 | 角色與名稱 | 出現條件 |
| --- | --- | --- |
| 切換按鈕 | button「顯示作答狀況」（`aria-expanded="false"`）／「隱藏作答狀況」（`aria-expanded="true"`），`aria-controls` 指向內容區 | 僅 `IN_PROGRESS` |
| 說明文字 | 「搶答進行中，作答狀況已隱藏。」 | `IN_PROGRESS` 且未展開 |

收起時，作答組數清單、題號篩選、排序與「提交狀況」表格**不存在於 DOM**。

### 2.3 版面用 className

| className | 用途 |
| --- | --- |
| `card` | 區塊外框（首頁三區、老師端各步驟、學生端各區） |
| `table-scroll` | 表格外層，表格過寬時在區塊內水平捲動（FR-010） |
| `session-info` | 活動資訊區（大字代碼＋階段；寬螢幕時 sticky） |
| `home-grid` | 首頁老師區／學生區的分組版面（FR-007） |

## 3. 設計 token（`frontend/src/styles/tokens.css`）

淺色值定義於 `:root`，深色值在 `@media (prefers-color-scheme: dark)` 內覆寫**同名** token。
元件樣式只能引用下列 token，不得直接寫色碼。

| 群組 | token |
| --- | --- |
| 中性色 | `--color-bg`、`--color-surface`、`--color-text`、`--color-text-muted`、`--color-border` |
| 主色與焦點 | `--color-primary`、`--color-primary-text`（主色上的文字）、`--color-focus` |
| 階段 | `--phase-not-started-bg`／`-fg`、`--phase-in-progress-bg`／`-fg`、`--phase-ended-bg`／`-fg` |
| 訊息 | `--msg-success-bg`／`-fg`、`--msg-error-bg`／`-fg`、`--msg-notice-bg`／`-fg`、`--msg-busy-bg`／`-fg` |
| 已收到 | `--received-bg`／`-fg`、`--not-sent-fg` |
| 字級 | `--font-sans`、`--font-mono`、`--text-sm`、`--text-base`、`--text-lg`、`--text-xl`、`--text-display` |
| 間距與形狀 | `--space-1`…`--space-8`、`--radius`、`--shadow-card`、`--tap-min`（44px） |

**對比契約**（由 `frontend/tests/design-tokens.test.ts` 於兩種配色下檢查）：

| 前景 | 背景 | 最低對比 |
| --- | --- | --- |
| `--color-text`、`--color-text-muted` | `--color-bg`、`--color-surface` | 4.5:1 |
| `--color-primary-text` | `--color-primary` | 4.5:1 |
| 各 `--phase-*-fg` | 對應 `--phase-*-bg` | 4.5:1 |
| 各 `--msg-*-fg` | 對應 `--msg-*-bg` | 4.5:1 |
| `--received-fg` | `--received-bg` | 4.5:1 |
| `--not-sent-fg` | `--color-surface` | 4.5:1 |
| `--color-focus`、`--color-border`（輸入欄外框） | `--color-surface` | 3:1 |
