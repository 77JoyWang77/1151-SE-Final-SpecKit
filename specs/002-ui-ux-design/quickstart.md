# Quickstart: 介面與使用體驗設計（002）驗證指南

本文件說明如何驗證 002 的成功標準（SC-001～SC-007）。系統的啟動方式與 001 相同，
見根目錄 `README.md` 與 `specs/001-classroom-buzz-in/quickstart.md`；本文件只列 002 新增的檢查。

## 前置條件

- 依 001 quickstart 完成安裝，能以 `npm --prefix backend start` 啟動並開啟 <http://localhost:3000>。
- 一份可匯入的 Guided Notes（單題範本與題組範本各一份，與 001 V2、V3 相同）。
- 瀏覽器：Chrome 或 Edge 最新版（DevTools 的裝置模擬、`prefers-color-scheme` 模擬與 Lighthouse／axe 檢查）。
- 至少 3 個瀏覽器視窗：1 個老師、2 個學生（不同組）。

## 自動化驗證

```bash
npm --prefix backend test        # 001 後端測試，必須全部通過（SC-006）
npm --prefix frontend test       # 001 前端測試＋002 新增測試
npm --prefix frontend run lint
npm --prefix frontend run build  # 型別檢查＋建置
```

002 新增的自動化測試與它們證明的事：

| 測試 | 證明 |
| --- | --- |
| `frontend/tests/design-tokens.test.ts` | 淺色與深色 token 的所有文字／圖形組合符合 [UI contract §3](contracts/ui-contract.md#3-設計-tokenfrontendsrcstylestokenscss) 的對比（FR-014、FR-016、SC-005） |
| `frontend/tests/a11y.test.tsx` | 首頁、老師端各階段、學生端各階段經 axe 檢查沒有 serious／critical 問題（SC-005） |
| `frontend/tests/ui-status.test.tsx` | 四個狀態元件的文字、角色與 data 屬性符合 [UI contract §2.1](contracts/ui-contract.md#21-狀態屬性css-與測試共同依賴)，`received-status` 只在已收到時存在 |
| `frontend/tests/teacher-flow.test.tsx` | 老師端每個階段只顯示當下會用到的區塊（FR-009） |
| `frontend/tests/current-step.test.ts` | `visibleSteps(phase)` 的推導符合 [data-model §2](data-model.md#2-老師端顯示的區塊fr-009)（FR-009） |
| `frontend/tests/teacher-monitor.test.tsx`（新增案例） | 進行中預設收起、展開／收起、結束後自動展開；收起時畫面不含任何組別、答案或順位（FR-020、SC-007） |
| 001 既有前端測試 | 文字、角色、可存取名稱與 testid 不變（FR-017、SC-006）；`teacher-monitor` 進行中的案例只多一步「顯示作答狀況」 |

## 手動驗證情境

| # | 情境 | 步驟 | 預期結果 | 對應 |
| --- | --- | --- | --- | --- |
| Q1 | 第一次使用 | 找 2 位未參與開發的人，只給網址與 Guided Notes 連結，不做任何說明，各自計時從首頁到成功開啟搶答 | 兩人皆在 3 分鐘內完成；記錄每人時間與卡住的地方（與 001 T073 一起記錄） | SC-001、US1 |
| Q2 | 投影可讀 | 老師端以 1920×1080 全螢幕投影（或等效螢幕），請 3 人站在約 8 公尺外讀出活動代碼與階段；再由老師開啟、結束搶答 | 3 人皆正確讀出代碼與階段；階段改變時顏色與文字同時改變 | SC-002、US2 |
| Q3 | 投影不洩漏 | 有 2 組以上已送出的情況下，老師端不展開作答狀況，逐一檢查整個畫面上的文字 | 看不到任何組別的作答組數、送出狀態、順位或答案；點「顯示作答狀況」後才出現；重新整理後恢復收起；結束後自動展開 | FR-020、SC-007 |
| Q4 | 手機寬度 | DevTools 裝置模擬 360×740：學生走完加入、選題、題組多格作答、送出、修改、查看結果；老師走完建立、匯入、開啟、監看（展開）、結束、匯出、下載 CSV | 兩條流程整頁都沒有左右捲動；每個按鈕、輸入欄可直接點按；監看表格在區塊內捲動 | SC-003、FR-011、FR-021 |
| Q5 | 2 秒辨識 | 隨機切換老師端與學生端的階段與已收到狀態，每次讓受測者看 2 秒後回答（至少 10 次） | 正確率至少 90% | SC-004、FR-012 |
| Q6 | 深色模式與對比 | DevTools「Rendering → Emulate CSS media feature prefers-color-scheme」分別切到 light 與 dark，三個畫面各跑一次 Lighthouse 無障礙檢查（或 axe DevTools） | 兩種配色都沒有對比錯誤；下拉選單沒有白底白字；階段、已收到、訊息仍可明顯區分 | FR-014、FR-016、SC-005 |
| Q7 | 鍵盤操作 | 不用滑鼠，只用 Tab／Shift+Tab／Enter／Space／方向鍵完成 Q4 的老師與學生流程 | 全部可完成；焦點外框隨時可見 | FR-013、SC-005 |
| Q8 | 長內容與大量資料 | 送出接近 200 字的答案、貼很長的連結觸發錯誤；以 50 題、多組資料檢視監看與結果；瀏覽器縮放到 200% | 文字自動換行、不撐破版面；清單與表格在區塊內捲動；200% 下仍可操作 | Edge Cases、FR-010 |
| Q9 | 001 回歸 | 依 001 quickstart 重跑 V1–V20 的畫面相關情境（V9 先展開作答狀況） | 結果與套用 002 前相同 | SC-006 |

## 驗證紀錄

人工驗證結果（含 Q1 的計時與 Q2 的受測人數）記錄在對應 PR 的「驗證」段落；
Q1 與 001 T073 共用同一份紀錄。
