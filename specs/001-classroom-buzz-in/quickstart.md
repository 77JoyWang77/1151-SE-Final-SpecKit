# Quickstart：驗證指南

**Feature**: `001-classroom-buzz-in` | **Date**: 2026-11-21

本文件說明如何準備環境，並以可執行的情境證明系統運作正確。指令中的 `npm run ...` 於實作階段建立；
API 與資料細節請參閱 [contracts/openapi.yaml](contracts/openapi.yaml)、[contracts/sse-events.md](contracts/sse-events.md)、[data-model.md](data-model.md)，此處不重複。

## 前置條件

| 項目 | 說明 |
| --- | --- |
| Node.js 24 與 npm | 本機已安裝 v24.11.0 |
| Java | 用於轉換 PlantUML（constitution Principle I） |
| `plantuml.jar` | 自行下載，**不納入版控**（已在 `.gitignore`） |
| Google Cloud 專案 | 啟用 **Google Sheets API** |
| Service account 金鑰 | 見下節，**絕不可 commit** |
| 兩份課程範本的副本 | 單題範本、題組＋單題範本，各複製到自己的 Google 雲端硬碟 |

## 設定 Google 授權（對應 issue #9）

1. 在 Google Cloud Console 建立專案並啟用 Google Sheets API。
2. 建立 service account，並下載金鑰 JSON 到專案目錄以外，或放在 `.secrets/`（`.gitignore` 已排除 `.secrets/` 與 `service-account*.json`）。
3. 把兩份範本副本以「編輯者」身分分享給該 service account 的 email。
4. 複製 `.env.example` 為 `.env`，填入 `GOOGLE_APPLICATION_CREDENTIALS`（金鑰檔路徑）。`.env` 已被忽略。
5. 從 repo 根目錄執行 `npm --prefix backend run smoke`（冒煙測試腳本），確認能**讀取**並**寫入**範本副本的作答儲存格。

> 驗收：能寫入合併的作答儲存格，且以 `=1+1` 這類答案寫入後，試算表顯示為純文字而非計算結果。

## 啟動

`backend/` 與 `frontend/` 是兩個獨立的 npm 套件。以下所有指令都**從 repo 根目錄**執行，用 `--prefix` 指定套件，不需要 `cd`，也不會因為工作目錄改變而出錯：

```text
# 安裝（各一次）
npm --prefix backend install
npm --prefix frontend install

# 開發模式：開兩個終端機（各自從 repo 根目錄執行）
npm --prefix backend run dev      # 終端機 1：API 與 SSE，http://localhost:3000
npm --prefix frontend run dev     # 終端機 2：Vite 開發伺服器，http://localhost:5173（代理 /api 到 3000）

# 展示模式：單一 port
npm --prefix frontend run build   # 產生 frontend/dist
npm --prefix backend start        # 由 Fastify 提供 API 與 frontend/dist 靜態檔
```

預期的網址：

| 模式 | 瀏覽器開啟 | 說明 |
| --- | --- | --- |
| 開發模式 | `http://localhost:5173` | 看到首頁（建立活動／加入活動）；API 由 Vite 代理到 3000 |
| 展示模式 | `http://localhost:3000` | 同一個 port 同時提供畫面與 API |

## 自動化驗證

```text
npm --prefix backend test            # 單元、整合、契約測試（不連網，使用 FakeGuidedNotesGateway）
npm --prefix backend run test:load   # 100 組同時搶同一題；500 條 SSE 連線同步延遲
npm --prefix frontend test           # 前端單元測試（選做的 Playwright E2E 另行說明）
```

預期：全部通過。

## 手動驗證情境

以多個瀏覽器視窗模擬使用者：1 個老師視窗＋至少 2 個學生視窗（不同組別）。

