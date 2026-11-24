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

## 2. 流程步驟強弱（老師端）

由純函式 `currentStep(phase, questionCount)` 推導，不儲存：

| 條件 | 目前步驟（`data-step="current"`） | 之前的步驟 | 之後的步驟 |
| --- | --- | --- | --- |
| `questionCount = 0`（且未開始） | 匯入題目 | 活動資訊 | 階段控制、作答狀況、匯出（`upcoming`） |
| `questionCount > 0` 且 `NOT_STARTED` | 階段控制（開始） | 匯入題目（`done`） | 作答狀況、匯出（`upcoming`） |
| `IN_PROGRESS` | 階段控制（結束） | 匯入題目（`done`） | 作答狀況（`upcoming` 外觀但可操作）、匯出（`upcoming`） |
| `ENDED` | 匯出結果 | 匯入、階段控制（`done`） | — |

活動資訊區永遠以一般強度顯示，不參與步驟強弱。`upcoming` 只降低視覺強度，不停用任何控制項；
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
| `data-received` | 同上 | CSS 依此套用樣式；`textContent` 不變 |

## 5. 訊息（FeedbackMessage）

| 欄位 | 值 | 對應的既有標記 |
| --- | --- | --- |
| `kind` | `success`／`error`／`notice`／`busy` | `error` → `role="alert"`；其餘 → `role="status"`（沿用 001 既有角色） |
| 文字 | 呼叫端傳入 | 沿用 001 既有訊息，不改寫 |
