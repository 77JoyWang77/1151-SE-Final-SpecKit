# Data Model: 介面與使用體驗設計（002）

本功能**不新增、不修改任何持久資料**：001 `data-model.md` 的實體、欄位、狀態轉換與可見性規則全部不變，
API 回應與 SSE 事件也不變。

以下只列出畫面上由既有資料**推導**出來、或只存在於單一瀏覽器分頁記憶體中的呈現狀態，
供 tasks 與測試對照。它們都不送往伺服器、不寫入 `sessionStorage`／`localStorage`。

## 1. 階段標示（PhaseBadge）

| 欄位 | 來源 | 說明 |
| --- | --- | --- |
| `phase` | 001 `SessionState.phase` | `NOT_STARTED`／`IN_PROGRESS`／`ENDED` |
| 顯示文字 | 既有 `PHASE_LABEL` | 尚未開始／進行中／已結束（不變） |
| `data-phase` | 同 `phase` | CSS 依此套用顏色與色點 |
| `aria-live` | 固定 `polite` | 001 的階段欄位原本不會播報變化；加在 `PhaseBadge` 上，使階段改變能被螢幕閱讀器得知（FR-015）。不加 role，`textContent` 不變 |

## 2. 流程步驟強弱（老師端）

由純函式 `currentStep(phase, questionCount)` 推導，不儲存：

| 條件 | 目前步驟（`data-step="current"`） | 之前的步驟 | 之後的步驟 |
| --- | --- | --- | --- |
| `questionCount = 0`（且未開始） | 匯入題目 | 活動資訊 | 階段控制、作答狀況、匯出（`upcoming`） |
| `questionCount > 0` 且 `NOT_STARTED` | 階段控制（開始） | 匯入題目（`done`） | 作答狀況、匯出（`upcoming`） |
| `IN_PROGRESS` | 階段控制（結束） | 匯入題目、作答狀況（`done`，一般強度） | 匯出（`upcoming`） |
| `ENDED` | 匯出結果 | 匯入、階段控制、作答狀況（`done`；作答狀況顯示搶答結果） | — |

活動資訊區永遠以一般強度顯示，不參與步驟強弱。`current` 的區塊另外顯示文字標籤「下一步」（FR-009，不只靠框線區分）。`upcoming` 只用於「目前還不能操作」的步驟（例如尚未開始時的作答狀況、尚未結束時的匯出）；
進行中的作答狀況是老師監看的區塊，以 `done` 的一般強度顯示。強弱只以區塊外框、陰影與底色表現，不改變文字顏色與透明度（FR-014）；`upcoming` 不停用任何控制項；
按鈕是否可按仍完全由 001 的既有邏輯決定。

## 3. 作答狀況的顯示狀態（SubmissionMonitor，FR-020）

| 欄位 | 型別 | 初始值 | 說明 |
| --- | --- | --- | --- |
| `revealed` | boolean（元件內 `useState`） | `false` | 只在該分頁記憶體中；重新整理或重新掛載後回到 `false` |

| 階段 | `revealed` | 畫面 |
| --- | --- | --- |
| `NOT_STARTED` | 任意 | 照常顯示（此時沒有提交，顯示空狀態） |
| `IN_PROGRESS` | `false` | 只顯示說明「搶答進行中，作答狀況已隱藏。」與「顯示作答狀況」按鈕；作答組數、篩選、排序、表格**不渲染** |
| `IN_PROGRESS` | `true` | 顯示完整作答狀況與「隱藏作答狀況」按鈕 |
| `ENDED` | 任意 | 一律顯示完整作答狀況與搶答結果；不顯示切換按鈕 |

## 4. 學生端作答狀態標示（ReceivedBadge）

| 欄位 | 來源 | 說明 |
| --- | --- | --- |
| `received` | 001 `mySubmissions` 中是否有目前選取的題號 | `true`＝已收到、`false`＝尚未送出；只含自己組別（001 FR-021、FR-029） |
| `data-received` | 同上 | CSS 依此套用樣式 |

`true` 時沿用既有的 `<p role="status" data-testid="received-status">已收到</p>`；`false` 時另外顯示不帶 testid 與 role 的「尚未送出」（只在可作答時），
既有的「未送出時 `received-status` 不存在」行為不變。

## 5. 訊息（FeedbackMessage）

| 欄位 | 值 | 對應的既有標記 |
| --- | --- | --- |
| `kind` | `success`／`error`／`notice`／`busy` | 只決定樣式（`data-kind`）。角色沿用該處既有標記：原本是 `role="alert"` 或 `role="status"` 的維持原角色，原本沒有 role 的提示（例如「載入中…」「請先匯入題目才能開啟搶答。」）維持沒有 role，以免改變 001 測試與螢幕閱讀器的行為 |
| 文字 | 呼叫端傳入 | 沿用 001 既有訊息，不改寫 |

## 6. 搶答結果列（ResultRow）

| 欄位 | 來源 | 說明 |
| --- | --- | --- |
| `data-result` | 001 `GET /results` 的 `winner` 是否存在 | `winner`／`none`；老師端 `SubmissionMonitor` 與學生端 `StudentResults` 共用 |
| `data-own` | 學生端：`winner.groupNumber === identity.groupNumber` | 只在 `true` 時加上；資料本來就在回應中，不新增任何資訊 |

## 7. 配色偏好（ThemeChoice，FR-022）

| 欄位 | 型別 | 預設 | 說明 |
| --- | --- | --- | --- |
| `theme` | `'light' \| 'dark'`，或尚未選擇 | 尚未選擇（依 `prefers-color-scheme`） | 保存在 `localStorage` 的 `buzz-in.theme`；只在該瀏覽器，不送到伺服器 |

- 切換按鈕只在淺色與深色之間切換，沒有「跟隨系統」選項；按過一次後即固定為使用者的選擇。
- 套用方式：已選擇時在 `<html>` 設 `data-theme`；尚未選擇時沒有該屬性，由 `prefers-color-scheme` 決定，按鈕圖示也跟著系統設定變化。
- `index.html` 的內嵌腳本在樣式載入前讀取並套用，避免先閃現另一種配色。
- 讀取到不合法的值（包含早期版本保存的 `system`）、或 `localStorage` 無法存取（停用網站資料、隱私模式）時視為尚未選擇；寫入失敗時本次頁面仍套用，不顯示錯誤。