| # | 情境 | 步驟 | 預期結果 | 對應 |
| --- | --- | --- | --- | --- |
| V1 | 建立活動與密碼規則 | 以 5 字元、65 字元、全空白密碼建立活動 | 皆被拒絕並提示；6–64 字元可成功 | FR-025 |
| V2 | 動態匯入（單題範本） | 老師貼上單題範本副本連結並匯入 | 列出 6 個題號，不顯示題目敘述 | US1、SC-001 |
| V3 | 動態匯入（版面不同） | 在副本中新增題目或移動表頭後再匯入 | 題數與題號仍與文件一致，無需改設定 | US1 情境 2 |
| V4 | 題組版面匯入 | 匯入題組＋單題範本 | 題號清單與文件一致，題組題號顯示填空數量（例如 3 格），單題顯示 1 格 | US1 情境 5 |
| V19 | CSV 匯出 | 結束後下載 CSV（含題組題號與以 `=`、`+` 開頭的答案）；結束前與以學生身分各試一次 | 欄位與順位正確，題組每個填空一列，危險開頭的答案前有 `'`；結束前回 `409`，學生被拒 | US6、FR-026、FR-027 |
| V20 | 結束後進入與搶答中不顯示順位 | 搶答中對同題先送再修改（讓他組超越），觀察學生端回應與畫面；結束後以從未加入過的組別編號新開視窗加入 | 搶答中只顯示自己的答案與「已送出」，無順位與序號；結束後新視窗可看結果，但無法送出 | FR-028、FR-029 |
| V17 | 題組搶答與匯出 | 對題組題號送出全部填空的答案（再試一次少送、多送）；結束後匯出 | 少送或多送被拒；整題一次送出、同題只算一次順位；匯出後各填空依序落在題組原有的各個作答格 | US3、US6、SC-005 |
| V5 | 階段同步 | 老師開啟，再結束搶答 | 所有視窗 2 秒內同步變化；未匯入題目時無法開啟 | US2、SC-002 |
| V6 | 非老師被擋 | 以學生 token 直接呼叫 `start`/`end`/`export` | 皆回 `403`，階段不變 | FR-010、SC-009 |
| V7 | 搶答與順位 | 兩組先後對同一題送出；先送的組別再修改答案 | 修改被接受並取代舊答案；先送組別的序號變大，被後送組別超過而由後送者成功 | US3 |
| V18 | 結束後鎖定與修改驗證 | 搶答中對題組少送一格再修改；結束搶答後再送出或修改 | 少送被拒且原答案不變；結束後修改被拒；結果頁自己組別的答案與順位正確 | US3、US5、FR-015 |
| V8 | 資料隔離 | 進行中以學生 token 呼叫 `GET /submissions`、`GET /results`，並觀察 SSE | 一律拒絕／收不到他組資料；結束後才能看結果 | US5、SC-004 |
| V9 | 老師監看 | 老師端先點「顯示作答狀況」（進行中預設收起，002 FR-020），再依題號篩選、依順序排序 | 顯示正確且 2 秒內更新 | US4 |
| V10 | 匯出 | 結束後匯出，並開啟原 Guided Notes | 每題答案落在正確作答格，其他內容不變；無人作答的題維持空白；重複匯出結果相同 | US6、SC-005 |
| V11 | 特殊字元答案 | 提交 `=1+1`、`+SUM(A1)` 後匯出 | 試算表顯示為純文字 | FR-006 |
| V12 | 重啟恢復 | 進行中關閉並重啟伺服器 | 提交、順位與階段與重啟前一致 | FR-024、SC-010 |
| V13 | 版面被修改後匯出 | 匯出前在試算表中移動題目列 | 系統重新定位後正確寫入；若有答案的題目無法定位，整份匯出中止、零寫入，並明確告知是哪幾題 | 邊界案例 |
| V14 | SSE 重連不漏事件 | 老師視窗中斷網路連線再恢復，期間學生持續送出答案 | 客戶端先 `close()` 舊連線、取得新票券後重連（不是原生自動重連）；重連後老師端畫面與伺服器一致，無遺漏、無重複；網址與日誌中看不到長效 token | FR-024 |
| V15 | 票券只能用一次 | 以同一個票券建立兩次 SSE 連線 | 第二次回 `401`；票券逾時 60 秒後也回 `401` | sse-events.md |
| V16 | 學生先加入、老師後匯入 | 學生視窗先加入活動（此時題目清單為空）；老師再匯入題目並開啟搶答；另測一次：學生視窗斷線期間老師匯入，之後學生重連 | 學生端**不需重新整理**，2 秒內自動顯示題號清單；重連後快照中的題目清單與 `version` 與伺服器一致，開始搶答後仍可正常作答 | FR-011、FR-024 |

## Diagram First 驗證（constitution Principle I）

```text
java -jar plantuml.jar "./diagrams/*.puml"
```

預期：全部成功產生 PNG。再依 [plan.md](plan.md) 的「元件對應表」逐項確認程式模組與圖表一致；若不一致，於同一個 PR 更新 `.puml` 與 PNG。
